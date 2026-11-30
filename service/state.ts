// What the service keeps between runs, and the one file it writes.
import fs from 'node:fs/promises';
import path from 'node:path';
import { ERROR_CODES, type ServiceError } from './contract.ts';
import { windowKeyOf, windowMsOfKey, type Sample, type Usage } from './model.ts';
import { PROVIDER_IDS, type ProviderId } from './providers/types.ts';

/** One quota's readings and how its usage endpoint behaves, apart from the others'. */
export type ProviderState = {
  samples: Sample[];
  lastSampleAt: number;
  cooldownUntil: number;
  /** Refusals in a row from the provider's usage endpoint. */
  rateLimited: number;
  error: ServiceError | null;
};

export type State = {
  trackedSince: number;
  /** Token counts of every provider, each tagged with its own. */
  usages: Record<string, Usage>;
  /** One slot per provider, so a refusal or a failure of one never touches another. */
  providers: Record<ProviderId, ProviderState>;
  /** Reading token counts from OpenCode, shared by every provider. */
  errors: { tokens: ServiceError | null };
};

// Learning the recipe needs many 5 h windows.
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;
/** Readings and token counts come in bursts: one write every 2 s at most. */
const SAVE_GAP_MS = 2000;

export const freshProviderState = (): ProviderState => ({ samples: [], lastSampleAt: 0, cooldownUntil: 0, rateLimited: 0, error: null });

const freshState = (now: number): State => ({
  trackedSince: now,
  usages: {},
  providers: Object.fromEntries(PROVIDER_IDS.map((id) => [id, freshProviderState()])) as Record<ProviderId, ProviderState>,
  errors: { tokens: null },
});

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const numberOr = (value: unknown, fallback: number) => (isFiniteNumber(value) ? value : fallback);
const isProviderId = (value: unknown): value is ProviderId => (PROVIDER_IDS as readonly unknown[]).includes(value);

/** Before 2.0 a window had no length: its key (`5h`, `7d`) gave it. */
const toSample = (raw: unknown): Sample | null => {
  if (!isRecord(raw) || !isFiniteNumber(raw.at) || !isRecord(raw.windows)) return null;
  const windows: Sample['windows'] = {};
  for (const [key, window] of Object.entries(raw.windows)) {
    if (!isRecord(window) || !isFiniteNumber(window.percent)) continue;
    if (window.resetAt !== null && !isFiniteNumber(window.resetAt)) continue;
    const windowMs = isFiniteNumber(window.windowMs) && window.windowMs > 0 ? window.windowMs : windowMsOfKey(key);
    if (windowMs === null) continue;
    windows[windowKeyOf(windowMs)] = { percent: window.percent, resetAt: window.resetAt, windowMs };
  }
  return Object.keys(windows).length > 0 ? { at: raw.at, windows } : null;
};

/** Before 2.0 every token count was Claude's. */
const toUsage = (raw: unknown): Usage | null => {
  if (!isRecord(raw)) return null;
  const { at, model, input, output, reasoning, cacheRead, cacheWrite } = raw;
  if (![at, input, output, reasoning, cacheRead, cacheWrite].every(isFiniteNumber)) return null;
  if (model !== undefined && typeof model !== 'string') return null;
  if (raw.provider !== undefined && !isProviderId(raw.provider)) return null;
  return {
    at: at as number,
    provider: isProviderId(raw.provider) ? raw.provider : 'claude',
    ...(model ? { model } : {}),
    input: input as number, output: output as number, reasoning: reasoning as number, cacheRead: cacheRead as number, cacheWrite: cacheWrite as number,
  };
};

const toServiceError = (raw: unknown): ServiceError | null => {
  if (!isRecord(raw) || !(ERROR_CODES as readonly unknown[]).includes(raw.code)) return null;
  return { code: raw.code as ServiceError['code'], ...(isFiniteNumber(raw.status) ? { status: raw.status } : {}) };
};

