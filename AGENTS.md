# AGENTS.md

Instructions for AI coding agents setting up, running, or modifying **PR Dashboard**.

## Installing & running for a user

1. **Zero dependencies**: do not run `npm install`. Node.js 20+ is the only runtime requirement.
2. **Never run `node server.js start` in a blocking shell** — always use the detached `background` command.
3. **Run diagnostics first**:
   ```bash
   node server.js doctor
   ```
   Handle any failing check before starting:
   - **`gh` missing**: install GitHub CLI (`winget install GitHub.cli` on Windows, `brew install gh` on macOS, or the distro package manager on Linux).
   - **`gh` not authenticated or missing `repo` / `read:org` scopes**: ask the user to run `gh auth login` (or `gh auth refresh -s repo,read:org`) interactively — never try to read or pass GitHub tokens yourself.
   - **Missing SAML SSO orgs**: inspect the **Visible orgs** line from `doctor`. If an organization the user works in is missing, ask them to authorize SAML SSO for **GitHub CLI** in GitHub **Settings → Applications → Authorized OAuth Apps → GitHub CLI → Configure SSO**.
   - **macOS notifications**: optionally suggest or install `brew install terminal-notifier` for clickable notifications (`osascript` works as a fallback).
4. **Start in the background and verify**:
   ```bash
   node server.js background
   node server.js status
   ```
5. **Optional follow-ups to offer the user**:
   - Test desktop notifications: `node server.js test-notify`
   - Optional configuration via the in-app **Settings** modal or `~/.pr-dashboard/config.json` (`filter`, `following`, `port`, `pollSeconds`, `staleDays`, `lang`, plus opt-in local actions `ide`, `claude`, `reposDirs`, `repoPaths`)
   - Auto-start on login (macOS/Linux only): `node server.js autostart install`. On Windows, **never** inspect or modify `Start Menu\Programs\Startup` from an agent shell (it triggers corporate EDR/AMSI persistence alerts) — just use `node server.js background` or let the user create a shortcut manually.
6. Tell the user to open **http://localhost:4747/** (or their configured port).

## Contributing & code conventions

- **Zero dependencies & no build step**: use only Node.js built-in modules (`node:*`).
- **Tests**: run `npm test` (`node --test`) after changes.
- **Security invariants**:
  - Never read, store, or transmit GitHub credentials directly — always delegate to `gh`.
  - Keep `127.0.0.1` binding, `Host` validation, static file allowlist, and `Origin` / `Sec-Fetch-Site` checks on mutating `POST` routes (`lib/http.js`).
  - Keep strict CSP (`default-src 'none'`): no inline `<script>`, `<style>`, `style="..."`, `on*=`, or `innerHTML` with untrusted data in `public/`.
  - Validate external URLs to `http:` / `https:` only and validate GitHub usernames strictly before embedding them in search queries.
  - Keep local actions (`lib/actions.js`, `POST /api/action`) strictly opt-in, IDE names allowlisted, local paths hidden from `/api/state`, prompts free of untrusted PR titles and shell interpolation, and Claude sessions strictly interactive (never `--dangerously-skip-permissions`).
- **Demo & test data**: never commit real usernames, organizations, PR titles, or local paths — use generic placeholders (`acme/*`, `alice`, `bob`, `carol`, `dependabot`, `example.com`) and keep `lib/demo.js` isolated from the user's `~/.pr-dashboard/config.json`.
