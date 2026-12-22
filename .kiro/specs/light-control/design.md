# Design Document: Light Control

## Overview

The Light Control capability implements Philips Hue on/off light toggling and Active Light intensity adjustment in a cycle-free, 4-layer Hexagonal + Domain-Driven Design (DDD) architecture under `src/` (`domain/model`, `domain/services`, `application`, `ports/in`, `ports/out`, `adapters/in`, `adapters/out`, with `src/app.module.ts` and `src/main.ts` as the composition root).

It satisfies every approved EARS criterion in `.kiro/specs/light-control/requirements.md` (`1.1`–`1.5`, `2.1`–`2.5`, `3.1`–`3.3`, `4.1`–`4.8`, `5.1`–`5.6`, `6.1`–`6.3`, `7.1`–`7.5`, `8.1`–`8.4`, `9.1`–`9.10`) while enforcing:
- Pure, framework-free `domain`, `ports`, and `application` layers (no `@nestjs/*`, no I/O, no wall-clock/UUID/env-var calls in `domain`).
- Command-first asynchronous pipeline for all mutating operations (`ToggleLightCommand` and `AdjustLightIntensityCommand`): synchronous validation -> local JSON command persistence with `PENDING` status -> `CommandStoredEvent` emission -> idempotent asynchronous execution against the Philips Hue Bridge CLIP v2 API -> `PROCESSED`/`FAILED` persistence + business Domain Event emission + startup replay of `PENDING` commands.
- Active Light tracking (`ActiveLight` Aggregate Root) starting empty on startup, updated strictly when a `ToggleLightCommand` succeeds in switching a Hue Light from `OFF` to `ON`, and left unchanged when switching `ON` to `OFF`.
- Contract-first OpenAPI 3.0.3 REST specification in `src/api/midi-server-api.yaml` (`POST /midi/flip` and `POST /midi/intensity`, each returning `202 Accepted` with `CommandAcceptedResponsePayload` or `4xx`/`5xx` with `ErrorResponsePayload`).
- Inbound-boundary testing with real wiring, per-test isolated local JSON storage, a wire-level Node `node:http` Hue Bridge stub server (zero live Hue Bridge calls, zero code mocking), and automated TypeScript Compiler API architecture tests.

## Architecture & Layer Mapping

```text
src/
├── domain/
│   ├── model/        # Aggregates, Entities, VOs, Domain Events, CommandId, CommandStoredEvent, Errors
│   └── services/     # Pure stateless Domain Services & Policies (zero I/O)
├── ports/
│   ├── in/           # Driving use-case interfaces + command/result contracts + Symbol tokens
│   └── out/          # Driven repositories, config loaders, event bus, Hue Bridge, clock & ID SPIs
├── application/      # 1-to-1 inbound use-case services + dedicated async command handlers
├── adapters/
│   ├── in/
│   │   ├── rest/     # NestJS controller implementing generated OpenAPI contract + error filter
│   │   ├── midi/     # Hardware MIDI adapter + raw MIDI byte ACL decoder
│   │   └── lifecycle/# Startup OnModuleInit adapter triggering config load & pending replays
│   └── out/
│       ├── hue/      # Philips Hue Bridge CLIP v2 HTTP adapter (axios; zero @nestjs/*)
│       ├── persistence/ # Local JSON/env config loaders, in-memory LightCatalog/ActiveLight repos, JSON command stores
│       ├── events/   # In-process async event bus (Node EventEmitter + async scheduling)
│       └── system/   # SystemClockAdapter & UuidCommandIdGeneratorAdapter
├── api/
│   └── midi-server-api.yaml # Contract-first OpenAPI 3.0.3 specification
├── app.module.ts     # Composition root (NestJS factory providers & async event bus wiring)
└── main.ts           # NestJS HTTP bootstrap
generated/
└── openapi/          # Generated type-only OpenAPI .d.ts payloads & controller contract (outside src/)
```

### Domain Core (`src/domain/`)

All types in `src/domain/` are pure TypeScript with zero `@nestjs/*`, zero third-party libraries, zero I/O, and zero `Date.now()` / `new Date()` / `crypto.randomUUID()` / `process.env` calls. All collections are defensively copied (`ReadonlyArray<T>` / `ReadonlyMap<K, V>`); all `Date` fields are defensively copied.

#### Domain Model (`src/domain/model/`)

- **Value Objects** *(immutable, self-validating, structural `equals(...)`, static `create(...)` / `reconstitute(...)`)*:
  - `ButtonId` (`button-id.vo.ts`): Wraps integer `0..127` inclusive (`2.1`, `2.5`, `3.1`, `3.2`, `3.3`, `5.2`, `5.4`, `5.6`). Rejects non-integer or out-of-range values with `InvalidButtonIdError`.
  - `LightId` (`light-id.vo.ts`): Wraps non-empty trimmed Hue Light identifier (`1.1`, `6.2`, `9.1`). Throws `InvalidLightIdError` if blank.
  - `LightName` (`light-name.vo.ts`): Wraps non-empty trimmed Hue Light name (`1.1`, `1.2`). Throws `InvalidLightNameError` if blank.
  - `LightState` (`light-state.vo.ts`): Closed value object with `LightState.ON` (`'ON'`) and `LightState.OFF` (`'OFF'`), `static fromBoolean(isOn: boolean): LightState`, `isOn(): boolean`, `toggle(): LightState` (`ON -> OFF`, `OFF -> ON`), and `equals(other)` (`4.2`, `4.3`, `4.4`, `6.2`, `6.3`, `9.2`–`9.5`).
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
  - `MidiVelocity` (`midi-velocity.vo.ts`): Wraps integer `0..127` inclusive; exposes `isTriggering(): boolean` (`value > 0`) (`2.1`, `2.3`, `7.1`, `7.2`, `7.5`). Throws `InvalidMidiVelocityError` if invalid.
  - `MidiInput` (`midi-input.vo.ts`): Discriminated union of immutable VOs (`2.1`–`2.5`, `7.1`–`7.5`):
    - `NoteOnMessage` (`kind: 'NOTE_ON'`, `buttonId: ButtonId`, `velocity: MidiVelocity`)
    - `NoteOffMessage` (`kind: 'NOTE_OFF'`, `buttonId: ButtonId`, `velocity: MidiVelocity`)
    - `UnsupportedMidiMessage` (`kind: 'UNSUPPORTED'`)
  - `CommandId` (`command-id.vo.ts`): Wraps non-empty unique Command Identifier (`4.1`, `4.5`, `9.1`, `9.7`). Throws `InvalidCommandIdError` if blank.
  - `CommandKind` (`command-kind.vo.ts`): Closed enum `'TOGGLE_LIGHT' | 'ADJUST_LIGHT_INTENSITY'` distinguishing command-pipeline dispatches on `CommandStoredEvent` (`4.1`, `4.6`, `9.1`, `9.8`).
  - `CommandStatus` (`command-status.vo.ts`): Closed enum `'PENDING' | 'PROCESSED' | 'FAILED'` (`4.1`, `4.3`, `4.4`, `4.6`–`4.8`, `9.1`, `9.3`–`9.6`, `9.8`–`9.10`).
  - `FailureReason` (`failure-reason.vo.ts`): Wraps non-empty trimmed failure diagnostic string for `FAILED` commands (`4.6`–`4.8`, `9.6`, `9.8`–`9.10`). Throws `InvalidFailureReasonError` if blank.
  - `ButtonMappingDefinition` (`button-mapping-definition.vo.ts`): Unresolved startup config entry (`buttonId: ButtonId`, `targetLightName: LightName`) (`1.2`, `1.3`).
  - `ButtonMapping` (`button-mapping.vo.ts`): Resolved active association between `buttonId: ButtonId` and target Hue Light identity (`lightId: LightId`, `lightName: LightName` — referencing the target `HueLight` solely by typed `LightId` VO, never by direct entity reference) (`1.2`, `5.6`).
  - `PageRequest` (`page-request.vo.ts`): Immutable pagination VO (`pageNumber` integer `>= 0` default `0`; `pageSize` integer `1..100` default `20`) used for bounded deterministic pending-command retrieval (`4.6`, `9.8`).

