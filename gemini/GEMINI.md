# NomadTTY — Antigravity (Gemini) Global Rules
<!-- adapter; canonical source of truth: docs/ai/ -->
<!-- last updated: 2026-08-04 -->

## Session start (mandatory)
Before planning or coding, read in this order:
1. `docs/ai/project-overview.md`
2. `docs/ai/engineering-rules.md`
3. `docs/ai/mistakes.md` — never repeat a documented mistake
4. `docs/ai/decision-log.md`
5. `docs/ai/session-start-checklist.md`

Then state: relevant rules, mistakes to avoid, constraining decisions, assumptions.

## What this project is
NomadTTY is a mobile-friendly, agent-friendly terminal. `server/main.js` runs the
Session Manager UI/API and MCP server over one shared registry, spawning loopback-only
ttyd proxies attached to persistent tmux sessions. Docker, install.sh, and systemd use
this architecture; the toolbar remains dependency-free vanilla JS.

`SESSION_MANAGER_MANAGE_ALL_TMUX_SESSIONS=1` opts into discovering the service user's
existing tmux sessions; `SESSION_MANAGER_PRESERVE_TMUX_ON_SHUTDOWN=1` preserves tmux on
shutdown. Both default to `0`; set both for durable restarts. Close is destructive for
every listed session, including discovered sessions.

## Hard invariants
- `--writable` must be in every ttyd ExecStart/CMD. (mistakes.md [2026-06-20-001])
- ttyd listens on `127.0.0.1` only.
- sub_filter replacement string < 500 B. (mistakes.md [2026-06-20-004])
- `window._S.send('0' + bytes)` is how kb.js sends PTY input.
- `nginx -t` before every reload.
- Never `sed s///` on lines containing JS or URLs. (mistakes.md [2026-06-20-006])
- Never push directly to `main`. All changes via branches and PRs.
- CI must pass (shellcheck + docker build) before merging.
- Keep `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md` current.

## Key files
| File | Role |
|------|------|
| `src/kb.js` | Touch keyboard toolbar (~260 lines IIFE vanilla JS) |
| `nginx/ttyd.conf` | nginx vhost + sub_filter injection |
| `systemd/ttyd.service` | ttyd with tmux persistence |
| `Dockerfile` | Multi-arch ubuntu:24.04 image |
| `install.sh` | Debian/Ubuntu one-command installer |
| `public/*.{svg,png,webmanifest}`, `public/robots.txt` | Favicon/icons/manifest/robots — branding+SEO assets (see `docs/ai/decision-log.md`'s 2026-07-29 branding entry) |
| `scripts/generate-icons.mjs` | Regenerates favicon/icon assets (pure Node core, no deps) |
| `docs/ai/` | Canonical shared project memory |
| `.agents/rules/` | Detailed Antigravity rule files |
| `.agents/workflows/` | Reusable Antigravity workflows |

## Scoped rules
- `.agents/rules/core.md` — modularity, code organisation
- `.agents/rules/docs.md` — documentation discipline
- `.agents/rules/tests.md` — verification checklists
- `.agents/rules/config.md` — env vars, configurability
- `.agents/rules/infra.md` — Dockerfile, nginx, systemd, install.sh

## Dynamic file rule
Proactively update `docs/ai/**` and ALL adapter files when durable lessons are
learned. Do not wait to be asked. See `docs/ai/tool-sync-policy.md`.
