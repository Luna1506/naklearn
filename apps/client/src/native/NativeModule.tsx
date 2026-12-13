import type { Deck, Module } from '@naklearn/core';
import type { LocalStore, StoreOverview } from '@naklearn/store';
import { ModuleHub, type HubTab } from '@naklearn/ui';
import { useCallback, useEffect, useState } from 'react';
import { href, navigate } from '../router.ts';
import type { SyncState } from './controller.ts';
import { syncLabel } from './NativeHome.tsx';

const TABS: HubTab[] = ['karten', 'glossar', 'uebungen', 'quiz', 'fortschritt', 'verwalten'];

export function NativeModule({ store, id, tab, state }: { store: LocalStore; id: string; tab?: string; state: SyncState }) {
  const [data, setData] = useState<{ module: Module; decks: (Deck & { noteCount: number })[] } | null>(null);
  const [stats, setStats] = useState<StoreOverview['modules'][number] | null>(null);
  const load = useCallback(async () => {
    const [d, ov] = await Promise.all([store.moduleDetail(id), store.overview()]);
    setData(d);
    setStats(ov.modules.find((m) => m.moduleId === id) ?? null);
  }, [store, id]);
  useEffect(() => { void load(); }, [load]);
  if (!data) return <main className="loading"><a href={href('home')}>← Übersicht</a></main>;
  const current: HubTab = TABS.includes(tab as HubTab) ? (tab as HubTab) : 'karten';
  return (
    <ModuleHub
      key={id}
      moduleId={id}
      name={data.module.name}
      subtitle={stats?.daysToExam != null ? `Prüfung in ${stats.daysToExam} ${stats.daysToExam === 1 ? 'Tag' : 'Tagen'}` : undefined}
      back={{ label: 'Übersicht', href: href('home') }}
      decks={data.decks}
      stats={stats}
      tab={current}
      onTab={(t) => navigate('module', { id, tab: t })}
      essentialOnly={data.module.essentialOnly}
      onEssential={async (on) => {
        await store.updateModule(id, { essentialOnly: on });
        await load();
      }}
      onStudy={(deckId) => navigate('study', { moduleId: id, deckId, title: deckId ? data.decks.find((d) => d.id === deckId)?.title : data.module.name })}
      onSheet={(deckId) => navigate('sheet', { moduleId: id, deckId })}
      manageLabel="Einstellungen"
      manage={<NativeModuleSettings store={store} module={data.module} onSaved={load} />}
      foot={<p className="who">{syncLabel(state)}</p>}
    />
  );
}

function NativeModuleSettings({ store, module, onSaved }: { store: LocalStore; module: Module; onSaved: () => Promise<void> }) {
  const [examDate, setExamDate] = useState(module.examDate ?? '');
  const [newPerDay, setNewPerDay] = useState(module.newPerDay);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <section className="view">
      <div className="view-head"><h2>Einstellungen</h2><p>Gilt nur für dich und wird beim nächsten Sync übertragen. Foliensätze und Lernpakete verwaltest du in der Weboberfläche.</p></div>
      <div className="panel form-grid">
        <label className="field"><span>Prüfungsdatum</span><input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} /></label>
        <label className="field"><span>Neue Karten pro Tag (nur ohne Prüfungsdatum)</span><input type="number" min={0} max={500} value={newPerDay} onChange={(e) => setNewPerDay(Number(e.target.value))} /></label>
        <div>
          <button className="btn primary" onClick={async () => {
            await store.updateModule(module.id, { examDate: examDate || null, newPerDay });
            setMsg('Gespeichert – wird beim nächsten Sync übertragen.');
            await onSaved();
          }}>Speichern</button>
        </div>
        {msg && <p className="fb ok">{msg}</p>}
      </div>
    </section>
  );
}
