# Domain-Driven Design (DDD) Rules

- **Ubiquitous Language**: Use `docs/glossary.md` and `.kiro/specs/` terms across packages, types, methods, commands, queries, events, and tests. Ban `Manager`, `Helper`, `Processor`, `ServiceImpl`, `Data`, `DTO` in `domain`/`ports`.
- **ACL**: Keep external API, messaging, and persistence models in `adapters`, translating at boundaries.
- **Aggregates (`domain`)**: Small transactional boundaries; access/mutate solely via Aggregate Root; reference other aggregates by typed Identity VO only (`ProjectId`); prefer one aggregate per transaction; coordinate cross-aggregate effects via Domain Events.
- **Entities**: Typed Identity VO equality; intention-revealing mutators (`complete(...)`, `assignTo(...)`); no public setters or mutable collections.
- **Value Objects**: Immutable, self-validating, structural equality, eager invariants; prefer VOs when identity is unneeded.
- **Domain Services**: Stateless pure rules spanning multiple aggregates/VOs; zero I/O or `ports.out`.
- **Domain Events**: Immutable, past-tense (`TaskCreated`) with typed VOs + timestamp (`CommandStoredEvent` is sole pipeline exception).
- **Factories / Reconstitution**: Static `create(...)` enforces creation rules/events; `reconstitute(...)` restores state without re-emitting creation events.
- **Policies / Specs**: Model complex eligibility/validation/transition rules explicitly in `domain`.
- **Repositories & Application**: `ports.out` repositories serve Aggregate Roots only (`Command` store is sole pipeline exception); zero SQL/ORM/transport types. Keep `application` thin (zero business rules; orchestrate per `architecture.md`, `command-handling.md`).
- **Reject**: Anemic Models, God Aggregates, cross-aggregate object refs, AR bypasses, framework/persistence leaks in `domain`/`ports`/`application`.
