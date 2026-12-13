import type { ExerciseType } from '@naklearn/core';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ExerciseView, slidesLabel, TopicTag } from './ExerciseView.tsx';
import {
  DIFFS, pct, pickBalanced, recordTask, shuffle, TASK_TYPES, typeName, wrongIds,
  type KitProgress, type Topic, type TopicExercise, type TopicIssue, type TopicTerm,
} from './kit.ts';
import { Rich } from './Markdown.tsx';

export function ViewHead({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="view-head"><h2>{title}</h2>{children && <p>{children}</p>}</div>;
}

const fmt = (x: number) => (x % 1 ? x.toFixed(1).replace('.', ',') : String(x));
const topicMap = (topics: Topic[]) => new Map(topics.map((t) => [t.id, t]));

function TopicChips({ topics, value, onChange, label }: { topics: Topic[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      <button type="button" className="chip" aria-pressed={value === 'all'} onClick={() => onChange('all')}>Alle Themen</button>
      {topics.map((t) => (
        <button key={t.id} type="button" className="chip" data-topic={t.color} aria-pressed={value === t.id} onClick={() => onChange(t.id)} title={t.title}>
          <span className="dot" aria-hidden="true" />{t.short}
        </button>
      ))}
    </div>
  );
}

function Checks<T extends string | number>({ items, value, onChange, label, topics }: {
  items: { id: T; name: string; color?: number }[]; value: T[]; onChange: (v: T[]) => void; label: string; topics?: boolean;
}) {
  return (
    <fieldset>
      <legend className="legend">{label}</legend>
      <div className="checks">
        {items.map((x) => (
          <label key={String(x.id)} data-topic={x.color}>
            <input type="checkbox" checked={value.includes(x.id)} onChange={(e) => onChange(e.target.checked ? [...value, x.id] : value.filter((v) => v !== x.id))} />
            {topics && <span className="dot" aria-hidden="true" />}{x.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// ---------- Glossar ----------

const glossId = (term: string) => `gl-${term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

export function GlossaryView({ terms, topics }: { terms: TopicTerm[]; topics: Topic[] }) {
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState('all');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [flash, setFlash] = useState<string | null>(null);
  const tm = topicMap(topics);
  const s = q.trim().toLowerCase();
  const items = terms.filter((g) => topic === 'all' || g.topic === topic).map((g) => {
    const top = `${g.term} ${g.def}`.toLowerCase().includes(s);
    const deep = !top && [g.remember, g.example, g.related.join(' ')].join(' ').toLowerCase().includes(s);
    return { g, hit: !s || top || deep, deep };
  }).filter((x) => x.hit);
  const letters: string[] = [];
  for (const { g } of items) {
    const L = /[a-z]/i.test(g.term[0] ?? '') ? g.term[0]!.toUpperCase() : '#';
    if (!letters.includes(L)) letters.push(L);
  }

  function jump(term: string) {
    const target = terms.find((g) => g.term.toLowerCase() === term.toLowerCase());
    if (!target) return;
    if (!items.some((x) => x.g === target)) { setQ(''); setTopic('all'); }
    const id = glossId(target.term);
    setOpen((o) => new Set(o).add(id));
    setFlash(id);
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  let cur: string | null = null;
  return (
    <section className="view">
      <ViewHead title="Glossar">
        {terms.length} Begriffe aus den Folien, alphabetisch. Klicke einen Begriff an, um „Merken“, Beispiel und verwandte Begriffe zu sehen.
      </ViewHead>
      <div className="gloss-tools">
        <input type="search" placeholder="Glossar durchsuchen" aria-label="Glossar durchsuchen" value={q} onChange={(e) => setQ(e.target.value)} />
        <TopicChips topics={topics} value={topic} onChange={setTopic} label="Nach Foliensatz filtern" />
        <div className="row spread">
          <nav className="letters" aria-label="Sprung zu Anfangsbuchstabe">
            {letters.map((L) => (
              <a key={L} href={`#gl-letter-${L}`} onClick={(e) => { e.preventDefault(); document.getElementById(`gl-letter-${L}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{L}</a>
            ))}
          </nav>
          <p className="hint" aria-live="polite">{items.length} von {terms.length} Begriffen</p>
        </div>
      </div>
      {!items.length && <div className="empty">Kein Begriff passt zu deiner Suche. Versuche ein kürzeres Wort oder wähle „Alle Themen“.</div>}
      {items.map(({ g, deep }) => {
        const L = /[a-z]/i.test(g.term[0] ?? '') ? g.term[0]!.toUpperCase() : '#';
        const head = L !== cur ? <h3 className="letter-h" id={`gl-letter-${L}`}>{L}</h3> : null;
        cur = L;
        const id = glossId(g.term);
        const t = tm.get(g.topic);
        return (
          <div key={`${g.topic}-${g.term}`}>
            {head}
            <details
              className={`gl ${flash === id ? 'flash' : ''}`} id={id} data-topic={t?.color} open={deep || open.has(id)}
              onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; setOpen((s) => { const n = new Set(s); if (o) n.add(id); else n.delete(id); return n; }); }}
            >
              <summary>
                <span className="term"><Highlight text={g.term} q={q.trim()} /></span>
                <span className="meta"><TopicTag topic={t} /><span className="chev" aria-hidden="true">▾</span></span>
                <Rich className="def" text={g.def} />
              </summary>
              <div className="body">
                {g.remember && <div><h4>Merken</h4><Rich as="p" text={g.remember} /></div>}
                {g.example && <div><h4>Beispiel</h4><Rich as="p" className="ex-lines" text={g.example} /></div>}
                {g.related.length > 0 && (
                  <div>
                    <h4>Verwandte Begriffe</h4>
                    <div className="rel">
                      {g.related.map((r) => {
                        const exists = terms.some((x) => x.term.toLowerCase() === r.toLowerCase());
                        return exists ? <button key={r} type="button" onClick={() => jump(r)}>{r}</button> : <span key={r} className="rel-plain">{r}</span>;
                      })}
                    </div>
                  </div>
                )}
                {g.slides.length > 0 && <p className="src">Quelle: {t?.title}, {slidesLabel(g.slides)}</p>}
              </div>
            </details>
          </div>
        );
      })}
    </section>
  );
}

// ---------- Übungen nach Typ ----------

export function PracticeView({ exercises, topics, progress, onProgress }: {
  exercises: TopicExercise[]; topics: Topic[]; progress: KitProgress; onProgress: (p: KitProgress) => void;
}) {
  const available = TASK_TYPES.filter((t) => exercises.some((e) => e.type === t.id));
  const [type, setType] = useState<ExerciseType>(available[0]?.id ?? 'mc');
  const [sel, setSel] = useState<string[]>(topics.map((t) => t.id));
  const [diffs, setDiffs] = useState<number[]>([1, 2, 3]);
  const pool = useMemo(() => exercises.filter((e) => e.type === type && sel.includes(e.topic) && diffs.includes(e.diff)), [exercises, type, sel, diffs]);
  const [run, setRun] = useState({ bag: shuffle(pool), n: 0, score: 0, key: 0 });
  const poolKey = `${type}|${sel.join()}|${diffs.join()}`;
  const last = useRef(poolKey);
  if (last.current !== poolKey) {
    last.current = poolKey;
    setRun({ bag: shuffle(pool), n: 0, score: 0, key: run.key + 1 });
  }
  const tm = topicMap(topics);
  const current = run.bag[run.bag.length - 1];
  const next = () => setRun((r) => {
    const rest = r.bag.slice(0, -1);
    return { ...r, bag: rest.length ? rest : shuffle(pool), key: r.key + 1 };
  });

  return (
    <section className="view">
      <ViewHead title="Übungen nach Typ">Wähle einen Aufgabentyp und übe Aufgabe für Aufgabe. Jede Aufgabe kommt einmal dran, bevor sich etwas wiederholt.</ViewHead>
      <div className="type-grid" role="group" aria-label="Aufgabentyp">
        {TASK_TYPES.map((t) => {
          const n = exercises.filter((e) => e.type === t.id).length;
          return (
            <button key={t.id} type="button" className="type-card" aria-pressed={type === t.id} disabled={!n} onClick={() => setType(t.id)}>
              <b>{t.name}</b><small>{n} Aufgaben</small>
            </button>
          );
        })}
      </div>
      <div className="panel filters">
        <Checks label="Foliensätze" topics items={topics.map((t) => ({ id: t.id, name: t.short, color: t.color }))} value={sel} onChange={setSel} />
        <Checks label="Schwierigkeit" items={[1, 2, 3].map((d) => ({ id: d, name: DIFFS[d]! }))} value={diffs} onChange={setDiffs} />
      </div>
      {pool.length > 0 && (
        <div className="progress-line">
          <span>{typeName(type)}: {run.n} bearbeitet, {fmt(run.score)} Punkte</span>
          <span className="bar" aria-hidden="true"><i style={{ width: `${pct(run.n, pool.length)}%` }} /></span>
          <span>{pool.length} im Pool</span>
        </div>
      )}
      {!current
        ? <div className="empty">Für diese Auswahl gibt es keine Aufgaben. Aktiviere mehr Foliensätze oder Schwierigkeitsgrade.</div>
        : (
          <ExerciseView
            key={run.key} ex={current} topic={tm.get(current.topic)} nextLabel="Nächste Aufgabe" onNext={next}
            onDone={(g) => { setRun((r) => ({ ...r, n: r.n + 1, score: r.score + g.score })); onProgress(recordTask(progress, current, g.score)); }}
          />
        )}
    </section>
  );
}

// ---------- Zufallsquiz ----------

interface QuizRun { tasks: TopicExercise[]; i: number; results: { task: TopicExercise; score: number }[]; title: string; done: boolean }

export function QuizView({ exercises, topics, progress, onProgress, start }: {
  exercises: TopicExercise[]; topics: Topic[]; progress: KitProgress; onProgress: (p: KitProgress) => void;
  /** Von außen gestartet (z. B. „falsche wiederholen“ im Fortschritt). */
  start?: { tasks: TopicExercise[]; title: string } | null;
}) {
  const [n, setN] = useState(15);
  const [sel, setSel] = useState<string[]>(topics.map((t) => t.id));
  const [types, setTypes] = useState<ExerciseType[]>(TASK_TYPES.map((t) => t.id));
  const [diffs, setDiffs] = useState<number[]>([1, 2, 3]);
  const [run, setRun] = useState<QuizRun | null>(start ? { tasks: start.tasks, i: 0, results: [], title: start.title, done: false } : null);
  const [msg, setMsg] = useState<string | null>(null);
  const tm = topicMap(topics);
  const pool = exercises.filter((e) => sel.includes(e.topic) && types.includes(e.type) && diffs.includes(e.diff));
  const wrong = wrongIds(progress).map((id) => exercises.find((e) => e.id === id)).filter((e): e is TopicExercise => !!e);
  const begin = (tasks: TopicExercise[], title: string) => setRun({ tasks, i: 0, results: [], title, done: false });

  if (run && !run.done) {
    const t = run.tasks[run.i]!;
    const last = run.i === run.tasks.length - 1;
    const finish = () => {
      setRun({ ...run, done: true });
      const pts = run.results.reduce((s, r) => s + r.score, 0);
      onProgress({ ...progress, quizzes: [...progress.quizzes, { ts: Date.now(), n: run.results.length, pts, full: run.results.filter((r) => r.score === 1).length, title: run.title }].slice(-30) });
    };
    return (
      <section className="view">
        <ViewHead title="Zufallsquiz" />
        <div className="progress-line">
          <span>{run.title}</span>
          <span className="bar" aria-hidden="true"><i style={{ width: `${pct(run.i, run.tasks.length)}%` }} /></span>
          <span>Frage {run.i + 1} von {run.tasks.length}</span>
        </div>
        <ExerciseView
          key={`${run.title}-${run.i}-${t.id}`} ex={t} topic={tm.get(t.topic)} position={`${run.i + 1}/${run.tasks.length}`}
          nextLabel={last ? 'Auswertung anzeigen' : 'Weiter'}
          onDone={(g) => { run.results.push({ task: t, score: g.score }); onProgress(recordTask(progress, t, g.score)); }}
          onNext={() => (last ? finish() : setRun({ ...run, i: run.i + 1 }))}
        />
        <div className="row">
          <button type="button" className="btn ghost" onClick={() => (run.results.length ? finish() : setRun(null))}>
            {run.results.length ? 'Quiz beenden und auswerten' : 'Quiz abbrechen'}
          </button>
        </div>
      </section>
    );
  }

  if (run?.done) {
    const res = run.results;
    const pts = res.reduce((s, r) => s + r.score, 0);
    const full = res.filter((r) => r.score === 1).length;
    const p = pct(pts, res.length);
    const miss = res.filter((r) => r.score < 1);
    const group = (k: (r: (typeof res)[number]) => string) => {
      const o = new Map<string, { n: number; pts: number }>();
      for (const r of res) { const x = o.get(k(r)) ?? { n: 0, pts: 0 }; x.n++; x.pts += r.score; o.set(k(r), x); }
      return [...o.entries()];
    };
    const table = (rows: [string, { n: number; pts: number }][], head: string, name: (k: string) => ReactNode) => (
      <table className="stats">
        <thead><tr><th scope="col">{head}</th><th scope="col">Fragen</th><th scope="col">Punkte</th><th scope="col">Quote</th></tr></thead>
        <tbody>{rows.map(([k, o]) => (
          <tr key={k} data-topic={tm.get(k)?.color}><td>{name(k)}</td><td className="num">{o.n}</td><td className="num">{fmt(Math.round(o.pts * 10) / 10)}</td>
            <td className="num"><span className="meter" aria-hidden="true"><i style={{ width: `${pct(o.pts, o.n)}%` }} /></span> {pct(o.pts, o.n)} %</td></tr>
        ))}</tbody>
      </table>
    );
    return (
      <section className="view">
        <ViewHead title="Zufallsquiz" />
        <div className="panel">
          <div className="result-head">
            <div><div className="score-big">{fmt(Math.round(pts * 10) / 10)} / {res.length}</div><div className="score-sub">{p} % der Punkte, {full} {full === 1 ? 'Aufgabe' : 'Aufgaben'} ganz richtig</div></div>
            <p>{p >= 85 ? 'Sehr gut – du bist sicher in diesen Themen.' : p >= 60 ? 'Solide. Schau dir die falsch beantworteten Fragen unten noch einmal an.' : 'Hier lohnt sich Wiederholung: Lerne die Karteikarten und wiederhole die falschen Aufgaben.'}</p>
          </div>
          <div className="row">
            {miss.length > 0 && <button type="button" className="btn primary" onClick={() => begin(shuffle(miss.map((r) => r.task)), 'Wiederholung: Fehler aus diesem Quiz')}>Falsche aus diesem Quiz wiederholen ({miss.length})</button>}
            <button type="button" className="btn" disabled={!pool.length} onClick={() => begin(pickBalanced(pool, n), 'Zufallsquiz')}>Neues Quiz mit gleichen Einstellungen</button>
            <button type="button" className="btn ghost" onClick={() => setRun(null)}>Einstellungen ändern</button>
          </div>
        </div>
        <div className="panel"><h3>Nach Foliensatz</h3>{table(group((r) => r.task.topic), 'Foliensatz', (k) => <TopicTag topic={tm.get(k)} />)}</div>
        <div className="panel"><h3>Nach Aufgabentyp</h3>{table(group((r) => r.task.type), 'Aufgabentyp', (k) => typeName(k as ExerciseType))}</div>
        {miss.length > 0 && (
          <div className="panel">
            <h3>Nicht ganz richtig beantwortet</h3>
            <ul className="wrong-list">
              {miss.map((r, i) => (
                <li key={i} data-topic={tm.get(r.task.topic)?.color}>
                  <details>
                    <summary className="q"><Rich text={shortQ(r.task)} /></summary>
                    <Rich as="p" className="expl" text={r.task.explain} />
                    {r.task.slides.length > 0 && <p className="src">Quelle: {tm.get(r.task.topic)?.title}, {slidesLabel(r.task.slides)}</p>}
                  </details>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="view">
      <ViewHead title="Zufallsquiz">Stelle dir ein Quiz zusammen. Fragen und Antwortoptionen werden jedes Mal neu gemischt und möglichst gleichmäßig aus den Foliensätzen gezogen.</ViewHead>
      <div className="panel config">
        {msg && <p className="fb part">{msg}</p>}
        <label className="field"><span>Anzahl der Fragen</span>
          <input type="number" min={3} max={80} value={n} onChange={(e) => setN(Math.max(3, Math.min(80, Number(e.target.value) || 15)))} style={{ width: 110 }} />
        </label>
        <Checks label="Foliensätze" topics items={topics.map((t) => ({ id: t.id, name: t.short, color: t.color }))} value={sel} onChange={setSel} />
        <Checks label="Aufgabentypen" items={TASK_TYPES.map((t) => ({ id: t.id, name: t.name }))} value={types} onChange={setTypes} />
        <Checks label="Schwierigkeit" items={[1, 2, 3].map((d) => ({ id: d, name: DIFFS[d]! }))} value={diffs} onChange={setDiffs} />
        <p className="hint" aria-live="polite">{pool.length ? `${pool.length} Aufgaben passen zu deiner Auswahl.` : 'Keine Aufgabe passt zu dieser Auswahl.'}</p>
        <div className="row">
          <button type="button" className="btn primary" onClick={() => (pool.length ? begin(pickBalanced(pool, n), 'Zufallsquiz') : setMsg('Wähle mindestens einen Foliensatz, einen Aufgabentyp und eine Schwierigkeit.'))}>Zufälliges Quiz generieren</button>
          <button type="button" className="btn" disabled={!wrong.length} onClick={() => begin(shuffle(wrong), 'Wiederholung: falsch beantwortete Aufgaben')}>Nur falsch beantwortete wiederholen ({wrong.length})</button>
        </div>
      </div>
    </section>
  );
}

function shortQ(t: TopicExercise): string {
  let q = t.type === 'cloze' ? t.q.replace(/\{\{(.+?)\}\}/g, '___') : t.q;
  if (t.scenario) q = `${t.scenario} ${q}`;
  return q.length > 220 ? `${q.slice(0, 217)} …` : q;
}

// ---------- Fortschritt ----------

export interface CardStats { total: number; new: number; learning: number; review: number; seenPct: number; dueToday: number }

export function ProgressView({ exercises, topics, progress, onProgress, cards, onWrongQuiz }: {
  exercises: TopicExercise[]; topics: Topic[]; progress: KitProgress; onProgress: (p: KitProgress) => void;
  cards: CardStats | null; onWrongQuiz: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const ids = new Set(exercises.map((e) => e.id));
  const entries = Object.entries(progress.tasks).filter(([id]) => ids.has(id));
  const allN = entries.reduce((s, [, p]) => s + p.n, 0);
  const allOk = entries.reduce((s, [, p]) => s + p.ok, 0);
  const wrongN = wrongIds(progress).filter((id) => ids.has(id)).length;
  const mastered = entries.filter(([, p]) => p.last === 'ok').length;
  const kpi = (v: string, l: string) => <div className="kpi"><b>{v}</b><span>{l}</span></div>;
  return (
    <section className="view">
      <ViewHead title="Fortschritt">Karteikarten werden mit deinem Konto synchronisiert. Übungen und Quizze speichert dieses Gerät. „Gemeistert“ heißt: zuletzt ganz richtig beantwortet.</ViewHead>
      <div className="kpis">
        {cards && kpi(`${cards.seenPct} %`, `der ${cards.total} Karteikarten gesehen`)}
        {cards && kpi(String(cards.dueToday), 'Karten heute fällig')}
        {kpi(`${entries.length} / ${exercises.length}`, 'Übungen bearbeitet')}
        {kpi(allN ? `${pct(allOk, allN)} %` : '–', `Trefferquote (${allN} Versuche)`)}
        {kpi(String(wrongN), 'zuletzt falsch beantwortet')}
        {kpi(String(progress.quizzes.length), 'Quizze abgeschlossen')}
      </div>
      <div className="row">
        <button type="button" className="btn primary" disabled={!wrongN} onClick={onWrongQuiz}>Nur falsch beantwortete wiederholen ({wrongN})</button>
        {!confirm
          ? <button type="button" className="btn danger" onClick={() => setConfirm(true)}>Übungsfortschritt zurücksetzen</button>
          : (
            <span className="confirm" role="group" aria-label="Zurücksetzen bestätigen">
              <span>Wirklich alle Übungsergebnisse löschen?</span>
              <button type="button" className="btn danger" onClick={() => { onProgress({ tasks: {}, quizzes: [] }); setConfirm(false); }}>Ja, zurücksetzen</button>
              <button type="button" className="btn" onClick={() => setConfirm(false)}>Abbrechen</button>
            </span>
          )}
      </div>
      {cards && (
        <div className="panel">
          <h3>Karteikarten</h3>
          <div className="boxes">
            <div><b>{cards.new}</b>neu</div><div><b>{cards.learning}</b>lernend</div><div><b>{cards.review}</b>in Wiederholung</div><div><b>{cards.dueToday}</b>heute fällig</div>
          </div>
        </div>
      )}
      <div className="panel">
        <h3>Nach Foliensatz</h3>
        <div className="tbl-wrap plain">
          <table className="stats">
            <thead><tr><th scope="col">Foliensatz</th><th scope="col">Bearbeitet</th><th scope="col">Trefferquote</th><th scope="col">Gemeistert</th></tr></thead>
            <tbody>{topics.map((t) => {
              const ts = exercises.filter((e) => e.topic === t.id);
              const att = ts.filter((e) => progress.tasks[e.id]);
              const n = att.reduce((s, e) => s + progress.tasks[e.id]!.n, 0);
              const ok = att.reduce((s, e) => s + progress.tasks[e.id]!.ok, 0);
              const m = pct(ts.filter((e) => progress.tasks[e.id]?.last === 'ok').length, ts.length);
              return (
                <tr key={t.id} data-topic={t.color}><td><TopicTag topic={t} /></td><td className="num">{att.length} / {ts.length}</td><td className="num">{n ? `${pct(ok, n)} %` : '–'}</td>
                  <td className="num"><span className="meter" aria-hidden="true"><i style={{ width: `${m}%` }} /></span> {m} %</td></tr>
              );
            })}</tbody>
          </table>
        </div>
      </div>
      <div className="panel">
        <h3>Nach Aufgabentyp</h3>
        <div className="tbl-wrap plain">
          <table className="stats">
            <thead><tr><th scope="col">Aufgabentyp</th><th scope="col">Bearbeitet</th><th scope="col">Trefferquote</th><th scope="col">Versuche</th></tr></thead>
            <tbody>{TASK_TYPES.map((t) => {
              const ts = exercises.filter((e) => e.type === t.id);
              if (!ts.length) return null;
              const att = ts.filter((e) => progress.tasks[e.id]);
              const n = att.reduce((s, e) => s + progress.tasks[e.id]!.n, 0);
              const ok = att.reduce((s, e) => s + progress.tasks[e.id]!.ok, 0);
              return <tr key={t.id}><td>{t.name}</td><td className="num">{att.length} / {ts.length}</td><td className="num">{n ? `${pct(ok, n)} %` : '–'}</td><td className="num">{n}</td></tr>;
            })}</tbody>
          </table>
        </div>
      </div>
      <div className="panel">
        <h3>Letzte Quizze</h3>
        {progress.quizzes.length
          ? (
            <table className="stats">
              <thead><tr><th scope="col">Datum</th><th scope="col">Quiz</th><th scope="col">Punkte</th><th scope="col">Quote</th></tr></thead>
              <tbody>{progress.quizzes.slice(-10).reverse().map((q) => (
                <tr key={q.ts}><td className="num">{new Date(q.ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</td><td>{q.title}</td>
                  <td className="num">{fmt(Math.round(q.pts * 10) / 10)} / {q.n}</td><td className="num">{pct(q.pts, q.n)} %</td></tr>
              ))}</tbody>
            </table>
          )
          : <p className="hint">Noch kein Quiz abgeschlossen.</p>}
      </div>
      <p className="hint">{mastered} von {exercises.length} Übungen gemeistert.</p>
    </section>
  );
}

// ---------- Hinweise zu den Folien ----------

export function IssuesList({ issues, topics }: { issues: TopicIssue[]; topics: Topic[] }) {
  if (!issues.length) return null;
  const tm = topicMap(topics);
  return (
    <details className="notes">
      <summary>Hinweise zu den Folien ({issues.length})</summary>
      <p>Tippfehler, Widersprüche und missverständliche Stellen auf den Folien, die beim Lernen verwirren können.</p>
      <ul>
        {issues.map((i, k) => (
          <li key={k}><span className="kind">{tm.get(i.topic)?.short}{i.slides.length ? `, ${slidesLabel(i.slides)}` : ''} – {i.kind}: </span>{i.text}</li>
        ))}
      </ul>
    </details>
  );
}
