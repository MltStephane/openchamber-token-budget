// Token counts of Claude replies, read from OpenCode with the service's read-only access.
import { CodedError } from './contract.ts';
import { toNumber, toTimestamp, type Usage } from './model.ts';

// OpenCode provider ids that bill the Claude subscription.
const CLAUDE_PROVIDERS = new Set(['claude-agent', 'anthropic', 'claude-code']);
/** Messages read per session: enough for every step since the last wake, and small enough to stay far under the response cap. */
const MESSAGES_PER_READ = 200;
/** Running sessions read per wake. */
const ACTIVE_SESSIONS_MAX = 8;

const opencodeGet = async (route: string): Promise<any> => {
  const url = process.env.OPENCHAMBER_OPENCODE_URL;
  const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
  if (!url || !token) throw new CodedError({ code: 'opencodeDenied' });
  const response = await fetch(`${url}${route}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 401 || response.status === 403) throw new CodedError({ code: 'opencodeDenied' });
  if (!response.ok) throw new CodedError({ code: 'opencodeHttp', status: response.status });
  return response.json();
};

export const asList = (value: any): any[] => {
  const list = Array.isArray(value) ? value : value?.items ?? value?.data ?? value?.messages ?? value?.sessions;
  return Array.isArray(list) ? list : [];
};
const n = (value: unknown) => toNumber(value) ?? 0;

/** Accepts OpenCode's `{ info, parts }` messages as well as flat ones. */
export const toUsage = (message: any): [string, Usage] | null => {
  const info = message?.info ?? message;
  const role = info?.role ?? info?.type ?? message?.type;
  const provider = info?.providerID ?? info?.model?.providerID;
  const tokens = info?.tokens;
  const at = toTimestamp(info?.time?.completed);
  const id = info?.id ?? message?.id;
  const model = info?.modelID ?? info?.model?.id;
  if (role !== 'assistant' || !CLAUDE_PROVIDERS.has(provider) || !tokens || at === null || typeof id !== 'string') return null;
  return [id, {
    at,
    ...(typeof model === 'string' && model ? { model } : {}),
    input: n(tokens.input),
    output: n(tokens.output),
    reasoning: n(tokens.reasoning),
    cacheRead: n(tokens.cache?.read),
    cacheWrite: n(tokens.cache?.write),
  }];
};

/** Token counts of a session and its subagents, by message id. */
export const readSessionUsages = async (sessionId: string): Promise<[string, Usage][]> => {
  const ids = [sessionId];
  try {
    for (const child of asList(await opencodeGet(`/api/session?parentID=${encodeURIComponent(sessionId)}`))) {
      if (typeof child?.id === 'string') ids.push(child.id);
    }
  } catch {
    // Subagents also send their own events; the parent's messages still count.
  }
  const found: [string, Usage][] = [];
  for (const id of ids) {
    for (const message of asList(await opencodeGet(`/api/session/${encodeURIComponent(id)}/message?limit=${MESSAGES_PER_READ}`))) {
      const usage = toUsage(message);
      if (usage) found.push(usage);
    }
  }
  return found;
};

/**
 * Ids in an answer of `/api/session/active`: a list of sessions, or a map from session id to its
 * status (`{ data: { ses_…: { type: 'running' } } }`), idle ones left out.
 */
export const toActiveSessionIds = (value: any): string[] => {
  const byId = value?.data;
  const ids: unknown[] = byId && typeof byId === 'object' && !Array.isArray(byId)
    ? Object.entries(byId).filter(([, status]: [string, any]) => status?.type !== 'idle').map(([id]) => id)
    : asList(value).map((session) => session?.id ?? session?.sessionID);
  return ids.filter((id): id is string => typeof id === 'string' && id !== '').slice(0, ACTIVE_SESSIONS_MAX);
};

/** The sessions running now. */
export const readActiveSessionIds = async (): Promise<string[]> => toActiveSessionIds(await opencodeGet('/api/session/active'));