- **Aggregate Roots & Child Entities** *(identity VO equality, intention-revealing mutators, no public setters)*:
  - `LightCatalog` (`light-catalog.aggregate.ts`) — **Aggregate Root**: Owns the loaded `HueLight` child entities (`ReadonlyArray<HueLight>`), resolved active `ButtonMapping` VOs (`ReadonlyArray<ButtonMapping>`), active `intensityButtonMapping: IntensityButtonMapping`, and configured `intensityStep: IntensityStep` (`1.1`–`1.5`, `5.1`–`5.6`).
    - Enforces invariants in `static create(lights, mappings, intensityButtonMapping = IntensityButtonMapping.defaultMapping(), intensityStep = IntensityStep.DEFAULT)` / `static reconstitute(...)`:
      1. `HueLight` identities (`LightId`) are unique within the catalog (`InvalidLightCatalogError`).
      2. Every active `ButtonMapping.lightId` references an owned `HueLight` (`LightNotFoundError`).
      3. No duplicate `ButtonMapping.buttonId` entries (`InvalidLightCatalogError`).
      4. No active `ButtonMapping.buttonId` collides with `intensityButtonMapping` (`5.6`, `InvalidLightCatalogError`).
    - Provides `static empty()` (empty lights/mappings + default `IntensityButtonMapping` `36`/`37` + default `IntensityStep` `10%`), defensive-copy read-only getters `lights`, `mappings`, `intensityButtonMapping`, `intensityStep`, lookup methods `findMappingByButtonId(buttonId)`, `findIntensityDirectionByButtonId(buttonId)`, `findLightById(lightId)`, and Aggregate Root behavioral entry points delegating strictly to owned `HueLight` child entities:
      - `determineNextLightState(lightId: LightId, currentState: LightState): LightState` (`4.3`, `4.4`)
      - `calculateAdjustedIntensity(lightId: LightId, currentIntensity: LightIntensity, direction: IntensityDirection, effectiveMinimumDimLevel: MinimumDimLevel): LightIntensity` (`9.4`, `9.5`; throws `LightNotFoundError` if `lightId` is absent).
  - `HueLight` (`hue-light.entity.ts`) — **Child Entity** *(owned by `LightCatalog`; never persisted or invoked independently)*: Represents a configured Hue Light with identity `lightId: LightId`, `name: LightName`, and `dimmingCapability: DimmingCapability` (`1.1`, `5.1`), immutable fields (no public setters), identity equality via `lightId.equals(other.lightId)`, and `static create(lightId, name, dimmingCapability = DimmingCapability.nonDimmable())` / `static reconstitute(...)`.
    - `determineNextLightState(currentState: LightState): LightState` delegates to `currentState.toggle()` (`4.3`, `4.4`), invoked strictly through `LightCatalog`.
    - `calculateAdjustedIntensity(currentIntensity: LightIntensity, direction: IntensityDirection, step: IntensityStep, effectiveMinimumDimLevel: MinimumDimLevel): LightIntensity` (`9.4`, `9.5`), invoked strictly through `LightCatalog`:
      - Rejects non-dimmable lights with `LightNotDimmableError`.
      - Uses an exhaustive `switch (direction.value)` with a `never` check (`INCREASE` -> `+step.value`, `DECREASE` -> `-step.value`), normalizes IEEE-754 floating-point noise to 2 decimal places (`Math.round(raw * 100) / 100`), and clamps symmetrically to `[effectiveMinimumDimLevel.value, 100]` so brightness never exceeds `100%`, never drops below `effectiveMinimumDimLevel` (default `1%`), and never turns the light `OFF` (addressing Phase 1 Critic symmetric-clamping note).
  - `ActiveLight` (`active-light.aggregate.ts`) — **Aggregate Root**: Tracks the single most recently turned-on Hue Light solely by typed Identity VO (`lightId: LightId | undefined`) and `selectedAt: Date | undefined` (defensively copied) (`6.1`–`6.3`).
    - `static none(): ActiveLight` initializes with no Active Light selected (`6.1`).
    - `static reconstitute(lightId: LightId | undefined, selectedAt: Date | undefined): ActiveLight` enforces invariant that `lightId` and `selectedAt` are either both defined or both `undefined` (`InvalidActiveLightError`).
    - `recordLightToggled(lightId: LightId, previousState: LightState, newState: LightState, occurredAt: Date): void`: updates `_lightId` and `_selectedAt` ONLY when `!previousState.isOn() && newState.isOn()` (`OFF -> ON` per `6.2`); leaves tracked Active Light unchanged on `ON -> OFF` (`6.3`).
    - Read-only getters `lightId`, `selectedAt`, `hasSelection(): boolean`, and `equals(other)`.
  - `ToggleLightCommand` (`toggle-light-command.aggregate.ts`) — **Aggregate Root**: Represents an accepted Toggle Light Command (`4.1`–`4.8`). Identity `commandId: CommandId`; fields `buttonId: ButtonId`, `createdAt: Date`, `status: CommandStatus`, `processedAt: Date | undefined`, `failedAt: Date | undefined`, `failureReason: FailureReason | undefined`.
    - `static create(commandId, buttonId, createdAt)` starts `PENDING` (`4.1`); `static reconstitute(...)` enforces status-to-timestamp/reason invariants (`4.6`).
    - `isPending(): boolean` (`4.5`), `markProcessed(processedAt: Date): void` (`4.3`, `4.4`), `markFailed(reason: FailureReason, failedAt: Date): void` (`4.6`–`4.8`); invalid transitions throw `InvalidCommandStateTransitionError` (`4.5`).
  - `AdjustLightIntensityCommand` (`adjust-light-intensity-command.aggregate.ts`) — **Aggregate Root**: Represents an accepted Adjust Light Intensity Command (`9.1`–`9.10`). Identity `commandId: CommandId`; fields `lightId: LightId` (target Active Light captured at intake), `direction: IntensityDirection`, `createdAt: Date`, `status: CommandStatus`, `processedAt: Date | undefined`, `failedAt: Date | undefined`, `failureReason: FailureReason | undefined`.
    - `static create(commandId: CommandId, lightId: LightId, direction: IntensityDirection, createdAt: Date): AdjustLightIntensityCommand` initializes `status` to `CommandStatus.PENDING` (`9.1`).
    - `static reconstitute(commandId, lightId, direction, createdAt, status, processedAt, failedAt, failureReason)` restores persisted state while enforcing status-to-timestamp/reason invariants (`9.8`).
    - `isPending(): boolean` (`9.7`), `markProcessed(processedAt: Date): void` (`9.3`, `9.4`, `9.5`), `markFailed(reason: FailureReason, failedAt: Date): void` (`9.6`, `9.8`–`9.10`); invalid transitions throw `InvalidCommandStateTransitionError` (`9.7`).

- **Domain Events & Pipeline Types**:
  - `CommandStoredEvent` (`command-stored.event.ts`): Immutable command-pipeline event (`eventType: 'COMMAND_STORED'`, `commandId: CommandId`, `commandKind: CommandKind`, `occurredAt: Date`) emitted immediately after persisting a `PENDING` `ToggleLightCommand` (`CommandKind.TOGGLE_LIGHT`) or `AdjustLightIntensityCommand` (`CommandKind.ADJUST_LIGHT_INTENSITY`) (`4.1`, `4.6`, `9.1`, `9.8`).
  - `LightToggledEvent` (`light-toggled.event.ts`): Past-tense business Domain Event (`eventType: 'LIGHT_TOGGLED'`, `commandId`, `buttonId`, `lightId`, `previousState`, `newState`, `occurredAt`) emitted after successful Hue Bridge state update (`4.3`, `4.4`).
  - `ToggleLightCommandFailedEvent` (`toggle-light-command-failed.event.ts`): Past-tense business Domain Event (`eventType: 'TOGGLE_LIGHT_COMMAND_FAILED'`, `commandId`, `buttonId`, `reason`, `occurredAt`) emitted after recording `FAILED` (`4.6`–`4.8`).
  - `LightIntensityAdjustedEvent` (`light-intensity-adjusted.event.ts`): Past-tense business Domain Event (`eventType: 'LIGHT_INTENSITY_ADJUSTED'`, `commandId: CommandId`, `lightId: LightId`, `direction: IntensityDirection`, `previousIntensity: LightIntensity`, `newIntensity: LightIntensity`, `occurredAt: Date`) emitted after successful Hue Bridge brightness update (`9.4`, `9.5`).
  - `LightIntensityAdjustmentIgnoredEvent` (`light-intensity-adjustment-ignored.event.ts`): Past-tense business Domain Event (`eventType: 'LIGHT_INTENSITY_ADJUSTMENT_IGNORED'`, `commandId: CommandId`, `lightId: LightId`, `direction: IntensityDirection`, `lightState: LightState`, `occurredAt: Date`) emitted when an intensity adjustment is ignored because the target light is `OFF` (`9.3`).
  - `AdjustLightIntensityCommandFailedEvent` (`adjust-light-intensity-command-failed.event.ts`): Past-tense business Domain Event (`eventType: 'ADJUST_LIGHT_INTENSITY_COMMAND_FAILED'`, `commandId: CommandId`, `lightId: LightId`, `direction: IntensityDirection`, `reason: FailureReason`, `occurredAt: Date`) emitted after recording `FAILED` (`9.6`, `9.8`–`9.10`).
  - `DomainEvent` (`domain-event.ts`): Discriminated union of all six event types above.

