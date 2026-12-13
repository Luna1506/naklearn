import {
  CardsOutputSchema, EssentialOutputSchema, KitImportSchema, KitOutputSchema, StudyKitSchema, SummaryOutputSchema, TranslationOutputSchema, clozeOrdinals, limitClozeGaps, newId,
  type Deck, type Exercise, type GeneratedNote, type KitOutput, type NoteKind, type StudyKit,
} from '@naklearn/core';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ClaudeResult, ClaudeUsage, RunClaude } from './claude.ts';
import { tx, type Db } from './db.ts';
import { renderPdf, type RenderedSlide } from './pdf.ts';
import {
  buildCardsPrompt, buildEssentialPrompt, buildGapsPrompt, buildKitPrompt, essentialJsonSchema, buildSummaryPrompt, buildTranslatePrompt, cardsJsonSchema, kitJsonSchema,
  pickFigurePages, summaryJsonSchema, translateJsonSchema,
} from './prompt.ts';
import * as repo from './repo.ts';

export const MAX_ATTEMPTS = 3;
export const RATE_LIMIT_BACKOFF_MS = [300_000, 900_000, 3_600_000];
/** Höchstens so viele Karten pro Folie im Schnitt bzw. zu einer einzelnen Folie. */
export const CARDS_PER_SLIDE = 1.25;
export const MAX_CARDS_PER_SLIDE = 2;
export const MAX_CLOZE_GAPS = 2;
export const MAX_FIGURES = 5;
/** Karten pro Übersetzungsaufruf. */
export const TRANSLATE_BATCH = 60;
/** Lernpaket: Glossarbegriffe und Übungen je Folie (Obergrenzen), Anteil der Kernkarten. */
export const GLOSSARY_PER_SLIDE = 0.4;
export const EXERCISES_PER_SLIDE = 0.5;
export const ESSENTIAL_SHARE = 0.4;
/** So oft sieht der untätige Worker nach fehlenden Übersetzungen. */
export const TRANSLATE_SCAN_MS = 60_000;

export interface Job {
  id: string;
  deckId: string;
  /** 'gaps' ergänzt fehlende Karten, 'translate' schreibt die deutsche Fassung. 'chunk'/'synthesis' stammen aus dem alten Verfahren. */
  kind: 'render' | 'summary' | 'cards' | 'kit' | 'essential' | 'gaps' | 'translate' | 'chunk' | 'synthesis';
  chunkFrom: number | null;
  chunkTo: number | null;
  status: 'queued' | 'running' | 'done' | 'failed';
  attempts: number;
  error: string | null;
  usage: ClaudeUsage | null;
  createdAt: number;
}

export interface WorkerStatus {
  state: 'idle' | 'running' | 'paused';
  pauseReason: string | null;
  pausedUntil: number | null;
  current: { jobId: string; deckId: string; kind: Job['kind'] } | null;
  queued: number;
}

export interface Worker {
  tick(): Promise<boolean>;
  start(): void;
  stop(): Promise<void>;
  status(): WorkerStatus;
  resume(): void;
  wake(): void;
}

type Row = Record<string, any>;

const toJob = (r: Row): Job => ({
  id: r.id, deckId: r.deck_id, kind: r.kind, chunkFrom: r.chunk_from ?? null, chunkTo: r.chunk_to ?? null,
  status: r.status, attempts: r.attempts, error: r.error ?? null,
  usage: r.usage_json ? JSON.parse(r.usage_json) : null, createdAt: r.created_at,
});

function insertJob(db: Db, deckId: string, kind: Job['kind'], now: number): void {
  db.prepare("INSERT INTO job (id, deck_id, kind, status, created_at) VALUES (?, ?, ?, 'queued', ?)").run(newId(), deckId, kind, now);
}

function insertGenerationJobs(db: Db, deckId: string, now: number): void {
  insertJob(db, deckId, 'summary', now);
  insertJob(db, deckId, 'cards', now);
  insertJob(db, deckId, 'kit', now);
}

export function listJobs(db: Db, deckId: string): Job[] {
  return (db.prepare('SELECT * FROM job WHERE deck_id = ? ORDER BY rowid').all(deckId) as Row[]).map(toJob);
}

export function enqueueDeck(db: Db, deckId: string, now = Date.now()): void {
  tx(db, () => {
    insertJob(db, deckId, 'render', now);
    repo.updateDeck(db, deckId, { status: 'pending', error: null }, now);
  });
}

