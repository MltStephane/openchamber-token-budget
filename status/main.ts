import { connectHost } from '@openchamber/sdk';
import { applyHostReady, mountBanner, mountEmpty, mountTabs } from '@openchamber/sdk/ui';
import type { ProviderView, ServiceError, StatusView, WindowView } from '../service/contract.ts';
import type { WindowKey } from '../service/model.ts';
import { PROVIDER_IDS, type ProviderId } from '../service/providers/types.ts';
import { chartWidth } from './chart-kit.ts';
import { chevron, dot, el, line } from './dom.ts';
import { drawFacts, errorPercent } from './facts.ts';
import { drawHistoryChart } from './history-chart.ts';
import { formatClock, formatDuration, formatPercent, formatTokens, formatWhen, formatWindowTab, setLocale, t, type Locale, type MessageKey } from './i18n.ts';
import { COLORS, quotaColor } from './palette.ts';
import { drawTimelineChart } from './timeline-chart.ts';

const HISTORY_TAB = 'history';
type Tab = WindowKey | typeof HISTORY_TAB;
/** Why the last load failed, as a message key with its parameters. */
type Failure = { key: MessageKey; status?: number };

const REFRESH_MS = 60_000;

const host = connectHost();
const root = document.querySelector<HTMLElement>('#root')!;

let view: StatusView | null = null;
let failure: Failure | null = null;
/** Kept across redraws; the first provider stands in when it is gone. */
let selectedProvider: ProviderId | null = null;
/** A window key of the selected provider, or History. */
let active: Tab = '';
/** The window kind the History tab shows. */
let historyKey: WindowKey = '';
let locale: Locale | null = null;

const providerName = (id: ProviderId) => t(`provider.${id}`);
const errorText = (error: ServiceError, provider: ProviderId | null) =>
  t(`error.${error.code}` as MessageKey, { status: error.status ?? '', provider: provider ? providerName(provider) : '' });
const failureText = () => (failure ? t(failure.key, { status: failure.status ?? '' }) : '');

// ---- Layout ----

/** Claude, Codex: shown only when more than one provider has data. */
const providerSlot = el('div', 'providers');
const bannerSlot = el('div', 'banner');
const head = el('div', 'head');
const tabsSlot = el('div');
const resetText = el('span', 'reset');
/** The History tab's picker over the provider's windows, on the tabs' line. */
const pickerSlot = el('div');
head.append(tabsSlot, resetText, pickerSlot);
const kpis = el('div');
const chartSlot = el('div', 'chart');
const pace = el('p', 'note');
const notes = el('p', 'note');
const details = el('details');
const summary = el('summary');
const summaryText = el('span');
summary.append(chevron(), summaryText);
const facts = el('div');
const scope = el('p', 'scope');
details.append(summary, facts, scope);
root.append(providerSlot, bannerSlot, head, kpis, chartSlot, pace, notes, details);

type Tabs = ReturnType<typeof mountTabs>;
/** Mounts the tabs once, then only updates them: their items change with the provider and the language. */
const syncTabs = (tabs: Tabs | null, slot: HTMLElement, items: { id: string; label: string }[], activeId: string, onChange: (id: string) => void): Tabs | null => {
  if (items.length === 0) {
    tabs?.dispose();
    return null;
  }
  if (tabs) {
    tabs.update({ items, activeId });
    return tabs;
  }
  return mountTabs(slot, { items, activeId, onChange });
};

let providerTabs: Tabs | null = null;
let windowTabs: Tabs | null = null;

const onProviderChange = (next: string) => {
  selectedProvider = next as ProviderId;
  draw();
};
const onWindowChange = (next: string) => {
  active = next;
  draw();
};

/** The selected provider, its tab and its History window kept valid when the data changes. */
const selectProvider = (current: StatusView): ProviderView | null => {
  const provider = current.providers.find((p) => p.id === selectedProvider) ?? current.providers[0] ?? null;
  if (!provider) return null;
  selectedProvider = provider.id;
  const keys = provider.windows.map((w) => w.key);
  if (active !== HISTORY_TAB && !keys.includes(active)) active = keys[0] ?? HISTORY_TAB;
  if (!keys.includes(historyKey)) historyKey = keys[0] ?? '';
  return provider;
};

