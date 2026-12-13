import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { blankOk, DIFFS, multiScore, norm, parseCloze, shuffle, typeName, type Topic, type TopicExercise } from './kit.ts';
import { Markdown, Rich } from './Markdown.tsx';

export interface ExerciseResult { score: number; detail?: string }

function DiffTag({ d }: { d: number }) {
  return (
    <span className="tag" title={`Schwierigkeit: ${DIFFS[d]}`}>
      <span className="diff" aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} className={i <= d ? 'on' : ''} />)}</span>
      {DIFFS[d]}
    </span>
  );
}

export function TopicTag({ topic }: { topic: Topic | undefined }) {
  if (!topic) return null;
  return <span className="tag topic" data-topic={topic.color}><span className="dot" aria-hidden="true" />{topic.short}</span>;
}

export const slidesLabel = (s: number[]) => (s.length ? `${s.length > 1 ? 'Folien' : 'Folie'} ${s.join(', ')}` : '');

/**
 * Eine Übung wie auf der Lernseite: auswählen bzw. ausfüllen, „Antwort prüfen“, dann Auflösung mit Erklärung.
 * Tastatur: Ziffern wählen Optionen, Enter prüft.
 */
export function ExerciseView({ ex, topic, position, nextLabel, onDone, onNext, extra }: {
  ex: TopicExercise;
  topic?: Topic;
  position?: string;
  nextLabel?: string;
  onDone?: (r: ExerciseResult) => void;
  onNext?: () => void;
  extra?: ReactNode;
}) {
  const choice = ['mc', 'scenario', 'tf', 'ms', 'data'].includes(ex.type);
  const multi = ex.type === 'ms' || (ex.type === 'data' && ex.answers.length > 1);
  const options = ex.type === 'tf' ? ['Wahr', 'Falsch'] : ex.options;
  const correct = ex.type === 'tf' ? [ex.truth ? 0 : 1] : ex.answers;
  const order = useMemo(() => (ex.type === 'tf' ? [0, 1] : shuffle(options.map((_, i) => i))), [ex.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const cloze = useMemo(() => (ex.type === 'cloze' ? parseCloze(ex.q) : null), [ex.id, ex.q]); // eslint-disable-line react-hooks/exhaustive-deps
  const choices = useMemo(() => (ex.type === 'cloze' ? shuffle(ex.options) : []), [ex.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const rights = useMemo(() => shuffle([...new Set(ex.pairs.map((p) => p[1]))]), [ex.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const matchOrder = useMemo(() => shuffle(ex.pairs.map((_, i) => i)), [ex.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [items, setItems] = useState<number[]>(() => {
    if (ex.items.length < 2) return ex.items.map((_, i) => i);
    let cur: number[];
    do cur = shuffle(ex.items.map((_, i) => i)); while (cur.every((v, i) => v === i));
    return cur;
  });

  const [sel, setSel] = useState<number[]>([]);
  const [fields, setFields] = useState<string[]>(() => (cloze ? cloze.blanks.map(() => '') : ex.pairs.map(() => '')));
  const [result, setResult] = useState<(ExerciseResult & { ok?: boolean[] }) | null>(null);
  const [msg, setMsg] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  useEffect(() => { if (result) nextBtn.current?.focus(); }, [result]);

  function check() {
    if (result) return;
    let r: ExerciseResult & { ok?: boolean[] };
    if (choice) {
      if (!sel.length) return setMsg(multi ? 'Wähle mindestens eine Option.' : 'Wähle eine Antwort.');
      if (multi) {
        const hits = sel.filter((s) => correct.includes(s)).length;
        const falses = sel.length - hits;
        r = { score: multiScore(sel, correct), detail: `${hits} von ${correct.length} richtigen Optionen gewählt${falses ? `, ${falses} falsch gewählt` : ''}` };
      } else r = { score: correct.includes(sel[0]!) ? 1 : 0 };
    } else if (cloze) {
      const ok = fields.map((v, i) => blankOk(v, cloze.blanks[i]!, cloze.blanks, i));
      const n = ok.filter(Boolean).length;
      r = { score: n / ok.length, ok, detail: `${n} von ${ok.length} Lücken richtig` };
    } else if (ex.type === 'match') {
      const ok = matchOrder.map((pi, k) => fields[k] === ex.pairs[pi]![1]);
      const n = ok.filter(Boolean).length;
      r = { score: n / ok.length, ok, detail: `${n} von ${ok.length} Zuordnungen richtig` };
    } else {
      const ok = items.map((v, i) => v === i);
      const n = ok.filter(Boolean).length;
      r = { score: n / ok.length, ok, detail: `${n} von ${ok.length} Positionen richtig` };
    }
    setMsg('');
    setResult(r);
    onDone?.(r);
  }

  const pick = (i: number) => {
    if (result) return;
    setSel((s) => (multi ? (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]) : [i]));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName) && !['radio', 'checkbox'].includes((t as HTMLInputElement).type);
      if (choice && !result && /^[1-9]$/.test(e.key) && !typing) {
        const orig = order[Number(e.key) - 1];
        if (orig !== undefined) { pick(orig); e.preventDefault(); }
      } else if (e.key === 'Enter' && !result && !['BUTTON', 'A', 'SUMMARY', 'SELECT', 'TEXTAREA'].includes(t.tagName)) {
        check();
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const move = (pos: number, d: number) => setItems((cur) => {
    const np = pos + d;
    if (np < 0 || np >= cur.length) return cur;
    const next = cur.slice();
    [next[pos], next[np]] = [next[np]!, next[pos]!];
    return next;
  });

  const verdict = result && (result.score === 1 ? '✓ Richtig' : result.score === 0 ? '✗ Falsch' : 'Teilweise richtig');
  const cls = result && (result.score === 1 ? 'ok' : result.score === 0 ? 'bad' : 'part');
  const qText = ex.type === 'tf' ? 'Wahr oder falsch?' : ex.type === 'cloze' ? 'Fülle die Lücken.' : ex.q;

  return (
    <article className="task" data-topic={topic?.color}>
      <div className="task-meta">
        <TopicTag topic={topic} />
        <span className="tag">{typeName(ex.type)}</span>
        <DiffTag d={ex.diff} />
        {position && <span className="tag" style={{ marginLeft: 'auto' }}>{position}</span>}
      </div>
      {ex.scenario && <Markdown className="scenario" text={ex.scenario} />}
      <h3 ref={heading} tabIndex={-1}><Rich text={qText} /></h3>
      {ex.type === 'tf' && <Rich as="p" className="scenario" text={ex.q} />}
      {ex.table && (
        <div className="tbl-wrap">
          <table className="rules">
            <thead><tr>{ex.table.head.map((x, i) => <th key={i} scope="col">{x}</th>)}</tr></thead>
            <tbody>{ex.table.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}

      <div className="task-body">
        {choice && (
          <fieldset className={ex.type === 'tf' ? 'opts tf-row' : 'opts'}>
            <legend className="sr-only">{multi ? 'Mehrere Antworten möglich' : 'Eine Antwort wählen'}</legend>
            {order.map((orig, pos) => {
              const chosen = sel.includes(orig);
              const right = correct.includes(orig);
              const state = result ? (right ? 'is-correct' : chosen ? 'is-wrong' : '') : '';
              return (
                <label key={orig} className={`opt ${state}`}>
                  <input type={multi ? 'checkbox' : 'radio'} name={`o-${ex.id}`} checked={chosen} disabled={!!result} onChange={() => pick(orig)} />
                  <Rich text={options[orig]!} />
                  {!result && pos < 9 && <span className="k" aria-hidden="true">{pos + 1}</span>}
                  {result && right && <span className="mark">{chosen ? '✓ richtig' : '✓ richtig (fehlte)'}</span>}
                  {result && !right && chosen && <span className="mark">✗ deine Wahl</span>}
                </label>
              );
            })}
          </fieldset>
        )}
        {multi && !result && <p className="hint">Mehrere Antworten können richtig sein.</p>}

        {cloze && (
          <>
            <p className="cloze-text">
              {cloze.parts.map((part, i) => {
                if (typeof part === 'string') return <Rich key={i} text={part} />;
                const b = cloze.blanks[part.blank]!;
                const ok = result?.ok?.[part.blank];
                const v = fields[part.blank] ?? '';
                return (
                  <span key={i}>
                    {choices.length ? (
                      <select aria-label={`Lücke ${part.blank + 1}`} className={result ? (ok ? 'ok' : 'bad') : ''} value={v} disabled={!!result}
                        onChange={(e) => setFields((f) => f.map((x, k) => (k === part.blank ? e.target.value : x)))}>
                        <option value="">– wählen –</option>
                        {choices.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    ) : (
                      <input
                        type="text" aria-label={`Lücke ${part.blank + 1}`} autoComplete="off" autoCapitalize="off" spellCheck={false}
                        style={{ ['--w' as string]: `${Math.max(8, Math.min(24, b.main.length + 3))}ch` }}
                        className={result ? (ok ? 'ok' : 'bad') : ''} value={v} disabled={!!result}
                        onChange={(e) => setFields((f) => f.map((x, k) => (k === part.blank ? e.target.value : x)))}
                      />
                    )}
                    {result && !ok && <span className="sol"> → {b.main}</span>}
                    {result && ok && !b.alts.map(norm).includes(norm(v)) && <span className="sol"> ({b.main})</span>}
                  </span>
                );
              })}
            </p>
            {!result && !choices.length && <p className="hint">Groß-/Kleinschreibung und kleine Tippfehler werden toleriert. Enter prüft.</p>}
          </>
        )}

        {ex.type === 'match' && (
          <div className="match" role="group" aria-label="Zuordnungen">
            {matchOrder.map((pi, k) => {
              const [l, r] = ex.pairs[pi]!;
              const ok = result?.ok?.[k];
              return (
                <div key={pi} className={`match-row ${result ? (ok ? 'is-correct' : 'is-wrong') : ''}`}>
                  <Rich className="left" text={l} />
                  <select aria-label={`Zuordnung für ${l}`} value={fields[k] ?? ''} disabled={!!result}
                    onChange={(e) => setFields((f) => f.map((x, j) => (j === k ? e.target.value : x)))}>
                    <option value="">– zuordnen –</option>
                    {rights.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                  {result && !ok && <span className="sol">Richtig: {r}</span>}
                </div>
              );
            })}
          </div>
        )}

        {ex.type === 'order' && (
          <ol className="order" aria-label="Reihenfolge – mit den Pfeil-Buttons verschieben">
            {items.map((item, pos) => {
              const ok = result?.ok?.[pos];
              return (
                <li key={item} className={result ? (ok ? 'is-correct' : 'is-wrong') : ''}>
                  <Rich text={ex.items[item]!} />
                  <span className="mv">
                    <button type="button" aria-label={`„${ex.items[item]}“ nach oben`} disabled={!!result || pos === 0} onClick={() => move(pos, -1)}>↑</button>
                    <button type="button" aria-label={`„${ex.items[item]}“ nach unten`} disabled={!!result || pos === items.length - 1} onClick={() => move(pos, 1)}>↓</button>
                  </span>
                  {result && !ok && <span className="sol">Richtig an Position {item + 1}</span>}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <div aria-live="polite">
        {result && (
          <div className={`fb ${cls}`}>
            <div className="verdict">{verdict}{result.detail && result.score !== 1 && <span className="detail">– {result.detail}</span>}</div>
            {ex.type === 'tf' && <p className="expl"><strong>Die Aussage ist {ex.truth ? 'wahr' : 'falsch'}.</strong></p>}
            {ex.explain && <p className="expl"><strong>{ex.type === 'tf' ? 'Begründung: ' : 'Erklärung: '}</strong><Rich text={ex.explain} /></p>}
            {ex.slides.length > 0 && <p className="src">Quelle: {topic ? `${topic.title}, ` : ''}{slidesLabel(ex.slides)}</p>}
          </div>
        )}
      </div>
      <div className="actions">
        {result && nextLabel && <button ref={nextBtn} type="button" className="btn primary" onClick={onNext}>{nextLabel}</button>}
        {!result && <button type="button" className="btn primary" onClick={check}>Antwort prüfen</button>}
        {msg && <span className="hint" role="status">{msg}</span>}
        {extra}
      </div>
    </article>
  );
}
