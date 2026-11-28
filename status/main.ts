import { connectHost } from '@openchamber/sdk';
import { applyHostReady, mountBanner, mountEmpty, mountTabs } from '@openchamber/sdk/ui';
import type { ServiceError, StatusView } from '../service/contract.ts';
import type { WindowKey } from '../service/model.ts';
import { chartWidth } from './chart-kit.ts';
import { chevron, dot, el, line } from './dom.ts';
import { drawFacts, errorPercent } from './facts.ts';
import { drawHistoryChart } from './history-chart.ts';
import { formatClock, formatDuration, formatPercent, formatTokens, formatWhen, setLocale, t, type Locale, type MessageKey } from './i18n.ts';
import { COLORS, quotaColor } from './palette.ts';
import { drawTimelineChart } from './timeline-chart.ts';

type Tab = WindowKey | 'history';
/** Why the last load failed, as a message key with its parameters. */
type Failure = { key: MessageKey; status?: number };

const REFRESH_MS = 60_000;

const host = connectHost();
const root = document.querySelector<HTMLElement>('#root')!;

let view: StatusView | null = null;
let failure: Failure | null = null;
let active: Tab = '5h';
/** The window kind the History tab shows. */
let historyKey: WindowKey = '5h';
let locale: Locale | null = null;

const errorText = (error: ServiceError) => t(`error.${error.code}` as MessageKey, { status: error.status ?? '' });
const failureText = () => (failure ? t(failure.key, { status: failure.status ?? '' }) : '');

// ---- Layout ----

const bannerSlot = el('div', 'banner');
const head = el('div', 'head');
const tabsSlot = el('div');
const resetText = el('span', 'reset');
/** The History tab's 5h / 7d picker, on the tabs' line. */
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
root.append(bannerSlot, head, kpis, chartSlot, pace, notes, details);

let tabs: ReturnType<typeof mountTabs> | null = null;
const mountWindowTabs = () => {
  tabs?.dispose();
  tabs = mountTabs(tabsSlot, {
    items: [{ id: '5h', label: t('tab.5h') }, { id: '7d', label: t('tab.7d') }, { id: 'history', label: t('tab.history') }],
    activeId: active,
    onChange: (next) => {
      active = next as Tab;
      tabs?.update({ activeId: active });
      draw();
    },
  });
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
  scope.textContent = t('details.scope');

  if (!view) {
    if (failure) mounted.push(mountEmpty(chartSlot, { title: t('load.title'), body: failureText(), action: { label: t('common.retry'), onClick: () => { void load(); } } }));
    drawFacts(facts, view);
    return;
  }
  if (view.error) mounted.push(mountBanner(bannerSlot, { tone: 'warning', title: errorText(view.error) }));
  else if (failure) mounted.push(mountBanner(bannerSlot, { tone: 'warning', title: t('load.stale'), body: failureText() }));

  if (active === 'history') drawHistory(view);
  else drawWindow(view, active, chartHadFocus);
  drawFacts(facts, view);
};

const drawWindow = (current: StatusView, key: WindowKey, chartHadFocus: boolean) => {
  const { estimate, timeline } = current.windows[key];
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
    current.rateLimitedUntil ? t('note.rateLimited', { time: formatClock(current.rateLimitedUntil) }) : '',
    timeline.partial ? t('note.partial') : '',
  ].filter(Boolean).join(' ');
};

const drawHistory = (current: StatusView) => {
  mounted.push(mountTabs(pickerSlot, {
    items: [{ id: '5h', label: t('tab.5h') }, { id: '7d', label: t('tab.7d') }],
    activeId: historyKey,
    onChange: (next) => { historyKey = next as WindowKey; draw(); },
  }));
  const windows = current.windows[historyKey].history;
  if (windows.length === 0) {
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
  drawHistoryChart(chartSlot, chartWidth(chartSlot, root.clientWidth - 16), windows, historyKey);
  notes.textContent = t('history.note');
};

// ---- Data ----

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
/** Enough of the shape to draw without throwing: a service from another version answers otherwise. */
const isStatusView = (value: unknown): value is StatusView => {
  if (!isObject(value) || !isObject(value.windows) || !isObject(value.recipe)) return false;
  const { recipe } = value;
  if (!isObject(recipe.weights) || !isObject(recipe.confidence) || !isObject(recipe.modelFactors)) return false;
  return (['5h', '7d'] as const).every((key) => {
    const window = (value.windows as Record<string, unknown>)[key];
    return isObject(window) && isObject(window.estimate) && Array.isArray(window.history) && (window.timeline === null || isObject(window.timeline));
  });
};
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
    mountWindowTabs();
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
