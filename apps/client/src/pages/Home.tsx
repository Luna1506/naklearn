import { useCallback, useEffect, useState } from 'react';
import { api, type Overview } from '../api.ts';
import { AppPage } from '../me.tsx';
import { href, navigate } from '../router.ts';

export function Home() {
  const [ov, setOv] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.overview().then((o) => {
      if (o.modules.length === 0) navigate('all');
      else setOv(o);
    }, (e) => setError(String(e.message)));
  }, []);
  useEffect(load, [load]);

  const totalDue = ov?.modules.reduce((s, m) => s + m.dueToday, 0) ?? 0;

  return (
    <AppPage selected="home">
      <div className="view-head">
        <h2>Heute</h2>
        <p>Alle fälligen Karten deiner Module in einer Sitzung, die nächste Prüfung zuerst. Glossar, Übungen und Quiz findest du im jeweiligen Modul.</p>
      </div>
      {error && <p className="fb bad">{error}</p>}
      {ov && (
        <div className="kpis">
          <div className="kpi"><b>{totalDue}</b><span>Karten heute fällig</span></div>
          <div className="kpi"><b>{ov.studiedToday}</b><span>heute gelernt</span></div>
          <div className="kpi"><b>{ov.streak}</b><span>{ov.streak === 1 ? 'Tag' : 'Tage'} in Folge</span></div>
        </div>
      )}
      <div className="row">
        <button className="btn primary big" disabled={totalDue === 0} onClick={() => navigate('study', { title: 'Heute' })}>
          {totalDue ? `Heute lernen · ${totalDue} Karten` : 'Für heute ist alles erledigt'}
        </button>
      </div>

      <h3 className="section-h">Deine Module</h3>
      <div className="module-grid">
        {ov?.modules.map((m, i) => (
          <a key={m.moduleId} className="module-card" data-topic={(i % 10) + 1} href={href('module', { id: m.moduleId })}>
            <div className="module-card-head">
              <strong>{m.name}</strong>
              {m.daysToExam !== null && <span className="tag exam">{m.daysToExam === 0 ? 'Prüfung heute' : `Prüfung in ${m.daysToExam} ${m.daysToExam === 1 ? 'Tag' : 'Tagen'}`}</span>}
            </div>
            <div className="meter wide" aria-hidden="true"><i style={{ width: `${m.seenPct}%` }} /></div>
            <p className="hint">{m.seenPct} % gesehen · {m.dueToday} fällig · {m.new} neu · {m.review} in Wiederholung</p>
            {m.warn && <p className="hint warn">{m.newTarget} neue Karten pro Tag nötig, um bis drei Tage vor der Prüfung alles zu sehen.</p>}
          </a>
        ))}
      </div>
    </AppPage>
  );
}
