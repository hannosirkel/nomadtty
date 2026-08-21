# Upstream and the local delta

This repository is a maintained fork. It is developed here, not upstream.
Upstream contribution is not expected, so the local patch set is optimised for
maintenance in this repository.

| | |
| --- | --- |
| This fork | `https://github.com/hannosirkel/nomadtty` (the `origin` remote) |
| Upstream, per the catalogue | `https://github.com/nomadtty/nomadtty` |
| Upstream, per the repository's own content | `shifulegend/nomadtty` |
| Licence | PolyForm Shield 1.0.0 — see [`LICENSE`](../../LICENSE) |
| Third-party components | see [`NOTICE`](../../NOTICE) |

**Unresolved:** the catalogue entry and the repository's own content name
different upstreams. `README.md` badges, install URLs, the container image
(`ghcr.io/shifulegend/nomadtty`), and `install.sh`'s `NOMADTTY_REPO_URL` default
all point at `shifulegend/nomadtty`. `NOTICE` reads `Copyright (c) 2026
shifulegend`. The catalogue names `nomadtty/nomadtty`. Confirm which is upstream
before the first merge, and correct whichever is wrong.

## Licence obligations

NomadTTY is under **PolyForm Shield 1.0.0**, a source-available licence, not an
OSI-approved open-source one. Use, self-hosting, modification, and distribution
are permitted for any purpose, including commercial use, **except** to build a
product or service that competes with NomadTTY. The reasoning for the move from
MIT is in [`decision-log.md`](./decision-log.md).

Obligations this fork carries:

- Keep [`LICENSE`](../../LICENSE) intact. Do not relicense.
- Keep [`NOTICE`](../../NOTICE) current. `ttyd`, `xterm.js`, `tmux`, and nginx are
  bundled or depended on, stay under their own licences, and must stay credited.
- Add a `NOTICE` entry whenever a new third-party component is added.

## The local patch set

No `upstream` remote is configured. `origin` holds the complete history, 119
commits from the initial release, so this fork's `main` is not a thin patch series
on top of an upstream branch. Product development happens here.

The delta from any upstream is therefore the whole divergent history, plus the
governance files listed below.

## Governance files this repository adds

The `architecture` initiative added these. A future upstream merge should read
them as intentional, and none of them changes runtime behaviour.

| Path | What it is | Origin |
| --- | --- | --- |
| `AGENTS.md` | the single authoritative agent instruction file; the region between the `MANAGED ARCHITECTURE BASELINE` markers is generated | rewritten by this initiative |
| `CLAUDE.md` | generated pointer to `AGENTS.md`; holds no rule | generated |
| `.habit-hooks/config.toml` | generated coaching configuration | generated |
| `renovate.json` | extends the central Renovate preset | added |
| `docs/current/` | present-state documents, moved from `docs/ai/` | moved |
| `docs/current/invariants.md` | the hard invariants beyond the nine in `AGENTS.md` | extracted from `CLAUDE.md` |
| `docs/current/configuration.md` | environment variables and config-file rules | extracted from `.claude/rules/config.md` |
| `docs/current/infrastructure.md` | Docker, nginx, systemd, `install.sh` rules | extracted from `.claude/rules/infra.md` |
| `docs/current/testing.md` | test infrastructure and per-change verification | extracted from `.claude/rules/tests.md` |
| `docs/current/upstream.md` | this file | added |
| `docs/decisions/` | numbered decision records for new decisions | added |
| `.claude/skills/` | four Claude Code workflow skills; kept as a tool adapter | pre-existing, path references updated |

Do not regenerate `AGENTS.md`'s managed section, `CLAUDE.md`, or
`.habit-hooks/config.toml` by hand. Run:

```bash
~/app/architecture/tooling/universe sync-baseline nomadtty
~/app/architecture/tooling/universe audit nomadtty
```

## Files this repository removed

Removed by the consolidation in
[`docs/decisions/001`](../decisions/001-consolidate-agent-instructions-into-agents-md.md).
Every rule they held survives in `AGENTS.md` or `docs/current/`.

`gemini/GEMINI.md`, `.agents/rules/` (5 files), `.agents/workflows/` (3 files),
`.claude/rules/` (5 files), `.github/instructions/` (5 files),
`docs/ai/tool-sync-policy.md`, `docs/ai/session-start-checklist.md`,
`docs/ai/commit-log-guidance.md`.

## How to pull an upstream fix

There is no `upstream` remote. Add one before the first merge:

```bash
git -C ~/app/nomadtty remote add upstream <upstream-url>
git -C ~/app/nomadtty fetch upstream
```

Then, in a worktree, never on `main`:

```bash
git -C ~/app/nomadtty worktree add ~/app/.worktrees/nomadtty/upstream-merge \
  -b chore/upstream-merge origin/main
git -C ~/app/.worktrees/nomadtty/upstream-merge merge upstream/main
```

Expect conflicts in these places, and resolve them this way:

| Area | Resolution |
| --- | --- |
| `AGENTS.md`, `CLAUDE.md`, `.habit-hooks/config.toml` | keep this fork's version, then re-run `sync-baseline` |
| `docs/ai/**` reintroduced by upstream | move the content into the matching `docs/current/` file; do not restore the directory |
| An instruction file for Claude, Copilot, or Antigravity | do not restore it; fold any new rule into `AGENTS.md` or `docs/current/` |
| `docs/current/mistakes.md`, `decision-log.md`, `change-trace.md` | union both sides; these are append-only records |
| `server/**`, `src/**`, `tests/**` | ordinary code merge |

Then run the full verification in [`testing.md`](./testing.md) and
`~/app/architecture/tooling/universe audit nomadtty` before opening the pull
request.

## Known stale references

These still name the removed `docs/ai/` path. They are correct as history or are
outside the scope of the consolidation.

| Location | Why it stays |
| --- | --- |
| `mistakes.md`, `decision-log.md`, `change-trace.md` | append-only history; rewriting an entry would falsify the record |
| `install.sh`, `docker-entrypoint.sh` comments | code files, outside this initiative's allowed paths |
| `.github/prompts/*.prompt.md` (6 files) | outside this initiative's allowed paths under `.github/`; they also point at the removed `.github/instructions/`. Fix or remove them in follow-up work |
