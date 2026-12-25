# Design Document: Light Control

## Overview

The Light Control capability implements Philips Hue on/off light toggling and Active Light intensity adjustment in a cycle-free, 4-layer Hexagonal + Domain-Driven Design (DDD) architecture under `src/`, organized into cohesive DDD module subpackages (`shared/` + `light-control/`) across `domain`, `ports`, and `application`, technical-role subpackages in `adapters/out`, and a modular composition root under `src/composition/` imported by a thin `src/app.module.ts`.

It preserves 100% of the approved EARS criteria in `.kiro/specs/light-control/requirements.md` (`1.1`–`1.5`, `2.1`–`2.5`, `3.1`–`3.3`, `4.1`–`4.8`, `5.1`–`5.6`, `6.1`–`6.3`, `7.1`–`7.5`, `8.1`–`8.4`, `9.1`–`9.10`) and keeps the contract-first OpenAPI 3.0.3 REST specification in `src/api/midi-server-api.yaml` unchanged (`POST /midi/flip` and `POST /midi/intensity`, returning `202 Accepted` with `CommandAcceptedResponsePayload` or `4xx`/`5xx` with `ErrorResponsePayload`), while enforcing:
- **Subdomain module boundaries**: `shared/` holds minimal cross-cutting domain, event, port, and command-pipeline primitives and never imports capability modules; `light-control/` depends strictly on `shared/` and `light-control/`; sibling capabilities interact solely via `shared/` and Domain Events (`LightToggledEvent`).
- **Pure, framework-free core**: Zero `@nestjs/*`, zero third-party I/O libraries, zero decorators, zero logging, and zero `Date.now()` / wall-clock `new Date()` / `randomUUID()` / `process.env` calls in `domain`; zero `@nestjs/*` or decorators in `ports` and `application`; DI `Symbol` tokens exported from `ports/in` only (`ports/out` remains pure interfaces with internal wiring `Symbol`s confined to `src/composition/tokens.ts`).
- **Shared command-pipeline primitives (2+ commands)**: `ToggleLightCommand` and `AdjustLightIntensityCommand` share `CommandLifecycle` (`domain/model/shared/`), `JsonFileCommandStore` (`adapters/out/persistence/`), and reusable intake, snapshot-paginated replay, and idempotent async-handler runner primitives (`application/shared/`).
- **Generic async event bus & structured logging port**: `InProcessAsyncEventBusAdapter` provides generic typed `subscribe<TEvent>(eventType, handler)` with a single `setImmediate` async dispatch boundary; `LoggerPort` (`ports/out/shared/`) implemented by pure-TS `ConsoleLoggerAdapter` (`adapters/out/system/`) replaces scattered raw `console.*` calls in `application` and `adapters/out`.
- **Technical-role grouping & modular composition root**: Config loaders live in `adapters/out/config/`, keeping `adapters/out/persistence/` strictly for stateful repositories and command stores; `src/composition/` splits wiring into focused NestJS modules plus a pure-TS wiring builder reused by tests.
- **Modular inbound-boundary testing**: Capability-scoped `test/ports/in/light-control/` suites, modular `test/support/` helpers reusing `src/composition/` wiring, wire-level `node:http` Hue Bridge stub (zero live Hue Bridge calls, zero code mocking), and split `test/architecture/` specs enforcing every layer, subdomain, role, and testing invariant.

## Architecture & Layer Mapping

```text
src/
├── domain/
│   ├── model/
│   │   ├── shared/                   # Cross-cutting VOs, CommandLifecycle, DomainEvent, CommandStoredEvent, LightToggledEvent, DomainError + shared errors
│   │   └── light-control/            # LightCatalog, HueLight, ActiveLight, ToggleLightCommand, AdjustLightIntensityCommand, capability VOs, events & errors
│   └── services/
│       └── light-control/            # ButtonMappingResolver, MidiInputTriggerPolicy (pure stateless Domain Services)
├── ports/
│   ├── in/
│   │   └── light-control/            # 6 driving *UseCase interfaces + contracts + exported DI Symbol tokens
│   └── out/
│       ├── shared/                   # Pure interfaces (zero Symbol tokens): ClockPort, CommandIdGeneratorPort, DomainEventPublisher, LoggerPort, PendingCommandRepository, MidiEchoSuppressionPort
│       └── light-control/            # Pure interfaces (zero Symbol tokens): config ports, AR repositories, command repositories, HueBridgePort
├── application/
│   ├── shared/                       # Shared command-pipeline orchestration primitives: command-intake, pending-command-replay, idempotent-command-runner
│   └── light-control/                # 6 1-to-1 inbound use-case services + 2 dedicated async command handlers (zero ports/in)
├── adapters/
│   ├── in/
│   │   ├── rest/                     # LightControlRestController (implements generated OpenAPI contract) + RestExceptionFilter
│   │   ├── midi/                     # MidiHardwareInputAdapter + MidiMessageDecoder ACL
│   │   └── lifecycle/                # LightControlStartupAdapter (OnModuleInit config load -> OnApplicationBootstrap pending replay)
│   └── out/
│       ├── config/                   # JsonLightCatalogConfigAdapter, JsonButtonMappingConfigAdapter, EnvIntensityControlConfigAdapter
│       ├── persistence/              # JsonFileCommandStore, JsonFileToggleLightCommandRepository, JsonFileAdjustLightIntensityCommandRepository, InMemoryLightCatalogRepository, InMemoryActiveLightRepository
│       ├── events/                   # InProcessAsyncEventBusAdapter (generic event-type subscription, single setImmediate boundary)
│       ├── hue/                      # HueBridgeHttpAdapter + hue-clip-v2.types.ts ACL (axios; zero @nestjs/*)
│       └── system/                   # SystemClockAdapter, UuidCommandIdGeneratorAdapter, ConsoleLoggerAdapter
├── composition/                      # Modular composition root (outside the 4 layers; never imported by domain/ports/application/adapters)
│   ├── tokens.ts                     # Actively bound internal DI Symbol tokens (shared infrastructure, MIDI_ECHO_SUPPRESSION_PORT, LIGHT_CONTROL_GRAPH)
│   ├── env.helpers.ts                # Env-var parsing & default file-path helpers
│   ├── shared-infrastructure.module.ts # NestJS module wiring & exporting Clock, CommandIdGenerator, Logger, EventBus/DomainEventPublisher
│   ├── light-control.wiring.ts       # Pure-TS wiring builder (zero @nestjs/*) shared by production module and test/support/wiring.ts
│   └── light-control.module.ts       # Dynamic NestJS module (`LightControlModule.register(...)`) wiring Light Control graph, controller, filter & lifecycle
├── api/
│   └── midi-server-api.yaml          # Contract-first OpenAPI 3.0.3 specification (unchanged)
├── app.module.ts                     # Thin root NestJS module importing ConfigModule + composition modules
└── main.ts                           # NestJS HTTP bootstrap
generated/
└── openapi/                          # Generated type-only OpenAPI .d.ts payloads & controller contract (outside src/)
```

### Domain Core (`src/domain/`)

All types in `src/domain/` are pure TypeScript with zero `@nestjs/*`, zero third-party libraries, zero Node stdlib imports, zero I/O, zero logging (`console.*` or `LoggerPort`), and zero `Date.now()` / wall-clock `new Date()` / `crypto.randomUUID()` / `process.env` calls. All collections are defensively copied (`ReadonlyArray<T>` / `ReadonlyMap<K, V>`); all `Date` fields are defensively copied.

#### Shared Domain Model (`src/domain/model/shared/`)

Zero imports from `light-control/` or any other capability module. Holds minimal cross-cutting primitives, shared command-pipeline types, and cross-capability Domain Events:

- **Base & Shared Errors (`src/domain/model/shared/errors.ts`)**:
  - Abstract `DomainError` (`readonly errorCode: string`)
  - Shared primitive errors: `InvalidButtonIdError` (`INVALID_BUTTON_IDENTIFIER`), `InvalidLightIdError` (`INVALID_LIGHT_ID`), `InvalidMidiVelocityError` (`INVALID_MIDI_VELOCITY`), `InvalidCommandIdError` (`INVALID_COMMAND_ID`), `InvalidFailureReasonError` (`INVALID_FAILURE_REASON`), `InvalidPageRequestError` (`INVALID_PAGE_REQUEST`), `InvalidCommandStateTransitionError` (`INVALID_COMMAND_STATE_TRANSITION`).
- **Shared Value Objects** *(immutable, self-validating, structural `equals(...)`, static `create(...)` / `reconstitute(...)`)*:
  - `ButtonId` (`button-id.vo.ts`): Wraps integer `0..127` inclusive (`2.1`, `2.5`, `3.1`, `3.2`, `3.3`, `5.2`, `5.4`, `5.6`). Rejects non-integer or out-of-range values with `InvalidButtonIdError`.
  - `LightId` (`light-id.vo.ts`): Wraps non-empty trimmed Hue Light identifier (`1.1`, `6.2`, `9.1`). Throws `InvalidLightIdError` if blank.
  - `LightState` (`light-state.vo.ts`): Closed value object with `LightState.ON` (`'ON'`) and `LightState.OFF` (`'OFF'`), `static fromBoolean(isOn: boolean): LightState`, `isOn(): boolean`, `toggle(): LightState` (`ON -> OFF`, `OFF -> ON`), and `equals(other)` (`4.2`, `4.3`, `4.4`, `6.2`, `6.3`, `9.2`–`9.5`).
  - `MidiVelocity` (`midi-velocity.vo.ts`): Wraps integer `0..127` inclusive; exposes `isTriggering(): boolean` (`value > 0`) (`2.1`, `2.3`, `7.1`, `7.2`, `7.5`). Throws `InvalidMidiVelocityError` if invalid.
  - `CommandId` (`command-id.vo.ts`): Wraps non-empty unique Command Identifier (`4.1`, `4.5`, `9.1`, `9.7`). Throws `InvalidCommandIdError` if blank.
  - `CommandKind` (`command-kind.vo.ts`): Closed enum `'TOGGLE_LIGHT' | 'ADJUST_LIGHT_INTENSITY'` distinguishing command-pipeline dispatches on `CommandStoredEvent` (`4.1`, `4.6`, `9.1`, `9.8`).
  - `CommandStatus` (`command-status.vo.ts`): Closed enum `'PENDING' | 'PROCESSED' | 'FAILED'` (`4.1`, `4.3`, `4.4`, `4.6`–`4.8`, `9.1`, `9.3`–`9.6`, `9.8`–`9.10`).
  - `FailureReason` (`failure-reason.vo.ts`): Wraps non-empty trimmed failure diagnostic string for `FAILED` commands (`4.6`–`4.8`, `9.6`, `9.8`–`9.10`). Throws `InvalidFailureReasonError` if blank.
  - `PageRequest` (`page-request.vo.ts`): Immutable pagination VO (`pageNumber` integer `>= 0` default `0`; `pageSize` integer `1..100` default `20`; `offset`) used for bounded deterministic pending-command retrieval (`4.6`, `9.8`).
- **Shared Command Lifecycle Primitive (`src/domain/model/shared/command-lifecycle.ts`)**:
  - `CommandLifecycle`: Reusable command state-machine helper composed by every command Aggregate Root (`ToggleLightCommand`, `AdjustLightIntensityCommand`) to eliminate duplicated lifecycle validation and transitions (`4.1`, `4.3`–`4.8`, `9.1`, `9.3`–`9.10`).
  - Encapsulates `createdAt: Date` (defensively validated & copied), `status: CommandStatus`, `processedAt: Date | undefined`, `failedAt: Date | undefined`, and `failureReason: FailureReason | undefined`.
  - `static createPending(createdAt: Date): CommandLifecycle` initializes `CommandStatus.PENDING`.
  - `static reconstitute(commandId: CommandId, createdAt: Date, status: CommandStatus, processedAt: Date | undefined, failedAt: Date | undefined, failureReason: FailureReason | undefined): CommandLifecycle` uses an exhaustive `switch (status)` with `never` check enforcing strict status-to-timestamp/reason invariants (`InvalidCommandStateTransitionError`).
  - `isPending(): boolean`, `markProcessed(commandId: CommandId, processedAt: Date): void`, and `markFailed(commandId: CommandId, reason: FailureReason, failedAt: Date): void` (throwing `InvalidCommandStateTransitionError` on any transition from non-`PENDING` status or invalid `Date`).
