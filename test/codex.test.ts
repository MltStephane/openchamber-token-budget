import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCodexProvider, parseCodexUsage } from '../service/providers/codex.ts';
import { CodexCliCredentialSource, MemoryCredentialSource, firstAvailable, jwtExpiry, parseCodexAuth, type CodexCredential } from '../service/providers/credentials.ts';
import { NOT_CONFIGURED, quotaWindowName, toCodexCredential, toQuotaUsageData } from '../service/quota-card.ts';
import { freshProviderState } from '../service/state.ts';

const H = 3600_000;
const D = 24 * H;
const NOW = 1_795_000_000_000;

/** An unsigned JWT with the given claims: only the payload is ever read. */
const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

describe('parseCodexUsage', () => {
  test('keys the windows by their length, resets in ms', () => {
    const payload = { plan_type: 'plus', credits: {}, rate_limit: {
      primary_window: { used_percent: 37, limit_window_seconds: 18_000, reset_at: 1_795_010_000, reset_after_seconds: 10_000 },
      secondary_window: { used_percent: 12.5, limit_window_seconds: 604_800, reset_at: 1_795_300_000 },
    } };
    expect(parseCodexUsage(payload, NOW)).toEqual({
      '5h': { percent: 37, resetAt: 1_795_010_000_000, windowMs: 5 * H },
      '7d': { percent: 12.5, resetAt: 1_795_300_000_000, windowMs: 7 * D },
    });
  });

  test('a single 30-day window, and a reset given only as a delay', () => {
    const payload = { rate_limit: { primary_window: { used_percent: 4, limit_window_seconds: 2_592_000, reset_after_seconds: 600 }, secondary_window: null } };
    expect(parseCodexUsage(payload, NOW)).toEqual({ '30d': { percent: 4, resetAt: NOW + 600_000, windowMs: 30 * D } });
  });

  test('missing or unreadable windows give nothing, which a reading reports as a format error', async () => {
    expect(parseCodexUsage({ rate_limit: {} }, NOW)).toEqual({});
    expect(parseCodexUsage({ rate_limit: { primary_window: { used_percent: 'high', limit_window_seconds: 18_000 } } }, NOW)).toEqual({});
    expect(parseCodexUsage({ rate_limit: { primary_window: { used_percent: 3, limit_window_seconds: 0 } } }, NOW)).toEqual({});
    expect(parseCodexUsage(null, NOW)).toEqual({});
  });
});

describe('a Codex reading', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });
  const source = (credential: CodexCredential | null) => ({ read: async () => credential });
  const answer = (status: number, body: unknown) => { globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch; };
  const codeOf = (promise: Promise<unknown>) => promise.then(() => null, (error: any) => error?.detail?.code ?? 'bare');

  test('needs a credential, and never sends an expired one', async () => {
    expect(await codeOf(createCodexProvider(source(null)).read())).toBe('codexLogin');
    expect(await codeOf(createCodexProvider(source({ access: 'a', accountId: null, expires: NOW - 1 }), () => NOW).read())).toBe('codexExpired');
  });

  test('sends the token and the account, and words the answers as codes', async () => {
    let headers: Headers | null = null;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      headers = new Headers(init.headers);
      return new Response(JSON.stringify({ rate_limit: {} }), { status: 200 });
    }) as unknown as typeof fetch;
    const provider = createCodexProvider(source({ access: 'tok', accountId: 'acc', expires: null }));
    expect(await codeOf(provider.read())).toBe('quotaFormat');
    expect(headers!.get('authorization')).toBe('Bearer tok');
    expect(headers!.get('chatgpt-account-id')).toBe('acc');

    answer(401, { error: { type: 'rejected_by_access_enforcement' } });
    expect(await codeOf(provider.read())).toBe('codexUnsupported');
    answer(401, { error: { type: 'invalid_token' } });
    expect(await codeOf(provider.read())).toBe('codexExpired');
    answer(500, {});
    expect(await codeOf(provider.read())).toBe('quotaHttp');
    answer(429, {});
    expect(await provider.read()).toEqual({ refused: true, retryAfter: null });
    answer(200, { rate_limit: { primary_window: { used_percent: 9, limit_window_seconds: 18_000, reset_at: 1_795_010_000 } } });
    expect(await provider.read()).toEqual({ refused: false, windows: { '5h': { percent: 9, resetAt: 1_795_010_000_000, windowMs: 5 * H } } });
  });
});

