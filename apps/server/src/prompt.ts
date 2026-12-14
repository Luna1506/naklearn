import { CardsOutputSchema, EssentialOutputSchema, KitOutputSchema, SummaryOutputSchema, TranslationOutputSchema, type Language, type Note, type NoteKind } from '@naklearn/core';
import { z } from 'zod';

/** JSON-Schema ohne `$schema`-Angabe: claude validiert nur gegen seinen Standard-Draft. */
function jsonSchemaOf(schema: z.ZodType): object {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return rest;
}

export const summaryJsonSchema: object = jsonSchemaOf(SummaryOutputSchema);
export const cardsJsonSchema: object = jsonSchemaOf(CardsOutputSchema);
export const translateJsonSchema: object = jsonSchemaOf(TranslationOutputSchema);
export const kitJsonSchema: object = jsonSchemaOf(KitOutputSchema);
export const essentialJsonSchema: object = jsonSchemaOf(EssentialOutputSchema);

/** Folien, die Claude als Bild ansehen darf. */
export interface PromptFigure {
  page: number;
  imagePath: string;
}

export interface SummaryPromptInput {
  language: Language;
  deckTitle: string;
  slides: { page: number; text: string }[];
  figures: PromptFigure[];
}

export interface CardsPromptInput {
  language: Language;
  deckTitle: string;
  summary: string;
  slides: { page: number; text: string }[];
  maxCards: number;
  figures: PromptFigure[];
}

export interface GapsPromptInput {
  language: Language;
  deckTitle: string;
  slides: { page: number; text: string }[];
  existing: { front: string; back: string; slides: number[] }[];
  maxCards: number;
  figures: PromptFigure[];
}

const FIGURE_TEXT_LIMIT = 200;

/** Textarme Folien (vermutlich Abbildungen), höchstens `max`, ohne Titelfolie, in Folienreihenfolge. */
export function pickFigurePages(slides: { page: number; text: string }[], max: number): number[] {
  return slides
    .filter((s) => s.page > 1 && s.text.trim().length < FIGURE_TEXT_LIMIT)
    .sort((a, b) => a.text.trim().length - b.text.trim().length || a.page - b.page)
    .slice(0, max)
    .map((s) => s.page)
    .sort((a, b) => a - b);
}

function languageRule(language: Language): string {
  return language === 'en'
    ? 'Write everything in English, using the exact technical terms from the slides.'
    : 'Write everything in German. The first time an English technical term from the slides appears, give it in parentheses after the German term, e.g. "Gestaltungsrichtlinien (design guidelines)".';
}

function slidesText(slides: { page: number; text: string }[]): string {
  return slides.map((s) => `=== Slide ${s.page} ===\n${s.text || '(no extractable text)'}`).join('\n\n');
}

const CARD_RULES = `- One learning goal per card, one card per concept – no duplicates, no trivia, no details of examples.
- Answers concise but complete: the definition or core statement plus 1–3 key points; a short example only if it really helps. Markdown allowed.
- Kinds:
  - "qa" (default): question on the front, answer on the back.
  - "cloze": only for a key definition or a short list; at most 2 gaps ({{c1::…}}, {{c2::…}}) that hide the key terms; "back" may hold a one-line explanation or be empty.
  - "diagram": only if one of the listed figures is itself the subject AND the answer is not printed on that slide; set "frontImagePage" to that page. Rarely needed.
- "slides": the page numbers the card is based on. "frontImagePage": null unless diagram. "tags": 1–3 short topic tags.`;

const EXAM_SCOPE = `Exam-relevant: core concepts and definitions, models/frameworks and their parts, processes and their steps, key distinctions and comparisons, important principles.
Not exam-relevant: title, agenda and recap-only slides; course logistics; anecdotes and the storytelling of running examples (only the concept they illustrate counts); history and dates; screenshots and their concrete values; tool/UI details.`;

function figureList(figures: PromptFigure[]): string {
  if (figures.length === 0) return '(none)';
  return figures.map((f) => `p. ${f.page}: ${f.imagePath}`).join('\n');
}

