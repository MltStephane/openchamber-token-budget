// What every quota source provides. Pure: no I/O.
import type { ErrorCode } from '../contract.ts';
import type { SampleWindows, Totals } from '../model.ts';

export const PROVIDER_IDS = ['claude', 'codex'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export type UsageReading = { refused: false; windows: SampleWindows } | { refused: true; retryAfter: string | null };

/** What the pure modules need to know about a provider. */
export type ProviderProfile = {
  id: ProviderId;
  /** OpenCode provider ids whose replies count against this quota. */
  opencodeProviderIds: ReadonlySet<string>;
  /** List-price ratios to base input: the starting token costs. */
  priceWeights: Totals;
  /** Windows shown before the first reading; a provider without any is listed only once it has a reading. */
  knownWindowsMs: readonly number[];
  /** The error a reading fails with when no login is found: the provider is then not listed at all. */
  missingLoginCode: ErrorCode;
};

/** One subscription quota and how to read it (Strategy). A reading throws a `CodedError`, or a bare error when the request itself failed. */
export type QuotaProvider = ProviderProfile & {
  read(): Promise<UsageReading>;
};
