# Design Document: <Capability Name>

## Overview

<Concise summary of how this capability fits into the project.>

## Architecture & Layer Mapping

*(Map these layers to the project's concrete package layout, placing types in DDD module subpackages (`shared/` + `<capability>/` per `ddd.md` and `architecture.md`) and grouping `adapters.out` strictly by technical role (`config`, `persistence`, `events`, `system`, external/hardware clients).)*

### Domain Core (`domain`)
- **Domain Model (`domain.model`)**:
  - **Aggregates / Entities**: <Types, identities, and state transitions>
  - **Value Objects**: <Immutable self-validating types and invariants>
  - **Domain Events / Pipeline Types / Exceptions**: <Business domain events, `CommandId` / `CommandStoredEvent` if mutating, and expressive domain exceptions>
- **Domain Services (`domain.services`)**: <Pure stateless domain services spanning multiple aggregates/value objects, or `None`>

### Ports (`ports`)
- **Inbound Ports (`ports.in`)**: <Use-case/query interfaces, commands, queries (`pageNumber`/`pageSize` for collection queries)>
- **Outbound Ports (`ports.out`)**: <Repository / event publisher / external SPI interfaces>

### Application Services (`application`)
- **Inbound Use-Case / Query Services**: <1-to-1 implementations of `ports.in` (command intake services and query services)>
- **Async Command Handlers** *(if mutating)*: <Dedicated handlers for `CommandStoredEvent` orchestrating `domain` + `ports.out`, wired via the composition root>

### Adapters (`adapters`)
- **Driving Adapters (`adapters.in`)**: <Entry points calling `ports.in` (e.g., `adapters.in.rest` controllers implementing generated OpenAPI interfaces)>
- **Driven Adapters (`adapters.out`)**: <Concrete implementations of `ports.out` grouped by technical role (`config`, `persistence`, `events`, `system`, external/hardware clients)>

## Error Handling & Invariants

| Requirement | Condition | Domain Exception / Result |
| :--- | :--- | :--- |
| 1.2 | <Invalid input or state> | <Exception / result> |

## Testing Strategy

- **Inbound Boundary Tests (Default)**:
  - **Inbound Ports (`ports.in`)**: Expressive tests mapped 1-to-1 to every EARS criterion (`1.1`, `1.2`, ...) invoking `ports.in` exclusively (using async polling assertions for async command handling; never fixed sleeps). No isolated unit tests by default and no code mocking.
  - **Complex Pure Domain Unit Tests** *(optional—only when genuinely complex pure domain logic exists)*: <List specific `domain` types/rules justifying isolated pure unit tests for approval, or `None`>
  - **HTTP APIs (`adapters.in.rest`)** *(if applicable)*: HTTP API tests verifying status codes (`200`, `202`, `4xx`, `5xx`), payloads, query parameters, and `ErrorResponsePayload` over real HTTP.
- **Real Wiring & External Systems**: Wire real `application`, `domain` core, and `adapters.out`.
  - Standard infrastructure (databases, message brokers, etc.): real containerized instances (list containers needed, or `None`).
  - External HTTP APIs: wire-level HTTP stubs (list stubbed endpoints, or `None`).
- **Architecture Tests**: Automated architecture checks confirming cycle-free hexagonal dependencies, subdomain module boundaries (`shared/` + `<capability>/`), `adapters.out` role placement, and inbound-boundary test conventions.
