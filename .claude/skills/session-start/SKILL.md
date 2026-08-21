# Skill: session-start
<!-- Claude Code skill — invoke at the start of every session -->
<!-- last updated: 2026-08-21 -->

## Purpose
Ensures every session begins with full project context, avoiding repeated mistakes
and redundant decisions.

## Steps
1. Read `AGENTS.md`. It is the authoritative instruction file, and `CLAUDE.md`
   points at it.
2. Read `docs/current/invariants.md` — the rules that break the product.
3. Read `docs/current/mistakes.md` — scan all entries; note which apply to today's task.
4. Read `docs/current/engineering-rules.md` — know the constraints before writing code.
5. Read `docs/current/decision-log.md` and `docs/decisions/` — note decisions that
   constrain today's work.
6. Read `docs/current/change-trace.md` — what changed recently.
7. State a session summary:
   - Repository rules relevant to today (name 2–3 from `engineering-rules.md`)
   - Mistakes to avoid
   - Decisions that constrain the task
   - Open risks from `mistakes.md` or `project-overview.md`
   - Assumptions being made. A wrong assumption is a mistake.
8. Propose a plan before writing any code. State the scope, state what you will
   NOT change, list the files you expect to touch, and name the verification you
   will run.
