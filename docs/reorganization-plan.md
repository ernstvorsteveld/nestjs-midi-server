# Codebase Reorganization Plan

Action plan implementing the improvements identified in [code-organization-review.md](./code-organization-review.md) and aligned with the updated rules in `.agents/rules/` (`ddd.md`, `architecture.md`, `command-handling.md`, `testing.md`, `typescript-nestjs.md`).

All stages preserve 100% of existing EARS behavior and keep `npm run build && npm test` green.

---

## Stage 1 — DDD Modules & Outbound Adapter Roles (Point 1 + Errors from Point 4)

Partition `src/domain/model/`, `src/domain/services/`, `src/ports/in/`, `src/ports/out/`, and `src/application/` into cohesive DDD subpackages (`shared/`, `light-control/`, `midi-panel-feedback/`):

- **`shared/`**:
  - `domain/model/shared/`: `ButtonId`, `CommandId`, `CommandKind`, `CommandStatus`, `FailureReason`, `PageRequest`, `DomainEvent`, `CommandStoredEvent`, `LightState`, `LightToggledEvent` (or published event contract), `DomainError` + shared errors
  - `ports/out/shared/`: `ClockPort`, `CommandIdGeneratorPort`, `DomainEventPublisher`, `LoggerPort`
- **`light-control/`**:
  - `domain/model/light-control/`: `LightId`, `LightName`, `HueLight`, `LightCatalog`, `ActiveLight`, `ButtonMappingDefinition`, `ButtonMapping`, `DimmingCapability`, `LightIntensity`, `MinimumDimLevel`, `IntensityStep`, `IntensityDirection`, `IntensityButtonMapping`, `HueLightStatus`, `MidiVelocity`, `MidiInput`, `ToggleLightCommand`, `AdjustLightIntensityCommand`, light-control events & errors
  - `domain/services/light-control/`: `ButtonMappingResolver`, `MidiInputTriggerPolicy`
  - `ports/in/light-control/` & `ports/out/light-control/` & `application/light-control/`
- **`midi-panel-feedback/`**:
  - `domain/model/midi-panel-feedback/`: `IndicatorVelocity`, `MidiOutputDeviceFilter`, `SelfEchoSuppressionWindow`, `NoteOnIndicatorSignal`, `PanelLedConfiguration`, panel-feedback errors
  - `ports/in/midi-panel-feedback/` & `ports/out/midi-panel-feedback/` & `application/midi-panel-feedback/`

Reorganize `src/adapters/out/` strictly by technical role:

- `src/adapters/out/config/`: `env-intensity-control-config.adapter.ts`, `env-panel-led-config.adapter.ts`, `json-light-catalog-config.adapter.ts`, `json-button-mapping-config.adapter.ts`
- `src/adapters/out/persistence/`: `in-memory-active-light.repository.ts`, `in-memory-light-catalog.repository.ts`, `in-memory-panel-led-configuration.repository.ts`, `json-file-toggle-light-command.repository.ts`, `json-file-adjust-light-intensity-command.repository.ts`
- `src/adapters/out/midi/`: `midi-hardware-output.adapter.ts`, `in-memory-midi-self-echo-registry.ts`
- `src/adapters/out/events/`, `src/adapters/out/hue/`, `src/adapters/out/system/`

---

## Stage 2 — Modular Composition Root & DI Token Cleanup (Point 2)

- Introduce `src/composition/`:
  - `tokens.ts`: all internal outbound & async-handler DI `Symbol` tokens (remove `MIDI_SELF_ECHO_REGISTRY` from `ports/out`)
  - `env.helpers.ts`: `resolveEnvString`, `resolveOptionalEnvString`, `resolveMidiOutputEnabled`, `normalizeHueBridgeBaseUrl`
  - `shared-infrastructure.module.ts`: clock, command ID generator, logger, generic async event bus
  - `light-control.module.ts`: light-control config/persistence/Hue adapters, async handlers, use cases, REST controller + filter, MIDI input adapter, startup adapter
  - `midi-panel-feedback.module.ts`: panel-feedback config/persistence/MIDI output + self-echo registry, indicator sync async handler, startup adapter
