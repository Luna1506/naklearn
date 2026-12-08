import type { Deck, Module } from '@naklearn/core';
import type { LocalStore } from '@naklearn/store';
import { StudySheet, type AgainCard } from '@naklearn/ui';
import { useEffect, useState } from 'react';
import { href } from '../router.ts';

export function NativeSheet({ store, moduleId, deckId, slideUrl }: {
  store: LocalStore;
  moduleId: string;
  deckId?: string;
  slideUrl: (deckId: string, page: number) => string;
}) {
  const [data, setData] = useState<{ module: Module; decks: Deck[]; again: AgainCard[] } | null>(null);
  useEffect(() => {
    void Promise.all([store.moduleDetail(moduleId), store.againCards(moduleId)]).then(([d, again]) => {
      if (d) setData({ module: d.module, decks: d.decks.filter((x) => x.summary), again });
    });
  }, [store, moduleId]);
  if (!data) return <main className="page native"><a href={href('module', { id: moduleId })}>← Modul</a></main>;
  return (
    <main className="page native">
      <header className="topbar">
        <a href={href('module', { id: moduleId })}>←</a>
        <h1>Lernzettel</h1>
      </header>
      <StudySheet decks={data.decks} deckId={deckId} overview={data.module.overview} again={data.again} slideUrl={slideUrl} />
      {!data.module.overview && data.decks.length > 1 && (
        <p className="muted small">Die Übersicht über alle Foliensätze lässt sich in der Weboberfläche erzeugen und kommt dann per Sync aufs Handy.</p>
      )}
    </main>
  );
}
