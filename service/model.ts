// The data the service keeps: quota readings and token counts. Pure: no I/O.

export type WindowKey = '5h' | '7d';
export const WINDOW_KEYS: WindowKey[] = ['5h', '7d'];

const HOUR = 3600_000;
export const WINDOW_MS: Record<WindowKey, number> = { '5h': 5 * HOUR, '7d': 7 * 24 * HOUR };
/** Two readings whose resets are this close belong to the same window: the reset time jitters a little. */
export const SAME_RESET_MS = 15 * 60 * 1000;

export type Sample = { at: number; windows: Partial<Record<WindowKey, { percent: number; resetAt: number | null }>> };
export type Usage = { at: number; model?: string; input: number; output: number; reasoning: number; cacheRead: number; cacheWrite: number };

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
