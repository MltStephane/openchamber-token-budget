# openchamber-token-budget: project context

## What the project is

An **OpenChamber** extension (id `token-budget`) that estimates how many tokens a Claude subscription's 5-hour and 7-day windows hold, by matching the quota percent Anthropic reports against the tokens OpenCode recorded, and shows what is left before the next reset.

- Surface: one Work Status section (tabs 5h / 7d / History: used / left / quota lines, a reset-to-reset chart, pace, the last 12 windows as grouped bars, calculation details).
- Data: Anthropic's OAuth usage endpoint (whole percents only) read with the Claude Code login; token counts from OpenCode through the extension's read-only access.
- Repository: `git@github.com:MltStephane/openchamber-token-budget.git`, branch `main` (to create). Installs from its URL or a local path. CI (`.github/workflows/check.yml`) runs the tests, the typecheck, a built-files check and `openchamber-guest-check`.
- Nothing private goes in the repository: screenshots use synthetic data.

## Golden rule: MEASURED, HONEST, QUIET

Every number comes from the user's own readings, with its margin. The extension reads, never writes anywhere but its state file, and stays under Anthropic's rate limit.

## What the product DOES

- Times the budget between the moments the gauge reaches a new whole percent, pooled across windows, with a margin from timing and from the spread between windows.
- Learns the weight of cache reads, cache writes and input against output tokens, and a factor per model, starting from API price ratios.
- Shows tokens used since the reset, tokens left, the quota and its projection at the reset, the current pace, and when the quota runs out if that comes before the reset.
- Follows long turns live (wake-up every 3 minutes), English and French, light and dark themes.

## What the product DOES NOT do

- No API-key usage, no other provider than the Claude subscription.
- No count of tokens spent outside OpenChamber (claude.ai, Claude Code alone), though the quota includes them.
- No alerts or notifications.

## Log

Agent session changelog: Obsidian note `AI/Historique des projets/OpenChamber Token Budget.md` (vault "Vault").
