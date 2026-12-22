# PR Dashboard

A lightweight, local GitHub pull request and review dashboard powered by the [`gh` CLI](https://cli.github.com/). Zero npm dependencies, cross-platform desktop notifications, and dark/light mode.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img alt="PR Dashboard screenshot" src="docs/screenshot.png">
</picture>

## Features

- **Review queue**: PRs waiting on your review (oldest first, highlighting overdue requests) with bot PRs folded into a separate collapsible section.
- **Re-reviews**: PRs you already reviewed that received new commits since your last review, prioritizing ones where you requested changes.
- **Your PRs in 4 columns**: *Ready to merge*, *Needs attention* (failing CI jobs with direct log links, merge conflicts, changes requested, branch behind), *Waiting* (flags idle PRs and includes a compact copy-link button), and *Drafts*.
- **Follow teammates**: optional collapsible *Following* section (collapsed by default) organized into the same 4 status columns as *My PRs* (*Ready to merge*, *Needs attention*, *Waiting*, *Drafts*) — manage `@username` handles directly from the UI (click a handle to filter by teammate) or in config.
- **Daily digest**: dedicated *Daily digest* header tab summarizing pull requests merged on the last workday (Monday automatically rolls up Friday–Sunday), today, or the last 7 days — with an optional local AI press-review paragraph (`claude` with `--tools ""` or Cursor `agent` in read-only `ask` mode, cached once per day), key stats, bot PRs folded separately, grouping by repository or detected ticket key, optional *Local repos* filter, quick repository chips, and one-click Markdown export.
- **Built-in update check**: checks on startup (and every hour, or on demand from the **Settings** modal) if new commits are available on your tracked git branch, showing an **Update** button in the header and in Settings that runs `git pull --ff-only` (refusing if local uncommitted changes exist) and restarts the dashboard automatically.
- **Quick repository filter, settings & shortcuts**: clickable repository chips when PRs span multiple repos (`Esc` resets active filters, `R` refreshes immediately), a Light / Dark theme toggle, an in-app **Settings** modal (persists directly to `~/.pr-dashboard/config.json` and applies live), and a GitHub API quota tooltip in the header.
- **Optional local actions (opt-in)**: open a PR's local clone directly in your IDE (`cursor`, `code`, JetBrains, `zed`, `subl`) or launch an interactive **Claude Code** terminal session to review a teammate's PR or fix CI/comments on your own PR. Disabled by default until configured.
- **Status favicon**: dynamically updates the browser tab icon (red = needs attention, blue = review requested, green = ready to merge, gray = all clear) so status stays visible on pinned tabs.
- **Recent activity & desktop notifications**: tracks status transitions, new review threads, merges, and closures (including by teammates), with native notifications on Windows, macOS, and Linux.
- **Bilingual (EN / FR)**: automatically follows your system locale, or can be overridden in config.
- **Zero dependencies**: built purely on Node.js standard library modules and `gh api graphql`.

## Prerequisites

- **Node.js 20+**
- **GitHub CLI (`gh`)**, installed and authenticated (`gh auth login`) with the `repo` and `read:org` scopes.

## Quick start

No `npm install` needed (zero dependencies):

```bash
git clone https://github.com/antoinegogce/pr-dashboard.git && cd pr-dashboard
node server.js doctor
node server.js background
```

Then open **http://localhost:4747/** in your browser.

Want to try it without connecting to GitHub first?

```bash
node server.js demo
```

### Setting up with an AI coding agent

If you hand this repository to an AI agent (Cursor, Claude Code, Codex, etc.) to install and launch it for you, the exact non-blocking sequence is:

1. **Do not run `npm install`** (there are no dependencies) and **do not run `node server.js start`** in a blocking terminal — use `background` instead.
2. Run `node server.js doctor` and check each line:
   - If `gh` is missing, install it (`winget install GitHub.cli` on Windows, `brew install gh` on macOS, or your Linux package manager).
   - If `gh` is not authenticated or lacks `repo` / `read:org`, ask the user to run `gh auth login` (or `gh auth refresh -s repo,read:org`) interactively.
   - Check the **Visible orgs** line: if an organization using SAML SSO is missing, ask the user to authorize SAML SSO for **GitHub CLI** in GitHub Settings.
   - On macOS, optionally install `brew install terminal-notifier` for clickable notifications.
3. Start the server detached and verify it is healthy:
   ```bash
   node server.js background
   node server.js status
   ```
4. Optionally ask the user if they want a notification check (`node server.js test-notify`) or custom settings via the in-app **Settings** modal / `~/.pr-dashboard/config.json` (`filter`, `following`, `port`, `lang`). Do **not** inspect or modify the Windows Startup folder from an agent shell.
5. Tell the user to open **http://localhost:4747/**.

### CLI commands

You can run commands via `node server.js <command>` or `npm run <script>` (or `pr-dashboard <command>` after `npm link`):

| Command | Description |
| --- | --- |
| `start` *(default)* | Run the dashboard in the foreground |
| `background` | Start the dashboard detached in the background (logs to `~/.pr-dashboard/dashboard.log`) |
| `stop` | Stop the running dashboard (verified via `/api/health`) |
| `status` | Check whether the dashboard is running |
| `update` | Pull latest commits (`git pull --ff-only`) and restart if running |
| `demo` | Serve generic sample data without calling `gh` or sending notifications |
| `doctor` | Check Node version, `gh`, auth scopes, notification tool, auto-start, and config |
| `test-notify` | Send a test desktop notification |
| `autostart install` | Start PR Dashboard automatically when you sign in |
| `autostart uninstall` | Remove the auto-start entry |

Pass `--port <port>` (or `-p`) to override the port, and `--lang <en|fr>` (or `-l`) to override the language.

## Auto-start on login

- **macOS & Linux**: run:
  ```bash
  node server.js autostart install
  ```
  This creates `~/Library/LaunchAgents/io.github.pr-dashboard.plist` on macOS (capturing your current `PATH` and `LANG` so Homebrew-installed `gh` is found at login) or `~/.config/autostart/pr-dashboard.desktop` on Linux.
- **Windows**: scripted shortcut creation via PowerShell / `WScript.Shell` is intentionally omitted so it does not trigger corporate EDR persistence alerts. Either start the dashboard manually with `node server.js background` when needed, or create a shortcut manually:
  1. Press `Win + R`, type `shell:startup`, and press Enter.
  2. Right-click → **New → Shortcut**.
  3. Target: `"<path-to-node.exe>" "<path-to-pr-dashboard>\server.js" background` (running `node server.js autostart install` prints the exact command for your machine without touching the Startup folder).
  4. Name it `PR Dashboard` and optionally set **Run: Minimized** in its Properties.

To remove an existing auto-start entry (on any OS, including a manually created `PR Dashboard.lnk` on Windows):

```bash
node server.js autostart uninstall
```

## Configuration

Settings are loaded in increasing order of priority:

1. Built-in defaults
2. `~/.pr-dashboard/config.json` (or the path in `PRD_CONFIG`)
3. `PRD_*` environment variables
4. CLI flags (`--port`, `--lang`)

Example `~/.pr-dashboard/config.json`:

```json
{
  "port": 4747,
  "pollSeconds": 120,
  "staleDays": 3,
  "notify": true,
  "filter": "org:acme",
  "following": ["alice", "bob"],
  "lang": "en",
  "ide": "cursor",
  "claude": true,
  "reposDirs": ["~/dev"]
}
```

| Config key | Env variable | Default | Description |
| --- | --- | --- | --- |
| `port` | `PRD_PORT` | `4747` | Local HTTP port (`1`–`65535`) |
| `pollSeconds` | `PRD_POLL_SECONDS` | `120` | Polling interval in seconds (`15`–`3600`); automatically backs off when GitHub rate limit is hit or quota drops below 200 |
| `staleDays` | `PRD_STALE_DAYS` | `3` | Days before an idle PR or review request is flagged (`1`–`365`) |
| `notify` | `PRD_NOTIFY` | `true` | Enable desktop notifications (`true`/`false`, `1`/`0`) |
| `filter` | `PRD_FILTER` | `""` | Extra GitHub search qualifier appended to every query (e.g. `org:acme`) |
| `digestFilter` | `PRD_DIGEST_FILTER` | `""` | GitHub search scope for the Daily digest tab (e.g. `org:acme`; falls back to `filter` if it includes `org:`/`repo:`) |
| `digestAi` | `PRD_DIGEST_AI` | `"off"` | Optional local AI press-review summary provider for the Daily digest (`off`, `claude`, or `agent`; runs with tools disabled / read-only ask mode and caches locally) |
| `following` | `PRD_FOLLOWING` | `[]` | GitHub usernames to follow (array in JSON or comma-separated in env, max 20; also editable from the UI) |
| `lang` | `PRD_LANG` | auto | Force UI and notification language (`en` or `fr`) |
| `ide` | `PRD_IDE` | `null` | Opt-in IDE launcher for local repos: `cursor`, `code`, `code-insiders`, `idea`, `idea64`, `webstorm`, `pycharm`, `goland`, `rider`, `rubymine`, `phpstorm`, `clion`, `zed`, `subl` |
| `claude` | `PRD_CLAUDE` | `false` | Legacy shorthand for `actionAi: "claude"` (kept for backward compatibility) |
| `actionAi` | `PRD_ACTION_AI` | `"off"` | Opt-in interactive AI CLI buttons (`off`, `claude`, or `agent`) for `Review` on review/re-review cards and `Fix` on your PRs needing attention when a local clone is found |
| `ghActions` | `PRD_GH_ACTIONS` | `false` | Opt-in 1-click GitHub quick actions on your own PRs via `gh` (rerun failed CI jobs, update branch, mark ready for review / convert to draft) |
| `ticketUrlTemplate` | `PRD_TICKET_URL_TEMPLATE` | `""` | Optional issue tracker URL template containing `{key}` (e.g. `https://jira.example.com/browse/{key}`) to make detected ticket pills clickable |
| `reposDirs` | `PRD_REPOS_DIRS` | `[]` | Local parent directories scanned (depth 2) to match git remotes to `owner/repo` (array in JSON or path-delimiter-separated in env) |
| `repoPaths` | — | `{}` | Explicit `"owner/repo": "/path/to/clone"` overrides (takes priority over `reposDirs`) |
| — | `PRD_CONFIG` | `~/.pr-dashboard/config.json` | Custom path to the JSON config file |

### Local actions (IDE & Claude Code)

Local actions are **opt-in** and hidden until you configure `ide` and/or `claude` (plus `reposDirs` or `repoPaths` so PR Dashboard can match GitHub `owner/repo` names to your local clones via their git remotes):

- **Open in IDE**: adds a compact icon button on cards whose repository is found locally.
- **Claude Review**: on human *Review* and *Re-review* cards, opens a native terminal window running an interactive `claude` session (never unattended / never skips permission prompts) pre-seeded to inspect the PR with `gh` — works even without a local clone, and starts in your local repo when one is found.
- **Claude Fix**: on your *Needs attention* PRs that have a local clone, opens an interactive `claude` session in that repository with the branch name, PR number, and current blockers (failing CI jobs, conflicts, unresolved threads, changes requested).

Run `node server.js doctor` after updating `~/.pr-dashboard/config.json` to verify that your IDE, `claude` CLI, and local repositories are detected.

## Notifications by OS

- **Windows**: uses native Windows toast notifications via PowerShell out of the box. Clicking a notification opens the PR (or the failing CI job log).
- **macOS**: works out of the box with `osascript`, or with clickable notifications when `terminal-notifier` is installed (recommended):
  ```bash
  brew install terminal-notifier
  ```
- **Linux**: uses `notify-send` (`libnotify-bin` on Debian/Ubuntu, `libnotify` on Fedora/Arch).

If the OS notification tool is missing, the dashboard keeps running and logs a single warning instead of crashing. Verify notifications anytime with:

```bash
node server.js test-notify
```

## Security & privacy

- **No credential handling**: PR Dashboard never reads, stores, or passes GitHub tokens. All GitHub API requests go through your existing `gh` CLI session.
- **Zero dependencies**: no third-party npm packages are installed or loaded at runtime.
- **Localhost only**: the HTTP server binds strictly to `127.0.0.1`.
- **Hardened HTTP**: enforces a strict Content-Security-Policy (`default-src 'none'`, no inline scripts or styles), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, a static file allowlist, `Host` header validation against DNS rebinding, and `Origin` / `Sec-Fetch-Site` validation on `POST /api/refresh`, `POST /api/following`, `POST /api/action`, `POST /api/update/check`, `POST /api/update`, `POST /api/settings`, `POST /api/digest/refresh`, and `POST /api/digest/summary`.
- **Safe opt-in local actions**: IDE and Claude Code launchers are disabled by default, allowlist executable names (`lib/actions.js`), only act on PRs present in the current dashboard state, never expose local filesystem paths to the browser API, pass prompts via `0600` temp files (zero shell interpolation, untrusted PR titles omitted), and always launch Claude interactively without skipping permission checks. The optional Daily digest AI summary (`digestAi`, disabled by default) invokes `claude -p --tools ""` (all tools disabled) or `agent -p --mode ask` (read-only) with PR metadata passed over `stdin`.
- **Safe process control**: `stop` and `status` verify the target via `GET /api/health` (`app === "pr-dashboard"`) before signaling the PID.
- **Local data only**: PR state is kept in memory; the only files written are `~/.pr-dashboard/dashboard.log`, optional `~/.pr-dashboard/config.json`, `0600` `~/.pr-dashboard/events.json` (last 50 activity events), optional `0600` `~/.pr-dashboard/digest-summaries.json` cache when AI digest summaries are enabled, and temporary `0600` prompt files under `~/.pr-dashboard/prompts/` when AI CLI actions are used.

## Troubleshooting

- **Missing PRs from a SAML SSO organization**: GitHub silently omits organizations whose SAML SSO has not been authorized for the **GitHub CLI** OAuth app — no error is returned. Run `node server.js doctor` to check the **Visible orgs** line; if an org is missing, go to GitHub **Settings → Applications → Authorized OAuth Apps → GitHub CLI → Configure SSO** and authorize every organization you want to track (or run `gh auth refresh`).
- **Missing scopes**: run `node server.js doctor`. If `repo` or `read:org` is missing, run `gh auth refresh -s repo,read:org`.
- **macOS auto-start cannot find `gh`**: re-run `node server.js autostart install` from a terminal where `gh` is in your `PATH` so the LaunchAgent records the right `PATH`.
- **Logs**: check `~/.pr-dashboard/dashboard.log` when running in background mode.

## Limits

- Fetches up to **50** of your own open PRs (`author:@me`) and up to **30** PRs for each of the other two lists (`review-requested:@me` and `reviewed-by:@me`). *Following* loads up to **100** PRs, most recently updated first, and its title shows how many were not loaded. Use `filter` / `PRD_FILTER` (e.g. `org:acme`) if you need to scope results.
- Keeps the 50 most recent activity events in memory (reset on restart).

## Uninstalling

```bash
node server.js autostart uninstall
node server.js stop
```

Then delete the `~/.pr-dashboard` directory and the cloned `pr-dashboard` folder.

## License

[MIT](LICENSE)