/** Erzeugt Zusammenfassung und Karten neu; bewertete Karten bleiben, außer bei `includeReviewed`. */
export function regenerateDeck(db: Db, deckId: string, now = Date.now(), opts: { includeReviewed?: boolean } = {}): void {
  tx(db, () => {
    const ids = opts.includeReviewed
      ? repo.listNotes(db, { deckId, limit: 100_000 }).map((n) => n.id)
      : repo.unreviewedNoteIds(db, deckId);
    for (const id of ids) repo.deleteNote(db, id, now);
    db.prepare("DELETE FROM job WHERE deck_id = ? AND status IN ('queued', 'failed', 'done')").run(deckId);
    const deck = repo.getDeck(db, deckId)!;
    if (deck.pageCount > 0) {
      insertGenerationJobs(db, deckId, now);
      repo.updateDeck(db, deckId, { status: 'generating', error: null, summary: null }, now);
    } else {
      insertJob(db, deckId, 'render', now);
      repo.updateDeck(db, deckId, { status: 'pending', error: null, summary: null }, now);
    }
  });
}

/** Lernpaket für alle Foliensätze des Moduls mit Zusammenfassung (neu) erzeugen; liefert die Zahl neuer Jobs. */
export function enqueueKits(db: Db, moduleId: string, now = Date.now(), opts: { onlyMissing?: boolean } = {}): number {
  const decks = repo.listDecks(db, moduleId).filter((d) => d.summary && !(opts.onlyMissing && d.kit));
  let n = 0;
  for (const d of decks) {
    if (db.prepare("SELECT 1 FROM job WHERE deck_id = ? AND kind = 'kit' AND status IN ('queued', 'running')").get(d.id)) continue;
    insertJob(db, d.id, 'kit', now);
    n++;
  }
  return n;
}

/** Nur die Kernkarten neu einstufen (Sonnet, ohne Folientext) – z. B. nach einem importierten Lernpaket. */
export function enqueueEssential(db: Db, moduleId: string, now = Date.now()): number {
  let n = 0;
  for (const d of repo.listDecks(db, moduleId).filter((x) => x.summary)) {
    if (db.prepare("SELECT 1 FROM job WHERE deck_id = ? AND kind IN ('essential', 'kit') AND status IN ('queued', 'running')").get(d.id)) continue;
    insertJob(db, d.id, 'essential', now);
    n++;
  }
  return n;
}

/** Ordnet importierte Lernpakete den Foliensätzen zu: über die Nummer am Titelanfang, sonst über den Titel. */
export function importKits(
  db: Db, moduleId: string, input: unknown,
): { imported: { deckId: string; title: string; exercises: number; glossary: number }[]; unmatched: string[] } {
  const data = KitImportSchema.parse(input);
  const decks = repo.listDecks(db, moduleId);
  const num = (t: string) => t.match(/^\s*(\d+)/)?.[1];
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const imported: { deckId: string; title: string; exercises: number; glossary: number }[] = [];
  const unmatched: string[] = [];
  const used = new Set<string>();
  tx(db, () => {
    for (const e of data.decks) {
      const label = e.title ?? `Nr. ${e.number}`;
      const deck: Deck | undefined = decks.find((d) => !used.has(d.id) && e.number !== undefined && num(d.title) === String(e.number))
        ?? decks.find((d) => !used.has(d.id) && !!e.title && norm(d.title) === norm(e.title));
      if (!deck) { unmatched.push(label); continue; }
      used.add(deck.id);
      const kit: StudyKit = StudyKitSchema.parse(e.kit);
      repo.setDeckKit(db, deck.id, kit, deck.extraNotes);
      imported.push({ deckId: deck.id, title: deck.title, exercises: kit.exercises.length, glossary: kit.glossary.length });
    }
  });
  return { imported, unmatched };
}

/** Lässt fehlende Karten ergänzen; vorhandene bleiben unverändert. Kein zweiter Job, solange einer wartet. */
export function enqueueGaps(db: Db, deckId: string, now = Date.now()): boolean {
  const pending = db.prepare("SELECT 1 FROM job WHERE deck_id = ? AND kind = 'gaps' AND status IN ('queued', 'running')").get(deckId);
  if (pending) return false;
  insertJob(db, deckId, 'gaps', now);
  return true;
}

/**
 * Reiht pro englischem Foliensatz einen Übersetzungs-Job ein, wenn es eine unübersetzte Karte gibt, die nach dem letzten
 * Übersetzungs-Job entstand oder geändert wurde. Verglichen wird die seq des Servers, nicht `updated_at`: Bearbeitungen
 * vom Handy tragen dessen Uhrzeit und kommen oft erst später an. Verworfene Übersetzungen und fehlgeschlagene Jobs werden
 * so nicht endlos wiederholt. Liefert die Zahl neuer Jobs.
 */
