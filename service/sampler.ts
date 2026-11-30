// When to read a provider's quota, and what a reading changes. One sampler per provider: its own
// gap, cooldown and back-off, so a refusal from one never delays another.
import { toServiceError, type ServiceError } from './contract.ts';
import type { Usage } from './model.ts';
import { nextCooldown } from './providers/backoff.ts';
import type { QuotaProvider, UsageReading } from './providers/types.ts';
import type { ProviderState, Store } from './state.ts';

// Ticks are timed by the readings around them: read often while tokens flow. When nothing runs
// the gauge only moves outside OpenChamber, so a reading every half hour is enough. Usage
// endpoints limit how often they answer, and OpenChamber's own cards read them too.
export const ACTIVE_SAMPLE_GAP_MS = 3 * 60 * 1000 - 10_000;
export const IDLE_SAMPLE_GAP_MS = 30 * 60 * 1000;

/** `activity`: the short gap while the provider's tokens move, the long one otherwise. `minimum`: the short gap. */
export type SampleGap = 'activity' | 'minimum';

export const isDue = (slot: ProviderState, usages: Usage[], now: number, gap: SampleGap): boolean => {
  if (now < slot.cooldownUntil) return false;
  const spentSince = gap === 'minimum' || usages.some((u) => u.at > slot.lastSampleAt);
  return now - slot.lastSampleAt >= (spentSince ? ACTIVE_SAMPLE_GAP_MS : IDLE_SAMPLE_GAP_MS);
};

export type Outcome = { reading: UsageReading } | { error: ServiceError };

export const applyOutcome = (slot: ProviderState, outcome: Outcome, at: number) => {
  if ('error' in outcome) {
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

export type Sampler = {
  /** Reads the quota when it is due. Callers arriving while a reading runs share it. Never throws a coded error. */
  sample(gap?: SampleGap): Promise<void>;
};

/** The store is not held during the request, so one slow provider never holds the others back. */
export const createSampler = (provider: QuotaProvider, store: Store, now: () => number = Date.now): Sampler => {
  let running: Promise<void> | null = null;
  const run = async (gap: SampleGap) => {
    const at = now();
    let due = false;
    await store.update((state) => {
      const slot = state.providers[provider.id];
      due = isDue(slot, Object.values(state.usages).filter((u) => u.provider === provider.id), at, gap);
      if (due) slot.lastSampleAt = at;
    });
    if (!due) return;
    let outcome: Outcome;
    try {
      outcome = { reading: await provider.read() };
    } catch (error) {
      // A failed fetch (network, timeout) is the only error left that carries no code.
      outcome = { error: toServiceError(error, 'quotaUnreachable') };
    }
    await store.update((state) => { applyOutcome(state.providers[provider.id], outcome, at); });
  };
  return {
    sample: (gap = 'activity') => {
      running ??= run(gap).finally(() => { running = null; });
      return running;
    },
  };
};
