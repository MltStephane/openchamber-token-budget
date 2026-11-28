import { expect, test } from 'bun:test';
import { fitTowardOne } from '../service/ridge.ts';

// Deterministic pseudo-random numbers.
let seed = 7;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };

test('recovers known coefficients when the data is strong', () => {
  const truth = [0.4, 2.5, 1.3];
  const features = Array.from({ length: 200 }, () => truth.map(() => 1 + 10 * rand()));
  const targets = features.map((row) => row.reduce((s, x, k) => s + x * truth[k]!, 0));
  const fitted = fitTowardOne(features, targets, targets.map(() => 0.01), [1, 1, 1], 1);
  fitted.forEach((value, k) => expect(value).toBeCloseTo(truth[k]!, 3));
});

test('stays at 1 with no data', () => {
  expect(fitTowardOne([], [], [], [1, 1, 1], 20)).toEqual([1, 1, 1]);
});

test('never returns a negative coefficient', () => {
  // The second feature only explains a loss: the unconstrained fit would want it negative.
  const features = Array.from({ length: 50 }, () => [1 + rand(), 1 + rand()]);
  const targets = features.map(([a, b]) => 2 * a! - 3 * b!);
  const fitted = fitTowardOne(features, targets, targets.map(() => 0.01), [1, 1], 1);
  for (const value of fitted) expect(value).toBeGreaterThanOrEqual(0);
  expect(fitted[1]).toBe(0);
});
