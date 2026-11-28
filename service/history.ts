// Past windows, one entry each, for the history chart. Pure: no I/O.
import { groupByWindow, type Cycle } from './cycles.ts';
import { WINDOW_MS, rawTokens, type Sample, type Usage, type WindowKey } from './model.ts';

/** Windows shown, newest last. */
export const HISTORY_MAX = 12;

export type HistoryWindow = {
  start: number;
  resetAt: number;
  /** The window still runs. */
  current: boolean;
  /** Raw tokens seen in OpenChamber during the window. */
  used: number;
  /** Tracking began after the window did: `used` misses its first tokens. */
  partial: boolean;
  /** The last quota reading of the window. */
  percent: number;
  /** Raw tokens a full window held, timed on this window's own points; null under two points. */
  estimated: number | null;
  /** What the window had left at its last reading: estimated × (100 − percent). Null without an estimate. */
  left: number | null;
};

/** `cycles` are the windows of `key` already measured by `buildCycles`. */
export const buildHistory = (key: WindowKey, samples: Sample[], usages: Usage[], trackedSince: number, cycles: Cycle[], now: number): HistoryWindow[] => {
  const ordered = [...usages].sort((a, b) => a.at - b.at);
  return groupByWindow(key, samples, trackedSince).slice(-HISTORY_MAX).map((readings) => {
    const last = readings.at(-1)!.windows[key]!;
    const resetAt = last.resetAt!;
    const start = resetAt - WINDOW_MS[key];
    const end = Math.min(resetAt, now);
    let used = 0;
    for (const u of ordered) {
      if (u.at <= start) continue;
      if (u.at > end) break;
      used += rawTokens(u);
    }
    // buildCycles keeps a window only when it holds two ticks; match it by its reset.
    const cycle = cycles.find((c) => c.resetAt === resetAt && c.raw > 0);
    const estimated = cycle ? (cycle.raw / cycle.delta) * 100 : null;
    return {
      start,
      resetAt,
      current: resetAt > now,
      used,
      partial: trackedSince > start,
      percent: last.percent,
      estimated,
      left: estimated === null ? null : Math.max(0, (estimated * (100 - last.percent)) / 100),
    };
  });
};
