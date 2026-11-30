import { describe, expect, test } from 'bun:test';
import { asList, toActiveSessionIds, toUsage } from '../service/opencode.ts';

const tokens = { input: 3, output: 120, reasoning: 8, cache: { read: 40_000, write: 900 } };
const counts = { provider: 'claude' as const, input: 3, output: 120, reasoning: 8, cacheRead: 40_000, cacheWrite: 900 };

describe('toUsage', () => {
  test('reads OpenCode `{ info, parts }` messages, model kept', () => {
    const message = { info: { id: 'm1', role: 'assistant', providerID: 'claude-agent', modelID: 'claude-opus-5-5', tokens, time: { completed: 1_795_000_000_000 } }, parts: [{ text: 'not kept' }] };
    expect(toUsage(message)).toEqual(['m1', { at: 1_795_000_000_000, model: 'claude-opus-5-5', ...counts }]);
  });

  test('reads flat messages, nested model, epoch seconds', () => {
    const message = { id: 'm2', role: 'assistant', model: { providerID: 'anthropic', id: 'claude-sonnet-5-5' }, tokens, time: { completed: 1_795_000_000 } };
    expect(toUsage(message)).toEqual(['m2', { at: 1_795_000_000_000, model: 'claude-sonnet-5-5', ...counts }]);
  });

  test('keeps no model when there is none', () => {
    expect(toUsage({ id: 'm3', role: 'assistant', providerID: 'claude-code', tokens, time: { completed: 1 } })![1]).not.toHaveProperty('model');
  });

  test('tags each reply with the quota it counts against', () => {
    const base = { id: 'm5', role: 'assistant', tokens, time: { completed: 1_795_000_000_000 } };
    for (const providerID of ['claude-agent', 'anthropic', 'claude-code']) expect(toUsage({ ...base, providerID })![1].provider).toBe('claude');
    expect(toUsage({ ...base, providerID: 'openai' })![1].provider).toBe('codex');
    expect(toUsage({ ...base, model: { providerID: 'openai', id: 'gpt-6' } })![1]).toEqual({ at: 1_795_000_000_000, model: 'gpt-6', ...counts, provider: 'codex' });
  });

  test('skips other providers, user turns and unfinished replies', () => {
    const base = { id: 'm4', role: 'assistant', providerID: 'anthropic', tokens, time: { completed: 1_795_000_000_000 } };
    expect(toUsage({ ...base, providerID: 'google' })).toBeNull();
    expect(toUsage({ ...base, providerID: undefined })).toBeNull();
    expect(toUsage({ ...base, role: 'user' })).toBeNull();
    expect(toUsage({ ...base, time: {} })).toBeNull();
    expect(toUsage({ ...base, tokens: undefined })).toBeNull();
  });
});

describe('asList', () => {
  test('accepts a bare array and the wrapped shapes', () => {
    expect(asList([1, 2])).toEqual([1, 2]);
    expect(asList({ items: [1] })).toEqual([1]);
    expect(asList({ data: [2] })).toEqual([2]);
    expect(asList({ messages: [3] })).toEqual([3]);
    expect(asList({ sessions: [4] })).toEqual([4]);
    expect(asList(null)).toEqual([]);
    expect(asList({})).toEqual([]);
  });

  test('never returns something that is not a list', () => {
    expect(asList({ data: { ses_a: { type: 'running' } } })).toEqual([]);
  });
});

describe('toActiveSessionIds', () => {
  test('reads the map of statuses OpenCode answers, idle sessions left out', () => {
    expect(toActiveSessionIds({ data: { ses_a: { type: 'running' }, ses_b: { type: 'retry' }, ses_c: { type: 'idle' } } })).toEqual(['ses_a', 'ses_b']);
  });

  test('reads a list of sessions', () => {
    expect(toActiveSessionIds({ data: [{ id: 'ses_a' }, { sessionID: 'ses_b' }, { id: 3 }] })).toEqual(['ses_a', 'ses_b']);
    expect(toActiveSessionIds([{ id: 'ses_a' }])).toEqual(['ses_a']);
  });

  test('keeps at most 8 sessions and accepts an empty or odd answer', () => {
    const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`ses_${i}`, { type: 'running' }]));
    expect(toActiveSessionIds({ data: many })).toHaveLength(8);
    expect(toActiveSessionIds({ data: {} })).toEqual([]);
    expect(toActiveSessionIds(null)).toEqual([]);
    expect(toActiveSessionIds('nope')).toEqual([]);
  });
});
