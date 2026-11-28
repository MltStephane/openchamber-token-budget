import { connectHost } from '@openchamber/sdk';
import { applyHostReady, mountBanner, mountEmpty, mountTabs } from '@openchamber/sdk/ui';
import type { ServiceError, StatusView } from '../service/main.ts';
import type { Timeline, TimelinePoint } from '../service/timeline.ts';
import type { HistoryWindow } from '../service/history.ts';
import {
  formatClock, formatCount, formatDay, formatDuration, formatFactor, formatPercent, formatTokens, formatWhen,
  setLocale, t, type Locale, type MessageKey,
} from './i18n.ts';

type WindowKey = '5h' | '7d';
type Tab = WindowKey | 'history';

const REFRESH_MS = 60_000;
const CHART_HEIGHT = 120;
const SVG_NS = 'http://www.w3.org/2000/svg';
/*
 * Tokens used in the strong neutral, tokens left in a solid grey, the quota in the app's accent.
 * Red marks the one thing worth an alarm: a quota from QUOTA_CRITICAL up. Every series also has its
 * own shape (area or bar, step line, dashed quota), so nothing rests on colour alone.
 */
const COLORS = {
  tokens: 'var(--oc-fg)',
  left: 'var(--oc-muted)',
  // A solid fill, not a see-through one: the muted grey mixed into the background.
  leftFill: 'color-mix(in srgb, var(--oc-muted) 45%, var(--oc-bg, transparent))',
  quota: 'var(--oc-primary)',
  critical: 'var(--oc-error)',
};
const QUOTA_CRITICAL = 90;
type QuotaLevel = 'ok' | 'critical';
const quotaLevel = (percent: number): QuotaLevel => (percent >= QUOTA_CRITICAL ? 'critical' : 'ok');
const LEVEL_COLORS: Record<QuotaLevel, string> = { ok: COLORS.quota, critical: COLORS.critical };
const quotaColor = (percent: number) => LEVEL_COLORS[quotaLevel(percent)];

const host = connectHost();
const root = document.querySelector<HTMLElement>('#root')!;

let view: StatusView | null = null;
/** Why the last load failed, as a message key with its parameters. */
let failure: { key: MessageKey; status?: number } | null = null;
let active: Tab = '5h';
/** The window kind the History tab shows. */
let historyKey: WindowKey = '5h';
let locale: Locale | null = null;

// ---- Helpers ----

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const svg = (tag: string, attrs: Record<string, string | number>) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
};
const errorPercent = (relative: number | null) => formatPercent(Math.max(1, Math.round((relative ?? 0) * 100)));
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

/** A Work Status line: dot, label, muted detail, value on the right. The dots are the chart's legend. */
const line = (label: string, value: string, detail = '', color?: string) => {
  const row = el('div', 'line');
  if (color) {
    const dot = el('i', 'dot');
    dot.style.setProperty('--dot', color);
    row.append(dot);
  }
  row.append(el('span', 'label', label), el('span', 'detail', detail), el('span', 'value', value));
  if (detail) row.title = `${label}: ${value} (${detail})`;
  return row;
};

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
    drawFacts();
    return;
  }
  if (view.error) mounted.push(mountBanner(bannerSlot, { tone: 'warning', title: errorText(view.error) }));
  else if (failure) mounted.push(mountBanner(bannerSlot, { tone: 'warning', title: t('load.stale'), body: failureText() }));

  const tab = active;
  if (tab === 'history') {
    drawHistory(view);
    drawFacts();
    return;
  }
  const { estimate, timeline } = view.windows[tab];
  if (!timeline) {
    mounted.push(mountEmpty(chartSlot, { title: t('empty.title'), body: t('empty.body') }));
    drawFacts();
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

  drawChart(timeline);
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
    view.rateLimitedUntil ? t('note.rateLimited', { time: formatClock(view.rateLimitedUntil) }) : '',
    timeline.partial ? t('note.partial') : '',
  ].filter(Boolean).join(' ');

  drawFacts();
};

