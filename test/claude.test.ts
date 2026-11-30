import { describe, expect, test } from 'bun:test';
import { nextCooldown } from '../service/providers/backoff.ts';
import { parseUsage } from '../service/providers/claude.ts';

const MIN = 60_000;
const H = 3600_000;

describe('parseUsage', () => {
  test('reads the `limits` array, ISO resets', () => {
    const payload = { limits: [
      { kind: 'session', percent: 34, resets_at: '2026-11-28T12:00:00Z' },
      { kind: 'weekly_all', percent: '12', resets_at: '2026-12-01T00:00:00Z' },
      { kind: 'weekly_opus', percent: 80, resets_at: '2026-12-01T00:00:00Z' },
    ] };
    expect(parseUsage(payload)).toEqual({
      '5h': { percent: 34, resetAt: Date.parse('2026-11-28T12:00:00Z'), windowMs: 5 * H },
      '7d': { percent: 12, resetAt: Date.parse('2026-12-01T00:00:00Z'), windowMs: 7 * 24 * H },
    });
  });

  test('falls back to the legacy `five_hour` / `seven_day` shape, epoch-second resets', () => {
    const payload = { five_hour: { utilization: 5, resets_at: 1_795_000_000 }, seven_day: { utilization: 40, resets_at: null } };
    expect(parseUsage(payload)).toEqual({
      '5h': { percent: 5, resetAt: 1_795_000_000_000, windowMs: 5 * H },
      '7d': { percent: 40, resetAt: null, windowMs: 7 * 24 * H },
    });
  });

  test('an unreadable payload gives nothing', () => {
    expect(parseUsage(null)).toEqual({});
    expect(parseUsage('nope')).toEqual({});
    expect(parseUsage({ limits: [{ kind: 'session', percent: 'high' }] })).toEqual({});
  });
});

describe('nextCooldown', () => {
  test('5 minutes, doubling per refusal in a row, capped at an hour', () => {
    expect(nextCooldown(0, null)).toBe(5 * MIN);
    expect(nextCooldown(1, null)).toBe(10 * MIN);
    expect(nextCooldown(3, null)).toBe(40 * MIN);
    expect(nextCooldown(4, null)).toBe(60 * MIN);
    expect(nextCooldown(10, null)).toBe(60 * MIN);
  });

  test('honours a longer retry-after, up to the cap', () => {
    expect(nextCooldown(0, '900')).toBe(15 * MIN);
    expect(nextCooldown(0, '7200')).toBe(60 * MIN);
    expect(nextCooldown(2, '60')).toBe(20 * MIN);
  });

  test('ignores `0` and garbage', () => {
    expect(nextCooldown(0, '0')).toBe(5 * MIN);
    expect(nextCooldown(0, 'soon')).toBe(5 * MIN);
    expect(nextCooldown(0, 'Wed, 21 Oct 2015 07:28:00 GMT')).toBe(5 * MIN);
  });
});
