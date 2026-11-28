import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createStore, sanitizeState } from '../service/state.ts';

const NOW = 1_795_000_000_000;
const usage = { at: NOW - 1000, model: 'opus', input: 1, output: 2, reasoning: 3, cacheRead: 4, cacheWrite: 5 };
const sample = { at: NOW - 2000, windows: { '5h': { percent: 3, resetAt: NOW + 1000 }, '7d': { percent: 1, resetAt: null } } };

describe('sanitizeState', () => {
  test('keeps valid readings and token counts, drops malformed ones', () => {
    const state = sanitizeState({
      trackedSince: NOW - 5000,
      samples: [sample, null, { at: 'yesterday', windows: {} }, { at: NOW, windows: { '5h': { percent: 'x', resetAt: 1 } } }, { at: NOW, windows: { '5h': { percent: 2, resetAt: 'soon' }, '7d': { percent: 4, resetAt: 9 } } }],
      usages: { good: usage, bad: { ...usage, output: '2' }, alsoBad: 'x', badModel: { ...usage, model: 3 } },
      lastSampleAt: NOW - 100, cooldownUntil: 'later', rateLimited: 2,
    }, NOW);
    expect(state.trackedSince).toBe(NOW - 5000);
    expect(state.samples).toEqual([sample, { at: NOW, windows: { '7d': { percent: 4, resetAt: 9 } } }]);
    expect(state.usages).toEqual({ good: usage });
    expect(state.lastSampleAt).toBe(NOW - 100);
    expect(state.cooldownUntil).toBe(0);
    expect(state.rateLimited).toBe(2);
  });

  test('ignores the old single `error`, text or object, and keeps valid error slots', () => {
    expect(sanitizeState({ error: 'Claude login missing' }, NOW).errors).toEqual({ quota: null, tokens: null });
    expect(sanitizeState({ error: { code: 'claudeLogin' } }, NOW).errors).toEqual({ quota: null, tokens: null });
    expect(sanitizeState({ errors: { quota: { code: 'anthropicHttp', status: 500 }, tokens: { code: 'made-up' } } }, NOW).errors)
      .toEqual({ quota: { code: 'anthropicHttp', status: 500 }, tokens: null });
  });

  test('a wrong top-level type starts fresh, tracked from now', () => {
    for (const raw of [null, [], 'state', 42]) {
      expect(sanitizeState(raw, NOW)).toEqual({ trackedSince: NOW, samples: [], usages: {}, lastSampleAt: 0, cooldownUntil: 0, rateLimited: 0, errors: { quota: null, tokens: null } });
    }
  });
});

describe('createStore', () => {
  let dir = '';
  afterEach(async () => { if (dir) await fs.rm(dir, { recursive: true, force: true }); });
  const scratch = async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'token-budget-')); return path.join(dir, 'state.json'); };
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const saved = async (file: string) => JSON.parse(await fs.readFile(file, 'utf8'));

  test('keeps an invalid file aside and starts fresh', async () => {
    const file = await scratch();
    await fs.writeFile(file, '{"samples": [');
    const store = await createStore(file);
    expect(store.state().samples).toEqual([]);
    const names = await fs.readdir(dir);
    expect(names.some((name) => /^state\.json\.corrupt-\d+$/.test(name))).toBe(true);
    expect(names).not.toContain('state.json');
  });

  test('writes a burst of changes once, and the last change on flush', async () => {
    const file = await scratch();
    const store = await createStore(file);
    await store.update((state) => { state.rateLimited = 1; });
    await pause(50);
    expect((await saved(file)).rateLimited).toBe(1);
    // Within 2 s of the last write: held back.
    await store.update((state) => { state.rateLimited = 2; });
    await store.update((state) => { state.rateLimited = 3; });
    await pause(50);
    expect((await saved(file)).rateLimited).toBe(1);
    await store.flush();
    expect((await saved(file)).rateLimited).toBe(3);
  });

  test('prunes what is older than 60 days', async () => {
    const file = await scratch();
    const old = Date.now() - 61 * 24 * 3600_000;
    await fs.writeFile(file, JSON.stringify({ samples: [{ ...sample, at: old }, { ...sample, at: Date.now() }], usages: { old: { ...usage, at: old }, recent: { ...usage, at: Date.now() } } }));
    const store = await createStore(file);
    await store.update(() => undefined);
    expect(store.state().samples).toHaveLength(1);
    expect(Object.keys(store.state().usages)).toEqual(['recent']);
    await store.flush();
  });
});
