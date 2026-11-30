import { expect, test } from 'bun:test';
import { buildCycles } from '../service/cycles.ts';
import type { Sample, Usage } from '../service/model.ts';
import { claudeProvider } from '../service/providers/claude.ts';
import { learnRecipe as learnWithPrices } from '../service/recipe.ts';
import { estimate } from '../service/estimate.ts';

// Deterministic pseudo-random numbers.
let seed = 42;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };

const H = 3600_000;
const learnRecipe = (cycles: Parameters<typeof learnWithPrices>[0]) => learnWithPrices(cycles, claudeProvider.priceWeights);
/** Simulates windows of 5 h with a known recipe; percent readings are rounded down like the gauge. */
const simulate = (windows: number, truth: { output: number; cacheRead: number; cacheWrite: number; models: Record<string, number> }, perPercent: number, outside: number[] = []) => {
  const samples: Sample[] = [];
  const usages: Usage[] = [];
  let t = 0;
  let id = 0;
  for (let w = 0; w < windows; w += 1) {
    const reset = t + 5 * H;
    let spent = 0;
    // Each window has its own mix: long contexts (cache heavy) or chatty (output heavy).
    const cacheHeavy = rand();
    const model = rand() < 0.3 ? 'sonnet' : 'opus';
    samples.push({ at: t + 1, windows: { '5h': { percent: 0, resetAt: reset, windowMs: 5 * H } } });
    for (let step = 0; step < 40; step += 1) {
      t += 6 * 60_000;
      const u: Usage = {
        at: t - 1, provider: 'claude', model, input: 2,
        output: Math.round(200 + 3000 * rand() * (1 - cacheHeavy)), reasoning: Math.round(100 * rand()),
        cacheRead: Math.round(20_000 + 150_000 * cacheHeavy * rand()), cacheWrite: Math.round(2000 * rand()),
      };
      usages.push(u);
      id += 1;
      spent += truth.models[model]! * (u.input + truth.output * (u.output + u.reasoning) + truth.cacheRead * u.cacheRead + truth.cacheWrite * u.cacheWrite);
      if (outside.includes(w) && step === 20) spent += 30 * perPercent;
      samples.push({ at: t, windows: { '5h': { percent: Math.floor(spent / perPercent), resetAt: reset, windowMs: 5 * H } } });
    }
    t = reset + 1;
  }
  return { samples, usages };
};

test('keeps the price ratios while too few windows are measured', () => {
  const { samples, usages } = simulate(3, { output: 5, cacheRead: 0.1, cacheWrite: 1.25, models: { opus: 1, sonnet: 1 } }, 20_000);
  const recipe = learnRecipe(buildCycles('5h', samples, usages, 0));
  expect(recipe.source).toBe('prices');
  expect(recipe.weights).toEqual({ input: 0.2, output: 1, cacheRead: 0.02, cacheWrite: 0.25 });
});

test('learns weights that differ from the prices', () => {
  const truth = { output: 3, cacheRead: 0.04, cacheWrite: 1.25, models: { opus: 1, sonnet: 0.5 } };
  const { samples, usages } = simulate(80, truth, 15_000);
  const recipe = learnRecipe(buildCycles('5h', samples, usages, 0));
  expect(recipe.source).toBe('learned');
  // Per output token, cache read truly weighs 0.04 / 3 (prices say 0.02): it lands within 10 %.
  expect(recipe.weights.output).toBe(1);
  expect(recipe.weights.cacheRead).toBeCloseTo(0.04 / 3, 2);
  expect(Math.abs(recipe.weights.cacheRead / (0.04 / 3) - 1)).toBeLessThan(0.1);
  expect(recipe.confidence.cacheRead).toBeGreaterThan(0.9);
  expect(recipe.modelFactors.sonnet).toBeLessThan(0.8);
  for (const w of Object.values(recipe.weights)) expect(w).toBeGreaterThanOrEqual(0);
});

test('sets aside windows spent outside OpenChamber', () => {
  const truth = { output: 5, cacheRead: 0.1, cacheWrite: 1.25, models: { opus: 1, sonnet: 1 } };
  const { samples, usages } = simulate(30, truth, 15_000, [4, 12]);
  const cycles = buildCycles('5h', samples, usages, 0);
  const recipe = learnRecipe(cycles);
  expect(recipe.cyclesExcluded).toBeGreaterThanOrEqual(2);
  const e = estimate('5h', cycles, recipe);
  expect(e.budget).not.toBeNull();
});

test('ignores readings before tracking began', () => {
  const truth = { output: 5, cacheRead: 0.1, cacheWrite: 1.25, models: { opus: 1, sonnet: 1 } };
  const { samples, usages } = simulate(6, truth, 15_000);
  const later = samples[samples.length - 30]!.at;
  expect(buildCycles('5h', samples, usages, later).length).toBe(1);
});

test('times the budget from tick to tick, within its stated error', () => {
  // Same recipe as the prices: 1 % = 15 000 price-weighted tokens; readings every 6 minutes.
  const truth = { output: 5, cacheRead: 0.1, cacheWrite: 1.25, models: { opus: 1, sonnet: 1 } };
  const { samples, usages } = simulate(10, truth, 15_000);
  const cycles = buildCycles('5h', samples, usages, 0);
  const e = estimate('5h', cycles, learnRecipe(cycles));
  // Weighted per output token (×5 cheaper than input), the true budget is 15 000 × 100 / 5.
  const truthPerOutput = (15_000 * 100) / 5;
  // Weighted by the right recipe, windows agree: within 3 %.
  expect(Math.abs(e.weightedBudget! / truthPerOutput - 1)).toBeLessThan(0.03);
  // In raw tokens they do not (cache-heavy windows hold more tokens), and the error says so.
  expect(e.uncertainty!).toBeGreaterThan(0.05);
});

test('a window with a single tick measures nothing', () => {
  const at = (m: number) => m * 60_000;
  const samples = [0, 0, 3, 3].map((percent, i) => ({ at: at(i * 10), windows: { '5h': { percent, resetAt: at(300), windowMs: 5 * H } } }));
  const usages: Usage[] = [{ at: at(15), provider: 'claude', input: 0, output: 100, reasoning: 0, cacheRead: 0, cacheWrite: 0 }];
  expect(buildCycles('5h', samples, usages, 0)).toEqual([]);
});

test('a model used in a quarter of the windows gets its own cost instead of being set aside', () => {
  const truth = { output: 3, cacheRead: 0.04, cacheWrite: 1.25, models: { opus: 1, sonnet: 0.5 } };
  const { samples, usages } = simulate(30, truth, 15_000);
  const recipe = learnRecipe(buildCycles('5h', samples, usages, 0));
  expect(recipe.cyclesExcluded).toBe(0);
  expect(recipe.modelFactors.sonnet).toBeGreaterThan(0.4);
  expect(recipe.modelFactors.sonnet).toBeLessThan(0.6);
});

test('the margin is withheld until windows can be compared', () => {
  const truth = { output: 5, cacheRead: 0.1, cacheWrite: 1.25, models: { opus: 1, sonnet: 1 } };
  const two = simulate(2, truth, 15_000);
  const few = buildCycles('5h', two.samples, two.usages, 0);
  expect(estimate('5h', few, learnRecipe(few)).provisional).toBe(true);
  const five = simulate(5, truth, 15_000);
  const enough = buildCycles('5h', five.samples, five.usages, 0);
  expect(estimate('5h', enough, learnRecipe(enough)).provisional).toBe(false);
});
