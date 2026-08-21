# Contributing to NomadTTY

Thanks for your interest. This doc explains how to contribute effectively — including working with the AI-agent infrastructure that actively maintains this repo.

## Workflow

All changes go to `main` via a pull request. Direct pushes to `main` are not allowed.

1. Fork the repo and create a feature branch (`git checkout -b feat/my-change`).
2. Make your change. Keep PRs small and focused on one thing.
3. Verify your change per the checklist below.
4. Open a PR against `main` with the provided template filled in.

## Working with AI agents

This repo uses **Claude Code**, **GitHub Copilot**, and **Google Antigravity** as active development agents. If you are one of these agents, or are using one:

- **Start every session** by reading `AGENTS.md`. It is the one authoritative instruction file. `CLAUDE.md` and `.github/copilot-instructions.md` are pointers to it and hold no rule of their own.
- The detail lives in `docs/current/`. Update the one file that owns a fact — never restate it in a second file. See `docs/decisions/001-consolidate-agent-instructions-into-agents-md.md`.
- Never repeat a mistake documented in `docs/current/mistakes.md`.

## Coding rules (short version)

Full rules in `docs/current/engineering-rules.md` and `docs/current/invariants.md`.

- `src/kb.js` is a single IIFE. No imports, no bundler, no dependencies.
- Functions < 30 lines. New keys go in the `NAV`/`FK`/`FK_CODES` tables.
- Shell scripts: `set -euo pipefail`; clear stderr messages; pass `shellcheck`.
- nginx: always `nginx -t` before reload. Never `sed` on lines containing JS or URLs.
- `--writable` must appear in every ttyd `ExecStart`/`CMD`. This is non-negotiable.
- No hardcoded ports or domains — use `TTYD_PORT` and `NOMADTTY_HOST` env vars.

## Verification before submitting

| Changed file | What to verify |
|---|---|
| `src/kb.js` | Toolbar renders; zero console errors; ESC/CTRL/Fn work; visualViewport resize works on mobile |
| `nginx/ttyd.conf` | `nginx -t` passes; `curl` confirms `kb.js` and `viewport` are injected |
| `install.sh` | `shellcheck install.sh` zero errors |
| `Dockerfile` | `docker build` succeeds; container serves terminal on port 80 |

## Documentation

- Update `docs/current/change-trace.md` for every notable change.
- Add a numbered record in `docs/decisions/` if an architectural decision was made. `docs/current/decision-log.md` is the historical log and is closed to new entries.
- Update `docs/current/mistakes.md` immediately if you found and fixed a mistake.
- Update `README.md` if behaviour, keyboard layout, or architecture changed.
- Update `CHANGELOG.md`'s `[Unreleased]` section for every user-facing change.

## Commit style

```
type(scope): short imperative description

Longer explanation if needed.
```

Types: `feat`, `fix`, `chore`, `docs`, `refactor`. Scope examples: `kb.js`, `nginx`, `install`, `docker`.

## License

NomadTTY is licensed under [PolyForm Shield 1.0.0](https://polyformproject.org/licenses/shield/1.0.0)
(see [LICENSE](LICENSE)) — free for any use except building a competing product or
service. By submitting a pull request, you agree your contribution is licensed under
these same terms and that the project maintainer may distribute it as part of NomadTTY
under this or a future license for the project.

## Security issues

Do **not** open a public issue for security vulnerabilities. See [SECURITY.md](SECURITY.md).
