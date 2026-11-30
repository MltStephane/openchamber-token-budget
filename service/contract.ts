// What `GET /status` returns, shared by the service and the page. No I/O.
import type { Estimate } from './estimate.ts';
import type { HistoryWindow } from './history.ts';
import type { WindowKey } from './model.ts';
import type { ProviderId } from './providers/types.ts';
import type { Recipe } from './recipe.ts';
import type { Timeline } from './timeline.ts';

/** What went wrong, as a code the page words in the user's language, naming the provider when it is one's. */
export const ERROR_CODES = [
  'claudeLogin', 'claudeExpired', 'codexLogin', 'codexExpired', 'codexUnsupported',
  'quotaHttp', 'quotaFormat', 'quotaUnreachable', 'opencodeDenied', 'opencodeHttp', 'unknown',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export type ServiceError = { code: ErrorCode; status?: number };

/** An error that already knows its code. */
export class CodedError extends Error {
  constructor(readonly detail: ServiceError) { super(detail.code); }
}
export const toServiceError = (error: unknown, fallback: ErrorCode): ServiceError => (error instanceof CodedError ? error.detail : { code: fallback });

export type WindowView = { key: WindowKey; windowMs: number; estimate: Estimate; timeline: Timeline | null; history: HistoryWindow[] };
export type ProviderView = {
  id: ProviderId;
  /** Shortest first. */
  windows: WindowView[];
  recipe: Recipe & { minCycles: number; minTotalPercent: number };
  minPercent: number;
  minSpreadWindows: number;
  lastReadingAt: number | null;
  /** The usage endpoint refused the last reading; the next one waits until then. */
  rateLimitedUntil: number | null;
  error: ServiceError | null;
};
export type StatusView = {
  providers: ProviderView[];
  /** Reading token counts from OpenCode failed: shared by every provider. */
  tokensError: ServiceError | null;
};
