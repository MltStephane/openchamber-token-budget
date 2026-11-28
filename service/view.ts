// Everything the Work Status page draws, from the kept state. Pure: no I/O.
import type { StatusView, WindowView } from './contract.ts';
import { buildCycles, type Cycle } from './cycles.ts';
import { estimate, MIN_PERCENT, MIN_SPREAD_WINDOWS } from './estimate.ts';
import { buildHistory } from './history.ts';
import { WINDOW_KEYS, type WindowKey } from './model.ts';
import { MIN_CYCLES, MIN_TOTAL_PERCENT, learnRecipe } from './recipe.ts';
import type { State } from './state.ts';
import { buildTimeline } from './timeline.ts';

export const buildStatusView = (state: State, now: number): StatusView => {
  const usages = Object.values(state.usages);
  const cycles = Object.fromEntries(WINDOW_KEYS.map((key) => [key, buildCycles(key, state.samples, usages, state.trackedSince)])) as Record<WindowKey, Cycle[]>;
  const recipe = learnRecipe(cycles['5h']);
  const windows = {} as Record<WindowKey, WindowView>;
  for (const key of WINDOW_KEYS) {
    const e = estimate(key, cycles[key], recipe);
    windows[key] = {
      estimate: e,
      timeline: buildTimeline(key, state.samples, usages, state.trackedSince, e.budget, now),
      history: buildHistory(key, state.samples, usages, state.trackedSince, cycles[key], now),
    };
  }
  return {
    windows,
    recipe: { ...recipe, minCycles: MIN_CYCLES, minTotalPercent: MIN_TOTAL_PERCENT },
    minPercent: MIN_PERCENT,
    minSpreadWindows: MIN_SPREAD_WINDOWS,
    lastReadingAt: state.samples.at(-1)?.at ?? null,
    rateLimitedUntil: state.cooldownUntil > now ? state.cooldownUntil : null,
    // The quota is the section's subject: its failure comes first.
    error: state.errors.quota ?? state.errors.tokens,
  };
};
