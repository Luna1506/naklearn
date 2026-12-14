import { useMemo, useState, type ReactNode } from 'react';
import { collectKit, loadProgress, saveProgress, shuffle, topicsOf, wrongIds, type KitDeck, type KitProgress, type TopicExercise } from './kit.ts';
import { GlossaryView, IssuesList, PracticeView, ProgressView, QuizView, ViewHead, type CardStats } from './KitViews.tsx';
import { Shell, type NavItem } from './Shell.tsx';
import { saveShuffle, storedShuffle } from './StudyView.tsx';

export type HubTab = 'karten' | 'glossar' | 'uebungen' | 'quiz' | 'fortschritt' | 'verwalten';

export interface HubDeck extends KitDeck {
  noteCount: number;
  extraNotes: string[];
  summary: string | null;
}

/** Karteikarten-Bereich: Lernen starten, Schalter „nur essentielle Karten“, Foliensätze einzeln. */
function CardsPane({ decks, stats, essentialOnly, onEssential, onStudy, onSheet, onBrowse, issues }: {
  decks: HubDeck[];
  stats: CardStats | null;
  essentialOnly: boolean;
  onEssential?: (on: boolean) => void;
  onStudy: (deckId?: string) => void;
  onSheet?: (deckId?: string) => void;
  onBrowse?: () => void;
  issues: ReactNode;
}) {
  const classified = decks.filter((d) => d.kit).length;
  const extra = decks.reduce((s, d) => s + d.extraNotes.length, 0);
  const all = decks.reduce((s, d) => s + d.noteCount, 0);
  const [shuffled, setShuffled] = useState(storedShuffle);
  const pickOrder = (on: boolean) => { saveShuffle(on); setShuffled(on); };
  return (
    <section className="view">
      <ViewHead title="Karteikarten">
        Wiederholung nach FSRS: Was du schwer findest, kommt bald wieder, was sitzt, immer seltener. Mit Prüfungsdatum verteilt NAKLearn die neuen Karten so, dass du drei Tage vorher alles gesehen hast.
      </ViewHead>
      <div className="panel study-start">
        <div className="study-start-main">
          <button type="button" className="btn primary big" disabled={!stats?.dueToday} onClick={() => onStudy()}>
            {stats?.dueToday ? `Jetzt lernen · ${stats.dueToday} fällig` : 'Heute nichts mehr fällig'}
          </button>
          {stats && (
            <p className="hint">{stats.new} neu · {stats.learning} lernend · {stats.review} in Wiederholung · {stats.seenPct} % gesehen</p>
          )}
        </div>
        {onEssential && (
          <div className="mode-switch" role="radiogroup" aria-label="Kartenumfang">
            <button type="button" role="radio" aria-checked={essentialOnly} disabled={!extra} onClick={() => onEssential(true)}>
              <b>Essentiell für die Klausur</b>
              <small>{extra ? `${all - extra} Kernkarten` : 'nach dem Lernpaket verfügbar'}</small>
            </button>
            <button type="button" role="radio" aria-checked={!essentialOnly} onClick={() => onEssential(false)}>
              <b>Alles an Inhalt</b>
              <small>{all} Karten</small>
            </button>
          </div>
        )}
        <div className="mode-switch" role="radiogroup" aria-label="Reihenfolge neuer Karten">
          <button type="button" role="radio" aria-checked={!shuffled} onClick={() => pickOrder(false)}>
            <b>Chronologisch</b>
            <small>Foliensatz für Foliensatz</small>
          </button>
          <button type="button" role="radio" aria-checked={shuffled} onClick={() => pickOrder(true)}>
            <b>Zufällig</b>
            <small>alle Foliensätze gemischt</small>
          </button>
        </div>
        {onEssential && classified < decks.length && classified > 0 && (
          <p className="hint">{decks.length - classified} Foliensätze sind noch nicht eingestuft; ihre Karten zählen immer mit.</p>
        )}
      </div>
      <div className="panel">
        <h3>Foliensätze</h3>
        <ul className="deck-list">
          {decks.map((d, i) => (
            <li key={d.id} data-topic={(i % 10) + 1}>
              <span className="dot" aria-hidden="true" />
              <span className="deck-title">{d.title}</span>
              <span className="hint">{d.noteCount} Karten{d.extraNotes.length ? `, ${d.noteCount - d.extraNotes.length} essentiell` : ''}</span>
              <span className="deck-actions">
                {onSheet && d.summary && <button type="button" className="btn small ghost" onClick={() => onSheet(d.id)}>Lernzettel</button>}
                <button type="button" className="btn small" disabled={!d.noteCount} onClick={() => onStudy(d.id)}>Lernen</button>
              </span>
            </li>
          ))}
          {!decks.length && <li className="hint">Noch keine Foliensätze.</li>}
        </ul>
        {onBrowse && <button type="button" className="btn ghost small" onClick={onBrowse}>Alle Karten durchsuchen</button>}
      </div>
      {issues}
    </section>
  );
}