const toProviderState = (raw: Record<string, unknown>, error: unknown): ProviderState => {
  const slot = freshProviderState();
  slot.lastSampleAt = numberOr(raw.lastSampleAt, 0);
  slot.cooldownUntil = numberOr(raw.cooldownUntil, 0);
  slot.rateLimited = Math.max(0, numberOr(raw.rateLimited, 0));
  if (Array.isArray(raw.samples)) {
    for (const entry of raw.samples) {
      const sample = toSample(entry);
      if (sample) slot.samples.push(sample);
    }
  }
  slot.error = toServiceError(error);
  return slot;
};

/**
 * A saved state as far as it can be trusted: malformed readings and token counts are dropped, the
 * rest is kept. A state from before 2.0 (one quota, at the top level, `errors.quota`) is Claude's.
 * The single `error` of earlier versions (text before 1.4, one slot until 1.9) is ignored, and so
 * are error codes that no longer exist.
 */
export const sanitizeState = (raw: unknown, now = Date.now()): State => {
  const state = freshState(now);
  if (!isRecord(raw)) return state;
  state.trackedSince = numberOr(raw.trackedSince, now);
  if (isRecord(raw.providers)) {
    for (const id of PROVIDER_IDS) {
      const slot = raw.providers[id];
      if (isRecord(slot)) state.providers[id] = toProviderState(slot, slot.error);
    }
  } else {
    state.providers.claude = toProviderState(raw, isRecord(raw.errors) ? raw.errors.quota : null);
  }
  if (isRecord(raw.usages)) {
    for (const [id, entry] of Object.entries(raw.usages)) {
      const usage = toUsage(entry);
      if (usage) state.usages[id] = usage;
    }
  }
  if (isRecord(raw.errors)) state.errors = { tokens: toServiceError(raw.errors.tokens) };
  return state;
};

const isMissing = (error: unknown) => isRecord(error) && error.code === 'ENOENT';

/** Reads the saved state; a file that cannot be read or parsed is kept aside, never overwritten. */
const loadState = async (filePath: string): Promise<State> => {
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (!isMissing(error)) await fs.rename(filePath, `${filePath}.corrupt-${Date.now()}`).catch(() => undefined);
    return freshState(Date.now());
  }
  return sanitizeState(raw);
};

export type Store = {
  state(): State;
  /** Runs state changes one at a time, then prunes old entries and schedules a save. */
  update(change: (state: State) => void | Promise<void>): Promise<void>;
  /** Writes the pending change now. */
  flush(): Promise<void>;
};

export const createStore = async (filePath: string): Promise<Store> => {
  const state = await loadState(filePath);
  let queue: Promise<unknown> = Promise.resolve();
  let dirty = false;
  let lastWriteAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();

  const write = async () => {
    if (!dirty) return;
    dirty = false;
    lastWriteAt = Date.now();
    try {
      await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
      const tmp = `${filePath}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(state));
      await fs.rename(tmp, filePath);
    } catch {
      // Try again with the next change.
      dirty = true;
    }
  };
  const save = () => {
    writing = writing.then(write);
    return writing;
  };
  const scheduleSave = () => {
    dirty = true;
    if (timer) return;
    timer = setTimeout(() => { timer = null; void save(); }, Math.max(0, lastWriteAt + SAVE_GAP_MS - Date.now()));
    // A pending save never keeps the process alive: `beforeExit` flushes it.
    timer.unref();
  };

  return {
    state: () => state,
    update: (change) => {
      const run = queue.then(async () => {
        await change(state);
        const cutoff = Date.now() - KEEP_MS;
        for (const slot of Object.values(state.providers)) slot.samples = slot.samples.filter((s) => s.at >= cutoff);
        for (const [id, u] of Object.entries(state.usages)) if (u.at < cutoff) delete state.usages[id];
        scheduleSave();
      });
      queue = run.catch(() => undefined);
      return run;
    },
    flush: () => {
      if (timer) { clearTimeout(timer); timer = null; }
      return save();
    },
  };
};
