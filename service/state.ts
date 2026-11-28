// What the service keeps between runs, and the one file it writes.
import fs from 'node:fs/promises';
import path from 'node:path';
import { ERROR_CODES, type ServiceError } from './contract.ts';
import { WINDOW_KEYS, type Sample, type Usage } from './model.ts';

export type State = {
  trackedSince: number;
  samples: Sample[];
  usages: Record<string, Usage>;
  lastSampleAt: number;
  cooldownUntil: number;
  /** Refusals in a row from Anthropic's usage endpoint. */
  rateLimited: number;
  /** One slot per source, so a success of one never hides a failure of the other. */
  errors: { quota: ServiceError | null; tokens: ServiceError | null };
};

// Learning the recipe needs many 5 h windows.
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;
/** Readings and token counts come in bursts: one write every 2 s at most. */
const SAVE_GAP_MS = 2000;

const freshState = (now: number): State => ({
  trackedSince: now, samples: [], usages: {}, lastSampleAt: 0, cooldownUntil: 0, rateLimited: 0, errors: { quota: null, tokens: null },
});

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const numberOr = (value: unknown, fallback: number) => (isFiniteNumber(value) ? value : fallback);

const toSample = (raw: unknown): Sample | null => {
  if (!isRecord(raw) || !isFiniteNumber(raw.at) || !isRecord(raw.windows)) return null;
  const windows: Sample['windows'] = {};
  for (const key of WINDOW_KEYS) {
    const window = raw.windows[key];
    if (!isRecord(window) || !isFiniteNumber(window.percent)) continue;
    if (window.resetAt !== null && !isFiniteNumber(window.resetAt)) continue;
    windows[key] = { percent: window.percent, resetAt: window.resetAt };
  }
  return Object.keys(windows).length > 0 ? { at: raw.at, windows } : null;
};

const toUsage = (raw: unknown): Usage | null => {
  if (!isRecord(raw)) return null;
  const { at, model, input, output, reasoning, cacheRead, cacheWrite } = raw;
  if (![at, input, output, reasoning, cacheRead, cacheWrite].every(isFiniteNumber)) return null;
  if (model !== undefined && typeof model !== 'string') return null;
  return {
    at: at as number,
    ...(model ? { model } : {}),
    input: input as number, output: output as number, reasoning: reasoning as number, cacheRead: cacheRead as number, cacheWrite: cacheWrite as number,
  };
};

const toServiceError = (raw: unknown): ServiceError | null => {
  if (!isRecord(raw) || !(ERROR_CODES as readonly unknown[]).includes(raw.code)) return null;
  return { code: raw.code as ServiceError['code'], ...(isFiniteNumber(raw.status) ? { status: raw.status } : {}) };
};

/**
 * A saved state as far as it can be trusted: malformed readings and token counts are dropped, the
 * rest is kept. The single `error` of earlier versions (text before 1.4, one slot until 1.9) is ignored.
 */
export const sanitizeState = (raw: unknown, now = Date.now()): State => {
  const state = freshState(now);
  if (!isRecord(raw)) return state;
  state.trackedSince = numberOr(raw.trackedSince, now);
  state.lastSampleAt = numberOr(raw.lastSampleAt, 0);
  state.cooldownUntil = numberOr(raw.cooldownUntil, 0);
  state.rateLimited = Math.max(0, numberOr(raw.rateLimited, 0));
  if (Array.isArray(raw.samples)) {
    for (const entry of raw.samples) {
      const sample = toSample(entry);
      if (sample) state.samples.push(sample);
    }
  }
  if (isRecord(raw.usages)) {
    for (const [id, entry] of Object.entries(raw.usages)) {
      const usage = toUsage(entry);
      if (usage) state.usages[id] = usage;
    }
  }
  if (isRecord(raw.errors)) state.errors = { quota: toServiceError(raw.errors.quota), tokens: toServiceError(raw.errors.tokens) };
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
        state.samples = state.samples.filter((s) => s.at >= cutoff);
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
