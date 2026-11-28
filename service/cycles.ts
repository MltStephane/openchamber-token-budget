// Windows timed on the gauge: from the first whole percent reached to the last. Pure: no I/O.
import { rawTokens, sameReset, type Sample, type Totals, type Usage, type WindowKey } from './model.ts';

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

const zero = (): Totals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const modelOf = (u: Usage) => u.model || 'inconnu';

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
