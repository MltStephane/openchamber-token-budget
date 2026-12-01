// service/main.ts
import http from "node:http";
import os3 from "node:os";
import path4 from "node:path";
// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = new WeakMap;
  doc.addEventListener("scroll", (event) => {
    const target = event.target === doc ? root : event.target;
    if (!(target instanceof Element))
      return;
    if (!target.hasAttribute("data-oc-scrolling"))
      target.setAttribute("data-oc-scrolling", "");
    const pending = timers.get(target);
    if (pending !== undefined)
      clearTimeout(pending);
    timers.set(target, setTimeout(() => {
      timers.delete(target);
      target.removeAttribute("data-oc-scrolling");
    }, 1000));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;
// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);
// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_PATH = "/session-events";
var SESSION_EVENTS_WIRE_VERSION = 1;
var SESSION_EVENTS_IDLE_MS = 10 * 60000;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);
var isGuestSessionEventType = (value) => EVENT_TYPES.has(value);
var readSessionEventRequest = (body) => {
  let wire;
  try {
    const parsed = JSON.parse(body);
    if (Object(parsed) !== parsed || parsed === null)
      return null;
    wire = parsed;
  } catch {
    return null;
  }
  const { v, requestId, event, content } = wire;
  if (v !== SESSION_EVENTS_WIRE_VERSION)
    return null;
  if (String(requestId) !== requestId || requestId.length === 0)
    return null;
  if (Object(event) !== event || event === undefined)
    return null;
  const { id, type, at, session, project, linked, permission, question } = event;
  if (String(id) !== id || id.length === 0)
    return null;
  if (String(type) !== type || !isGuestSessionEventType(type))
    return null;
  if (!Number.isFinite(at))
    return null;
  if (Object(session) !== session || session === undefined)
    return null;
  const sessionId = session.id;
  if (String(sessionId) !== sessionId || sessionId.length === 0)
    return null;
  const parentId = session.parentId;
  if (parentId !== null && (String(parentId) !== parentId || parentId.length === 0))
    return null;
  if (Object(project) !== project || project === undefined)
    return null;
  const directory = project.directory;
  if (directory !== null && (String(directory) !== directory || directory.length === 0))
    return null;
  if (!Array.isArray(linked))
    return null;
  const request = {
    v: SESSION_EVENTS_WIRE_VERSION,
    requestId,
    event: { id, type, at: Number(at), session: { id: sessionId, parentId }, project: { directory }, linked }
  };
  if (permission !== undefined) {
    if (Object(permission) !== permission)
      return null;
    const permissionRequestId = permission.requestId;
    if (String(permissionRequestId) !== permissionRequestId || permissionRequestId.length === 0)
      return null;
    request.event.permission = { requestId: permissionRequestId };
  }
  if (question !== undefined) {
    if (Object(question) !== question)
      return null;
    const { kind, id: questionId } = question;
    if (kind !== "form" && kind !== "page")
      return null;
    if (String(questionId) !== questionId || questionId.length === 0)
      return null;
    request.event.question = { kind, id: questionId };
  }
  if (content !== undefined) {
    if (Object(content) !== content || content.type !== type)
      return null;
    request.content = content;
  }
  return request;
};
// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_SCHEDULE_PATH = "/schedule";
var SERVICE_SCHEDULE_IDLE_MS = 10 * 60000;
var MENTIONS_IDLE_MS = 10 * 60000;
// node_modules/@openchamber/sdk/dist/file-editor.js
var patternExpressions = new Map;
// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 60000;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);
var HOST_PUSH_TYPES = new Set([
  "workspace",
  "shells",
  "ready",
  "directory",
  "session",
  "connection",
  "settings",
  "session-lifecycle",
  "item",
  "resolve",
  "action",
  "service-event",
  "status-control-event",
  "popover-closed",
  "file-open",
  "file-snapshot",
  "file-saved",
  "generate-late",
  "microphone-audio",
  "microphone-ended"
]);
// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 60000;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 60000;
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 60000;
var TRACKER_PROVIDER_IDLE_MS = 10 * 60000;
var QUOTA_PROVIDER_PATH = "/quota";
var QUOTA_PROVIDER_WIRE_VERSION = 1;
var QUOTA_PROVIDER_METHODS = ["usage.read"];
var QUOTA_PROVIDER_IDLE_MS = 10 * 60000;
var isQuotaProviderMethod = (value) => QUOTA_PROVIDER_METHODS.some((method) => method === value);
var readQuotaProviderRequest = (body) => {
  let wire;
  try {
    const parsed = JSON.parse(body);
    if (Object(parsed) !== parsed || parsed === null)
      return null;
    wire = parsed;
  } catch {
    return null;
  }
  const { v, requestId, method, provider, input } = wire;
  if (v !== QUOTA_PROVIDER_WIRE_VERSION)
    return null;
  if (String(requestId) !== requestId || requestId.length === 0)
    return null;
  if (String(provider) !== provider || provider.length === 0)
    return null;
  if (String(method) !== method || !isQuotaProviderMethod(method))
    return null;
  if (Object(input) !== input || input === null || input === undefined || Array.isArray(input))
    return null;
  const { credentials } = input;
  if (Object(credentials) !== credentials || credentials === null || Array.isArray(credentials))
    return null;
  if (Object.values(Object(credentials)).some((credential) => Object(credential) !== credential || credential === null || Array.isArray(credential)))
    return null;
  return { v: QUOTA_PROVIDER_WIRE_VERSION, requestId, method, provider, input: { credentials } };
};
// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);
// service/contract.ts
var ERROR_CODES = [
  "claudeLogin",
  "claudeExpired",
  "codexLogin",
  "codexExpired",
  "codexUnsupported",
  "quotaHttp",
  "quotaFormat",
  "quotaUnreachable",
  "opencodeDenied",
  "opencodeHttp",
  "unknown"
];

class CodedError extends Error {
  detail;
  constructor(detail) {
    super(detail.code);
    this.detail = detail;
  }
}
var toServiceError = (error, fallback) => error instanceof CodedError ? error.detail : { code: fallback };

// service/model.ts
var HOUR_MS = 3600000;
var DAY_MS = 24 * HOUR_MS;
var SAME_RESET_MS = 15 * 60 * 1000;
var windowKeyOf = (windowMs) => windowMs >= DAY_MS && windowMs % DAY_MS === 0 ? `${windowMs / DAY_MS}d` : `${Math.max(1, Math.round(windowMs / HOUR_MS))}h`;
var windowMsOfKey = (key) => {
  const match = /^(\d+)([hd])$/.exec(key);
  if (!match)
    return null;
  const count = Number(match[1]);
  return count > 0 ? count * (match[2] === "d" ? DAY_MS : HOUR_MS) : null;
};
var TYPES = ["input", "output", "cacheRead", "cacheWrite"];
var sameReset = (a, b) => a !== null && b !== null && Math.abs(a - b) < SAME_RESET_MS;
var rawTokens = (u) => u.input + u.output + u.reasoning + u.cacheRead + u.cacheWrite;
var toTimestamp = (value) => {
  if (typeof value === "number" && Number.isFinite(value))
    return value < 1000000000000 ? value * 1000 : value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};
var toNumber = (value) => typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : null;

// service/providers/claude.ts
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
var USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
var SESSION_MS = 5 * HOUR_MS;
var WEEK_MS = 7 * DAY_MS;
var parseUsage = (payload) => {
  const windows = {};
  const put = (key, windowMs, percent, resetAt) => {
    const p = toNumber(percent);
    if (p !== null)
      windows[key] = { percent: p, resetAt: toTimestamp(resetAt), windowMs };
  };
  if (Array.isArray(payload?.limits)) {
    for (const limit of payload.limits) {
      if (limit?.kind === "session")
        put("5h", SESSION_MS, limit.percent, limit.resets_at);
      if (limit?.kind === "weekly_all")
        put("7d", WEEK_MS, limit.percent, limit.resets_at);
    }
  }
  if (!windows["5h"] && payload?.five_hour)
    put("5h", SESSION_MS, payload.five_hour.utilization, payload.five_hour.resets_at);
  if (!windows["7d"] && payload?.seven_day)
    put("7d", WEEK_MS, payload.seven_day.utilization, payload.seven_day.resets_at);
  return windows;
};
var readAccessToken = async () => {
  const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
  let blob;
  try {
    blob = JSON.parse(await fs.readFile(path.join(dir, ".credentials.json"), "utf8"));
  } catch {
    throw new CodedError({ code: "claudeLogin" });
  }
  const oauth = blob?.claudeAiOauth;
  if (!oauth?.accessToken)
    throw new CodedError({ code: "claudeLogin" });
  if (typeof oauth.expiresAt === "number" && oauth.expiresAt <= Date.now()) {
    throw new CodedError({ code: "claudeExpired" });
  }
  return oauth.accessToken;
};
var readUsage = async () => {
  const response = await fetch(USAGE_URL, {
    headers: { Authorization: `Bearer ${await readAccessToken()}`, "anthropic-beta": "oauth-2025-04-20" },
    signal: AbortSignal.timeout(15000)
  });
  if (response.status === 429)
    return { refused: true, retryAfter: response.headers.get("retry-after") };
  if (response.status === 401)
    throw new CodedError({ code: "claudeExpired" });
  if (!response.ok)
    throw new CodedError({ code: "quotaHttp", status: response.status });
  const windows = parseUsage(await response.json());
  if (Object.keys(windows).length === 0)
    throw new CodedError({ code: "quotaFormat" });
  return { refused: false, windows };
};
var claudeProvider = {
  id: "claude",
  opencodeProviderIds: new Set(["claude-agent", "anthropic", "claude-code"]),
  priceWeights: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  knownWindowsMs: [SESSION_MS, WEEK_MS],
  missingLoginCode: "claudeLogin",
  read: readUsage
};

// service/providers/codex.ts
var USAGE_URL2 = "https://chatgpt.com/backend-api/wham/usage";
var ACCESS_ENFORCEMENT = "rejected_by_access_enforcement";
var isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var parseCodexUsage = (payload, now = Date.now()) => {
  const windows = {};
  const limits = isRecord(payload) && isRecord(payload.rate_limit) ? payload.rate_limit : null;
  for (const window2 of [limits?.primary_window, limits?.secondary_window]) {
    if (!isRecord(window2))
      continue;
    const percent = toNumber(window2.used_percent);
    const seconds = toNumber(window2.limit_window_seconds);
    if (percent === null || seconds === null || seconds <= 0)
      continue;
    const after = toNumber(window2.reset_after_seconds);
    const resetAt = toTimestamp(window2.reset_at) ?? (after === null ? null : now + after * 1000);
    windows[windowKeyOf(seconds * 1000)] = { percent, resetAt, windowMs: seconds * 1000 };
  }
  return windows;
};
var isAccessEnforcement = async (response) => {
  try {
    const body = await response.json();
    return isRecord(body) && isRecord(body.error) && body.error.type === ACCESS_ENFORCEMENT;
  } catch {
    return false;
  }
};
var createCodexProvider = (credentials, now = Date.now) => ({
  id: "codex",
  opencodeProviderIds: new Set(["openai"]),
  priceWeights: { input: 1, output: 5, cacheRead: 0.05, cacheWrite: 1.25 },
  knownWindowsMs: [],
  missingLoginCode: "codexLogin",
  read: async () => {
    const credential = await credentials.read();
    if (!credential)
      throw new CodedError({ code: "codexLogin" });
    if (credential.expires !== null && credential.expires <= now())
      throw new CodedError({ code: "codexExpired" });
    const response = await fetch(USAGE_URL2, {
      headers: {
        Authorization: `Bearer ${credential.access}`,
        Accept: "application/json",
        ...credential.accountId ? { "ChatGPT-Account-Id": credential.accountId } : {}
      },
      signal: AbortSignal.timeout(15000)
    });
    if (response.status === 429)
      return { refused: true, retryAfter: response.headers.get("retry-after") };
    if (response.status === 401)
      throw new CodedError({ code: await isAccessEnforcement(response) ? "codexUnsupported" : "codexExpired" });
    if (!response.ok)
      throw new CodedError({ code: "quotaHttp", status: response.status });
    const windows = parseCodexUsage(await response.json(), now());
    if (Object.keys(windows).length === 0)
      throw new CodedError({ code: "quotaFormat" });
    return { refused: false, windows };
  }
});

// service/providers/credentials.ts
import fs2 from "node:fs/promises";
import os2 from "node:os";
import path2 from "node:path";
var isRecord2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var nonEmpty = (value) => typeof value === "string" && value !== "" ? value : null;
var jwtExpiry = (token) => {
  const payload = token.split(".")[1];
  if (!payload)
    return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return isRecord2(claims) && typeof claims.exp === "number" && Number.isFinite(claims.exp) ? claims.exp * 1000 : null;
  } catch {
    return null;
  }
};
var parseCodexAuth = (blob) => {
  if (!isRecord2(blob))
    return null;
  const tokens = isRecord2(blob.tokens) ? blob.tokens : null;
  const access = nonEmpty(tokens?.access_token) ?? nonEmpty(blob.accessToken);
  if (!access)
    return null;
  return { access, accountId: nonEmpty(tokens?.account_id) ?? nonEmpty(blob.accountId), expires: jwtExpiry(access) };
};

