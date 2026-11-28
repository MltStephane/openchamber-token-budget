import { describe, expect, test } from 'bun:test';
import { asList, toUsage } from '../service/opencode.ts';

const tokens = { input: 3, output: 120, reasoning: 8, cache: { read: 40_000, write: 900 } };
const counts = { input: 3, output: 120, reasoning: 8, cacheRead: 40_000, cacheWrite: 900 };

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

  test('skips other providers, user turns and unfinished replies', () => {
    const base = { id: 'm4', role: 'assistant', providerID: 'anthropic', tokens, time: { completed: 1_795_000_000_000 } };
    expect(toUsage({ ...base, providerID: 'openai' })).toBeNull();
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
});
