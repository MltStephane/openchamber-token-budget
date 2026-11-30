// How long to wait after a usage endpoint refused a reading. Pure: no I/O.

/** First wait after a refusal; it doubles with each refusal in a row, up to an hour. */
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
const RATE_LIMIT_COOLDOWN_MAX_MS = 60 * 60 * 1000;

/** How long to wait after a refusal, given the refusals in a row before this one. */
export const nextCooldown = (refusalsInARow: number, retryAfterHeader: string | null): number => {
  // `retry-after: 0` is common and means nothing useful: back off on our own, longer each time.
  const retry = Number(retryAfterHeader) * 1000;
  const backoff = Math.min(RATE_LIMIT_COOLDOWN_MAX_MS, RATE_LIMIT_COOLDOWN_MS * 2 ** refusalsInARow);
  return Math.min(RATE_LIMIT_COOLDOWN_MAX_MS, Math.max(Number.isFinite(retry) ? retry : 0, backoff));
};
