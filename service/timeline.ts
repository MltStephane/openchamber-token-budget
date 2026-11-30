// The current window from its last reset to now. Pure: no I/O.
import { HOUR_MS, rawTokens, sameReset, type Sample, type Usage, type WindowKey } from './model.ts';

const MAX_POINTS = 240;

export type TimelinePoint = {
  at: number;
  /** Raw tokens seen in OpenChamber since the window began. */
  tokens: number;
  percent: number;
  /** Tokens still left: budget × (100 − percent), so usage elsewhere counts too. Null without a budget. */
  available: number | null;
};

export type Pace = {
  /** How fast the gauge moves now, in percent per hour. */
  percentPerHour: number;
  /** Where the gauge ends at the reset at this pace, capped at 100. */
  projectedAtReset: number;
  /** When the gauge reaches 100 % at this pace, if before the reset. */
  exhaustAt: number | null;
  /** The span the pace is measured over, in ms. */
  lookback: number;
  /** `tokens`: tokens seen over the span and the budget; `percent`: the gauge's own readings, coarser. */
  basis: 'tokens' | 'percent';
};

/** Recent span the pace is read over: the last hour of a short window, the last day of a long one. */
export const paceLookbackMs = (windowMs: number) => (windowMs <= 5 * HOUR_MS ? HOUR_MS : 24 * HOUR_MS);

export type Timeline = {
  key: WindowKey;
  windowMs: number;
  start: number;
  resetAt: number;
  now: number;
  budget: number | null;
  /** Token tracking began after the window did: the first tokens are missing. */
  partial: boolean;
  points: TimelinePoint[];
  pace: Pace | null;
};

export const buildTimeline = (key: WindowKey, samples: Sample[], usages: Usage[], trackedSince: number, budget: number | null, now: number): Timeline | null => {
  const withKey = samples.filter((s) => s.windows[key]?.resetAt != null).sort((a, b) => a.at - b.at);
  const latest = withKey.at(-1);
  const resetAt = latest?.windows[key]!.resetAt ?? null;
  if (!latest || resetAt === null || resetAt <= now) return null;
  const windowMs = latest.windows[key]!.windowMs;
  const start = resetAt - windowMs;
  const readings = withKey.filter((s) => s.at >= start && sameReset(s.windows[key]!.resetAt, resetAt));
  const spent = usages.filter((u) => u.at > start && u.at <= now).sort((a, b) => a.at - b.at);

  const available = (percent: number) => (budget === null ? null : Math.max(0, (budget * (100 - percent)) / 100));
  const points: TimelinePoint[] = [{ at: start, tokens: 0, percent: 0, available: available(0) }];
  let tokens = 0;
  let next = 0;
  const tokensUntil = (at: number) => {
    while (next < spent.length && spent[next]!.at <= at) { tokens += rawTokens(spent[next]!); next += 1; }
    return tokens;
  };
  for (const reading of readings) {
    const percent = reading.windows[key]!.percent;
    points.push({ at: reading.at, tokens: tokensUntil(reading.at), percent, available: available(percent) });
  }
  const lastPercent = readings.at(-1)?.windows[key]!.percent ?? 0;
  points.push({ at: now, tokens: tokensUntil(now), percent: lastPercent, available: available(lastPercent) });

  return { key, windowMs, start, resetAt, now, budget, partial: trackedSince > start, points: thin(points), pace: paceOf(key, windowMs, start, resetAt, now, lastPercent, readings, spent, budget, trackedSince) };
};

/** Keeps at most MAX_POINTS, always the first and the last. */
const thin = (points: TimelinePoint[]) => {
  if (points.length <= MAX_POINTS) return points;
  const step = (points.length - 1) / (MAX_POINTS - 1);
  return Array.from({ length: MAX_POINTS }, (_, i) => points[Math.round(i * step)]!);
};

const paceOf = (key: WindowKey, windowMs: number, start: number, resetAt: number, now: number, percent: number, readings: Sample[], spent: Usage[], budget: number | null, trackedSince: number): Pace | null => {
  const from = Math.max(start, trackedSince, now - paceLookbackMs(windowMs));
  const span = now - from;
  if (span < 10 * 60_000) return null;
  let percentPerHour: number;
  let basis: Pace['basis'];
  if (budget !== null && budget > 0) {
    const tokens = spent.filter((u) => u.at > from).reduce((s, u) => s + rawTokens(u), 0);
    percentPerHour = ((tokens / budget) * 100) / (span / HOUR_MS);
    basis = 'tokens';
  } else {
    const before = [...readings].reverse().find((r) => r.at <= from) ?? readings[0];
    if (!before || now - before.at < 10 * 60_000) return null;
    percentPerHour = (percent - before.windows[key]!.percent) / ((now - before.at) / HOUR_MS);
    basis = 'percent';
  }
  const hoursLeft = (resetAt - now) / HOUR_MS;
  const projected = percent + percentPerHour * hoursLeft;
  const exhaustAt = percentPerHour > 0 && projected >= 100 ? now + ((100 - percent) / percentPerHour) * HOUR_MS : null;
  return { percentPerHour, projectedAtReset: Math.min(100, projected), exhaustAt, lookback: span, basis };
};
