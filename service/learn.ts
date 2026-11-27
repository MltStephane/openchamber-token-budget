// Learns how much each kind of token weighs in Claude's usage percent.
// Pure: no I/O, so it can be tested on its own.

export type WindowKey = '5h' | '7d';
export const WINDOW_KEYS: WindowKey[] = ['5h', '7d'];

export type Sample = { at: number; windows: Partial<Record<WindowKey, { percent: number; resetAt: number | null }>> };
export type Usage = { at: number; model?: string; input: number; output: number; reasoning: number; cacheRead: number; cacheWrite: number };

export const TYPES = ['input', 'output', 'cacheRead', 'cacheWrite'] as const;
export type TokenType = (typeof TYPES)[number];
export type Totals = Record<TokenType, number>;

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

/**
 * One window between two resets, measured from the moment the gauge reached one whole percent
 * to the moment it reached a later one. Both moments lie between two readings: the tokens spent
 * in such a gap count half, and the other half is the error.
 */
export type Cycle = {
  key: WindowKey;
  resetAt: number;
  /** Percent points between the first and the last tick. */
  delta: number;
  /** Raw tokens between the two ticks. */
  raw: number;
  /** Standard error of `raw`, from where the ticks may sit inside their gaps. */
  rawError: number;
  byModel: Record<string, Totals>;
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
const SAME_RESET_MS = 15 * 60 * 1000;
/** Floor of a window's variance, in percent²: what the recipe cannot capture (timing, rounding on Anthropic's side). */
const MIN_VARIANCE = 0.05;
/** How strongly the price ratios hold, in units of well measured cycles. */
const PRIOR_STRENGTH = 20;
const MODEL_PRIOR_STRENGTH = 20;
const OUTLIER_POINTS = 1;
const OUTLIER_SIGMAS = 3;

const zero = (): Totals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const modelOf = (u: Usage) => u.model || 'inconnu';
export const rawTokens = (u: Usage) => u.input + u.output + u.reasoning + u.cacheRead + u.cacheWrite;
const sameReset = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) < SAME_RESET_MS;

/** Readings grouped by window (same reset), oldest first, taken after token tracking began. */
export const groupByWindow = (key: WindowKey, samples: Sample[], trackedSince: number): Sample[][] => {
  const sorted = samples.filter((s) => s.at >= trackedSince && s.windows[key]?.resetAt != null).sort((a, b) => a.at - b.at);
  const groups: Sample[][] = [];
  for (const sample of sorted) {
    const group = groups.at(-1);
    if (group && sameReset(group[0]!.windows[key]!.resetAt, sample.windows[key]!.resetAt)) group.push(sample);
    else groups.push([sample]);
  }
  return groups;
};

/** Splits readings into windows and measures each from its first tick to its last. */
export const buildCycles = (key: WindowKey, samples: Sample[], usages: Usage[], trackedSince: number): Cycle[] => {
  const ordered = [...usages].sort((a, b) => a.at - b.at);
  const cycles: Cycle[] = [];
  for (const group of groupByWindow(key, samples, trackedSince)) {
    // A gap whose closing reading shows a higher percent holds a tick.
    const ticks: number[] = [];
    for (let i = 1; i < group.length; i += 1) {
      if (group[i]!.windows[key]!.percent > group[i - 1]!.windows[key]!.percent) ticks.push(i);
    }
    if (ticks.length < 2) continue;
    const first = ticks[0]!;
    const last = ticks.at(-1)!;
    // The first tick reached one point above the reading before it; the last reached its own reading.
    const delta = group[last]!.windows[key]!.percent - (group[first - 1]!.windows[key]!.percent + 1);
    if (delta <= 0) continue;
    const firstGap = [group[first - 1]!.at, group[first]!.at] as const;
    const lastGap = [group[last - 1]!.at, group[last]!.at] as const;
    const cycle: Cycle = { key, resetAt: group.at(-1)!.windows[key]!.resetAt!, delta, raw: 0, rawError: 0, byModel: {} };
    let firstGapRaw = 0;
    let lastGapRaw = 0;
    for (const u of ordered) {
      if (u.at <= firstGap[0]) continue;
      if (u.at > lastGap[1]) break;
      const inFirst = u.at <= firstGap[1];
      const inLast = u.at > lastGap[0];
      const share = inFirst || inLast ? 0.5 : 1;
      const totals = (cycle.byModel[modelOf(u)] ??= zero());
      totals.input += share * u.input;
      totals.output += share * (u.output + u.reasoning);
      totals.cacheRead += share * u.cacheRead;
      totals.cacheWrite += share * u.cacheWrite;
      cycle.raw += share * rawTokens(u);
      if (inFirst) firstGapRaw += rawTokens(u);
      if (inLast) lastGapRaw += rawTokens(u);
    }
    // A tick sits anywhere in its gap: uniform over ± half the gap's tokens.
    cycle.rawError = Math.sqrt((firstGapRaw / 2) ** 2 + (lastGapRaw / 2) ** 2) / Math.sqrt(3);
    cycles.push(cycle);
  }
  return cycles;
};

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

