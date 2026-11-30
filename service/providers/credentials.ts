// Where the Codex access token comes from, tried in order (Chain of Responsibility).
// Credentials are only read: never refreshed, never written, never logged, never persisted.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type CodexCredential = {
  access: string;
  accountId: string | null;
  /** Epoch milliseconds, or null when unknown: the usage endpoint then says whether it still holds. */
  expires: number | null;
};

export type CredentialSource = { read(): Promise<CodexCredential | null> };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const nonEmpty = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/** The `exp` claim of a JWT, in epoch milliseconds. Only the payload is decoded; the signature is not checked. */
export const jwtExpiry = (token: string): number | null => {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return isRecord(claims) && typeof claims.exp === 'number' && Number.isFinite(claims.exp) ? claims.exp * 1000 : null;
  } catch {
    return null;
  }
};

/** The Codex CLI's `auth.json`: `{ tokens: { access_token, account_id } }`, or the older `{ accessToken, accountId }`. */
export const parseCodexAuth = (blob: unknown): CodexCredential | null => {
  if (!isRecord(blob)) return null;
  const tokens = isRecord(blob.tokens) ? blob.tokens : null;
  const access = nonEmpty(tokens?.access_token) ?? nonEmpty(blob.accessToken);
  if (!access) return null;
  return { access, accountId: nonEmpty(tokens?.account_id) ?? nonEmpty(blob.accountId), expires: jwtExpiry(access) };
};

/** OpenCode's credential, handed over by OpenChamber on `POST /quota`. Kept in memory only, until it expires. */
export class MemoryCredentialSource implements CredentialSource {
  private credential: CodexCredential | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  set(credential: CodexCredential | null) { this.credential = credential; }

  async read() {
    const credential = this.credential;
    return credential && (credential.expires === null || credential.expires > this.now()) ? credential : null;
  }
}

/** The Codex CLI login: `$CODEX_HOME/auth.json`, or `~/.codex/auth.json`. */
export class CodexCliCredentialSource implements CredentialSource {
  async read() {
    const dir = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
    try {
      return parseCodexAuth(JSON.parse(await fs.readFile(path.join(dir, 'auth.json'), 'utf8')));
    } catch {
      return null;
    }
  }
}

/** The first source that holds a credential. */
export const firstAvailable = (...sources: CredentialSource[]): CredentialSource => ({
  read: async () => {
    for (const source of sources) {
      const credential = await source.read();
      if (credential) return credential;
    }
    return null;
  },
});
