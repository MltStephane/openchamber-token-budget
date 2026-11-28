// Learns how much each kind of token weighs in Claude's usage percent.
// Pure: no I/O, so it can be tested on its own.
import type { Cycle } from './cycles.ts';
import { TYPES, type TokenType, type Totals } from './model.ts';
import { confidenceOf, fitTowardOne } from './ridge.ts';

/** Anthropic list-price ratios to base input, the starting recipe. Reasoning is billed as output. */
export const PRICE_WEIGHTS: Totals = { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 };
/**
 * Weights are given per output token: output is plentiful in every window, so it is always measured.
 * Input is not (a handful of tokens per step) and would make a shaky reference.
 */
export const REFERENCE: TokenType = 'output';
const relativeToReference = (weights: Totals): Totals => {
  const out = { ...weights };
  for (const t of TYPES) out[t] = weights[t] / weights[REFERENCE];
  return out;
};

export type Recipe = {
  source: 'learned' | 'prices';
  /** Weight of each type, relative to one output token. */
  weights: Totals;
  /** 0 = still the price ratio, 1 = set by the measurements alone. */
  confidence: Totals;
  /** Usage per weighted token of each model, relative to the most used one. Missing = 1. */
  modelFactors: Record<string, number>;
  cyclesUsed: number;
  cyclesExcluded: number;
};

export const MIN_CYCLES = 5;
export const MIN_TOTAL_PERCENT = 10;
// Few windows are enough: the ridge prior holds a model factor near 1 until the data pulls it away.
export const MIN_MODEL_CYCLES = 3;
/** Floor of a window's variance, in percent²: what the recipe cannot capture (timing, rounding on Anthropic's side). */
const MIN_VARIANCE = 0.05;
/** How strongly the price ratios hold, in units of well measured cycles. */
const PRIOR_STRENGTH = 20;
const MODEL_PRIOR_STRENGTH = 20;
const OUTLIER_POINTS = 1;
const OUTLIER_SIGMAS = 3;

const zero = (): Totals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

/** Weighted tokens of a cycle under a recipe, in input-token equivalents. */
export const weightedTokens = (cycle: Cycle, recipe: Pick<Recipe, 'weights' | 'modelFactors'>) => {
  let sum = 0;
  for (const [model, totals] of Object.entries(cycle.byModel)) {
    const factor = recipe.modelFactors[model] ?? 1;
    for (const type of TYPES) sum += factor * recipe.weights[type] * totals[type];
  }
  return sum;
};

export const priceRecipe = (cyclesUsed = 0, cyclesExcluded = 0): Recipe => ({
  source: 'prices',
  weights: relativeToReference(PRICE_WEIGHTS),
  confidence: zero(),
  modelFactors: {},
  cyclesUsed,
  cyclesExcluded,
});

/** Variance of a window's percent gain, in percent², from where its ticks may sit. */
export const varianceOf = (c: Cycle) => (c.raw > 0 ? (c.delta * c.rawError / c.raw) ** 2 : 0) + MIN_VARIANCE;

