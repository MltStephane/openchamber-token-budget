// The Claude subscription quota, read the way OpenChamber's Claude card reads it.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CodedError } from '../contract.ts';
import { DAY_MS, HOUR_MS, toNumber, toTimestamp, type SampleWindows } from '../model.ts';
import type { QuotaProvider, UsageReading } from './types.ts';

const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const SESSION_MS = 5 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

export const parseUsage = (payload: any): SampleWindows => {
  const windows: SampleWindows = {};
  const put = (key: '5h' | '7d', windowMs: number, percent: unknown, resetAt: unknown) => {
    const p = toNumber(percent);
    if (p !== null) windows[key] = { percent: p, resetAt: toTimestamp(resetAt), windowMs };
  };
  if (Array.isArray(payload?.limits)) {
    for (const limit of payload.limits) {
      if (limit?.kind === 'session') put('5h', SESSION_MS, limit.percent, limit.resets_at);
      if (limit?.kind === 'weekly_all') put('7d', WEEK_MS, limit.percent, limit.resets_at);
    }
  }
  if (!windows['5h'] && payload?.five_hour) put('5h', SESSION_MS, payload.five_hour.utilization, payload.five_hour.resets_at);
  if (!windows['7d'] && payload?.seven_day) put('7d', WEEK_MS, payload.seven_day.utilization, payload.seven_day.resets_at);
  return windows;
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

const readUsage = async (): Promise<UsageReading> => {
  const response = await fetch(USAGE_URL, {
    headers: { Authorization: `Bearer ${await readAccessToken()}`, 'anthropic-beta': 'oauth-2025-04-20' },
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 429) return { refused: true, retryAfter: response.headers.get('retry-after') };
  if (response.status === 401) throw new CodedError({ code: 'claudeExpired' });
  if (!response.ok) throw new CodedError({ code: 'quotaHttp', status: response.status });
  const windows = parseUsage(await response.json());
  if (Object.keys(windows).length === 0) throw new CodedError({ code: 'quotaFormat' });
  return { refused: false, windows };
};

export const claudeProvider: QuotaProvider = {
  id: 'claude',
  opencodeProviderIds: new Set(['claude-agent', 'anthropic', 'claude-code']),
  // Anthropic list-price ratios to base input. Reasoning is billed as output.
  priceWeights: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  knownWindowsMs: [SESSION_MS, WEEK_MS],
  missingLoginCode: 'claudeLogin',
  read: readUsage,
};
