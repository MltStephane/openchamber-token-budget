// What `GET /status` returns, shared by the service and the page. No I/O.
import type { Estimate } from './estimate.ts';
import type { HistoryWindow } from './history.ts';
import type { WindowKey } from './model.ts';
import type { Recipe } from './recipe.ts';
import type { Timeline } from './timeline.ts';

/** What went wrong, as a code the page words in the user's language. */
export const ERROR_CODES = ['claudeLogin', 'claudeExpired', 'anthropicHttp', 'anthropicFormat', 'anthropicUnreachable', 'opencodeDenied', 'opencodeHttp', 'unknown'] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export type ServiceError = { code: ErrorCode; status?: number };

/** An error that already knows its code. */
export class CodedError extends Error {
  constructor(readonly detail: ServiceError) { super(detail.code); }
}
export const toServiceError = (error: unknown, fallback: ErrorCode): ServiceError => (error instanceof CodedError ? error.detail : { code: fallback });

export type WindowView = { estimate: Estimate; timeline: Timeline | null; history: HistoryWindow[] };
export type StatusView = {
  windows: Record<WindowKey, WindowView>;
  recipe: Recipe & { minCycles: number; minTotalPercent: number };
  minPercent: number;
  minSpreadWindows: number;
  lastReadingAt: number | null;
  /** Anthropic refused the last reading; the next one waits until then. */
  rateLimitedUntil: number | null;
  error: ServiceError | null;
};