const windowItems = (provider: ProviderView) => provider.windows.map((w) => ({ id: w.key, label: formatWindowTab(w.windowMs) }));

const drawTabs = (current: StatusView | null, provider: ProviderView | null) => {
  const providers = current && current.providers.length > 1 ? current.providers : [];
  providerTabs = syncTabs(providerTabs, providerSlot, providers.map((p) => ({ id: p.id, label: providerName(p.id) })), provider?.id ?? '', onProviderChange);
  const windows = provider ? [...windowItems(provider), { id: HISTORY_TAB, label: t('tab.history') }] : [];
  windowTabs = syncTabs(windowTabs, tabsSlot, windows, active, onWindowChange);
};

// ---- Drawing ----

let mounted: { dispose(): void }[] = [];

const draw = () => {
  // The section redraws every minute: give keyboard focus back to the new chart.
  const chartHadFocus = chartSlot.contains(document.activeElement);
  for (const m of mounted) m.dispose();
  mounted = [];
  for (const node of [bannerSlot, kpis, chartSlot, pickerSlot]) node.replaceChildren();
  for (const node of [pace, notes, resetText]) node.textContent = '';
  summaryText.textContent = t('details.summary');
  const provider = view ? selectProvider(view) : null;
  drawTabs(view, provider);
  scope.textContent = provider ? t(`details.scope.${provider.id}`) : '';

  if (!view || !provider) {
    if (failure) mounted.push(mountEmpty(chartSlot, { title: t('load.title'), body: failureText(), action: { label: t('common.retry'), onClick: () => { void load(); } } }));
    else if (view) mounted.push(mountEmpty(chartSlot, { title: t('none.title'), body: t('none.body') }));
    drawFacts(facts, null);
    return;
  }
  // The quota is the section's subject: its failure comes first.
  if (provider.error) mounted.push(mountBanner(bannerSlot, { tone: 'warning', title: errorText(provider.error, provider.id) }));
  else if (view.tokensError) mounted.push(mountBanner(bannerSlot, { tone: 'warning', title: errorText(view.tokensError, null) }));
  else if (failure) mounted.push(mountBanner(bannerSlot, { tone: 'warning', title: t('load.stale'), body: failureText() }));

  const shown = provider.windows.find((w) => w.key === active);
  if (shown) drawWindow(provider, shown, chartHadFocus);
  else drawHistory(provider);
  drawFacts(facts, provider);
};

const drawWindow = (current: ProviderView, window: WindowView, chartHadFocus: boolean) => {
  const { estimate, timeline } = window;
  if (!timeline) {
    mounted.push(mountEmpty(chartSlot, { title: t('empty.title'), body: t('empty.body') }));
    return;
  }

  const now = timeline.now;
  const last = timeline.points.at(-1)!;
  resetText.textContent = t('reset', { time: formatWhen(timeline.resetAt, now), duration: formatDuration(timeline.resetAt - now) });

  kpis.append(
    line(t('kpi.used'), t('kpi.used.value', { tokens: formatTokens(last.tokens) }), timeline.partial ? t('kpi.used.partial') : '', COLORS.tokens),
    last.available === null
      ? line(t('kpi.left'), t('kpi.left.pending'), '', COLORS.left)
      : line(t('kpi.left'), t('kpi.left.value', { tokens: formatTokens(last.available) }),
        estimate.provisional
          ? t('kpi.left.subProvisional', { budget: formatTokens(estimate.budget!) })
          : t('kpi.left.sub', { budget: formatTokens(estimate.budget!), error: errorPercent(estimate.uncertainty) }), COLORS.left),
    line(t('kpi.quota'), formatPercent(last.percent),
      timeline.pace ? t('kpi.quota.sub', { percent: formatPercent(timeline.pace.projectedAtReset) }) : '', quotaColor(last.percent)),
  );

  drawTimelineChart(chartSlot, chartWidth(chartSlot, root.clientWidth - 24), timeline);
  if (chartHadFocus) chartSlot.querySelector('svg')?.focus();

  const p = timeline.pace;
  if (p) {
    if (p.exhaustAt !== null) {
      pace.dataset.tone = 'warning';
      pace.textContent = t('pace.runsOut', { time: formatWhen(p.exhaustAt, now), duration: formatDuration(timeline.resetAt - p.exhaustAt) });
    } else {
      delete pace.dataset.tone;
      pace.textContent = p.percentPerHour < 0.05
        ? t('pace.idle', { duration: formatDuration(p.lookback) })
        : t('pace.rate', { rate: formatPercent(p.percentPerHour, 1) });
    }
  }
  notes.textContent = [
    current.rateLimitedUntil ? t('note.rateLimited', { provider: providerName(current.id), time: formatClock(current.rateLimitedUntil) }) : '',
    timeline.partial ? t('note.partial') : '',
  ].filter(Boolean).join(' ');
};

