import { againCount, expandPages, PAGE_REF_RE, splitSheet } from '@naklearn/core';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Lightbox } from './Lightbox.tsx';
import { renderMarkdown } from './Markdown.tsx';

export interface SheetDeck {
  id: string;
  title: string;
  summary: string | null;
}

export interface AgainCard {
  deckId: string;
  slideRefs: number[];
  again: number;
}

interface Section {
  key: string;
  deckId: string;
  heading: string;
  html: string;
  text: string;
  again: number;
}

const KNOWN_KEY = 'naklearn:sheet-known';

/** Folienverweise im (bereits bereinigten) HTML werden zu Knöpfen; eingefügt werden nur Ziffern und Satzzeichen. */
function linkPageRefs(html: string): string {
  return html.replace(PAGE_REF_RE, (ref, list: string) => `<button type="button" class="page-ref" data-page="${expandPages(list)[0]}">${ref}</button>`);
}

/** Ältere Zusammenfassungen ohne fetten Begriff: „Begriff: Erklärung“ – der Teil vor dem Doppelpunkt bleibt beim Abfragen sichtbar. */
function boldLeadTerms(html: string): string {
  return html.replace(/<li>(\s*<p>)?([^<:]{1,60}):/g, (_m, p: string | undefined, term: string) => `<li>${p ?? ''}<strong>${term}</strong>:`);
}

