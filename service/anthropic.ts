// The quota percent, read the way OpenChamber's Claude card reads it.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CodedError } from './contract.ts';
import { toNumber, toTimestamp, type Sample, type WindowKey } from './model.ts';

const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
/** First wait after a refusal; it doubles with each refusal in a row, up to an hour. */
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
const RATE_LIMIT_COOLDOWN_MAX_MS = 60 * 60 * 1000;

export const parseUsage = (payload: any): Sample['windows'] => {
  const windows: Sample['windows'] = {};
  const put = (key: WindowKey, percent: unknown, resetAt: unknown) => {
    const p = toNumber(percent);
    if (p !== null) windows[key] = { percent: p, resetAt: toTimestamp(resetAt) };
  };
  if (Array.isArray(payload?.limits)) {
    for (const limit of payload.limits) {
      if (limit?.kind === 'session') put('5h', limit.percent, limit.resets_at);
      if (limit?.kind === 'weekly_all') put('7d', limit.percent, limit.resets_at);
    }
  }
  if (!windows['5h'] && payload?.five_hour) put('5h', payload.five_hour.utilization, payload.five_hour.resets_at);
  if (!windows['7d'] && payload?.seven_day) put('7d', payload.seven_day.utilization, payload.seven_day.resets_at);
  return windows;
};

/** How long to wait after a refusal, given the refusals in a row before this one. */
export const nextCooldown = (refusalsInARow: number, retryAfterHeader: string | null): number => {
  // `retry-after: 0` is common and means nothing useful: back off on our own, longer each time.
  const retry = Number(retryAfterHeader) * 1000;
  const backoff = Math.min(RATE_LIMIT_COOLDOWN_MAX_MS, RATE_LIMIT_COOLDOWN_MS * 2 ** refusalsInARow);
  return Math.min(RATE_LIMIT_COOLDOWN_MAX_MS, Math.max(Number.isFinite(retry) ? retry : 0, backoff));
};

/** The Claude Code login's access token. Only read: never refreshed, never written. */
export const readAccessToken = async (): Promise<string> => {
  const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  let blob: any;
  try {
    blob = JSON.parse(await fs.readFile(path.join(dir, '.credentials.json'), 'utf8'));
  } catch {
    throw new CodedError({ code: 'claudeLogin' });
  }
  const oauth = blob?.claudeAiOauth;
  if (!oauth?.accessToken) throw new CodedError({ code: 'claudeLogin' });
  if (typeof oauth.expiresAt === 'number' && oauth.expiresAt <= Date.now()) {
    throw new CodedError({ code: 'claudeExpired' });
  }
  return oauth.accessToken;
};

export type UsageReading = { refused: false; windows: Sample['windows'] } | { refused: true; retryAfter: string | null };

/** One reading of the usage endpoint. Throws a coded error, or a bare one when the request itself failed. */
export const fetchUsage = async (): Promise<UsageReading> => {
  const response = await fetch(USAGE_URL, {
    headers: { Authorization: `Bearer ${await readAccessToken()}`, 'anthropic-beta': 'oauth-2025-04-20' },
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 429) return { refused: true, retryAfter: response.headers.get('retry-after') };
  if (response.status === 401) throw new CodedError({ code: 'claudeExpired' });
  if (!response.ok) throw new CodedError({ code: 'anthropicHttp', status: response.status });
  const windows = parseUsage(await response.json());
  if (Object.keys(windows).length === 0) throw new CodedError({ code: 'anthropicFormat' });
  return { refused: false, windows };
};