function KitMissing({ manage }: { manage: boolean }) {
  return (
    <section className="view">
      <div className="empty">
        Für dieses Modul gibt es noch kein Lernpaket (Glossar, Übungen, Quiz).
        {manage ? ' Unter „Verwalten“ kannst du es erzeugen lassen.' : ' Es lässt sich in der Weboberfläche unter „Verwalten“ erzeugen und kommt dann per Sync aufs Handy.'}
      </div>
    </section>
  );
}

/**
 * Ein Modul als Lernseite: Karteikarten, Glossar, Übungen nach Typ, Zufallsquiz, Fortschritt und (im Studio) Verwalten.
 * Übungsfortschritt liegt je Gerät im localStorage, der Kartenstand kommt vom Aufrufer.
 */
export function ModuleHub(p: {
  moduleId: string;
  name: string;
  subtitle?: string;
  back: { label: string; href: string };
  decks: HubDeck[];
  stats: CardStats | null;
  tab: HubTab;
  onTab: (t: HubTab) => void;
  essentialOnly: boolean;
  onEssential?: (on: boolean) => void;
  onStudy: (deckId?: string) => void;
  onSheet?: (deckId?: string) => void;
  onBrowse?: () => void;
  manage?: ReactNode;
  manageLabel?: string;
  foot?: ReactNode;
}) {
  const topics = useMemo(() => topicsOf(p.decks), [p.decks]);
  const kit = useMemo(() => collectKit(p.decks), [p.decks]);
  const [progress, setProgressState] = useState<KitProgress>(() => loadProgress(p.moduleId));
  const [quizStart, setQuizStart] = useState<{ tasks: TopicExercise[]; title: string; n: number } | null>(null);
  const setProgress = (x: KitProgress) => { setProgressState(x); saveProgress(p.moduleId, x); };
  const hasKit = kit.exercises.length > 0 || kit.glossary.length > 0;
  const cardsTotal = p.stats?.total ?? p.decks.reduce((s, d) => s + d.noteCount, 0);

  const nav: NavItem[] = [
    { id: 'karten', label: 'Karteikarten', count: p.stats?.dueToday ? `${p.stats.dueToday} fällig` : cardsTotal },
    { id: 'glossar', label: 'Glossar', count: kit.glossary.length || undefined },
    { id: 'uebungen', label: 'Übungen nach Typ', count: kit.exercises.length || undefined },
    { id: 'quiz', label: 'Zufallsquiz' },
    { id: 'fortschritt', label: 'Fortschritt' },
    ...(p.onSheet && p.decks.some((d) => d.summary) ? [{ id: 'lernzettel', label: 'Lernzettel' }] : []),
    ...(p.manage ? [{ id: 'verwalten', label: p.manageLabel ?? 'Verwalten' }] : []),
  ].map((n) => ({ ...n, onClick: () => (n.id === 'lernzettel' ? p.onSheet!() : p.onTab(n.id as HubTab)) }));

  let pane: ReactNode;
  const issues = <IssuesList issues={kit.issues} topics={topics} />;
  if (p.tab === 'verwalten' && p.manage) pane = p.manage;
  else if (p.tab === 'karten') {
    pane = <CardsPane decks={p.decks} stats={p.stats} essentialOnly={p.essentialOnly} onEssential={p.onEssential} onStudy={p.onStudy} onSheet={p.onSheet} onBrowse={p.onBrowse} issues={issues} />;
  } else if (!hasKit) pane = <KitMissing manage={!!p.manage} />;
  else if (p.tab === 'glossar') pane = <GlossaryView terms={kit.glossary} topics={topics} />;
  else if (p.tab === 'uebungen') pane = <PracticeView exercises={kit.exercises} topics={topics} progress={progress} onProgress={setProgress} />;
  else if (p.tab === 'quiz') {
    pane = <QuizView key={quizStart?.n ?? 0} exercises={kit.exercises} topics={topics} progress={progress} onProgress={setProgress} start={quizStart} />;
  } else {
    pane = (
      <ProgressView
        exercises={kit.exercises} topics={topics} progress={progress} onProgress={setProgress} cards={p.stats}
        onWrongQuiz={() => {
          const ids = new Set(wrongIds(progress));
          setQuizStart({ tasks: shuffle(kit.exercises.filter((e) => ids.has(e.id))), title: 'Wiederholung: falsch beantwortete Aufgaben', n: Date.now() });
          p.onTab('quiz');
        }}
      />
    );
  }

  return (
    <Shell title={p.name} subtitle={p.subtitle} back={p.back} nav={nav} selected={p.tab} foot={p.foot}>
      {pane}
    </Shell>
  );
}

