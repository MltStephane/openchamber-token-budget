import { expect, test } from 'bun:test';
import type { Sample, Usage } from '../service/model.ts';
import { sanitizeState, type State } from '../service/state.ts';
import { buildStatusView } from '../service/view.ts';

const H = 3600_000;
const D = 24 * H;
const START = 100 * H;

/** Two hours into a 5 h window, read every 6 minutes, with the gauge one point per 50 000 tokens. */
const simulated = (): State => {
  const state = sanitizeState({}, START);
  const reset5h = START + 5 * H;
  const reset7d = START + 6 * D;
  let spent = 0;
  for (let step = 0; step <= 20; step += 1) {
    const at = START + step * 6 * 60_000;
    if (step > 0) {
      const usage: Usage = { at: at - 1, provider: 'claude', model: 'opus', input: 2, output: 2000, reasoning: 0, cacheRead: 18_000, cacheWrite: 0 };
      state.usages[`m${step}`] = usage;
      spent += 20_002;
    }
    const sample: Sample = { at, windows: {
      '5h': { percent: Math.floor(spent / 50_000), resetAt: reset5h, windowMs: 5 * H },
      '7d': { percent: 10 + Math.floor(spent / 500_000), resetAt: reset7d, windowMs: 7 * D },
    } };
    state.providers.claude.samples.push(sample);
  }
  return state;
};

test('builds both Claude windows from the kept state', () => {
  const now = START + 2 * H + 60_000;
  const view = buildStatusView(simulated(), now);
  expect(view.providers.map((p) => p.id)).toEqual(['claude']);
  const claude = view.providers[0]!;
  expect(claude.windows.map((w) => [w.key, w.windowMs])).toEqual([['5h', 5 * H], ['7d', 7 * D]]);
  for (const window of claude.windows) {
    expect(window.timeline).not.toBeNull();
    expect(window.history).toHaveLength(1);
  }
  expect(claude.windows[0]!.estimate.budget).not.toBeNull();
  expect(claude.windows[0]!.timeline!.points.at(-1)!.tokens).toBe(20 * 20_002);
  expect(claude.recipe.source).toBe('prices');
  expect(claude.lastReadingAt).toBe(START + 2 * H);
});

test('Claude is listed with its two windows before any reading once OpenCode recorded a Claude reply, Codex is not', () => {
  const state = sanitizeState({}, START);
  expect(buildStatusView(state, START).providers).toEqual([]);
  state.usages.c1 = { at: START - 1, provider: 'claude', input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 };
  const view = buildStatusView(state, START);
  expect(view.providers.map((p) => p.id)).toEqual(['claude']);
  expect(view.providers[0]!.windows.map((w) => w.key)).toEqual(['5h', '7d']);
  expect(view.providers[0]!.windows.every((w) => w.timeline === null && w.history.length === 0)).toBe(true);
});

test('Codex is listed once it has a reading; until then its errors stay silent', () => {
  const state = simulated();
  state.providers.codex.error = { code: 'codexLogin' };
  expect(buildStatusView(state, START).providers.map((p) => p.id)).toEqual(['claude']);

  state.providers.codex.error = null;
  state.providers.codex.samples.push({ at: START, windows: {
    '7d': { percent: 4, resetAt: START + 6 * D, windowMs: 7 * D },
    '5h': { percent: 12, resetAt: START + 4 * H, windowMs: 5 * H },
  } });
  state.usages.codex1 = { at: START + 60_000, provider: 'codex', input: 1, output: 500, reasoning: 0, cacheRead: 0, cacheWrite: 0 };
  const view = buildStatusView(state, START + 2 * H);
  expect(view.providers.map((p) => p.id)).toEqual(['claude', 'codex']);
  const codex = view.providers[1]!;
  expect(codex.windows.map((w) => w.key)).toEqual(['5h', '7d']);
  expect(codex.lastReadingAt).toBe(START);
  // Each provider counts only its own tokens.
  expect(codex.windows[0]!.timeline!.points.at(-1)!.tokens).toBe(501);
  expect(view.providers[0]!.windows[0]!.timeline!.points.at(-1)!.tokens).toBe(20 * 20_002);
});

