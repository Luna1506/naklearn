import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StudySheet } from '../src/StudySheet.tsx';

const decks = [
  { id: 'd1', title: 'IAM', summary: '## Roles\n- **Trust policy**: who may assume (p. 21–22)\n\n## MFA\n- **MFA**: authentication only (p. 15)' },
  { id: 'd2', title: 'VPC', summary: '## NACL\n- **NACL**: stateless (p. 17)' },
];

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, get length() { return m.size; } };
}

const setup = (storage = memoryStorage()) => render(
  <StudySheet decks={decks} overview="## Big picture" again={[{ deckId: 'd1', slideRefs: [22], again: 3 }]} slideUrl={(d, p) => `/s/${d}/${p}.jpg`} storage={storage} />,
);

describe('StudySheet', () => {
  it('zeigt je Abschnitt einen zugeklappten Block, Foliensatz-Titel und Schwachstellen', () => {
    const { container, getByText, getByRole } = setup();
    const sections = container.querySelectorAll('details.sheet-section');
    expect(sections).toHaveLength(3);
    expect([...sections].every((d) => !(d as HTMLDetailsElement).open)).toBe(true);
    expect(getByRole('heading', { name: 'VPC' })).toBeTruthy();
    expect(getByText('3× Nochmal')).toBeTruthy();
    expect(getByText('Übersicht über alle Foliensätze')).toBeTruthy();
  });

  it('sucht über alle Lernzettel und klappt Treffer auf; „Nur Schwachstellen“ filtert', () => {
    const { container, getByLabelText, getByText } = setup();
    fireEvent.change(getByLabelText('Lernzettel durchsuchen'), { target: { value: 'stateless' } });
    const hits = container.querySelectorAll<HTMLDetailsElement>('details.sheet-section');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.open).toBe(true);
    fireEvent.change(getByLabelText('Lernzettel durchsuchen'), { target: { value: '' } });
    fireEvent.click(getByText('Nur Schwachstellen'));
    expect(container.querySelectorAll('details.sheet-section')).toHaveLength(1);
    expect(container.querySelector('.sheet-heading')!.textContent).toBe('Roles');
  });

  it('lässt sich auf einen Foliensatz einschränken und zurück auf alle', () => {
    const { container, getByLabelText, queryByText } = render(
      <StudySheet decks={decks} deckId="d2" overview="## Big picture" slideUrl={() => ''} storage={memoryStorage()} />,
    );
    expect(container.querySelectorAll('details.sheet-section')).toHaveLength(1);
    expect(queryByText('Übersicht über alle Foliensätze')).toBeNull();
    fireEvent.change(getByLabelText('Foliensatz'), { target: { value: '' } });
    expect(container.querySelectorAll('details.sheet-section')).toHaveLength(3);
  });

  it('macht bei älteren Zusammenfassungen den Begriff vor dem Doppelpunkt fett, sonst nichts', () => {
    const { container } = render(<StudySheet decks={[{ id: 'd', title: 'D', summary: '## A\n- IAM role: temp creds\n- **SG**: stateful\n- no colon here' }]} slideUrl={() => ''} storage={memoryStorage()} />);
    expect([...container.querySelectorAll('li > strong')].map((e) => e.textContent)).toEqual(['IAM role', 'SG']);
  });

  it('Folienverweise öffnen die erste Folie des Bereichs', () => {
    const { container } = setup();
    const ref = container.querySelector<HTMLButtonElement>('button.page-ref')!;
    expect(ref.textContent).toBe('(p. 21–22)');
    fireEvent.click(ref);
    expect(container.querySelector('.lightbox img')!.getAttribute('src')).toBe('/s/d1/21.jpg');
  });

  it('Abfragen verdeckt Punkte bis zum Antippen; „kann ich“ bleibt gespeichert', () => {
    const storage = memoryStorage();
    const { container, getByText, getAllByText, unmount } = setup(storage);
    fireEvent.click(getByText('Abfragen'));
    expect(container.querySelector('.sheet')!.classList.contains('quiz')).toBe(true);
    const li = container.querySelector('li')!;
    fireEvent.click(li);
    expect(li.classList.contains('shown')).toBe(true);
    fireEvent.click(getAllByText('Kann ich')[0]!);
    expect(getByText('1 von 3 Abschnitten kann ich')).toBeTruthy();
    unmount();
    expect(setup(storage).getByText('1 von 3 Abschnitten kann ich')).toBeTruthy();
  });
});
