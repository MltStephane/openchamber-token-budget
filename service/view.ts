// Everything the Work Status page draws, from the kept state. Pure: no I/O.
import type { ProviderView, StatusView, WindowView } from './contract.ts';
import { buildCycles } from './cycles.ts';
import { estimate, MIN_PERCENT, MIN_SPREAD_WINDOWS } from './estimate.ts';
import { buildHistory } from './history.ts';
import { windowKeyOf, type Usage } from './model.ts';
import { PROVIDERS } from './providers/index.ts';
import type { ProviderProfile } from './providers/types.ts';
import { MIN_CYCLES, MIN_TOTAL_PERCENT, learnRecipe } from './recipe.ts';
import type { ProviderState, State } from './state.ts';
import { buildTimeline } from './timeline.ts';

/** The provider's windows, shortest first: those it always has, and those its readings brought. */
const windowsOf = (profile: ProviderProfile, slot: ProviderState): { key: string; windowMs: number }[] => {
  const byKey = new Map<string, number>(profile.knownWindowsMs.map((ms) => [windowKeyOf(ms), ms]));
  for (const sample of slot.samples) for (const [key, window] of Object.entries(sample.windows)) byKey.set(key, window.windowMs);
  return [...byKey].map(([key, windowMs]) => ({ key, windowMs })).sort((a, b) => a.windowMs - b.windowMs);
};

const buildProviderView = (profile: ProviderProfile, slot: ProviderState, allUsages: Usage[], trackedSince: number, now: number): ProviderView => {
  const usages = allUsages.filter((u) => u.provider === profile.id);
  const windows = windowsOf(profile, slot).map(({ key, windowMs }) => ({ key, windowMs, cycles: buildCycles(key, slot.samples, usages, trackedSince) }));
  // The shortest window holds the most windows to learn from.
  const recipe = learnRecipe(windows[0]?.cycles ?? [], profile.priceWeights);
  return {
    id: profile.id,
    windows: windows.map(({ key, windowMs, cycles }): WindowView => {
      const e = estimate(key, cycles, recipe);
      return {
        key,
        windowMs,
        estimate: e,
        timeline: buildTimeline(key, slot.samples, usages, trackedSince, e.budget, now),
        history: buildHistory(key, slot.samples, usages, trackedSince, cycles, now),
      };
    }),
    recipe: { ...recipe, minCycles: MIN_CYCLES, minTotalPercent: MIN_TOTAL_PERCENT },
    minPercent: MIN_PERCENT,
    minSpreadWindows: MIN_SPREAD_WINDOWS,
    lastReadingAt: slot.samples.at(-1)?.at ?? null,
    rateLimitedUntil: slot.cooldownUntil > now ? slot.cooldownUntil : null,
    error: slot.error,
  };
};

/** Listed only while its login is found; then always if it has windows of its own, else once it has a reading. */
const isListed = (profile: ProviderProfile, slot: ProviderState) =>
  slot.error?.code !== profile.missingLoginCode && (profile.knownWindowsMs.length > 0 || slot.samples.length > 0);

/** A provider without a login is left out, past readings included: a subscription the user is not signed in to stays silent. */
export const buildStatusView = (state: State, now: number, providers: readonly ProviderProfile[] = PROVIDERS): StatusView => {
  const usages = Object.values(state.usages);
  return {
    providers: providers
      .filter((profile) => isListed(profile, state.providers[profile.id]))
      .map((profile) => buildProviderView(profile, state.providers[profile.id], usages, state.trackedSince, now)),
    tokensError: state.errors.tokens,
  };
};
