import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createStore, freshProviderState, sanitizeState } from '../service/state.ts';

const NOW = 1_795_000_000_000;
const H = 3600_000;
const usage = { at: NOW - 1000, provider: 'claude' as const, model: 'opus', input: 1, output: 2, reasoning: 3, cacheRead: 4, cacheWrite: 5 };
const sample = { at: NOW - 2000, windows: { '5h': { percent: 3, resetAt: NOW + 1000, windowMs: 5 * H }, '7d': { percent: 1, resetAt: null, windowMs: 7 * 24 * H } } };
const codexSample = { at: NOW - 3000, windows: { '30d': { percent: 8, resetAt: NOW + 1000, windowMs: 30 * 24 * H } } };

describe('sanitizeState', () => {
  test('keeps valid readings and token counts, drops malformed ones', () => {
    const state = sanitizeState({
      trackedSince: NOW - 5000,
      providers: {
        claude: {
          samples: [sample, null, { at: 'yesterday', windows: {} }, { at: NOW, windows: { '5h': { percent: 'x', resetAt: 1, windowMs: 5 * H } } }, { at: NOW, windows: { '5h': { percent: 2, resetAt: 'soon', windowMs: 5 * H }, '7d': { percent: 4, resetAt: 9, windowMs: 7 * 24 * H } } }],
          lastSampleAt: NOW - 100, cooldownUntil: 'later', rateLimited: 2, error: { code: 'claudeExpired' },
        },
        codex: { samples: [codexSample, { at: NOW, windows: { weird: { percent: 1, resetAt: null } } }], error: { code: 'made-up' } },
      },
      usages: { good: usage, codex: { ...usage, provider: 'codex' }, bad: { ...usage, output: '2' }, alsoBad: 'x', badModel: { ...usage, model: 3 }, badProvider: { ...usage, provider: 'google' } },
    }, NOW);
    expect(state.trackedSince).toBe(NOW - 5000);
    expect(state.providers.claude.samples).toEqual([sample, { at: NOW, windows: { '7d': { percent: 4, resetAt: 9, windowMs: 7 * 24 * H } } }]);
    expect(state.providers.claude.lastSampleAt).toBe(NOW - 100);
    expect(state.providers.claude.cooldownUntil).toBe(0);
    expect(state.providers.claude.rateLimited).toBe(2);
    expect(state.providers.claude.error).toEqual({ code: 'claudeExpired' });
    expect(state.providers.codex.samples).toEqual([codexSample]);
    expect(state.providers.codex.error).toBeNull();
    expect(state.usages).toEqual({ good: usage, codex: { ...usage, provider: 'codex' } });
  });

  test('a 1.9 state loads as Claude data, nothing lost', () => {
    const legacy = {
      trackedSince: NOW - 5000,
      samples: [
        { at: NOW - 2000, windows: { '5h': { percent: 3, resetAt: NOW + 1000 }, '7d': { percent: 1, resetAt: null } } },
      ],
      usages: { m1: { at: NOW - 1000, model: 'opus', input: 1, output: 2, reasoning: 3, cacheRead: 4, cacheWrite: 5 } },
      lastSampleAt: NOW - 100,
      cooldownUntil: NOW + 60_000,
      rateLimited: 3,
      errors: { quota: { code: 'claudeExpired' }, tokens: { code: 'opencodeHttp', status: 502 } },
    };
    const state = sanitizeState(legacy, NOW);
    expect(state.trackedSince).toBe(NOW - 5000);
    expect(state.providers.claude).toEqual({ samples: [sample], lastSampleAt: NOW - 100, cooldownUntil: NOW + 60_000, rateLimited: 3, error: { code: 'claudeExpired' } });
    expect(state.providers.codex).toEqual(freshProviderState());
    expect(state.usages).toEqual({ m1: usage });
    expect(state.errors).toEqual({ tokens: { code: 'opencodeHttp', status: 502 } });
  });

  test('ignores the old single `error`, text or object, and error codes that no longer exist', () => {
    expect(sanitizeState({ error: 'Claude login missing' }, NOW).errors).toEqual({ tokens: null });
    expect(sanitizeState({ error: { code: 'claudeLogin' } }, NOW).providers.claude.error).toBeNull();
    const state = sanitizeState({ errors: { quota: { code: 'anthropicHttp', status: 500 }, tokens: { code: 'made-up' } } }, NOW);
    expect(state.providers.claude.error).toBeNull();
    expect(state.errors).toEqual({ tokens: null });
  });

  test('a wrong top-level type starts fresh, tracked from now', () => {
    for (const raw of [null, [], 'state', 42]) {
      expect(sanitizeState(raw, NOW)).toEqual({ trackedSince: NOW, usages: {}, providers: { claude: freshProviderState(), codex: freshProviderState() }, errors: { tokens: null } });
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
    expect(store.state().providers.claude.samples).toEqual([]);
    const names = await fs.readdir(dir);
    expect(names.some((name) => /^state\.json\.corrupt-\d+$/.test(name))).toBe(true);
    expect(names).not.toContain('state.json');
  });

  test('writes a burst of changes once, and the last change on flush', async () => {
    const file = await scratch();
    const store = await createStore(file);
    await store.update((state) => { state.providers.claude.rateLimited = 1; });
    await pause(50);
    expect((await saved(file)).providers.claude.rateLimited).toBe(1);
    // Within 2 s of the last write: held back.
    await store.update((state) => { state.providers.claude.rateLimited = 2; });
    await store.update((state) => { state.providers.claude.rateLimited = 3; });
    await pause(50);
    expect((await saved(file)).providers.claude.rateLimited).toBe(1);
    await store.flush();
    expect((await saved(file)).providers.claude.rateLimited).toBe(3);
  });

  test('prunes what is older than 60 days, for every provider', async () => {
    const file = await scratch();
    const old = Date.now() - 61 * 24 * 3600_000;
    await fs.writeFile(file, JSON.stringify({
      providers: {
        claude: { samples: [{ ...sample, at: old }, { ...sample, at: Date.now() }] },
        codex: { samples: [{ ...codexSample, at: old }, { ...codexSample, at: Date.now() }] },
      },
      usages: { old: { ...usage, at: old }, recent: { ...usage, at: Date.now() } },
    }));
    const store = await createStore(file);
    await store.update(() => undefined);
    expect(store.state().providers.claude.samples).toHaveLength(1);
    expect(store.state().providers.codex.samples).toHaveLength(1);
    expect(Object.keys(store.state().usages)).toEqual(['recent']);
    await store.flush();
  });
});