export function buildSummaryPrompt(i: SummaryPromptInput): string {
  const text = slidesText(i.slides);
  return `You are condensing lecture slides into a compact, exam-focused study summary.

Lecture: "${i.deckTitle}"
${languageRule(i.language)}

Keep ONLY what a student needs for the exam: core concepts and definitions, models/frameworks and their parts, processes and their steps, key distinctions and comparisons, important principles.
Skip: title, agenda, outline and recap-only slides; course logistics; anecdotes and running-example storytelling (keep only the concept it illustrates); history and dates; screenshots and their concrete values; tool/UI details; anything repeated.

Format: Markdown, "##" sections in lecture order, short bullets that start with their key term in bold (e.g. "- **Security group**: …"). End every bullet with its slide reference, e.g. "(p. 12)" or "(p. 12–14)". Be concise – no filler, no introduction, no conclusion.

Slides that are mostly a figure (open with the Read tool only if you need the figure to understand the content):
${figureList(i.figures)}

Slides (text extracted from the PDF):

${text}

Return JSON matching the given schema: {"summary": "<markdown>"}.`;
}

export function buildCardsPrompt(i: CardsPromptInput): string {
  return `You are writing spaced-repetition flashcards for an exam from lecture slides and their summary.

Lecture: "${i.deckTitle}"
${languageRule(i.language)}

Goal: every exam-relevant piece of content gets exactly one card – nothing important missing, nothing beyond that.
${EXAM_SCOPE}

Hard limits:
- at most ${i.maxCards} cards in total (a cloze note counts once per gap) – this is a ceiling, not a target.
- at most 2 cards per slide.
- Order the notes by importance (most exam-relevant first); anything beyond the limit is dropped from the end.

Rules:
${CARD_RULES}

Summary (what matters, with slide references):

${i.summary}

Slides (full text, check that nothing exam-relevant from them is missing):

${slidesText(i.slides)}

Figures available for diagram cards:
${figureList(i.figures)}

Return JSON matching the given schema: {"notes": [...]}.`;
}

