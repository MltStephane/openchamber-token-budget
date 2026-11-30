// The data the service keeps: quota readings and token counts. Pure: no I/O.
import type { ProviderId } from './providers/types.ts';

/** A window named by its length: `5h`, `7d`, `30d`. */
export type WindowKey = string;

export const HOUR_MS = 3600_000;
export const DAY_MS = 24 * HOUR_MS;
/** Two readings whose resets are this close belong to the same window: the reset time jitters a little. */
export const SAME_RESET_MS = 15 * 60 * 1000;

/** Whole days when the length is a whole number of days, hours otherwise. */
export const windowKeyOf = (windowMs: number): WindowKey =>
  (windowMs >= DAY_MS && windowMs % DAY_MS === 0 ? `${windowMs / DAY_MS}d` : `${Math.max(1, Math.round(windowMs / HOUR_MS))}h`);

/** The length a key names (`5h`, `7d`), or null for anything else. */
export const windowMsOfKey = (key: string): number | null => {
  const match = /^(\d+)([hd])$/.exec(key);
  if (!match) return null;
  const count = Number(match[1]);
  return count > 0 ? count * (match[2] === 'd' ? DAY_MS : HOUR_MS) : null;
};

export type SampleWindow = { percent: number; resetAt: number | null; windowMs: number };
export type SampleWindows = Record<WindowKey, SampleWindow>;
export type Sample = { at: number; windows: SampleWindows };
export type Usage = { at: number; provider: ProviderId; model?: string; input: number; output: number; reasoning: number; cacheRead: number; cacheWrite: number };

export const TYPES = ['input', 'output', 'cacheRead', 'cacheWrite'] as const;
export type TokenType = (typeof TYPES)[number];
export type Totals = Record<TokenType, number>;

export const sameReset = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) < SAME_RESET_MS;
export const rawTokens = (u: Usage) => u.input + u.output + u.reasoning + u.cacheRead + u.cacheWrite;

/** Epoch seconds or milliseconds, or an ISO date, as epoch milliseconds. */
export const toTimestamp = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};
export const toNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