export function enqueueMissingTranslations(db: Db, now = Date.now()): number {
  const { value: seqNow } = db.prepare("SELECT value FROM meta WHERE key = 'seq'").get() as Row;
  const decks = db.prepare(
    `SELECT d.id FROM deck d JOIN module m ON m.id = d.module_id
     WHERE d.deleted = 0 AND m.deleted = 0 AND m.language = 'en'
       AND NOT EXISTS (SELECT 1 FROM job j WHERE j.deck_id = d.id AND j.kind = 'translate' AND j.status IN ('queued', 'running'))
       AND EXISTS (SELECT 1 FROM note n WHERE n.deck_id = d.id AND n.deleted = 0 AND n.front_de IS NULL
         AND n.seq > COALESCE((SELECT MAX(j.seq_at) FROM job j WHERE j.deck_id = d.id AND j.kind = 'translate'), -1))
     ORDER BY d.rowid`,
  ).all() as Row[];
  const ins = db.prepare("INSERT INTO job (id, deck_id, kind, status, created_at, seq_at) VALUES (?, ?, 'translate', 'queued', ?, ?)");
  for (const d of decks) ins.run(newId(), d.id, now, Number(seqNow));
  return decks.length;
}

export function retryJob(db: Db, jobId: string): void {
  const r = db.prepare('SELECT * FROM job WHERE id = ?').get(jobId) as Row | undefined;
  if (!r) throw new Error(`Job ${jobId} nicht gefunden`);
  db.prepare("UPDATE job SET status = 'queued', attempts = 0, error = NULL WHERE id = ?").run(jobId);
  if (!['gaps', 'translate', 'kit', 'essential'].includes(r.kind)) repo.updateDeck(db, r.deck_id, { status: r.kind === 'render' ? 'pending' : 'generating', error: null });
}

export function resetRunningJobs(db: Db): void {
  db.prepare("UPDATE job SET status = 'queued' WHERE status = 'running'").run();
}

export const maxCardsFor = (pageCount: number) => Math.max(3, Math.floor(pageCount * CARDS_PER_SLIDE));

export interface CleanNote {
  kind: NoteKind;
  front: string;
  back: string;
  slideRefs: number[];
  frontImagePage: number | null;
  tags: string[];
}

/** Bereinigt eine von Claude erzeugte Note; null = verwerfen. */
export function sanitizeNote(n: GeneratedNote, pageCount: number, fallbackPage: number): CleanNote | null {
  let front = n.front.trim();
  if (!front) return null;
  const valid = (p: number) => Number.isInteger(p) && p >= 1 && p <= pageCount;
  const slides = [...new Set(n.slides.filter(valid))];
  let kind: NoteKind = n.kind;
  let frontImagePage = n.frontImagePage;
  if (kind === 'cloze' && clozeOrdinals(front).length === 0) kind = 'qa';
  if (kind === 'cloze') front = limitClozeGaps(front, MAX_CLOZE_GAPS);
  if (kind === 'diagram' && (frontImagePage === null || !valid(frontImagePage))) kind = 'qa';
  if (kind !== 'diagram') frontImagePage = null;
  return {
    kind,
    front,
    back: n.back.trim(),
    slideRefs: slides.length ? slides : [fallbackPage],
    frontImagePage,
    tags: n.tags.slice(0, 5),
  };
}

const cardsOf = (n: { kind: NoteKind; front: string }) => (n.kind === 'cloze' ? clozeOrdinals(n.front).length : 1);

/**
 * Behält Notes in der gelieferten Reihenfolge (Wichtigkeit), solange Gesamt- und Pro-Folie-Grenze halten.
 * `existing` zählt bereits vorhandene Karten mit (Ergänzen von Lücken).
 */
export function applyCardLimits<T extends { kind: NoteKind; front: string; slideRefs: number[] }>(
  notes: T[],
  maxCards: number,
  perSlide = MAX_CARDS_PER_SLIDE,
  existing: { cards: number; slide: number }[] = [],
): T[] {
  const kept: T[] = [];
  const bySlide = new Map<number, number>();
  for (const e of existing) bySlide.set(e.slide, (bySlide.get(e.slide) ?? 0) + e.cards);
  let total = existing.reduce((s, e) => s + e.cards, 0);
  for (const n of notes) {
    const count = cardsOf(n);
    const slide = n.slideRefs[0]!;
    const onSlide = bySlide.get(slide) ?? 0;
    if (total + count > maxCards || onSlide + count > perSlide) continue;
    kept.push(n);
    total += count;
    bySlide.set(slide, onSlide + count);
  }
  return kept;
}

