import type { Exercise, ExerciseType, GlossaryEntry, SlideIssue, StudyKit } from '@naklearn/core';

/** Foliensatz eines Moduls mit Lernpaket; `topic` = Farbnummer 1–10 nach Position. */
export interface KitDeck {
  id: string;
  title: string;
  kit: StudyKit | null;
}

export interface Topic {
  id: string;
  title: string;
  short: string;
  color: number;
}

export const TASK_TYPES: { id: ExerciseType; name: string; hint: string }[] = [
  { id: 'mc', name: 'Multiple Choice', hint: 'Eine Antwort ist richtig.' },
  { id: 'ms', name: 'Multiple Select', hint: 'Mehrere Antworten können richtig sein.' },
  { id: 'tf', name: 'Wahr/Falsch', hint: 'Entscheide und lies die Begründung.' },
  { id: 'cloze', name: 'Lückentext', hint: 'Groß-/Kleinschreibung und kleine Tippfehler werden toleriert.' },
  { id: 'match', name: 'Zuordnung', hint: 'Ordne jedem Begriff links das Passende zu.' },
  { id: 'order', name: 'Reihenfolge', hint: 'Bringe die Schritte mit den Pfeil-Buttons in die richtige Reihenfolge.' },
  { id: 'scenario', name: 'Szenario', hint: 'Wähle die passendste Lösung für die Situation.' },
  { id: 'data', name: 'Material & Daten', hint: 'Lies Tabelle oder Material und entscheide.' },
];
export const DIFFS: Record<number, string> = { 1: 'leicht', 2: 'mittel', 3: 'schwer' };
export const typeName = (t: ExerciseType) => TASK_TYPES.find((x) => x.id === t)?.name ?? t;

const FILLER = /^(what|is|are|the|a|an|introducing|introduction|to|into|on|about|von|der|die|das|einführung|in)$/i;
const STOP = /^(of|and|from|to|in|for|the|a|an|und|der|die|das|von|zu|mit|für)$/i;

/** Kurzname für Chips und Etiketten: Nummer plus die ersten zwei Inhaltswörter („3. The process of interaction design“ → „3 Process of interaction“). */
export function shortTitle(title: string): string {
  const t = title.replace(/\.pdf$/i, '').replace(/\s*\(.*?\)\s*/g, ' ').trim();
  const m = t.match(/^(\d+)[.):\s-]*\s*(.*)$/);
  const num = m?.[1];
  const words = (m ? m[2]! : t).split(/[,:;–—]/)[0]!.trim().split(/\s+/).filter(Boolean);
  while (words.length > 1 && FILLER.test(words[0]!)) words.shift();
  const out: string[] = [];
  let content = 0;
  for (const w of words) {
    if (content >= 2) break;
    out.push(w);
    if (!STOP.test(w)) content++;
  }
  while (out.length > 1 && STOP.test(out[out.length - 1]!)) out.pop();
  let s = out.join(' ');
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (s.length > 24) s = `${s.slice(0, 23)}…`;
  return num ? `${num} ${s}` : s || title;
}

export function topicsOf(decks: KitDeck[]): Topic[] {
  return decks.map((d, i) => ({ id: d.id, title: d.title, short: shortTitle(d.title), color: (i % 10) + 1 }));
}

export interface TopicExercise extends Exercise { topic: string }
export interface TopicTerm extends GlossaryEntry { topic: string }
export interface TopicIssue extends SlideIssue { topic: string }

export function collectKit(decks: KitDeck[]) {
  const exercises: TopicExercise[] = [];
  const glossary: TopicTerm[] = [];
  const issues: TopicIssue[] = [];
  for (const d of decks) {
    if (!d.kit) continue;
    for (const e of d.kit.exercises) exercises.push({ ...e, topic: d.id });
    for (const g of d.kit.glossary) glossary.push({ ...g, topic: d.id });
    for (const x of d.kit.issues) issues.push({ ...x, topic: d.id });
  }
  glossary.sort((a, b) => a.term.localeCompare(b.term, 'de', { sensitivity: 'base' }));
  return { exercises, glossary, issues };
}

// ---------- Zufall ----------