- **Shared Domain Events & Pipeline Contracts**:
  - `DomainEvent` (`domain-event.ts`): Open structural base interface `{ readonly eventType: string; readonly occurredAt: Date }` implemented by every pipeline and business Domain Event across capabilities so `shared/` never imports capability modules.
  - `CommandStoredEvent` (`command-stored.event.ts`): Immutable command-pipeline event implementing `DomainEvent` (`eventType: 'COMMAND_STORED'`, `commandId: CommandId`, `commandKind: CommandKind`, `occurredAt: Date`) emitted immediately after persisting a `PENDING` command (`4.1`, `4.6`, `9.1`, `9.8`).
  - `LightToggledEvent` (`light-toggled.event.ts`): Past-tense shared integration Domain Event implementing `DomainEvent` (`eventType: 'LIGHT_TOGGLED'`, `commandId: CommandId`, `buttonId: ButtonId`, `lightId: LightId`, `previousState: LightState`, `newState: LightState`, `occurredAt: Date`) emitted after a successful Hue Bridge toggle (`4.3`, `4.4`) and consumable by sibling capabilities (such as `midi-panel-feedback`) without coupling to `light-control/`.

#### Light Control Domain Model (`src/domain/model/light-control/`)

Imports strictly from `domain/model/shared/` and `domain/model/light-control/`:

- **Light Control Domain Exceptions (`src/domain/model/light-control/errors.ts`)** *(all extending `DomainError` from `../shared/errors`)*:
  - `ButtonMappingNotFoundError` (`BUTTON_MAPPING_NOT_FOUND`), `InvalidLightNameError` (`INVALID_LIGHT_NAME`), `LightNotFoundError` (`LIGHT_NOT_FOUND`), `InvalidLightCatalogError` (`INVALID_LIGHT_CATALOG`), `InvalidLightIntensityError` (`INVALID_LIGHT_INTENSITY`), `InvalidMinimumDimLevelError` (`INVALID_MINIMUM_DIM_LEVEL`), `InvalidIntensityStepError` (`INVALID_INTENSITY_STEP`), `InvalidIntensityDirectionError` (`INVALID_INTENSITY_DIRECTION`), `InvalidIntensityButtonMappingError` (`INVALID_INTENSITY_BUTTON_MAPPING`), `InvalidActiveLightError` (`INVALID_ACTIVE_LIGHT`), `NoActiveLightSelectedError` (`NO_ACTIVE_LIGHT_SELECTED`), `LightNotDimmableError` (`LIGHT_NOT_DIMMABLE`).
- **Value Objects** *(immutable, self-validating, structural `equals(...)`, static `create(...)` / `reconstitute(...)`)*:
  - `LightName` (`light-name.vo.ts`): Wraps non-empty trimmed Hue Light name (`1.1`, `1.2`). Throws `InvalidLightNameError` if blank.
  - `LightIntensity` (`light-intensity.vo.ts`): Wraps finite brightness percentage number in `[0, 100]` inclusive (`MIN_VALUE = 0`, `MAX_VALUE = 100`) (`9.2`, `9.4`, `9.5`). Throws `InvalidLightIntensityError` if non-finite or outside `[0, 100]`.
  - `MinimumDimLevel` (`minimum-dim-level.vo.ts`): Wraps finite lower brightness bound strictly `> 0` and `<= 100` (`static readonly DEFAULT = MinimumDimLevel.create(1)` for `1%`) (`5.1`, `9.2`, `9.4`, `9.5`). Supports fractional Hue CLIP v2 levels (e.g., `0.2%`, `5%`). Throws `InvalidMinimumDimLevelError` if non-finite, `<= 0`, or `> 100`.
  - `DimmingCapability` (`dimming-capability.vo.ts`): Immutable VO describing a Hue Light's dimming capability (`5.1`, `7.1`, `7.2`, `7.4`, `8.1`, `8.4`):
    - `static dimmable(minimumDimLevel: MinimumDimLevel = MinimumDimLevel.DEFAULT): DimmingCapability` (`isDimmable: true`, `minimumDimLevel: MinimumDimLevel`).
    - `static nonDimmable(): DimmingCapability` (`isDimmable: false`, `minimumDimLevel: undefined`).
  - `IntensityStep` (`intensity-step.vo.ts`): Wraps finite positive percentage strictly `> 0` and `<= 100` (`static readonly DEFAULT = IntensityStep.create(10)` for `10%`) (`5.3`, `5.5`, `9.4`, `9.5`). Throws `InvalidIntensityStepError` if non-finite, `<= 0`, or `> 100`.
  - `IntensityDirection` (`intensity-direction.vo.ts`): Closed value object with `IntensityDirection.INCREASE` (`'INCREASE'`) and `IntensityDirection.DECREASE` (`'DECREASE'`), `static fromString(raw: string): IntensityDirection` (rejects missing, blank, or unsupported values with `InvalidIntensityDirectionError`), and `equals(other)` (`5.2`, `7.1`, `7.2`, `8.1`, `8.2`, `9.4`, `9.5`).
  - `IntensityButtonMapping` (`intensity-button-mapping.vo.ts`): Immutable VO associating two distinct `ButtonId`s (`increaseButtonId`, `decreaseButtonId`) (`5.2`, `5.4`, `5.6`, `7.1`–`7.5`):
    - `static readonly DEFAULT_INCREASE_BUTTON_ID = ButtonId.create(36)`, `static readonly DEFAULT_DECREASE_BUTTON_ID = ButtonId.create(37)`, `static defaultMapping(): IntensityButtonMapping`.
    - `static create(increaseButtonId: ButtonId, decreaseButtonId: ButtonId): IntensityButtonMapping` enforces `!increaseButtonId.equals(decreaseButtonId)`, throwing `InvalidIntensityButtonMappingError` when identical (`5.2`, `5.4`).
    - `findDirectionByButtonId(buttonId: ButtonId): IntensityDirection | undefined` and `containsButtonId(buttonId: ButtonId): boolean`.
  - `HueLightStatus` (`hue-light-status.vo.ts`): Immutable snapshot VO queried from the Hue Bridge during intensity adjustment (`9.2`–`9.6`), combining `lightState: LightState` with discriminated `dimming: HueLightDimmingStatus`:
    - `{ readonly dimmable: true; readonly lightIntensity: LightIntensity; readonly minimumDimLevel: MinimumDimLevel }`
    - `{ readonly dimmable: false }`
    - Factory methods `static dimmable(lightState, lightIntensity, minimumDimLevel = MinimumDimLevel.DEFAULT)` and `static nonDimmable(lightState)`.
  - `MidiInput` (`midi-input.vo.ts`): Discriminated union of immutable VOs (`2.1`–`2.5`, `7.1`–`7.5`):
    - `NoteOnMessage` (`kind: 'NOTE_ON'`, `buttonId: ButtonId`, `velocity: MidiVelocity`)
    - `NoteOffMessage` (`kind: 'NOTE_OFF'`, `buttonId: ButtonId`, `velocity: MidiVelocity`)
    - `UnsupportedMidiMessage` (`kind: 'UNSUPPORTED'`)
  - `ButtonMappingDefinition` (`button-mapping-definition.vo.ts`): Unresolved startup config entry (`buttonId: ButtonId`, `targetLightName: LightName`) (`1.2`, `1.3`).
  - `ButtonMapping` (`button-mapping.vo.ts`): Resolved active association between `buttonId: ButtonId` and target Hue Light identity (`lightId: LightId`, `lightName: LightName` — referencing the target `HueLight` solely by typed `LightId` VO, never by direct entity reference) (`1.2`, `5.6`).
- **Aggregate Roots & Child Entities** *(identity VO equality, intention-revealing mutators, no public setters)*:
  - `LightCatalog` (`light-catalog.aggregate.ts`) — **Aggregate Root**: Owns the loaded `HueLight` child entities (`ReadonlyArray<HueLight>`), resolved active `ButtonMapping` VOs (`ReadonlyArray<ButtonMapping>`), active `intensityButtonMapping: IntensityButtonMapping`, and configured `intensityStep: IntensityStep` (`1.1`–`1.5`, `5.1`–`5.6`).
    - Enforces invariants in `static create(lights, mappings, intensityButtonMapping = IntensityButtonMapping.defaultMapping(), intensityStep = IntensityStep.DEFAULT)` / `static reconstitute(...)`:
      1. `HueLight` identities (`LightId`) are unique within the catalog (`InvalidLightCatalogError`).
      2. Every active `ButtonMapping.lightId` references an owned `HueLight` (`LightNotFoundError`).
      3. No duplicate `ButtonMapping.buttonId` entries (`InvalidLightCatalogError`).
      4. No active `ButtonMapping.buttonId` collides with `intensityButtonMapping` (`5.6`, `InvalidLightCatalogError`).
    - Provides `static empty()`, defensive-copy read-only getters `lights`, `mappings`, `intensityButtonMapping`, `intensityStep`, lookup methods `findMappingByButtonId(buttonId)`, `findIntensityDirectionByButtonId(buttonId)`, `findLightById(lightId)`, and Aggregate Root behavioral entry points delegating strictly to owned `HueLight` child entities:
      - `determineNextLightState(lightId: LightId, currentState: LightState): LightState` (`4.3`, `4.4`)
      - `calculateAdjustedIntensity(lightId: LightId, currentIntensity: LightIntensity, direction: IntensityDirection, effectiveMinimumDimLevel: MinimumDimLevel): LightIntensity` (`9.4`, `9.5`; throws `LightNotFoundError` if `lightId` is absent).
  - `HueLight` (`hue-light.entity.ts`) — **Child Entity** *(owned by `LightCatalog`; never persisted or invoked independently)*: Identity `lightId: LightId`, `name: LightName`, and `dimmingCapability: DimmingCapability` (`1.1`, `5.1`), immutable fields, identity equality via `lightId.equals(other.lightId)`, `static create(...)` / `static reconstitute(...)`.
    - `determineNextLightState(currentState: LightState): LightState` delegates to `currentState.toggle()` (`4.3`, `4.4`).
    - `calculateAdjustedIntensity(currentIntensity: LightIntensity, direction: IntensityDirection, step: IntensityStep, effectiveMinimumDimLevel: MinimumDimLevel): LightIntensity` (`9.4`, `9.5`): rejects non-dimmable lights with `LightNotDimmableError`, uses an exhaustive `switch (direction.value)` with `never` check (`INCREASE` -> `+step.value`, `DECREASE` -> `-step.value`), normalizes floating-point noise to 2 decimal places (`Math.round(raw * 100) / 100`), and clamps symmetrically to `[effectiveMinimumDimLevel.value, 100]`.
  - `ActiveLight` (`active-light.aggregate.ts`) — **Aggregate Root**: Tracks the single most recently turned-on Hue Light solely by typed Identity VO (`lightId: LightId | undefined`) and `selectedAt: Date | undefined` (defensively copied) (`6.1`–`6.3`).
    - `static none(): ActiveLight` initializes with no Active Light selected (`6.1`).
    - `static reconstitute(lightId: LightId | undefined, selectedAt: Date | undefined): ActiveLight` enforces that `lightId` and `selectedAt` are either both defined or both `undefined` (`InvalidActiveLightError`).
    - `recordLightToggled(lightId: LightId, previousState: LightState, newState: LightState, occurredAt: Date): void`: updates `_lightId` and `_selectedAt` ONLY on `OFF -> ON` (`6.2`); leaves tracked Active Light unchanged on `ON -> OFF` (`6.3`).
    - Read-only getters `lightId`, `selectedAt`, `hasSelection(): boolean`, and `equals(other)`.
  - `ToggleLightCommand` (`toggle-light-command.aggregate.ts`) — **Aggregate Root**: Represents an accepted Toggle Light Command (`4.1`–`4.8`). Identity `commandId: CommandId`, `buttonId: ButtonId`, and composed `CommandLifecycle` delegating `createdAt`, `status`, `processedAt`, `failedAt`, `failureReason`, `isPending()`, `markProcessed(processedAt)`, and `markFailed(reason, failedAt)` (`4.1`, `4.3`–`4.8`).
  - `AdjustLightIntensityCommand` (`adjust-light-intensity-command.aggregate.ts`) — **Aggregate Root**: Represents an accepted Adjust Light Intensity Command (`9.1`–`9.10`). Identity `commandId: CommandId`, `lightId: LightId` (target Active Light captured at intake), `direction: IntensityDirection`, and composed `CommandLifecycle` delegating `createdAt`, `status`, `processedAt`, `failedAt`, `failureReason`, `isPending()`, `markProcessed(processedAt)`, and `markFailed(reason, failedAt)` (`9.1`, `9.3`–`9.10`).
