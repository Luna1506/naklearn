import { describe, expect, it } from 'vitest';
import { blankOk, multiScore, parseCloze, pickBalanced, recordTask, shortTitle, wrongIds } from '../src/kit.ts';

describe('Lernpaket-Logik', () => {
  it('Kurznamen für Foliensätze', () => {
    expect(shortTitle('1. What is HCI and UIUX')).toBe('1 HCI and UIUX');
    expect(shortTitle('3. The process of interaction design (Ch2)')).toBe('3 Process of interaction');
    expect(shortTitle('6. Data analysis, interpretation, and presentations (Ch9)')).toBe('6 Data analysis');
    expect(shortTitle('9. Introducing evaluation (Ch14)')).toBe('9 Evaluation');
    expect(shortTitle('Week 1.pdf')).toBe('Week 1');
  });

  it('Lückentext: Alternativen, kleine Tippfehler, keine vertauschten Antworten, Zahlen exakt', () => {
    const { blanks, parts } = parseCloze('A {{usability|usable}} test with {{5}} users and {{learnability}}.');
    expect(parts.filter((p) => typeof p !== 'string')).toHaveLength(3);
    expect(blankOk('Usable', blanks[0]!, blanks, 0)).toBe(true);
    expect(blankOk('usabilty', blanks[0]!, blanks, 0)).toBe(true);
    expect(blankOk('learnability', blanks[0]!, blanks, 0)).toBe(false);
    expect(blankOk('6', blanks[1]!, blanks, 1)).toBe(false);
    expect(blankOk('', blanks[1]!, blanks, 1)).toBe(false);
  });

  it('Mehrfachauswahl: Teilpunkte, Fehlgriffe ziehen ab', () => {
    expect(multiScore([0, 2], [0, 2])).toBe(1);
    expect(multiScore([0], [0, 2])).toBe(0.5);
    expect(multiScore([0, 1], [0, 2])).toBe(0);
  });

  it('Quiz zieht gleichmäßig aus den Themen', () => {
    const pool = [...Array(10)].map((_, i) => ({ topic: i < 8 ? 'a' : 'b', i }));
    const picked = pickBalanced(pool, 4, () => 0.3);
    expect(picked.filter((x) => x.topic === 'b')).toHaveLength(2);
  });

  it('merkt sich das letzte Ergebnis je Aufgabe', () => {
    const ex = { id: 'e', topic: 't', type: 'mc' } as Parameters<typeof recordTask>[1];
    let p = recordTask({ tasks: {}, quizzes: [] }, ex, 0, 1);
    expect(wrongIds(p)).toEqual(['e']);
    p = recordTask(p, ex, 1, 2);
    expect(p.tasks.e).toMatchObject({ n: 2, ok: 1, last: 'ok' });
    expect(wrongIds(p)).toEqual([]);
  });
});
