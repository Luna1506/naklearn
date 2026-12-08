import { describe, expect, it } from 'vitest';
import { againCount, pageRefs, splitSheet } from '../src/sheet.ts';

describe('Lernzettel', () => {
  it('liest Folienverweise in allen Schreibweisen', () => {
    expect(pageRefs('a (p. 12) b (p. 3–5) c (pp. 7, 9-10) d (S. 2) e (Folie 1)')).toEqual([1, 2, 3, 4, 5, 7, 9, 10, 12]);
    expect(pageRefs('kein Verweis (pages) (p.)')).toEqual([]);
  });

  it('zerlegt eine Zusammenfassung in ihre ##-Abschnitte', () => {
    const s = splitSheet('Einleitung (p. 1)\n\n## IAM\n- **Role**: temp creds (p. 3)\n\n## VPC\n- SG (p. 5–6)\n### Detail\n- x');
    expect(s).toEqual([
      { heading: '', body: 'Einleitung (p. 1)', pages: [1] },
      { heading: 'IAM', body: '- **Role**: temp creds (p. 3)', pages: [3] },
      { heading: 'VPC', body: '- SG (p. 5–6)\n### Detail\n- x', pages: [5, 6] },
    ]);
    expect(splitSheet('')).toEqual([]);
    expect(splitSheet('## Nur Titel')).toEqual([{ heading: 'Nur Titel', body: '', pages: [] }]);
  });

  it('zählt „Nochmal“ der Karten, die einen Abschnitt betreffen, je Karte einmal', () => {
    const cards = [{ slideRefs: [3, 4], again: 2 }, { slideRefs: [9], again: 5 }, { slideRefs: [4], again: 1 }];
    expect(againCount([3, 4], cards)).toBe(3);
    expect(againCount([1], cards)).toBe(0);
  });
});
