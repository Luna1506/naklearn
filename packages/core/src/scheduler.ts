import { createEmptyCard, fsrs, generatorParameters, type Card as FsrsCard, type Grade as FsrsGrade } from 'ts-fsrs';
import { addDays, dayStartMs, studyDay } from './day.ts';
import { GRADES, type CardState, type FsrsStateCode, type Grade, type RevlogEntry } from './types.ts';

const scheduler = fsrs(
  generatorParameters({
    request_retention: 0.9,
    enable_fuzz: true,
    enable_short_term: true,
    learning_steps: ['1m', '10m'],
    relearning_steps: ['10m'],
  }),
);

/** Immer: Nochmal 6 min, Schwer 10 min, Gut 20 min, Morgen nächster Tag, Einfach 3 Tage. */
const SHORT_MINUTES: Partial<Record<Grade, number>> = { 1: 6, 2: 10, 3: 20 };

function fsrsNext(s: CardState, grade: 1 | 2 | 3 | 4, at: number): CardState {
  return fromFsrs(scheduler.next(toFsrs(s), new Date(at), grade as FsrsGrade).card);
}

function toFsrs(s: CardState): FsrsCard {
  return {
    due: new Date(s.due),
    stability: s.stability,
    difficulty: s.difficulty,
    elapsed_days: s.elapsedDays,
    scheduled_days: s.scheduledDays,
    reps: s.reps,
    lapses: s.lapses,
    learning_steps: s.learningSteps,
    state: s.state,
    last_review: s.lastReview === null ? undefined : new Date(s.lastReview),
  } as FsrsCard;
}

function fromFsrs(c: FsrsCard): CardState {
  return {
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsedDays: c.elapsed_days,
    scheduledDays: c.scheduled_days,
    reps: c.reps,
    lapses: c.lapses,
    learningSteps: c.learning_steps,
    state: c.state as FsrsStateCode,
    lastReview: c.last_review ? c.last_review.getTime() : null,
  };
}

export function emptyState(): CardState {
  return fromFsrs(createEmptyCard(new Date(0)));
}

export function applyReview(s: CardState, grade: Grade, at: number): CardState {
  if (grade === 5 || grade === 4) {
    // Morgen = nächster Lerntag, Einfach = in 3 Tagen; FSRS-Gedächtniswerte bleiben.
    const next = fsrsNext(s, grade === 5 ? 3 : 4, at);
    const due = dayStartMs(addDays(studyDay(at), grade === 5 ? 1 : 3));
    return { ...next, state: 2, due, scheduledDays: Math.max(0, Math.round((due - at) / 86_400_000)) };
  }
  const next = fsrsNext(s, grade, at);
  const min = SHORT_MINUTES[grade];
  if (!min) return next;
  // FSRS-Gedächtniswerte bleiben, nur die Fälligkeit wird kurz; Lernend (1) bzw. Neu-Lernend (3), damit die Queue wartet.
  return { ...next, due: at + min * 60_000, scheduledDays: 0, state: s.state === 0 || s.state === 1 ? 1 : 3 };
}

/** Gültige Bewertungen (ohne Rücknahmen und Zurückgenommenes), deterministisch sortiert. */
export function effectiveLogs(logs: RevlogEntry[]): RevlogEntry[] {
  const revoked = new Set(logs.filter((l) => l.revokes !== null).map((l) => l.revokes));
  return logs
    .filter((l) => l.revokes === null && l.rating >= 1 && !revoked.has(l.id))
    .sort((a, b) => a.reviewedAt - b.reviewedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function replay(logs: RevlogEntry[]): CardState {
  return effectiveLogs(logs).reduce((s, l) => applyReview(s, l.rating as Grade, l.reviewedAt), emptyState());
}

export function previewIntervals(
  s: CardState,
  now: number,
  dueOf: (next: CardState) => number = (next) => next.due,
): Record<Grade, number> {
  const out = {} as Record<Grade, number>;
  for (const g of GRADES) out[g] = dueOf(applyReview(s, g, now)) - now;
  return out;
}

export function formatInterval(ms: number): string {
  const min = ms / 60_000;
  if (min < 1) return '<1m';
  if (min < 60) return `${Math.round(min)}m`;
  const h = min / 60;
  if (h < 24) return `${Math.round(h)}h`;
  const d = h / 24;
  if (d < 30) return `${Math.round(d)}d`;
  if (d < 365) return `${(d / 30).toFixed(1)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}
