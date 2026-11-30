import { expect, test } from 'bun:test';
import { buildHistory, HISTORY_MAX } from '../service/history.ts';
import { buildCycles } from '../service/cycles.ts';
import type { Sample, Usage } from '../service/model.ts';

const H = 3600_000;
const usage = (at: number, cacheRead: number): Usage => ({ at, provider: 'claude', input: 0, output: 0, reasoning: 0, cacheRead, cacheWrite: 0 });
const sample = (at: number, percent: number, resetAt: number): Sample => ({ at, windows: { '5h': { percent, resetAt, windowMs: 5 * H } } });

test('one entry per window: tokens used, last quota reading and the budget timed on its own points', () => {
  const firstReset = 5 * H;
  const secondReset = 10 * H;
  const samples = [
    sample(0.5 * H, 0, firstReset), sample(1 * H, 2, firstReset), sample(2 * H, 6, firstReset),
    sample(6 * H, 1, secondReset),
  ];
  const usages = [usage(0.75 * H, 100_000), usage(1.5 * H, 500_000), usage(7 * H, 50_000)];
  const history = buildHistory('5h', samples, usages, 0, buildCycles('5h', samples, usages, 0), 8 * H);
  expect(history).toHaveLength(2);
  const [past, current] = history;
  expect(past!.current).toBe(false);
  expect(past!.used).toBe(600_000);
  expect(past!.percent).toBe(6);
  // Ticks 0→2 then 2→6: from point 1 to point 6, 5 points; gap tokens count half.
  expect(past!.estimated).toBeCloseTo(((100_000 / 2 + 500_000 / 2) / 5) * 100, 0);
  expect(past!.left).toBeCloseTo(past!.estimated! * 0.94, 0);
  expect(current!.current).toBe(true);
  expect(current!.used).toBe(50_000);
  expect(current!.estimated).toBeNull();
  expect(current!.left).toBeNull();
});

test('keeps the last windows only, and flags a window tracked late', () => {
  const samples = Array.from({ length: HISTORY_MAX + 3 }, (_, i) => sample(i * 5 * H + H, 1, (i + 1) * 5 * H));
  // Tracking begins half an hour into the fourth window, before its reading.
  const trackedSince = 3 * 5 * H + 0.5 * H;
  const history = buildHistory('5h', samples, [], trackedSince, buildCycles('5h', samples, [], trackedSince), 100 * 5 * H);
  expect(history).toHaveLength(HISTORY_MAX);
  expect(history[0]!.partial).toBe(true);
  expect(history[1]!.partial).toBe(false);
});
