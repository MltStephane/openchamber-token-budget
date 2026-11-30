// The registry: every supported quota, in display order. Adding a provider is one file and one line here.
import { claudeProvider } from './claude.ts';
import { createCodexProvider } from './codex.ts';
import { CodexCliCredentialSource, MemoryCredentialSource, firstAvailable } from './credentials.ts';
import type { ProviderId, ProviderProfile, QuotaProvider } from './types.ts';

/** The OpenAI credential OpenChamber hands over on `POST /quota`, in memory only. */
export const codexCredentialFromOpenCode = new MemoryCredentialSource();

export const PROVIDERS: readonly QuotaProvider[] = [
  claudeProvider,
  createCodexProvider(firstAvailable(codexCredentialFromOpenCode, new CodexCliCredentialSource())),
];

export const providerById = (id: ProviderId): QuotaProvider => PROVIDERS.find((p) => p.id === id)!;

/** The quota an OpenCode reply counts against, or null when none is followed. */
export const providerOfMessage = (opencodeProviderId: unknown, providers: readonly ProviderProfile[] = PROVIDERS): ProviderId | null =>
  (typeof opencodeProviderId === 'string' ? providers.find((p) => p.opencodeProviderIds.has(opencodeProviderId))?.id ?? null : null);
