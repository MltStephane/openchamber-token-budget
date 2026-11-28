// Budget of a window from measured windows and a recipe. Pure: no I/O.
import type { Cycle } from './cycles.ts';
import type { WindowKey } from './model.ts';
import { weightedTokens, type Recipe } from './recipe.ts';

export type Estimate = {
  key: WindowKey;
  /** Raw tokens a full window holds with the user's usual mix, or null while too little was measured. */
  budget: number | null;
  /** The same budget weighted by the recipe, in output-token equivalents. */
  weightedBudget: number | null;
  /** Relative standard error of the budget (0.05 = ±5 %). */
  uncertainty: number | null;
  /** Percent points measured from tick to tick, all windows together. */
  measuredPercent: number;
  /** Windows that held at least two ticks. */
  windows: number;
  /**
   * Fewer than MIN_SPREAD_WINDOWS windows: how much windows differ is still unknown, so the margin
   * would only cover the timing and look better than it is.
   */
  provisional: boolean;
};

/** Windows needed before windows can be compared and the margin means something. */
export const MIN_SPREAD_WINDOWS = 3;

/** Percent points, tick to tick, needed before an estimate is shown. */
export const MIN_PERCENT = 2;

export const estimate = (key: WindowKey, cycles: Cycle[], recipe: Recipe): Estimate => {
  const counted = cycles.filter((c) => c.raw > 0);
  const raw = counted.reduce((s, c) => s + c.raw, 0);
  const weighted = counted.reduce((s, c) => s + weightedTokens(c, recipe), 0);
  const percent = counted.reduce((s, c) => s + c.delta, 0);
  const enough = percent >= MIN_PERCENT && raw > 0;
  // Two sources of error, the larger one wins: where each tick sits between readings,
  // and how much windows disagree with each other (a different mix of models or cache).
  const timing = Math.sqrt(counted.reduce((s, c) => s + c.rawError ** 2, 0)) / raw;
  let spread = 0;
  if (enough && counted.length >= MIN_SPREAD_WINDOWS) {
    const ratio = raw / percent;
    const residuals = counted.reduce((s, c) => s + (c.raw - ratio * c.delta) ** 2, 0);
    spread = Math.sqrt((residuals * counted.length) / (counted.length - 1)) / raw;
  }
  return {
    key,
    budget: enough ? (raw / percent) * 100 : null,
    weightedBudget: enough ? (weighted / percent) * 100 : null,
    uncertainty: enough ? Math.max(timing, spread) : null,
    measuredPercent: percent,
    windows: counted.length,
    provisional: counted.length < MIN_SPREAD_WINDOWS,
  };
};
