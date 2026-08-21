# 001. Consolidate agent instructions into one AGENTS.md

- **Date:** 2026-08-21
- **Status:** accepted

## Context and problem statement

The repository carried four rival agent-instruction systems: `AGENTS.md`,
`CLAUDE.md` with `.claude/rules/`, `gemini/GEMINI.md` with `.agents/rules/` and
`.agents/workflows/`, and `.github/copilot-instructions.md` with
`.github/instructions/`. A fifth tree, `docs/ai/`, was declared the canonical
source of truth, and `docs/ai/tool-sync-policy.md` plus a "dynamic file rule" in
`CLAUDE.md` instructed every agent to keep all of them in agreement by hand.

Nine files stated the hard invariants, and they had already drifted. `CLAUDE.md`
listed seventeen. `gemini/GEMINI.md` listed nine, and its key-file table still
described the raw-`ttyd` deployment model that was replaced on 2026-07-30.
`.github/copilot-instructions.md` listed nine, also stale. An agent that read one
file got a different, partly wrong, set of rules from an agent that read another.
Synchronisation was manual, unverifiable, and paid on every session.

## Considered options

- **A. Keep the four systems and improve the sync policy.** Add a checker that
  compares the adapter files.
- **B. Make `AGENTS.md` the single authority and reduce each adapter to a
  pointer.** Move the detail into `docs/current/`.
- **C. Delete the adapters outright and keep only `AGENTS.md`.**

## Decision

Chose option B.

`AGENTS.md` is the one authoritative instruction file. It carries a generated
managed section owned by [`architecture`](https://github.com/hannosirkel/architecture),
the nine invariants an agent breaks in its first hour, the test commands, and a
map of `docs/current/`. `CLAUDE.md` is a generated pointer to it.
`.github/copilot-instructions.md` is a pointer to it. Every rule that was in an
adapter now lives once, in `AGENTS.md` or in `docs/current/`.

`.claude/skills/` stays, because a skill is an executable workflow, not a
restatement of a rule. `.agents/rules/`, `.agents/workflows/`,
`.github/instructions/`, and `gemini/GEMINI.md` are removed: Antigravity and
Copilot both read `AGENTS.md` natively, and the four `.agents/workflows/` files
duplicated the four skills under `.claude/skills/`.

## Rationale

Option A fails at the point it is needed. A checker can compare two files for
equality, but these files were deliberately different: each was a shortened,
tool-flavoured view of the same rules. There is no mechanical test for "says the
same thing in fewer words", so drift is only visible to a reader who compares all
nine by hand, which is the cost the policy was meant to remove. Nine copies of a
rule is nine chances to update eight of them.

Option C loses working behaviour. `.claude/skills/` holds four runnable workflows
that a runtime invokes; deleting them removes capability, not duplication.

Option B accepts one cost: an agent whose runtime does not read `AGENTS.md`
natively follows one extra hop through a pointer file. That is one indirection
paid once per session, against nine files kept in agreement by hand forever.

`docs/ai/` moved to `docs/current/` because the central
[documentation standard](https://github.com/hannosirkel/architecture/blob/main/standards/documentation.md)
gives present-state documents one home, and because "AI docs" is not a subject —
`mistakes.md` and `engineering-rules.md` are as useful to a human maintainer.
Content moved unchanged; only the path changed.

`docs/ai/tool-sync-policy.md` is deleted. It existed to keep four rival files in
agreement. There is one file now, so the policy has no subject.

The "dynamic file rule" is deleted. It instructed agents to self-update four
instruction trees without review. That is how the drift was produced.

## Consequences

- An agent reads one file and has the whole rule set. No sync step exists to skip.
- `mistakes.md`, `decision-log.md`, and `change-trace.md` keep every entry, at a
  new path. Nothing in them was rewritten.
- `decision-log.md` is now closed to new entries. New decisions are numbered
  records in this directory. The historical log stays append-only and readable.
- References to `docs/ai/` survive inside `mistakes.md`, `decision-log.md`, and
  `change-trace.md`, and inside `install.sh` and `docker-entrypoint.sh` comments.
  The first three are history and must not be rewritten. The last two are outside
  this change's scope. See [`upstream.md`](../current/upstream.md).
- The managed section of `AGENTS.md` is generated. Editing between its markers is
  overwritten on the next `sync-baseline` run.
- A future upstream merge sees added governance files. They are listed in
  [`upstream.md`](../current/upstream.md) so they read as intentional.
