// What both charts share: geometry, grid, tooltip placement, pointer and keyboard handling.
import { svg } from './dom.ts';
import { formatPercent, formatTokens } from './i18n.ts';

export const CHART_HEIGHT = 120;
const PAD = { left: 36, right: 30, top: 6, bottom: 18 };

/** Tokens on the left scale, percent on the right one, over the same plot. */
export type Frame = {
  width: number;
  height: number;
  pad: typeof PAD;
  plotW: number;
  plotH: number;
  tokenMax: number;
  yTokens(value: number): number;
  yPercent(value: number): number;
};

/** The chart's width: the slot's own, or the section's while the slot is not laid out yet. */
export const chartWidth = (slot: HTMLElement, fallback: number) => Math.max(240, slot.clientWidth || fallback);

export const chartFrame = (width: number, height: number, tokenMax: number): Frame => {
  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  return {
    width, height, pad: PAD, plotW, plotH, tokenMax,
    yTokens: (v) => PAD.top + plotH - (v / tokenMax) * plotH,
    yPercent: (v) => PAD.top + plotH - (Math.min(100, v) / 100) * plotH,
  };
};

export const niceMax = (value: number) => {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  // Labels sit on the 0, 1/2 and full lines: each of these maxima halves into a round number.
  const step = [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].find((s) => s * magnitude >= value) ?? 10;
  return step * magnitude;
};

/** Dashed grid lines, a solid base line, tokens labelled on the left and percent on the right. */
export const drawGrid = (chart: SVGElement, frame: Frame) => {
  const { pad, plotW, plotH } = frame;
  for (let i = 0; i <= 4; i += 1) {
    const y = pad.top + (plotH * i) / 4;
    chart.append(svg('line', { x1: pad.left, x2: pad.left + plotW, y1: y, y2: y, stroke: 'var(--oc-border)', opacity: i === 4 ? 1 : 0.5, ...(i === 4 ? {} : { 'stroke-dasharray': '2 3' }) }));
    if (i % 2 === 0) {
      const left = svg('text', { x: pad.left - 6, y: y + 3.5, 'text-anchor': 'end' });
      left.textContent = formatTokens(frame.tokenMax * (1 - i / 4));
      const right = svg('text', { x: pad.left + plotW + 6, y: y + 3.5 });
      right.textContent = formatPercent(100 - i * 25);
      chart.append(left, right);
    }
  }
};

/**
 * Puts the tooltip right of `after` (chart units), or left of `before` when it would overflow,
 * always inside the chart.
 */
export const placeTip = (tip: HTMLElement, chart: SVGElement, frame: Frame, after: number, before: number, gap: number) => {
  const box = chart.getBoundingClientRect();
  const left = (after / frame.width) * box.width;
  const tipWidth = tip.offsetWidth;
  const wanted = left + gap + tipWidth > box.width ? (before / frame.width) * box.width - tipWidth - gap : left + gap;
  tip.style.left = `${Math.min(Math.max(0, wanted), Math.max(0, box.width - tipWidth))}px`;
};

/** The pointer's position in chart units. */
export const chartX = (chart: SVGElement, frame: Frame, clientX: number) => {
  const box = chart.getBoundingClientRect();
  return (clientX - box.left) * (frame.width / box.width);
};

type Navigation = {
  count: number;
  /** The item under the pointer, or -1 for none. */
  indexAt(clientX: number): number;
  show(index: number): void;
  hide(): void;
};

/**
 * Pointer and keyboard: the pointer shows the item under it; once focused, the arrows walk the
 * items, Home and End jump to the ends, Escape closes the tooltip.
 */
export const bindNavigation = (chart: SVGElement, { count, indexAt, show, hide }: Navigation) => {
  let focused = -1;
  const showIndex = (index: number) => { focused = index; show(index); };
  const follow = (event: PointerEvent) => {
    const index = indexAt(event.clientX);
    if (index < 0) hide();
    else showIndex(index);
  };
  chart.addEventListener('pointermove', follow);
  chart.addEventListener('pointerdown', follow);
  chart.addEventListener('pointerleave', () => { if (document.activeElement !== chart) hide(); });
  chart.setAttribute('tabindex', '0');
  chart.addEventListener('focus', () => showIndex(focused < 0 ? count - 1 : focused));
  chart.addEventListener('blur', hide);
  chart.addEventListener('keydown', (event) => {
    const moves: Record<string, number> = { ArrowLeft: focused - 1, ArrowRight: focused + 1, Home: 0, End: count - 1 };
    if (event.key === 'Escape') { hide(); return; }
    if (!(event.key in moves)) return;
    event.preventDefault();
    showIndex(Math.min(count - 1, Math.max(0, moves[event.key]!)));
  });
};
