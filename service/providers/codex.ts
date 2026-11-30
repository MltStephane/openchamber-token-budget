// The Codex (ChatGPT subscription) quota, read the way OpenChamber's Codex card reads it.
import { CodedError } from '../contract.ts';
import { toNumber, toTimestamp, windowKeyOf, type SampleWindows } from '../model.ts';
import type { CredentialSource } from './credentials.ts';
import type { QuotaProvider, UsageReading } from './types.ts';

const USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';
/** A 401 with this error type: ChatGPT does not share usage for this sign-in method. The login itself is fine. */
const ACCESS_ENFORCEMENT = 'rejected_by_access_enforcement';

const isRecord = (value: unknown): value is Record<string, any> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The primary and secondary windows, keyed by their length (`5h`, `7d`, `30d`): the length varies by plan. */
export const parseCodexUsage = (payload: unknown, now = Date.now()): SampleWindows => {
  const windows: SampleWindows = {};
  const limits = isRecord(payload) && isRecord(payload.rate_limit) ? payload.rate_limit : null;
  for (const window of [limits?.primary_window, limits?.secondary_window]) {
    if (!isRecord(window)) continue;
    const percent = toNumber(window.used_percent);
    const seconds = toNumber(window.limit_window_seconds);
    if (percent === null || seconds === null || seconds <= 0) continue;
    const after = toNumber(window.reset_after_seconds);
    const resetAt = toTimestamp(window.reset_at) ?? (after === null ? null : now + after * 1000);
    windows[windowKeyOf(seconds * 1000)] = { percent, resetAt, windowMs: seconds * 1000 };
  }
  return windows;
};

const isAccessEnforcement = async (response: Response) => {
  try {
    const body: unknown = await response.json();
    return isRecord(body) && isRecord(body.error) && body.error.type === ACCESS_ENFORCEMENT;
  } catch {
    return false;
  }
};

export const createCodexProvider = (credentials: CredentialSource, now: () => number = Date.now): QuotaProvider => ({
  id: 'codex',
  opencodeProviderIds: new Set(['openai']),
  // OpenAI list-price ratios to base input (GPT-6.x, standard tier). Reasoning is billed as output.
  priceWeights: { input: 1, output: 5, cacheRead: 0.05, cacheWrite: 1.25 },
  knownWindowsMs: [],
  missingLoginCode: 'codexLogin',
  read: async (): Promise<UsageReading> => {
    const credential = await credentials.read();
    if (!credential) throw new CodedError({ code: 'codexLogin' });
    if (credential.expires !== null && credential.expires <= now()) throw new CodedError({ code: 'codexExpired' });
    const response = await fetch(USAGE_URL, {
      headers: {
        Authorization: `Bearer ${credential.access}`,
        Accept: 'application/json',
        ...(credential.accountId ? { 'ChatGPT-Account-Id': credential.accountId } : {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 429) return { refused: true, retryAfter: response.headers.get('retry-after') };
    if (response.status === 401) throw new CodedError({ code: (await isAccessEnforcement(response)) ? 'codexUnsupported' : 'codexExpired' });
    if (!response.ok) throw new CodedError({ code: 'quotaHttp', status: response.status });
    const windows = parseCodexUsage(await response.json(), now());
    if (Object.keys(windows).length === 0) throw new CodedError({ code: 'quotaFormat' });
    return { refused: false, windows };
  },
});