const drawHistory = (current: ProviderView) => {
  if (current.windows.length > 1) {
    mounted.push(mountTabs(pickerSlot, {
      items: windowItems(current),
      activeId: historyKey,
      onChange: (next) => { historyKey = next; draw(); },
    }));
  }
  const shown = current.windows.find((w) => w.key === historyKey);
  const windows = shown?.history ?? [];
  if (!shown || windows.length === 0) {
    mounted.push(mountEmpty(chartSlot, { title: t('history.empty.title'), body: t('history.empty.body') }));
    return;
  }
  const legend = el('div', 'legend');
  const item = (label: string, ...dots: HTMLElement[]) => {
    const span = el('span');
    span.append(...dots, label);
    legend.append(span);
  };
  item(t('history.used'), dot(COLORS.tokens, 'square'));
  item(t('history.left'), dot(COLORS.leftFill, 'square'));
  item(t('history.quota'), dot(COLORS.quota, 'line'));
  kpis.append(legend);
  drawHistoryChart(chartSlot, chartWidth(chartSlot, root.clientWidth - 16), windows, shown.windowMs);
  notes.textContent = t('history.note');
};

// ---- Data ----

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isWindowView = (window: unknown) => isObject(window) && typeof window.key === 'string' && typeof window.windowMs === 'number'
  && isObject(window.estimate) && Array.isArray(window.history) && (window.timeline === null || isObject(window.timeline));
const isProviderView = (provider: unknown) => {
  if (!isObject(provider) || !(PROVIDER_IDS as readonly unknown[]).includes(provider.id) || !Array.isArray(provider.windows) || !isObject(provider.recipe)) return false;
  const { recipe } = provider;
  return isObject(recipe.weights) && isObject(recipe.confidence) && isObject(recipe.modelFactors) && provider.windows.every(isWindowView);
};
/** Enough of the shape to draw without throwing: a service from another version answers otherwise. */
const isStatusView = (value: unknown): value is StatusView =>
  isObject(value) && Array.isArray(value.providers) && value.providers.every(isProviderView) && (value.tokensError === null || isObject(value.tokensError));
const parseView = (body: string): StatusView | null => {
  try {
    const parsed: unknown = JSON.parse(body);
    return isStatusView(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

let requests = 0;
let applied = 0;
const load = async () => {
  const request = ++requests;
  let next: { view: StatusView } | { failure: Failure };
  try {
    const answer = await host.serviceRequest({ method: 'GET', path: '/status' });
    const parsed = answer.status === 200 ? parseView(answer.body) : null;
    next = parsed ? { view: parsed } : { failure: { key: 'load.status', status: answer.status } };
  } catch {
    next = { failure: { key: 'load.down' } };
  }
  // A slow answer to an older request must not replace a newer one.
  if (request < applied) return;
  applied = request;
  if ('view' in next) {
    view = next.view;
    failure = null;
  } else {
    failure = next.failure;
  }
  draw();
};

let started = false;
host.onReady((context) => {
  applyHostReady(context, document.documentElement);
  const next = setLocale(context.locale);
  if (next !== locale) {
    locale = next;
    document.documentElement.lang = next;
  }
  if (started) { draw(); return; }
  started = true;
  draw();
  void load();
  // The frame only runs while the section is open, so this stops with it.
  setInterval(() => { void load(); }, REFRESH_MS);
});

let lastWidth = 0;
new ResizeObserver(() => {
  void host.setHeight(Math.ceil(root.getBoundingClientRect().height));
  const width = root.clientWidth;
  if (view && Math.abs(width - lastWidth) > 4) { lastWidth = width; draw(); }
}).observe(root);