- **Domain Exceptions (`src/domain/model/errors.ts`)**:
  - Abstract `DomainError` (`readonly errorCode: string`) and subclasses:
    - Existing: `InvalidButtonIdError` (`INVALID_BUTTON_IDENTIFIER`), `ButtonMappingNotFoundError` (`BUTTON_MAPPING_NOT_FOUND`), `InvalidLightIdError` (`INVALID_LIGHT_ID`), `InvalidLightNameError` (`INVALID_LIGHT_NAME`), `LightNotFoundError` (`LIGHT_NOT_FOUND`), `InvalidLightCatalogError` (`INVALID_LIGHT_CATALOG`), `InvalidCommandIdError` (`INVALID_COMMAND_ID`), `InvalidMidiVelocityError` (`INVALID_MIDI_VELOCITY`), `InvalidFailureReasonError` (`INVALID_FAILURE_REASON`), `InvalidPageRequestError` (`INVALID_PAGE_REQUEST`), `InvalidCommandStateTransitionError` (`INVALID_COMMAND_STATE_TRANSITION`).
    - Added for intensity control: `InvalidLightIntensityError` (`INVALID_LIGHT_INTENSITY`), `InvalidMinimumDimLevelError` (`INVALID_MINIMUM_DIM_LEVEL`), `InvalidIntensityStepError` (`INVALID_INTENSITY_STEP`), `InvalidIntensityDirectionError` (`INVALID_INTENSITY_DIRECTION`), `InvalidIntensityButtonMappingError` (`INVALID_INTENSITY_BUTTON_MAPPING`), `InvalidActiveLightError` (`INVALID_ACTIVE_LIGHT`), `NoActiveLightSelectedError` (`NO_ACTIVE_LIGHT_SELECTED`), `LightNotDimmableError` (`LIGHT_NOT_DIMMABLE`).

#### Domain Services (`src/domain/services/`)

- `ButtonMappingResolver` (`button-mapping-resolver.service.ts`): Pure stateless Domain Service matching `ReadonlyArray<ButtonMappingDefinition>` against `ReadonlyArray<HueLight>` by `LightName` (`1.2`), omitting definitions whose `targetLightName` is absent from the catalog without failing (`1.3`), and excluding any definition whose `buttonId` collides with the active `IntensityButtonMapping` (`intensityButtonMapping.containsButtonId(definition.buttonId)`) (`5.6`).
- `MidiInputTriggerPolicy` (`midi-input-trigger.policy.ts`): Pure stateless Domain Service evaluating `MidiInput` using an exhaustive `switch` with a `never` check: returns `ButtonId` only for `NoteOnMessage` with `velocity.isTriggering()` (`> 0`) (`2.1`, `2.5`, `7.1`–`7.4`), and returns `undefined` for `NoteOffMessage` (`2.2`, `7.5`), `NoteOnMessage` with velocity `0` (`2.3`, `7.5`), and `UnsupportedMidiMessage` (`2.4`, `7.5`).

### Ports (`src/ports/`)

`ports/in` and `ports/out` depend strictly on `domain/model` + TypeScript/Node stdlib, remain mutually independent, expose no raw `string`/`number` primitives in domain signatures, and use plain TypeScript interfaces + `Symbol` tokens (no NestJS decorators).

#### Inbound Ports (`src/ports/in/`)

No user-facing collection/list/search query endpoints are defined in `requirements.md`; therefore no collection query ports are added (strict scope). The six inbound ports map 1-to-1 to the approved requirements:

1. `LoadLightControlConfigurationUseCase` (`load-light-control-configuration.use-case.ts`, token `LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE`) — **Requirements `1.1`–`1.5`, `5.1`–`5.6`**:
   - `execute(): Promise<LoadedLightControlConfiguration>` returning `{ readonly lights: ReadonlyArray<HueLight>; readonly mappings: ReadonlyArray<ButtonMapping>; readonly intensityButtonMapping: IntensityButtonMapping; readonly intensityStep: IntensityStep }`.
2. `ReceiveMidiInputUseCase` (`receive-midi-input.use-case.ts`, token `RECEIVE_MIDI_INPUT_USE_CASE`) — **Requirements `2.1`–`2.5`, `4.1`–`4.8`, `7.1`–`7.5`, `9.1`–`9.10`**:
   - `execute(input: MidiInput): Promise<MidiInputHandlingResult>` returning discriminated union:
     - `{ readonly outcome: 'ACCEPTED'; readonly commandKind: CommandKind; readonly commandId: CommandId; readonly timestamp: Date }` (`2.1`, `7.1`, `7.2`)
     - `{ readonly outcome: 'IGNORED_NON_TRIGGERING' }` (`2.2`–`2.4`, `7.5`)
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

1. `LightCatalogConfigurationPort` (`light-catalog-configuration.port.ts`): `loadLights(): Promise<ReadonlyArray<HueLight>>` (`1.1`, `1.4`, `5.1`).
2. `ButtonMappingConfigurationPort` (`button-mapping-configuration.port.ts`): `loadMappingDefinitions(): Promise<ReadonlyArray<ButtonMappingDefinition>>` (`1.2`, `1.5`).
3. `IntensityControlConfigurationPort` (`intensity-control-configuration.port.ts`): `loadIntensityControlConfiguration(): Promise<LoadedIntensityControlConfiguration>` returning `{ readonly intensityButtonMapping: IntensityButtonMapping; readonly intensityStep: IntensityStep }` (`5.2`–`5.5`).
4. `LightCatalogRepository` (`light-catalog.repository.ts`): Aggregate Root repository for `LightCatalog`: `save(catalog: LightCatalog): Promise<void>` and `get(): Promise<LightCatalog>`.
5. `ActiveLightRepository` (`active-light.repository.ts`): Aggregate Root repository for `ActiveLight`: `save(activeLight: ActiveLight): Promise<void>` and `get(): Promise<ActiveLight>` (`6.1`–`6.3`).
6. `ToggleLightCommandRepository` (`toggle-light-command.repository.ts`): Toggle command store SPI (`command-handling.md`):
   - `save(command: ToggleLightCommand): Promise<void>`
   - `findById(commandId: CommandId): Promise<ToggleLightCommand | undefined>`
   - `findPending(page: PageRequest): Promise<ReadonlyArray<ToggleLightCommand>>` (deterministic sort: `createdAt ASC`, then `commandId ASC`) (`4.6`).
7. `AdjustLightIntensityCommandRepository` (`adjust-light-intensity-command.repository.ts`): Intensity command store SPI (`command-handling.md`):
   - `save(command: AdjustLightIntensityCommand): Promise<void>`
   - `findById(commandId: CommandId): Promise<AdjustLightIntensityCommand | undefined>`
   - `findPending(page: PageRequest): Promise<ReadonlyArray<AdjustLightIntensityCommand>>` (deterministic sort: `createdAt ASC`, then `commandId ASC`) (`9.8`).
8. `HueBridgePort` (`hue-bridge.port.ts`): External lighting SPI:
   - `getLightState(lightId: LightId): Promise<LightState>` (`4.2`, `4.7`)
   - `setLightState(lightId: LightId, targetState: LightState): Promise<void>` (`4.3`, `4.4`, `4.8`)
   - `getLightStatus(lightId: LightId): Promise<HueLightStatus>` (`9.2`, `9.3`, `9.6`, `9.9`)
   - `setLightIntensity(lightId: LightId, targetIntensity: LightIntensity): Promise<void>` (`9.4`, `9.5`, `9.10`)
9. `DomainEventPublisher` (`domain-event-publisher.port.ts`): `publish(event: DomainEvent): Promise<void>` (`4.1`, `4.3`, `4.4`, `4.6`–`4.8`, `9.1`, `9.3`–`9.6`, `9.8`–`9.10`).
10. `ClockPort` (`clock.port.ts`): `now(): Date`.
11. `CommandIdGeneratorPort` (`command-id-generator.port.ts`): `generate(): CommandId`.

### Application Services (`src/application/`)

Pure TypeScript orchestration classes with zero `@nestjs/*` decorators and zero business logic, wired via `useFactory` providers in `src/app.module.ts`.

#### Inbound Use-Case Services (strict 1-to-1 per `ports/in`)

1. `LoadLightControlConfigurationService` (`load-light-control-configuration.service.ts`) -> implements `LoadLightControlConfigurationUseCase`:
   - Loads `lights` via `LightCatalogConfigurationPort` (`1.1`, `1.4`, `5.1`), `definitions` via `ButtonMappingConfigurationPort` (`1.2`, `1.5`), and `{ intensityButtonMapping, intensityStep }` via `IntensityControlConfigurationPort` (`5.2`–`5.5`).
   - Resolves active `mappings` via `ButtonMappingResolver.resolve(lights, definitions, intensityButtonMapping)` (`1.2`, `1.3`, `5.6`).
   - Creates `LightCatalog.create(lights, mappings, intensityButtonMapping, intensityStep)`, persists via `LightCatalogRepository.save(...)`, and returns `{ lights, mappings, intensityButtonMapping, intensityStep }`.
