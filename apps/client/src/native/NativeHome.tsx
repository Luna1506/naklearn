import type { LocalStore, StoreOverview } from '@naklearn/store';
import { Shell } from '@naklearn/ui';
import { useEffect, useState, type ReactNode } from 'react';
import { href, navigate } from '../router.ts';
import type { SyncController, SyncState } from './controller.ts';

export function syncLabel(s: SyncState, now = Date.now()): string {
  if (s.phase === 'syncing') return 'Synchronisiere …';
  if (s.phase === 'unpaired') return s.message ?? 'Nicht angemeldet – Einstellungen öffnen';
  const ago = s.lastSync ? Math.round((now - s.lastSync) / 60_000) : null;
  const when = ago === null ? 'noch nie' : ago < 1 ? 'gerade eben' : ago < 60 ? `vor ${ago} min` : `vor ${Math.round(ago / 60)} h`;
  const base = `Zuletzt synchronisiert: ${when}`;
  if (s.phase === 'error') return `${base} · ${s.message}`;
  return s.imagesMissing ? `${base} · ${s.imagesMissing} Folienbilder fehlen noch` : base;
}

/** Rahmen der Handy-App: dieselbe Seitenleiste wie im Web, unten der Sync-Stand. */
export function NativeShell({ selected, state, children }: { selected: 'home' | 'settings'; state: SyncState; children: ReactNode }) {
  return (
    <Shell
      title="NAKLearn"
      subtitle="Karteikarten, Glossar und Übungen aus deinen Folien"
      nav={[{ id: 'home', label: 'Übersicht', href: href('home') }, { id: 'settings', label: 'Einstellungen', href: href('settings') }]}
      selected={selected}
      foot={<p className={`sync-status ${state.phase}`}>{syncLabel(state)}</p>}
    >
      {children}
    </Shell>
  );
}

export function NativeHome({ store, sync, state }: { store: LocalStore; sync: SyncController; state: SyncState }) {
  const [ov, setOv] = useState<StoreOverview | null>(null);
  useEffect(() => {
    void store.overview().then(setOv);
  }, [store]);
  const due = ov?.modules.reduce((s, m) => s + m.dueToday, 0) ?? 0;
  return (
    <NativeShell selected="home" state={state}>
      <div className="view-head">
        <h2>Heute</h2>
        <p>Alle fälligen Karten deiner Module in einer Sitzung, die nächste Prüfung zuerst.</p>
      </div>
      {state.phase !== 'idle' && (
        <button className={`btn sync-btn ${state.phase}`} onClick={() => (state.phase === 'unpaired' ? navigate('settings') : void sync.sync())}>
          {syncLabel(state)}
        </button>
      )}
      {ov && (
        <div className="kpis">
          <div className="kpi"><b>{due}</b><span>Karten heute fällig</span></div>
          <div className="kpi"><b>{ov.studiedToday}</b><span>heute gelernt</span></div>
          <div className="kpi"><b>{ov.streak}</b><span>{ov.streak === 1 ? 'Tag' : 'Tage'} in Folge</span></div>
        </div>
      )}
      <div className="row">
        <button className="btn primary big" disabled={due === 0} onClick={() => navigate('study', { title: 'Heute' })}>
          {due ? `Heute lernen · ${due} Karten` : 'Für heute ist alles erledigt'}
        </button>
      </div>
      {ov && ov.modules.length > 0 && <h3 className="section-h">Deine Module</h3>}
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
      {ov && ov.modules.length === 0 && <p className="hint">Noch keine Karten. In den Einstellungen anmelden und synchronisieren.</p>}
    </NativeShell>
  );
}