const fit = (cycles: Cycle[], excluded: number): Recipe => {
  const priceTotal = cycles.reduce((sum, c) => sum + weightedTokens(c, { weights: PRICE_WEIGHTS, modelFactors: {} }), 0);
  const percentTotal = cycles.reduce((sum, c) => sum + c.delta, 0);
  if (priceTotal <= 0) return priceRecipe(cycles.length, excluded);
  // Percent per price-weighted token, from all cycles pooled: the scale the prior starts from.
  const scale = percentTotal / priceTotal;
  const variances = cycles.map(varianceOf);
  const prior = TYPES.map((t) => scale * PRICE_WEIGHTS[t]);

  const modelVolume = new Map<string, { weighted: number; cycles: number }>();
  for (const c of cycles) {
    for (const [model, totals] of Object.entries(c.byModel)) {
      const entry = modelVolume.get(model) ?? { weighted: 0, cycles: 0 };
      entry.weighted += TYPES.reduce((s, t) => s + PRICE_WEIGHTS[t] * totals[t], 0);
      entry.cycles += 1;
      modelVolume.set(model, entry);
    }
  }
  const byVolume = [...modelVolume.entries()].sort((a, b) => b[1].weighted - a[1].weighted);
  // The most used model is the reference (factor 1); the others need enough windows to get their own.
  const fitted = byVolume.slice(1).filter(([, v]) => v.cycles >= MIN_MODEL_CYCLES).map(([m]) => m);
  const factors: Record<string, number> = {};

  let u = TYPES.map(() => 1);
  let typeFeatures: number[][] = [];
  for (let round = 0; round < 10; round += 1) {
    typeFeatures = cycles.map((c) => TYPES.map((t, k) => {
      let sum = 0;
      for (const [model, totals] of Object.entries(c.byModel)) sum += (factors[model] ?? 1) * totals[t];
      return prior[k]! * sum;
    }));
    u = fitTowardOne(typeFeatures, cycles.map((c) => c.delta), variances, u, PRIOR_STRENGTH);
    if (fitted.length === 0) break;
    const modelFeatures = cycles.map((c) => fitted.map((model) => {
      const totals = c.byModel[model];
      return totals ? TYPES.reduce((s, t, k) => s + prior[k]! * u[k]! * totals[t], 0) : 0;
    }));
    // Models without their own factor stay at 1: take their share off the target.
    const rest = cycles.map((c, i) => c.delta - typeFeatures[i]!.reduce((s, x, k) => s + x * u[k]!, 0) + modelFeatures[i]!.reduce((s, x, j) => s + x * (factors[fitted[j]!] ?? 1), 0));
    const m = fitTowardOne(modelFeatures, rest, variances, fitted.map((model) => factors[model] ?? 1), MODEL_PRIOR_STRENGTH);
    fitted.forEach((model, j) => { factors[model] = m[j]!; });
  }

  const reference = TYPES.indexOf(REFERENCE);
  u[reference] = Math.max(0.05, u[reference]!);
  const weights = zero();
  TYPES.forEach((t, k) => { weights[t] = PRICE_WEIGHTS[t] * u[k]!; });
  const confidence = zero();
  confidenceOf(typeFeatures, variances, PRIOR_STRENGTH).forEach((value, k) => { confidence[TYPES[k]!] = value; });
  return { source: 'learned', weights: relativeToReference(weights), confidence, modelFactors: factors, cyclesUsed: cycles.length, cyclesExcluded: excluded };
};

/** Learns the recipe from the 5 h windows, or keeps the price ratios while too little was measured. */
export const learnRecipe = (cycles: Cycle[]): Recipe => {
  // A window that gained percent with no token seen was spent outside OpenChamber.
  const usable = cycles.filter((c) => !(c.raw === 0 && c.delta >= 1));
  let excluded = cycles.length - usable.length;
  const enough = (list: Cycle[]) => list.length >= MIN_CYCLES && list.reduce((s, c) => s + c.delta, 0) >= MIN_TOTAL_PERCENT;
  if (!enough(usable)) return priceRecipe(usable.length, excluded);

  const first = fit(usable, excluded);
  // Drop windows the recipe cannot explain (usage elsewhere, a missed reading), then fit again.
  const percentPerWeighted = usable.reduce((s, c) => s + c.delta, 0) / usable.reduce((s, c) => s + weightedTokens(c, first), 0);
  const kept = usable.filter((c) => Math.abs(c.delta - percentPerWeighted * weightedTokens(c, first)) <= OUTLIER_POINTS + OUTLIER_SIGMAS * Math.sqrt(varianceOf(c)));
  if (kept.length === usable.length) return first;
  excluded += usable.length - kept.length;
  return enough(kept) ? fit(kept, excluded) : priceRecipe(kept.length, excluded);
};