2. `ReceiveMidiInputService` (`receive-midi-input.service.ts`) -> implements `ReceiveMidiInputUseCase`:
   - Evaluates `MidiInputTriggerPolicy.resolveTriggeringButtonId(input)`. If `undefined`, returns `IGNORED_NON_TRIGGERING` (`2.2`–`2.4`, `7.5`).
   - Loads `catalog = await lightCatalogRepository.get()` and checks `intensityDirection = catalog.findIntensityDirectionByButtonId(buttonId)` first (`5.6` precedence):
     - If `intensityDirection !== undefined`:
       - Loads `activeLight = await activeLightRepository.get()`. If `activeLight.lightId === undefined`, returns `IGNORED_NO_ACTIVE_LIGHT` without recording a command or throwing (`7.3`).
       - Looks up `light = catalog.findLightById(activeLight.lightId)`. If `!light || !light.dimmingCapability.isDimmable`, returns `IGNORED_NON_DIMMABLE_ACTIVE_LIGHT` without recording a command or throwing (`7.4`).
       - Executes command intake steps 2–3: creates `AdjustLightIntensityCommand` (`PENDING`) targeting `activeLight.lightId` and `intensityDirection`, saves via `AdjustLightIntensityCommandRepository.save(...)`, publishes `CommandStoredEvent.create(commandId, CommandKind.ADJUST_LIGHT_INTENSITY, persistedTimestamp)`, and returns `ACCEPTED` (`7.1`, `7.2`, `9.1`).
   - Otherwise looks up active toggle mapping in `catalog.findMappingByButtonId(buttonId)`:
     - If `undefined`, returns `IGNORED_UNMAPPED` without throwing or recording a command (`2.5`).
     - Executes command intake steps 2–3: creates `ToggleLightCommand` (`PENDING`), saves via `ToggleLightCommandRepository.save(...)`, publishes `CommandStoredEvent.create(commandId, CommandKind.TOGGLE_LIGHT, persistedTimestamp)`, and returns `ACCEPTED` (`2.1`, `4.1`).
3. `SubmitToggleLightCommandService` (`submit-toggle-light-command.service.ts`) -> implements `SubmitToggleLightCommandUseCase`:
   - Command intake step 1 (Validate): `request.buttonId` enforces `0..127` integer VO invariant (`3.2`); looks up `LightCatalogRepository.get().findMappingByButtonId(request.buttonId)` (throwing `ButtonMappingNotFoundError` if absent or superseded by `IntensityButtonMapping` per `3.3`, `5.6`).
   - Command intake step 2 (Persist): creates `ToggleLightCommand` (`PENDING`) with unique `CommandId` and `ClockPort.now()`, persists via `ToggleLightCommandRepository.save(...)` (`4.1`).
   - Command intake step 3 (Publish): publishes `CommandStoredEvent.create(commandId, CommandKind.TOGGLE_LIGHT, persistedTimestamp)` and returns `{ commandId, timestamp }` (`3.1`, `4.1`).
4. `ReplayPendingToggleLightCommandsService` (`replay-pending-toggle-light-commands.service.ts`) -> implements `ReplayPendingToggleLightCommandsUseCase`:
   - Collects all pending `ToggleLightCommand`s across `ToggleLightCommandRepository.findPending(PageRequest.create(pageNumber, 100))` pages (deterministic `createdAt ASC, commandId ASC` order until a page returns `< 100` items) into an in-memory snapshot **before** publishing `CommandStoredEvent.create(command.commandId, CommandKind.TOGGLE_LIGHT, replayedAt)` for each (`4.6`).
5. `SubmitAdjustLightIntensityCommandService` (`submit-adjust-light-intensity-command.service.ts`) -> implements `SubmitAdjustLightIntensityCommandUseCase`:
   - Command intake step 1 (Validate):
     - `request.direction` enforces `IntensityDirection` VO invariant (`8.2`).
     - Loads `activeLight = await activeLightRepository.get()`; if `activeLight.lightId === undefined`, throws `NoActiveLightSelectedError` without persisting or publishing (`8.3`).
     - Loads `catalog = await lightCatalogRepository.get()` and checks `light = catalog.findLightById(activeLight.lightId)`; if `!light || !light.dimmingCapability.isDimmable`, throws `LightNotDimmableError` without persisting or publishing (`8.4`).
   - Command intake step 2 (Persist): creates `AdjustLightIntensityCommand.create(commandId, activeLight.lightId, request.direction, createdAt)` (`PENDING`) and saves via `AdjustLightIntensityCommandRepository.save(...)` (`9.1`).
   - Command intake step 3 (Publish): publishes `CommandStoredEvent.create(commandId, CommandKind.ADJUST_LIGHT_INTENSITY, persistedTimestamp)` and returns `{ commandId, timestamp }` (`8.1`, `9.1`).
6. `ReplayPendingAdjustLightIntensityCommandsService` (`replay-pending-adjust-light-intensity-commands.service.ts`) -> implements `ReplayPendingAdjustLightIntensityCommandsUseCase`:
   - Collects all pending `AdjustLightIntensityCommand`s across `AdjustLightIntensityCommandRepository.findPending(PageRequest.create(pageNumber, 100))` pages (deterministic `createdAt ASC, commandId ASC` order until a page returns `< 100` items) into an in-memory snapshot **before** publishing `CommandStoredEvent.create(command.commandId, CommandKind.ADJUST_LIGHT_INTENSITY, replayedAt)` for each, preventing pagination shift while async handlers transition commands out of `PENDING` (`9.8`).

#### Async Command Handlers (no `ports/in`)

1. `ToggleLightCommandAsyncHandler` (`toggle-light-command.async-handler.ts`):
   - Subscribed at `src/app.module.ts` to `CommandStoredEvent` on `InProcessAsyncEventBusAdapter`; exits immediately as a no-op when `event.commandKind !== CommandKind.TOGGLE_LIGHT`.
   - Logs `CommandId` using Node stdlib logging (`console.info` / `console.error`) on start, completion, and failure.
   - **Idempotency (`4.5`)**: `inFlightCommandIds: Set<string>` guard (released in `finally`) + `command.isPending()` check before any Hue Bridge call.
   - **Execution (`4.2`–`4.4`, `4.6`–`4.8`, `6.2`, `6.3`)**:
     1. Resolves active `mapping` in `LightCatalogRepository.get()`; if unmapped (e.g., startup replay `4.6`), records `FAILED` + `ToggleLightCommandFailedEvent`.
     2. Queries `currentState = await hueBridgePort.getLightState(mapping.lightId)` (`4.2`); on failure (`4.7`), records `FAILED` + `ToggleLightCommandFailedEvent`.
     3. Computes `nextState = catalog.determineNextLightState(mapping.lightId, currentState)` strictly through `LightCatalog` (`4.3`, `4.4`).
     4. Updates `await hueBridgePort.setLightState(mapping.lightId, nextState)`; on failure (`4.8`), records `FAILED` + `ToggleLightCommandFailedEvent` without modifying `ActiveLight`.
     5. Updates Active Light strictly **before** marking command `PROCESSED` (preventing polling races): loads `activeLight = await activeLightRepository.get()`, invokes `activeLight.recordLightToggled(mapping.lightId, currentState, nextState, processedAt)` (`6.2`: `OFF -> ON` selects `mapping.lightId`; `6.3`: `ON -> OFF` leaves unchanged), and persists via `activeLightRepository.save(activeLight)`.
     6. Marks command `PROCESSED`, saves, and publishes `LightToggledEvent`.
   - Wrapped in an error boundary so no unexpected failure crashes or stalls the event bus.

