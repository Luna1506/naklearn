export type Language = 'en' | 'de';
export type NoteKind = 'qa' | 'cloze' | 'diagram';
export type NoteSource = 'chunk' | 'synthesis' | 'manual';
export type DeckStatus = 'pending' | 'rendering' | 'generating' | 'ready' | 'error';
/** 1–4 wie bei FSRS; 5 = „Morgen“: zählt wie Gut, ist aber am nächsten Lerntag wieder fällig. */
export type Grade = 1 | 2 | 3 | 4 | 5;
export const GRADES: readonly Grade[] = [1, 2, 3, 4, 5];
/** 0 = Neu, 1 = Lernen, 2 = Wiederholung, 3 = Wiederlernen (wie ts-fsrs State). */
export type FsrsStateCode = 0 | 1 | 2 | 3;

export interface Module {
  id: string;
  name: string;
  language: Language;
  examDate: string | null; // YYYY-MM-DD
  newPerDay: number;
  /** Persönlich: nur klausurrelevante Karten lernen (Karten aus `Deck.extraNotes` fallen weg). */
  essentialOnly: boolean;
  /** Übersicht über alle Lernzettel des Moduls (Markdown), null = noch nicht erzeugt. Schreibt nur der Server. */
  overview: string | null;
  deleted: boolean;
  updatedAt: number;
}

export interface Deck {
  id: string;
  moduleId: string;
  title: string;
  pdfSha256: string;
  pageCount: number;
  status: DeckStatus;
  error: string | null;
  /** Prüfungsorientierte Zusammenfassung (Markdown), Grundlage der Karten. */
  summary: string | null;
  /** Glossar, Übungen und Hinweise (null = noch nicht erzeugt). Schreibt nur der Server. */
  kit: StudyKit | null;
  /** Notes, die nicht klausurrelevant sind (leer = alle bzw. noch nicht eingestuft). */
  extraNotes: string[];
  position: number;
  deleted: boolean;
  updatedAt: number;
}

export interface Slide {
  deckId: string;
  page: number;
  text: string;
  image: string;
}

export interface Note {
  id: string;
  deckId: string;
  kind: NoteKind;
  front: string;
  back: string;
  slideRefs: number[];
  frontImagePage: number | null;
  tags: string[];
  source: NoteSource;
  position: number;
  deleted: boolean;
  updatedAt: number;
  /** Deutsche Fassung, null = (noch) nicht übersetzt. Schreibt nur der Server. */
  frontDe: string | null;
  backDe: string | null;
}

export interface Card {
  id: string;
  noteId: string;
  ordinal: number;
  suspended: boolean;
  deleted: boolean;
  updatedAt: number;
}

export interface RevlogEntry {
  id: string;
  cardId: string;
  /** 1–4 = Bewertung, 0 = Rücknahme-Eintrag (dann ist `revokes` gesetzt). */
  rating: 0 | Grade;
  reviewedAt: number;
  durationMs: number;
  deviceId: string;
  revokes: string | null;
}

export interface CardState {
  due: number;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  learningSteps: number;
  state: FsrsStateCode;
  lastReview: number | null;
}

export interface Scope {
  moduleId?: string;
  deckId?: string;
  /** Neue Karten aller Foliensätze gemischt statt in Folienreihenfolge. */
  shuffle?: boolean;
}

export interface QueueCounts {
  learning: number;
  review: number;
  new: number;
}

export interface StudyCard {
  cardId: string;
  noteId: string;
  deckId: string;
  kind: NoteKind;
  /** Fertiges Markdown der Vorderseite (bei Lücken bereits gerendert). */
  front: string;
  /** Fertiges Markdown der Rückseite. */
  back: string;
  /** Deutsche Fassung von `front`/`back`, null = nicht übersetzt. */
  frontDe: string | null;
  backDe: string | null;
  frontImagePage: number | null;
  slides: number[];
  moduleName: string;
  deckTitle: string;
  intervals: Record<Grade, string>;
  /** Rohinhalt der Note zum Bearbeiten. */
  noteFront: string;
  noteBack: string;
}

export interface GlossaryEntry {
  term: string;
  def: string;
  /** „Merken“: worauf es in der Klausur ankommt, leer = nichts Besonderes. */
  remember: string;
  example: string;
  related: string[];
  slides: number[];
}

/** mc/scenario/data: genau eine richtige Antwort, ms: mehrere. Optionen stehen in beliebiger Reihenfolge. */
export type ExerciseType = 'mc' | 'ms' | 'tf' | 'cloze' | 'match' | 'order' | 'scenario' | 'data';

export interface Exercise {
  id: string;
  type: ExerciseType;
  diff: 1 | 2 | 3;
  /** Frage; bei tf die Aussage, bei cloze der Text mit {{Antwort|Alternative}}. */
  q: string;
  scenario: string;
  table: { head: string[]; rows: string[][] } | null;
  options: string[];
  answers: number[];
  truth: boolean | null;
  pairs: [string, string][];
  /** order: Schritte in richtiger Reihenfolge. */
  items: string[];
  explain: string;
  slides: number[];
}

export interface SlideIssue {
  slides: number[];
  kind: string;
  text: string;
}

export interface StudyKit {
  glossary: GlossaryEntry[];
  exercises: Exercise[];
  issues: SlideIssue[];
  createdAt: number;
}
