---
name: kiro-sdd
description: >-
  Runbook for authoring Kiro Spec-Driven Development artifacts (`requirements.md`, `design.md`,
  `tasks.md`) under `.kiro/specs/<capability-name>/` and `docs/glossary.md`. Use `spec-orchestrator`
  for critic gates, approvals, and TDD execution.
---

# Kiro SDD Authoring Runbook

Defines **what** goes into living specs under `.kiro/specs/<capability-name>/`. Run worker delegation, critic/approval gates, and TDD execution via `.agents/skills/spec-orchestrator/SKILL.md`.

## Directory Layout

```text
docs/glossary.md                         # Shared Ubiquitous Language (Markdown table)
.kiro/specs/<capability-name>/
├── requirements.md                      # Phase 1: User stories + numbered EARS
├── design.md                            # Phase 2: DDD/Hexagonal/error/test mapping
├── tasks.md                             # Phase 3: Ordered TDD slices -> EARS IDs
├── review.md                            # Static review & verdict (spec-orchestrator)
└── verification.md                      # Runtime verification (spec-orchestrator)
```

## Phase 1: Requirements (`requirements.md`)

1. Use [requirements-template.md](./resources/requirements-template.md).
2. Write problem-space user stories (`As a ..., I want ..., so that ...`) with zero architecture/framework details.
3. Express every acceptance criterion in **EARS**:
   - Ubiquitous: `The <system> shall <response>.`
   - Event-driven: `WHEN <trigger>, the <system> shall <response>.`
   - State-driven: `WHILE <state>, the <system> shall <response>.`
   - Unwanted: `IF <condition>, THEN the <system> shall <response>.`
   - Optional: `WHERE <feature>, the <system> shall <response>.`
4. Number criteria (`1.1`, `1.2`, ...) separated by blank lines (so Markdown renders each criterion individually rather than collapsing them into one paragraph) for 1-to-1 traceability; add new/refined terms to `docs/glossary.md` Markdown table.

## Phase 2: Design (`design.md` + `<openapi-spec>`)

1. Use [design-template.md](./resources/design-template.md).
2. Map approved EARS criteria onto `ddd.md`, `architecture.md`, `command-handling.md`, and `testing.md`: `domain.model`/`domain.services` (incl. `CommandId`/`CommandStoredEvent`), `ports.in`/`ports.out` (paginated collection queries), `application` (1-to-1 services + async command handlers), `adapters.in`/`adapters.out`, error table, and test strategy (explicitly justify any complex pure `domain` unit tests).
3. If REST applies, update `<openapi-spec>` per `.agents/skills/openapi-rest/SKILL.md` before Phase 3.

## Phase 3: Tasks (`tasks.md`)

1. Use [tasks-template.md](./resources/tasks-template.md).
2. Slice the design into coarse, cohesive outside-in TDD vertical slices (avoid micro-slicing per single EARS criterion or layer): shared port contracts/harness and contract/schema fixtures upfront -> 1 vertical slice per inbound use-case/port combining happy path + edge/error EARS (`ports.in` Red tests + `domain`/`application`/`adapters.out` Green/Refactor, ~3–6 related EARS IDs per slice) -> cohesive REST adapter slice(s) (stubs + `adapters.in.rest` tests + controller + `<http-examples-doc>`, if REST) + architecture verification.
3. Cite EARS IDs on every task (`_Requirements: 1.1, 1.2_`).

## Updating Existing Capabilities

1. Locate the single owning `.kiro/specs/<capability-name>/` (never duplicate invariants).
2. Update `requirements.md` and `docs/glossary.md` in place (keep IDs stable; mark obsolete `*(Retired)*` unless renumbering is requested, syncing all refs).
3. Update `design.md` (and `<openapi-spec>` if REST changes) in place as needed.
4. Append an incremental TDD section to `tasks.md` citing added/changed EARS IDs; execute via `spec-orchestrator`.