const clean = (s: string) => s.trim();
const nonEmpty = (xs: string[]) => xs.map(clean).filter(Boolean);

/** Prüft eine erzeugte Übung nach ihrem Typ; null = verwerfen. Antworten werden auf gültige Indizes beschränkt. */
export function sanitizeExercise(e: KitOutput['exercises'][number], id: string, pageCount: number): Exercise | null {
  const q = clean(e.q);
  if (!q) return null;
  const options = nonEmpty(e.options);
  const answers = [...new Set(e.answers)].filter((a) => Number.isInteger(a) && a >= 0 && a < options.length).sort((a, b) => a - b);
  const pairs = e.pairs.map((p) => [clean(p.left), clean(p.right)] as [string, string]).filter(([l, r]) => l && r);
  const items = nonEmpty(e.items);
  const table = e.table && e.table.head.length && e.table.rows.length
    ? { head: e.table.head.map(clean), rows: e.table.rows.map((r) => r.map(clean)) } : null;
  const ok = {
    mc: options.length >= 2 && answers.length === 1,
    scenario: options.length >= 2 && answers.length === 1 && !!clean(e.scenario),
    data: options.length >= 2 && answers.length >= 1 && !!table,
    ms: options.length >= 3 && answers.length >= 1,
    tf: e.truth !== null,
    cloze: /\{\{[^}]+\}\}/.test(q),
    match: pairs.length >= 2 && new Set(pairs.map((p) => p[1])).size === pairs.length,
    order: items.length >= 3,
  }[e.type];
  if (!ok) return null;
  const diff = (e.diff >= 1 && e.diff <= 3 ? e.diff : 2) as 1 | 2 | 3;
  const slides = [...new Set(e.slides.filter((p) => Number.isInteger(p) && p >= 1 && p <= pageCount))];
  const uses = (t: Exercise['type'][]) => t.includes(e.type);
  return {
    id, type: e.type, diff, q,
    scenario: e.type === 'scenario' ? clean(e.scenario) : '',
    table: e.type === 'data' ? table : null,
    options: uses(['mc', 'ms', 'scenario', 'data']) ? options : [],
    answers: uses(['mc', 'ms', 'scenario', 'data']) ? answers : [],
    truth: e.type === 'tf' ? e.truth : null,
    pairs: e.type === 'match' ? pairs : [],
    items: e.type === 'order' ? items : [],
    explain: clean(e.explain),
    slides,
  };
}

/** Baut das gespeicherte Lernpaket und die Liste der nicht klausurrelevanten Notes (Nummern beziehen sich auf `noteIds`). */
export function buildKit(
  out: KitOutput, deckId: string, pageCount: number, noteIds: string[], limits: { glossary: number; exercises: number; essential: number }, createdAt: number,
): { kit: StudyKit; extraNotes: string[] } {
  const valid = (ps: number[]) => [...new Set(ps.filter((p) => Number.isInteger(p) && p >= 1 && p <= pageCount))];
  const seen = new Set<string>();
  const glossary = out.glossary
    .map((g) => ({ term: clean(g.term), def: clean(g.def), remember: clean(g.remember), example: clean(g.example), related: nonEmpty(g.related), slides: valid(g.slides) }))
    .filter((g) => g.term && g.def && !seen.has(g.term.toLowerCase()) && seen.add(g.term.toLowerCase()))
    .slice(0, limits.glossary)
    .sort((a, b) => a.term.localeCompare(b.term));
  const exercises = out.exercises
    .map((e, i) => sanitizeExercise(e, `${deckId}-${createdAt.toString(36)}-${i}`, pageCount))
    .filter((e): e is Exercise => e !== null)
    .slice(0, limits.exercises);
  const issues = out.issues.map((x) => ({ slides: valid(x.slides), kind: clean(x.kind) || 'Hinweis', text: clean(x.text) })).filter((x) => x.text);
  return { kit: { glossary, exercises, issues, createdAt }, extraNotes: extraNotesFrom(out.essential, noteIds, limits.essential) };
}

/** Nicht genannte Notes sind Zusatz; ohne brauchbare Einstufung bleibt alles sichtbar. Nummern beginnen bei 1. */
export function extraNotesFrom(essential: number[], noteIds: string[], max: number): string[] {
  const core = new Set(essential.filter((n) => Number.isInteger(n) && n >= 1 && n <= noteIds.length).slice(0, max).map((n) => noteIds[n - 1]!));
  return core.size ? noteIds.filter((id) => !core.has(id)) : [];
}

