# Review Record: <Capability Name>

*(Blackboard artifact maintained exclusively by `Critic/Validator`. Do not edit directly from other worker roles.)*

## Current Status

- **Phase / Task**: `<Phase 1: requirements.md | Phase 2: design.md | Phase 3: tasks.md | Task 2.1 (Red) | Task 2.2 (Green)>`
- **Iteration**: `<1/3>`
- **Verdict**: `<PASS | FAIL>`
- **Reviewed Artifacts**:
  - `<path/to/artifact>`

## Static Compliance Checklist

*(Mark `[x]` pass, `[ ]` fail, or `N/A` if not applicable to the current phase/task.)*

- [ ] **EARS & Traceability**: Numbered EARS criteria (`1.1`, `1.2`, ...), stable IDs, complete mapping across specs/tasks/tests.
- [ ] **Strict Scope & Glossary**: No unsolicited scope; Ubiquitous Language matches `docs/glossary.md` (Markdown table).
- [ ] **DDD Rules**: Rich domain model, cohesive DDD modules (`shared/` + `<capability>/`, no flat catch-all or cross-module internal coupling), aggregate boundaries, typed VO identities, domain events, no anemic/leaky models.
- [ ] **Hexagonal Dependencies**: Cycle-free layers (`domain` / `ports` / `application` / `adapters`); subdomain subpackages mirrored across layers; `adapters.out` grouped strictly by technical role (no config loaders or ephemeral registries in `persistence`); thin 1-to-1 `application` services.
- [ ] **Command-First & Pagination**: Mutating operations use validate -> persist -> `CommandStoredEvent` -> async handler; 2+ commands factor out shared lifecycle/store/replay/handler primitives instead of verbatim duplication; collection queries paginate (`pageNumber`, `pageSize`, deterministic sort).
- [ ] **OpenAPI & REST** *(if HTTP API)*: Contract-first `<openapi-spec>`, `*RequestPayload`/`*ResponsePayload`, `202 Accepted`, `ErrorResponsePayload`, stubs outside `./src`, `<http-examples-doc>` synced.
- [ ] **TDD & Testing Rules** *(Phase 4)*: Outside-in `ports.in` / `adapters.in.rest` tests, zero mocking, no direct domain behavior calls in `ports.in` tests, no weakened/skipped tests, polling assertions (no fixed sleeps).

## Blocking Findings

*(Any entry here requires `Verdict: FAIL` and must be resolved before advancing.)*

| ID | Artifact & Location | Requirement / Rule | Owner | Defect & Required Fix |
| :--- | :--- | :--- | :--- | :--- |
| `R-1` | `<file#L10-L20>` | `<1.2 / architecture.md>` | `<Specifier \| Architect \| Technical Lead \| Test Author \| Implementer>` | `<Concrete defect and exact fix criteria>` |

*(Write `None.` when `Verdict: PASS`.)*

## Non-Blocking Notes

*(Optional observations; do not block `PASS`.)*

- None.

## Review History

| Phase / Task | Iteration | Verdict | Summary |
| :--- | :--- | :--- | :--- |
| `<Phase 1>` | `1/3` | `<PASS \| FAIL>` | `<Brief outcome>` |