/** Inverts a small symmetric positive definite matrix (Gauss-Jordan). */
const invert = (matrix: number[][]): number[][] | null => {
  const size = matrix.length;
  const a = matrix.map((row, i) => [...row, ...Array.from({ length: size }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < size; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < size; row += 1) if (Math.abs(a[row]![col]!) > Math.abs(a[pivot]![col]!)) pivot = row;
    if (Math.abs(a[pivot]![col]!) < 1e-12) return null;
    [a[col], a[pivot]] = [a[pivot]!, a[col]!];
    const scale = a[col]![col]!;
    for (let j = 0; j < 2 * size; j += 1) a[col]![j]! /= scale;
    for (let row = 0; row < size; row += 1) {
      if (row === col) continue;
      const factor = a[row]![col]!;
      for (let j = 0; j < 2 * size; j += 1) a[row]![j]! -= factor * a[col]![j]!;
    }
  }
  return a.map((row) => row.slice(size));
};

/** Variance of a window's percent gain, in percent², from where its ticks may sit. */
export const varianceOf = (c: Cycle) => (c.raw > 0 ? (c.delta * c.rawError / c.raw) ** 2 : 0) + MIN_VARIANCE;

/**
 * Non-negative ridge regression pulled toward 1: minimises
 * Σ (d - X·u)² / variance + strength · Σ (u - 1)², by coordinate descent.
 */
const fitTowardOne = (features: number[][], targets: number[], variances: number[], start: number[], strength: number) => {
  const u = [...start];
  for (let round = 0; round < 200; round += 1) {
    let moved = 0;
    for (let k = 0; k < u.length; k += 1) {
      let num = strength;
      let den = strength;
      for (let c = 0; c < targets.length; c += 1) {
        const row = features[c]!;
        let others = 0;
        for (let j = 0; j < u.length; j += 1) if (j !== k) others += row[j]! * u[j]!;
        num += (row[k]! * (targets[c]! - others)) / variances[c]!;
        den += (row[k]! * row[k]!) / variances[c]!;
      }
      const next = Math.max(0, num / den);
      moved = Math.max(moved, Math.abs(next - u[k]!));
      u[k] = next;
    }
    if (moved < 1e-7) break;
  }
  return u;
};

/** Share of each coefficient set by the data rather than the prior, from the posterior covariance. */
const confidenceOf = (features: number[][], variances: number[], strength: number): number[] => {
  const size = features[0]?.length ?? 0;
  const precision = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => {
    let sum = i === j ? strength : 0;
    features.forEach((row, c) => { sum += (row[i]! * row[j]!) / variances[c]!; });
    return sum;
  }));
  const inverse = invert(precision);
  if (!inverse) return Array(size).fill(0);
  return inverse.map((row, i) => Math.min(1, Math.max(0, 1 - strength * row[i]!)));
};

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
