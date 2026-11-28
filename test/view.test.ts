import { expect, test } from 'bun:test';
import type { Sample, Usage } from '../service/model.ts';
import { sanitizeState, type State } from '../service/state.ts';
import { buildStatusView } from '../service/view.ts';

const H = 3600_000;
const START = 100 * H;

/** Two hours into a 5 h window, read every 6 minutes, with the gauge one point per 50 000 tokens. */
const simulated = (): State => {
  const state = sanitizeState({}, START);
  const reset5h = START + 5 * H;
  const reset7d = START + 6 * 24 * H;
  let spent = 0;
  for (let step = 0; step <= 20; step += 1) {
    const at = START + step * 6 * 60_000;
    if (step > 0) {
      const usage: Usage = { at: at - 1, model: 'opus', input: 2, output: 2000, reasoning: 0, cacheRead: 18_000, cacheWrite: 0 };
      state.usages[`m${step}`] = usage;
      spent += 20_002;
    }
    const sample: Sample = { at, windows: { '5h': { percent: Math.floor(spent / 50_000), resetAt: reset5h }, '7d': { percent: 10 + Math.floor(spent / 500_000), resetAt: reset7d } } };
    state.samples.push(sample);
  }
  return state;
};

test('builds both windows from the kept state', () => {
  const now = START + 2 * H + 60_000;
  const view = buildStatusView(simulated(), now);
  for (const key of ['5h', '7d'] as const) {
    expect(view.windows[key].timeline).not.toBeNull();
    expect(view.windows[key].history).toHaveLength(1);
  }
  expect(view.windows['5h'].estimate.budget).not.toBeNull();
  expect(view.windows['5h'].timeline!.points.at(-1)!.tokens).toBe(20 * 20_002);
  expect(view.recipe.source).toBe('prices');
  expect(view.lastReadingAt).toBe(START + 2 * H);
});

test('shows the quota error before the token error', () => {
  const state = simulated();
  state.errors = { quota: { code: 'anthropicHttp', status: 503 }, tokens: { code: 'opencodeDenied' } };
  expect(buildStatusView(state, START).error).toEqual({ code: 'anthropicHttp', status: 503 });
  state.errors.quota = null;
  expect(buildStatusView(state, START).error).toEqual({ code: 'opencodeDenied' });
  state.errors.tokens = null;
  expect(buildStatusView(state, START).error).toBeNull();
});

test('reports a rate limit only while it lasts', () => {
  const state = simulated();
  state.cooldownUntil = START + H;
  expect(buildStatusView(state, START).rateLimitedUntil).toBe(START + H);
  expect(buildStatusView(state, START + H).rateLimitedUntil).toBeNull();
});
