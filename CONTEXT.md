# openchamber-token-budget: project context

## What the project is

An **OpenChamber** extension (id `token-budget`, shown as "Token budget") that estimates how many tokens the windows of an AI subscription quota hold, by matching the quota percent the provider reports against the tokens OpenCode recorded, and shows what is left before the next reset. Providers: the **Claude** subscription (5-hour and 7-day windows) and the ChatGPT subscription behind **Codex** (the windows its plan has: 5 hours, 7 days or 30 days).

- Surface: one Work Status section (a Claude / Codex selector once both have data, a provider left out without a login found or a reply billed to it in OpenCode, then one tab per window of the provider plus History: used / left / quota lines, a reset-to-reset chart, pace, the last 12 windows as grouped bars, calculation details), and a "Token budget" card in Settings → Usage with the Codex quota (usage provider role).
- Data: Anthropic's OAuth usage endpoint read with the Claude Code login; ChatGPT's usage endpoint read with the ChatGPT login OpenCode holds (handed over by OpenChamber, kept in memory) or the Codex CLI login; whole percents only. Token counts from OpenCode through the extension's read-only access, each tagged with its provider.
- Architecture: one `QuotaProvider` per provider (`service/providers/`), a registry, one sampler per provider. Adding a provider is one file and one registry line.
- Repository: `git@github.com:MltStephane/openchamber-token-budget.git`, branch `main` (to create). Installs from its URL or a local path. CI (`.github/workflows/check.yml`) runs the tests, the typecheck, a built-files check and `openchamber-guest-check`.
- Nothing private goes in the repository: screenshots use synthetic data.

## Golden rule: MEASURED, HONEST, QUIET

Every number comes from the user's own readings, with its margin. The extension reads, never writes anywhere but its state file, and stays under each provider's rate limit.

## What the product DOES

- Times the budget between the moments the gauge reaches a new whole percent, pooled across windows, with a margin from timing and from the spread between windows.
- Learns, per provider, the weight of cache reads, cache writes and input against output tokens, and a factor per model, starting from that provider's API price ratios.
- Keeps each provider apart: its readings, its token costs, its back-off after a refusal and its errors.
- Shows tokens used since the reset, tokens left, the quota and its projection at the reset, the current pace, and when the quota runs out if that comes before the reset.
- Follows long turns live (wake-up every 3 minutes), English and French, light and dark themes.

## What the product DOES NOT do

- No API-key usage, no provider other than the Claude and ChatGPT (Codex) subscriptions.
- No count of tokens spent outside OpenChamber (claude.ai, Claude Code, ChatGPT, the Codex app or CLI alone), though the quota includes them.
- No refresh or storage of any login: credentials are only read, and the one OpenChamber hands over stays in memory.
- No alerts or notifications.

## Log

Agent session changelog: Obsidian note `AI/Historique des projets/OpenChamber Token Budget.md` (vault "Vault").