2. `AdjustLightIntensityCommandAsyncHandler` (`adjust-light-intensity-command.async-handler.ts`):
   - Subscribed at `src/app.module.ts` to `CommandStoredEvent` on `InProcessAsyncEventBusAdapter`; exits immediately as a no-op when `event.commandKind !== CommandKind.ADJUST_LIGHT_INTENSITY`.
   - Logs `CommandId` using Node stdlib logging (`console.info` / `console.error`) on start, ignore, completion, and failure to correlate `202 Accepted` outcomes.
   - **Idempotency (`9.7`)**: `inFlightCommandIds: Set<string>` guard (released in `finally`) + `command = await adjustLightIntensityCommandRepository.findById(event.commandId)` + `command.isPending()` check before any Hue Bridge call.
   - **Execution (`9.2`–`9.6`, `9.8`–`9.10`)**:
     1. Loads `catalog = await lightCatalogRepository.get()` and looks up `const light = catalog.findLightById(command.lightId)`. If `!light || !light.dimmingCapability.isDimmable` (e.g., configuration changed before startup replay `9.8` so the target light is absent or non-dimmable in the loaded `LightCatalog`), records `FAILED` (`FailureReason`), persists, publishes `AdjustLightIntensityCommandFailedEvent`, logs `CommandId`, and returns without calling the Hue Bridge.
     2. Queries `status = await hueBridgePort.getLightStatus(command.lightId)` (`9.2`); on failure (`9.9`), records `FAILED`, persists, publishes `AdjustLightIntensityCommandFailedEvent`, logs `CommandId`, and returns cleanly.
     3. Evaluates `status.dimming.dimmable` **before** checking `OFF` state (matching `9.3` & `9.6`): if `!status.dimming.dimmable` (`9.6` — light is dimmable in `LightCatalog`, but the Hue Bridge reports it as non-dimmable), records `FAILED` (`FailureReason`), persists, publishes `AdjustLightIntensityCommandFailedEvent`, logs `CommandId`, and returns without updating brightness.
     4. Evaluates `status.lightState.isOn()`: if `!status.lightState.isOn()` (`9.3` — light is `OFF`), skips `setLightIntensity` and `setLightState`, transitions `command.markProcessed(processedAt)`, persists, publishes `LightIntensityAdjustmentIgnoredEvent`, logs `CommandId`, and returns cleanly.
     5. Computes `nextIntensity = catalog.calculateAdjustedIntensity(command.lightId, status.dimming.lightIntensity, command.direction, status.dimming.minimumDimLevel)` strictly through `LightCatalog` (`9.4`, `9.5`); defensively catches `LightNotDimmableError` / `LightNotFoundError`, records `FAILED` (`FailureReason`), persists, publishes `AdjustLightIntensityCommandFailedEvent`, logs `CommandId`, and returns cleanly.
     6. Updates `await hueBridgePort.setLightIntensity(command.lightId, nextIntensity)` (`9.4`, `9.5`); on failure (`9.10`), records `FAILED`, persists, publishes `AdjustLightIntensityCommandFailedEvent`, logs `CommandId`, and returns cleanly.
     7. Marks command `PROCESSED`, saves via `adjustLightIntensityCommandRepository.save(command)`, publishes `LightIntensityAdjustedEvent`, and logs `CommandId`.
   - Wrapped in an error boundary so no unexpected failure crashes or stalls the event bus.

### Adapters (`src/adapters/`)

#### Driving Adapters (`src/adapters/in/`)

All driving adapters depend strictly on `ports/in`, `domain/model`, and (for REST) `generated/openapi/`; they never import `adapters/out`, `ports/out`, or concrete `application` classes.

1. **HTTP REST Adapter (`src/adapters/in/rest/`)**:
   - `LightControlRestController` (`light-control.controller.ts`): Implements the generated type-only OpenAPI server contract interface (`import type { LightControlApiContract, ... } from '../../../../generated/openapi/midi-server-api'`). Injects `SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE` and `SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE`:
     - `POST /midi/flip` (`@HttpCode(202)`, `submitToggleLightCommand`): enforces `ToggleLightRequestPayload` contract (`additionalProperties: false`), validates `buttonId` -> `ButtonId` (`3.2`), delegates to `SubmitToggleLightCommandUseCase.execute({ buttonId })`, and returns `CommandAcceptedResponsePayload` (`{ commandId, timestamp }`) (`3.1`, `4.1`).
     - `POST /midi/intensity` (`@HttpCode(202)`, `submitAdjustLightIntensityCommand`): enforces `AdjustLightIntensityRequestPayload` contract (`additionalProperties: false` — rejecting non-object bodies or unknown extra properties with `400 Bad Request` / `INVALID_REQUEST_PAYLOAD`), validates `direction` is a string and translates via `IntensityDirection.fromString(rawDirection)` (rejecting missing, blank, non-string, or unsupported values with `InvalidIntensityDirectionError` per `8.2`), delegates to `SubmitAdjustLightIntensityCommandUseCase.execute({ direction })`, and returns `CommandAcceptedResponsePayload` (`{ commandId, timestamp }`) (`8.1`, `9.1`).
   - `RestExceptionFilter` (`rest-exception.filter.ts`): Translates domain errors (`InvalidButtonIdError` -> `400`, `InvalidIntensityDirectionError` -> `400`, `ButtonMappingNotFoundError` -> `404`, `NoActiveLightSelectedError` -> `409`, `LightNotDimmableError` -> `409`), NestJS `BadRequestException`/malformed JSON (`400` / `INVALID_REQUEST_PAYLOAD`), and unexpected errors (`500` / `INTERNAL_SERVER_ERROR`) into contract-compliant `ErrorResponsePayload`.
   - `docs/api-examples.md`: Working `curl` examples for `POST /midi/flip` (`202`, `400`, `404`) and `POST /midi/intensity` (`202`, `400`, `409`) maintained alongside `src/api/midi-server-api.yaml`.

2. **Hardware MIDI Adapter (`src/adapters/in/midi/`)**:
   - `MidiMessageDecoder` (`midi-message.decoder.ts`): ACL translating raw MIDI byte tuples (`readonly number[]`) into `MidiInput` domain VOs (`NoteOnMessage`, `NoteOffMessage`, `UnsupportedMidiMessage`) (`2.1`–`2.5`, `7.1`–`7.5`).
   - `MidiHardwareInputAdapter` (`midi-hardware-input.adapter.ts`): Manages local MIDI input ports using the approved `midi` package (`OnApplicationBootstrap` / `OnModuleDestroy`, toggleable via `MIDI_ENABLED`). Decodes via `MidiMessageDecoder`, delegates to `ReceiveMidiInputUseCase.execute(midiInput)`, and catches/logs unexpected errors without interrupting subsequent input processing (`2.1`–`2.5`, `7.1`–`7.5`).

3. **Startup Lifecycle Adapter (`src/adapters/in/lifecycle/`)**:
   - `LightControlStartupAdapter` (`light-control-startup.adapter.ts`): Implements NestJS `OnModuleInit`. Injects only `LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE`, `REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE`, and `REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE` (`ports/in`), awaiting configuration loading (`1.1`–`1.5`, `5.1`–`5.6`) strictly before replaying pending Toggle Light Commands (`4.6`) and pending Adjust Light Intensity Commands (`9.8`). Because NestJS completes all `OnModuleInit` hooks before `OnApplicationBootstrap`, `MidiHardwareInputAdapter` cannot race ahead of `LightCatalog` loading.

#### Driven Adapters (`src/adapters/out/`)

All driven adapters are pure TypeScript classes (zero `@nestjs/*`, zero `adapters/in`, zero `ports/in`, zero `application`, zero `generated/openapi` imports) wired in `src/app.module.ts`.

1. **Philips Hue Bridge CLIP v2 Adapter (`src/adapters/out/hue/`)**:
   - `HueBridgeHttpAdapter` (`hue-bridge-http.adapter.ts`): Implements `HueBridgePort` using approved `axios` with plain config `{ baseUrl: string; applicationKey: string; timeoutMs?: number }`.
     - `getLightState(lightId)`: `GET ${baseUrl}/clip/v2/resource/light/${encodeURIComponent(lightId.value)}` with `hue-application-key` header; validates HTTP 200 and `data[0].on.on` boolean (`4.2`, `4.7`).
     - `setLightState(lightId, targetState)`: `PUT ${baseUrl}/clip/v2/resource/light/${encodeURIComponent(lightId.value)}` with `{ on: { on: targetState.isOn() } }` (`4.3`, `4.4`, `4.8`).
     - `getLightStatus(lightId)`: `GET ${baseUrl}/clip/v2/resource/light/${encodeURIComponent(lightId.value)}` with `hue-application-key` header (`9.2`, `9.6`, `9.9`):
       - Validates HTTP 200 and `data[0].on.on` boolean (`LightState`).
       - If `data[0].dimming` is `undefined` or `null`, returns `HueLightStatus.nonDimmable(lightState)` (`9.6`).
       - If `data[0].dimming` is not a plain object (rejecting primitives and arrays via `typeof dimming !== 'object' || Array.isArray(dimming)`), throws malformed response error (`9.9`).
       - If `data[0].dimming` is a plain object, validates `data[0].dimming.brightness` via `LightIntensity.create(...)` (throws on missing/invalid per `9.9`); if `data[0].dimming.min_dim_level` is `undefined` or `null`, defaults silently to `MinimumDimLevel.DEFAULT` (`1%`) without logging a warning (`9.4`, `9.5`); otherwise parses it via `MinimumDimLevel.create(...)`, logging a warning and falling back to `MinimumDimLevel.DEFAULT` (`1%`) only when malformed or out of range (`<= 0` or `> 100`), and returns `HueLightStatus.dimmable(lightState, lightIntensity, minimumDimLevel)`.
     - `setLightIntensity(lightId, targetIntensity)`: `PUT ${baseUrl}/clip/v2/resource/light/${encodeURIComponent(lightId.value)}` with `{ dimming: { brightness: targetIntensity.value } }` (omitting `on` so power state is never modified) and `hue-application-key` header; validates HTTP 2xx and throws on network or HTTP failure (`9.4`, `9.5`, `9.10`).
   - `hue-clip-v2.types.ts`: ACL external HTTP DTO types confined to `adapters/out/hue` (extended with `HueClipV2DimmingState` and `HueClipV2UpdateLightIntensityRequest`).

