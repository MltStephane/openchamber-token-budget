/*
 * Tokens used in the strong neutral, tokens left in a solid grey, the quota in the app's accent.
 * Red marks the one thing worth an alarm: a quota from QUOTA_CRITICAL up. Every series also has its
 * own shape (area or bar, step line, dashed quota), so nothing rests on colour alone.
 */
export const COLORS = {
  tokens: 'var(--oc-fg)',
  left: 'var(--oc-muted)',
  // A solid fill, not a see-through one: the muted grey mixed into the background.
  leftFill: 'color-mix(in srgb, var(--oc-muted) 45%, var(--oc-bg, transparent))',
  quota: 'var(--oc-primary)',
  critical: 'var(--oc-error)',
};
export const QUOTA_CRITICAL = 90;
export type QuotaLevel = 'ok' | 'critical';
export const quotaLevel = (percent: number): QuotaLevel => (percent >= QUOTA_CRITICAL ? 'critical' : 'ok');
export const LEVEL_COLORS: Record<QuotaLevel, string> = { ok: COLORS.quota, critical: COLORS.critical };
export const quotaColor = (percent: number) => LEVEL_COLORS[quotaLevel(percent)];