class MemoryCredentialSource {
  now;
  credential = null;
  constructor(now = Date.now) {
    this.now = now;
  }
  set(credential) {
    this.credential = credential;
  }
  async read() {
    const credential = this.credential;
    return credential && (credential.expires === null || credential.expires > this.now()) ? credential : null;
  }
}

class CodexCliCredentialSource {
  async read() {
    const dir = process.env.CODEX_HOME || path2.join(os2.homedir(), ".codex");
    try {
      return parseCodexAuth(JSON.parse(await fs2.readFile(path2.join(dir, "auth.json"), "utf8")));
    } catch {
      return null;
    }
  }
}
var firstAvailable = (...sources) => ({
  read: async () => {
    for (const source of sources) {
      const credential = await source.read();
      if (credential)
        return credential;
    }
    return null;
  }
});

// service/providers/index.ts
var codexCredentialFromOpenCode = new MemoryCredentialSource;
var PROVIDERS = [
  claudeProvider,
  createCodexProvider(firstAvailable(codexCredentialFromOpenCode, new CodexCliCredentialSource))
];
var providerOfMessage = (opencodeProviderId, providers = PROVIDERS) => typeof opencodeProviderId === "string" ? providers.find((p) => p.opencodeProviderIds.has(opencodeProviderId))?.id ?? null : null;

