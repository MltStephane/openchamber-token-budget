import { expect, test } from 'bun:test';
import { buildTimeline } from '../service/timeline.ts';
import type { Sample, Usage } from '../service/model.ts';

const H = 3600_000;
const reset = 10 * H;
const start = reset - 5 * H;
const usage = (at: number, cacheRead: number): Usage => ({ at, provider: 'claude', input: 0, output: 0, reasoning: 0, cacheRead, cacheWrite: 0 });
const sample = (at: number, percent: number, resetAt = reset): Sample => ({ at, windows: { '5h': { percent, resetAt, windowMs: 5 * H } } });

test('runs from the last reset to now, with tokens, percent and what is left', () => {
  const samples = [sample(start - H, 40, start), sample(start + H, 2), sample(start + 2 * H, 5)];
  const usages = [usage(start - 10, 999), usage(start + 0.5 * H, 100_000), usage(start + 1.5 * H, 150_000), usage(start + 2.5 * H, 50_000)];
  const timeline = buildTimeline('5h', samples, usages, 0, 5_000_000, start + 3 * H)!;
  expect(timeline.start).toBe(start);
  expect(timeline.resetAt).toBe(reset);
  expect(timeline.partial).toBe(false);
  // The reading from the previous window is left out; the last point is now.
  expect(timeline.points.map((p) => [p.tokens, p.percent])).toEqual([[0, 0], [100_000, 2], [250_000, 5], [300_000, 5]]);
  expect(timeline.points[2]!.available).toBe(4_750_000);
});

test('has no tokens left to show without a budget, and flags late tracking', () => {
  const timeline = buildTimeline('5h', [sample(start + H, 1)], [], start + 0.5 * H, null, start + 2 * H)!;
  expect(timeline.points.every((p) => p.available === null)).toBe(true);
  expect(timeline.partial).toBe(true);
});

test('has nothing once the window has reset', () => {
  expect(buildTimeline('5h', [sample(start + H, 1)], [], 0, null, reset + 1)).toBeNull();
  expect(buildTimeline('7d', [sample(start + H, 1)], [], 0, null, start + 2 * H)).toBeNull();
});

test('projects the gauge at the reset from the last hour, and when it runs out', () => {
  const now = start + 3 * H;
  // 1 M tokens in the last hour on a 5 M budget: 20 % an hour; 2 h left from 40 %.
  const usages = [usage(now - 0.5 * H, 1_000_000)];
  const timeline = buildTimeline('5h', [sample(start + H, 10), sample(now - 60_000, 40)], usages, 0, 5_000_000, now)!;
  expect(timeline.pace!.basis).toBe('tokens');
  expect(timeline.pace!.percentPerHour).toBeCloseTo(20, 5);
  expect(timeline.pace!.projectedAtReset).toBe(80);
  expect(timeline.pace!.exhaustAt).toBeNull();

  const fast = buildTimeline('5h', [sample(now - 60_000, 40)], [usage(now - 0.5 * H, 2_000_000)], 0, 5_000_000, now)!;
  expect(fast.pace!.projectedAtReset).toBe(100);
  expect(fast.pace!.exhaustAt).toBe(now + 1.5 * H);
});