- **Light Control Domain Events** *(all immutable, past-tense, implementing `DomainEvent` from `../shared/domain-event`)*:
  - `ToggleLightCommandFailedEvent` (`toggle-light-command-failed.event.ts`, `eventType: 'TOGGLE_LIGHT_COMMAND_FAILED'`) (`4.6`–`4.8`).
  - `LightIntensityAdjustedEvent` (`light-intensity-adjusted.event.ts`, `eventType: 'LIGHT_INTENSITY_ADJUSTED'`) (`9.4`, `9.5`).
  - `LightIntensityAdjustmentIgnoredEvent` (`light-intensity-adjustment-ignored.event.ts`, `eventType: 'LIGHT_INTENSITY_ADJUSTMENT_IGNORED'`) (`9.3`).
  - `AdjustLightIntensityCommandFailedEvent` (`adjust-light-intensity-command-failed.event.ts`, `eventType: 'ADJUST_LIGHT_INTENSITY_COMMAND_FAILED'`) (`9.6`, `9.8`–`9.10`).

#### Domain Services (`src/domain/services/light-control/`)

- `ButtonMappingResolver` (`button-mapping-resolver.service.ts`): Pure stateless Domain Service matching `ReadonlyArray<ButtonMappingDefinition>` against `ReadonlyArray<HueLight>` by `LightName` (`1.2`), omitting definitions whose `targetLightName` is absent from the catalog without failing (`1.3`), and excluding any definition whose `buttonId` collides with the active `IntensityButtonMapping` (`intensityButtonMapping.containsButtonId(definition.buttonId)`) (`5.6`).
- `MidiInputTriggerPolicy` (`midi-input-trigger.policy.ts`): Pure stateless Domain Service evaluating `MidiInput` using an exhaustive `switch` with a `never` check: returns `ButtonId` only for `NoteOnMessage` with `velocity.isTriggering()` (`> 0`) (`2.1`, `2.5`, `7.1`–`7.4`), and returns `undefined` for `NoteOffMessage` (`2.2`, `7.5`), `NoteOnMessage` with velocity `0` (`2.3`, `7.5`), and `UnsupportedMidiMessage` (`2.4`, `7.5`).

### Ports (`src/ports/`)

`ports/in` and `ports/out` depend strictly on `domain/model` + TypeScript stdlib, remain mutually independent, expose typed domain VOs/Aggregates (zero raw `string`/`number` primitives in domain signatures), and contain zero `@nestjs/*` decorators. DI `Symbol` tokens are exported from `ports/in` **only** (so `adapters/in` can inject use cases); `ports/out` exports pure TypeScript interfaces/types only (zero `Symbol` tokens; internal wiring `Symbol`s live in `src/composition/tokens.ts`).

#### Inbound Ports (`src/ports/in/light-control/`)

No user-facing collection/list/search query endpoints are defined in `requirements.md`; therefore no collection query ports are added (strict scope). The six inbound ports map 1-to-1 to the approved requirements:

1. `LoadLightControlConfigurationUseCase` (`load-light-control-configuration.use-case.ts`, token `LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE`) — **Requirements `1.1`–`1.5`, `5.1`–`5.6`**:
   - `execute(): Promise<LoadedLightControlConfiguration>` returning `{ readonly lights: ReadonlyArray<HueLight>; readonly mappings: ReadonlyArray<ButtonMapping>; readonly intensityButtonMapping: IntensityButtonMapping; readonly intensityStep: IntensityStep }`.
2. `ReceiveMidiInputUseCase` (`receive-midi-input.use-case.ts`, token `RECEIVE_MIDI_INPUT_USE_CASE`) — **Requirements `2.1`–`2.5`, `4.1`–`4.8`, `7.1`–`7.5`, `9.1`–`9.10`**:
   - `execute(input: MidiInput): Promise<MidiInputHandlingResult>` returning discriminated union:
     - `{ readonly outcome: 'ACCEPTED'; readonly commandKind: CommandKind; readonly commandId: CommandId; readonly timestamp: Date }` (`2.1`, `7.1`, `7.2`)
     - `{ readonly outcome: 'IGNORED_NON_TRIGGERING' }` (`2.2`–`2.4`, `7.5`)
     - `{ readonly outcome: 'IGNORED_SELF_ECHO'; readonly buttonId: ButtonId }` *(cross-capability self-echo outcome supported via shared `MidiEchoSuppressionPort`)*
     - `{ readonly outcome: 'IGNORED_UNMAPPED'; readonly buttonId: ButtonId }` (`2.5`)
     - `{ readonly outcome: 'IGNORED_NO_ACTIVE_LIGHT'; readonly buttonId: ButtonId; readonly direction: IntensityDirection }` (`7.3`)
     - `{ readonly outcome: 'IGNORED_NON_DIMMABLE_ACTIVE_LIGHT'; readonly buttonId: ButtonId; readonly direction: IntensityDirection; readonly activeLightId: LightId }` (`7.4`)
3. `SubmitToggleLightCommandUseCase` (`submit-toggle-light-command.use-case.ts`, token `SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE`) — **Requirements `3.1`–`3.3`, `4.1`–`4.8`, `5.6`, `6.1`–`6.3`**:
   - `execute(request: SubmitToggleLightCommandRequest): Promise<AcceptedToggleLightCommand>` where `request` is `{ readonly buttonId: ButtonId }` and result is `{ readonly commandId: CommandId; readonly timestamp: Date }`. Throws `ButtonMappingNotFoundError` when `buttonId` has no active mapping (including when superseded by `IntensityButtonMapping` per `5.6`) (`3.3`).
4. `ReplayPendingToggleLightCommandsUseCase` (`replay-pending-toggle-light-commands.use-case.ts`, token `REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE`) — **Requirements `4.6`, `4.2`–`4.5`, `4.7`–`4.8`, `6.2`, `6.3`**:
   - `execute(): Promise<PendingCommandsReplayResult>` returning `{ readonly replayedCommandIds: ReadonlyArray<CommandId> }`.
5. `SubmitAdjustLightIntensityCommandUseCase` (`submit-adjust-light-intensity-command.use-case.ts`, token `SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE`) — **Requirements `6.1`–`6.3`, `8.1`–`8.4`, `9.1`–`9.10`**:
   - `execute(request: SubmitAdjustLightIntensityCommandRequest): Promise<AcceptedAdjustLightIntensityCommand>` where `request` is `{ readonly direction: IntensityDirection }` and result is `{ readonly commandId: CommandId; readonly timestamp: Date }`. Throws `NoActiveLightSelectedError` when no Active Light is selected (`8.3`) and `LightNotDimmableError` when the Active Light is not a Dimmable Light (`8.4`).
6. `ReplayPendingAdjustLightIntensityCommandsUseCase` (`replay-pending-adjust-light-intensity-commands.use-case.ts`, token `REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE`) — **Requirements `9.8`, `9.2`–`9.7`, `9.9`–`9.10`**:
   - `execute(): Promise<PendingIntensityCommandsReplayResult>` returning `{ readonly replayedCommandIds: ReadonlyArray<CommandId> }`.

#### Outbound Ports (`src/ports/out/`)

- **Shared Outbound Ports (`src/ports/out/shared/`)** *(zero capability imports; zero DI `Symbol` exports)*:
  1. `DomainEventPublisher` (`domain-event-publisher.port.ts`): `publish(event: DomainEvent): Promise<void>` (`4.1`, `4.3`, `4.4`, `4.6`–`4.8`, `9.1`, `9.3`–`9.6`, `9.8`–`9.10`).
  2. `ClockPort` (`clock.port.ts`): `now(): Date`.
  3. `CommandIdGeneratorPort` (`command-id-generator.port.ts`): `generate(): CommandId`.
  4. `LoggerPort` (`logger.port.ts`): Minimal structured logging SPI `{ info(message: string): void; warn(message: string): void; error(message: string): void }` replacing scattered raw `console.*` calls in `application` and `adapters/out` (`command-handling.md`, `typescript-nestjs.md`).
  5. `PendingCommandRepository<TCommand>` (`pending-command-repository.port.ts`): Minimal shared paginated read contract `{ findPending(page: PageRequest): Promise<ReadonlyArray<TCommand>> }` extended by command repositories to support the shared startup replay primitive (`4.6`, `9.8`).
  6. `MidiEchoSuppressionPort` (`midi-echo-suppression.port.ts`): Minimal read-side cross-capability SPI `{ isSuppressedEcho(buttonId: ButtonId, velocity: MidiVelocity, observedAt: Date): Promise<boolean> }` using strictly `domain/model/shared/` VOs so `ReceiveMidiInputService` checks self-echo suppression without importing any sibling capability module.

- **Light Control Outbound Ports (`src/ports/out/light-control/`)** *(zero DI `Symbol` exports)*:
  1. `LightCatalogConfigurationPort` (`light-catalog-configuration.port.ts`): `loadLights(): Promise<ReadonlyArray<HueLight>>` (`1.1`, `1.4`, `5.1`).
  2. `ButtonMappingConfigurationPort` (`button-mapping-configuration.port.ts`): `loadMappingDefinitions(): Promise<ReadonlyArray<ButtonMappingDefinition>>` (`1.2`, `1.5`).
  3. `IntensityControlConfigurationPort` (`intensity-control-configuration.port.ts`): `loadIntensityControlConfiguration(): Promise<LoadedIntensityControlConfiguration>` returning `{ readonly intensityButtonMapping: IntensityButtonMapping; readonly intensityStep: IntensityStep }` (`5.2`–`5.5`).
  4. `LightCatalogRepository` (`light-catalog.repository.ts`): Aggregate Root repository for `LightCatalog`: `save(catalog: LightCatalog): Promise<void>` and `get(): Promise<LightCatalog>`.
  5. `ActiveLightRepository` (`active-light.repository.ts`): Aggregate Root repository for `ActiveLight`: `save(activeLight: ActiveLight): Promise<void>` and `get(): Promise<ActiveLight>` (`6.1`–`6.3`).
  6. `ToggleLightCommandRepository` (`toggle-light-command.repository.ts`): Extends `PendingCommandRepository<ToggleLightCommand>` with `save(command: ToggleLightCommand): Promise<void>` and `findById(commandId: CommandId): Promise<ToggleLightCommand | undefined>` (deterministic `findPending` sort: `createdAt ASC`, then `commandId ASC`) (`4.1`, `4.6`).
  7. `AdjustLightIntensityCommandRepository` (`adjust-light-intensity-command.repository.ts`): Extends `PendingCommandRepository<AdjustLightIntensityCommand>` with `save(command: AdjustLightIntensityCommand): Promise<void>` and `findById(commandId: CommandId): Promise<AdjustLightIntensityCommand | undefined>` (deterministic `findPending` sort: `createdAt ASC`, then `commandId ASC`) (`9.1`, `9.8`).
  8. `HueBridgePort` (`hue-bridge.port.ts`): External lighting SPI:
     - `getLightState(lightId: LightId): Promise<LightState>` (`4.2`, `4.7`)
     - `setLightState(lightId: LightId, targetState: LightState): Promise<void>` (`4.3`, `4.4`, `4.8`)
     - `getLightStatus(lightId: LightId): Promise<HueLightStatus>` (`9.2`, `9.3`, `9.6`, `9.9`)
     - `setLightIntensity(lightId: LightId, targetIntensity: LightIntensity): Promise<void>` (`9.4`, `9.5`, `9.10`)

