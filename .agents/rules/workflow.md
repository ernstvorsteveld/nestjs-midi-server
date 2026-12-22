# Workflow Rules

## Development Order

0. **Preflight**: Before gathering feature details or starting Phase 1, verify `project.md` exists with no `<...>` placeholders, `docs/glossary.md` exists, and `AGENTS.md`/`extras.md` includes a stack rule matching the repo's language/framework. If any is missing or unmatched, stop and propose bootstrapping via `.agents/skills/project-bootstrap/SKILL.md` first.
1. **Spec first**: Complete and get explicit user approval for `.kiro/specs/<capability-name>/` (`sdd.md`, `orchestration.md`) before writing tests or code.
2. **Red**: Write failing inbound-boundary tests (`testing.md`; Red static critique optional per `orchestration.md`).
3. **Green -> Refactor -> Verify**: Implement minimal code, refactor without weakening tests, pass static critique and runtime verification, then check off `[x]` in `tasks.md` (`orchestration.md`).

## Change Control

- **Dependencies**: Never add, remove, or change plugin/library versions without explaining why and getting explicit approval.
- **Strict scope**: Do only what is asked; never invent unsolicited features/details without asking. Keep specs, files, and responses concise.
