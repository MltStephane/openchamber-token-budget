// Small DOM builders shared by the section and its charts.

const SVG_NS = 'http://www.w3.org/2000/svg';

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export const svg = (tag: string, attrs: Record<string, string | number>) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
};

/** Remix Icon arrow-right-s-line, the chevron OpenChamber uses for disclosures. */
export const chevron = () => {
  const icon = document.createElementNS(SVG_NS, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('fill', 'currentColor');
  icon.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(SVG_NS, 'path');
  shape.setAttribute('d', 'M13.172 12L8.222 7.05L9.636 5.636L16 12L9.636 18.364L8.222 16.95L13.172 12Z');
  icon.append(shape);
  return icon;
};

/** A Work Status line: dot, label, muted detail, value on the right. The dots are the chart's legend. */
export const line = (label: string, value: string, detail = '', color?: string) => {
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

/** A legend mark: a dot for a line's point, a square for a bar, a short line for the quota. */
export type Mark = 'dot' | 'square' | 'line';
export const dot = (color: string, mark: Mark = 'dot') => {
  // `mark-` prefix: `.line` is already the section's row class.
  const node = el('i', mark === 'dot' ? 'dot' : `dot mark-${mark}`);
  node.style.setProperty('--dot', color);
  return node;
};

export const tipRow = (text: string, color: string, mark: Mark = 'dot') => {
  const row = el('div', 'row');
  row.append(dot(color, mark), text);
  return row;
};