const drawFacts = () => {
  facts.replaceChildren();
  if (!view) return;
  const fact = (term: string, value: string, detail?: string) => {
    const block = el('div', 'fact');
    block.append(line(term, value));
    if (detail) block.append(el('p', '', detail));
    facts.append(block);
  };
  for (const key of ['5h', '7d'] as const) {
    const e = view.windows[key].estimate;
    const term = t('details.budget', { window: t(`tab.${key}`) });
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

// ---- Chart ----

const drawChart = (timeline: Timeline) => {
  const width = Math.max(240, chartSlot.clientWidth || root.clientWidth - 24);
  const height = CHART_HEIGHT;
  const pad = { left: 36, right: 30, top: 6, bottom: 18 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const points = timeline.points;
  const tokenMax = niceMax(Math.max(1, timeline.budget ?? 0, ...points.map((p) => p.tokens)));
  const x = (at: number) => pad.left + ((at - timeline.start) / (timeline.resetAt - timeline.start)) * plotW;
  const yTokens = (v: number) => pad.top + plotH - (v / tokenMax) * plotH;
  const yPercent = (v: number) => pad.top + plotH - (Math.min(100, v) / 100) * plotH;

  const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, height, role: 'img', 'aria-label': describe(timeline) });

  for (let i = 0; i <= 4; i += 1) {
    const y = pad.top + (plotH * i) / 4;
    chart.append(svg('line', { x1: pad.left, x2: pad.left + plotW, y1: y, y2: y, stroke: 'var(--oc-border)', opacity: i === 4 ? 1 : 0.5, ...(i === 4 ? {} : { 'stroke-dasharray': '2 3' }) }));
    if (i % 2 === 0) {
      const left = svg('text', { x: pad.left - 6, y: y + 3.5, 'text-anchor': 'end' });
      left.textContent = formatTokens(tokenMax * (1 - i / 4));
      const right = svg('text', { x: pad.left + plotW + 6, y: y + 3.5 });
      right.textContent = formatPercent(100 - i * 25);
      chart.append(left, right);
    }
  }
  const axisLabel = (at: number) => (timeline.key === '5h' ? formatClock(at) : formatDay(at));
  const xLabel = (at: number, anchor: string) => {
    const text = svg('text', { x: x(at), y: height - 4, 'text-anchor': anchor });
    text.textContent = axisLabel(at);
    chart.append(text);
  };
  xLabel(timeline.start, 'start');
  xLabel(timeline.resetAt, 'end');

  // Time left until the reset.
  const nowX = x(timeline.now);
  chart.append(svg('rect', { x: nowX, y: pad.top, width: Math.max(0, pad.left + plotW - nowX), height: plotH, fill: 'var(--oc-muted-surface)', opacity: 0.5 }));
  chart.append(svg('line', { x1: nowX, x2: nowX, y1: pad.top, y2: pad.top + plotH, stroke: 'var(--oc-muted)', 'stroke-dasharray': '2 3' }));

  const path = (values: [number, number][], step = false) => values.map(([px, py], i) => {
    if (i === 0) return `M${px.toFixed(1)},${py.toFixed(1)}`;
    return step ? `H${px.toFixed(1)}V${py.toFixed(1)}` : `L${px.toFixed(1)},${py.toFixed(1)}`;
  }).join('');

  // Projection of the gauge to the reset, at the current pace.
  if (timeline.pace && timeline.pace.percentPerHour > 0.05) {
    const lastPercent = points.at(-1)!.percent;
    const end = timeline.pace.exhaustAt ?? timeline.resetAt;
    chart.append(svg('line', { x1: nowX, y1: yPercent(lastPercent), x2: x(end), y2: yPercent(timeline.pace.exhaustAt ? 100 : timeline.pace.projectedAtReset), stroke: quotaColor(timeline.pace.exhaustAt ? 100 : timeline.pace.projectedAtReset), 'stroke-width': 1, 'stroke-dasharray': '1 3', opacity: 0.9 }));
  }

  const tokenLine: [number, number][] = points.map((p) => [x(p.at), yTokens(p.tokens)]);
  chart.append(svg('path', { d: `${path(tokenLine)}V${pad.top + plotH}H${x(points[0]!.at)}Z`, fill: COLORS.tokens, opacity: 0.06 }));
  chart.append(svg('path', { d: path(tokenLine), fill: 'none', stroke: COLORS.tokens, 'stroke-width': 1.5, 'stroke-linejoin': 'round' }));
  if (timeline.budget !== null) {
    chart.append(svg('path', { d: path(points.map((p) => [x(p.at), yTokens(p.available ?? 0)]), true), fill: 'none', stroke: COLORS.left, 'stroke-width': 1.5 }));
  }
  // The gauge moves in whole points: steps.
  // One dashed run per quota level, so the line turns orange then red as it climbs.
  let run = `M${x(points[0]!.at).toFixed(1)},${yPercent(points[0]!.percent).toFixed(1)}`;
  let runLevel = quotaLevel(points[0]!.percent);
  const endRun = () => chart.append(svg('path', { d: run, fill: 'none', stroke: LEVEL_COLORS[runLevel], 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }));
  for (let i = 1; i < points.length; i += 1) {
    const px = x(points[i]!.at).toFixed(1);
    const level = quotaLevel(points[i]!.percent);
    if (level === runLevel) { run += `H${px}V${yPercent(points[i]!.percent).toFixed(1)}`; continue; }
    run += `H${px}`;
    endRun();
    run = `M${px},${yPercent(points[i - 1]!.percent).toFixed(1)}V${yPercent(points[i]!.percent).toFixed(1)}`;
    runLevel = level;
  }
  endRun();

  const cursor = svg('line', { y1: pad.top, y2: pad.top + plotH, stroke: 'var(--oc-fg)', opacity: 0.3, visibility: 'hidden' });
  chart.append(cursor);
  chartSlot.append(chart);

  const tip = el('div', 'tip');
  chartSlot.append(tip);
  let focused = -1;
  const hide = () => { tip.style.display = 'none'; cursor.setAttribute('visibility', 'hidden'); };
  const showPoint = (point: TimelinePoint) => {
    const box = chart.getBoundingClientRect();
    const px = x(point.at);
    cursor.setAttribute('x1', String(px));
    cursor.setAttribute('x2', String(px));
    cursor.setAttribute('visibility', 'visible');
    tip.replaceChildren(el('b', '', formatWhen(point.at, timeline.now)), tipRow(t('tip.used', { value: formatTokens(point.tokens) }), COLORS.tokens));
    if (point.available !== null) tip.append(tipRow(t('tip.left', { value: formatTokens(point.available) }), COLORS.left));
    tip.append(tipRow(t('tip.quota', { value: formatPercent(point.percent) }), quotaColor(point.percent)));
    tip.style.display = 'block';
    const left = (px / width) * box.width;
    const tipWidth = tip.offsetWidth;
    const wanted = left + 10 + tipWidth > box.width ? left - tipWidth - 10 : left + 10;
    tip.style.left = `${Math.min(Math.max(0, wanted), Math.max(0, box.width - tipWidth))}px`;
  };
  const showAt = (clientX: number) => {
    const box = chart.getBoundingClientRect();
    const at = timeline.start + (((clientX - box.left) * (width / box.width) - pad.left) / plotW) * (timeline.resetAt - timeline.start);
    if (at > timeline.now + (timeline.resetAt - timeline.start) * 0.02) { hide(); return; }
    const point = nearest(points, at);
    focused = points.indexOf(point);
    showPoint(point);
  };
  chart.addEventListener('pointermove', (event) => showAt(event.clientX));
  chart.addEventListener('pointerdown', (event) => showAt(event.clientX));
  chart.addEventListener('pointerleave', () => { if (document.activeElement !== chart) hide(); });

  // Keyboard: arrows walk the readings, Home and End jump to the ends, Escape closes the tooltip.
  chart.setAttribute('tabindex', '0');
  chart.addEventListener('focus', () => { focused = focused < 0 ? points.length - 1 : focused; showPoint(points[focused]!); });
  chart.addEventListener('blur', hide);
  chart.addEventListener('keydown', (event) => {
    const moves: Record<string, number> = { ArrowLeft: focused - 1, ArrowRight: focused + 1, Home: 0, End: points.length - 1 };
    if (event.key === 'Escape') { hide(); return; }
    if (!(event.key in moves)) return;
    event.preventDefault();
    focused = Math.min(points.length - 1, Math.max(0, moves[event.key]!));
    showPoint(points[focused]!);
  });
};

/** A legend mark: a dot for a line's point, a square for a bar, a short line for the quota. */
type Mark = 'dot' | 'square' | 'line';
const dot = (color: string, mark: Mark = 'dot') => {
  // `mark-` prefix: `.line` is already the section's row class.
  const node = el('i', mark === 'dot' ? 'dot' : `dot mark-${mark}`);
  node.style.setProperty('--dot', color);
  return node;
};

const tipRow = (text: string, color: string, mark: Mark = 'dot') => {
  const row = el('div', 'row');
  row.append(dot(color, mark), text);
  return row;
};

/** Remix Icon arrow-right-s-line, the chevron OpenChamber uses for disclosures. */
function chevron() {
  const icon = document.createElementNS(SVG_NS, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('fill', 'currentColor');
  icon.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(SVG_NS, 'path');
  shape.setAttribute('d', 'M13.172 12L8.222 7.05L9.636 5.636L16 12L9.636 18.364L8.222 16.95L13.172 12Z');
  icon.append(shape);
  return icon;
}

const nearest = (points: TimelinePoint[], at: number) => points.reduce((best, p) => (Math.abs(p.at - at) < Math.abs(best.at - at) ? p : best));

const niceMax = (value: number) => {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  // Labels sit on the 0, 1/2 and full lines: each of these maxima halves into a round number.
  const step = [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].find((s) => s * magnitude >= value) ?? 10;
  return step * magnitude;
};

const describe = (timeline: Timeline) => {
  const last = timeline.points.at(-1)!;
  const params = { window: t(`window.${timeline.key}`), used: formatTokens(last.tokens), percent: formatPercent(last.percent) };
  return last.available === null ? t('chart.label', params) : t('chart.labelLeft', { ...params, left: formatTokens(last.available) });
};

// ---- History ----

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
  drawHistoryChart(windows, historyKey);
  notes.textContent = t('history.note');
};

/** One stacked bar per window (used, then left: together the estimated total) and the final quota as a line on the right scale. */
const drawHistoryChart = (windows: HistoryWindow[], key: WindowKey) => {
  const width = Math.max(240, chartSlot.clientWidth || root.clientWidth - 16);
  const height = CHART_HEIGHT + 10;
  const pad = { left: 36, right: 30, top: 6, bottom: 18 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  // At least 6 slots, so a short history keeps narrow bars instead of wide blocks.
  const slots = Math.max(windows.length, 6);
  const slot = plotW / slots;
  const bar = Math.max(4, Math.min(14, slot - 8));
  const tokenMax = niceMax(Math.max(1, ...windows.map((w) => w.used + (w.left ?? 0))));
  const yTokens = (v: number) => pad.top + plotH - (v / tokenMax) * plotH;
  const yPercent = (v: number) => pad.top + plotH - (Math.min(100, v) / 100) * plotH;
  const center = (i: number) => pad.left + i * slot + slot / 2;
  const now = Date.now();

  const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, height, role: 'img', 'aria-label': t('history.label', { count: windows.length }) });
  for (let i = 0; i <= 4; i += 1) {
    const y = pad.top + (plotH * i) / 4;
    chart.append(svg('line', { x1: pad.left, x2: pad.left + plotW, y1: y, y2: y, stroke: 'var(--oc-border)', opacity: i === 4 ? 1 : 0.5, ...(i === 4 ? {} : { 'stroke-dasharray': '2 3' }) }));
    if (i % 2 === 0) {
      const left = svg('text', { x: pad.left - 6, y: y + 3.5, 'text-anchor': 'end' });
      left.textContent = formatTokens(tokenMax * (1 - i / 4));
      const right = svg('text', { x: pad.left + plotW + 6, y: y + 3.5 });
      right.textContent = formatPercent(100 - i * 25);
      chart.append(left, right);
    }
  }

  const highlight = svg('rect', { y: pad.top, height: plotH, width: slot, rx: 3, fill: 'var(--oc-hover)', visibility: 'hidden' });
  chart.append(highlight);
  const block = (x: number, top: number, bottom: number, fill: string) => svg('rect', {
    x, y: top, width: bar, height: Math.max(0, bottom - top), rx: 1.5, fill,
  });
  windows.forEach((w, i) => {
    const x = center(i) - bar / 2;
    const usedTop = yTokens(w.used);
    // Left sits on top of used; a hair of background between them keeps the two parts apart.
    if (w.left !== null && w.left > 0) chart.append(block(x, yTokens(w.used + w.left), usedTop - 1, COLORS.leftFill));
    chart.append(block(x, usedTop, pad.top + plotH, COLORS.tokens));
  });
  // The final quota of each window, joined: one line on the percent scale, red points from QUOTA_CRITICAL.
  const points = windows.map((w, i) => [center(i), yPercent(w.percent)] as const);
  if (points.length > 1) {
    chart.append(svg('polyline', { points: points.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' '), fill: 'none', stroke: COLORS.quota, 'stroke-width': 1.75, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  }
  windows.forEach((w, i) => {
    const critical = quotaLevel(w.percent) === 'critical';
    chart.append(svg('circle', { cx: points[i]![0], cy: points[i]![1], r: critical ? 3 : 2.25, fill: quotaColor(w.percent), stroke: 'var(--oc-bg)', 'stroke-width': 1 }));
  });
  // The first and last windows only: more labels collide in a narrow section, and the tooltip has every date.
  const axisLabel = (at: number) => (key === '5h' ? formatWhen(at, now) : formatDay(at));
  const first = svg('text', { x: pad.left, y: height - 4, 'text-anchor': 'start' });
  first.textContent = axisLabel(windows[0]!.start);
  chart.append(first);
  const lastX = Math.min(pad.left + plotW, center(windows.length - 1) + bar / 2);
  // Room for both labels, or the last one would sit on the first.
  if (windows.length > 1 && lastX - pad.left > 140) {
    const last = svg('text', { x: lastX, y: height - 4, 'text-anchor': 'end' });
    last.textContent = axisLabel(windows.at(-1)!.start);
    chart.append(last);
  }
  chartSlot.append(chart);

  const tip = el('div', 'tip');
  chartSlot.append(tip);
  let focused = -1;
  const hide = () => { tip.style.display = 'none'; highlight.setAttribute('visibility', 'hidden'); };
  const show = (index: number) => {
    const w = windows[index]!;
    focused = index;
    highlight.setAttribute('x', String(pad.left + index * slot));
    highlight.setAttribute('visibility', 'visible');
    const range = t('history.tip.range', { from: formatWhen(w.start, now), to: formatWhen(w.resetAt, now) });
    tip.replaceChildren(el('b', '', w.current ? `${range} · ${t('history.tip.running')}` : range));
    tip.append(tipRow(t(w.partial ? 'history.tip.usedPartial' : 'history.tip.used', { value: formatTokens(w.used) }), COLORS.tokens, 'square'));
    if (w.left !== null) tip.append(tipRow(t('history.tip.left', { value: formatTokens(w.left) }), COLORS.leftFill, 'square'));
    tip.append(tipRow(t('history.tip.quota', { value: formatPercent(w.percent) }), quotaColor(w.percent), 'line'));
    tip.append(el('div', 'tip-sub', w.estimated === null ? t('history.tip.unmeasured') : t('history.tip.estimated', { value: formatTokens(w.estimated) })));
    tip.style.display = 'block';
    const box = chart.getBoundingClientRect();
    const left = ((pad.left + (index + 1) * slot) / width) * box.width;
    const tipWidth = tip.offsetWidth;
    const wanted = left + 6 + tipWidth > box.width ? ((pad.left + index * slot) / width) * box.width - tipWidth - 6 : left + 6;
    tip.style.left = `${Math.min(Math.max(0, wanted), Math.max(0, box.width - tipWidth))}px`;
  };
  const indexAt = (clientX: number) => {
    const box = chart.getBoundingClientRect();
    const index = Math.floor((((clientX - box.left) * (width / box.width)) - pad.left) / slot);
    return index >= 0 && index < windows.length ? index : -1;
  };
  chart.addEventListener('pointermove', (event) => { const i = indexAt(event.clientX); if (i < 0) hide(); else show(i); });
  chart.addEventListener('pointerdown', (event) => { const i = indexAt(event.clientX); if (i >= 0) show(i); });
  chart.addEventListener('pointerleave', () => { if (document.activeElement !== chart) hide(); });
  chart.setAttribute('tabindex', '0');
  chart.addEventListener('focus', () => show(focused < 0 ? windows.length - 1 : focused));
  chart.addEventListener('blur', hide);
  chart.addEventListener('keydown', (event) => {
    const moves: Record<string, number> = { ArrowLeft: focused - 1, ArrowRight: focused + 1, Home: 0, End: windows.length - 1 };
    if (event.key === 'Escape') { hide(); return; }
    if (!(event.key in moves)) return;
    event.preventDefault();
    show(Math.min(windows.length - 1, Math.max(0, moves[event.key]!)));
  });
};

// ---- Data ----

const load = async () => {
  try {
    const answer = await host.serviceRequest({ method: 'GET', path: '/status' });
    if (answer.status !== 200) {
      failure = { key: 'load.status', status: answer.status };
    } else {
      view = JSON.parse(answer.body) as StatusView;
      failure = null;
    }
  } catch {
    failure = { key: 'load.down' };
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