### Application Services (`src/application/`)

Pure TypeScript orchestration classes and helpers with zero `@nestjs/*` decorators, zero raw `console.*` (logging strictly via `LoggerPort`), and zero business rules, wired via `src/composition/`.

#### Shared Application Primitives (`src/application/shared/`)

Extracted per `command-handling.md` rule 4 so 2+ command pipelines share identical mechanics instead of copy-pasting pipelines verbatim (zero capability imports):

1. `command-intake.ts` (`acceptAndPublishCommand`):
   - Shared helper executing Command Intake steps 2–3 uniformly for `ReceiveMidiInputService` (both toggle & intensity paths), `SubmitToggleLightCommandService`, and `SubmitAdjustLightIntensityCommandService`:
     1. Generates `commandId = commandIdGeneratorPort.generate()` and `createdAt = clockPort.now()`.
     2. Invokes `createCommand(commandId, createdAt)` to build the `PENDING` command Aggregate Root.
     3. Persists via `saveCommand(command)`.
     4. Publishes `CommandStoredEvent.create(commandId, commandKind, command.createdAt)` via `domainEventPublisher.publish(...)`.
     5. Returns `{ readonly commandId: CommandId; readonly timestamp: Date }` (`4.1`, `9.1`).
2. `pending-command-replay.ts` (`replayAllPendingCommands`):
   - Shared helper executing startup replay pagination for `ReplayPendingToggleLightCommandsService` and `ReplayPendingAdjustLightIntensityCommandsService`:
     1. Iterates `repository.findPending(PageRequest.create(pageNumber, PageRequest.MAX_PAGE_SIZE))` until a page returns fewer than `100` items, collecting all pending commands into an in-memory snapshot **before** publishing any event so concurrent async status transitions cannot shift pagination offsets (`4.6`, `9.8`).
     2. Publishes `CommandStoredEvent.create(command.commandId, commandKind, clockPort.now())` for each snapshotted command in deterministic order.
     3. Returns a frozen `ReadonlyArray<CommandId>` of replayed identifiers.
