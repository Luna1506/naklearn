import type { LocalStore } from '@naklearn/store';
import { useEffect, useState } from 'react';
import { NativeShell } from './NativeHome.tsx';
import type { SyncController, SyncState } from './controller.ts';
import { DEFAULT_SERVER } from './transport.ts';

export function NativeSettings({ store, sync, state }: { store: LocalStore; sync: SyncController; state: SyncState }) {
  const [account, setAccount] = useState<{ name: string | null } | null>(null);
  const [url, setUrl] = useState(DEFAULT_SERVER);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const refresh = () => void sync.account().then((a) => {
    setAccount(a);
    if (a) setUrl(a.url);
  });
  useEffect(refresh, [sync, state.phase]);

  return (
    <NativeShell selected="settings" state={state}>
      <div className="view-head"><h2>Einstellungen</h2></div>
      {account ? (
        <section className="panel card-form">
          <h3>Angemeldet als {account.name ?? '–'}</h3>
          <button className="btn full" onClick={() => void sync.sync()} disabled={state.phase === 'syncing'}>Jetzt synchronisieren</button>
          <button
            className="btn full danger"
            onClick={async () => {
              setBusy(true);
              let r = await sync.logout();
              if (r.unsynced > 0 && confirm(`${r.unsynced} Änderungen sind noch nicht synchronisiert und gehen verloren. Trotzdem abmelden?`)) {
                r = await sync.logout(true);
              }
              setBusy(false);
              setMsg(r.unsynced > 0 ? 'Nicht abgemeldet.' : 'Abgemeldet, lokale Daten gelöscht.');
              refresh();
            }}
            disabled={busy}
          >
            Abmelden
          </button>
        </section>
      ) : (
        <section className="panel card-form">
          <h3>Anmelden</h3>
          <p className="hint">Mit deinem NAKLearn-Namen und Passwort (Einladung von Luna).</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setMsg(null);
              try {
                await sync.login(url, name, password);
                setPassword('');
                refresh();
              } catch (err) {
                setMsg(String((err as Error).message ?? err));
              }
              setBusy(false);
            }}
          >
            <label>Name <input autoComplete="username" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label>Passwort <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            {advanced
              ? <label>Server-Adresse <input value={url} onChange={(e) => setUrl(e.target.value)} /></label>
              : <button type="button" className="link" onClick={() => setAdvanced(true)}>Erweitert</button>}
            <button className="btn primary full" disabled={busy || !name || !password || !/^https?:\/\//.test(url)}>Anmelden</button>
          </form>
        </section>
      )}
      {msg && <p className="hint">{msg}</p>}
      <p className="hint">Geräte-ID: {store.deviceId}</p>
    </NativeShell>
  );
}