export function shuffle<T>(arr: T[], rnd: () => number = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Zieht möglichst gleichmäßig aus den Themen, dann zufällig gemischt. */
export function pickBalanced<T extends { topic: string }>(pool: T[], n: number, rnd: () => number = Math.random): T[] {
  const by = new Map<string, T[]>();
  for (const x of shuffle(pool, rnd)) by.set(x.topic, [...(by.get(x.topic) ?? []), x]);
  const keys = shuffle([...by.keys()], rnd);
  const out: T[] = [];
  while (out.length < n && keys.some((k) => by.get(k)!.length)) {
    for (const k of keys) {
      if (out.length >= n) break;
      const x = by.get(k)!.pop();
      if (x) out.push(x);
    }
  }
  return shuffle(out, rnd);
}

// ---------- Lückentext ----------

export function norm(s: string): string {
  return String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[-_]+/g, ' ')
    .replace(/[^a-z0-9:/.*äöüß ]/g, '').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '');
}

export function lev(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let k = 1; k <= b.length; k++) cur[k] = Math.min(prev[k]! + 1, cur[k - 1]! + 1, prev[k - 1]! + (a[i - 1] === b[k - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

export interface Blank { alts: string[]; main: string }
export type ClozePart = string | { blank: number };

export function parseCloze(text: string): { parts: ClozePart[]; blanks: Blank[] } {
  const parts: ClozePart[] = [];
  const blanks: Blank[] = [];
  const re = /\{\{(.+?)\}\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    parts.push(text.slice(last, m.index));
    const alts = m[1]!.split('|').map((s) => s.trim()).filter(Boolean);
    blanks.push({ alts, main: alts[0] ?? '' });
    parts.push({ blank: blanks.length - 1 });
    last = re.lastIndex;
  }
  parts.push(text.slice(last));
  return { parts, blanks };
}

/** Kleine Tippfehler zählen als richtig, vertauschte Antworten nicht; Zahlen und kurze Wörter müssen exakt stimmen. */
export function blankOk(input: string, blank: Blank, all: Blank[], idx: number): boolean {
  const v = norm(input);
  if (!v) return false;
  const alts = blank.alts.map(norm);
  if (alts.includes(v)) return true;
  if (all.some((b, i) => i !== idx && b.alts.map(norm).includes(v))) return false;
  return alts.some((a) => lev(v, a) <= (/^[0-9]+$/.test(a) || a.length <= 4 ? 0 : a.length <= 8 ? 1 : 2));
}

/** Punkte für Mehrfachauswahl: ganz richtig = 1, sonst (Treffer − Fehlgriffe) / richtige, mindestens 0. */
export function multiScore(selected: number[], correct: number[]): number {
  const set = new Set(correct);
  const hits = selected.filter((s) => set.has(s)).length;
  const falses = selected.length - hits;
  if (hits === set.size && falses === 0) return 1;
  return Math.max(0, (hits - falses) / set.size);
}

// ---------- Fortschritt (je Gerät, wie auf der Lernseite) ----------

export interface TaskProgress { n: number; ok: number; last: 'ok' | 'part' | 'bad'; topic: string; type: ExerciseType; ts: number }
export interface QuizRecord { ts: number; n: number; pts: number; full: number; title: string }
export interface KitProgress { tasks: Record<string, TaskProgress>; quizzes: QuizRecord[] }

const key = (moduleId: string) => `naklearn:kit:${moduleId}`;
const store = () => (typeof localStorage === 'undefined' ? undefined : localStorage);

export function loadProgress(moduleId: string): KitProgress {
  try {
    const p = JSON.parse(store()?.getItem(key(moduleId)) ?? 'null') as KitProgress | null;
    return { tasks: p?.tasks ?? {}, quizzes: p?.quizzes ?? [] };
  } catch {
    return { tasks: {}, quizzes: [] };
  }
}

export function saveProgress(moduleId: string, p: KitProgress): void {
  try {
    store()?.setItem(key(moduleId), JSON.stringify(p));
  } catch {
    // Speicher voll oder gesperrt: Fortschritt gilt nur für diese Sitzung.
  }
}

export function recordTask(p: KitProgress, e: TopicExercise, score: number, now = Date.now()): KitProgress {
  const cur = p.tasks[e.id] ?? { n: 0, ok: 0, last: 'bad' as const, topic: e.topic, type: e.type, ts: 0 };
  const last = score === 1 ? 'ok' : score === 0 ? 'bad' : 'part';
  return { ...p, tasks: { ...p.tasks, [e.id]: { ...cur, n: cur.n + 1, ok: cur.ok + score, last, ts: now } } };
}

export const wrongIds = (p: KitProgress) => Object.entries(p.tasks).filter(([, t]) => t.last !== 'ok').map(([id]) => id);
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
