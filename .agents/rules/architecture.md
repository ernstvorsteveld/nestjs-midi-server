# Architecture & Hexagonal Rules

4 layers: `domain/` (`model`, `services`), `application/`, `ports/` (`in`, `out`), `adapters/` (`in`, `out`).

## Layers

- `domain.model`: Entities, Aggregate Roots, VOs, Domain Events, Exceptions.
- `domain.services`: Pure stateless Domain Services (zero I/O).
- `ports.in` / `ports.out`: Driving interfaces + commands/queries/results; driven SPIs/repositories. Every collection/list/search query (excluding single-ID lookup) takes `pageNumber` (0-based, default `0`), `pageSize` (`1`–`100`, default `20`), and deterministic sort.
- `application`: Orchestration only; strict 1-to-1 per `ports.in` interface (never combine) + dedicated async command/event handlers (no `ports.in`).
- `adapters.in` / `adapters.out`: Driving adapters (`rest`, CLI, lifecycle, consumers) calling `ports.in`; driven adapters implementing `ports.out`, grouped strictly by technical role (`config`, `persistence`, `events`, `system`, external/hardware clients)—keep `persistence` strictly for stateful repositories/stores (never config loaders or ephemeral runtime registries).
- **Subdomain Subpackages**: Within `domain`, `ports`, and `application`, mirror the DDD modules (`shared/` + `<capability>/` per `ddd.md`) instead of flat catch-all directories.

## Cycle-Free Dependencies (Architecture-Test Enforced)

1. `domain.model` -> `domain.model` + stdlib (no I/O or 3rd-party libs).
2. `domain.services` -> `domain.model`, `domain.services` + stdlib (no I/O or 3rd-party libs).
3. `ports.in`, `ports.out` -> `domain.model` + stdlib (mutually independent; no `domain.services`/`application`/`adapters`/frameworks).
4. `application` -> `domain.model`, `domain.services`, `ports.in`, `ports.out` + stdlib (no `adapters`/frameworks).
5. `adapters.in` -> `ports.in` (+ exposed `domain.model`, generated REST types); never `adapters.out`, `ports.out`, or concrete `application`.
6. `adapters.out` -> `ports.out`, `domain.model`; never `adapters.in`, `ports.in`, or `application`.
7. Subdomain modules & adapters: `shared` never imports capability modules; sibling capability modules interact only via `shared`/Domain Events (no cross-module internal coupling); `adapters.out` subpackages match their technical role.

*(Wire concrete adapters/services and async event bus callbacks at a modular composition root split per capability/concern—avoiding a monolithic wiring file—or an `adapters.in` consumer.)*