2. **Persistence & Configuration Adapters (`src/adapters/out/persistence/`)**:
   - `JsonLightCatalogConfigAdapter` (`json-light-catalog-config.adapter.ts`): Implements `LightCatalogConfigurationPort` using `node:fs/promises`. Reads `.device_info/device-info.json` (`LIGHT_CATALOG_FILE_PATH`) and parses CLIP v2 `data[]` into `HueLight` instances (`1.1`, `5.1`):
     - If `entry.dimming` is a plain object (`typeof entry.dimming === 'object' && entry.dimming !== null && !Array.isArray(entry.dimming)`), preserves `DimmingCapability.dimmable(minimumDimLevel)`: when `entry.dimming.min_dim_level` is `undefined` or `null`, defaults silently to `MinimumDimLevel.DEFAULT` (`1%`) without logging a warning; otherwise parses via `MinimumDimLevel.create(...)`, logging a warning and safely falling back to `MinimumDimLevel.DEFAULT` (`1%`) only when malformed or out of range (`<= 0` or `> 100`) without failing startup (`5.1`, Phase 1 Critic note).
     - If `entry.dimming` is absent/null/array/non-object, preserves `DimmingCapability.nonDimmable()`.
     - Missing, unreadable, or invalid JSON logs a warning and returns `[]` without throwing (`1.4`).
   - `JsonButtonMappingConfigAdapter` (`json-button-mapping-config.adapter.ts`): Implements `ButtonMappingConfigurationPort` reading `.device_info/device-mappings.json` (`BUTTON_MAPPINGS_FILE_PATH`) (`1.2`, `1.5`).
   - `EnvIntensityControlConfigAdapter` (`env-intensity-control-config.adapter.ts`): Implements `IntensityControlConfigurationPort`. Receives plain optional raw config strings `{ readonly rawIncreaseButtonId?: string; readonly rawDecreaseButtonId?: string; readonly rawIntensityStep?: string }` (or a plain reader callback wrapped in `try/catch` for unreadable config handling) wired from `AppModule` / `ConfigService` (zero direct `process.env` reads inside the adapter, preserving per-test isolation):
     - Parses optional `INTENSITY_INCREASE_BUTTON_ID` (default `36` when omitted/`undefined`) and `INTENSITY_DECREASE_BUTTON_ID` (default `37` when omitted/`undefined`) strictly as trimmed base-10 integers (`/^-?\d+$/`) via `ButtonId.create(...)`, then constructs `IntensityButtonMapping.create(increaseButtonId, decreaseButtonId)` (`5.2`). If unreadable, blank/whitespace-only (`raw.trim() === ''`), non-integer, out-of-range, or identical, logs a warning and falls back to `IntensityButtonMapping.defaultMapping()` (`36`/`37`) without failing startup (`5.4`).
     - Parses optional `INTENSITY_STEP` (default `10` when omitted/`undefined`) strictly as a trimmed finite number via `IntensityStep.create(...)` (`5.3`). If unreadable, blank/whitespace-only (`raw.trim() === ''`), non-numeric, `<= 0`, or `> 100`, logs a warning and falls back to `IntensityStep.DEFAULT` (`10%`) without failing startup (`5.5`).
   - `InMemoryLightCatalogRepository` (`in-memory-light-catalog.repository.ts`): Implements `LightCatalogRepository` as a per-instance in-memory store initialized with `LightCatalog.empty()`.
   - `InMemoryActiveLightRepository` (`in-memory-active-light.repository.ts`): Implements `ActiveLightRepository` as a per-instance in-memory store initialized with `ActiveLight.none()` (`6.1`), returning reconstituted defensive copies on `get()`/`save()`.
   - `JsonFileToggleLightCommandRepository` (`json-file-toggle-light-command.repository.ts`): Implements `ToggleLightCommandRepository` (`COMMAND_STORE_FILE_PATH`, default `.device_info/toggle-light-commands.json`) with serialized promise queue, atomic temp-file + rename writes, and deterministic paginated `findPending` (`4.1`, `4.6`).
   - `JsonFileAdjustLightIntensityCommandRepository` (`json-file-adjust-light-intensity-command.repository.ts`): Implements `AdjustLightIntensityCommandRepository` (`INTENSITY_COMMAND_STORE_FILE_PATH`, default `.device_info/adjust-light-intensity-commands.json`) using the same serialized promise queue, atomic temp-file + rename writes, `AdjustLightIntensityCommand.reconstitute(...)` restoration, and deterministic paginated `findPending` (`createdAt ASC, commandId ASC`) (`9.1`, `9.8`).

3. **In-Process Async Event Bus (`src/adapters/out/events/`)**:
   - `InProcessAsyncEventBusAdapter` (`in-process-async-event-bus.adapter.ts`): Implements `DomainEventPublisher` using Node stdlib `node:events` (`EventEmitter`) + `setImmediate(...)`. Supports multiple subscribers via `subscribeToCommandStored(handler)` (wired at `src/app.module.ts` for both `ToggleLightCommandAsyncHandler` and `AdjustLightIntensityCommandAsyncHandler`), logging `CommandId` and `commandKind` on unhandled errors so bus failures never crash or stall processing.

4. **System Utility Adapters (`src/adapters/out/system/`)**:
   - `SystemClockAdapter` (`system-clock.adapter.ts`): Implements `ClockPort` returning `new Date()`.
   - `UuidCommandIdGeneratorAdapter` (`uuid-command-id-generator.adapter.ts`): Implements `CommandIdGeneratorPort` using Node stdlib `node:crypto` (`randomUUID()`).

#### Composition Root (`src/app.module.ts`)

Wires NestJS `ConfigModule`, factory providers (`useFactory`) for every `adapters/out`, `domain/services`, `application` service, `ToggleLightCommandAsyncHandler`, and `AdjustLightIntensityCommandAsyncHandler`, binds `InProcessAsyncEventBusAdapter.subscribeToCommandStored(...)` to both async handlers, and registers `LightControlRestController`, `RestExceptionFilter`, `MidiHardwareInputAdapter`, and `LightControlStartupAdapter`.

Runtime environment variables:
- Existing (`project.md`): `PORT`, `HUE_BRIDGE_HOST` (trimmed; preserves `http://`/`https://` or defaults to `https://${host}`), `HUE_APPLICATION_KEY`, `NODE_TLS_REJECT_UNAUTHORIZED`.
- Existing optional overrides: `LIGHT_CATALOG_FILE_PATH` (default `.device_info/device-info.json`), `BUTTON_MAPPINGS_FILE_PATH` (default `.device_info/device-mappings.json`), `COMMAND_STORE_FILE_PATH` (default `.device_info/toggle-light-commands.json`), `MIDI_ENABLED` (default `'true'`).
- New optional intensity overrides: `INTENSITY_INCREASE_BUTTON_ID` (default `'36'`), `INTENSITY_DECREASE_BUTTON_ID` (default `'37'`), `INTENSITY_STEP` (default `'10'`), `INTENSITY_COMMAND_STORE_FILE_PATH` (default `.device_info/adjust-light-intensity-commands.json`).

## Error Handling & Invariants