describe('Codex credentials', () => {
  test('reads the expiry of a JWT, null when there is none', () => {
    expect(jwtExpiry(jwt({ exp: 1_795_000_000 }))).toBe(1_795_000_000_000);
    expect(jwtExpiry(jwt({ sub: 'x' }))).toBeNull();
    expect(jwtExpiry('not-a-jwt')).toBeNull();
    expect(jwtExpiry('a.%%%.c')).toBeNull();
  });

  test('parses both shapes of the Codex CLI auth.json', () => {
    const access = jwt({ exp: 1_795_000_000 });
    expect(parseCodexAuth({ OPENAI_API_KEY: null, tokens: { id_token: 'i', access_token: access, refresh_token: 'r', account_id: 'acc' }, last_refresh: 'x' }))
      .toEqual({ access, accountId: 'acc', expires: 1_795_000_000_000 });
    expect(parseCodexAuth({ accessToken: 'opaque', accountId: 'acc' })).toEqual({ access: 'opaque', accountId: 'acc', expires: null });
    expect(parseCodexAuth({ tokens: {} })).toBeNull();
    expect(parseCodexAuth({ OPENAI_API_KEY: 'sk-…' })).toBeNull();
    expect(parseCodexAuth('nope')).toBeNull();
  });

  test('the credential OpenChamber hands over wins while it holds, then the CLI login', async () => {
    let now = NOW;
    const memory = new MemoryCredentialSource(() => now);
    const cli = { access: 'cli', accountId: null, expires: null };
    const chain = firstAvailable(memory, { read: async () => cli });
    expect(await chain.read()).toEqual(cli);
    memory.set({ access: 'opencode', accountId: 'acc', expires: NOW + H });
    expect((await chain.read())!.access).toBe('opencode');
    now = NOW + H;
    expect(await chain.read()).toEqual(cli);
    memory.set(null);
    expect(await firstAvailable(memory).read()).toBeNull();
  });

  describe('the Codex CLI file', () => {
    const home = process.env.CODEX_HOME;
    let dir = '';
    afterEach(async () => {
      if (home === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = home;
      if (dir) await fs.rm(dir, { recursive: true, force: true });
    });

    test('is read from $CODEX_HOME, and missing is no credential', async () => {
      dir = await fs.mkdtemp(path.join(os.tmpdir(), 'token-budget-codex-'));
      process.env.CODEX_HOME = dir;
      expect(await new CodexCliCredentialSource().read()).toBeNull();
      await fs.writeFile(path.join(dir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'tok', account_id: 'acc' } }));
      expect(await new CodexCliCredentialSource().read()).toEqual({ access: 'tok', accountId: 'acc', expires: null });
    });
  });
});

describe('the Usage card', () => {
  test('keeps only a ChatGPT login, without its refresh token', () => {
    expect(toCodexCredential({ type: 'oauth', access: 'a', refresh: 'r', expires: NOW, accountId: 'acc' })).toEqual({ access: 'a', accountId: 'acc', expires: NOW });
    expect(toCodexCredential({ type: 'oauth', access: 'a', refresh: 'r', expires: NOW })).toEqual({ access: 'a', accountId: null, expires: NOW });
    expect(toCodexCredential({ type: 'api', key: 'sk' })).toBeNull();
    expect(toCodexCredential(undefined)).toBeNull();
  });

  test('names the windows as OpenChamber does', () => {
    expect(quotaWindowName(5 * H)).toBe('5h');
    expect(quotaWindowName(7 * D)).toBe('weekly');
    expect(quotaWindowName(30 * D)).toBe('30d');
  });

  test('answers from the latest reading, with the last error', () => {
    const slot = freshProviderState();
    expect(toQuotaUsageData(slot)).toMatchObject({ ok: false, configured: true, usage: null });
    slot.samples.push({ at: NOW, windows: { '5h': { percent: 37, resetAt: NOW + H, windowMs: 5 * H }, '7d': { percent: 12, resetAt: null, windowMs: 7 * D } } });
    slot.error = { code: 'quotaUnreachable' };
    expect(toQuotaUsageData(slot)).toEqual({
      ok: true,
      configured: true,
      error: 'ChatGPT could not be reached.',
      usage: { windows: {
        '5h': { usedPercent: 37, windowSeconds: 18_000, resetAt: NOW + H },
        weekly: { usedPercent: 12, windowSeconds: 604_800, resetAt: null },
      } },
    });
    expect(NOT_CONFIGURED).toEqual({ ok: false, configured: false, usage: null });
  });
});
