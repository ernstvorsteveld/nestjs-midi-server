# Code Organization Review

Review of the current `nestjs-midi-server` codebase structure, highlighting strengths and concrete opportunities to improve maintainability, navigability, and modularity while preserving the enforced 4-layer hexagonal architecture.

## What Works Well

- **Strict hexagonal boundaries**: Dependency rules across `domain/model`, `domain/services`, `ports/in`, `ports/out`, `application`, `adapters/in`, and `adapters/out` are cleanly maintained and automatically verified by `test/architecture/architecture.spec.ts`.
- **Framework isolation**: `domain`, `ports`, and `application` remain pure TypeScript with zero `@nestjs/*` or third-party I/O imports.
- **Ubiquitous language alignment**: Domain types, use cases, and tests consistently match `docs/glossary.md` and `.kiro/specs/`.

---

## Findings & Improvement Opportunities

### 1. Flat Layer Directories Instead of Capability / Subdomain Grouping

- **`src/domain/model/` (38 files in one flat directory)**: Mixes shared primitives (`CommandId`, `ButtonId`, `CommandStatus`, `PageRequest`, `DomainEvent`), light-control concepts, intensity control, and MIDI panel feedback. Grouping into cohesive subfolders (for example `shared/`, `light-control/`, `panel-feedback/` or `commands/`, `lights/`, `midi/`, `events/`) would significantly improve navigability without breaking `src/domain/model/**` layer checks.
- **`src/adapters/out/persistence/` (10 files mixing three concerns)**:
  - **Configuration readers** (`env-intensity-control-config.adapter.ts`, `env-panel-led-config.adapter.ts`, `json-light-catalog-config.adapter.ts`, `json-button-mapping-config.adapter.ts`) belong in `src/adapters/out/config/`.
  - **Ephemeral MIDI runtime state** (`in-memory-midi-self-echo-registry.ts`) fits better under `src/adapters/out/midi/` than persistence.
  - **Repositories** (`in-memory-*.repository.ts`, `json-file-*-command.repository.ts`) remain in `src/adapters/out/persistence/`.
- **`src/application/`, `src/ports/in/`, and `src/ports/out/`**: Also flat across both `light-control` and `midi-panel-feedback` capabilities; mirroring the subdomain grouping would make tracing a vertical slice straightforward.

### 2. Monolithic Composition Root (`src/app.module.ts`)

- `src/app.module.ts` has grown to **657 lines**, holding 22 local DI `Symbol` tokens, environment-variable parsing helpers, every outbound adapter factory, async event bus subscriptions, every application use-case factory, and inbound adapters in a single file.
- Splitting wiring into focused NestJS modules or provider-registration modules (e.g., config/persistence, light-control, midi-panel-feedback) would make application composition easier to read and evolve.
- **Token placement inconsistency**: `MIDI_SELF_ECHO_REGISTRY` is exported directly from `src/ports/out/midi-self-echo-registry.port.ts`, whereas all other outbound port DI symbols are declared privately inside `src/app.module.ts`.

### 3. Structural Duplication Across the Toggle and Intensity Command Pipelines

Because `ToggleLightCommand` and `AdjustLightIntensityCommand` were implemented in separate slices, substantial boilerplate is duplicated verbatim:

- **JSON file command repositories**:
  - `src/adapters/out/persistence/json-file-toggle-light-command.repository.ts` (253 lines)
  - `src/adapters/out/persistence/json-file-adjust-light-intensity-command.repository.ts` (271 lines)
  - Both repeat the serialized `writeQueue`, atomic temp-file write + rename, `ENOENT` handling, deterministic pending-command sort + pagination, and type-guard helpers. Extracting a shared internal `JsonFileCommandStore` helper inside `src/adapters/out/persistence/` would remove ~200 lines of duplicate plumbing.
- **Command aggregates**:
  - `src/domain/model/toggle-light-command.aggregate.ts` (200 lines)
  - `src/domain/model/adjust-light-intensity-command.aggregate.ts` (210 lines)
  - Both duplicate the `PENDING -> PROCESSED | FAILED` state machine, `copyValidDate`, `reconstitute` validation switch, `markProcessed`, and `markFailed`.
- **Pending command replay services**:
  - `src/application/replay-pending-toggle-light-commands.service.ts` (73 lines)
  - `src/application/replay-pending-adjust-light-intensity-commands.service.ts` (74 lines)
  - Nearly identical pagination-snapshot and `CommandStoredEvent` replay loops differing only by `CommandKind` and repository.
- **Command intake duplication**:
  - `src/application/receive-midi-input.service.ts` takes **9 constructor dependencies** because it re-implements command creation, persistence, and `CommandStoredEvent` publishing already performed by `src/application/submit-toggle-light-command.service.ts` and `src/application/submit-adjust-light-intensity-command.service.ts`.
- **Async command handlers**:
  - `src/application/toggle-light-command.async-handler.ts` (188 lines)
  - `src/application/adjust-light-intensity-command.async-handler.ts` (213 lines)
  - Duplicate in-flight `CommandId` deduplication, `try/catch/finally` failure recording, and error-message extraction.

### 4. Event Bus, Domain Errors, and Logging Consistency

- **Hardcoded event bus subscriptions**: `src/adapters/out/events/in-process-async-event-bus.adapter.ts` defines per-event methods (`subscribeToCommandStored`, `subscribeToLightToggled`) instead of a generic typed subscription by event type. Also note an inconsistency: `publish` already defers emission via `setImmediate`, and `subscribeToLightToggled` wraps handler invocation in a second `setImmediate`, while `subscribeToCommandStored` does not.
- **Centralized vs. per-class domain files**: `src/domain/model/errors.ts` places all 20 domain error classes in a single file, whereas every value object, aggregate, and event has its own file. Grouping errors by subdomain would align better with the rest of `domain/model/`.
- **Mixed logging approaches**: `src/adapters/in/*` uses NestJS `Logger`, while `src/application/*` and `src/adapters/out/*` scatter raw `console.info`, `console.warn`, and `console.error` calls.

### 5. Test Infrastructure Size & Duplicated Wiring

- **`test/ports/in/inbound-port-test-support.ts` (723 lines)**: Manually duplicates the entire composition graph from `src/app.module.ts`, meaning every new adapter or service has to be wired twice (also contains a stale comment referencing "wired incrementally in Slices 9-11"). Splitting fixture builders from wiring—or sharing a pure-TS wiring builder—would reduce maintenance overhead.
- **`test/architecture/architecture.spec.ts` (1,317 lines)**: Combines TypeScript AST parsing, path resolution, cycle detection, dependency assertions, and testing-convention checks in a single file. Extracting AST/graph utilities into a helper module (or splitting dependency vs. testing-convention specs) would improve readability.
- **Spec naming consistency**: `midi-panel-feedback.spec.ts` exists under both `test/ports/in/` and `test/adapters/in/lifecycle/`, whereas the other `test/ports/in/` suites follow a 1-to-1 `<use-case>.use-case.spec.ts` convention.

### 6. Repository & Dependency Hygiene

- **Unused runtime dependencies in `package.json`**: The following 8 dependencies have zero imports across `src/` and `test/`:
  - `got`, `https`, `JSON`, `s`, `service`, `undici`, `@nestjs/axios`, `@nestjs/event-emitter`
- **Leftover files**: `project.template.md` at the repo root and `.device_info/device-info.json.old`.
