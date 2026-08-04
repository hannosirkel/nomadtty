# NomadTTY — GitHub Copilot Instructions
<!-- adapter; canonical source of truth: docs/ai/ -->
<!-- last updated: 2026-08-04 -->

## Read this first
Before suggesting any code or plan, read these files in order:
1. `docs/ai/project-overview.md` — architecture, stack, terminology
2. `docs/ai/engineering-rules.md` — constraints you must follow
3. `docs/ai/mistakes.md` — do not repeat documented mistakes
4. `docs/ai/decision-log.md` — understand existing decisions
5. `docs/ai/session-start-checklist.md` — mandatory session ritual

## What this project is
NomadTTY is a mobile-friendly, agent-friendly terminal. `server/main.js` runs the
Session Manager UI/API and MCP server over one shared registry, spawning loopback-only
ttyd proxies attached to persistent tmux sessions. Docker, install.sh, and systemd use
this architecture; the toolbar remains dependency-free vanilla JS.

`SESSION_MANAGER_MANAGE_ALL_TMUX_SESSIONS=1` opts into discovering the service user's
existing tmux sessions; `SESSION_MANAGER_PRESERVE_TMUX_ON_SHUTDOWN=1` preserves tmux on
shutdown. Both default to `0`; set both for durable restarts. Close is destructive for
every listed session, including discovered sessions.

## Hard invariants — never violate
- `--writable` must be in every ttyd ExecStart/CMD.
- ttyd listens on `127.0.0.1` only. Never on `0.0.0.0`.
- sub_filter replacement string < 500 B total.
- `window._S.send('0' + bytes)` is how kb.js sends PTY input.
- Run `nginx -t` before every reload.
- Never use `sed s///` on nginx lines containing JS or URLs.
- Never push directly to `main`. All changes via branches and PRs.
- CI must pass (shellcheck + docker build) before merging.
- Keep `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md` current.

## Scoped instruction files — read what is relevant
- `.github/instructions/core.instructions.md` — modularity, code organisation
- `.github/instructions/docs.instructions.md` — documentation discipline
- `.github/instructions/tests.instructions.md` — verification checklists
- `.github/instructions/config.instructions.md` — env vars, configurability
- `.github/instructions/infra.instructions.md` — Dockerfile, nginx, systemd, install.sh

## Reusable prompts — use for repeated workflows
- `.github/prompts/start-session.prompt.md`
- `.github/prompts/plan-task.prompt.md`
- `.github/prompts/implement-task.prompt.md`
- `.github/prompts/review-changes.prompt.md`
- `.github/prompts/debug-failure.prompt.md`
- `.github/prompts/update-project-memory.prompt.md`

## Dynamic file rule
You must proactively update `docs/ai/**` and ALL adapter files whenever a durable
lesson is learned, a mistake is corrected, or architecture/workflows change.
See `docs/ai/tool-sync-policy.md` for the full sync protocol.
