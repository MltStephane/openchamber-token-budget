// The "How it's calculated" content: each budget with its margin, the token costs, the last reading.
import type { ProviderView } from '../service/contract.ts';
import { el, line } from './dom.ts';
import { formatClock, formatCount, formatFactor, formatPercent, formatTokens, formatWindowTab, t } from './i18n.ts';

/** A relative error as a whole percent, at least 1. */
export const errorPercent = (relative: number | null) => formatPercent(Math.max(1, Math.round((relative ?? 0) * 100)));

export const drawFacts = (facts: HTMLElement, view: ProviderView | null) => {
  facts.replaceChildren();
  if (!view) return;
  const fact = (term: string, value: string, detail?: string) => {
    const block = el('div', 'fact');
    block.append(line(term, value));
    if (detail) block.append(el('p', '', detail));
    facts.append(block);
  };
  for (const window of view.windows) {
    const e = window.estimate;
    const term = t('details.budget', { window: formatWindowTab(window.windowMs) });
    if (e.budget !== null) {
      const measured = t('details.budget.detail', { percent: e.measuredPercent, count: e.windows });
      if (e.provisional) {
        fact(term, t('details.budget.valueProvisional', { tokens: formatTokens(e.budget) }), `${measured} ${t('details.budget.provisional', { min: view.minSpreadWindows })}`);
      } else {
        fact(term, t('details.budget.value', { tokens: formatTokens(e.budget), error: errorPercent(e.uncertainty) }), measured);
      }
    } else {
      // The first new point only starts the clock: `minPercent` more must follow it.
      fact(term, t('details.budget.pending'), t('details.budget.pendingDetail', { min: view.minPercent + 1 }));
    }
  }

  const r = view.recipe;
  // Weights are per output token; "1 output ≈ N cache reads" reads better than a fraction.
  const per = (weight: number) => (weight > 0 ? formatCount(1 / weight) : '∞');
  const confidence = (value: number) => formatPercent(value * 100);
  const ratio = t('details.weights.ratio', { cacheRead: per(r.weights.cacheRead), cacheWrite: per(r.weights.cacheWrite), input: per(r.weights.input) });
  if (r.source === 'learned') {
    fact(t('details.weights'), t('details.weights.learned', { count: r.cyclesUsed }), [
      ratio,
      t('details.weights.confidence', { cacheRead: confidence(r.confidence.cacheRead), cacheWrite: confidence(r.confidence.cacheWrite), input: confidence(r.confidence.input) }),
      r.cyclesExcluded ? t('details.weights.excluded', { count: r.cyclesExcluded }) : '',
    ].filter(Boolean).join(' '));
  } else {
    fact(t('details.weights'), t('details.weights.prices'), `${ratio} ${t('details.weights.pricesDetail', { min: r.minCycles, count: r.cyclesUsed })}`);
  }

  const models = Object.entries(r.modelFactors);
  if (models.length) fact(t('details.models'), models.map(([m, f]) => `${m} ${formatFactor(f)}`).join(' · '), t('details.models.detail'));
  if (view.lastReadingAt) fact(t('details.reading'), formatClock(view.lastReadingAt), t('details.reading.detail'));
};
