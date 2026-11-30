// The current window from its last reset to the next: tokens used, tokens left, the quota and where it heads.
import type { Timeline, TimelinePoint } from '../service/timeline.ts';
import { CHART_HEIGHT, bindNavigation, chartFrame, chartX, drawGrid, niceMax, placeTip } from './chart-kit.ts';
import { el, svg, tipRow } from './dom.ts';
import { DAY_MS } from '../service/model.ts';
import { formatClock, formatDay, formatPercent, formatTokens, formatWhen, formatWindowName, t } from './i18n.ts';
import { COLORS, LEVEL_COLORS, quotaColor, quotaLevel } from './palette.ts';

const nearest = (points: TimelinePoint[], at: number) => points.reduce((best, p) => (Math.abs(p.at - at) < Math.abs(best.at - at) ? p : best));

const describe = (timeline: Timeline) => {
  const last = timeline.points.at(-1)!;
  const params = { window: formatWindowName(timeline.windowMs), used: formatTokens(last.tokens), percent: formatPercent(last.percent) };
  return last.available === null ? t('chart.label', params) : t('chart.labelLeft', { ...params, left: formatTokens(last.available) });
};

export const drawTimelineChart = (slot: HTMLElement, width: number, timeline: Timeline) => {
  const points = timeline.points;
  const frame = chartFrame(width, CHART_HEIGHT, niceMax(Math.max(1, timeline.budget ?? 0, ...points.map((p) => p.tokens))));
  const { height, pad, plotW, plotH, yTokens, yPercent } = frame;
  const x = (at: number) => pad.left + ((at - timeline.start) / (timeline.resetAt - timeline.start)) * plotW;

  const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, height, role: 'img', 'aria-label': describe(timeline) });
  drawGrid(chart, frame);
  const axisLabel = (at: number) => (timeline.windowMs < DAY_MS ? formatClock(at) : formatDay(at));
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
  // One dashed run per quota level, so the line turns red as it climbs.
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
  slot.append(chart);

  const tip = el('div', 'tip');
  slot.append(tip);
  const hide = () => { tip.style.display = 'none'; cursor.setAttribute('visibility', 'hidden'); };
  const show = (index: number) => {
    const point = points[index]!;
    const px = x(point.at);
    cursor.setAttribute('x1', String(px));
    cursor.setAttribute('x2', String(px));
    cursor.setAttribute('visibility', 'visible');
    tip.replaceChildren(el('b', '', formatWhen(point.at, timeline.now)), tipRow(t('tip.used', { value: formatTokens(point.tokens) }), COLORS.tokens));
    if (point.available !== null) tip.append(tipRow(t('tip.left', { value: formatTokens(point.available) }), COLORS.left));
    tip.append(tipRow(t('tip.quota', { value: formatPercent(point.percent) }), quotaColor(point.percent)));
    tip.style.display = 'block';
    placeTip(tip, chart, frame, px, px, 10);
  };
  const indexAt = (clientX: number) => {
    const at = timeline.start + ((chartX(chart, frame, clientX) - pad.left) / plotW) * (timeline.resetAt - timeline.start);
    // Nothing to show in the future, past a small margin around now.
    if (at > timeline.now + (timeline.resetAt - timeline.start) * 0.02) return -1;
    return points.indexOf(nearest(points, at));
  };
  bindNavigation(chart, { count: points.length, indexAt, show, hide });
};
