import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SERVICE_SCHEDULE_PATH, SESSION_EVENTS_PATH, readSessionEventRequest } from '@openchamber/sdk';
import { estimate, MIN_PERCENT, MIN_SPREAD_WINDOWS, type Estimate } from './estimate.ts';
import { buildTimeline, type Timeline } from './timeline.ts';
import { buildHistory, type HistoryWindow } from './history.ts';
import { MIN_CYCLES, MIN_TOTAL_PERCENT, WINDOW_KEYS, buildCycles, learnRecipe, type Recipe, type Sample, type Usage, type WindowKey } from './learn.ts';

const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
const opencodeUrl = process.env.OPENCHAMBER_OPENCODE_URL;

// OpenCode provider ids that bill the Claude subscription.
const CLAUDE_PROVIDERS = new Set(['claude-agent', 'anthropic', 'claude-code']);
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
// Ticks are timed by the readings around them: read often while tokens flow. When nothing runs
// the gauge only moves through claude.ai or Claude Code, so a reading every half hour is enough.
// The service is woken every 3 minutes by `service.schedule`, whether or not a window is open.
// Anthropic limits how often the usage endpoint answers, and OpenChamber's own Claude card reads it too.
const ACTIVE_SAMPLE_GAP_MS = 3 * 60 * 1000 - 10_000;
const IDLE_SAMPLE_GAP_MS = 30 * 60 * 1000;
/** Messages read per session: enough for every step since the last wake, and small enough to stay far under the response cap. */
const MESSAGES_PER_READ = 200;
/** First wait after a refusal; it doubles with each refusal in a row, up to an hour. */
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
const RATE_LIMIT_COOLDOWN_MAX_MS = 60 * 60 * 1000;
const ACTIVE_REFRESH_MS = 30 * 1000;
// Learning the recipe needs many 5 h windows.
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;

const stateDir = path.join(os.homedir(), '.openchamber-token-budget');
const statePath = path.join(stateDir, 'state.json');

type State = {
  trackedSince: number;
  samples: Sample[];
  usages: Record<string, Usage>;
  lastSampleAt: number;
  cooldownUntil: number;
  /** Refusals in a row from Anthropic's usage endpoint. */
  rateLimited: number;
  error: ServiceError | null;
};

/** What went wrong, as a code the page words in the user's language. */
export type ErrorCode = 'claudeLogin' | 'claudeExpired' | 'anthropicHttp' | 'anthropicFormat' | 'anthropicUnreachable' | 'opencodeDenied' | 'opencodeHttp' | 'unknown';
export type ServiceError = { code: ErrorCode; status?: number };
class CodedError extends Error {
  constructor(readonly detail: ServiceError) { super(detail.code); }
}
const toServiceError = (error: unknown, fallback: ErrorCode): ServiceError => (error instanceof CodedError ? error.detail : { code: fallback });

const freshState = (): State => ({ trackedSince: Date.now(), samples: [], usages: {}, lastSampleAt: 0, cooldownUntil: 0, rateLimited: 0, error: null });

const loadState = async (): Promise<State> => {
  try {
    const saved = JSON.parse(await fs.readFile(statePath, 'utf8'));
    // Versions before 1.4 kept the error as text.
    if (typeof saved.error === 'string') saved.error = null;
    return { ...freshState(), ...saved };
  } catch {
    return freshState();
  }
};

