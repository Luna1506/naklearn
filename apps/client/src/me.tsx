import { Shell } from '@naklearn/ui';
import { createContext, useContext, type ReactNode } from 'react';
import { api, type Me } from './api.ts';
import { href } from './router.ts';

export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);

export type AppSection = 'home' | 'all' | 'browse' | 'people' | 'account' | 'other';

/** Rahmen aller Studio-Seiten außerhalb eines Moduls. */
export function AppPage({ selected, children }: { selected: AppSection; children: ReactNode }) {
  const me = useMe();
  const nav = [
    { id: 'home', label: 'Übersicht', href: href('home') },
    { id: 'all', label: 'Alle Module', href: href('all') },
    { id: 'browse', label: 'Karten durchsuchen', href: href('browse') },
    ...(me?.isAdmin ? [{ id: 'people', label: 'Personen', href: href('people') }] : []),
    { id: 'account', label: 'Konto', href: href('account') },
  ];
  return (
    <Shell
      title="NAKLearn" subtitle="Karteikarten, Glossar und Übungen aus deinen Folien" nav={nav} selected={selected}
      foot={<LogoutLine />}
    >
      <div className="view wide">{children}</div>
    </Shell>
  );
}

export function LogoutLine() {
  const me = useMe();
  return (
    <p className="who">
      {me?.name ?? 'Angemeldet'} ·{' '}
      <button className="link" type="button" onClick={async () => { await api.logout(); location.hash = '#/'; location.reload(); }}>Abmelden</button>
    </p>
  );
}
