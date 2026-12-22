---
name: spec-orchestrator
description: >-
  Execution runbook for `.agents/rules/orchestration.md`. Use whenever orchestrating spec phases,
  static reviews, TDD slices, or runtime verification across isolated workers under
  `.kiro/specs/<capability-name>/`.
---

# Spec-Driven Orchestrator-Worker Execution Runbook

Tool-agnostic protocol for `.agents/rules/orchestration.md`. Spec authoring rules live in `.agents/skills/kiro-sdd/SKILL.md`. Templates: [review-template.md](./resources/review-template.md) (`review.md`) and [verification-template.md](./resources/verification-template.md) (`verification.md`).

## Orchestrator & Worker Index

- **`Orchestrator` (Main Session)**: Owns state, scoping, worker dispatch, retries, and user approvals. May read all workspace/spec files; may write only `[x]` check-offs in `tasks.md`; delegates all commands and authoring.
- **Isolated Workers**: Role boundaries, read/write/command permissions, guardrails, and done criteria live in `.agents/agents/`:

| Role | Role File | Primary Output |
| :--- | :--- | :--- |
| **`Specifier`** | `.agents/agents/specifier.md` | `requirements.md`, `docs/glossary.md` |
| **`Architect`** | `.agents/agents/architect.md` | `design.md`, `<openapi-spec>` |
| **`Technical Lead`** | `.agents/agents/technical-lead.md` | `tasks.md` |
| **`Critic/Validator`** | `.agents/agents/critic-validator.md` | `review.md` |
| **`Test Author`** | `.agents/agents/test-author.md` | Inbound tests, harness, task-scoped `ports` |
| **`Implementer`** | `.agents/agents/implementer.md` | Production code, `<http-examples-doc>` |
| **`Runtime Tester/Verifier`** | `.agents/agents/runtime-verifier.md` | `verification.md` |

## Strict Handoff Contract

Pass each isolated worker **only** the structured dispatch block below—never chat transcripts, prior worker reasoning, or opinions (all state lives on disk):

```text
Role: .agents/agents/<role>.md
Capability: <capability-name>
Phase / Task: <Phase 1-3 | Task ID(s)>
Iteration: <1/3 | 2/3 | 3/3>
Goal / Trigger: <user goal (Phase 1) | resolve blocking findings in review.md/verification.md | execute task slice>
Read: <exact file paths, plus active stack rules in AGENTS.md if applicable>
Write (scope): <target file paths or areas>
Commands (allowed): <allowlisted or user-approved commands | None>
```

## Orchestrator State Machine

### 0. Autonomy & Escalation Scope
Regular workspace edits and allowlisted build/test/codegen commands execute autonomously under `safety.md` without pausing per phase or slice. Pause for user permission **only** when:
- Project preflight fails (missing/incomplete `project.md`, missing `docs/glossary.md`, or missing stack rule matching the repo's language/framework).
- Seeking Phase 1 (`requirements.md`) or Phase 2 (`design.md` + `<openapi-spec>`) approval.
- A task requires a `safety.md` permission-gated action (sensitive file/dependency/build config change, file deletion, or non-allowlisted command).
- Spec drift occurs or a Critic/Verifier gate still fails at `3/3`.

### 0.5 Project Preflight (Before Phase 1)
Before asking feature-clarification questions or dispatching `Specifier`, verify:
1. `project.md` exists at project root with no unresolved `<...>` placeholders.
2. `docs/glossary.md` exists as a Markdown table.
3. `AGENTS.md` / `extras.md` includes a stack rule matching the repository's language and framework.

If any check fails, halt feature intake and propose completing `.agents/skills/project-bootstrap/SKILL.md` first (including authoring a new stack rule and `<stack>-bootstrap` skill if none exists for the repo's stack).

### 1. Spec Gate Pipeline (Phases 1–3, Including Updates)
Run in order: `Specifier` (`requirements.md`) -> `Architect` (`design.md`, `<openapi-spec>`) -> `Technical Lead` (`tasks.md`):
1. **Generate/Revise**: Dispatch phase Generator with upstream specs + user goal (or `review.md` on iter 2–3).
2. **Critique**: Dispatch `Critic/Validator` (`review.md` `PASS | FAIL`).
3. **Gate**: `FAIL` & iter `< 3` -> loop to step 1; `FAIL` at `3/3` -> escalate; `PASS` ->
   - **Phases 1 & 2**: Present for explicit user approval (user revisions reset to `1/3` and re-run Generator -> Critic).
   - **Phase 3 (`tasks.md`)**: Auto-proceed immediately into the TDD Slice Pipeline unless the user explicitly requested to review `tasks.md` first.

### 2. TDD Slice Pipeline (`tasks.md` in Order — Continuous Autonomous Execution)
Execute all remaining slices in `tasks.md` continuously without stopping between slices:
1. **Red**: `Test Author` writes task-scoped port/harness contracts + failing inbound tests for the vertical slice. *(Optional: dispatch `Critic/Validator` after Red only for high-risk/new boundaries, or run an allowlisted Red failure check.)*
2. **Green/Refactor**: `Implementer` writes minimal prod code (+ `<http-examples-doc>`) & refactors without altering tests (flags test/spec defects to Orchestrator), keeping any local runs slice-scoped.
3. **Parallel Gate (`Critic` + `Verify`)**: Dispatch `Critic/Validator` (auditing both Red tests and Green code -> `review.md`) and `Runtime Tester/Verifier` (running full allowlisted test/arch suites -> `verification.md`) **in parallel**. On `FAIL`, route by defect owner (`Test Author` | `Implementer`) and re-run affected gate(s) (max 3).
4. **Check Off**: Orchestrator marks `[x]` in `tasks.md` only when both `review.md` and `verification.md` report `PASS`, then continues directly to the next slice until all slices are complete.

## Escalation (`3/3` Still `FAIL`)

Halt and report to user: (1) phase/task ID (`3/3`), (2) links to `review.md`/`verification.md` with blocking defects, (3) concrete resolution options.