- Slim `src/app.module.ts` down to importing `ConfigModule.forRoot({ isGlobal: true })` and the three composition modules.

---

## Stage 3 — Deduplicate Command Pipelines, Generic Event Bus & `LoggerPort` (Points 3 & 4)

- **Domain (`domain/model/shared/`)**: Extract shared `CommandLifecycle` state machine (`PENDING -> PROCESSED | FAILED`, date validation, `reconstitute` checks, `markProcessed`, `markFailed`) used by both `ToggleLightCommand` and `AdjustLightIntensityCommand`.
- **Persistence (`adapters/out/persistence/`)**: Extract generic `JsonFileCommandStore<TCommand, TRecord>` encapsulating serialized `writeQueue`, atomic temp-file write + rename, `ENOENT` handling, deterministic pending sort, and pagination.
- **Application**:
  - Extract shared pending-command replay pagination/publishing helper used by both replay services.
  - Reuse shared command-intake mechanics across `ReceiveMidiInputService`, `SubmitToggleLightCommandService`, and `SubmitAdjustLightIntensityCommandService` (reducing `ReceiveMidiInputService`'s 9 constructor dependencies).
  - Extract shared in-flight `CommandId` deduplication and error-boundary runner for async command handlers.
- **Event bus (`adapters/out/events/`)**: Replace hardcoded `subscribeToCommandStored` / `subscribeToLightToggled` with generic typed `subscribe(eventType, handler)` and a single `setImmediate` dispatch boundary.
- **Logging**: Add minimal `LoggerPort` (`ports/out/shared/logger.port.ts`) + pure-TS `ConsoleLoggerAdapter` (`adapters/out/system/console-logger.adapter.ts`), replacing scattered raw `console.*` calls in `application` and `adapters/out`.

---

## Stage 4 — Modularize `test/` & Strengthen Architecture Checks (Point 5)

- Split `test/ports/in/inbound-port-test-support.ts` into focused helpers under `test/support/`:
  - `polling.ts` (`waitForCondition`)
  - `fixtures.ts` (temp JSON catalog/mapping/command file builders & readers)
  - `wiring.ts` (reusing composition-root wiring rather than duplicating the full wiring graph)
  - Remove stale slice comments.
- Mirror capability subpackages under `test/ports/in/` (`light-control/`, `midi-panel-feedback/`) and eliminate duplicate `midi-panel-feedback.spec.ts` basenames across `ports/in` and `adapters/in/lifecycle`.
- Split `test/architecture/architecture.spec.ts` into:
  - `ts-module-graph.ts` (shared TypeScript Compiler API AST/graph utilities)
  - `hexagonal-dependencies.spec.ts` (including checks for `src/composition/**`, `shared/` + `<capability>/` boundaries, and `adapters/out/` technical-role placement)
  - `testing-conventions.spec.ts` (no mocking, no forbidden domain methods in `ports/in`, no fixed sleeps)

---

## Stage 5 — Living Spec Sync & Optional Hygiene Cleanup (Point 6)

- Sync `.kiro/specs/light-control/design.md` and `.kiro/specs/midi-panel-feedback/design.md` with the updated directory layout, `src/composition/`, shared primitives, `LoggerPort`, and test structure.
- **Optional Point 6 cleanup** *(requires explicit user permission per `safety.md`)*:
  - Remove the 8 unused runtime dependencies from `package.json` (`got`, `https`, `JSON`, `s`, `service`, `undici`, `@nestjs/axios`, `@nestjs/event-emitter`), update `project.md`, and run `npm install` to sync `package-lock.json`.
  - Delete `.device_info/device-info.json.old` (and optionally `project.template.md`).