export function buildGapsPrompt(i: GapsPromptInput): string {
  const existing = i.existing.length
    ? i.existing.map((c, n) => `${n + 1}. [p. ${c.slides.join(', ')}] ${c.front.replace(/\s+/g, ' ')} → ${c.back.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n')
    : '(none)';
  return `You are checking a set of exam flashcards for gaps and writing cards ONLY for what is missing.

Lecture: "${i.deckTitle}"
${languageRule(i.language)}

Go through the slides and find exam-relevant content that NO existing card asks for.
${EXAM_SCOPE}

Write new cards only for those gaps. If everything important is covered, return an empty list – that is a good result.
- Never repeat or rephrase something an existing card already covers.
- at most ${i.maxCards} new cards (a cloze note counts once per gap) – a ceiling, not a target.
- Order the notes by importance (most exam-relevant first); anything beyond the limit is dropped from the end.

Rules:
${CARD_RULES}

Existing cards:
${existing}

Slides (full text):

${slidesText(i.slides)}

Slides that are mostly a figure (open with the Read tool only if you need the figure to judge a gap):
${figureList(i.figures)}

Return JSON matching the given schema: {"notes": [...]}.`;
}

export interface TranslatePromptInput {
  deckTitle: string;
  items: { n: number; kind: NoteKind; front: string; back: string }[];
}

export function buildTranslatePrompt(i: TranslatePromptInput): string {
  const items = i.items.map((it) => `### ${it.n} (${it.kind})\nFRONT:\n${it.front}\nBACK:\n${it.back || '(empty)'}`).join('\n\n');
  return `Translate these flashcards from the lecture "${i.deckTitle}" into German for a German student.

Rules:
- Translate front and back of every card; keep the meaning exact and the wording natural and concise.
- Keep all Markdown (lists, bold, code, tables) and line breaks.
- Cloze markers stay exactly in place: "{{c1::term}}" becomes "{{c1::Begriff}}" – same numbers, same count, translate only the text inside.
- Technical terms: use the usual German term and give the English original in parentheses the first time it appears on a card, e.g. "Vertraulichkeit (confidentiality)". Keep terms that are normally used in English in German too (e.g. "Cloud", "Hypervisor", "Firewall") as they are.
- An empty back stays empty.

Cards:

${items}

Return JSON matching the given schema: {"items": [{"n": <number>, "front": "...", "back": "..."}]} with one item per card.`;
}

export interface ChatPromptInput {
  moduleName: string;
  deckTitle: string;
  note: Pick<Note, 'kind' | 'front' | 'back' | 'frontDe' | 'backDe'>;
  slides: { page: number; text: string; imagePath: string }[];
  messages: { role: 'user' | 'assistant'; content: string }[];
}

export function buildChatPrompt(i: ChatPromptInput): string {
  const german = i.note.frontDe !== null ? `\n\nGerman version:\nFRONT:\n${i.note.frontDe}\nBACK:\n${i.note.backDe || '(empty)'}` : '';
  const slides = i.slides.length
    ? i.slides.map((s) => `=== Slide ${s.page} (image: ${s.imagePath}) ===\n${s.text || '(no extractable text)'}`).join('\n\n')
    : '(none)';
  const history = i.messages.map((m) => `${m.role === 'user' ? 'STUDENT' : 'TUTOR'}: ${m.content}`).join('\n\n');
  return `You are a patient tutor helping a student understand one flashcard while studying for an exam.

Module: "${i.moduleName}" · Lecture: "${i.deckTitle}"

Flashcard (${i.note.kind}${i.note.kind === 'cloze' ? ', {{cN::…}} marks the hidden terms' : ''}):
FRONT:
${i.note.front}
BACK:
${i.note.back || '(empty)'}${german}

Lecture slides this card is based on (open an image with the Read tool only if the figure matters for the question):
${slides}

Conversation so far:

${history}

Answer the student's last message as the TUTOR. Rules:
- Write in German; give technical terms also in English in parentheses where the slides use English.
- Be concise and exam-focused: explain the idea, give a short example or comparison if it helps; stick to what the slides and well-established knowledge say.
- If the question goes beyond the slides, say so briefly before answering.
- Markdown allowed. Reply with the answer text only.`;
}


export interface OverviewPromptInput {
  language: Language;
  moduleName: string;
  decks: { title: string; summary: string }[];
}

/** Eine Seite, die alle Lernzettel eines Moduls verbindet (nur aus den Zusammenfassungen, ohne Folien). */
export function buildOverviewPrompt(i: OverviewPromptInput): string {
  const decks = i.decks.map((d, n) => `=== Lecture ${n + 1}: ${d.title} ===\n${d.summary}`).join('\n\n');
  return `You are writing a one-page exam review that connects all lectures of a course.

Course: "${i.moduleName}"
${languageRule(i.language)}

Below are the study summaries of every lecture, in order. Write Markdown with exactly these four "##" sections (headings in the output language):
1. The big picture: how the lectures build on each other – one bullet per lecture, naming it.
2. Recurring principles: ideas that appear in several lectures, each naming the lectures where they appear.
3. Easily confused: concepts students mix up, each with the point that tells them apart.
4. Exam traps: statements that sound right but are wrong, each with the correction.

Rules: short bullets that start with their key term in bold; refer to lectures by title; use only content from the summaries; no slide references; no introduction, no conclusion; at most about 700 words. Reply with the Markdown only.

${decks}`;
}

export interface KitPromptInput {
  language: Language;
  deckTitle: string;
  summary: string;
  slides: { page: number; text: string }[];
  cards: { front: string; back: string }[];
  maxGlossary: number;
  maxExercises: number;
  maxEssential: number;
  figures: PromptFigure[];
}

/** Lernpaket wie auf einer Lernseite: Glossar, Übungen in acht Typen, Hinweise zu Folienfehlern und die Kernkarten. */
export function buildKitPrompt(i: KitPromptInput): string {
  const cards = i.cards.length
    ? i.cards.map((c, n) => `${n + 1}. ${c.front.replace(/\s+/g, ' ')} → ${c.back.replace(/\s+/g, ' ').slice(0, 200)}`).join('\n')
    : '(none)';
  return `You are building the study kit for one lecture of an exam course: a glossary, practice exercises, notes on slide errors, and a choice of the core flashcards.

Lecture: "${i.deckTitle}"
${languageRule(i.language)}
${EXAM_SCOPE}

1. "glossary": at most ${i.maxGlossary} key terms of this lecture, alphabetical. "def": one or two sentences as the slides define it. "remember": what matters for the exam about it (a distinction, a common mix-up), or "". "example": a short concrete example, or "". "related": other terms of this glossary. "slides": page numbers.

2. "exercises": at most ${i.maxExercises} exam-style exercises covering the whole lecture, mixed types, "diff" 1 (recall), 2 (understanding) or 3 (application/transfer). Every exercise has all fields; fill the ones its type uses and leave the others empty ("", [], null).
  - "mc": "q", 4 "options", "answers" = [index of the one correct option]. Distractors must be plausible and from the same lecture.
  - "ms": "q", 4–6 "options", "answers" = all correct indices (at least 2).
  - "tf": "q" = a statement, "truth" = true/false. Make about half of them false, with a subtle error.
  - "cloze": "q" = a sentence or short definition with 1–3 gaps written {{answer}} or {{answer|accepted alternative}}.
  - "match": "q" = instruction, 3–6 "pairs" of {left, right} (e.g. term → definition, example → category).
  - "order": "q" = instruction, 3–7 "items" in the correct order (only for real sequences: process steps, phases).
  - "scenario": "scenario" = a short realistic situation, "q" = the question, 4 "options", "answers" = [correct index].
  - "data": "q" plus "table" {head, rows} with a small data set or material to interpret, 4 "options", "answers" = correct indices (one or more).
  "explain": why the answer is right (and why tempting wrong answers are wrong), 1–3 sentences. "slides": page numbers.
  Ask about understanding, not about slide trivia. No two exercises test the same fact the same way.
  Options of "mc", "ms", "scenario" and "data": all about equally long and equally detailed. The correct option must not stand out by length, precision or slide wording; give wrong options the same level of detail.

3. "issues": typos, contradictions or misleading statements on the slides that could confuse a student (e.g. a list that says "five" but has six items). "kind": a one-word label in German (e.g. "Tippfehler", "Unstimmigkeit", "Achtung"); "text": the explanation in German. Usually 0–3; return [] if there are none.

4. "essential": the numbers of the existing flashcards below that a student MUST know to pass the exam – the core, not details. At most ${i.maxEssential}, ordered by importance.

Summary (what matters, with slide references):

${i.summary}

Existing flashcards:
${cards}

Slides (full text):

${slidesText(i.slides)}

Slides that are mostly a figure (open with the Read tool only if you need the figure):
${figureList(i.figures)}

Return JSON matching the given schema.`;
}

export interface EssentialPromptInput {
  deckTitle: string;
  summary: string;
  cards: { front: string; back: string }[];
  maxEssential: number;
}

/** Nur die Einstufung: welche vorhandenen Karten sind Kernstoff (günstig, ohne Folientext). */
export function buildEssentialPrompt(i: EssentialPromptInput): string {
  const cards = i.cards.map((c, n) => `${n + 1}. ${c.front.replace(/\s+/g, ' ')} → ${c.back.replace(/\s+/g, ' ').slice(0, 200)}`).join('\n');
  return `You are choosing the core flashcards of one lecture for a student two days before the exam.

Lecture: "${i.deckTitle}"
${EXAM_SCOPE}

Pick the cards a student MUST know to pass the exam – core concepts, definitions, models, processes, key distinctions – not details, examples or trivia. At most ${i.maxEssential}, ordered by importance.

Summary of the lecture (what matters):

${i.summary}

Flashcards:
${cards}

Return JSON matching the given schema: {"essential": [card numbers]}.`;
}
