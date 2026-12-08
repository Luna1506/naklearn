import path from 'node:path';
import { buildApp } from './app.ts';
import { backupIfDue } from './backup.ts';
import { bootstrapAccounts } from './bootstrap.ts';
import { createChat } from './chat.ts';
import { createClaudeRunner } from './claude.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { createOverview } from './overview.ts';
import { createWorker, resetRunningJobs } from './generation.ts';

const cfg = loadConfig();
const db = openDb(path.join(cfg.dataDir, 'naklearn.db'));
resetRunningJobs(db);
const boot = bootstrapAccounts(db, {
  adminName: cfg.adminName, password: cfg.password, legacyToken: cfg.token,
  backupDir: path.join(cfg.dataDir, 'backups'), now: Date.now(),
});
if (boot.created) console.log(`[naklearn] Konto „${cfg.adminName}“ angelegt${boot.backup ? ` (Sicherung: ${boot.backup})` : ''}`);

const runClaude = createClaudeRunner({ claudePath: cfg.claudePath });
const worker = createWorker({
  db,
  dataDir: cfg.dataDir,
  runClaude,
  summaryModel: cfg.summaryModel,
  cardsModel: cfg.cardsModel,
});
worker.start();

const backup = () => {
  try {
    const f = backupIfDue(db, path.join(cfg.dataDir, 'backups'), Date.now());
    if (f) console.log(`[naklearn] Sicherung: ${f}`);
  } catch (e) {
    console.error('[naklearn] Sicherung fehlgeschlagen', e);
  }
};
backup();
setInterval(backup, 3_600_000).unref();

// Chat mit dem günstigen Modell (Sonnet), unabhängig von der Erzeugungs-Warteschlange.
const chat = createChat({ db, dataDir: cfg.dataDir, runClaude, model: cfg.summaryModel });
const overview = createOverview({ db, runClaude, model: cfg.summaryModel });
const app = buildApp({ db, cfg, worker, chat, overview });
await app.listen({ port: cfg.port, host: cfg.host });
console.log(`[naklearn] läuft auf http://localhost:${cfg.port} (Daten: ${cfg.dataDir}, Web: ${cfg.webDir ?? 'kein Build'})`);

const shutdown = async () => {
  await worker.stop();
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