let state: State = await loadState();
let queue: Promise<unknown> = Promise.resolve();
/** Runs state changes one at a time, then saves. */
const update = (change: () => Promise<void>) => {
  const run = queue.then(async () => {
    await change();
    const cutoff = Date.now() - KEEP_MS;
    state.samples = state.samples.filter((s) => s.at >= cutoff);
    for (const [id, u] of Object.entries(state.usages)) if (u.at < cutoff) delete state.usages[id];
    await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
    const tmp = `${statePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state));
    await fs.rename(tmp, statePath);
  });
  queue = run.catch(() => undefined);
  return run;
};

// ---- Usage percent, read the way OpenChamber's Claude card reads it ----

const toTimestamp = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};
const toNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null);

const parseUsage = (payload: any): Sample['windows'] => {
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

const readAccessToken = async (): Promise<string> => {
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

const takeSample = (force = false) => update(async () => {
  const now = Date.now();
  if (now < state.cooldownUntil) return;
  const spentSince = Object.values(state.usages).some((u) => u.at > state.lastSampleAt);
  if (!force && now - state.lastSampleAt < (spentSince ? ACTIVE_SAMPLE_GAP_MS : IDLE_SAMPLE_GAP_MS)) return;
  state.lastSampleAt = now;
  try {
    const response = await fetch(USAGE_URL, {
      headers: { Authorization: `Bearer ${await readAccessToken()}`, 'anthropic-beta': 'oauth-2025-04-20' },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 429) {
      // `retry-after: 0` is common and means nothing useful: back off on our own, longer each time.
      const retry = Number(response.headers.get('retry-after')) * 1000;
      const backoff = Math.min(RATE_LIMIT_COOLDOWN_MAX_MS, RATE_LIMIT_COOLDOWN_MS * 2 ** state.rateLimited);
      state.cooldownUntil = now + Math.min(RATE_LIMIT_COOLDOWN_MAX_MS, Math.max(Number.isFinite(retry) ? retry : 0, backoff));
      state.rateLimited += 1;
      state.error = null;
      return;
    }
    if (response.status === 401) throw new CodedError({ code: 'claudeExpired' });
    if (!response.ok) throw new CodedError({ code: 'anthropicHttp', status: response.status });
    const windows = parseUsage(await response.json());
    if (Object.keys(windows).length === 0) throw new CodedError({ code: 'anthropicFormat' });
    state.samples.push({ at: now, windows });
    state.rateLimited = 0;
    state.error = null;
  } catch (error) {
    // A failed fetch (network, timeout) is the only error left that carries no code.
    state.error = toServiceError(error, 'anthropicUnreachable');
  }
});

// ---- Tokens, read from OpenCode ----

const opencodeGet = async (route: string): Promise<any> => {
  if (!opencodeUrl || !token) throw new CodedError({ code: 'opencodeDenied' });
  const response = await fetch(`${opencodeUrl}${route}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 401 || response.status === 403) throw new CodedError({ code: 'opencodeDenied' });
  if (!response.ok) throw new CodedError({ code: 'opencodeHttp', status: response.status });
  return response.json();
};

const asList = (value: any): any[] => (Array.isArray(value) ? value : value?.items ?? value?.data ?? value?.messages ?? value?.sessions ?? []);
const n = (value: unknown) => toNumber(value) ?? 0;

/** Accepts OpenCode's `{ info, parts }` messages as well as flat ones. */
const toUsage = (message: any): [string, Usage] | null => {
  const info = message?.info ?? message;
  const role = info?.role ?? info?.type ?? message?.type;
  const provider = info?.providerID ?? info?.model?.providerID;
  const tokens = info?.tokens;
  const at = toTimestamp(info?.time?.completed);
  const id = info?.id ?? message?.id;
  const model = info?.modelID ?? info?.model?.id;
  if (role !== 'assistant' || !CLAUDE_PROVIDERS.has(provider) || !tokens || at === null || typeof id !== 'string') return null;
  return [id, {
    at,
    ...(typeof model === 'string' && model ? { model } : {}),
    input: n(tokens.input),
    output: n(tokens.output),
    reasoning: n(tokens.reasoning),
    cacheRead: n(tokens.cache?.read),
    cacheWrite: n(tokens.cache?.write),
  }];
};

const recordSession = async (sessionId: string) => {
  const ids = [sessionId];
  try {
    for (const child of asList(await opencodeGet(`/api/session?parentID=${encodeURIComponent(sessionId)}`))) {
      if (typeof child?.id === 'string') ids.push(child.id);
    }
  } catch {
    // Subagents also send their own events; the parent's messages still count.
  }
  const found: [string, Usage][] = [];
  for (const id of ids) {
    for (const message of asList(await opencodeGet(`/api/session/${encodeURIComponent(id)}/message?limit=${MESSAGES_PER_READ}`))) {
      const usage = toUsage(message);
      if (usage) found.push(usage);
    }
  }
  await update(async () => {
    for (const [id, usage] of found) state.usages[id] = usage;
    state.error = null;
  });
};

/** Records the sessions running now, so the chart follows a long turn before it ends. */
let lastActiveRefresh = 0;
const refreshActiveSessions = async () => {
  if (Date.now() - lastActiveRefresh < ACTIVE_REFRESH_MS) return;
  lastActiveRefresh = Date.now();
  const active = asList(await opencodeGet('/api/session/active'));
  for (const session of active.slice(0, 8)) {
    const id = session?.id ?? session?.sessionID;
    if (typeof id === 'string') await recordSession(id);
  }
};

// ---- Status section ----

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

/** Everything the Work Status page draws. */
const statusView = (): StatusView => {
  const usages = Object.values(state.usages);
  const cycles = Object.fromEntries(WINDOW_KEYS.map((key) => [key, buildCycles(key, state.samples, usages, state.trackedSince)])) as Record<WindowKey, ReturnType<typeof buildCycles>>;
  const recipe = learnRecipe(cycles['5h']);
  const now = Date.now();
  const windows = {} as Record<WindowKey, WindowView>;
  for (const key of WINDOW_KEYS) {
    const e = estimate(key, cycles[key], recipe);
    windows[key] = {
      estimate: e,
      timeline: buildTimeline(key, state.samples, usages, state.trackedSince, e.budget, now),
      history: buildHistory(key, state.samples, usages, state.trackedSince, now),
    };
  }
  return {
    windows,
    recipe: { ...recipe, minCycles: MIN_CYCLES, minTotalPercent: MIN_TOTAL_PERCENT },
    minPercent: MIN_PERCENT,
    minSpreadWindows: MIN_SPREAD_WINDOWS,
    lastReadingAt: state.samples.at(-1)?.at ?? null,
    rateLimitedUntil: state.cooldownUntil > Date.now() ? state.cooldownUntil : null,
    error: state.error,
  };
};

// ---- HTTP ----

const route = async (method: string, urlPath: string, body: string): Promise<unknown | null> => {
  if (urlPath === '/status') {
    // Fresh tokens and a fresh reading show at the page's next refresh.
    void refreshActiveSessions().catch(() => undefined).then(() => takeSample()).catch(() => undefined);
    return statusView();
  }
  if (urlPath === SERVICE_SCHEDULE_PATH) {
    // A long turn sends no event until it ends: read the running sessions so their tokens and the
    // gauge are followed live, then read the gauge if tokens moved. Answer first: the host gives a
    // scheduled run 10 s, and reading several long sessions can take longer.
    setImmediate(() => {
      refreshActiveSessions().catch(() => undefined).then(() => takeSample()).catch(() => undefined);
    });
    return { ok: true };
  }
  if (urlPath === SESSION_EVENTS_PATH && method === 'POST') {
    const request = readSessionEventRequest(body);
    if (!request) return null;
    // Answer first; reading the session happens after.
    setImmediate(() => {
      recordSession(request.event.session.id)
        .catch((error) => update(async () => { state.error = toServiceError(error, 'unknown'); }))
        .then(() => takeSample())
        .catch(() => undefined);
    });
    return { ok: true };
  }
  return null;
};

http.createServer((req, res) => {
  if (!token || req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end(); return; }
  const urlPath = new URL(req.url ?? '/', 'http://x').pathname;
  if (urlPath === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}'); return; }
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    route(req.method ?? 'GET', urlPath, body).then((answer) => {
      if (answer === null && urlPath === SESSION_EVENTS_PATH) { res.writeHead(400).end('{}'); return; }
      res.writeHead(answer ? 200 : 404, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer ?? {}));
    }, () => { res.writeHead(500).end('{}'); });
  });
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
