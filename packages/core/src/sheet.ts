/** Lernzettel = die Zusammenfassung eines Foliensatzes, zerlegt in ihre "##"-Abschnitte. */
export interface SheetSection {
  /** Leer beim Text vor der ersten Überschrift. */
  heading: string;
  body: string;
  /** Alle Folien, auf die der Abschnitt verweist, z. B. "(p. 12–14)". */
  pages: number[];
}

/** Folienverweis wie "(p. 12)", "(p. 12–14)", "(pp. 3, 5)" oder "(S. 7)"; Gruppe 1 = die Nummern. */
export const PAGE_REF_RE = /\((?:pp?|S|Folie)\.?\s*(\d+(?:\s*[–-]\s*\d+)?(?:\s*,\s*\d+(?:\s*[–-]\s*\d+)?)*)\)/g;

/** Seitennummern einer Verweisliste wie "12–14, 17". */
export function expandPages(list: string): number[] {
  const out: number[] = [];
  for (const part of list.split(',')) {
    const [a, b = a] = part.split(/[–-]/).map((x) => Number(x.trim()));
    for (let p = a!; p <= Math.min(b!, a! + 100); p++) out.push(p);
  }
  return out;
}

export function pageRefs(text: string): number[] {
  const pages = new Set<number>();
  for (const m of text.matchAll(PAGE_REF_RE)) for (const p of expandPages(m[1]!)) pages.add(p);
  return [...pages].sort((x, y) => x - y);
}

export function splitSheet(markdown: string): SheetSection[] {
  const [intro = '', ...parts] = markdown.split(/^##[ \t]+/m);
  const sections: SheetSection[] = [];
  if (intro.trim()) sections.push({ heading: '', body: intro.trim(), pages: pageRefs(intro) });
  for (const part of parts) {
    const nl = part.indexOf('\n');
    const heading = (nl < 0 ? part : part.slice(0, nl)).trim();
    const body = nl < 0 ? '' : part.slice(nl + 1).trim();
    sections.push({ heading, body, pages: pageRefs(body) });
  }
  return sections;
}

/** Wie oft Karten zu diesen Folien mit „Nochmal“ bewertet wurden (Karten mit mehreren passenden Folien zählen einmal). */
export function againCount(pages: number[], cards: { slideRefs: number[]; again: number }[]): number {
  const set = new Set(pages);
  return cards.reduce((sum, c) => sum + (c.slideRefs.some((p) => set.has(p)) ? c.again : 0), 0);
}
