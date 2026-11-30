import { afterEach, describe, expect, test } from 'bun:test';
import { DICTIONARIES, formatDay, formatDuration, formatPercent, formatTokens, formatWindowName, formatWindowTab, resolveLocale, setLocale, t } from '../status/i18n.ts';

const H = 3_600_000;

const shape = (dictionary: Record<string, string | object>) =>
  Object.entries(dictionary).map(([key, entry]) => [key, typeof entry === 'string' ? 'string' : Object.keys(entry).sort()]).sort();
const placeholders = (dictionary: Record<string, string | object>) =>
  Object.fromEntries(Object.entries(dictionary).map(([key, entry]) => [key, [...JSON.stringify(entry).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join()]));

afterEach(() => { setLocale('en'); });

describe('dictionaries', () => {
  test('French has the same keys and forms as English', () => {
    expect(shape(DICTIONARIES.fr)).toEqual(shape(DICTIONARIES.en));
  });
  test('French uses the same placeholders as English', () => {
    expect(placeholders(DICTIONARIES.fr)).toEqual(placeholders(DICTIONARIES.en));
  });
  test('no em dash in any text', () => {
    expect(JSON.stringify(DICTIONARIES)).not.toContain('—');
  });
});

describe('resolveLocale', () => {
  test('falls back to the base language, then English', () => {
    expect(resolveLocale('fr-CA')).toBe('fr');
    expect(resolveLocale('pt-BR')).toBe('en');
    expect(resolveLocale(undefined)).toBe('en');
  });
});

describe('formats', () => {
  test('English', () => {
    setLocale('en');
    expect(formatTokens(1_250_000_000)).toBe('1.3\u00a0B');
    expect(formatTokens(15_200_000)).toBe('15\u00a0M');
    expect(formatPercent(6)).toBe('6%');
    expect(formatDuration(2 * 3_600_000 + 5 * 60_000)).toBe('2h 05m');
    expect(formatDuration(3_600_000)).toBe('1h');
    expect(t('details.weights.learned', { count: 1 })).toBe('Learned, 1 window');
    expect(formatDay(new Date(2026, 10, 30, 12).getTime())).toBe('Mon 30');
    expect([5 * H, 7 * 24 * H, 30 * 24 * H].map(formatWindowTab)).toEqual(['5h', '7d', '30d']);
    expect(formatWindowName(5 * H)).toBe('5-hour window');
    expect(t('note.rateLimited', { provider: t('provider.codex'), time: '14:05' })).toBe('Codex is limiting quota reads: next reading around 14:05.');
  });
  test('French', () => {
    setLocale('fr');
    expect(formatTokens(1_250_000_000)).toBe('1,3\u00a0Md');
    expect(formatTokens(1_500_000)).toBe('1,5\u00a0M');
    expect(formatPercent(6)).toBe('6\u00a0%');
    expect(formatDuration(3 * 86_400_000 + 4 * 3_600_000)).toBe('3\u00a0j 4\u00a0h');
    expect(formatDuration(3 * 86_400_000)).toBe('3\u00a0j');
    expect(t('details.weights.excluded', { count: 2 })).toBe('2 ignorées car incohérentes.');
    expect(formatDay(new Date(2026, 10, 30, 12).getTime())).toBe('lun. 30');
    expect([5 * H, 7 * 24 * H, 30 * 24 * H].map(formatWindowTab)).toEqual(['5\u00a0h', '7\u00a0j', '30\u00a0j']);
    expect(formatWindowName(24 * H)).toBe('Fenêtre de 1\u00a0jour');
    expect(formatWindowName(30 * 24 * H)).toBe('Fenêtre de 30\u00a0jours');
  });
});
