// Past windows: one stacked bar each (used, then left: together the estimated total) and the final quota as a line.
import type { HistoryWindow } from '../service/history.ts';
import type { WindowKey } from '../service/model.ts';
import { CHART_HEIGHT, bindNavigation, chartFrame, chartX, drawGrid, niceMax, placeTip } from './chart-kit.ts';
import { el, svg, tipRow } from './dom.ts';
import { formatDay, formatPercent, formatTokens, formatWhen, t } from './i18n.ts';
import { COLORS, quotaColor, quotaLevel } from './palette.ts';

export const drawHistoryChart = (slot: HTMLElement, width: number, windows: HistoryWindow[], key: WindowKey) => {
  const frame = chartFrame(width, CHART_HEIGHT + 10, niceMax(Math.max(1, ...windows.map((w) => w.used + (w.left ?? 0)))));
  const { height, pad, plotW, plotH, yTokens, yPercent } = frame;
  // At least 6 slots, so a short history keeps narrow bars instead of wide blocks.
  const slots = Math.max(windows.length, 6);
  const step = plotW / slots;
  const bar = Math.max(4, Math.min(14, step - 8));
  const center = (i: number) => pad.left + i * step + step / 2;
  const now = Date.now();

  const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, height, role: 'img', 'aria-label': t('history.label', { count: windows.length }) });
  drawGrid(chart, frame);

  const highlight = svg('rect', { y: pad.top, height: plotH, width: step, rx: 3, fill: 'var(--oc-hover)', visibility: 'hidden' });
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
  slot.append(chart);

  const tip = el('div', 'tip');
  slot.append(tip);
  const hide = () => { tip.style.display = 'none'; highlight.setAttribute('visibility', 'hidden'); };
  const show = (index: number) => {
    const w = windows[index]!;
    highlight.setAttribute('x', String(pad.left + index * step));
    highlight.setAttribute('visibility', 'visible');
    const range = t('history.tip.range', { from: formatWhen(w.start, now), to: formatWhen(w.resetAt, now) });
    tip.replaceChildren(el('b', '', w.current ? `${range} · ${t('history.tip.running')}` : range));
    tip.append(tipRow(t(w.partial ? 'history.tip.usedPartial' : 'history.tip.used', { value: formatTokens(w.used) }), COLORS.tokens, 'square'));
    if (w.left !== null) tip.append(tipRow(t('history.tip.left', { value: formatTokens(w.left) }), COLORS.leftFill, 'square'));
    tip.append(tipRow(t('history.tip.quota', { value: formatPercent(w.percent) }), quotaColor(w.percent), 'line'));
    tip.append(el('div', 'tip-sub', w.estimated === null ? t('history.tip.unmeasured') : t('history.tip.estimated', { value: formatTokens(w.estimated) })));
    tip.style.display = 'block';
    placeTip(tip, chart, frame, pad.left + (index + 1) * step, pad.left + index * step, 6);
  };
  const indexAt = (clientX: number) => {
    const index = Math.floor((chartX(chart, frame, clientX) - pad.left) / step);
    return index >= 0 && index < windows.length ? index : -1;
  };
  bindNavigation(chart, { count: windows.length, indexAt, show, hide });
};