3. `idempotent-command-runner.ts` (`IdempotentCommandRunner`, `extractErrorMessage`):
   - Shared async-handler helper class instantiated per handler (holding that handler's `inFlightCommandIds: Set<string>` guard) used by `ToggleLightCommandAsyncHandler` and `AdjustLightIntensityCommandAsyncHandler`:
     1. Exits immediately when `event.commandKind !== expectedKind`.
     2. Guards concurrent in-flight execution by `CommandId` (skipping & logging via `LoggerPort` if already in flight; always releasing in `finally`) (`4.5`, `9.7`).
     3. Loads command via `findById(event.commandId)` and exits if missing or `!command.isPending()`, logging `CommandId` via `LoggerPort` (`4.5`, `9.7`).
     4. Executes the handler-specific execution callback inside an outer `try/catch/finally` error boundary; on unexpected error, logs `CommandId` via `LoggerPort` and, if `command.isPending()`, runs `onUnexpectedFailure(command, detail)` inside a nested `try/catch` so no unexpected failure ever crashes or stalls the event bus (`4.7`, `4.8`, `9.9`, `9.10`).

#### Inbound Use-Case Services (`src/application/light-control/`, strict 1-to-1 per `ports/in/light-control/`)

1. `LoadLightControlConfigurationService` (`load-light-control-configuration.service.ts`) -> implements `LoadLightControlConfigurationUseCase`:
   - Loads `lights` via `LightCatalogConfigurationPort` (`1.1`, `1.4`, `5.1`), `definitions` via `ButtonMappingConfigurationPort` (`1.2`, `1.5`), and `{ intensityButtonMapping, intensityStep }` via `IntensityControlConfigurationPort` (`5.2`–`5.5`).
   - Resolves active `mappings` via `ButtonMappingResolver.resolve(lights, definitions, intensityButtonMapping)` (`1.2`, `1.3`, `5.6`).
   - Creates `LightCatalog.create(lights, mappings, intensityButtonMapping, intensityStep)`, persists via `LightCatalogRepository.save(...)`, and returns `{ lights, mappings, intensityButtonMapping, intensityStep }`.
2. `ReceiveMidiInputService` (`receive-midi-input.service.ts`) -> implements `ReceiveMidiInputUseCase`:
   - Evaluates `MidiInputTriggerPolicy.resolveTriggeringButtonId(input)`. If `undefined`, returns `IGNORED_NON_TRIGGERING` (`2.2`–`2.4`, `7.5`).
   - If `input.kind === 'NOTE_ON'` and optional `midiEchoSuppressionPort` reports `isSuppressedEcho(triggeringButtonId, input.velocity, clockPort.now()) === true`, logs via `LoggerPort.info(...)` and returns `IGNORED_SELF_ECHO` without storing commands.
   - Loads `catalog = await lightCatalogRepository.get()` and checks `intensityDirection = catalog.findIntensityDirectionByButtonId(buttonId)` first (`5.6` precedence):
     - If `intensityDirection !== undefined`:
       - Loads `activeLight = await activeLightRepository.get()`. If `!activeLight.hasSelection() || !activeLight.lightId`, returns `IGNORED_NO_ACTIVE_LIGHT` without recording a command (`7.3`).
       - Looks up `light = catalog.findLightById(activeLight.lightId)`. If `!light || !light.dimmingCapability.isDimmable`, returns `IGNORED_NON_DIMMABLE_ACTIVE_LIGHT` without recording a command (`7.4`).
       - Delegates intake steps 2–3 to shared `acceptAndPublishCommand(...)` creating & persisting `AdjustLightIntensityCommand` (`PENDING`) and emitting `CommandStoredEvent` (`CommandKind.ADJUST_LIGHT_INTENSITY`), returning `ACCEPTED` (`7.1`, `7.2`, `9.1`).
   - Otherwise looks up active toggle mapping in `catalog.findMappingByButtonId(buttonId)`:
     - If `undefined`, returns `IGNORED_UNMAPPED` without throwing or recording a command (`2.5`).
     - Delegates intake steps 2–3 to shared `acceptAndPublishCommand(...)` creating & persisting `ToggleLightCommand` (`PENDING`) and emitting `CommandStoredEvent` (`CommandKind.TOGGLE_LIGHT`), returning `ACCEPTED` (`2.1`, `4.1`).
3. `SubmitToggleLightCommandService` (`submit-toggle-light-command.service.ts`) -> implements `SubmitToggleLightCommandUseCase`:
   - Intake step 1 (Validate): `request.buttonId` enforces `0..127` integer VO invariant (`3.2`); looks up `LightCatalogRepository.get().findMappingByButtonId(request.buttonId)` (throwing `ButtonMappingNotFoundError` if absent or superseded by `IntensityButtonMapping` per `3.3`, `5.6`).
   - Intake steps 2–3 (Persist & Publish): delegates to shared `acceptAndPublishCommand(...)` for `ToggleLightCommand` (`CommandKind.TOGGLE_LIGHT`) and returns `{ commandId, timestamp }` (`3.1`, `4.1`).
4. `ReplayPendingToggleLightCommandsService` (`replay-pending-toggle-light-commands.service.ts`) -> implements `ReplayPendingToggleLightCommandsUseCase`:
   - Delegates snapshot-before-publish paginated replay to shared `replayAllPendingCommands(...)` with `ToggleLightCommandRepository` and `CommandKind.TOGGLE_LIGHT` (`4.6`).
5. `SubmitAdjustLightIntensityCommandService` (`submit-adjust-light-intensity-command.service.ts`) -> implements `SubmitAdjustLightIntensityCommandUseCase`:
   - Intake step 1 (Validate): `request.direction` enforces `IntensityDirection` VO invariant (`8.2`); loads `activeLight = await activeLightRepository.get()` (throwing `NoActiveLightSelectedError` if unselected per `8.3`); loads `catalog = await lightCatalogRepository.get()` and checks `light = catalog.findLightById(activeLight.lightId)` (throwing `LightNotDimmableError` if absent or non-dimmable per `8.4`).
   - Intake steps 2–3 (Persist & Publish): delegates to shared `acceptAndPublishCommand(...)` for `AdjustLightIntensityCommand` (`CommandKind.ADJUST_LIGHT_INTENSITY`) targeting `activeLight.lightId` and returns `{ commandId, timestamp }` (`8.1`, `9.1`).
6. `ReplayPendingAdjustLightIntensityCommandsService` (`replay-pending-adjust-light-intensity-commands.service.ts`) -> implements `ReplayPendingAdjustLightIntensityCommandsUseCase`:
   - Delegates snapshot-before-publish paginated replay to shared `replayAllPendingCommands(...)` with `AdjustLightIntensityCommandRepository` and `CommandKind.ADJUST_LIGHT_INTENSITY` (`9.8`).

#### Async Command Handlers (`src/application/light-control/`, no `ports/in`)

1. `ToggleLightCommandAsyncHandler` (`toggle-light-command.async-handler.ts`):
   - Subscribed at `src/composition/light-control.wiring.ts` via `eventBus.subscribe('COMMAND_STORED', (event) => asyncHandler.handle(event))`.
   - Delegates `commandKind === CommandKind.TOGGLE_LIGHT` filtering, `inFlightCommandIds` concurrency guard, `findById` + `isPending()` check, `LoggerPort` correlation logging, and outer error boundary to shared `IdempotentCommandRunner` (`4.5`).
   - **Execution (`4.2`–`4.4`, `4.6`–`4.8`, `6.2`, `6.3`)**:
     1. Resolves active `mapping` in `LightCatalogRepository.get()`; if unmapped (e.g., startup replay `4.6`), records `FAILED` + `ToggleLightCommandFailedEvent`.
     2. Queries `currentState = await hueBridgePort.getLightState(mapping.lightId)` (`4.2`); on failure (`4.7`), records `FAILED` + `ToggleLightCommandFailedEvent`.
     3. Computes `nextState = catalog.determineNextLightState(mapping.lightId, currentState)` strictly through `LightCatalog` (`4.3`, `4.4`).
     4. Updates `await hueBridgePort.setLightState(mapping.lightId, nextState)`; on failure (`4.8`), records `FAILED` + `ToggleLightCommandFailedEvent` without modifying `ActiveLight`.
     5. Updates Active Light strictly **before** marking command `PROCESSED`: loads `activeLight = await activeLightRepository.get()`, invokes `activeLight.recordLightToggled(mapping.lightId, currentState, nextState, processedAt)` (`6.2`: `OFF -> ON` selects `mapping.lightId`; `6.3`: `ON -> OFF` leaves unchanged), and persists via `activeLightRepository.save(activeLight)`.
     6. Marks command `PROCESSED`, saves, publishes `LightToggledEvent` (shared integration Domain Event), and logs `CommandId` via `LoggerPort`.

2. `AdjustLightIntensityCommandAsyncHandler` (`adjust-light-intensity-command.async-handler.ts`):
   - Subscribed at `src/composition/light-control.wiring.ts` via `eventBus.subscribe('COMMAND_STORED', (event) => asyncHandler.handle(event))`.
   - Delegates `commandKind === CommandKind.ADJUST_LIGHT_INTENSITY` filtering, `inFlightCommandIds` concurrency guard, `findById` + `isPending()` check, `LoggerPort` correlation logging, and outer error boundary to shared `IdempotentCommandRunner` (`9.7`).
   - **Execution (`9.2`–`9.6`, `9.8`–`9.10`)**:
     1. Loads `catalog = await lightCatalogRepository.get()` and looks up `light = catalog.findLightById(command.lightId)`. If `!light || !light.dimmingCapability.isDimmable` (e.g., startup replay `9.8`), records `FAILED` + `AdjustLightIntensityCommandFailedEvent` without calling the Hue Bridge.
     2. Queries `status = await hueBridgePort.getLightStatus(command.lightId)` (`9.2`); on failure (`9.9`), records `FAILED` + `AdjustLightIntensityCommandFailedEvent`.
     3. Evaluates `status.dimming.dimmable` **before** checking `OFF` state (`9.3`, `9.6`): if `!status.dimming.dimmable` (`9.6`), records `FAILED` + `AdjustLightIntensityCommandFailedEvent` without updating brightness.
     4. Evaluates `status.lightState.isOn()`: if `!status.lightState.isOn()` (`9.3`), skips `setLightIntensity` and `setLightState`, marks command `PROCESSED`, persists, publishes `LightIntensityAdjustmentIgnoredEvent`, and logs `CommandId` via `LoggerPort`.
     5. Computes `nextIntensity = catalog.calculateAdjustedIntensity(command.lightId, status.dimming.lightIntensity, command.direction, status.dimming.minimumDimLevel)` strictly through `LightCatalog` (`9.4`, `9.5`); defensively catches domain errors to record `FAILED`.
     6. Updates `await hueBridgePort.setLightIntensity(command.lightId, nextIntensity)` (`9.4`, `9.5`); on failure (`9.10`), records `FAILED` + `AdjustLightIntensityCommandFailedEvent`.
     7. Marks command `PROCESSED`, saves via `adjustLightIntensityCommandRepository.save(command)`, publishes `LightIntensityAdjustedEvent`, and logs `CommandId` via `LoggerPort`.

### Adapters (`src/adapters/`)

#### Driving Adapters (`src/adapters/in/`)

All driving adapters depend strictly on `ports/in`, `domain/model`, and (for REST) type-only `generated/openapi/`; they never import `adapters/out`, `ports/out`, concrete `application` classes, or `src/composition/**`.

1. **HTTP REST Adapter (`src/adapters/in/rest/`)**:
   - `LightControlRestController` (`light-control.controller.ts`): Implements the generated type-only OpenAPI server contract interface (`import type { LightControlApiContract, ... } from '../../../../generated/openapi/midi-server-api'`). Injects `SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE` and `SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE` from `ports/in/light-control/`:
     - `POST /midi/flip` (`@HttpCode(202)`, `submitToggleLightCommand`): enforces `ToggleLightRequestPayload` contract (`additionalProperties: false`), validates `buttonId` -> `ButtonId` (`3.2`), delegates to `SubmitToggleLightCommandUseCase.execute({ buttonId })`, and returns `CommandAcceptedResponsePayload` (`{ commandId, timestamp }`) (`3.1`, `4.1`).
     - `POST /midi/intensity` (`@HttpCode(202)`, `submitAdjustLightIntensityCommand`): enforces `AdjustLightIntensityRequestPayload` contract (`additionalProperties: false`), validates `direction` -> `IntensityDirection.fromString(rawDirection)` (`8.2`), delegates to `SubmitAdjustLightIntensityCommandUseCase.execute({ direction })`, and returns `CommandAcceptedResponsePayload` (`{ commandId, timestamp }`) (`8.1`, `9.1`).
   - `RestExceptionFilter` (`rest-exception.filter.ts`): Translates domain errors (`InvalidButtonIdError` -> `400`, `InvalidIntensityDirectionError` -> `400`, `ButtonMappingNotFoundError` -> `404`, `NoActiveLightSelectedError` -> `409`, `LightNotDimmableError` -> `409`), NestJS `BadRequestException`/malformed JSON (`400` / `INVALID_REQUEST_PAYLOAD`), and unexpected errors (`500` / `INTERNAL_SERVER_ERROR`) into contract-compliant `ErrorResponsePayload`.
   - `docs/api-examples.md`: Working `curl` examples for `POST /midi/flip` and `POST /midi/intensity` remain unchanged alongside `src/api/midi-server-api.yaml`.

2. **Hardware MIDI Adapter (`src/adapters/in/midi/`)**:
   - `MidiMessageDecoder` (`midi-message.decoder.ts`): ACL translating raw MIDI byte tuples (`readonly number[]`) into `MidiInput` domain VOs (`NoteOnMessage`, `NoteOffMessage`, `UnsupportedMidiMessage`) (`2.1`–`2.5`, `7.1`–`7.5`).
   - `MidiHardwareInputAdapter` (`midi-hardware-input.adapter.ts`): Manages local MIDI input ports using the approved `midi` package (`OnApplicationBootstrap` / `OnModuleDestroy`, toggleable via `MIDI_ENABLED`). Decodes via `MidiMessageDecoder`, delegates to `ReceiveMidiInputUseCase.execute(midiInput)`, and catches/logs unexpected errors without interrupting subsequent input processing (`2.1`–`2.5`, `7.1`–`7.5`).

3. **Startup Lifecycle Adapter (`src/adapters/in/lifecycle/`)**:
   - `LightControlStartupAdapter` (`light-control-startup.adapter.ts`): Implements NestJS `OnModuleInit` and `OnApplicationBootstrap`. Injects only `LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE`, `REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE`, and `REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE` from `ports/in/light-control/`:
     - `onModuleInit()` awaits configuration loading (`1.1`–`1.5`, `5.1`–`5.6`).
     - `onApplicationBootstrap()` replays persisted `PENDING` Toggle Light Commands (`4.6`) and Adjust Light Intensity Commands (`9.8`) strictly after all `OnModuleInit` hooks across modules have completed.

#### Driven Adapters (`src/adapters/out/`)

All driven adapters are pure TypeScript classes (zero `@nestjs/*`, zero `adapters/in`, zero `ports/in`, zero `application`, zero `generated/openapi`, zero `src/composition/**`), grouped strictly by technical role, logging exclusively via `LoggerPort` (raw `console.*` confined strictly to `ConsoleLoggerAdapter`):

1. **Configuration Loader Adapters (`src/adapters/out/config/`)** *(moved out of `persistence/` per technical-role grouping)*:
   - `JsonLightCatalogConfigAdapter` (`json-light-catalog-config.adapter.ts`): Implements `LightCatalogConfigurationPort` using `node:fs/promises` and `LoggerPort`. Reads `.device_info/device-info.json` (`LIGHT_CATALOG_FILE_PATH`) and parses CLIP v2 `data[]` into `HueLight` instances (`1.1`, `5.1`), preserving `DimmingCapability.dimmable(minimumDimLevel)` (defaulting silently to `MinimumDimLevel.DEFAULT` `1%` when `min_dim_level` is omitted/null; logging warning via `LoggerPort` and falling back to `1%` when malformed/out-of-range) or `DimmingCapability.nonDimmable()`. Missing, unreadable, or invalid JSON logs a warning via `LoggerPort` and returns `[]` without throwing (`1.4`).
   - `JsonButtonMappingConfigAdapter` (`json-button-mapping-config.adapter.ts`): Implements `ButtonMappingConfigurationPort` using `node:fs/promises` and `LoggerPort`, reading `.device_info/device-mappings.json` (`BUTTON_MAPPINGS_FILE_PATH`) (`1.2`, `1.5`).
   - `EnvIntensityControlConfigAdapter` (`env-intensity-control-config.adapter.ts`): Implements `IntensityControlConfigurationPort` using `LoggerPort` and injected raw config strings/callback (zero direct `process.env` reads inside the adapter):
     - Parses optional `INTENSITY_INCREASE_BUTTON_ID` (default `36`) and `INTENSITY_DECREASE_BUTTON_ID` (default `37`) strictly as trimmed base-10 integers (`/^-?\d+$/`) via `ButtonId.create(...)` and `IntensityButtonMapping.create(...)` (`5.2`), logging a warning via `LoggerPort` and falling back to `36`/`37` when unreadable, blank, invalid, out-of-range, or identical (`5.4`).
     - Parses optional `INTENSITY_STEP` (default `10%`) via `IntensityStep.create(...)` (`5.3`), logging a warning via `LoggerPort` and falling back to `10%` when unreadable, blank, non-numeric, `<= 0`, or `> 100` (`5.5`).

2. **Stateful Persistence & Repository Adapters (`src/adapters/out/persistence/`)** *(strictly stateful repositories and command stores — zero config loaders, zero ephemeral runtime registries)*:
   - `JsonFileCommandStore<TCommand, TRecord>` (`json-file-command-store.ts`): Generic local JSON command-store engine encapsulating serialized `writeQueue` promise chaining, `ENOENT`-safe JSON array reads, shared base-field validation (`commandId`, `createdAt`, `status`, optional `processedAt`/`failedAt`/`failureReason`), upsert-by-`commandId`, atomic temp-file + `rename` writes (`mkdir(..., { recursive: true })` + unique `.tmp` + `rename` + error cleanup), `findById(commandId)`, and deterministic `findPending(page: PageRequest)` (`createdAt ASC`, then `commandId ASC`) (`4.1`, `4.6`, `9.1`, `9.8`).
   - `JsonFileToggleLightCommandRepository` (`json-file-toggle-light-command.repository.ts`): Implements `ToggleLightCommandRepository` (`COMMAND_STORE_FILE_PATH`, default `.device_info/toggle-light-commands.json`) by delegating storage, concurrency serialization, atomic writes, and pagination to `JsonFileCommandStore` with a `ToggleLightCommand` record codec (`4.1`, `4.6`).
   - `JsonFileAdjustLightIntensityCommandRepository` (`json-file-adjust-light-intensity-command.repository.ts`): Implements `AdjustLightIntensityCommandRepository` (`INTENSITY_COMMAND_STORE_FILE_PATH`, default `.device_info/adjust-light-intensity-commands.json`) by delegating to `JsonFileCommandStore` with an `AdjustLightIntensityCommand` record codec (`9.1`, `9.8`).
   - `InMemoryLightCatalogRepository` (`in-memory-light-catalog.repository.ts`): Implements `LightCatalogRepository` initialized with `LightCatalog.empty()`.
   - `InMemoryActiveLightRepository` (`in-memory-active-light.repository.ts`): Implements `ActiveLightRepository` initialized with `ActiveLight.none()` (`6.1`), returning reconstituted defensive copies on `get()`/`save()`.

3. **In-Process Async Event Bus (`src/adapters/out/events/`)**:
   - `InProcessAsyncEventBusAdapter` (`in-process-async-event-bus.adapter.ts`): Implements `DomainEventPublisher` using Node stdlib `node:events` (`EventEmitter`) + a **single** `setImmediate(...)` async dispatch boundary in `publish(event)` and `LoggerPort` for subscriber error reporting.
   - Exposes generic event-type-keyed subscription:
     ```ts
     public subscribe<TEvent extends DomainEvent>(
       eventType: TEvent['eventType'],
       handler: DomainEventHandler<TEvent>,
     ): void
     ```
     Wraps every subscriber invocation in `void Promise.resolve().then(() => handler(event)).catch(...)` and logs `event.eventType` (plus `CommandId` whenever `'commandId' in event && event.commandId instanceof CommandId`) via `LoggerPort.error(...)` so bus failures never crash or stall processing. Eliminates per-event hardcoded subscribe methods (`subscribeToCommandStored`, `subscribeToLightToggled`).

4. **Philips Hue Bridge CLIP v2 Adapter (`src/adapters/out/hue/`)**:
   - `HueBridgeHttpAdapter` (`hue-bridge-http.adapter.ts`): Implements `HueBridgePort` using approved `axios` and `LoggerPort` with plain config `{ baseUrl: string; applicationKey: string; timeoutMs?: number }`:
     - `getLightState(lightId)`: `GET ${baseUrl}/clip/v2/resource/light/${encodeURIComponent(lightId.value)}` with `hue-application-key` header; validates HTTP 200 and `data[0].on.on` boolean (`4.2`, `4.7`).
     - `setLightState(lightId, targetState)`: `PUT ${baseUrl}/clip/v2/resource/light/${encodeURIComponent(lightId.value)}` with `{ on: { on: targetState.isOn() } }` (`4.3`, `4.4`, `4.8`).
     - `getLightStatus(lightId)`: `GET ${baseUrl}/clip/v2/resource/light/${encodeURIComponent(lightId.value)}` (`9.2`, `9.6`, `9.9`): validates `on.on`; returns `HueLightStatus.nonDimmable(lightState)` when `dimming` is `undefined`/`null`; rejects non-object/array `dimming` or invalid `brightness` (`9.9`); defaults omitted/null `min_dim_level` silently to `MinimumDimLevel.DEFAULT` (`1%`), logging a warning via `LoggerPort` and falling back to `1%` only when malformed or out of range (`<= 0` or `> 100`).
     - `setLightIntensity(lightId, targetIntensity)`: `PUT ${baseUrl}/clip/v2/resource/light/${encodeURIComponent(lightId.value)}` with `{ dimming: { brightness: targetIntensity.value } }` (omitting `on`) (`9.4`, `9.5`, `9.10`).
   - `hue-clip-v2.types.ts`: ACL external HTTP DTO types confined to `adapters/out/hue`.

5. **System Utility Adapters (`src/adapters/out/system/`)**:
   - `SystemClockAdapter` (`system-clock.adapter.ts`): Implements `ClockPort` returning `new Date()`.
   - `UuidCommandIdGeneratorAdapter` (`uuid-command-id-generator.adapter.ts`): Implements `CommandIdGeneratorPort` using Node stdlib `node:crypto` (`randomUUID()`).
   - `ConsoleLoggerAdapter` (`console-logger.adapter.ts`): Pure TypeScript implementation of `LoggerPort` delegating `info`/`warn`/`error` to `console.info`/`console.warn`/`console.error` (sole location of raw `console.*` in `application`/`adapters/out`).

#### Modular Composition Root (`src/composition/` & thin `src/app.module.ts`)

Lives outside the 4 architectural layers (forbidden to be imported by `domain`, `ports`, `application`, or `adapters`):

1. `src/composition/tokens.ts`: Declares strictly the internal DI `Symbol` tokens actively bound/injected in NestJS composition modules (zero unused per-port `ports/out` tokens): shared infrastructure tokens (`CLOCK_PORT`, `COMMAND_ID_GENERATOR_PORT`, `LOGGER_PORT`, `IN_PROCESS_ASYNC_EVENT_BUS`, `DOMAIN_EVENT_PUBLISHER`), the optional cross-capability read-side token (`MIDI_ECHO_SUPPRESSION_PORT`), and `LIGHT_CONTROL_GRAPH` (internal to `LightControlModule`). Inbound use-case `Symbol` tokens remain exported exclusively from `src/ports/in/light-control/`.
2. `src/composition/env.helpers.ts`: Exports default path constants (`.device_info/device-info.json`, `.device_info/device-mappings.json`, `.device_info/toggle-light-commands.json`, `.device_info/adjust-light-intensity-commands.json`) and pure env-parsing helpers (`resolveEnvString`, `resolveOptionalEnvString`, `normalizeHueBridgeBaseUrl`, `resolveBooleanEnvFlag`).
3. `src/composition/shared-infrastructure.module.ts`: `@Module` providing & exporting `CLOCK_PORT` (`SystemClockAdapter`), `COMMAND_ID_GENERATOR_PORT` (`UuidCommandIdGeneratorAdapter`), `LOGGER_PORT` (`ConsoleLoggerAdapter`), `IN_PROCESS_ASYNC_EVENT_BUS` (`InProcessAsyncEventBusAdapter`), and `DOMAIN_EVENT_PUBLISHER` (`useExisting: IN_PROCESS_ASYNC_EVENT_BUS`).
4. `src/composition/light-control.wiring.ts`: Pure TypeScript factory `createLightControlGraph(options)` (zero `@nestjs/*` imports) constructing and wiring the full Light Control object graph (`adapters/out/config`, `adapters/out/persistence`, `adapters/out/hue`, `domain/services/light-control`, all 6 `application/light-control` use-case services, and both async command handlers subscribed via `eventBus.subscribe('COMMAND_STORED', ...)`) from plain options + shared infrastructure (`eventBus`, `clock`, `commandIdGenerator`, `logger`, optional `midiEchoSuppressionPort`). Reused directly by both `LightControlModule` (production) and `test/support/wiring.ts` (inbound-port tests) so production and test wiring never drift.
5. `src/composition/light-control.module.ts`: Dynamic NestJS `@Module` exposing `static register(options?: { readonly imports?: ModuleMetadata['imports'] }): DynamicModule` with `imports: [SharedInfrastructureModule, ...(options?.imports ?? [])]`. This preserves NestJS DI encapsulation with zero static dependency on any sibling capability:
   - Constructs `LIGHT_CONTROL_GRAPH` via `useFactory` injecting `ConfigService`, `CLOCK_PORT`, `COMMAND_ID_GENERATOR_PORT`, `LOGGER_PORT`, `IN_PROCESS_ASYNC_EVENT_BUS`, and `{ token: MIDI_ECHO_SUPPRESSION_PORT, optional: true }`, delegating to `createLightControlGraph(...)`.
   - Exposes each of the 6 `ports/in/light-control` use-case tokens from `LIGHT_CONTROL_GRAPH` (`useFactory: (graph) => graph.<useCase>`), registers `LightControlRestController`, `APP_FILTER` (`RestExceptionFilter`), `LightControlStartupAdapter`, `MidiMessageDecoder`, and `MidiHardwareInputAdapter`, and exports all 6 `ports/in/light-control` use-case tokens.
   - When used standalone (`LightControlModule.register()`), `MIDI_ECHO_SUPPRESSION_PORT` resolves cleanly to `undefined`; when `AppModule` passes a module exporting `MIDI_ECHO_SUPPRESSION_PORT` in `options.imports`, NestJS resolves it deterministically to the single shared registry instance with zero module cycles.
6. `src/app.module.ts`: Thin root `@Module` importing `ConfigModule.forRoot({ isGlobal: true })`, `SharedInfrastructureModule`, `LightControlModule.register({ imports: [...] })`, and sibling capability modules:
   - **Interim (while `midi-panel-feedback` providers remain in `AppModule` pending `.kiro/specs/midi-panel-feedback/design.md` sync)**: A lightweight local `MidiEchoSuppressionBridgeModule` provides and exports the singleton `InMemoryMidiSelfEchoRegistry` under both `MIDI_ECHO_SUPPRESSION_PORT` and `MIDI_SELF_ECHO_REGISTRY` (`useExisting`); `AppModule` imports `MidiEchoSuppressionBridgeModule` (for `SyncMidiPanelIndicatorAsyncHandler`) and passes `LightControlModule.register({ imports: [MidiEchoSuppressionBridgeModule] })` so both capabilities share the exact same singleton instance across NestJS DI module boundaries.
   - **Target (once `MidiPanelFeedbackModule` is extracted)**: `MidiPanelFeedbackModule` imports only `SharedInfrastructureModule` and exports `MIDI_ECHO_SUPPRESSION_PORT`; `AppModule` imports `MidiPanelFeedbackModule` and `LightControlModule.register({ imports: [MidiPanelFeedbackModule] })` with zero circular module imports.

Runtime environment variables (100% backward-compatible; zero additions or breaking changes):
- Existing (`project.md`): `PORT`, `HUE_BRIDGE_HOST`, `HUE_APPLICATION_KEY`, `NODE_TLS_REJECT_UNAUTHORIZED`.
- Existing optional overrides: `LIGHT_CATALOG_FILE_PATH` (default `.device_info/device-info.json`), `BUTTON_MAPPINGS_FILE_PATH` (default `.device_info/device-mappings.json`), `COMMAND_STORE_FILE_PATH` (default `.device_info/toggle-light-commands.json`), `MIDI_ENABLED` (default `'true'`), `INTENSITY_INCREASE_BUTTON_ID` (default `'36'`), `INTENSITY_DECREASE_BUTTON_ID` (default `'37'`), `INTENSITY_STEP` (default `'10'`), `INTENSITY_COMMAND_STORE_FILE_PATH` (default `.device_info/adjust-light-intensity-commands.json`).

## Error Handling & Invariants

| Requirement | Condition | Domain Exception / Result | HTTP Status & Payload |
| :--- | :--- | :--- | :--- |
| 1.3 | Configured Button Mapping references a light name absent from Light Catalog | Omitted by `ButtonMappingResolver` (treated as unmapped; startup continues) | N/A (startup) |
| 1.4 | Light Catalog file missing, unreadable, or invalid JSON at startup | Empty `LightCatalog` (`[]`); warning logged via `LoggerPort`; startup continues | N/A (startup) |
| 1.5 | Button Mapping file missing, unreadable, or invalid JSON at startup | Empty mappings (`[]`); warning logged via `LoggerPort`; startup continues | N/A (startup) |
| 2.2, 7.5 | Connected MIDI controller emits Note Off Message (toggle or intensity button) | `MidiInputHandlingResult { outcome: 'IGNORED_NON_TRIGGERING' }` | N/A (MIDI) |
| 2.3, 7.5 | Connected MIDI controller emits Note On Message with velocity `0` (toggle or intensity button) | `MidiInputHandlingResult { outcome: 'IGNORED_NON_TRIGGERING' }` | N/A (MIDI) |
| 2.4, 7.5 | Connected MIDI controller emits unsupported or malformed MIDI message | `MidiInputHandlingResult { outcome: 'IGNORED_NON_TRIGGERING' }` | N/A (MIDI) |
| 2.5 | Connected MIDI controller emits triggering Note On for a Button Identifier with neither active Button Mapping nor active Intensity Button Mapping | `MidiInputHandlingResult { outcome: 'IGNORED_UNMAPPED', buttonId }` (no command stored, processing continues) | N/A (MIDI) |
| 3.1 | Remote caller submits valid mapped Button Identifier to `POST /midi/flip` | `AcceptedToggleLightCommand { commandId, timestamp }` | `202 Accepted` (`CommandAcceptedResponsePayload`) |
| 3.2 | Remote caller submits missing, blank, non-integer, or out-of-range (`< 0` or `> 127`) `buttonId`, malformed JSON, non-object body, or unknown extra properties to `POST /midi/flip` | `InvalidButtonIdError` (`INVALID_BUTTON_IDENTIFIER`) / `INVALID_REQUEST_PAYLOAD` (no command stored, no Hue Bridge call) | `400 Bad Request` (`ErrorResponsePayload`) |
| 3.3, 5.6 | Remote caller submits valid Button Identifier (`0..127`) with no active Button Mapping (including superseded intensity buttons) to `POST /midi/flip` | `ButtonMappingNotFoundError` (`BUTTON_MAPPING_NOT_FOUND`) (no command stored, no Hue Bridge call) | `404 Not Found` (`ErrorResponsePayload`) |
| 4.5 | Duplicate or concurrent execution attempt for an already-`PROCESSED`, `FAILED`, or in-flight Toggle `CommandId` | Idempotent no-op via `IdempotentCommandRunner`; `CommandLifecycle` (`InvalidCommandStateTransitionError`) guards aggregate invariant | N/A (async) |
| 4.6 | Persisted `PENDING` Toggle Light Command replayed at startup whose Button Identifier is no longer mapped | Command transitions `PENDING -> FAILED` (`FailureReason`), persisted, `ToggleLightCommandFailedEvent` emitted; other commands unaffected | N/A (startup async) |
| 4.7 | Hue Bridge `GET` Light State request fails or returns malformed data during toggle execution | Command transitions `PENDING -> FAILED`, persisted, `ToggleLightCommandFailedEvent` emitted; Active Light unchanged; bus continues | N/A (async) |
| 4.8 | Hue Bridge `PUT` Light State request fails during toggle execution | Command transitions `PENDING -> FAILED`, persisted, `ToggleLightCommandFailedEvent` emitted; Active Light unchanged; bus continues | N/A (async) |
| 5.1 | Dimmable Light in Light Catalog has omitted, malformed, or out-of-range (`<= 0` or `> 100`) `min_dim_level` | Defaults to `MinimumDimLevel.DEFAULT` (`1%`); warning logged via `LoggerPort` if malformed; startup continues | N/A (startup) |
| 5.4 | Intensity Button Mapping config missing, unreadable, blank/whitespace-only, non-integer, out-of-range (`< 0` or `> 127`), or identical Increase/Decrease buttons | Falls back to default `IntensityButtonMapping` (`36`/`37`); warning logged via `LoggerPort` when invalid/unreadable; startup continues | N/A (startup) |
| 5.5 | Intensity Step config missing, unreadable, blank/whitespace-only, non-numeric, `<= 0%`, or `> 100%` | Falls back to `IntensityStep.DEFAULT` (`10%`); warning logged via `LoggerPort` when invalid/unreadable; startup continues | N/A (startup) |
| 5.6 | Configured Button Mapping shares a Button Identifier with the active Intensity Button Mapping | Excluded from active `ButtonMapping`s by `ButtonMappingResolver` and enforced as invariant in `LightCatalog.create(...)` | `404 Not Found` on `POST /midi/flip` |
| 7.3 | MIDI controller triggers Increase/Decrease Intensity Button while no Active Light is selected | `MidiInputHandlingResult { outcome: 'IGNORED_NO_ACTIVE_LIGHT', buttonId, direction }` (no command stored, processing continues) | N/A (MIDI) |
| 7.4 | MIDI controller triggers Increase/Decrease Intensity Button while Active Light is not a Dimmable Light | `MidiInputHandlingResult { outcome: 'IGNORED_NON_DIMMABLE_ACTIVE_LIGHT', buttonId, direction, activeLightId }` (no command stored, processing continues) | N/A (MIDI) |
| 8.1 | Remote caller submits valid `direction` (`INCREASE` or `DECREASE`) while a dimmable Active Light is selected to `POST /midi/intensity` | `AcceptedAdjustLightIntensityCommand { commandId, timestamp }` | `202 Accepted` (`CommandAcceptedResponsePayload`) |
| 8.2 | Remote caller submits missing, blank, non-string, or unsupported `direction`, malformed JSON, non-object body, or unknown extra properties to `POST /midi/intensity` | `InvalidIntensityDirectionError` (`INVALID_INTENSITY_DIRECTION`) / `INVALID_REQUEST_PAYLOAD` (no command stored, no Hue Bridge call) | `400 Bad Request` (`ErrorResponsePayload`) |
| 8.3 | Remote caller submits valid `POST /midi/intensity` when no Active Light is selected | `NoActiveLightSelectedError` (`NO_ACTIVE_LIGHT_SELECTED`) (no command stored, no Hue Bridge call) | `409 Conflict` (`ErrorResponsePayload`) |
| 8.4 | Remote caller submits valid `POST /midi/intensity` when the selected Active Light is not a Dimmable Light | `LightNotDimmableError` (`LIGHT_NOT_DIMMABLE`) (no command stored, no Hue Bridge call) | `409 Conflict` (`ErrorResponsePayload`) |
| 9.3 | Target dimmable Hue Light's queried Light State is `OFF` during intensity command execution | Adjustment ignored without calling `setLightIntensity` or switching `ON`; command transitions `PENDING -> PROCESSED`, persisted, `LightIntensityAdjustmentIgnoredEvent` emitted | N/A (async) |
| 9.6 | Target Hue Light is reported as not a Dimmable Light by Hue Bridge during intensity command execution | Command transitions `PENDING -> FAILED` (`FailureReason`), persisted, `AdjustLightIntensityCommandFailedEvent` emitted; no brightness update; bus continues | N/A (async) |
| 9.7 | Duplicate or concurrent execution attempt for an already-`PROCESSED`, `FAILED`, or in-flight Intensity `CommandId` | Idempotent no-op via `IdempotentCommandRunner`; `CommandLifecycle` (`InvalidCommandStateTransitionError`) guards aggregate invariant | N/A (async) |
| 9.8 | Persisted `PENDING` Adjust Light Intensity Command replayed at startup whose target light is absent or non-dimmable in loaded Light Catalog | Command transitions `PENDING -> FAILED` (`FailureReason`), persisted, `AdjustLightIntensityCommandFailedEvent` emitted; other commands unaffected | N/A (startup async) |
| 9.9 | Hue Bridge `GET` light status fails or returns malformed data during intensity execution | Command transitions `PENDING -> FAILED`, persisted, `AdjustLightIntensityCommandFailedEvent` emitted; bus continues | N/A (async) |
| 9.10 | Hue Bridge `PUT` light intensity fails during intensity execution | Command transitions `PENDING -> FAILED`, persisted, `AdjustLightIntensityCommandFailedEvent` emitted; bus continues | N/A (async) |
| — | Unexpected infrastructure error during HTTP command intake (`POST /midi/flip` or `POST /midi/intensity`) | Unhandled `Error` caught by `RestExceptionFilter` (`INTERNAL_SERVER_ERROR`) | `500 Internal Server Error` (`ErrorResponsePayload`) |

## Testing Strategy

- **Test Root & Jest Discovery**:
  - `package.json` configures Jest with `"rootDir": "."` and `"testRegex": ".*\\.spec\\.ts$"`, discovering all `test/**/*.spec.ts` suites via plain `npm test`. `tsconfig.build.json` excludes `test/` and `**/*spec.ts`.
- **Modular Test Support (`test/support/`)** *(replaces monolithic `test/ports/in/inbound-port-test-support.ts`)*:
  - `test/support/polling.ts`: Exports `waitForCondition` and `WaitForConditionOptions` (sole authorized `setTimeout` polling primitive; zero `setTimeout` directly inside `*.spec.ts`).
  - `test/support/fixtures.ts`: Per-test isolated temporary directory (`fs.mkdtemp`) and fixture/store I/O helpers (`TempLightControlWorkspace`) writing/removing/corrupting `device-info.json` and `device-mappings.json`, and seeding/reading `toggle-light-commands.json` and `adjust-light-intensity-commands.json`.
  - `test/support/hue-bridge-http-stub.ts`: Wire-level HTTP stub server built with Node.js stdlib `node:http` bound to `127.0.0.1:0`, stubbing `GET` and `PUT` `/clip/v2/resource/light/:id` (header validation, dimmable/non-dimmable responses, failure injection, latency simulation).
  - `test/support/wiring.ts`: Exports modular `LightControlTestHarness` composing `TempLightControlWorkspace`, `HueBridgeHttpStub`, and **reusing `createLightControlGraph(...)` from `src/composition/light-control.wiring.ts`** (zero duplicated wiring graph, zero code mocking), plus getter-only `getActiveLightSnapshot()` and event re-dispatch helpers (`redispatchCommandStoredEvent`, `redispatchIntensityCommandStoredEvent`) for idempotency tests (`4.5`, `9.7`).
- **Inbound Boundary Tests (Default)**:
  - **Inbound Ports (`test/ports/in/light-control/`)** *(distinct filenames mirroring `src/ports/in/light-control/`; zero duplicate basenames across `test/ports/in` and `test/adapters/in`; invoke `ports/in` exclusively; assert getters, Hue stub state, and persisted JSON command store via `waitForCondition`; zero direct domain behavior calls; zero `jest.mock`/`jest.spyOn`/`jest.fn`)*:
    - `test/ports/in/light-control/load-light-control-configuration.use-case.spec.ts`: 1-to-1 coverage for EARS `1.1`–`1.5`, `5.1`–`5.6`.
    - `test/ports/in/light-control/receive-midi-input.use-case.spec.ts`: 1-to-1 coverage for EARS `2.1`–`2.5`, `4.1`–`4.4`, `7.1`–`7.5`, `9.1`–`9.5`.
    - `test/ports/in/light-control/submit-toggle-light-command.use-case.spec.ts`: 1-to-1 coverage for EARS `3.1`–`3.3`, `4.1`–`4.5`, `4.7`–`4.8`, `5.6`, `6.1`–`6.3`.
    - `test/ports/in/light-control/replay-pending-toggle-light-commands.use-case.spec.ts`: 1-to-1 coverage for EARS `4.6`, `4.2`–`4.5`, `4.7`–`4.8`, `6.2`.
    - `test/ports/in/light-control/submit-adjust-light-intensity-command.use-case.spec.ts`: 1-to-1 coverage for EARS `6.1`–`6.3`, `8.1`–`8.4`, `9.1`–`9.7`, `9.9`–`9.10`.
    - `test/ports/in/light-control/replay-pending-adjust-light-intensity-commands.use-case.spec.ts`: 1-to-1 coverage for EARS `9.8`, `9.2`–`9.7`, `9.9`–`9.10`.
  - **Complex Pure Domain Unit Tests**: `None`. All domain rules (range/distinctness validation, `ON <-> OFF` toggle, symmetric `[minimumDimLevel, 100]` brightness clamping, `OFF -> ON` Active Light selection, Note On velocity `> 0`, button precedence resolution, `PENDING -> PROCESSED | FAILED` lifecycle) are straightforward and thoroughly verified through inbound-boundary tests.
  - **HTTP APIs (`test/adapters/in/rest/light-control.controller.spec.ts`)**: Boots the real `AppModule` with Supertest over real HTTP (`MIDI_ENABLED=false`, per-test isolated temp JSON files, `HueBridgeHttpStub`, `waitForCondition` from `test/support/polling.ts`). Verifies `POST /midi/flip` (`202`, `400`, `404`, `500`, async toggle, startup replay) and `POST /midi/intensity` (`202`, `400`, `409`, `500`, async clamping, startup replay).
  - **MIDI Driving Adapter (`test/adapters/in/midi/midi-hardware-input.adapter.spec.ts`)**: Feeds raw MIDI byte sequences into `MidiHardwareInputAdapter.handleRawMidiMessage(...)` wired through `test/support/wiring.ts` (`LightControlTestHarness`) and `HueBridgeHttpStub` to verify raw MIDI ACL decoding + `2.1`–`2.5`, `7.1`–`7.5` end-to-end without physical MIDI hardware or mocks.
- **Real Wiring & External Systems**:
  - **Standard infrastructure**: `None` (local JSON files in per-test isolated temp directories; no external database or broker).
  - **External HTTP APIs**: Wire-level `HueBridgeHttpStub` (`test/support/hue-bridge-http-stub.ts`) stubbing `GET` and `PUT` `/clip/v2/resource/light/:id` so `npm test` never communicates with a real Philips Hue Bridge.
- **Split Architecture Tests (`test/architecture/`)** *(replaces monolithic `test/architecture/architecture.spec.ts`)*:
  - `test/architecture/ts-module-graph.ts`: Shared TypeScript Compiler API AST/graph utility module (`collectTsFiles`, `parseSourceFile`, `extractModuleReferences`, `resolveModuleReference`, `classifyProjectPath` classifying `src/composition/**`, `src/app.module.ts`, `src/main.ts` as `COMPOSITION_ROOT`, subdomain & `adapters/out` role classifiers, `findDirectedCycles`, `formatViolation`).
  - `test/architecture/hexagonal-dependencies.spec.ts`: Enforces the following rules repository-wide, with an explicit, bounded **Interim Un-migrated `midi-panel-feedback` Allowlist** (listed below in Step 5 and to be emptied to `{}` once `.kiro/specs/midi-panel-feedback/design.md` executes its reorganization sync):
    1. Cycle-free 4-layer dependencies across `domain/model`, `domain/services`, `ports/in`, `ports/out`, `application`, `adapters/in`, `adapters/out`, plus zero legacy directories (`src/port`, `src/adapter`, `src/domain/service`, `src/util`) *(unconditional repository-wide)*.
    2. Composition-root isolation: all 4 architectural layers (`domain`, `ports`, `application`, `adapters`) never import `src/app.module.ts`, `src/main.ts`, or `src/composition/**` *(unconditional repository-wide)*.
    3. Subdomain module boundaries (`shared/` + `<capability>/`): `shared/` never imports any capability module and `light-control/` never imports any sibling capability module *(unconditional immediately)*; no flat catch-all files directly under `domain/model/`, `domain/services/`, `ports/in/`, `ports/out/`, or `application/` *(enforced strictly for `shared/`, `light-control/`, and all new files immediately; allowlists ONLY the 13 existing flat `midi-panel-feedback` files until its sync)*.
    4. `ports/out` purity: zero `Symbol(...)` exports in `src/ports/out/**` (DI `Symbol` tokens confined to `ports/in` and `src/composition/tokens.ts`) *(enforced strictly for `src/ports/out/shared/**`, `src/ports/out/light-control/**`, and all new files immediately; allowlists ONLY the 4 existing un-migrated `midi-panel-feedback` outbound ports—`src/ports/out/midi-self-echo-registry.port.ts`, `src/ports/out/panel-led-configuration.port.ts`, `src/ports/out/panel-led-configuration.repository.ts`, and `src/ports/out/midi-output.port.ts`—until its sync)*.
    5. `adapters/out` technical-role placement: `adapters/out` has zero `@nestjs/*` and zero `generated/openapi/**` *(unconditional repository-wide)*; `src/adapters/out/persistence/**` contains strictly stateful repositories/stores (zero `*ConfigAdapter` or `*Registry` files) and config loaders reside in `src/adapters/out/config/**` *(enforced strictly for all Light Control adapters and new files immediately; allowlists ONLY `src/adapters/out/persistence/env-panel-led-config.adapter.ts` and `src/adapters/out/persistence/in-memory-midi-self-echo-registry.ts` until its sync)*.
    6. Domain & logging purity: zero `Date.now()`, wall-clock `new Date()`/`Date()`, `randomUUID()`, `process.env`, `console.*`, decorators, or Node/3rd-party imports in `src/domain/**` and zero decorators/`@nestjs/*` in `domain`/`ports`/`application` *(unconditional repository-wide)*; zero raw `console.*` in `src/application/**` or `src/adapters/out/**` outside `src/adapters/out/system/console-logger.adapter.ts` *(enforced strictly for `application/shared/**`, `application/light-control/**`, all Light Control `adapters/out/**`, and all new files immediately; allowlists ONLY `src/application/sync-midi-panel-indicator.async-handler.ts`, `src/adapters/out/persistence/env-panel-led-config.adapter.ts`, and `src/adapters/out/midi/midi-hardware-output.adapter.ts` until its sync)*.
    7. Strict 1-to-1 `ports/in` `*UseCase` -> `application` service cardinality and zero `ports/in` implementations on `*AsyncHandler` classes *(unconditional repository-wide)*.
    8. Type-only `generated/openapi/midi-server-api.d.ts` outside `src/` imported strictly via `import type` inside `src/adapters/in/rest/` *(unconditional repository-wide)*.
  - `test/architecture/testing-conventions.spec.ts`: Enforces:
    1. Every `src/ports/in/<relative-subpath>/<basename>.use-case.ts` has a matching `test/ports/in/<relative-subpath>/<basename>.spec.ts` (preserving relative capability subpath—enforcing `test/ports/in/light-control/<basename>.spec.ts` for all 6 Light Control ports immediately while continuing to verify `test/ports/in/load-panel-led-configuration.use-case.spec.ts` until `midi-panel-feedback` migrates its port into `midi-panel-feedback/`).
    2. Zero duplicate test basenames across `test/ports/in/**` and `test/adapters/in/**` *(enforced strictly for all Light Control and new tests immediately; allowlists ONLY the pre-existing `midi-panel-feedback.spec.ts` pair in `test/ports/in/` and `test/adapters/in/lifecycle/` until `midi-panel-feedback` renames them during its sync)*.
    3. Zero `*.spec.ts` inside `src/` and zero isolated unit tests under `test/application/`, `test/adapters/out/`, or `test/domain/`.
    4. Zero `jest.mock`, `jest.doMock`, `jest.spyOn`, or `jest.fn` in `test/**/*.spec.ts`.
    5. Zero direct domain behavior/transition/evaluation method calls in `test/ports/in/**/*.spec.ts`.
    6. Zero direct `setTimeout` calls inside `test/**/*.spec.ts` (verifying `waitForCondition` is exported from `test/support/polling.ts`).

## Scoped Reorganization Plan & Cross-Capability Coordination

Because this update reorganizes existing Light Control files from flat directories into DDD module subpackages, technical-role `adapters/out` directories, a modular composition root, shared command-pipeline primitives, and modular tests, the scoped reorganization steps (requiring explicit Phase 2 user approval before execution) are:

1. **Extract `shared/` + `light-control/` subpackages**: Move shared primitives (`DomainError` + shared errors, `ButtonId`, `LightId`, `LightState`, `MidiVelocity`, `CommandId`, `CommandKind`, `CommandStatus`, `FailureReason`, `PageRequest`, `DomainEvent`, `CommandStoredEvent`, `LightToggledEvent`) into `src/domain/model/shared/`, introduce `CommandLifecycle` in `src/domain/model/shared/command-lifecycle.ts`, move Light Control domain types and errors into `src/domain/model/light-control/` and `src/domain/services/light-control/`, move Light Control inbound ports into `src/ports/in/light-control/`, split outbound ports into `src/ports/out/shared/` (adding `LoggerPort`, `PendingCommandRepository`, `MidiEchoSuppressionPort`) and `src/ports/out/light-control/`, and split application layer into `src/application/shared/` (`command-intake.ts`, `pending-command-replay.ts`, `idempotent-command-runner.ts`) + `src/application/light-control/`.
2. **Reorganize `adapters/out` by technical role & generalize bus/logging**: Move `JsonLightCatalogConfigAdapter`, `JsonButtonMappingConfigAdapter`, and `EnvIntensityControlConfigAdapter` from `src/adapters/out/persistence/` to `src/adapters/out/config/`; extract `JsonFileCommandStore` in `src/adapters/out/persistence/json-file-command-store.ts` shared by both JSON command repositories; add `ConsoleLoggerAdapter` in `src/adapters/out/system/console-logger.adapter.ts` and replace raw `console.*` across Light Control `application` and `adapters/out`; generalize `InProcessAsyncEventBusAdapter` to generic `subscribe<TEvent>(eventType, handler)` with a single `setImmediate` boundary.
3. **Split monolithic `src/app.module.ts` into `src/composition/`**: Create `src/composition/{tokens.ts,env.helpers.ts,shared-infrastructure.module.ts,light-control.wiring.ts,light-control.module.ts}` with dynamic `LightControlModule.register({ imports })`, and thin `src/app.module.ts` (using an interim `MidiEchoSuppressionBridgeModule` passed into `LightControlModule.register({ imports: [MidiEchoSuppressionBridgeModule] })` so `MIDI_ECHO_SUPPRESSION_PORT` resolves deterministically across NestJS DI boundaries to the shared `InMemoryMidiSelfEchoRegistry` singleton until `MidiPanelFeedbackModule` is extracted).
4. **Modularize tests & split architecture suite**: Replace `test/ports/in/inbound-port-test-support.ts` with `test/support/{polling.ts,fixtures.ts,wiring.ts,hue-bridge-http-stub.ts}` reusing `src/composition/light-control.wiring.ts`, relocate Light Control inbound-port specs to `test/ports/in/light-control/`, and split `test/architecture/architecture.spec.ts` into `test/architecture/{ts-module-graph.ts,hexagonal-dependencies.spec.ts,testing-conventions.spec.ts}`.
5. **Cross-capability coordination & exact interim allowlist for `midi-panel-feedback`**: Sibling capability `midi-panel-feedback` owns its own capability modules (tracked in `.kiro/specs/midi-panel-feedback/design.md`). During Light Control reorganization, imports in `midi-panel-feedback` referencing moved `shared/` primitives, `InProcessAsyncEventBusAdapter.subscribe('LIGHT_TOGGLED', ...)`, `MidiEchoSuppressionPort`, and `test/support/` helpers are updated strictly to keep the repository compiling and all existing tests green without altering `midi-panel-feedback` behavior. Specifically, `src/domain/model/errors.ts` retains only the 3 `midi-panel-feedback` error subclasses (`InvalidIndicatorVelocityError`, `InvalidMidiOutputDeviceFilterError`, `InvalidSelfEchoSuppressionWindowError` extending `DomainError` from `./shared/errors`), and `hexagonal-dependencies.spec.ts` / `testing-conventions.spec.ts` temporarily allowlist strictly the un-migrated `midi-panel-feedback` files enumerated above (13 flat `src/` files, 4 `ports/out` `Symbol` files [`src/ports/out/midi-self-echo-registry.port.ts`, `src/ports/out/panel-led-configuration.port.ts`, `src/ports/out/panel-led-configuration.repository.ts`, `src/ports/out/midi-output.port.ts`], 2 `adapters/out/persistence/` files, 3 raw `console.*` files, and the duplicate `midi-panel-feedback.spec.ts` basename pair)—every one of which is removed when `.kiro/specs/midi-panel-feedback/design.md` executes its reorganization sync (or omitted entirely if both capabilities execute together).

## Build & Compatibility Notes

- **Zero EARS Changes**: Every EARS criterion in `.kiro/specs/light-control/requirements.md` (`1.1`–`9.10`) remains completely unchanged.
- **Zero OpenAPI / REST Changes**: `src/api/midi-server-api.yaml`, `generated/openapi/midi-server-api.d.ts`, `scripts/generate-openapi-types.mjs`, and `docs/api-examples.md` remain completely unchanged.
- **Zero New Dependencies & Zero Sensitive-File Changes**: Requires zero modifications to `package.json`, `package-lock.json`, `tsconfig.json`, `Dockerfile`, or `compose.yaml`.
- **Project Metadata Sync**: Once both `light-control` and `midi-panel-feedback` complete reorganization, `project.md` (`Hexagonal layout`) will be updated to reflect the `shared/` + `<capability>/` subpackages and `src/composition/` root.
- **File Deletion Permission Note**: Executing the scoped reorganization moves/deletes legacy flat files (e.g., `test/ports/in/inbound-port-test-support.ts`, `test/architecture/architecture.spec.ts`, and relocated source/test files), which will require explicit user permission for deletions per `.agents/rules/safety.md` during Phase 4 execution.