function loadKnown(storage: Storage | undefined): Set<string> {
  try {
    return new Set(JSON.parse(storage?.getItem(KNOWN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/**
 * Lernzettel aus den Zusammenfassungen: je "##"-Abschnitt ein aufklappbarer Block, mit Suche, Abfragemodus,
 * „kann ich“-Haken, Schwachstellen aus den Kartenbewertungen und klickbaren Folienverweisen.
 */
export function StudySheet({
  decks,
  deckId,
  overview,
  again = [],
  slideUrl,
  printable = false,
  storage = typeof localStorage === 'undefined' ? undefined : localStorage,
}: {
  decks: SheetDeck[];
  /** Anfangs nur diesen Foliensatz zeigen; umschaltbar auf alle. */
  deckId?: string;
  overview?: string | null;
  again?: AgainCard[];
  slideUrl: (deckId: string, page: number) => string;
  printable?: boolean;
  /** shortcut: „kann ich“ liegt nur auf diesem Gerät (localStorage) – bei Bedarf später über den Sync teilen. */
  storage?: Storage;
}) {
  const sections = useMemo(() => {
    const byDeck = new Map<string, Section[]>();
    for (const d of decks) {
      const cards = again.filter((c) => c.deckId === d.id);
      byDeck.set(d.id, splitSheet(d.summary ?? '').map((s) => ({
        key: `${d.id}:${s.heading}`,
        deckId: d.id,
        heading: s.heading,
        html: linkPageRefs(boldLeadTerms(renderMarkdown(s.body))),
        text: `${s.heading}\n${s.body}`.toLowerCase(),
        again: againCount(s.pages, cards),
      })));
    }
    return byDeck;
  }, [decks, again]);
  const [only, setOnly] = useState(deckId ?? '');
  const active = only ? decks.filter((d) => d.id === only) : decks;
  const all = active.flatMap((d) => sections.get(d.id) ?? []);
  const overviewHtml = useMemo(() => (overview ? renderMarkdown(overview) : ''), [overview]);

  const [open, setOpen] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [quiz, setQuiz] = useState(false);
  const [weakOnly, setWeakOnly] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [known, setKnown] = useState(() => loadKnown(storage));
  const [slide, setSlide] = useState<{ deckId: string; page: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!printing) return;
    window.print();
    setPrinting(false);
  }, [printing]);

  const q = query.trim().toLowerCase();
  const visible = (s: Section) => (!q || s.text.includes(q)) && (!weakOnly || s.again > 0);
  const shown = all.filter(visible);
  const isOpen = (s: Section) => printing || q !== '' || open.has(s.key);

  function toggleKnown(key: string, value: boolean) {
    const next = new Set(known);
    if (value) next.add(key);
    else next.delete(key);
    setKnown(next);
    storage?.setItem(KNOWN_KEY, JSON.stringify([...next]));
  }

  function startQuiz(on: boolean) {
    root.current?.querySelectorAll('li.shown').forEach((li) => li.classList.remove('shown'));
    setQuiz(on);
  }

  function onBodyClick(e: MouseEvent, deckId: string) {
    const target = e.target as HTMLElement;
    const ref = target.closest<HTMLElement>('button.page-ref');
    if (ref && !(quiz && ref.closest('li:not(.shown)'))) {
      setSlide({ deckId, page: Number(ref.dataset.page) });
      return;
    }
    if (quiz) target.closest('li')?.classList.toggle('shown');
  }

  const knownCount = all.filter((s) => known.has(s.key)).length;
  const multi = active.length > 1;

  return (
    <div ref={root} className={`sheet ${quiz ? 'quiz' : ''}`}>
      <div className="sheet-toolbar">
        {decks.length > 1 && (
          <select value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Foliensatz">
            <option value="">Alle Foliensätze</option>
            {decks.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select>
        )}
        <input type="search" placeholder="Lernzettel durchsuchen …" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Lernzettel durchsuchen" />
        <button onClick={() => setOpen(new Set(shown.map((s) => s.key)))}>Alles aufklappen</button>
        <button onClick={() => setOpen(new Set())}>Alles zuklappen</button>
        <button aria-pressed={quiz} className={quiz ? 'primary' : ''} onClick={() => startQuiz(!quiz)}
          title="Nur die fett gedruckten Begriffe sind zu sehen – Punkt antippen, um ihn aufzudecken">
          Abfragen
        </button>
        <label className="sheet-check"><input type="checkbox" checked={weakOnly} onChange={(e) => setWeakOnly(e.target.checked)} /> Nur Schwachstellen</label>
        {printable && <button onClick={() => { startQuiz(false); setPrinting(true); }}>Drucken</button>}
        <span className="muted small sheet-progress">{knownCount} von {all.length} Abschnitten kann ich</span>
      </div>

      {overviewHtml && !only && !q && !weakOnly && (
        <details className="sheet-overview">
          <summary>Übersicht über alle Foliensätze</summary>
          <div className="md" dangerouslySetInnerHTML={{ __html: overviewHtml }} />
        </details>
      )}

      {active.map((d) => {
        const list = (sections.get(d.id) ?? []).filter(visible);
        if (list.length === 0) return null;
        return (
          <section key={d.id} className="sheet-deck">
            {multi && <h2>{d.title}</h2>}
            {list.map((s) => (
              <details
                key={s.key}
                className={`sheet-section ${known.has(s.key) ? 'known' : ''}`}
                open={isOpen(s)}
                onToggle={(e) => {
                  const now = e.currentTarget.open;
                  if (now === open.has(s.key) || printing || q) return;
                  const next = new Set(open);
                  if (now) next.add(s.key);
                  else next.delete(s.key);
                  setOpen(next);
                }}
              >
                <summary>
                  <span className="sheet-heading">{s.heading || 'Allgemein'}</span>
                  {s.again > 0 && (
                    <span className={`badge weak ${s.again >= 3 ? 'weak-high' : ''}`} title="So oft hast du Karten zu diesen Folien mit „Nochmal“ bewertet">
                      {s.again}× Nochmal
                    </span>
                  )}
                  {known.has(s.key) && <span className="badge known-badge">kann ich</span>}
                </summary>
                <div className="md sheet-body" onClick={(e) => onBodyClick(e, d.id)} dangerouslySetInnerHTML={{ __html: s.html }} />
                <label className="sheet-check sheet-known">
                  <input type="checkbox" checked={known.has(s.key)} onChange={(e) => toggleKnown(s.key, e.target.checked)} /> Kann ich
                </label>
              </details>
            ))}
          </section>
        );
      })}

      {all.length === 0 && <p className="muted">Noch keine Lernzettel – sie entstehen beim Erzeugen der Karten aus der Zusammenfassung.</p>}
      {all.length > 0 && shown.length === 0 && <p className="muted">Keine Treffer.</p>}
      {slide && <Lightbox src={slideUrl(slide.deckId, slide.page)} alt={`Folie ${slide.page}`} onClose={() => setSlide(null)} />}
    </div>
  );
}
