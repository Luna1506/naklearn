import type { InjectOptions } from 'fastify';
import { describe, expect, it } from 'vitest';
import { addDevice, createUser } from '../src/accounts.ts';
import { buildApp } from '../src/app.ts';
import type { ClaudeRequest, ClaudeResult } from '../src/claude.ts';
import type { Config } from '../src/config.ts';
import { createOverview } from '../src/overview.ts';
import * as repo from '../src/repo.ts';
import { memDb } from './helpers.ts';

const NOW = new Date('2026-12-08T18:00:00+09:00').getTime();

function setup(reply: (req: ClaudeRequest) => Promise<ClaudeResult> = async () => ({ ok: true, output: '## Big picture\n- **IAM** …', usage: null })) {
  const cfg: Config = {
    dataDir: '/tmp', port: 0, host: '127.0.0.1', token: 'secret', deviceId: 'laptop', password: null, adminName: 'luna',
    sessionSecret: 's', publicUrl: null, claudePath: '/bin/false', summaryModel: 'sonnet', cardsModel: 'opus', webDir: null,
  };
  const db = memDb();
  const calls: ClaudeRequest[] = [];
  const overview = createOverview({ db, model: 'sonnet', runClaude: (req) => { calls.push(req); return reply(req); } });
  const worker = { wake() {}, resume() {}, status: () => ({ state: 'idle' as const, pauseReason: null, pausedUntil: null, current: null, queued: 0 }) };
  const raw = buildApp({ db, cfg, worker, overview, now: () => NOW });
  const user = createUser(db, { name: 'luna2', password: 'pw-luna-123', isAdmin: false, now: NOW });
  const { token } = addDevice(db, user.id, 'Handy', NOW);
  const mod = repo.createModule(db, { name: 'Cloud Security', language: 'en', createdBy: user.id }, NOW);
  const deck = repo.createDeck(db, { moduleId: mod.id, title: 'week10 IAM', pdfSha256: 's' }, NOW);
  const card = (slideRefs: number[]) => repo.insertNote(db, {
    deckId: deck.id, kind: 'qa', front: 'Q', back: 'A', slideRefs, frontImagePage: null, tags: [], source: 'chunk', position: 0,
  }, NOW).cards[0]!.id;
  const app = { inject: (o: InjectOptions) => raw.inject({ ...o, headers: { authorization: `Bearer ${token}`, ...o.headers } }) };
  return { app, db, calls, mod, deck, card };
}

const settle = () => new Promise((r) => setTimeout(r, 10));

describe('Lernzettel', () => {
  it('zählt „Nochmal“ je Karte, ohne zurückgenommene Bewertungen', async () => {
    const { app, mod, deck, card } = setup();
    const a = card([3, 4]);
    card([9]);
    const answer = (cardId: string, rating: number) =>
      app.inject({ method: 'POST', url: '/api/study/answer', payload: { cardId, rating, durationMs: 1000 } });
    await answer(a, 1);
    await answer(a, 3);
    const undone = (await answer(a, 1)).json().revlogId;
    await app.inject({ method: 'POST', url: '/api/study/undo', payload: { revlogId: undone } });
    const r = await app.inject({ method: 'GET', url: `/api/modules/${mod.id}/weak` });
    expect(r.json()).toEqual([{ deckId: deck.id, slideRefs: [3, 4], again: 1 }]);
  });

  it('erzeugt die Modul-Übersicht im Hintergrund aus allen Zusammenfassungen', async () => {
    const { app, db, calls, mod, deck } = setup();
    expect((await app.inject({ method: 'POST', url: `/api/modules/${mod.id}/overview` })).statusCode).toBe(409);
    repo.updateDeck(db, deck.id, { summary: '## IAM\n- **Role** (p. 3)' }, NOW);
    const seqBefore = (db.prepare('SELECT seq FROM module WHERE id = ?').get(mod.id) as { seq: number }).seq;
    expect((await app.inject({ method: 'POST', url: `/api/modules/${mod.id}/overview` })).json()).toEqual({ ok: true });
    await settle();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.prompt).toContain('=== Lecture 1: week10 IAM ===\n## IAM\n- **Role** (p. 3)');
    expect(calls[0]!.jsonSchema).toBeUndefined();
    const m = (await app.inject({ method: 'GET', url: `/api/modules/${mod.id}` })).json();
    expect(m.module.overview).toBe('## Big picture\n- **IAM** …');
    expect(m.overviewRunning).toBe(false);
    expect((db.prepare('SELECT seq FROM module WHERE id = ?').get(mod.id) as { seq: number }).seq).toBeGreaterThan(seqBefore);
  });

  it('meldet Fehler der Erzeugung und behält die alte Übersicht', async () => {
    const { app, db, mod, deck } = setup(async () => ({ ok: false, kind: 'rate_limit', message: 'limit' }));
    repo.updateDeck(db, deck.id, { summary: '## IAM' }, NOW);
    repo.setModuleOverview(db, mod.id, 'alt');
    await app.inject({ method: 'POST', url: `/api/modules/${mod.id}/overview` });
    await settle();
    const m = (await app.inject({ method: 'GET', url: `/api/modules/${mod.id}` })).json();
    expect(m.overviewError).toMatch(/Limit/);
    expect(m.module.overview).toBe('alt');
  });
});
