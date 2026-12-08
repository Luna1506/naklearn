import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { RunClaude } from './claude.ts';
import type { Db } from './db.ts';
import { buildOverviewPrompt } from './prompt.ts';
import * as repo from './repo.ts';

export interface OverviewService {
  /** Startet die Erzeugung im Hintergrund; false, wenn sie für dieses Modul schon läuft. */
  start(moduleId: string): boolean;
  status(moduleId: string): { running: boolean; error: string | null };
}

/** Modul-Übersicht aus allen Zusammenfassungen: ein Claude-Aufruf, nur auf Knopfdruck, außerhalb der Warteschlange. */
export function createOverview(deps: { db: Db; runClaude: RunClaude; model: string | null }): OverviewService {
  const { db, runClaude, model } = deps;
  // shortcut: Zustand nur im Speicher – ein Neustart vergisst laufende Erzeugungen und Fehler, dann einfach erneut drücken.
  const running = new Set<string>();
  const errors = new Map<string, string>();

  async function run(moduleId: string): Promise<void> {
    const mod = repo.getModule(db, moduleId);
    const decks = repo.listDecks(db, moduleId).filter((d) => d.summary);
    if (!mod || decks.length === 0) throw new Error('Noch keine Zusammenfassungen in diesem Modul');
    const prompt = buildOverviewPrompt({
      language: mod.language, moduleName: mod.name, decks: decks.map((d) => ({ title: d.title, summary: d.summary! })),
    });
    const cwd = await mkdtemp(path.join(tmpdir(), 'naklearn-overview-'));
    try {
      const r = await runClaude({ prompt, addDirs: [], cwd, model, timeoutMs: 300_000 });
      if (!r.ok) {
        throw new Error(r.kind === 'auth' ? 'Claude-Token ungültig oder abgelaufen'
          : r.kind === 'rate_limit' ? 'Claude-Limit erreicht – später erneut versuchen' : 'Erzeugung fehlgeschlagen');
      }
      const text = String(r.output).trim();
      if (!text) throw new Error('Leere Antwort');
      repo.setModuleOverview(db, moduleId, text);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }

  return {
    start(moduleId) {
      if (running.has(moduleId)) return false;
      running.add(moduleId);
      errors.delete(moduleId);
      run(moduleId)
        .catch((e: unknown) => errors.set(moduleId, e instanceof Error ? e.message : String(e)))
        .finally(() => running.delete(moduleId));
      return true;
    },
    status: (moduleId) => ({ running: running.has(moduleId), error: errors.get(moduleId) ?? null }),
  };
}
