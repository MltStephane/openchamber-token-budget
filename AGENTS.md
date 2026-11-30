# AGENTS.md: openchamber-token-budget

Working rules for this repository. Read together with `CONTEXT.md` (product) and `README.md` (method).

## Stack

- Strict TypeScript (`noUncheckedIndexedAccess`), ESM, no runtime dependency besides `@openchamber/sdk` 2.8.2.
- A Work Status section drawn by the extension itself (`statusSection.entry`: `status/index.html` + `status/main.ts` → `status/main.js`), fed by `GET /status` of a local Node service (`service/main.ts` → `service/main.js`).
- The service has `provides: ["opencode", "quota"]` (read-only OpenCode access; usage provider for `openai` through `contributes.quota`, answering `POST /quota`), `sessionEvents` (`turn-finished`, `turn-failed`) and a `service.schedule` entry every 3 minutes.
- Providers (Claude, Codex) implement `QuotaProvider` (`service/providers/types.ts`) and are listed in the registry `service/providers/index.ts`; each has its own state slot and sampler (`service/sampler.ts`).
- Bundle: `openchamber-guest-bundle` (Bun 1.3.14, pinned in CI: another Bun minifies with other names and the built-files check fails). Tests: `bun test`. Typecheck: `tsc --noEmit`.

## Commands

```sh
bun run build && bun test && bun run typecheck && bun run check
```

Manual service test, kept away from the installed extension's state:

```sh
mkdir -p /tmp/tb-home && ln -sfn ~/.claude /tmp/tb-home/.claude
HOME=/tmp/tb-home OPENCHAMBER_SERVICE_PORT=4599 OPENCHAMBER_SERVICE_TOKEN=t node service/main.js &
curl -X POST -H 'Authorization: Bearer t' http://127.0.0.1:4599/schedule
curl -H 'Authorization: Bearer t' http://127.0.0.1:4599/status
fuser -k 4599/tcp
```

Every manual reading counts against the provider's rate limit on its usage endpoint, shared with the installed extension and OpenChamber's own Claude and Codex cards: test sparingly.

## Conventions

1. **Read-only.** The service reads the quotas, OpenCode sessions, the Claude Code login and the Codex CLI login. It writes only `~/.openchamber-token-budget/state.json` (readings and token counts, 60 days), never inside the package: a write there reloads the extension. Writes are coalesced (at most one every 2 s, atomic, flushed on exit); a file that cannot be read or parsed is renamed `state.json.corrupt-<timestamp>`, never overwritten.
2. **Credentials.** Never refreshed, never written, never persisted, never logged, never returned to the page or in `/status`.
   - Claude: the access token is read from `~/.claude/.credentials.json` (or `$CLAUDE_CONFIG_DIR`) and sent only to `https://api.anthropic.com/api/oauth/usage`.
   - Codex: OpenCode's `openai` OAuth credential, handed over on `POST /quota`, is kept in memory only (access token, expiry, account id; the refresh token is dropped) until it expires; else `~/.codex/auth.json` (or `$CODEX_HOME`) is read. An API key is ignored. The token is sent only to `https://chatgpt.com/backend-api/wham/usage`.
3. **Conversation content is not kept.** From OpenCode messages, keep only token counts, model, provider and completion time.
4. **Quiet.** Respect each provider's 429: back off 5 min, doubling per refusal in a row, capped at 1 h, per provider (a refusal from one never delays another). Never read a quota faster than `ACTIVE_SAMPLE_GAP_MS`. The page reloads at most once a minute, only while the section is open.
5. **Pure modules.** `service/model.ts`, `service/cycles.ts`, `service/ridge.ts`, `service/recipe.ts`, `service/estimate.ts`, `service/timeline.ts`, `service/history.ts`, `service/view.ts`, `service/quota-card.ts`, `service/providers/types.ts` and `service/providers/backoff.ts` do no I/O; the parsers `parseUsage`, `parseCodexUsage`, `parseCodexAuth` and `jwtExpiry` are pure too. They are tested with simulated windows or recorded answers whose true costs are known. A change to the method comes with a test that recovers a known truth.
6. **Honest numbers.** Every budget shows its margin; with fewer than `MIN_SPREAD_WINDOWS` windows it is a first estimate, without one. Never show a figure the data does not support.
7. **Errors are codes.** The service returns `ServiceError` codes; the page words them. Never a 500 for an expected failure.
8. **Text.** All visible text goes through `t()` (`status/i18n.ts`); every key exists in English and French with the same placeholders (tested). No em dash. Numbers and units joined by no-break spaces.
9. **Design.** The section matches OpenChamber's own Work Status rows: 28px lines of 13px text, muted labels, tabular values on the right, 6px dots, `--oc-*` variables only. Tokens used are `--oc-fg`, tokens left `--oc-muted` (a solid fill mixed into the background, never a see-through or outlined bar), the quota `--oc-primary`, turning `--oc-error` from 90 %. Every series also has its own shape (area or bar, step line, dashed or solid quota line), so nothing rests on colour alone. In the history, one stacked bar per window (used, then left: together the estimated total) and the final quota as a line with a point per window.
10. **Screenshots.** README screenshots use synthetic data only, never a real account.

## Git

- No commits by the agent: the user commits themselves.
- Conventional Commits (`feat(status): …`, `fix(service): …`).
- Built files (`status/main.js`, `service/main.js`) are committed and must match the sources (CI checks it).