test('a provider whose login is missing is not listed, past readings included; another error keeps it', () => {
  const state = simulated();
  state.providers.codex.samples.push({ at: START, windows: { '5h': { percent: 12, resetAt: START + 4 * H, windowMs: 5 * H } } });
  state.providers.codex.error = { code: 'codexLogin' };
  expect(buildStatusView(state, START).providers.map((p) => p.id)).toEqual(['claude']);

  state.providers.claude.error = { code: 'claudeLogin' };
  expect(buildStatusView(state, START).providers).toEqual([]);

  state.providers.claude.error = { code: 'claudeExpired' };
  state.providers.codex.error = { code: 'quotaHttp', status: 503 };
  state.usages.codex1 = { at: START - 1, provider: 'codex', input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 };
  expect(buildStatusView(state, START).providers.map((p) => p.id)).toEqual(['claude', 'codex']);
});

test('a signed-in provider with readings but no reply recorded in OpenCode is not listed', () => {
  const state = simulated();
  state.providers.codex.samples.push({ at: START, windows: { '30d': { percent: 0, resetAt: START + 20 * D, windowMs: 30 * D } } });
  expect(buildStatusView(state, START).providers.map((p) => p.id)).toEqual(['claude']);

  state.usages.codex1 = { at: START - 1, provider: 'codex', input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0 };
  expect(buildStatusView(state, START).providers.map((p) => p.id)).toEqual(['claude', 'codex']);
});

test('a provider error stays with its provider; the token error is shared', () => {
  const state = simulated();
  state.providers.claude.error = { code: 'quotaHttp', status: 503 };
  state.errors.tokens = { code: 'opencodeDenied' };
  const view = buildStatusView(state, START);
  expect(view.providers[0]!.error).toEqual({ code: 'quotaHttp', status: 503 });
  expect(view.tokensError).toEqual({ code: 'opencodeDenied' });
  state.providers.claude.error = null;
  state.errors.tokens = null;
  expect(buildStatusView(state, START).providers[0]!.error).toBeNull();
  expect(buildStatusView(state, START).tokensError).toBeNull();
});

test('reports a rate limit only while it lasts, per provider', () => {
  const state = simulated();
  state.providers.claude.cooldownUntil = START + H;
  expect(buildStatusView(state, START).providers[0]!.rateLimitedUntil).toBe(START + H);
  expect(buildStatusView(state, START + H).providers[0]!.rateLimitedUntil).toBeNull();
});

// Deterministic pseudo-random numbers.
let seed = 11;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };

test('recovers a known budget on 30-day Codex windows, with OpenAI price ratios', () => {
  // The gauge moves one point per 400 000 tokens weighted at OpenAI's ratios (cache read 0.05,
  // half Anthropic's), read every hour like the idle sampler would, over three 30-day windows.
  const perPercent = 400_000;
  const state = sanitizeState({}, 0);
  let t = 0;
  for (let w = 0; w < 3; w += 1) {
    const reset = t + 30 * D;
    let spent = 0;
    state.providers.codex.samples.push({ at: t + 1, windows: { '30d': { percent: 0, resetAt: reset, windowMs: 30 * D } } });
    for (let hour = 1; hour < 30 * 24; hour += 1) {
      t = reset - 30 * D + hour * H;
      const u: Usage = { at: t - 1, provider: 'codex', model: 'gpt-6', input: Math.round(2000 * rand()), output: Math.round(4000 * rand()), reasoning: Math.round(1000 * rand()), cacheRead: Math.round(200_000 * rand()), cacheWrite: 0 };
      state.usages[`c${w}-${hour}`] = u;
      spent += u.input + 5 * (u.output + u.reasoning) + 0.05 * u.cacheRead;
      state.providers.codex.samples.push({ at: t, windows: { '30d': { percent: Math.min(100, Math.floor(spent / perPercent)), resetAt: reset, windowMs: 30 * D } } });
    }
    t = reset + 1;
  }
  const codex = buildStatusView(state, t).providers.find((p) => p.id === 'codex')!;
  expect(codex.windows.map((w) => w.key)).toEqual(['30d']);
  const { estimate } = codex.windows[0]!;
  expect(estimate.windows).toBe(3);
  expect(codex.recipe.source).toBe('prices');
  expect(codex.recipe.weights.cacheRead).toBeCloseTo(0.01, 10);
  // Per output token (×5 input), a full window truly holds perPercent × 100 / 5.
  expect(Math.abs(estimate.weightedBudget! / ((perPercent * 100) / 5) - 1)).toBeLessThan(0.01);
  // Past windows are 30 days long in the history too.
  for (const window of codex.windows[0]!.history) expect(window.resetAt - window.start).toBe(30 * D);
});