| Requirement | Condition | Domain Exception / Result | HTTP Status & Payload |
| :--- | :--- | :--- | :--- |
| 1.3 | Configured Button Mapping references a light name absent from Light Catalog | Omitted by `ButtonMappingResolver` (treated as unmapped; startup continues) | N/A (startup) |
| 1.4 | Light Catalog file missing, unreadable, or invalid JSON at startup | Empty `LightCatalog` (`[]`); warning logged; startup continues | N/A (startup) |
| 1.5 | Button Mapping file missing, unreadable, or invalid JSON at startup | Empty mappings (`[]`); warning logged; startup continues | N/A (startup) |
| 2.2, 7.5 | Connected MIDI controller emits Note Off Message (toggle or intensity button) | `MidiInputHandlingResult { outcome: 'IGNORED_NON_TRIGGERING' }` | N/A (MIDI) |
| 2.3, 7.5 | Connected MIDI controller emits Note On Message with velocity `0` (toggle or intensity button) | `MidiInputHandlingResult { outcome: 'IGNORED_NON_TRIGGERING' }` | N/A (MIDI) |
| 2.4, 7.5 | Connected MIDI controller emits unsupported or malformed MIDI message | `MidiInputHandlingResult { outcome: 'IGNORED_NON_TRIGGERING' }` | N/A (MIDI) |
| 2.5 | Connected MIDI controller emits triggering Note On for a Button Identifier with neither active Button Mapping nor active Intensity Button Mapping | `MidiInputHandlingResult { outcome: 'IGNORED_UNMAPPED', buttonId }` (no command stored, processing continues) | N/A (MIDI) |
| 3.1 | Remote caller submits valid mapped Button Identifier to `POST /midi/flip` | `AcceptedToggleLightCommand { commandId, timestamp }` | `202 Accepted` (`CommandAcceptedResponsePayload`) |
| 3.2 | Remote caller submits missing, blank, non-integer, or out-of-range (`< 0` or `> 127`) `buttonId`, malformed JSON, non-object body, or unknown extra properties to `POST /midi/flip` | `InvalidButtonIdError` (`INVALID_BUTTON_IDENTIFIER`) / `INVALID_REQUEST_PAYLOAD` (no command stored, no Hue Bridge call) | `400 Bad Request` (`ErrorResponsePayload`) |
| 3.3, 5.6 | Remote caller submits valid Button Identifier (`0..127`) with no active Button Mapping (including superseded intensity buttons) to `POST /midi/flip` | `ButtonMappingNotFoundError` (`BUTTON_MAPPING_NOT_FOUND`) (no command stored, no Hue Bridge call) | `404 Not Found` (`ErrorResponsePayload`) |
| 4.5 | Duplicate or concurrent execution attempt for an already-`PROCESSED`, `FAILED`, or in-flight Toggle `CommandId` | Idempotent no-op in `ToggleLightCommandAsyncHandler`; `InvalidCommandStateTransitionError` guards aggregate invariant | N/A (async) |
| 4.6 | Persisted `PENDING` Toggle Light Command replayed at startup whose Button Identifier is no longer mapped | Command transitions `PENDING -> FAILED` (`FailureReason`), persisted, `ToggleLightCommandFailedEvent` emitted; other commands unaffected | N/A (startup async) |
| 4.7 | Hue Bridge `GET` Light State request fails or returns malformed data during toggle execution | Command transitions `PENDING -> FAILED`, persisted, `ToggleLightCommandFailedEvent` emitted; Active Light unchanged; bus continues | N/A (async) |
| 4.8 | Hue Bridge `PUT` Light State request fails during toggle execution | Command transitions `PENDING -> FAILED`, persisted, `ToggleLightCommandFailedEvent` emitted; Active Light unchanged; bus continues | N/A (async) |
| 5.1 | Dimmable Light in Light Catalog has omitted, malformed, or out-of-range (`<= 0` or `> 100`) `min_dim_level` | Defaults to `MinimumDimLevel.DEFAULT` (`1%`); warning logged if malformed; startup continues | N/A (startup) |
| 5.4 | Intensity Button Mapping config missing, unreadable, blank/whitespace-only, non-integer, out-of-range (`< 0` or `> 127`), or identical Increase/Decrease buttons | Falls back to default `IntensityButtonMapping` (`36`/`37`); warning logged when invalid/unreadable; startup continues | N/A (startup) |
| 5.5 | Intensity Step config missing, unreadable, blank/whitespace-only, non-numeric, `<= 0%`, or `> 100%` | Falls back to `IntensityStep.DEFAULT` (`10%`); warning logged when invalid/unreadable; startup continues | N/A (startup) |
| 5.6 | Configured Button Mapping shares a Button Identifier with the active Intensity Button Mapping | Excluded from active `ButtonMapping`s by `ButtonMappingResolver` and enforced as invariant in `LightCatalog.create(...)` | `404 Not Found` on `POST /midi/flip` |
| 7.3 | MIDI controller triggers Increase/Decrease Intensity Button while no Active Light is selected | `MidiInputHandlingResult { outcome: 'IGNORED_NO_ACTIVE_LIGHT', buttonId, direction }` (no command stored, processing continues) | N/A (MIDI) |
| 7.4 | MIDI controller triggers Increase/Decrease Intensity Button while Active Light is not a Dimmable Light | `MidiInputHandlingResult { outcome: 'IGNORED_NON_DIMMABLE_ACTIVE_LIGHT', buttonId, direction, activeLightId }` (no command stored, processing continues) | N/A (MIDI) |
| 8.1 | Remote caller submits valid `direction` (`INCREASE` or `DECREASE`) while a dimmable Active Light is selected to `POST /midi/intensity` | `AcceptedAdjustLightIntensityCommand { commandId, timestamp }` | `202 Accepted` (`CommandAcceptedResponsePayload`) |
| 8.2 | Remote caller submits missing, blank, non-string, or unsupported `direction`, malformed JSON, non-object body, or unknown extra properties to `POST /midi/intensity` | `InvalidIntensityDirectionError` (`INVALID_INTENSITY_DIRECTION`) / `INVALID_REQUEST_PAYLOAD` (no command stored, no Hue Bridge call) | `400 Bad Request` (`ErrorResponsePayload`) |
| 8.3 | Remote caller submits valid `POST /midi/intensity` when no Active Light is selected | `NoActiveLightSelectedError` (`NO_ACTIVE_LIGHT_SELECTED`) (no command stored, no Hue Bridge call) | `409 Conflict` (`ErrorResponsePayload`) |
| 8.4 | Remote caller submits valid `POST /midi/intensity` when the selected Active Light is not a Dimmable Light | `LightNotDimmableError` (`LIGHT_NOT_DIMMABLE`) (no command stored, no Hue Bridge call) | `409 Conflict` (`ErrorResponsePayload`) |
| 9.3 | Target dimmable Hue Light's queried Light State is `OFF` during intensity command execution | Adjustment ignored without calling `setLightIntensity` or switching `ON`; command transitions `PENDING -> PROCESSED`, persisted, `LightIntensityAdjustmentIgnoredEvent` emitted | N/A (async) |
| 9.6 | Target Hue Light is reported as not a Dimmable Light by Hue Bridge during intensity command execution | Command transitions `PENDING -> FAILED` (`FailureReason`), persisted, `AdjustLightIntensityCommandFailedEvent` emitted; no brightness update; bus continues | N/A (async) |
| 9.7 | Duplicate or concurrent execution attempt for an already-`PROCESSED`, `FAILED`, or in-flight Intensity `CommandId` | Idempotent no-op in `AdjustLightIntensityCommandAsyncHandler`; `InvalidCommandStateTransitionError` guards aggregate invariant | N/A (async) |
| 9.8 | Persisted `PENDING` Adjust Light Intensity Command replayed at startup whose target light is absent or non-dimmable in loaded Light Catalog | Command transitions `PENDING -> FAILED` (`FailureReason`), persisted, `AdjustLightIntensityCommandFailedEvent` emitted; other commands unaffected | N/A (startup async) |
| 9.9 | Hue Bridge `GET` light status fails or returns malformed data during intensity execution | Command transitions `PENDING -> FAILED`, persisted, `AdjustLightIntensityCommandFailedEvent` emitted; bus continues | N/A (async) |
| 9.10 | Hue Bridge `PUT` light intensity fails during intensity execution | Command transitions `PENDING -> FAILED`, persisted, `AdjustLightIntensityCommandFailedEvent` emitted; bus continues | N/A (async) |
| — | Unexpected infrastructure error during HTTP command intake (`POST /midi/flip` or `POST /midi/intensity`) | Unhandled `Error` caught by `RestExceptionFilter` (`INTERNAL_SERVER_ERROR`) | `500 Internal Server Error` (`ErrorResponsePayload`) |

## Testing Strategy

- **Test Root & Jest Discovery**:
  - `package.json` configures Jest with `"rootDir": "."` and `"testRegex": ".*\\.spec\\.ts$"`, discovering all `test/**/*.spec.ts` suites via plain `npm test`. `tsconfig.build.json` excludes `test/` and `**/*spec.ts`.
