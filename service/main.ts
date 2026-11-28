import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { SERVICE_SCHEDULE_PATH, SESSION_EVENTS_PATH, readSessionEventRequest } from '@openchamber/sdk';
import { fetchUsage, nextCooldown } from './anthropic.ts';
import { toServiceError } from './contract.ts';
import { readActiveSessionIds, readSessionUsages } from './opencode.ts';
import { createStore } from './state.ts';
import { buildStatusView } from './view.ts';

const token = process.env.OPENCHAMBER_SERVICE_TOKEN;

// Ticks are timed by the readings around them: read often while tokens flow. When nothing runs
// the gauge only moves through claude.ai or Claude Code, so a reading every half hour is enough.
// The service is woken every 3 minutes by `service.schedule`, whether or not a window is open.
// Anthropic limits how often the usage endpoint answers, and OpenChamber's own Claude card reads it too.
const ACTIVE_SAMPLE_GAP_MS = 3 * 60 * 1000 - 10_000;
const IDLE_SAMPLE_GAP_MS = 30 * 60 * 1000;
const ACTIVE_REFRESH_MS = 30 * 1000;
/** Far above a session event; anything larger is not read at all. */
const BODY_MAX_BYTES = 64 * 1024;

const store = await createStore(path.join(os.homedir(), '.openchamber-token-budget', 'state.json'));

const shutDown = () => { void store.flush().finally(() => process.exit(0)); };
process.once('SIGTERM', shutDown);
process.once('SIGINT', shutDown);
process.on('beforeExit', () => { void store.flush(); });

// ---- Quota ----

const takeSample = () => store.update(async (state) => {
  const now = Date.now();
  if (now < state.cooldownUntil) return;
  const spentSince = Object.values(state.usages).some((u) => u.at > state.lastSampleAt);
  if (now - state.lastSampleAt < (spentSince ? ACTIVE_SAMPLE_GAP_MS : IDLE_SAMPLE_GAP_MS)) return;
  state.lastSampleAt = now;
  try {
    const reading = await fetchUsage();
    if (reading.refused) {
      state.cooldownUntil = now + nextCooldown(state.rateLimited, reading.retryAfter);
      state.rateLimited += 1;
      state.errors.quota = null;
      return;
    }
    state.samples.push({ at: now, windows: reading.windows });
    state.rateLimited = 0;
    state.errors.quota = null;
  } catch (error) {
    // A failed fetch (network, timeout) is the only error left that carries no code.
    state.errors.quota = toServiceError(error, 'anthropicUnreachable');
  }
});

// ---- Tokens ----

const recordTokenError = (error: unknown) => store.update((state) => { state.errors.tokens = toServiceError(error, 'unknown'); });

const recordSession = async (sessionId: string) => {
  const found = await readSessionUsages(sessionId);
  await store.update((state) => {
    for (const [id, usage] of found) state.usages[id] = usage;
    state.errors.tokens = null;
  });
};

/** Records the sessions running now, so the chart follows a long turn before it ends. */
let lastActiveRefresh = 0;
let activeRefresh: Promise<void> | null = null;
const refreshActiveSessions = (): Promise<void> => {
  // Callers arriving while a read runs share it.
  if (activeRefresh) return activeRefresh;
  if (Date.now() - lastActiveRefresh < ACTIVE_REFRESH_MS) return Promise.resolve();
  lastActiveRefresh = Date.now();
  activeRefresh = (async () => {
    const ids = await readActiveSessionIds();
    if (ids.length === 0) await store.update((state) => { state.errors.tokens = null; });
    for (const id of ids) await recordSession(id);
  })().catch(recordTokenError).finally(() => { activeRefresh = null; });
  return activeRefresh;
};

/** Fresh tokens first, then a reading if they moved. Never throws. */
const followRunningSessions = () => refreshActiveSessions().then(() => takeSample()).catch(() => undefined);

// ---- HTTP ----

const route = async (method: string, urlPath: string, body: string): Promise<unknown | null> => {
  if (urlPath === '/status') {
    // Fresh tokens and a fresh reading show at the page's next refresh.
    void followRunningSessions();
    return buildStatusView(store.state(), Date.now());
  }
  if (urlPath === SERVICE_SCHEDULE_PATH) {
    // A long turn sends no event until it ends: read the running sessions so their tokens and the
    // gauge are followed live, then read the gauge if tokens moved. Answer first: the host gives a
    // scheduled run 10 s, and reading several long sessions can take longer.
    setImmediate(() => { void followRunningSessions(); });
    return { ok: true };
  }
  if (urlPath === SESSION_EVENTS_PATH && method === 'POST') {
    const request = readSessionEventRequest(body);
    if (!request) return null;
    // Answer first; reading the session happens after.
    setImmediate(() => {
      recordSession(request.event.session.id)
        .catch(recordTokenError)
        .then(() => takeSample())
        .catch(() => undefined);
    });
    return { ok: true };
  }
  return null;
};

const send = (res: http.ServerResponse, status: number, answer: unknown = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
};

http.createServer((req, res) => {
  if (!token || req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end(); return; }
  const urlPath = new URL(req.url ?? '/', 'http://x').pathname;
  if (urlPath === '/health') { send(res, 200); return; }
  const tooLarge = () => { res.writeHead(413, { Connection: 'close' }).end('{}'); };
  if (Number(req.headers['content-length']) > BODY_MAX_BYTES) { tooLarge(); req.resume(); return; }
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > BODY_MAX_BYTES) {
      if (!res.headersSent) tooLarge();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (size > BODY_MAX_BYTES) return;
    route(req.method ?? 'GET', urlPath, Buffer.concat(chunks).toString('utf8')).then((answer) => {
      if (answer === null && urlPath === SESSION_EVENTS_PATH) { res.writeHead(400).end('{}'); return; }
      send(res, answer ? 200 : 404, answer ?? {});
    }, () => { res.writeHead(500).end('{}'); });
  });
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
