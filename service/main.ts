// The local service: HTTP routes wired to the store, the quota samplers and the token reader.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { QUOTA_PROVIDER_PATH, SERVICE_SCHEDULE_PATH, SESSION_EVENTS_PATH, readQuotaProviderRequest, readSessionEventRequest } from '@openchamber/sdk';
import { toServiceError } from './contract.ts';
import { readActiveSessionIds, readSessionUsages } from './opencode.ts';
import { PROVIDERS, codexCredentialFromOpenCode } from './providers/index.ts';
import { CODEX_CREDENTIAL_PROVIDER, NOT_CONFIGURED, toCodexCredential, toQuotaUsageData } from './quota-card.ts';
import { createSampler } from './sampler.ts';
import { createStore } from './state.ts';
import { buildStatusView } from './view.ts';

const token = process.env.OPENCHAMBER_SERVICE_TOKEN;

const ACTIVE_REFRESH_MS = 30 * 1000;
/** Far above a session event or a quota request; anything larger is not read at all. */
const BODY_MAX_BYTES = 64 * 1024;
/** Routes whose unreadable body is the caller's mistake: HTTP 400. */
const PARSED_ROUTES = new Set([SESSION_EVENTS_PATH, QUOTA_PROVIDER_PATH]);

const store = await createStore(path.join(os.homedir(), '.openchamber-token-budget', 'state.json'));

const shutDown = () => { void store.flush().finally(() => process.exit(0)); };
process.once('SIGTERM', shutDown);
process.once('SIGINT', shutDown);
process.on('beforeExit', () => { void store.flush(); });

// ---- Quota ----

const samplers = new Map(PROVIDERS.map((provider) => [provider.id, createSampler(provider, store)]));
const codexSampler = samplers.get('codex')!;

/** Every provider due a reading reads, each on its own. Never throws. */
const sampleAll = () => Promise.all([...samplers.values()].map((sampler) => sampler.sample().catch(() => undefined)));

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

/** Fresh tokens first, then a reading where they moved. Never throws. */
const followRunningSessions = () => refreshActiveSessions().then(sampleAll).catch(() => undefined);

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
        .then(sampleAll)
        .catch(() => undefined);
    });
    return { ok: true };
  }
  if (urlPath === QUOTA_PROVIDER_PATH && method === 'POST') {
    const request = readQuotaProviderRequest(body);
    if (!request) return null;
    // OpenCode's ChatGPT login, kept in memory for the scheduled readings until it expires.
    const credential = toCodexCredential(request.input.credentials[CODEX_CREDENTIAL_PROVIDER]);
    codexCredentialFromOpenCode.set(credential);
    if (!credential) return { ok: true, data: NOT_CONFIGURED };
    // A fresh reading when the shortest gap allows it, else the latest one.
    await codexSampler.sample('minimum').catch(() => undefined);
    return { ok: true, data: toQuotaUsageData(store.state().providers.codex) };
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
      if (answer === null && PARSED_ROUTES.has(urlPath)) { res.writeHead(400).end('{}'); return; }
      send(res, answer ? 200 : 404, answer ?? {});
    }, () => { res.writeHead(500).end('{}'); });
  });
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');
