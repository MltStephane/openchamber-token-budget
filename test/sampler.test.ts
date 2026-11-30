import { describe, expect, test } from 'bun:test';
import type { Usage } from '../service/model.ts';
import type { QuotaProvider, UsageReading } from '../service/providers/types.ts';
import { ACTIVE_SAMPLE_GAP_MS, IDLE_SAMPLE_GAP_MS, createSampler, isDue } from '../service/sampler.ts';
import { freshProviderState, sanitizeState, type State, type Store } from '../service/state.ts';

const H = 3600_000;
const NOW = 1_795_000_000_000;
const MIN = 60_000;

/** The store's contract, in memory. */
const memoryStore = (state: State): Store => ({ state: () => state, update: async (change) => { await change(state); }, flush: async () => undefined });

const fakeProvider = (id: QuotaProvider['id'], read: () => Promise<UsageReading>): QuotaProvider => ({
  id, opencodeProviderIds: new Set(), priceWeights: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 }, knownWindowsMs: [], missingLoginCode: `${id}Login`, read,
});
const usage = (at: number, provider: Usage['provider']): Usage => ({ at, provider, input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 });

describe('isDue', () => {
  test('the short gap while the provider’s tokens move, the long one otherwise, nothing during a cooldown', () => {
    const slot = { ...freshProviderState(), lastSampleAt: NOW };
    expect(isDue(slot, [], NOW + ACTIVE_SAMPLE_GAP_MS, 'activity')).toBe(false);
    expect(isDue(slot, [usage(NOW + 1, 'codex')], NOW + ACTIVE_SAMPLE_GAP_MS, 'activity')).toBe(true);
    expect(isDue(slot, [], NOW + IDLE_SAMPLE_GAP_MS, 'activity')).toBe(true);
    expect(isDue(slot, [], NOW + ACTIVE_SAMPLE_GAP_MS, 'minimum')).toBe(true);
    expect(isDue(slot, [], NOW + ACTIVE_SAMPLE_GAP_MS - 1, 'minimum')).toBe(false);
    expect(isDue({ ...slot, cooldownUntil: NOW + H }, [], NOW + IDLE_SAMPLE_GAP_MS, 'minimum')).toBe(false);
  });
});

describe('one sampler per provider', () => {
  test('a refusal from Codex backs Codex off and leaves Claude alone', async () => {
    const state = sanitizeState({}, NOW);
    const store = memoryStore(state);
    const claude = createSampler(fakeProvider('claude', async () => ({ refused: false, windows: { '5h': { percent: 3, resetAt: NOW + H, windowMs: 5 * H } } })), store, () => NOW);
    const codex = createSampler(fakeProvider('codex', async () => ({ refused: true, retryAfter: null })), store, () => NOW);
    await Promise.all([claude.sample(), codex.sample()]);

    expect(state.providers.codex.cooldownUntil).toBe(NOW + 5 * MIN);
    expect(state.providers.codex.rateLimited).toBe(1);
    expect(state.providers.codex.samples).toEqual([]);
    expect(state.providers.claude.cooldownUntil).toBe(0);
    expect(state.providers.claude.rateLimited).toBe(0);
    expect(state.providers.claude.samples).toHaveLength(1);
  });

  test('a second refusal in a row doubles the wait; a success resets the count', async () => {
    let now = NOW;
    let refuse = true;
    const state = sanitizeState({}, NOW);
    const codex = createSampler(fakeProvider('codex', async () => (refuse ? { refused: true, retryAfter: null } : { refused: false, windows: { '30d': { percent: 1, resetAt: null, windowMs: 30 * 24 * H } } })), memoryStore(state), () => now);
    await codex.sample();
    now = state.providers.codex.cooldownUntil;
    await codex.sample('minimum');
    expect(state.providers.codex.cooldownUntil).toBe(now + 10 * MIN);
    now = state.providers.codex.cooldownUntil;
    refuse = false;
    await codex.sample('minimum');
    expect(state.providers.codex.rateLimited).toBe(0);
    expect(state.providers.codex.samples).toHaveLength(1);
  });

  test('a failed reading keeps its code, or becomes unreachable without one', async () => {
    const state = sanitizeState({}, NOW);
    await createSampler(fakeProvider('codex', async () => { throw new Error('socket hang up'); }), memoryStore(state), () => NOW).sample();
    expect(state.providers.codex.error).toEqual({ code: 'quotaUnreachable' });
    expect(state.providers.codex.lastSampleAt).toBe(NOW);
    expect(state.providers.claude.error).toBeNull();
  });
});
