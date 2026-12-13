import { z } from 'zod';

export const GeneratedNoteSchema = z.object({
  kind: z.enum(['qa', 'cloze', 'diagram']),
  front: z.string().min(1),
  back: z.string(),
  slides: z.array(z.number().int()).min(1),
  frontImagePage: z.number().int().nullable(),
  tags: z.array(z.string()),
});

export const SummaryOutputSchema = z.object({
  summary: z.string().min(1),
});

export const CardsOutputSchema = z.object({
  notes: z.array(GeneratedNoteSchema),
});

export const TranslationOutputSchema = z.object({
  items: z.array(z.object({ n: z.number().int(), front: z.string(), back: z.string() })),
});

export type GeneratedNote = z.infer<typeof GeneratedNoteSchema>;
export type SummaryOutput = z.infer<typeof SummaryOutputSchema>;
export type CardsOutput = z.infer<typeof CardsOutputSchema>;
export type TranslationOutput = z.infer<typeof TranslationOutputSchema>;

/** Lernpaket eines Foliensatzes. Alle Felder sind Pflicht (leer statt weggelassen), das Prüfen je Typ übernimmt der Server. */
export const KitOutputSchema = z.object({
  glossary: z.array(z.object({
    term: z.string(), def: z.string(), remember: z.string(), example: z.string(),
    related: z.array(z.string()), slides: z.array(z.number().int()),
  })),
  exercises: z.array(z.object({
    type: z.enum(['mc', 'ms', 'tf', 'cloze', 'match', 'order', 'scenario', 'data']),
    diff: z.number().int(),
    q: z.string(),
    scenario: z.string(),
    table: z.object({ head: z.array(z.string()), rows: z.array(z.array(z.string())) }).nullable(),
    options: z.array(z.string()),
    answers: z.array(z.number().int()),
    truth: z.boolean().nullable(),
    pairs: z.array(z.object({ left: z.string(), right: z.string() })),
    items: z.array(z.string()),
    explain: z.string(),
    slides: z.array(z.number().int()),
  })),
  issues: z.array(z.object({ slides: z.array(z.number().int()), kind: z.string(), text: z.string() })),
  essential: z.array(z.number().int()),
});

export type KitOutput = z.infer<typeof KitOutputSchema>;

/** Gespeichertes bzw. importiertes Lernpaket (z. B. aus einer selbst gebauten Lernseite). */
export const StudyKitSchema = z.object({
  glossary: z.array(z.object({
    term: z.string().min(1), def: z.string(), remember: z.string().default(''), example: z.string().default(''),
    related: z.array(z.string()).default([]), slides: z.array(z.number().int()).default([]),
  })),
  exercises: z.array(z.object({
    id: z.string().min(1),
    type: z.enum(['mc', 'ms', 'tf', 'cloze', 'match', 'order', 'scenario', 'data']),
    diff: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    q: z.string().min(1),
    scenario: z.string().default(''),
    table: z.object({ head: z.array(z.string()), rows: z.array(z.array(z.string())) }).nullable().default(null),
    options: z.array(z.string()).default([]),
    answers: z.array(z.number().int()).default([]),
    truth: z.boolean().nullable().default(null),
    pairs: z.array(z.tuple([z.string(), z.string()])).default([]),
    items: z.array(z.string()).default([]),
    explain: z.string().default(''),
    slides: z.array(z.number().int()).default([]),
  })),
  issues: z.array(z.object({ slides: z.array(z.number().int()).default([]), kind: z.string(), text: z.string() })).default([]),
  createdAt: z.number().default(0),
});

export const KitImportSchema = z.object({
  format: z.literal('naklearn-kit'),
  decks: z.array(z.object({ number: z.number().int().optional(), title: z.string().optional(), kit: StudyKitSchema })).min(1),
});

export const EssentialOutputSchema = z.object({ essential: z.array(z.number().int()) });