export function createWorker(deps: {
  db: Db;
  dataDir: string;
  runClaude: RunClaude;
  render?: (pdf: string, out: string) => Promise<RenderedSlide[]>;
  now?: () => number;
  /** Modell für die Zusammenfassung (z. B. "sonnet"), null = Standard des Accounts. */
  summaryModel?: string | null;
  /** Modell für die Kartenerzeugung (z. B. "opus"), null = Standard des Accounts. */
  cardsModel?: string | null;
}): Worker {
  const { db, dataDir, runClaude } = deps;
  const render = deps.render ?? renderPdf;
  const now = deps.now ?? Date.now;
  const summaryModel = deps.summaryModel ?? null;
  const cardsModel = deps.cardsModel ?? null;

  let paused = false;
  let pauseReason: string | null = null;
  let pausedUntil: number | null = null;
  let rateStrikes = 0;
  let current: WorkerStatus['current'] = null;
  let stopped = true;
  let loopDone: Promise<void> = Promise.resolve();
  let wakeUp: (() => void) | null = null;

  const slidesDir = (deckId: string) => path.join(dataDir, 'slides', deckId);

  function pause(reason: string, until: number | null) {
    paused = true;
    pauseReason = reason;
    pausedUntil = until;
  }

  function finalizeDeck(deckId: string) {
    const jobs = listJobs(db, deckId);
    const main = ['render', 'summary', 'cards'];
    if (jobs.some((j) => main.includes(j.kind) && (j.status === 'queued' || j.status === 'running'))) return;
    const summary = jobs.find((j) => j.kind === 'summary');
    const cards = jobs.find((j) => j.kind === 'cards');
    if (cards?.status === 'done') {
      repo.updateDeck(db, deckId, { status: 'ready', error: null }, now());
    } else if (summary?.status === 'failed') {
      repo.updateDeck(db, deckId, { status: 'error', error: 'Zusammenfassung fehlgeschlagen' }, now());
    } else if (cards?.status === 'failed') {
      repo.updateDeck(db, deckId, { status: 'error', error: 'Kartenerzeugung fehlgeschlagen' }, now());
    }
  }

  function setJob(id: string, fields: { status: Job['status']; attempts?: number; error?: string | null; usage?: ClaudeUsage | null }) {
    db.prepare('UPDATE job SET status = ?, attempts = COALESCE(?, attempts), error = ?, usage_json = COALESCE(?, usage_json) WHERE id = ?')
      .run(fields.status, fields.attempts ?? null, fields.error ?? null, fields.usage ? JSON.stringify(fields.usage) : null, id);
  }

  /** Gemeinsame Fehlerbehandlung für Claude-Jobs. */
  function handleFailure(job: Job, r: Extract<ClaudeResult, { ok: false }>) {
    if (r.kind === 'auth') {
      setJob(job.id, { status: 'queued', error: r.message });
      pause('Claude-Token ungültig oder abgelaufen – am Laptop `claude setup-token` ausführen, Token in `~/naklearn/.env` auf torte eintragen, `docker compose up -d`, dann „Fortsetzen“.', null);
      return;
    }
    if (r.kind === 'rate_limit') {
      setJob(job.id, { status: 'queued', error: r.message });
      const wait = RATE_LIMIT_BACKOFF_MS[Math.min(rateStrikes, RATE_LIMIT_BACKOFF_MS.length - 1)]!;
      rateStrikes++;
      pause(`Rate-Limit erreicht – neuer Versuch in ${Math.round(wait / 60_000)} min.`, now() + wait);
      return;
    }
    const attempts = job.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      setJob(job.id, { status: 'failed', attempts, error: r.message });
      finalizeDeck(job.deckId);
    } else {
      setJob(job.id, { status: 'queued', attempts, error: r.message });
    }
  }

  async function callClaude(prompt: string, jsonSchema: object, deckId: string, model: string | null): Promise<ClaudeResult> {
    const cwd = await mkdtemp(path.join(tmpdir(), 'naklearn-claude-'));
    try {
      return await runClaude({ prompt, jsonSchema, addDirs: [slidesDir(deckId)], cwd, model });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }

  function figuresOf(deckId: string, slides: { page: number; text: string; image: string }[]) {
    const pages = pickFigurePages(slides, MAX_FIGURES);
    return slides.filter((s) => pages.includes(s.page)).map((s) => ({ page: s.page, imagePath: path.join(slidesDir(deckId), s.image) }));
  }

  async function doRender(job: Job) {
    const deck = repo.getDeck(db, job.deckId);
    if (!deck) return setJob(job.id, { status: 'failed', error: 'Foliensatz gelöscht' });
    repo.updateDeck(db, deck.id, { status: 'rendering' }, now());
    try {
      const slides = await render(path.join(dataDir, 'pdfs', `${deck.pdfSha256}.pdf`), slidesDir(deck.id));
      tx(db, () => {
        repo.replaceSlides(db, deck.id, slides.map((s) => ({ deckId: deck.id, ...s })));
        repo.updateDeck(db, deck.id, { pageCount: slides.length, status: 'generating', error: null, summary: null }, now());
        insertGenerationJobs(db, deck.id, now());
        setJob(job.id, { status: 'done' });
      });
    } catch (e) {
      setJob(job.id, { status: 'failed', attempts: job.attempts + 1, error: String(e) });
      repo.updateDeck(db, deck.id, { status: 'error', error: `PDF konnte nicht gelesen werden: ${String(e).slice(0, 300)}` }, now());
    }
  }

  async function doSummary(job: Job) {
    const deck = repo.getDeck(db, job.deckId);
    const mod = deck && repo.getModule(db, deck.moduleId);
    if (!deck || !mod) return setJob(job.id, { status: 'failed', error: 'Foliensatz oder Modul gelöscht' });
    const slides = repo.listSlides(db, deck.id);
    const prompt = buildSummaryPrompt({ language: mod.language, deckTitle: deck.title, slides, figures: figuresOf(deck.id, slides) });
    const r = await callClaude(prompt, summaryJsonSchema, deck.id, summaryModel);
    if (!r.ok) return handleFailure(job, r);
    const parsed = SummaryOutputSchema.safeParse(r.output);
    if (!parsed.success) return handleFailure(job, { ok: false, kind: 'invalid', message: 'Antwort passt nicht zum Schema' });
    rateStrikes = 0;
    tx(db, () => {
      repo.updateDeck(db, deck.id, { summary: parsed.data.summary }, now());
      setJob(job.id, { status: 'done', attempts: job.attempts + 1, usage: r.usage });
    });
  }

  async function doCards(job: Job) {
    const deck = repo.getDeck(db, job.deckId);
    const mod = deck && repo.getModule(db, deck.moduleId);
    if (!deck || !mod) return setJob(job.id, { status: 'failed', error: 'Foliensatz oder Modul gelöscht' });
    if (!deck.summary) {
      setJob(job.id, { status: 'failed', error: 'Zusammenfassung fehlt' });
      return finalizeDeck(deck.id);
    }
    const slides = repo.listSlides(db, deck.id);
    const maxCards = maxCardsFor(deck.pageCount);
    const prompt = buildCardsPrompt({
      language: mod.language,
      deckTitle: deck.title,
      summary: deck.summary,
      slides,
      maxCards,
      figures: figuresOf(deck.id, slides),
    });
    const r = await callClaude(prompt, cardsJsonSchema, deck.id, cardsModel);
    if (!r.ok) return handleFailure(job, r);
    const parsed = CardsOutputSchema.safeParse(r.output);
    if (!parsed.success) return handleFailure(job, { ok: false, kind: 'invalid', message: 'Antwort passt nicht zum Schema' });
    rateStrikes = 0;
    const clean = parsed.data.notes.map((n) => sanitizeNote(n, deck.pageCount, 1)).filter((n): n is CleanNote => n !== null);
    const kept = applyCardLimits(clean, maxCards);
    tx(db, () => {
      kept.forEach((n, i) => {
        repo.insertNote(db, { deckId: deck.id, source: 'chunk', position: n.slideRefs[0]! * 1000 + i, ...n }, now());
      });
      setJob(job.id, { status: 'done', attempts: job.attempts + 1, usage: r.usage });
    });
    finalizeDeck(deck.id);
  }

  async function doGaps(job: Job) {
    const deck = repo.getDeck(db, job.deckId);
    const mod = deck && repo.getModule(db, deck.moduleId);
    if (!deck || !mod) return setJob(job.id, { status: 'failed', error: 'Foliensatz oder Modul gelöscht' });
    const notes = repo.listNotes(db, { deckId: deck.id, limit: 100_000 });
    const existing = notes.map((n) => ({ cards: n.cards.length, slide: n.slideRefs[0]! }));
    const room = maxCardsFor(deck.pageCount) - existing.reduce((s, e) => s + e.cards, 0);
    if (room <= 0) return setJob(job.id, { status: 'done', attempts: job.attempts + 1 }); // Obergrenze erreicht, kein Aufruf
    const slides = repo.listSlides(db, deck.id);
    const prompt = buildGapsPrompt({
      language: mod.language,
      deckTitle: deck.title,
      slides,
      existing: notes.map((n) => ({ front: n.front, back: n.back, slides: n.slideRefs })),
      maxCards: room,
      figures: figuresOf(deck.id, slides),
    });
    const r = await callClaude(prompt, cardsJsonSchema, deck.id, cardsModel);
    if (!r.ok) return handleFailure(job, r);
    const parsed = CardsOutputSchema.safeParse(r.output);
    if (!parsed.success) return handleFailure(job, { ok: false, kind: 'invalid', message: 'Antwort passt nicht zum Schema' });
    rateStrikes = 0;
    const clean = parsed.data.notes.map((n) => sanitizeNote(n, deck.pageCount, 1)).filter((n): n is CleanNote => n !== null);
    const kept = applyCardLimits(clean, maxCardsFor(deck.pageCount), MAX_CARDS_PER_SLIDE, existing);
    tx(db, () => {
      // hinter die vorhandenen Karten derselben Folie (die liegen bei Folie × 1000 + Index)
      kept.forEach((n, i) => {
        repo.insertNote(db, { deckId: deck.id, source: 'chunk', position: n.slideRefs[0]! * 1000 + 500 + i, ...n }, now());
      });
      setJob(job.id, { status: 'done', attempts: job.attempts + 1, usage: r.usage });
    });
  }

  async function doKit(job: Job) {
    const deck = repo.getDeck(db, job.deckId);
    const mod = deck && repo.getModule(db, deck.moduleId);
    if (!deck || !mod) return setJob(job.id, { status: 'failed', error: 'Foliensatz oder Modul gelöscht' });
    if (!deck.summary) return setJob(job.id, { status: 'failed', error: 'Zusammenfassung fehlt' });
    const slides = repo.listSlides(db, deck.id);
    const notes = repo.listNotes(db, { deckId: deck.id, limit: 100_000 });
    const limits = {
      glossary: Math.max(5, Math.ceil(deck.pageCount * GLOSSARY_PER_SLIDE)),
      exercises: Math.max(8, Math.ceil(deck.pageCount * EXERCISES_PER_SLIDE)),
      essential: Math.ceil(notes.length * ESSENTIAL_SHARE),
    };
    const prompt = buildKitPrompt({
      language: mod.language, deckTitle: deck.title, summary: deck.summary, slides,
      cards: notes.map((n) => ({ front: n.front, back: n.back })),
      maxGlossary: limits.glossary, maxExercises: limits.exercises, maxEssential: limits.essential,
      figures: figuresOf(deck.id, slides),
    });
    const r = await callClaude(prompt, kitJsonSchema, deck.id, cardsModel);
    if (!r.ok) return handleFailure(job, r);
    const parsed = KitOutputSchema.safeParse(r.output);
    if (!parsed.success) return handleFailure(job, { ok: false, kind: 'invalid', message: 'Antwort passt nicht zum Schema' });
    rateStrikes = 0;
    const { kit, extraNotes } = buildKit(parsed.data, deck.id, deck.pageCount, notes.map((n) => n.id), limits, now());
    tx(db, () => {
      repo.setDeckKit(db, deck.id, kit, extraNotes);
      setJob(job.id, { status: 'done', attempts: job.attempts + 1, usage: r.usage });
    });
  }

  async function doEssential(job: Job) {
    const deck = repo.getDeck(db, job.deckId);
    if (!deck) return setJob(job.id, { status: 'failed', error: 'Foliensatz gelöscht' });
    const notes = repo.listNotes(db, { deckId: deck.id, limit: 100_000 });
    if (!deck.summary || !notes.length) return setJob(job.id, { status: 'done', attempts: job.attempts + 1 });
    const max = Math.ceil(notes.length * ESSENTIAL_SHARE);
    const prompt = buildEssentialPrompt({ deckTitle: deck.title, summary: deck.summary, cards: notes.map((n) => ({ front: n.front, back: n.back })), maxEssential: max });
    const r = await callClaude(prompt, essentialJsonSchema, deck.id, summaryModel);
    if (!r.ok) return handleFailure(job, r);
    const parsed = EssentialOutputSchema.safeParse(r.output);
    if (!parsed.success) return handleFailure(job, { ok: false, kind: 'invalid', message: 'Antwort passt nicht zum Schema' });
    rateStrikes = 0;
    tx(db, () => {
      repo.setDeckExtraNotes(db, deck.id, extraNotesFrom(parsed.data.essential, notes.map((n) => n.id), max));
      setJob(job.id, { status: 'done', attempts: job.attempts + 1, usage: r.usage });
    });
  }

  /** Deutsche Fassung für alle unübersetzten Karten des Foliensatzes, in Portionen. */
  async function doTranslate(job: Job) {
    const deck = repo.getDeck(db, job.deckId);
    const mod = deck && repo.getModule(db, deck.moduleId);
    if (!deck || !mod) return setJob(job.id, { status: 'failed', error: 'Foliensatz oder Modul gelöscht' });
    const pending = mod.language === 'en'
      ? repo.listNotes(db, { deckId: deck.id, limit: 100_000 }).filter((n) => n.frontDe === null)
      : [];
    let usage: ClaudeUsage | null = null;
    for (let start = 0; start < pending.length; start += TRANSLATE_BATCH) {
      const batch = pending.slice(start, start + TRANSLATE_BATCH);
      const prompt = buildTranslatePrompt({
        deckTitle: deck.title,
        items: batch.map((n, i) => ({ n: i + 1, kind: n.kind, front: n.front, back: n.back })),
      });
      const r = await callClaude(prompt, translateJsonSchema, deck.id, summaryModel);
      if (!r.ok) return handleFailure(job, r);
      const parsed = TranslationOutputSchema.safeParse(r.output);
      if (!parsed.success) return handleFailure(job, { ok: false, kind: 'invalid', message: 'Antwort passt nicht zum Schema' });
      rateStrikes = 0;
      usage = r.usage;
      tx(db, () => {
        for (const it of parsed.data.items) {
          const n = batch[it.n - 1];
          if (!n || !it.front.trim()) continue;
          const want = clozeOrdinals(n.front).join(',');
          if (clozeOrdinals(it.front).join(',') !== want) continue; // Lücken müssen übereinstimmen
          repo.setNoteTranslation(db, n.id, n, { frontDe: it.front.trim(), backDe: it.back.trim() });
        }
      });
    }
    setJob(job.id, { status: 'done', attempts: job.attempts + 1, usage });
  }

  let lastScan = now();

  async function tick(): Promise<boolean> {
    if (paused) {
      if (pausedUntil === null || now() < pausedUntil) return false;
      paused = false;
      pauseReason = null;
      pausedUntil = null;
    }
    const next = () => db.prepare("SELECT * FROM job WHERE status = 'queued' ORDER BY rowid LIMIT 1").get() as Row | undefined;
    let row = next();
    if (!row && now() - lastScan >= TRANSLATE_SCAN_MS) {
      lastScan = now();
      if (enqueueMissingTranslations(db, now()) > 0) row = next();
    }
    if (!row) return false;
    const job = toJob(row);
    setJob(job.id, { status: 'running', error: job.error });
    current = { jobId: job.id, deckId: job.deckId, kind: job.kind };
    try {
      if (job.kind === 'render') await doRender(job);
      else if (job.kind === 'summary') await doSummary(job);
      else if (job.kind === 'cards') await doCards(job);
      else if (job.kind === 'gaps') await doGaps(job);
      else if (job.kind === 'kit') await doKit(job);
      else if (job.kind === 'essential') await doEssential(job);
      else if (job.kind === 'translate') await doTranslate(job);
      else setJob(job.id, { status: 'failed', error: 'Veralteter Job – bitte „Neu erzeugen“' });
    } catch (e) {
      handleFailure(job, { ok: false, kind: 'failed', message: String(e) });
    } finally {
      current = null;
    }
    return true;
  }

  async function loop() {
    while (!stopped) {
      const worked = await tick().catch((e) => {
        console.error('[naklearn] Worker-Fehler', e);
        return false;
      });
      if (!worked && !stopped) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 2000);
          wakeUp = () => {
            clearTimeout(t);
            resolve();
          };
        });
        wakeUp = null;
      }
    }
  }

  return {
    tick,
    start() {
      if (!stopped) return;
      stopped = false;
      loopDone = loop();
    },
    async stop() {
      stopped = true;
      wakeUp?.();
      await loopDone;
    },
    status() {
      const { n } = db.prepare("SELECT COUNT(*) AS n FROM job WHERE status = 'queued'").get() as Row;
      return {
        state: paused ? 'paused' : current ? 'running' : 'idle',
        pauseReason,
        pausedUntil,
        current,
        queued: n,
      };
    },
    resume() {
      paused = false;
      pauseReason = null;
      pausedUntil = null;
      rateStrikes = 0;
      wakeUp?.();
    },
    wake() {
      wakeUp?.();
    },
  };
}