// service/opencode.ts
var MESSAGES_PER_READ = 200;
var ACTIVE_SESSIONS_MAX = 8;
var opencodeGet = async (route) => {
  const url = process.env.OPENCHAMBER_OPENCODE_URL;
  const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
  if (!url || !token)
    throw new CodedError({ code: "opencodeDenied" });
  const response = await fetch(`${url}${route}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });
  if (response.status === 401 || response.status === 403)
    throw new CodedError({ code: "opencodeDenied" });
  if (!response.ok)
    throw new CodedError({ code: "opencodeHttp", status: response.status });
  return response.json();
};
var asList = (value) => {
  const list = Array.isArray(value) ? value : value?.items ?? value?.data ?? value?.messages ?? value?.sessions;
  return Array.isArray(list) ? list : [];
};
var n = (value) => toNumber(value) ?? 0;
var toUsage = (message) => {
  const info = message?.info ?? message;
  const role = info?.role ?? info?.type ?? message?.type;
  const provider = providerOfMessage(info?.providerID ?? info?.model?.providerID);
  const tokens = info?.tokens;
  const at = toTimestamp(info?.time?.completed);
  const id = info?.id ?? message?.id;
  const model = info?.modelID ?? info?.model?.id;
  if (role !== "assistant" || provider === null || !tokens || at === null || typeof id !== "string")
    return null;
  return [id, {
    at,
    provider,
    ...typeof model === "string" && model ? { model } : {},
    input: n(tokens.input),
    output: n(tokens.output),
    reasoning: n(tokens.reasoning),
    cacheRead: n(tokens.cache?.read),
    cacheWrite: n(tokens.cache?.write)
  }];
};
var readSessionUsages = async (sessionId) => {
  const ids = [sessionId];
  try {
    for (const child of asList(await opencodeGet(`/api/session?parentID=${encodeURIComponent(sessionId)}`))) {
      if (typeof child?.id === "string")
        ids.push(child.id);
    }
  } catch {}
  const found = [];
  for (const id of ids) {
    for (const message of asList(await opencodeGet(`/api/session/${encodeURIComponent(id)}/message?limit=${MESSAGES_PER_READ}`))) {
      const usage = toUsage(message);
      if (usage)
        found.push(usage);
    }
  }
  return found;
};
var toActiveSessionIds = (value) => {
  const byId = value?.data;
  const ids = byId && typeof byId === "object" && !Array.isArray(byId) ? Object.entries(byId).filter(([, status]) => status?.type !== "idle").map(([id]) => id) : asList(value).map((session) => session?.id ?? session?.sessionID);
  return ids.filter((id) => typeof id === "string" && id !== "").slice(0, ACTIVE_SESSIONS_MAX);
};
var readActiveSessionIds = async () => toActiveSessionIds(await opencodeGet("/api/session/active"));

// service/quota-card.ts
var CODEX_CREDENTIAL_PROVIDER = "openai";
var quotaWindowName = (windowMs) => windowMs === 7 * DAY_MS ? "weekly" : windowKeyOf(windowMs);
var CARD_ERRORS = {
  codexLogin: "Codex sign-in not found.",
  codexExpired: "The Codex sign-in has expired.",
  codexUnsupported: "ChatGPT does not share usage for this sign-in method.",
  quotaHttp: "ChatGPT did not return the usage.",
  quotaFormat: "ChatGPT’s usage answer could not be read.",
  quotaUnreachable: "ChatGPT could not be reached."
};
var toCodexCredential = (credential) => credential?.type === "oauth" && credential.access ? { access: credential.access, accountId: credential.accountId || null, expires: Number.isFinite(credential.expires) ? credential.expires : null } : null;
var NOT_CONFIGURED = { ok: false, configured: false, usage: null };
var toQuotaUsageData = (slot) => {
  const latest = slot.samples.at(-1);
  const error = slot.error ? { error: CARD_ERRORS[slot.error.code] ?? "Couldn’t read the Codex usage." } : {};
  if (!latest)
    return { ok: false, configured: true, error: "No Codex reading yet.", ...error, usage: null };
  const windows = {};
  for (const window2 of Object.values(latest.windows)) {
    windows[quotaWindowName(window2.windowMs)] = { usedPercent: window2.percent, windowSeconds: window2.windowMs / 1000, resetAt: window2.resetAt };
  }
  return { ok: true, configured: true, ...error, usage: { windows } };
};

// service/providers/backoff.ts
var RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
var RATE_LIMIT_COOLDOWN_MAX_MS = 60 * 60 * 1000;
var nextCooldown = (refusalsInARow, retryAfterHeader) => {
  const retry = Number(retryAfterHeader) * 1000;
  const backoff = Math.min(RATE_LIMIT_COOLDOWN_MAX_MS, RATE_LIMIT_COOLDOWN_MS * 2 ** refusalsInARow);
  return Math.min(RATE_LIMIT_COOLDOWN_MAX_MS, Math.max(Number.isFinite(retry) ? retry : 0, backoff));
};

// service/sampler.ts
var ACTIVE_SAMPLE_GAP_MS = 3 * 60 * 1000 - 1e4;
var IDLE_SAMPLE_GAP_MS = 30 * 60 * 1000;
var isDue = (slot, usages, now, gap) => {
  if (now < slot.cooldownUntil)
    return false;
  const spentSince = gap === "minimum" || usages.some((u) => u.at > slot.lastSampleAt);
  return now - slot.lastSampleAt >= (spentSince ? ACTIVE_SAMPLE_GAP_MS : IDLE_SAMPLE_GAP_MS);
};
var applyOutcome = (slot, outcome, at) => {
  if ("error" in outcome) {
    slot.error = outcome.error;
    return;
  }
  const { reading } = outcome;
  slot.error = null;
  if (reading.refused) {
    slot.cooldownUntil = at + nextCooldown(slot.rateLimited, reading.retryAfter);
    slot.rateLimited += 1;
    return;
  }
  slot.samples.push({ at, windows: reading.windows });
  slot.rateLimited = 0;
};
var createSampler = (provider, store, now = Date.now) => {
  let running = null;
  const run = async (gap) => {
    const at = now();
    let due = false;
    await store.update((state) => {
      const slot = state.providers[provider.id];
      due = isDue(slot, Object.values(state.usages).filter((u) => u.provider === provider.id), at, gap);
      if (due)
        slot.lastSampleAt = at;
    });
    if (!due)
      return;
    let outcome;
    try {
      outcome = { reading: await provider.read() };
    } catch (error) {
      outcome = { error: toServiceError(error, "quotaUnreachable") };
    }
    await store.update((state) => {
      applyOutcome(state.providers[provider.id], outcome, at);
    });
  };
  return {
    sample: (gap = "activity") => {
      running ??= run(gap).finally(() => {
        running = null;
      });
      return running;
    }
  };
};

// service/state.ts
import fs3 from "node:fs/promises";
import path3 from "node:path";

// service/providers/types.ts
var PROVIDER_IDS = ["claude", "codex"];

// service/state.ts
var KEEP_MS = 60 * 24 * 60 * 60 * 1000;
var SAVE_GAP_MS = 2000;
var freshProviderState = () => ({ samples: [], lastSampleAt: 0, cooldownUntil: 0, rateLimited: 0, error: null });
var freshState = (now) => ({
  trackedSince: now,
  usages: {},
  providers: Object.fromEntries(PROVIDER_IDS.map((id) => [id, freshProviderState()])),
  errors: { tokens: null }
});
var isRecord3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
var numberOr = (value, fallback) => isFiniteNumber(value) ? value : fallback;
var isProviderId = (value) => PROVIDER_IDS.includes(value);
var toSample = (raw) => {
  if (!isRecord3(raw) || !isFiniteNumber(raw.at) || !isRecord3(raw.windows))
    return null;
  const windows = {};
  for (const [key, window2] of Object.entries(raw.windows)) {
    if (!isRecord3(window2) || !isFiniteNumber(window2.percent))
      continue;
    if (window2.resetAt !== null && !isFiniteNumber(window2.resetAt))
      continue;
    const windowMs = isFiniteNumber(window2.windowMs) && window2.windowMs > 0 ? window2.windowMs : windowMsOfKey(key);
    if (windowMs === null)
      continue;
    windows[windowKeyOf(windowMs)] = { percent: window2.percent, resetAt: window2.resetAt, windowMs };
  }
  return Object.keys(windows).length > 0 ? { at: raw.at, windows } : null;
};
var toUsage2 = (raw) => {
  if (!isRecord3(raw))
    return null;
  const { at, model, input, output, reasoning, cacheRead, cacheWrite } = raw;
  if (![at, input, output, reasoning, cacheRead, cacheWrite].every(isFiniteNumber))
    return null;
  if (model !== undefined && typeof model !== "string")
    return null;
  if (raw.provider !== undefined && !isProviderId(raw.provider))
    return null;
  return {
    at,
    provider: isProviderId(raw.provider) ? raw.provider : "claude",
    ...model ? { model } : {},
    input,
    output,
    reasoning,
    cacheRead,
    cacheWrite
  };
};
var toServiceError2 = (raw) => {
  if (!isRecord3(raw) || !ERROR_CODES.includes(raw.code))
    return null;
  return { code: raw.code, ...isFiniteNumber(raw.status) ? { status: raw.status } : {} };
};
var toProviderState = (raw, error) => {
  const slot = freshProviderState();
  slot.lastSampleAt = numberOr(raw.lastSampleAt, 0);
  slot.cooldownUntil = numberOr(raw.cooldownUntil, 0);
  slot.rateLimited = Math.max(0, numberOr(raw.rateLimited, 0));
  if (Array.isArray(raw.samples)) {
    for (const entry of raw.samples) {
      const sample = toSample(entry);
      if (sample)
        slot.samples.push(sample);
    }
  }
  slot.error = toServiceError2(error);
  return slot;
};
var sanitizeState = (raw, now = Date.now()) => {
  const state = freshState(now);
  if (!isRecord3(raw))
    return state;
  state.trackedSince = numberOr(raw.trackedSince, now);
  if (isRecord3(raw.providers)) {
    for (const id of PROVIDER_IDS) {
      const slot = raw.providers[id];
      if (isRecord3(slot))
        state.providers[id] = toProviderState(slot, slot.error);
    }
  } else {
    state.providers.claude = toProviderState(raw, isRecord3(raw.errors) ? raw.errors.quota : null);
  }
  if (isRecord3(raw.usages)) {
    for (const [id, entry] of Object.entries(raw.usages)) {
      const usage = toUsage2(entry);
      if (usage)
        state.usages[id] = usage;
    }
  }
  if (isRecord3(raw.errors))
    state.errors = { tokens: toServiceError2(raw.errors.tokens) };
  return state;
};
var isMissing = (error) => isRecord3(error) && error.code === "ENOENT";
var loadState = async (filePath) => {
  let raw;
  try {
    raw = JSON.parse(await fs3.readFile(filePath, "utf8"));
  } catch (error) {
    if (!isMissing(error))
      await fs3.rename(filePath, `${filePath}.corrupt-${Date.now()}`).catch(() => {
        return;
      });
    return freshState(Date.now());
  }
  return sanitizeState(raw);
};
var createStore = async (filePath) => {
  const state = await loadState(filePath);
  let queue = Promise.resolve();
  let dirty = false;
  let lastWriteAt = 0;
  let timer = null;
  let writing = Promise.resolve();
  const write = async () => {
    if (!dirty)
      return;
    dirty = false;
    lastWriteAt = Date.now();
    try {
      await fs3.mkdir(path3.dirname(filePath), { recursive: true, mode: 448 });
      const tmp = `${filePath}.tmp`;
      await fs3.writeFile(tmp, JSON.stringify(state));
      await fs3.rename(tmp, filePath);
    } catch {
      dirty = true;
    }
  };
  const save = () => {
    writing = writing.then(write);
    return writing;
  };
  const scheduleSave = () => {
    dirty = true;
    if (timer)
      return;
    timer = setTimeout(() => {
      timer = null;
      save();
    }, Math.max(0, lastWriteAt + SAVE_GAP_MS - Date.now()));
    timer.unref();
  };
  return {
    state: () => state,
    update: (change) => {
      const run = queue.then(async () => {
        await change(state);
        const cutoff = Date.now() - KEEP_MS;
        for (const slot of Object.values(state.providers))
          slot.samples = slot.samples.filter((s) => s.at >= cutoff);
        for (const [id, u] of Object.entries(state.usages))
          if (u.at < cutoff)
            delete state.usages[id];
        scheduleSave();
      });
      queue = run.catch(() => {
        return;
      });
      return run;
    },
    flush: () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      return save();
    }
  };
};

// service/cycles.ts
var zero = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
var modelOf = (u) => u.model || "inconnu";
var groupByWindow = (key, samples, trackedSince) => {
  const sorted = samples.filter((s) => s.at >= trackedSince && s.windows[key]?.resetAt != null).sort((a, b) => a.at - b.at);
  const groups = [];
  for (const sample of sorted) {
    const group = groups.at(-1);
    if (group && sameReset(group[0].windows[key].resetAt, sample.windows[key].resetAt))
      group.push(sample);
    else
      groups.push([sample]);
  }
  return groups;
};
var buildCycles = (key, samples, usages, trackedSince) => {
  const ordered = [...usages].sort((a, b) => a.at - b.at);
  const cycles = [];
  for (const group of groupByWindow(key, samples, trackedSince)) {
    const ticks = [];
    for (let i = 1;i < group.length; i += 1) {
      if (group[i].windows[key].percent > group[i - 1].windows[key].percent)
        ticks.push(i);
    }
    if (ticks.length < 2)
      continue;
    const first = ticks[0];
    const last = ticks.at(-1);
    const delta = group[last].windows[key].percent - (group[first - 1].windows[key].percent + 1);
    if (delta <= 0)
      continue;
    const firstGap = [group[first - 1].at, group[first].at];
    const lastGap = [group[last - 1].at, group[last].at];
    const cycle = { key, resetAt: group.at(-1).windows[key].resetAt, delta, raw: 0, rawError: 0, byModel: {} };
    let firstGapRaw = 0;
    let lastGapRaw = 0;
    for (const u of ordered) {
      if (u.at <= firstGap[0])
        continue;
      if (u.at > lastGap[1])
        break;
      const inFirst = u.at <= firstGap[1];
      const inLast = u.at > lastGap[0];
      const share = inFirst || inLast ? 0.5 : 1;
      const totals = cycle.byModel[modelOf(u)] ??= zero();
      totals.input += share * u.input;
      totals.output += share * (u.output + u.reasoning);
      totals.cacheRead += share * u.cacheRead;
      totals.cacheWrite += share * u.cacheWrite;
      cycle.raw += share * rawTokens(u);
      if (inFirst)
        firstGapRaw += rawTokens(u);
      if (inLast)
        lastGapRaw += rawTokens(u);
    }
    cycle.rawError = Math.sqrt((firstGapRaw / 2) ** 2 + (lastGapRaw / 2) ** 2) / Math.sqrt(3);
    cycles.push(cycle);
  }
  return cycles;
};

// service/ridge.ts
var invert = (matrix) => {
  const size = matrix.length;
  const a = matrix.map((row, i) => [...row, ...Array.from({ length: size }, (_, j) => i === j ? 1 : 0)]);
  for (let col = 0;col < size; col += 1) {
    let pivot = col;
    for (let row = col + 1;row < size; row += 1)
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col]))
        pivot = row;
    if (Math.abs(a[pivot][col]) < 0.000000000001)
      return null;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const scale = a[col][col];
    for (let j = 0;j < 2 * size; j += 1)
      a[col][j] /= scale;
    for (let row = 0;row < size; row += 1) {
      if (row === col)
        continue;
      const factor = a[row][col];
      for (let j = 0;j < 2 * size; j += 1)
        a[row][j] -= factor * a[col][j];
    }
  }
  return a.map((row) => row.slice(size));
};
var fitTowardOne = (features, targets, variances, start, strength) => {
  const u = [...start];
  for (let round = 0;round < 200; round += 1) {
    let moved = 0;
    for (let k = 0;k < u.length; k += 1) {
      let num = strength;
      let den = strength;
      for (let c = 0;c < targets.length; c += 1) {
        const row = features[c];
        let others = 0;
        for (let j = 0;j < u.length; j += 1)
          if (j !== k)
            others += row[j] * u[j];
        num += row[k] * (targets[c] - others) / variances[c];
        den += row[k] * row[k] / variances[c];
      }
      const next = Math.max(0, num / den);
      moved = Math.max(moved, Math.abs(next - u[k]));
      u[k] = next;
    }
    if (moved < 0.0000001)
      break;
  }
  return u;
};
var confidenceOf = (features, variances, strength) => {
  const size = features[0]?.length ?? 0;
  const precision = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_2, j) => {
    let sum = i === j ? strength : 0;
    features.forEach((row, c) => {
      sum += row[i] * row[j] / variances[c];
    });
    return sum;
  }));
  const inverse = invert(precision);
  if (!inverse)
    return Array(size).fill(0);
  return inverse.map((row, i) => Math.min(1, Math.max(0, 1 - strength * row[i])));
};

// service/recipe.ts
var REFERENCE = "output";
var relativeToReference = (weights) => {
  const out = { ...weights };
  for (const t of TYPES)
    out[t] = weights[t] / weights[REFERENCE];
  return out;
};
var MIN_CYCLES = 5;
var MIN_TOTAL_PERCENT = 10;
var MIN_MODEL_CYCLES = 3;
var MIN_VARIANCE = 0.05;
var PRIOR_STRENGTH = 20;
var MODEL_PRIOR_STRENGTH = 20;
var OUTLIER_POINTS = 1;
var OUTLIER_SIGMAS = 3;
var zero2 = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
var weightedTokens = (cycle, recipe) => {
  let sum = 0;
  for (const [model, totals] of Object.entries(cycle.byModel)) {
    const factor = recipe.modelFactors[model] ?? 1;
    for (const type of TYPES)
      sum += factor * recipe.weights[type] * totals[type];
  }
  return sum;
};
var priceRecipe = (prices, cyclesUsed = 0, cyclesExcluded = 0) => ({
  source: "prices",
  weights: relativeToReference(prices),
  confidence: zero2(),
  modelFactors: {},
  cyclesUsed,
  cyclesExcluded
});
var varianceOf = (c) => (c.raw > 0 ? (c.delta * c.rawError / c.raw) ** 2 : 0) + MIN_VARIANCE;
var fit = (cycles, prices, excluded) => {
  const priceTotal = cycles.reduce((sum, c) => sum + weightedTokens(c, { weights: prices, modelFactors: {} }), 0);
  const percentTotal = cycles.reduce((sum, c) => sum + c.delta, 0);
  if (priceTotal <= 0)
    return priceRecipe(prices, cycles.length, excluded);
  const scale = percentTotal / priceTotal;
  const variances = cycles.map(varianceOf);
  const prior = TYPES.map((t) => scale * prices[t]);
  const modelVolume = new Map;
  for (const c of cycles) {
    for (const [model, totals] of Object.entries(c.byModel)) {
      const entry = modelVolume.get(model) ?? { weighted: 0, cycles: 0 };
      entry.weighted += TYPES.reduce((s, t) => s + prices[t] * totals[t], 0);
      entry.cycles += 1;
      modelVolume.set(model, entry);
    }
  }
  const byVolume = [...modelVolume.entries()].sort((a, b) => b[1].weighted - a[1].weighted);
  const fitted = byVolume.slice(1).filter(([, v]) => v.cycles >= MIN_MODEL_CYCLES).map(([m]) => m);
  const factors = {};
  let u = TYPES.map(() => 1);
  let typeFeatures = [];
  for (let round = 0;round < 10; round += 1) {
    typeFeatures = cycles.map((c) => TYPES.map((t, k) => {
      let sum = 0;
      for (const [model, totals] of Object.entries(c.byModel))
        sum += (factors[model] ?? 1) * totals[t];
      return prior[k] * sum;
    }));
    u = fitTowardOne(typeFeatures, cycles.map((c) => c.delta), variances, u, PRIOR_STRENGTH);
    if (fitted.length === 0)
      break;
    const modelFeatures = cycles.map((c) => fitted.map((model) => {
      const totals = c.byModel[model];
      return totals ? TYPES.reduce((s, t, k) => s + prior[k] * u[k] * totals[t], 0) : 0;
    }));
    const rest = cycles.map((c, i) => c.delta - typeFeatures[i].reduce((s, x, k) => s + x * u[k], 0) + modelFeatures[i].reduce((s, x, j) => s + x * (factors[fitted[j]] ?? 1), 0));
    const m = fitTowardOne(modelFeatures, rest, variances, fitted.map((model) => factors[model] ?? 1), MODEL_PRIOR_STRENGTH);
    fitted.forEach((model, j) => {
      factors[model] = m[j];
    });
  }
  const reference = TYPES.indexOf(REFERENCE);
  u[reference] = Math.max(0.05, u[reference]);
  const weights = zero2();
  TYPES.forEach((t, k) => {
    weights[t] = prices[t] * u[k];
  });
  const confidence = zero2();
  confidenceOf(typeFeatures, variances, PRIOR_STRENGTH).forEach((value, k) => {
    confidence[TYPES[k]] = value;
  });
  return { source: "learned", weights: relativeToReference(weights), confidence, modelFactors: factors, cyclesUsed: cycles.length, cyclesExcluded: excluded };
};
var learnRecipe = (cycles, prices) => {
  const usable = cycles.filter((c) => !(c.raw === 0 && c.delta >= 1));
  let excluded = cycles.length - usable.length;
  const enough = (list) => list.length >= MIN_CYCLES && list.reduce((s, c) => s + c.delta, 0) >= MIN_TOTAL_PERCENT;
  if (!enough(usable))
    return priceRecipe(prices, usable.length, excluded);
  const first = fit(usable, prices, excluded);
  const percentPerWeighted = usable.reduce((s, c) => s + c.delta, 0) / usable.reduce((s, c) => s + weightedTokens(c, first), 0);
  const kept = usable.filter((c) => Math.abs(c.delta - percentPerWeighted * weightedTokens(c, first)) <= OUTLIER_POINTS + OUTLIER_SIGMAS * Math.sqrt(varianceOf(c)));
  if (kept.length === usable.length)
    return first;
  excluded += usable.length - kept.length;
  return enough(kept) ? fit(kept, prices, excluded) : priceRecipe(prices, kept.length, excluded);
};

// service/estimate.ts
var MIN_SPREAD_WINDOWS = 3;
var MIN_PERCENT = 2;
var estimate = (key, cycles, recipe) => {
  const counted = cycles.filter((c) => c.raw > 0);
  const raw = counted.reduce((s, c) => s + c.raw, 0);
  const weighted = counted.reduce((s, c) => s + weightedTokens(c, recipe), 0);
  const percent = counted.reduce((s, c) => s + c.delta, 0);
  const enough = percent >= MIN_PERCENT && raw > 0;
  const timing = Math.sqrt(counted.reduce((s, c) => s + c.rawError ** 2, 0)) / raw;
  let spread = 0;
  if (enough && counted.length >= MIN_SPREAD_WINDOWS) {
    const ratio = raw / percent;
    const residuals = counted.reduce((s, c) => s + (c.raw - ratio * c.delta) ** 2, 0);
    spread = Math.sqrt(residuals * counted.length / (counted.length - 1)) / raw;
  }
  return {
    key,
    budget: enough ? raw / percent * 100 : null,
    weightedBudget: enough ? weighted / percent * 100 : null,
    uncertainty: enough ? Math.max(timing, spread) : null,
    measuredPercent: percent,
    windows: counted.length,
    provisional: counted.length < MIN_SPREAD_WINDOWS
  };
};

// service/history.ts
var HISTORY_MAX = 12;
var buildHistory = (key, samples, usages, trackedSince, cycles, now) => {
  const ordered = [...usages].sort((a, b) => a.at - b.at);
  return groupByWindow(key, samples, trackedSince).slice(-HISTORY_MAX).map((readings) => {
    const last = readings.at(-1).windows[key];
    const resetAt = last.resetAt;
    const start = resetAt - last.windowMs;
    const end = Math.min(resetAt, now);
    let used = 0;
    for (const u of ordered) {
      if (u.at <= start)
        continue;
      if (u.at > end)
        break;
      used += rawTokens(u);
    }
    const cycle = cycles.find((c) => c.resetAt === resetAt && c.raw > 0);
    const estimated = cycle ? cycle.raw / cycle.delta * 100 : null;
    return {
      start,
      resetAt,
      current: resetAt > now,
      used,
      partial: trackedSince > start,
      percent: last.percent,
      estimated,
      left: estimated === null ? null : Math.max(0, estimated * (100 - last.percent) / 100)
    };
  });
};

// service/timeline.ts
var MAX_POINTS = 240;
var paceLookbackMs = (windowMs) => windowMs <= 5 * HOUR_MS ? HOUR_MS : 24 * HOUR_MS;
var buildTimeline = (key, samples, usages, trackedSince, budget, now) => {
  const withKey = samples.filter((s) => s.windows[key]?.resetAt != null).sort((a, b) => a.at - b.at);
  const latest = withKey.at(-1);
  const resetAt = latest?.windows[key].resetAt ?? null;
  if (!latest || resetAt === null || resetAt <= now)
    return null;
  const windowMs = latest.windows[key].windowMs;
  const start = resetAt - windowMs;
  const readings = withKey.filter((s) => s.at >= start && sameReset(s.windows[key].resetAt, resetAt));
  const spent = usages.filter((u) => u.at > start && u.at <= now).sort((a, b) => a.at - b.at);
  const available = (percent) => budget === null ? null : Math.max(0, budget * (100 - percent) / 100);
  const points = [{ at: start, tokens: 0, percent: 0, available: available(0) }];
  let tokens = 0;
  let next = 0;
  const tokensUntil = (at) => {
    while (next < spent.length && spent[next].at <= at) {
      tokens += rawTokens(spent[next]);
      next += 1;
    }
    return tokens;
  };
  for (const reading of readings) {
    const percent = reading.windows[key].percent;
    points.push({ at: reading.at, tokens: tokensUntil(reading.at), percent, available: available(percent) });
  }
  const lastPercent = readings.at(-1)?.windows[key].percent ?? 0;
  points.push({ at: now, tokens: tokensUntil(now), percent: lastPercent, available: available(lastPercent) });
  return { key, windowMs, start, resetAt, now, budget, partial: trackedSince > start, points: thin(points), pace: paceOf(key, windowMs, start, resetAt, now, lastPercent, readings, spent, budget, trackedSince) };
};
var thin = (points) => {
  if (points.length <= MAX_POINTS)
    return points;
  const step = (points.length - 1) / (MAX_POINTS - 1);
  return Array.from({ length: MAX_POINTS }, (_, i) => points[Math.round(i * step)]);
};
var paceOf = (key, windowMs, start, resetAt, now, percent, readings, spent, budget, trackedSince) => {
  const from = Math.max(start, trackedSince, now - paceLookbackMs(windowMs));
  const span = now - from;
  if (span < 10 * 60000)
    return null;
  let percentPerHour;
  let basis;
  if (budget !== null && budget > 0) {
    const tokens = spent.filter((u) => u.at > from).reduce((s, u) => s + rawTokens(u), 0);
    percentPerHour = tokens / budget * 100 / (span / HOUR_MS);
    basis = "tokens";
  } else {
    const before = [...readings].reverse().find((r) => r.at <= from) ?? readings[0];
    if (!before || now - before.at < 10 * 60000)
      return null;
    percentPerHour = (percent - before.windows[key].percent) / ((now - before.at) / HOUR_MS);
    basis = "percent";
  }
  const hoursLeft = (resetAt - now) / HOUR_MS;
  const projected = percent + percentPerHour * hoursLeft;
  const exhaustAt = percentPerHour > 0 && projected >= 100 ? now + (100 - percent) / percentPerHour * HOUR_MS : null;
  return { percentPerHour, projectedAtReset: Math.min(100, projected), exhaustAt, lookback: span, basis };
};

// service/view.ts
var windowsOf = (profile, slot) => {
  const byKey = new Map(profile.knownWindowsMs.map((ms) => [windowKeyOf(ms), ms]));
  for (const sample of slot.samples)
    for (const [key, window2] of Object.entries(sample.windows))
      byKey.set(key, window2.windowMs);
  return [...byKey].map(([key, windowMs]) => ({ key, windowMs })).sort((a, b) => a.windowMs - b.windowMs);
};
var buildProviderView = (profile, slot, allUsages, trackedSince, now) => {
  const usages = allUsages.filter((u) => u.provider === profile.id);
  const windows = windowsOf(profile, slot).map(({ key, windowMs }) => ({ key, windowMs, cycles: buildCycles(key, slot.samples, usages, trackedSince) }));
  const recipe = learnRecipe(windows[0]?.cycles ?? [], profile.priceWeights);
  return {
    id: profile.id,
    windows: windows.map(({ key, windowMs, cycles }) => {
      const e = estimate(key, cycles, recipe);
      return {
        key,
        windowMs,
        estimate: e,
        timeline: buildTimeline(key, slot.samples, usages, trackedSince, e.budget, now),
        history: buildHistory(key, slot.samples, usages, trackedSince, cycles, now)
      };
    }),
    recipe: { ...recipe, minCycles: MIN_CYCLES, minTotalPercent: MIN_TOTAL_PERCENT },
    minPercent: MIN_PERCENT,
    minSpreadWindows: MIN_SPREAD_WINDOWS,
    lastReadingAt: slot.samples.at(-1)?.at ?? null,
    rateLimitedUntil: slot.cooldownUntil > now ? slot.cooldownUntil : null,
    error: slot.error
  };
};
var isListed = (profile, slot, usages) => slot.error?.code !== profile.missingLoginCode && usages.some((u) => u.provider === profile.id) && (profile.knownWindowsMs.length > 0 || slot.samples.length > 0);
var buildStatusView = (state, now, providers = PROVIDERS) => {
  const usages = Object.values(state.usages);
  return {
    providers: providers.filter((profile) => isListed(profile, state.providers[profile.id], usages)).map((profile) => buildProviderView(profile, state.providers[profile.id], usages, state.trackedSince, now)),
    tokensError: state.errors.tokens
  };
};

// service/main.ts
var token = process.env.OPENCHAMBER_SERVICE_TOKEN;
var ACTIVE_REFRESH_MS = 30 * 1000;
var BODY_MAX_BYTES = 64 * 1024;
var PARSED_ROUTES = new Set([SESSION_EVENTS_PATH, QUOTA_PROVIDER_PATH]);
var store = await createStore(path4.join(os3.homedir(), ".openchamber-token-budget", "state.json"));
var shutDown = () => {
  store.flush().finally(() => process.exit(0));
};
process.once("SIGTERM", shutDown);
process.once("SIGINT", shutDown);
process.on("beforeExit", () => {
  store.flush();
});
var samplers = new Map(PROVIDERS.map((provider) => [provider.id, createSampler(provider, store)]));
var codexSampler = samplers.get("codex");
var sampleAll = () => Promise.all([...samplers.values()].map((sampler) => sampler.sample().catch(() => {
  return;
})));
var recordTokenError = (error) => store.update((state) => {
  state.errors.tokens = toServiceError(error, "unknown");
});
var recordSession = async (sessionId) => {
  const found = await readSessionUsages(sessionId);
  await store.update((state) => {
    for (const [id, usage] of found)
      state.usages[id] = usage;
    state.errors.tokens = null;
  });
};
var lastActiveRefresh = 0;
var activeRefresh = null;
var refreshActiveSessions = () => {
  if (activeRefresh)
    return activeRefresh;
  if (Date.now() - lastActiveRefresh < ACTIVE_REFRESH_MS)
    return Promise.resolve();
  lastActiveRefresh = Date.now();
  activeRefresh = (async () => {
    const ids = await readActiveSessionIds();
    if (ids.length === 0)
      await store.update((state) => {
        state.errors.tokens = null;
      });
    for (const id of ids)
      await recordSession(id);
  })().catch(recordTokenError).finally(() => {
    activeRefresh = null;
  });
  return activeRefresh;
};
var followRunningSessions = () => refreshActiveSessions().then(sampleAll).catch(() => {
  return;
});
var route = async (method, urlPath, body) => {
  if (urlPath === "/status") {
    followRunningSessions();
    return buildStatusView(store.state(), Date.now());
  }
  if (urlPath === SERVICE_SCHEDULE_PATH) {
    setImmediate(() => {
      followRunningSessions();
    });
    return { ok: true };
  }
  if (urlPath === SESSION_EVENTS_PATH && method === "POST") {
    const request = readSessionEventRequest(body);
    if (!request)
      return null;
    setImmediate(() => {
      recordSession(request.event.session.id).catch(recordTokenError).then(sampleAll).catch(() => {
        return;
      });
    });
    return { ok: true };
  }
  if (urlPath === QUOTA_PROVIDER_PATH && method === "POST") {
    const request = readQuotaProviderRequest(body);
    if (!request)
      return null;
    const credential = toCodexCredential(request.input.credentials[CODEX_CREDENTIAL_PROVIDER]);
    codexCredentialFromOpenCode.set(credential);
    if (!credential)
      return { ok: true, data: NOT_CONFIGURED };
    await codexSampler.sample("minimum").catch(() => {
      return;
    });
    return { ok: true, data: toQuotaUsageData(store.state().providers.codex) };
  }
  return null;
};
var send = (res, status, answer = {}) => {
  res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(answer));
};
http.createServer((req, res) => {
  if (!token || req.headers.authorization !== `Bearer ${token}`) {
    res.writeHead(401).end();
    return;
  }
  const urlPath = new URL(req.url ?? "/", "http://x").pathname;
  if (urlPath === "/health") {
    send(res, 200);
    return;
  }
  const tooLarge = () => {
    res.writeHead(413, { Connection: "close" }).end("{}");
  };
  if (Number(req.headers["content-length"]) > BODY_MAX_BYTES) {
    tooLarge();
    req.resume();
    return;
  }
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > BODY_MAX_BYTES) {
      if (!res.headersSent)
        tooLarge();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => {
    if (size > BODY_MAX_BYTES)
      return;
    route(req.method ?? "GET", urlPath, Buffer.concat(chunks).toString("utf8")).then((answer) => {
      if (answer === null && PARSED_ROUTES.has(urlPath)) {
        res.writeHead(400).end("{}");
        return;
      }
      send(res, answer ? 200 : 404, answer ?? {});
    }, () => {
      res.writeHead(500).end("{}");
    });
  });
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), "127.0.0.1");
