// service/main.ts
import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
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
var QUOTA_PROVIDER_IDLE_MS = 10 * 60000;
// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);
// service/learn.ts
var WINDOW_KEYS = ["5h", "7d"];
var TYPES = ["input", "output", "cacheRead", "cacheWrite"];
var PRICE_WEIGHTS = { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 };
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
var SAME_RESET_MS = 15 * 60 * 1000;
var MIN_VARIANCE = 0.05;
var PRIOR_STRENGTH = 20;
var MODEL_PRIOR_STRENGTH = 20;
var OUTLIER_POINTS = 1;
var OUTLIER_SIGMAS = 3;
var zero = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
var modelOf = (u) => u.model || "inconnu";
var rawTokens = (u) => u.input + u.output + u.reasoning + u.cacheRead + u.cacheWrite;
var sameReset = (a, b) => a !== null && b !== null && Math.abs(a - b) < SAME_RESET_MS;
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
var weightedTokens = (cycle, recipe) => {
  let sum = 0;
  for (const [model, totals] of Object.entries(cycle.byModel)) {
    const factor = recipe.modelFactors[model] ?? 1;
    for (const type of TYPES)
      sum += factor * recipe.weights[type] * totals[type];
  }
  return sum;
};
var priceRecipe = (cyclesUsed = 0, cyclesExcluded = 0) => ({
  source: "prices",
  weights: relativeToReference(PRICE_WEIGHTS),
  confidence: zero(),
  modelFactors: {},
  cyclesUsed,
  cyclesExcluded
});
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
var varianceOf = (c) => (c.raw > 0 ? (c.delta * c.rawError / c.raw) ** 2 : 0) + MIN_VARIANCE;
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
var fit = (cycles, excluded) => {
  const priceTotal = cycles.reduce((sum, c) => sum + weightedTokens(c, { weights: PRICE_WEIGHTS, modelFactors: {} }), 0);
  const percentTotal = cycles.reduce((sum, c) => sum + c.delta, 0);
  if (priceTotal <= 0)
    return priceRecipe(cycles.length, excluded);
  const scale = percentTotal / priceTotal;
  const variances = cycles.map(varianceOf);
  const prior = TYPES.map((t) => scale * PRICE_WEIGHTS[t]);
  const modelVolume = new Map;
  for (const c of cycles) {
    for (const [model, totals] of Object.entries(c.byModel)) {
      const entry = modelVolume.get(model) ?? { weighted: 0, cycles: 0 };
      entry.weighted += TYPES.reduce((s, t) => s + PRICE_WEIGHTS[t] * totals[t], 0);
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
  const weights = zero();
  TYPES.forEach((t, k) => {
    weights[t] = PRICE_WEIGHTS[t] * u[k];
  });
  const confidence = zero();
  confidenceOf(typeFeatures, variances, PRIOR_STRENGTH).forEach((value, k) => {
    confidence[TYPES[k]] = value;
  });
  return { source: "learned", weights: relativeToReference(weights), confidence, modelFactors: factors, cyclesUsed: cycles.length, cyclesExcluded: excluded };
};
var learnRecipe = (cycles) => {
  const usable = cycles.filter((c) => !(c.raw === 0 && c.delta >= 1));
  let excluded = cycles.length - usable.length;
  const enough = (list) => list.length >= MIN_CYCLES && list.reduce((s, c) => s + c.delta, 0) >= MIN_TOTAL_PERCENT;
  if (!enough(usable))
    return priceRecipe(usable.length, excluded);
  const first = fit(usable, excluded);
  const percentPerWeighted = usable.reduce((s, c) => s + c.delta, 0) / usable.reduce((s, c) => s + weightedTokens(c, first), 0);
  const kept = usable.filter((c) => Math.abs(c.delta - percentPerWeighted * weightedTokens(c, first)) <= OUTLIER_POINTS + OUTLIER_SIGMAS * Math.sqrt(varianceOf(c)));
  if (kept.length === usable.length)
    return first;
  excluded += usable.length - kept.length;
  return enough(kept) ? fit(kept, excluded) : priceRecipe(kept.length, excluded);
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

// service/timeline.ts
var HOUR = 3600000;
var WINDOW_MS = { "5h": 5 * HOUR, "7d": 7 * 24 * HOUR };
var SAME_RESET_MS2 = 15 * 60 * 1000;
var MAX_POINTS = 240;
var PACE_LOOKBACK_MS = { "5h": HOUR, "7d": 24 * HOUR };
var buildTimeline = (key, samples, usages, trackedSince, budget, now) => {
  const withKey = samples.filter((s) => s.windows[key]?.resetAt != null).sort((a, b) => a.at - b.at);
  const latest = withKey.at(-1);
  const resetAt = latest?.windows[key].resetAt ?? null;
  if (!latest || resetAt === null || resetAt <= now)
    return null;
  const start = resetAt - WINDOW_MS[key];
  const readings = withKey.filter((s) => s.at >= start && Math.abs(s.windows[key].resetAt - resetAt) < SAME_RESET_MS2);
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
  return { key, start, resetAt, now, budget, partial: trackedSince > start, points: thin(points), pace: paceOf(key, start, resetAt, now, lastPercent, readings, spent, budget, trackedSince) };
};
var thin = (points) => {
  if (points.length <= MAX_POINTS)
    return points;
  const step = (points.length - 1) / (MAX_POINTS - 1);
  return Array.from({ length: MAX_POINTS }, (_, i) => points[Math.round(i * step)]);
};
var paceOf = (key, start, resetAt, now, percent, readings, spent, budget, trackedSince) => {
  const from = Math.max(start, trackedSince, now - PACE_LOOKBACK_MS[key]);
  const span = now - from;
  if (span < 10 * 60000)
    return null;
  let percentPerHour;
  let basis;
  if (budget !== null && budget > 0) {
    const tokens = spent.filter((u) => u.at > from).reduce((s, u) => s + rawTokens(u), 0);
    percentPerHour = tokens / budget * 100 / (span / HOUR);
    basis = "tokens";
  } else {
    const before = [...readings].reverse().find((r) => r.at <= from) ?? readings[0];
    if (!before || now - before.at < 10 * 60000)
      return null;
    percentPerHour = (percent - before.windows[key].percent) / ((now - before.at) / HOUR);
    basis = "percent";
  }
  const hoursLeft = (resetAt - now) / HOUR;
  const projected = percent + percentPerHour * hoursLeft;
  const exhaustAt = percentPerHour > 0 && projected >= 100 ? now + (100 - percent) / percentPerHour * HOUR : null;
  return { percentPerHour, projectedAtReset: Math.min(100, projected), exhaustAt, lookback: span, basis };
};

// service/history.ts
var HISTORY_MAX = 12;
var buildHistory = (key, samples, usages, trackedSince, now) => {
  const ordered = [...usages].sort((a, b) => a.at - b.at);
  const cycles = buildCycles(key, samples, usages, trackedSince);
  return groupByWindow(key, samples, trackedSince).slice(-HISTORY_MAX).map((readings) => {
    const last = readings.at(-1).windows[key];
    const resetAt = last.resetAt;
    const start = resetAt - WINDOW_MS[key];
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

// service/main.ts
var token = process.env.OPENCHAMBER_SERVICE_TOKEN;
var opencodeUrl = process.env.OPENCHAMBER_OPENCODE_URL;
var CLAUDE_PROVIDERS = new Set(["claude-agent", "anthropic", "claude-code"]);
var USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
var ACTIVE_SAMPLE_GAP_MS = 3 * 60 * 1000 - 1e4;
var IDLE_SAMPLE_GAP_MS = 30 * 60 * 1000;
var MESSAGES_PER_READ = 200;
var RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
var RATE_LIMIT_COOLDOWN_MAX_MS = 60 * 60 * 1000;
var ACTIVE_REFRESH_MS = 30 * 1000;
var KEEP_MS = 60 * 24 * 60 * 60 * 1000;
var stateDir = path.join(os.homedir(), ".openchamber-token-budget");
var statePath = path.join(stateDir, "state.json");

class CodedError extends Error {
  detail;
  constructor(detail) {
    super(detail.code);
    this.detail = detail;
  }
}
var toServiceError = (error, fallback) => error instanceof CodedError ? error.detail : { code: fallback };
var freshState = () => ({ trackedSince: Date.now(), samples: [], usages: {}, lastSampleAt: 0, cooldownUntil: 0, rateLimited: 0, error: null });
var loadState = async () => {
  try {
    const saved = JSON.parse(await fs.readFile(statePath, "utf8"));
    if (typeof saved.error === "string")
      saved.error = null;
    return { ...freshState(), ...saved };
  } catch {
    return freshState();
  }
};
var state = await loadState();
var queue = Promise.resolve();
var update = (change) => {
  const run = queue.then(async () => {
    await change();
    const cutoff = Date.now() - KEEP_MS;
    state.samples = state.samples.filter((s) => s.at >= cutoff);
    for (const [id, u] of Object.entries(state.usages))
      if (u.at < cutoff)
        delete state.usages[id];
    await fs.mkdir(stateDir, { recursive: true, mode: 448 });
    const tmp = `${statePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state));
    await fs.rename(tmp, statePath);
  });
  queue = run.catch(() => {
    return;
  });
  return run;
};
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
var parseUsage = (payload) => {
  const windows = {};
  const put = (key, percent, resetAt) => {
    const p = toNumber(percent);
    if (p !== null)
      windows[key] = { percent: p, resetAt: toTimestamp(resetAt) };
  };
  if (Array.isArray(payload?.limits)) {
    for (const limit of payload.limits) {
      if (limit?.kind === "session")
        put("5h", limit.percent, limit.resets_at);
      if (limit?.kind === "weekly_all")
        put("7d", limit.percent, limit.resets_at);
    }
  }
  if (!windows["5h"] && payload?.five_hour)
    put("5h", payload.five_hour.utilization, payload.five_hour.resets_at);
  if (!windows["7d"] && payload?.seven_day)
    put("7d", payload.seven_day.utilization, payload.seven_day.resets_at);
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
var takeSample = (force = false) => update(async () => {
  const now = Date.now();
  if (now < state.cooldownUntil)
    return;
  const spentSince = Object.values(state.usages).some((u) => u.at > state.lastSampleAt);
  if (!force && now - state.lastSampleAt < (spentSince ? ACTIVE_SAMPLE_GAP_MS : IDLE_SAMPLE_GAP_MS))
    return;
  state.lastSampleAt = now;
  try {
    const response = await fetch(USAGE_URL, {
      headers: { Authorization: `Bearer ${await readAccessToken()}`, "anthropic-beta": "oauth-2025-04-20" },
      signal: AbortSignal.timeout(15000)
    });
    if (response.status === 429) {
      const retry = Number(response.headers.get("retry-after")) * 1000;
      const backoff = Math.min(RATE_LIMIT_COOLDOWN_MAX_MS, RATE_LIMIT_COOLDOWN_MS * 2 ** state.rateLimited);
      state.cooldownUntil = now + Math.min(RATE_LIMIT_COOLDOWN_MAX_MS, Math.max(Number.isFinite(retry) ? retry : 0, backoff));
      state.rateLimited += 1;
      state.error = null;
      return;
    }
    if (response.status === 401)
      throw new CodedError({ code: "claudeExpired" });
    if (!response.ok)
      throw new CodedError({ code: "anthropicHttp", status: response.status });
    const windows = parseUsage(await response.json());
    if (Object.keys(windows).length === 0)
      throw new CodedError({ code: "anthropicFormat" });
    state.samples.push({ at: now, windows });
    state.rateLimited = 0;
    state.error = null;
  } catch (error) {
    state.error = toServiceError(error, "anthropicUnreachable");
  }
});
var opencodeGet = async (route) => {
  if (!opencodeUrl || !token)
    throw new CodedError({ code: "opencodeDenied" });
  const response = await fetch(`${opencodeUrl}${route}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });
  if (response.status === 401 || response.status === 403)
    throw new CodedError({ code: "opencodeDenied" });
  if (!response.ok)
    throw new CodedError({ code: "opencodeHttp", status: response.status });
  return response.json();
};
var asList = (value) => Array.isArray(value) ? value : value?.items ?? value?.data ?? value?.messages ?? value?.sessions ?? [];
var n = (value) => toNumber(value) ?? 0;
var toUsage = (message) => {
  const info = message?.info ?? message;
  const role = info?.role ?? info?.type ?? message?.type;
  const provider = info?.providerID ?? info?.model?.providerID;
  const tokens = info?.tokens;
  const at = toTimestamp(info?.time?.completed);
  const id = info?.id ?? message?.id;
  const model = info?.modelID ?? info?.model?.id;
  if (role !== "assistant" || !CLAUDE_PROVIDERS.has(provider) || !tokens || at === null || typeof id !== "string")
    return null;
  return [id, {
    at,
    ...typeof model === "string" && model ? { model } : {},
    input: n(tokens.input),
    output: n(tokens.output),
    reasoning: n(tokens.reasoning),
    cacheRead: n(tokens.cache?.read),
    cacheWrite: n(tokens.cache?.write)
  }];
};
var recordSession = async (sessionId) => {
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
  await update(async () => {
    for (const [id, usage] of found)
      state.usages[id] = usage;
    state.error = null;
  });
};
var lastActiveRefresh = 0;
var refreshActiveSessions = async () => {
  if (Date.now() - lastActiveRefresh < ACTIVE_REFRESH_MS)
    return;
  lastActiveRefresh = Date.now();
  const active = asList(await opencodeGet("/api/session/active"));
  for (const session of active.slice(0, 8)) {
    const id = session?.id ?? session?.sessionID;
    if (typeof id === "string")
      await recordSession(id);
  }
};
var statusView = () => {
  const usages = Object.values(state.usages);
  const cycles = Object.fromEntries(WINDOW_KEYS.map((key) => [key, buildCycles(key, state.samples, usages, state.trackedSince)]));
  const recipe = learnRecipe(cycles["5h"]);
  const now = Date.now();
  const windows = {};
  for (const key of WINDOW_KEYS) {
    const e = estimate(key, cycles[key], recipe);
    windows[key] = {
      estimate: e,
      timeline: buildTimeline(key, state.samples, usages, state.trackedSince, e.budget, now),
      history: buildHistory(key, state.samples, usages, state.trackedSince, now)
    };
  }
  return {
    windows,
    recipe: { ...recipe, minCycles: MIN_CYCLES, minTotalPercent: MIN_TOTAL_PERCENT },
    minPercent: MIN_PERCENT,
    minSpreadWindows: MIN_SPREAD_WINDOWS,
    lastReadingAt: state.samples.at(-1)?.at ?? null,
    rateLimitedUntil: state.cooldownUntil > Date.now() ? state.cooldownUntil : null,
    error: state.error
  };
};
var route = async (method, urlPath, body) => {
  if (urlPath === "/status") {
    refreshActiveSessions().catch(() => {
      return;
    }).then(() => takeSample()).catch(() => {
      return;
    });
    return statusView();
  }
  if (urlPath === SERVICE_SCHEDULE_PATH) {
    setImmediate(() => {
      refreshActiveSessions().catch(() => {
        return;
      }).then(() => takeSample()).catch(() => {
        return;
      });
    });
    return { ok: true };
  }
  if (urlPath === SESSION_EVENTS_PATH && method === "POST") {
    const request = readSessionEventRequest(body);
    if (!request)
      return null;
    setImmediate(() => {
      recordSession(request.event.session.id).catch((error) => update(async () => {
        state.error = toServiceError(error, "unknown");
      })).then(() => takeSample()).catch(() => {
        return;
      });
    });
    return { ok: true };
  }
  return null;
};
http.createServer((req, res) => {
  if (!token || req.headers.authorization !== `Bearer ${token}`) {
    res.writeHead(401).end();
    return;
  }
  const urlPath = new URL(req.url ?? "/", "http://x").pathname;
  if (urlPath === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
    return;
  }
  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
  });
  req.on("end", () => {
    route(req.method ?? "GET", urlPath, body).then((answer) => {
      if (answer === null && urlPath === SESSION_EVENTS_PATH) {
        res.writeHead(400).end("{}");
        return;
      }
      res.writeHead(answer ? 200 : 404, { "Content-Type": "application/json" }).end(JSON.stringify(answer ?? {}));
    }, () => {
      res.writeHead(500).end("{}");
    });
  });
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), "127.0.0.1");
