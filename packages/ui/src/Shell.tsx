import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface NavItem {
  id: string;
  label: string;
  count?: number | string;
  href?: string;
  onClick?: () => void;
}

const THEME_KEY = 'naklearn:theme';

export function initTheme(): void {
  let t: string | null = null;
  try { t = localStorage.getItem(THEME_KEY); } catch { /* kein Speicher */ }
  const sys = typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t ?? sys;
}

function ThemeButton() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  return (
    <button type="button" className="theme-btn" aria-pressed={dark} onClick={() => {
      setDark(!dark);
      try { localStorage.setItem(THEME_KEY, dark ? 'light' : 'dark'); } catch { /* egal */ }
    }}>
      <span className="sw" aria-hidden="true" />Dunkler Modus
    </button>
  );
}

/**
 * Rahmen wie auf der Lernseite: links Marke und Navigation, rechts der Inhalt.
 * Auf schmalen Bildschirmen wird die Leiste zur Kopfzeile mit waagerecht scrollbarer Navigation.
 */
export function Shell({ title, subtitle, back, nav, selected, foot, children }: {
  title: string;
  subtitle?: string;
  back?: { label: string; href: string };
  nav: NavItem[];
  selected?: string;
  foot?: ReactNode;
  children: ReactNode;
}) {
  const navRef = useRef<HTMLElement>(null);
  // Auf dem Handy ist die Navigation eine waagerechte Leiste: den aktiven Bereich sichtbar halten.
  useEffect(() => {
    const el = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && navRef.current && navRef.current.scrollWidth > navRef.current.clientWidth) {
      navRef.current.scrollLeft += el.getBoundingClientRect().left - navRef.current.getBoundingClientRect().left - 16;
    }
  }, [selected]);
  return (
    <div className="app">
      <a className="skip" href="#main">Zum Inhalt</a>
      <aside className="side">
        <div className="brand">
          {back && <a className="back" href={back.href}>← {back.label}</a>}
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <nav className="nav" aria-label="Bereiche" ref={navRef}>
          {nav.map((n) => {
            const inner = <>{n.label}{n.count !== undefined && <span className="count">{n.count}</span>}</>;
            const current = n.id === selected ? 'page' : undefined;
            return n.href
              ? <a key={n.id} href={n.href} aria-current={current}>{inner}</a>
              : <button key={n.id} type="button" aria-current={current} onClick={n.onClick}>{inner}</button>;
          })}
        </nav>
        <div className="side-foot">
          {foot}
          <ThemeButton />
        </div>
      </aside>
      <main id="main">{children}</main>
    </div>
  );
}