- **Inbound Boundary Tests (Default)**:
  - **Shared Test Harness (`test/ports/in/inbound-port-test-support.ts`)**: Creates a per-test isolated temporary directory (`fs.mkdtemp`) for `device-info.json`, `device-mappings.json`, `toggle-light-commands.json`, and `adjust-light-intensity-commands.json`, accepts optional intensity config overrides (`rawIncreaseButtonId`, `rawDecreaseButtonId`, `rawIntensityStep`, or unreadable config trigger), wires all real `domain`, `application`, and `adapters/out` components (including `InMemoryActiveLightRepository`, `JsonFileAdjustLightIntensityCommandRepository`, `AdjustLightIntensityCommandAsyncHandler`, and both new use-cases), starts a wire-level Hue Bridge HTTP stub, provides `waitForCondition` polling (never fixed `setTimeout` sleeps), and exposes read/seed/re-dispatch helpers for both JSON command stores. Tests construct input VOs/commands, call `ports/in` exclusively, and assert getters + persisted store/Hue Bridge stub state (never calling domain behavior/transition/evaluation methods directly; zero `jest.mock`/`jest.spyOn`).
    - `test/ports/in/load-light-control-configuration.use-case.spec.ts`: 1-to-1 coverage for EARS `1.1`–`1.5`, `5.1`–`5.6` (dimmable/non-dimmable lights, `min_dim_level` default & malformed fallback, default/custom intensity buttons & step, invalid/identical/unreadable fallbacks, button precedence excluding colliding toggle mapping).
    - `test/ports/in/receive-midi-input.use-case.spec.ts`: 1-to-1 coverage for EARS `2.1`–`2.5`, `4.1`–`4.4`, `7.1`–`7.5`, `9.1`–`9.5` (toggle vs intensity routing, button precedence, no Active Light ignored, non-dimmable Active Light ignored, non-triggering intensity MIDI messages ignored, uninterrupted subsequent input processing).
    - `test/ports/in/submit-toggle-light-command.use-case.spec.ts`: 1-to-1 coverage for EARS `3.1`–`3.3`, `4.1`–`4.5`, `4.7`–`4.8`, `5.6` (superseded intensity button rejected as not found), `6.1`–`6.3` (Active Light tracking on `OFF -> ON`, replacement, `ON -> OFF` preservation, no change on failed `PUT`).
    - `test/ports/in/replay-pending-toggle-light-commands.use-case.spec.ts`: 1-to-1 coverage for EARS `4.6`, `4.2`–`4.5`, `4.7`–`4.8`, `6.2`.
    - `test/ports/in/submit-adjust-light-intensity-command.use-case.spec.ts`: 1-to-1 coverage for EARS `6.1`–`6.3`, `8.1`–`8.4`, `9.1`–`9.7`, `9.9`–`9.10` (`INCREASE`/`DECREASE` clamping at `100%`, configured `MinimumDimLevel`, and default `1%`; `OFF` light ignored & `PROCESSED` without turning `ON`; Hue Bridge non-dimmable `FAILED`; duplicate/concurrent `CommandId` idempotency; Hue Bridge `GET`/`PUT` failure isolation).
    - `test/ports/in/replay-pending-adjust-light-intensity-commands.use-case.spec.ts`: 1-to-1 coverage for EARS `9.8`, `9.2`–`9.7`, `9.9`–`9.10` (replaying `PENDING` commands including >100 multi-page snapshot-before-publish protection in deterministic `createdAt ASC, commandId ASC` order, skipping already `PROCESSED`/`FAILED` commands, failing removed/non-dimmable lights without blocking remaining commands, and `GET`/`PUT` failure isolation).
  - **Complex Pure Domain Unit Tests**: `None`. All domain rules (range/distinctness validation, `ON <-> OFF` state toggle, symmetric `[minimumDimLevel, 100]` brightness clamping, `OFF -> ON` Active Light selection, Note On velocity `> 0`, button precedence resolution, `PENDING -> PROCESSED | FAILED` lifecycle) are straightforward and thoroughly verified through inbound-boundary tests.
  - **HTTP APIs (`test/adapters/in/rest/light-control.controller.spec.ts`)**: Boots the real `AppModule` with Supertest over real HTTP (`MIDI_ENABLED=false`, per-test isolated temp JSON files, wire-level Hue Bridge HTTP stub). Verifies:
    - `POST /midi/flip`: `202`, `400`, `404` (including superseded intensity button per `5.6`), `500`, `CommandAcceptedResponsePayload`, `ErrorResponsePayload`, async toggle (`4.1`–`4.4`), and startup replay (`4.6`).
    - `POST /midi/intensity`: `202` (`INCREASE` & `DECREASE` with `CommandAcceptedResponsePayload` and polling verification of brightness updates per `8.1`, `9.1`–`9.5`), `400` (missing/blank/unsupported direction, malformed JSON, non-object body, unknown extra properties per `8.2`), `409` (`NO_ACTIVE_LIGHT_SELECTED` per `8.3` and `LIGHT_NOT_DIMMABLE` per `8.4`), `500` (unwritable intensity command store), and startup `OnModuleInit` replay of pending intensity commands (`9.8`).
  - **MIDI Driving Adapter (`test/adapters/in/midi/midi-hardware-input.adapter.spec.ts`)**: Feeds raw MIDI byte sequences for mapped toggle buttons, unmapped buttons, and configured Increase (`36`) / Decrease (`37`) intensity buttons into `MidiHardwareInputAdapter.handleRawMidiMessage(...)` wired to the real application and Hue Bridge stub to verify raw MIDI ACL decoding + `2.1`–`2.5`, `7.1`–`7.5` end-to-end without physical MIDI hardware or mocks.
- **Real Wiring & External Systems**:
  - **Standard infrastructure**: `None` (local JSON files in per-test isolated temp directories; no external database or broker).
  - **External HTTP APIs**: Local wire-level HTTP stub server (`test/support/hue-bridge-http-stub.ts`) built with Node.js stdlib `node:http` bound to `127.0.0.1:0`, stubbing:
    - `GET /clip/v2/resource/light/:id`: verifies `hue-application-key` header; returns CLIP v2 `HueApiResponse` JSON including `on: { on }` and, when configured as dimmable, `dimming: { brightness, min_dim_level? }` (omitting `dimming` when non-dimmable); supports configurable failure status/connection error/malformed body (`4.7`, `9.9`) and latency (`4.5`, `9.7`).
    - `PUT /clip/v2/resource/light/:id`: verifies `hue-application-key` header; accepts either `{ on: { on: boolean } }` (updating `isOn` without modifying `brightness`) or `{ dimming: { brightness: number } }` (updating `brightness` without modifying `isOn`); records call history; supports configurable failure status/connection error (`4.8`, `9.10`).
  - Ensures `npm test` never communicates with a real Philips Hue Bridge.
- **Architecture Tests (`test/architecture/architecture.spec.ts`)**:
  - Uses Jest + installed TypeScript Compiler API (`typescript` `^5.7.3`) on every test run to enforce:
    - Cycle-free 4-layer dependencies across `src/domain/model`, `src/domain/services`, `src/ports/in`, `src/ports/out`, `src/application`, `src/adapters/in`, and `src/adapters/out`.
    - `domain` purity (zero `Date.now()`, wall-clock `new Date()`/`Date()`, `randomUUID()`, `process.env`, decorators, or I/O/framework imports).
    - Strict 1-to-1 `ports/in` `*UseCase` interface -> `application` service class cardinality, and zero `ports/in` implementations on `*AsyncHandler` classes.
    - Inbound-boundary testing conventions (every `src/ports/in/*.use-case.ts` has a matching `test/ports/in/<basename>.spec.ts`; zero `jest.mock`/`jest.spyOn`/`jest.fn`; zero `setTimeout` directly in `*.spec.ts`; zero isolated unit tests under `test/application`, `test/adapters/out`, `test/domain`; zero direct domain behavior/transition/evaluation method calls in `test/ports/in/*.spec.ts`, updated to include `calculateAdjustedIntensity`, `recordLightToggled`, `hasSelection`, `findIntensityDirectionByButtonId`, `findLightById`, `containsButtonId`, `findDirectionByButtonId`).
    - Type-only `generated/openapi/midi-server-api.d.ts` confinement to `src/adapters/in/rest/` preserving `dist/main.js`.

## Build & Compatibility Notes

- **Zero New Dependencies & Zero Sensitive-File Changes**:
  - Adding Light Intensity Control requires **zero changes** to `package.json`, `package-lock.json`, `tsconfig.json`, `Dockerfile`, or `compose.yaml`.
  - `scripts/generate-openapi-types.mjs` (regular workspace script invoked by existing `npm run openapi:generate`) will be extended to validate `POST /midi/intensity` (`submitAdjustLightIntensityCommand`, `202`/`400`/`409`/`500`) and string `enum` properties on `AdjustLightIntensityRequestPayload`, emitting both request payloads and both contract methods onto `LightControlApiContract` in type-only `generated/openapi/midi-server-api.d.ts` while preserving `dist/main.js`.
  - `docs/api-examples.md` will be updated alongside REST controller implementation to include working `curl` examples for `POST /midi/intensity`.
