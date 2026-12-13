import type { Language } from '@naklearn/core';
import { ModuleHub, type HubTab } from '@naklearn/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type ModuleOverview } from '../api.ts';
import { LogoutLine } from '../me.tsx';
import { href, navigate } from '../router.ts';

const STATUS: Record<string, string> = {
  pending: 'wartet', rendering: 'Folien werden gelesen', generating: 'Karten werden erzeugt', ready: 'fertig', error: 'Fehler',
};
const TABS: HubTab[] = ['karten', 'glossar', 'uebungen', 'quiz', 'fortschritt', 'verwalten'];
type ModuleData = Awaited<ReturnType<typeof api.module>>;

export function ModulePage({ id, tab }: { id: string; tab?: string }) {
  const [data, setData] = useState<ModuleData | null>(null);
  const [stats, setStats] = useState<ModuleOverview | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, ov] = await Promise.all([api.module(id), api.overview()]);
      setData(r);
      setStats(ov.modules.find((m) => m.moduleId === id) ?? null);
    } catch (e) {
      setMsg(String((e as Error).message));
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const busy = !!data && (data.kitPending > 0 || data.decks.some((d) => d.status !== 'ready' && d.status !== 'error'));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [busy, load]);

  if (!data) return <main className="loading">{msg ?? 'Lade …'}</main>;
  const current: HubTab = TABS.includes(tab as HubTab) ? (tab as HubTab) : 'karten';
  const mod = data.module;

  return (
    <ModuleHub
      key={id}
      moduleId={id}
      name={mod.name}
      subtitle={stats?.daysToExam != null ? `Prüfung in ${stats.daysToExam} ${stats.daysToExam === 1 ? 'Tag' : 'Tagen'}` : `${data.decks.length} Foliensätze`}
      back={{ label: 'Übersicht', href: href('home') }}
      decks={data.decks}
      stats={stats}
      tab={current}
      onTab={(t) => navigate('module', { id, tab: t })}
      essentialOnly={mod.essentialOnly}
      onEssential={data.mine ? async (on) => {
        await api.updateModule(id, { essentialOnly: on });
        await load();
      } : undefined}
      onStudy={(deckId) => navigate('study', { moduleId: id, deckId, title: deckId ? data.decks.find((d) => d.id === deckId)?.title : mod.name })}
      onSheet={(deckId) => navigate('sheet', { moduleId: id, deckId })}
      onBrowse={() => navigate('browse', { moduleId: id })}
      foot={<LogoutLine />}
      manage={<Manage id={id} data={data} msg={msg} setMsg={setMsg} reload={load} />}
    />
  );
}

