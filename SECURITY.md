# Security Policy

## Reporting a Vulnerability

Please report security vulnerabilities privately through **GitHub Security Advisories** on this repository (Security tab → Advisories → Report a vulnerability). Do not open public issues for security reports.

## Scope & Design Notes

- `pr-dashboard` has zero runtime npm dependencies.
- It never reads, stores, or transmits GitHub credentials directly — all API calls go through the authenticated `gh` CLI.
- The local HTTP server binds exclusively to `127.0.0.1` and enforces strict Host, Origin, `Sec-Fetch-Site`, and Content-Security-Policy checks.
