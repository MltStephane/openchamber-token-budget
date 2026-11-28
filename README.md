<div align="center">

# Claude token budget

**How many tokens your Claude quota really holds.**

Claude shows how much of your 5-hour and weekly quota you have used, as a percentage, never in tokens. This extension for [OpenChamber](https://github.com/openchamber/openchamber) matches that percentage against the tokens your sessions actually spent, and tells you how many are left before the next reset.

![OpenChamber](https://img.shields.io/badge/OpenChamber-%E2%89%A5%202.8.2-d99a5b?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Read-only](https://img.shields.io/badge/sessions-read--only-6aa95b?style=flat-square)
![Runtime deps](https://img.shields.io/badge/runtime%20deps-1-555?style=flat-square)
![i18n](https://img.shields.io/badge/i18n-EN%20%C2%B7%20FR-5a96d1?style=flat-square)

<br />

<table>
  <tr>
    <td align="center" width="50%"><img alt="Work Status section, dark theme: tokens used, tokens left and quota for the 5-hour window, with a chart from the last reset to the next and a tooltip" src="docs/screenshots/section-dark.png" width="300" /><br /><sub>Work Status section, dark theme</sub></td>
    <td align="center" width="50%"><img alt="Work Status section, light theme" src="docs/screenshots/section-light.png" width="300" /><br /><sub>Work Status section, light theme</sub></td>
  </tr>
</table>

</div>

---

## Why

"You have used 34 % of your session" does not say whether one more long task fits. A token count would, but the quota is not a plain token count: an output token costs far more than a cached one, and the limits move with the plan. The extension **measures it from your own usage**: each time the gauge goes up one point, it knows how many tokens that point took. Over a few windows it learns how much each kind of token weighs, then shows what is left in tokens, the pace you are going at and whether the quota will last until the reset.

## Features

| | |
|---|---|
| 📊 **Used, left, quota** | Tokens used since the reset, tokens left with the margin of error, and the quota with where it will be at the reset. The quota turns red from 90 %. |
| 📈 **Reset to reset** | One chart per window, from the last reset to the next: tokens used, tokens left, the quota in steps and its projection. Hover, tap or use the arrow keys for the values at any time. |
| ⏱️ **Pace and warning** | The current pace in % per hour and, when the quota will run out before the reset, the time it will. |
| 🎯 **Timed on the gauge** | The quota only comes as a whole percent. The budget is measured between the moments the gauge reaches a new point, not from rounded readings. Once 3 windows are measured, every estimate carries its margin. |
| 🧠 **Learned token costs** | How much a cache read, a cache write or an input token weighs against an output token, learned from your windows and starting from the API price ratios. A cost per model once a second model has 3 windows. |
| 🗓️ **5-hour and weekly** | Both Claude windows, one tab each. |
| 🕰️ **History** | The last 12 windows of each kind: one bar per window, tokens used then tokens left (together the window's own estimated total), and the final quota as a line across them. Spot a window that ran out, or a budget that moved. |
| 🌗 **Theme & language** | Follows OpenChamber's theme and `locale`: English and French, English for any other language. |
| 🔒 **Read-only by design** | Reads the quota and the sessions, keeps only token counts. Writes nothing but its own state file. |

<table>
  <tr>
    <td align="center" width="50%"><img alt="Weekly tab with How it's calculated unfolded, dark theme: budgets per window with their margin, learned token costs with their confidence, last reading" src="docs/screenshots/details-dark.png" width="300" /><br /><sub>Weekly tab and calculation details, dark theme</sub></td>
    <td align="center" width="50%"><img alt="Weekly tab and calculation details, light theme" src="docs/screenshots/details-light.png" width="300" /><br /><sub>Weekly tab and calculation details, light theme</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="50%"><img alt="History tab, dark theme: one stacked bar per past 5-hour window (tokens used, tokens left) with the final quota as a line, and a tooltip on one window" src="docs/screenshots/history-dark.png" width="300" /><br /><sub>History tab, dark theme</sub></td>
    <td align="center" width="50%"><img alt="History tab, light theme" src="docs/screenshots/history-light.png" width="300" /><br /><sub>History tab, light theme</sub></td>
  </tr>
</table>

## Quick start

> [!NOTE]
> Requires OpenChamber **2.8.2** or later, a **Claude subscription signed in to Claude Code** on the machine running OpenChamber (`/login`), and sessions running on Claude through OpenCode (`claude-agent` or `anthropic` provider).

1. Install the extension: [open in OpenChamber](openchamber://extensions/install?url=https%3A%2F%2Fgithub.com%2FMltStephane%2Fopenchamber-token-budget), or paste `https://github.com/MltStephane/openchamber-token-budget` in **Settings → Extensions**. From a local clone, paste the folder's absolute path instead:
   ```sh
   git clone https://github.com/MltStephane/openchamber-token-budget.git
   ```
2. Update it later by raising `version`: OpenChamber offers the update in **Settings → Extensions**.
3. **Approve** what the extension asks for:
   - the **local service**, which reads the quota and keeps the measurements;
   - **OpenCode access**, read-only, to count the tokens of your sessions;
   - **session events**, to read the tokens when a turn ends;
   - a **schedule** that wakes the service every 3 minutes to follow running sessions.
4. Open **Work Status**: the **Claude token budget** section is there.

The first estimate appears once the quota has gone up 3 points within one window, usually during your first working hour. The token costs switch from API prices to learned ones after 5 measured windows.

> [!TIP]
> The built files (`status/main.js`, `service/main.js`) are committed: OpenChamber compiles nothing. After changing the sources, run `bun run build`; the extension reloads on its own.

## Using it

- **Switch window**: the *5h* and *7d* tabs.
- **Look back**: the *History* tab, with its own *5h* / *7d* picker on the right. Each bar is one window, the last one still running. Hover, tap or use the arrow keys for its dates and values. A bar with no grey part did not see the quota rise 2 points, too few to time its own total.
- **Read a point in time**: hover the chart, tap it on a phone, or focus it with <kbd>Tab</kbd> and walk the readings with <kbd>←</kbd> <kbd>→</kbd> (<kbd>Home</kbd> / <kbd>End</kbd> for the ends, <kbd>Esc</kbd> to close). The shaded part is the time left before the reset; the dotted line is where the quota is heading.
- **Check the numbers**: unfold *How it's calculated* for each budget with its margin and how much was measured, the token costs with their confidence, and the time of the last reading.
- **Refresh**: nothing to click. The section reloads every minute while it is open.

## How it works

```mermaid
flowchart LR
  subgraph OC["OpenChamber"]
    P["Work Status section<br/><sub>sandboxed iframe</sub>"]
    H["Host proxy<br/><sub>host.serviceRequest</sub>"]
    E["Session events<br/><sub>turn finished</sub>"]
  end
  S["Local service<br/><sub>Node · 127.0.0.1 · token</sub>"]
  A[("Anthropic usage API<br/><sub>quota %, read-only</sub>")]
  O[("OpenCode<br/><sub>read-only access</sub>")]
  F[("~/.openchamber-token-budget<br/><sub>state.json</sub>")]
  P -- "GET /status" --> H --> S
  E -- "POST /session-events" --> S
  S -- "Claude Code login" --> A
  S -- "messages: token counts" --> O
  S --> F
```

The section runs in a sandboxed iframe with no network. It goes through `host.serviceRequest` to a local Node service that OpenChamber starts (`contributes.service`). The service listens on `127.0.0.1` and requires the `OPENCHAMBER_SERVICE_TOKEN` token.

- **Quota**: read from Anthropic's usage endpoint, the one OpenChamber's own Claude card uses, with the access token of the Claude Code login (`~/.claude/.credentials.json`, or `$CLAUDE_CONFIG_DIR`). The file is only read; the token is sent only to `api.anthropic.com` and never reaches the page.
- **Readings**: `service.schedule` wakes the service every 3 minutes, window open or not. It reads the quota when tokens moved since the last reading, and every 30 minutes otherwise. The tighter the readings, the more precisely each new point is timed.
- **Rate limit**: Anthropic refuses reads that come too often, counting OpenChamber's own Claude card. After a refusal the service waits 5 minutes, then twice as long after each refusal in a row, up to an hour; the section shows when the next reading is due.
- **Tokens**: on each wake-up, when a turn ends (`sessionEvents`) and while the section is open, the service reads the last 200 messages of the running sessions and their subagents through OpenCode's read-only access (`provides: ["opencode"]`). A long turn is followed as it runs, not only when it ends. Only the token counts of Claude replies are kept: input, output, reasoning, cache read, cache write, model and time.
- **State**: readings and token counts in `~/.openchamber-token-budget/state.json`, kept 60 days, saved at most every 2 seconds and on exit. It is the only file the service writes; a file it cannot read is kept aside as `state.json.corrupt-<time>`.

### The estimate

- **Timed on the gauge.** The quota only comes as a whole percent. Within a window, the moment the gauge reached its first new point and the moment it reached its last one each lie between two readings. The tokens spent between those two moments are worth exactly the points in between: the tokens inside each bracketing gap count half, and the other half is the error. Measuring from rounded first and last readings would cost about ±1 point per window.
- **Budget.** Tokens over points, pooled across windows. The margin is the larger of two errors: where the moments sit inside their gaps, and how much windows disagree with each other (a different mix of models or cache). With fewer than 3 windows the second one is unknown, so the budget shows as a first estimate, without a margin.
- **Token costs.** A non-negative ridge regression of each window's points on its tokens by type, pulled toward the API price ratios (output ×5, cache write ×1.25, cache read ×0.1 against input) and weighted by each window's own error. Windows the costs cannot explain are set aside, for example when claude.ai or Claude Code was used at the same time. Each cost shows its confidence: how much of it comes from your measurements rather than from the prices.
- **Pace.** Tokens over the last hour (last 24 hours for the weekly window) against the budget, or the gauge's own readings while there is no budget yet.

### Service API

| Route | Body | Response |
|---|---|---|
| `GET /health` | | `{}` |
| `GET /status` | | The section's data (`StatusView` in `service/contract.ts`): per window the estimate, the timeline and the history, the token costs, the last error |
| `POST /session-events` | `GuestSessionEventRequest` | `{ ok: true }`, then reads the session's tokens |
| `POST /schedule` | | `{ ok: true }` at once, then reads the running sessions and, if tokens moved, the quota |

Errors come back as a code (`claudeLogin`, `claudeExpired`, `anthropicHttp`, `anthropicFormat`, `anthropicUnreachable`, `opencodeDenied`, `opencodeHttp`, `unknown`) that the section words in the user's language, with what to do about it.

## Limits

- Only tokens that go through OpenChamber are counted, while the quota also covers claude.ai and Claude Code. Using them at the same time makes the budget look smaller; windows that clearly disagree are set aside.
- The first tokens of a window are missing when tracking started after its reset, and the section says so.
- The cost of an input token can barely be learned: a Claude Code session sends only a few uncached input tokens per call. It stays close to the price ratio, and its confidence shows it.
- A cost per model needs 3 measured windows of that model; until then its tokens count like the most used model's.
- The quota can be read only every few minutes. Readings are spaced out further whenever Anthropic refuses one, which makes the timing of each point coarser for a while.
- Only the Claude subscription quota. API-key usage and other providers are not covered.

## Development

```sh
bun install
bun run build       # status/main.js (browser) + service/main.js (Node), via openchamber-guest-bundle
bun test            # estimate, learning, regression, timeline, history, view, state file, quota and token parsing, i18n
bun run typecheck   # tsc --noEmit
bun run check       # openchamber-guest-check
```

The tests cover the tick-to-tick timing and its error, the learned token and model costs on simulated windows with known costs, windows set aside, the timeline and the pace, the section's data, the state file checks, the quota and token parsing, and the dictionaries (same keys and placeholders in English and French).

Test the service by hand. Outside OpenChamber it has no OpenCode access, so it reads the quota but no tokens:

```sh
OPENCHAMBER_SERVICE_PORT=4599 OPENCHAMBER_SERVICE_TOKEN=t node service/main.js &
curl -X POST -H 'Authorization: Bearer t' http://127.0.0.1:4599/schedule
curl -H 'Authorization: Bearer t' http://127.0.0.1:4599/status
```

> [!WARNING]
> Run by hand, the service writes to the same `~/.openchamber-token-budget/state.json` as the installed extension. Set `HOME` to a scratch folder to keep them apart.

<details>
<summary><strong>Project layout</strong></summary>

```
package.json             manifest (openchamber.contributes: service, sessionEvents, statusSection)
AGENTS.md / CONTEXT.md   working rules and product context for coding agents
status/index.html        page loaded in the Work Status frame, with its styles
status/main.ts           section: state, loading, tabs, key figures, pace
status/timeline-chart.ts the current window's chart, from reset to reset
status/history-chart.ts  the last windows' chart: stacked bars and final quota
status/chart-kit.ts      what both charts share: geometry, grid, tooltip, pointer and keyboard
status/facts.ts          "How it's calculated"
status/dom.ts            DOM builders: elements, lines, legend marks
status/palette.ts        series colours and the critical quota level
status/i18n.ts           EN / FR dictionaries, numbers, times and durations
service/main.ts          local HTTP service: routes, quota readings and token reading wired together
service/contract.ts      what GET /status returns, shared with the section
service/state.ts         the state file: checked on load, saved at most every 2 s
service/anthropic.ts     the quota percent from Anthropic's usage endpoint, back-off after a refusal
service/opencode.ts      token counts of Claude replies, read from OpenCode
service/view.ts          everything the section draws, from the state (pure)
service/model.ts         readings, token counts and windows (pure)
service/cycles.ts        windows timed on the gauge (pure)
service/recipe.ts        token and model costs (pure)
service/ridge.ts         the regression behind the costs (pure)
service/estimate.ts      budget and margin per window (pure)
service/timeline.ts      the current window from reset to reset, and the pace (pure)
service/history.ts       the last windows: tokens used and left, final quota, estimated total (pure)
test/                    bun tests
docs/screenshots/        README screenshots (synthetic data)
.github/workflows/       CI: tests, typecheck, built files match the sources, guest check
```

</details>