function Manage({ id, data, msg, setMsg, reload }: {
  id: string; data: ModuleData; msg: string | null; setMsg: (m: string | null) => void; reload: () => Promise<void>;
}) {
  const mod = data.module;
  const [form, setForm] = useState({ name: mod.name, language: mod.language as Language, examDate: mod.examDate ?? '', newPerDay: mod.newPerDay });
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const kitFile = useRef<HTMLInputElement>(null);
  const decks = data.decks;
  const withSummary = decks.filter((d) => d.summary);
  const missing = withSummary.filter((d) => !d.kit).length;

  async function upload(files: File[]) {
    if (!files.length) return;
    setMsg(`Lade ${files.length} Datei(en) hoch …`);
    try {
      const r = await api.upload(id, files);
      const skipped = r.skipped.map((s) => `${s.file}: ${s.reason}`).join(', ');
      setMsg(`${r.created.length} Foliensatz/-sätze hinzugefügt.${skipped ? ` Übersprungen: ${skipped}` : ''}`);
      await reload();
    } catch (e) {
      setMsg(String((e as Error).message));
    }
  }

  async function kits(onlyMissing: boolean) {
    const n = onlyMissing ? missing : withSummary.length;
    if (!confirm(`Lernpaket für ${n} Foliensatz/-sätze erzeugen? Das sind ${n} Claude-Aufrufe (Opus).`)) return;
    try {
      const r = await api.createKits(id, onlyMissing);
      setMsg(r.queued ? `${r.queued} Lernpaket(e) in der Warteschlange.` : 'Nichts zu tun – es läuft schon alles.');
      await reload();
    } catch (e) {
      setMsg(String((e as Error).message));
    }
  }

  return (
    <section className="view">
      <div className="view-head">
        <h2>Verwalten</h2>
        <p>Foliensätze hochladen, Lernpaket erzeugen und Einstellungen ändern.</p>
      </div>
      {msg && <p className="fb part">{msg}</p>}

      <div className="panel">
        <h3>Lernpaket</h3>
        <p>
          Pro Foliensatz erzeugt Claude ein Glossar, Übungen in acht Aufgabentypen, Hinweise auf Fehler in den Folien und eine Einstufung, welche Karten für die Klausur essentiell sind.
          {' '}{withSummary.length - missing} von {withSummary.length} Foliensätzen haben eins.
          {data.kitPending > 0 && <strong> {data.kitPending} werden gerade erzeugt …</strong>}
        </p>
        <div className="row">
          <button className="btn primary" disabled={!missing || data.kitPending > 0} onClick={() => void kits(true)}>Fehlende erzeugen ({missing})</button>
          <button className="btn" disabled={!withSummary.length || data.kitPending > 0} onClick={() => void kits(false)}>Alle neu erzeugen</button>
        </div>
        <p className="hint">Neue Foliensätze bekommen ihr Lernpaket automatisch nach den Karten. Neu erzeugen ersetzt Glossar und Übungen; dein Übungsfortschritt zu alten Aufgaben zählt dann nicht mehr.</p>
        <h4>Eigenes Lernpaket importieren</h4>
        <p className="hint">Eine JSON-Datei im Format „naklearn-kit“. Die Einträge werden den Foliensätzen über die Nummer am Titelanfang oder über den Titel zugeordnet.</p>
        <div className="row">
          <button className="btn" onClick={() => kitFile.current?.click()}>Datei wählen …</button>
          <button className="btn" disabled={!withSummary.length || data.kitPending > 0} onClick={async () => {
            if (!confirm(`Kernkarten für ${withSummary.length} Foliensätze einstufen lassen? Das sind ${withSummary.length} kurze Claude-Aufrufe (Sonnet).`)) return;
            const r = await api.classify(id);
            setMsg(`${r.queued} Foliensatz/-sätze werden eingestuft.`);
            await reload();
          }}>Nur Kernkarten einstufen</button>
          <input ref={kitFile} type="file" accept="application/json,.json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const r = await api.importKits(id, JSON.parse(await f.text()));
              setMsg(`${r.imported.length} Lernpaket(e) übernommen (${r.imported.reduce((s, x) => s + x.exercises, 0)} Übungen, ${r.imported.reduce((s, x) => s + x.glossary, 0)} Begriffe).${r.unmatched.length ? ` Ohne passenden Foliensatz: ${r.unmatched.join(', ')}` : ''}`);
              await reload();
            } catch (err) {
              setMsg(String((err as Error).message));
            }
          }} />
        </div>
      </div>

      <div
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void upload([...e.dataTransfer.files]); }}
        onClick={() => fileInput.current?.click()}
        role="button" tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.current?.click(); }}
      >
        <p><strong>Foliensätze hierher ziehen</strong> oder klicken (PDF, mehrere möglich)</p>
        <input ref={fileInput} type="file" accept="application/pdf" multiple hidden onChange={(e) => void upload([...(e.target.files ?? [])])} />
      </div>

      <div className="panel">
        <h3>Foliensätze</h3>
        <div className="tbl-wrap plain">
          <table className="stats">
            <thead><tr><th scope="col">Titel</th><th scope="col">Status</th><th scope="col">Folien</th><th scope="col">Karten</th><th scope="col">Lernpaket</th></tr></thead>
            <tbody>
              {decks.map((d) => (
                <tr key={d.id}>
                  <td><a href={href('deck', { id: d.id })}>{d.title}</a></td>
                  <td className={`status-${d.status}`}>{STATUS[d.status]}{d.error ? ` – ${d.error}` : ''}</td>
                  <td className="num">{d.pageCount || '–'}</td>
                  <td className="num">{d.noteCount}</td>
                  <td>{d.kit ? `${d.kit.glossary.length} Begriffe, ${d.kit.exercises.length} Übungen` : '–'}</td>
                </tr>
              ))}
              {decks.length === 0 && <tr><td colSpan={5} className="hint">Noch keine Foliensätze.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h3>Einstellungen</h3>
        {!data.mine && (
          <p className="fb part">
            Dieses Modul ist nicht in deinen Modulen.{' '}
            <button className="btn primary small" onClick={async () => { await api.joinModule(id); await reload(); }}>Hinzufügen</button>
          </p>
        )}
        <form
          className="form-grid"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.updateModule(id, data.mine
                ? { name: form.name, language: form.language, examDate: form.examDate || null, newPerDay: form.newPerDay }
                : { name: form.name, language: form.language });
              setMsg('Gespeichert.');
              await reload();
            } catch (err) {
              setMsg(String((err as Error).message));
            }
          }}
        >
          <label className="field"><span>Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
          <label className="field"><span>Kartensprache</span>
            <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value as Language })}>
              <option value="en">Englisch</option>
              <option value="de">Deutsch</option>
            </select>
          </label>
          {data.mine && <label className="field"><span>Prüfungsdatum</span><input type="date" value={form.examDate} onChange={(e) => setForm({ ...form, examDate: e.target.value })} /></label>}
          {data.mine && <label className="field"><span>Neue Karten pro Tag (nur ohne Prüfungsdatum)</span><input type="number" min={0} max={500} value={form.newPerDay} onChange={(e) => setForm({ ...form, newPerDay: Number(e.target.value) })} /></label>}
          <div><button className="btn primary" type="submit">Speichern</button></div>
        </form>
        <p className="hint">Die Sprache gilt für neu erzeugte Inhalte. Prüfungsdatum, neue Karten pro Tag und der Kartenumfang gelten nur für dich, Name und Sprache für alle.</p>
        <div className="row">
          {data.mine && <button className="btn" onClick={async () => { await api.leaveModule(id); navigate('home'); }}>Aus meinen Modulen entfernen</button>}
          {data.mine && data.memberCount <= 1 && (
            <button className="btn danger" onClick={async () => {
              if (!confirm(`Modul „${mod.name}“ für alle löschen?`)) return;
              await api.deleteModule(id);
              navigate('home');
            }}>Für alle löschen</button>
          )}
        </div>
        {data.memberCount > 1 && <p className="hint">{data.memberCount} Personen lernen dieses Modul – löschen geht erst, wenn nur noch du es hast.</p>}
      </div>
    </section>
  );
}
