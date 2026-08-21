# NomadTTY — AGENTS.md

<!-- BEGIN MANAGED ARCHITECTURE BASELINE -->
<!-- Generated from hannosirkel/architecture. Do not edit inside these markers.
     Regenerate with: tooling/universe sync-baseline nomadtty -->

Governed by [`architecture`](https://github.com/hannosirkel/architecture).

| | |
| --- | --- |
| Profile | `fork-public` |
| Visibility | declared public, currently public |
| Public-safe required | yes |
| Languages | typescript, shell |

**Standards that apply here.** Read a standard before you change something it
governs.

- [Agent operation](https://github.com/hannosirkel/architecture/blob/main/standards/agent-operation.md) — worktrees, branches, multi-agent safety, delegation
- [Security](https://github.com/hannosirkel/architecture/blob/main/standards/security.md) — secrets, public and private boundaries, workflow hardening
- [Code quality](https://github.com/hannosirkel/architecture/blob/main/standards/code-quality.md) — gates, coaching, testing, review cutoff
- [Repository contract](https://github.com/hannosirkel/architecture/blob/main/standards/repository-contract.md) — required files, profiles, skills
- Language standards: [typescript](https://github.com/hannosirkel/architecture/blob/main/standards/languages/typescript.md), [shell](https://github.com/hannosirkel/architecture/blob/main/standards/languages/shell.md)

**Never commit to a default branch.** Work in `~/app/.worktrees/nomadtty/<task>`,
branch from `origin/main`, and open a pull request.

**This repository must be safe to publish.** Never commit a password, token, key, kubeconfig,
rendered Secret, or live export. No repository here holds a secret value, and a
private one is no exception.

**Run `habit-hooks` before declaring an edit done.** If it is not on `PATH`:

```bash
uv tool install "habit-hooks[python,typescript]"
```

Name every language in that one command. A later install naming a different
extra silently replaces this one. Then re-run `habit-hooks`.

<!-- END MANAGED ARCHITECTURE BASELINE -->

## What this repository is

NomadTTY is a mobile-friendly, agent-friendly web terminal. `server/main.js` runs the
Session Manager UI/API and an MCP server over one shared registry, and spawns
loopback-only `ttyd` proxies attached to persistent `tmux` sessions. Docker,
`install.sh`, and systemd all ship this one architecture. The toolbar (`src/kb.js`)
stays dependency-free vanilla JS.

This repository owns the terminal, the toolbar, the Session Manager, the MCP server,
and its own deployment scripts. It does not own `ttyd`, `xterm.js`, `tmux`, or nginx.

It is a maintained fork. See [`docs/current/upstream.md`](./docs/current/upstream.md).

## Before you change code

1. Read [`docs/current/invariants.md`](./docs/current/invariants.md) — the rules that
   break the product.
2. Read [`docs/current/mistakes.md`](./docs/current/mistakes.md) — never repeat one.
3. Read [`docs/current/engineering-rules.md`](./docs/current/engineering-rules.md).

State your scope, what you will not change, and your assumptions before you start.
A wrong assumption is a mistake.

## Invariants an agent breaks in its first hour

1. `--writable` is in every `ttyd` spawn (`spawnSession()`), always. mistakes.md
   [2026-06-20-001].
2. `ttyd` binds `127.0.0.1` only, never `0.0.0.0`. nginx owns network exposure.
3. `src/kb.js` sends PTY input as `window._S.send('0' + bytes)`. Do not bypass it.
4. Run `nginx -t` before every `systemctl reload nginx`.
5. Never use `sed s///` on a line containing JS or a URL. Use a heredoc rewrite.
   mistakes.md [2026-06-20-006].
6. `server/session-manager.js` must keep running standalone
   (`node server/session-manager.js`) with unchanged behaviour.
   `tests/playwright.config.js` depends on exactly that.
7. `server/mcp/**` must never boot bound to a non-loopback host without
   `MCP_AUTH_TOKEN` set, or an explicit `MCP_ALLOW_INSECURE=1`. See `server/mcp/auth.js`.
8. Every `tmux`/`ps`/`ss` call in `server/mcp/tmux.js` uses `execFile`/`execFileSync`
   with an argv array. Never `exec`, never `shell: true`.
9. Shell scripts start with `set -euo pipefail` and fail loudly to stderr.

The rest are in [`docs/current/invariants.md`](./docs/current/invariants.md). Change one
only with a new record in [`docs/decisions/`](./docs/decisions/).

## Test and check

```bash
npm ci                                   # root: server runtime deps
cd tests && npm ci && npx playwright test # 87 tests, must stay 87/87
shellcheck install.sh docker-entrypoint.sh
docker build -t nomadtty-test .
```

The Playwright suite needs `ttyd` and `tmux` on `PATH`. Without them it cannot run.
CI runs all four (`.github/workflows/ci.yml`). Never skip or disable a check.

## Where things live

| Path | Holds |
| --- | --- |
| `docs/current/` | how it works today: invariants, engineering rules, configuration, infrastructure, testing, project overview, upstream delta |
| `docs/current/mistakes.md` | every documented mistake, newest first |
| `docs/current/decision-log.md` | the historical decision log, append-only, closed to new entries |
| `docs/decisions/` | numbered records for new decisions |
| `docs/current/change-trace.md` | the change record; add an entry before you commit |
| `docs/issues/` | known problems with no active plan |

`.claude/skills/` is a Claude Code adapter. It adds no rule of its own.
`.github/copilot-instructions.md` points here. There is no other instruction file.
