import { StudySheet, type AgainCard } from '@naklearn/ui';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.ts';
import { TopNav } from '../me.tsx';
import { href } from '../router.ts';

type ModuleData = Awaited<ReturnType<typeof api.module>>;
const slideUrl = (deckId: string, page: number) => `/api/slides/${deckId}/${page}.jpg`;

export function SheetPage({ params }: { params: Record<string, string> }) {
  const moduleId = params.moduleId!;
  const [data, setData] = useState<ModuleData | null>(null);
  const [again, setAgain] = useState<AgainCard[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [m, w] = await Promise.all([api.module(moduleId), api.weak(moduleId)]);
      setData(m);
      setAgain(w);
    } catch (e) {
      setError(String((e as Error).message));
    }
  }, [moduleId]);

  useEffect(() => {
    void load();
  }, [load]);

  const running = data?.overviewRunning ?? false;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, [running, load]);

  if (!data) return <main className="page">{error ?? 'Lade …'}</main>;
  const decks = data.decks.filter((d) => d.summary);

  return (
    <main className="page">
      <TopNav />
      <header className="topbar">
        <a href={href('module', { id: moduleId })}>← {data.module.name}</a>
        <h1>Lernzettel</h1>
        <button
          disabled={running || decks.length === 0}
          title="Ein Claude-Aufruf (Sonnet): roter Faden, wiederkehrende Prinzipien, Verwechslungsgefahr und Prüfungsfallen über alle Foliensätze"
          onClick={async () => {
            if (!confirm('Übersicht über alle Lernzettel mit einem Claude-Aufruf erzeugen?')) return;
            try {
              await api.createOverview(moduleId);
              await load();
            } catch (e) {
              setError(String((e as Error).message));
            }
          }}
        >
          {running ? 'Übersicht wird erzeugt …' : data.module.overview ? 'Übersicht neu erzeugen' : 'Übersicht erzeugen'}
        </button>
      </header>
      {error && <p className="error">{error}</p>}
      {data.overviewError && !running && <p className="warn">Übersicht fehlgeschlagen: {data.overviewError}</p>}
      <StudySheet key={params.deckId ?? ''} decks={decks} deckId={params.deckId} overview={data.module.overview} again={again} slideUrl={slideUrl} printable />
    </main>
  );
}
