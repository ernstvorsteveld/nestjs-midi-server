# Spec-Driven Development (Kiro SDD) Rules

Author living specs under `.kiro/specs/<capability-name>/` per `.agents/skills/kiro-sdd/SKILL.md`; run gates/execution per `orchestration.md`.

## 3-Phase Spec Artifacts

Produce artifacts in order before writing tests/code (explicit user approval required on Phases 1 and 2; Phase 3 is Critic-gated and auto-proceeds into TDD unless user review is requested):

1. **`requirements.md`** *(user approval)*: User stories + numbered EARS (`WHEN`, `IF ... THEN`, `WHILE`, `The system shall`).
2. **`design.md`** *(user approval)*: DDD/Hexagonal/error/test mapping (+ `<openapi-spec>` if REST, approved before `tasks.md`).
3. **`tasks.md`** *(Critic-gated; auto-proceed unless review requested)*: Ordered TDD checklist (`- [ ] 1.`, `- [ ] 1.1`) citing EARS IDs (`_Requirements: 1.1_`).

## Living Spec Conventions

- **Domain capability**: Group by lasting capability (`task-lifecycle`), never tickets/PRs; one owning `requirements.md` per invariant.
- **Shared glossary**: Keep Ubiquitous Language in `docs/glossary.md` Markdown table (no bullets; no `## Glossary` in `requirements.md`).
- **Update in place**: Update owning specs in place on changes/bugs and append incremental TDD tasks.
- **Stable IDs**: Keep EARS IDs stable (mark obsolete `*(Retired)*`); renumber only if requested, syncing all refs.
- **Spec sync**: Stop and update specs with approval if assumptions change.
