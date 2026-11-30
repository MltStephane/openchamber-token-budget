// The answer to OpenChamber's `POST /quota`: the latest Codex reading as a Usage card. Pure: no I/O.
import type { QuotaProviderCredential, QuotaProviderUsageData, QuotaProviderWindow } from '@openchamber/sdk';
import type { ErrorCode } from './contract.ts';
import { DAY_MS, windowKeyOf } from './model.ts';
import type { CodexCredential } from './providers/credentials.ts';
import type { ProviderState } from './state.ts';

/** The provider id OpenChamber hands the Codex credential under. */
export const CODEX_CREDENTIAL_PROVIDER = 'openai';

/** OpenChamber names the weekly window `weekly`, the others by their length, as its own Codex card does. */
export const quotaWindowName = (windowMs: number) => (windowMs === 7 * DAY_MS ? 'weekly' : windowKeyOf(windowMs));

/**
 * The card has no locale: these few lines stay in English. Only what a Codex reading can fail with.
 * Missing codes fall back to a generic line.
 */
const CARD_ERRORS: Partial<Record<ErrorCode, string>> = {
  codexLogin: 'Codex sign-in not found.',
  codexExpired: 'The Codex sign-in has expired.',
  codexUnsupported: 'ChatGPT does not share usage for this sign-in method.',
  quotaHttp: 'ChatGPT did not return the usage.',
  quotaFormat: 'ChatGPT’s usage answer could not be read.',
  quotaUnreachable: 'ChatGPT could not be reached.',
};

/** Only a ChatGPT login counts: an API key has no subscription quota. The refresh token is dropped. */
export const toCodexCredential = (credential: QuotaProviderCredential | undefined): CodexCredential | null =>
  (credential?.type === 'oauth' && credential.access
    ? { access: credential.access, accountId: credential.accountId || null, expires: Number.isFinite(credential.expires) ? credential.expires : null }
    : null);

export const NOT_CONFIGURED: QuotaProviderUsageData = { ok: false, configured: false, usage: null };

export const toQuotaUsageData = (slot: ProviderState): QuotaProviderUsageData => {
  const latest = slot.samples.at(-1);
  const error = slot.error ? { error: CARD_ERRORS[slot.error.code] ?? 'Couldn’t read the Codex usage.' } : {};
  if (!latest) return { ok: false, configured: true, error: 'No Codex reading yet.', ...error, usage: null };
  const windows: Record<string, QuotaProviderWindow> = {};
  for (const window of Object.values(latest.windows)) {
    windows[quotaWindowName(window.windowMs)] = { usedPercent: window.percent, windowSeconds: window.windowMs / 1000, resetAt: window.resetAt };
  }
  return { ok: true, configured: true, ...error, usage: { windows } };
};
