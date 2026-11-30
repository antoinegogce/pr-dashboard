# Security Policy

## Reporting a Vulnerability

Please report security vulnerabilities privately through **GitHub Security Advisories** on this repository (Security tab → Advisories → Report a vulnerability). Do not open public issues for security reports.

## Scope & Design Notes

- `pr-dashboard` has zero runtime npm dependencies.
- It never reads, stores, or transmits GitHub credentials directly — all API calls go through the authenticated `gh` CLI.
- The local HTTP server binds exclusively to `127.0.0.1` and enforces strict Host, Origin, `Sec-Fetch-Site`, and Content-Security-Policy checks.
- Optional local actions (IDE launcher and interactive Claude Code sessions) are disabled by default, allowlist executable IDs, validate target PRs against live server state, never expose local filesystem paths to `/api/state`, and avoid shell interpolation or unattended permission bypasses.
