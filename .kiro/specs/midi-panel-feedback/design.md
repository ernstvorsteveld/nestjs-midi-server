# Design Document: MIDI Panel Feedback

## Overview

The MIDI Panel Feedback capability automatically synchronizes physical Button Indicator Lights on connected Target MIDI Output Devices whenever a Hue Light is toggled `ON` or `OFF` by a completed Toggle Light Command, immediately when a Hold-to-Dim Light Intensity Ramp switches an `OFF` Dimmable Light to `ON`, AND through initial startup and periodic Light State Synchronization with the Hue Bridge when enabled, while excluding recognized MIDI Loopback Devices by default and suppressing self-generated MIDI echoes. It fits strictly into the cycle-free, 4-layer Hexagonal + Domain-Driven Design (DDD) architecture under `src/`, organized into cohesive DDD module subpackages (`shared/` + `midi-panel-feedback/`) across `domain`, `ports`, and `application`, technical-role subpackages in `adapters/out`, and a modular composition root under `src/composition/` imported by a thin `src/app.module.ts`.

It preserves 100% of the approved EARS criteria in `.kiro/specs/midi-panel-feedback/requirements.md` (`1.1`–`1.8`, `2.1`–`2.4`, `3.1`–`3.7`, `4.1`–`4.10`) while enforcing:
- **Strict subdomain & event-driven decoupling**: `midi-panel-feedback/` has **zero imports from `light-control/`** and zero Hue CLIP v2 / Zigbee reachability knowledge; for Light Reachability (`MappedLightStatesSynchronizedEvent`), the already-resolved Observed Light State is produced inside `light-control/` with zero production changes inside `midi-panel-feedback/`, while Direct Hold-to-Dim updates strictly `SyncMidiPanelIndicatorAsyncHandler` and `src/composition/midi-panel-feedback.wiring.ts` to react to `HoldToDimLightTurnedOnEvent`. It interacts strictly via `shared/` primitives (`ButtonId`, `LightId`, `LightState`, `MidiVelocity`, `CommandId`, `DomainError`, `LightToggledEvent`, `HoldToDimLightTurnedOnEvent`, `LightStateSynchronizationPhase`, `MappedLightStateObservation`, `MappedLightStatesSynchronizedEvent`, `ClockPort`, `LoggerPort`, `MidiEchoSuppressionPort`), reacting to `LightToggledEvent`, `HoldToDimLightTurnedOnEvent`, and `MappedLightStatesSynchronizedEvent` published on `InProcessAsyncEventBusAdapter` (`ToggleLightCommandAsyncHandler` switches only its existing `ActiveLight` update block to `activeLightRepository.update(...)` for atomic concurrency safety while remaining 100% decoupled from `midi-panel-feedback` with zero new imports or dependencies).
- **Strict scope**: Excludes new HTTP/REST or OpenAPI endpoints (`src/api/midi-server-api.yaml` and `docs/api-examples.md` remain unchanged), Active Light visual differentiation, and intensity button indicators.
- **Pure, framework-free core**: Zero `@nestjs/*`, zero third-party I/O libraries, zero decorators, zero logging, and zero `Date.now()` / wall-clock `new Date()` / `randomUUID()` / `process.env` calls in `domain`; zero `@nestjs/*` or decorators in `ports` and `application`; DI `Symbol` tokens exported from `ports/in` only (`ports/out` remains pure interfaces with zero `Symbol` exports; internal wiring `Symbol`s live in `src/composition/tokens.ts`).
- **Technical-role grouping, structured logging & generic async event bus**: `EnvPanelLedConfigAdapter` lives in `adapters/out/config/`, `InMemoryMidiSelfEchoRegistry` and `MidiHardwareOutputAdapter` live in `adapters/out/midi/`, and `InMemoryPanelLedConfigurationRepository` stays in `adapters/out/persistence/`; `LoggerPort` (`ports/out/shared/`) handles all structured logging; `SyncMidiPanelIndicatorAsyncHandler` subscribes via generic `InProcessAsyncEventBusAdapter.subscribe(...)` to `'LIGHT_TOGGLED'`, `'HOLD_TO_DIM_LIGHT_TURNED_ON'`, and `'MAPPED_LIGHT_STATES_SYNCHRONIZED'` with a single `setImmediate` async dispatch boundary.
- **Independent 5-field startup configuration with safe defaults**: Loads `MIDI_PANEL_LED_ON_VELOCITY` (default `127`), `MIDI_PANEL_LED_OFF_VELOCITY` (default `0`), optional Target MIDI Output Device name filter (`MIDI_PANEL_OUTPUT_DEVICE_FILTER`, falling back to `MIDI_OUTPUT_PORT_NAME_PREFIX`; default omitted -> exclude recognized MIDI Loopback Devices), `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS` (default `250 ms`; `0 ms` disables), and `MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS` (default `10 s`; `0 s` disables both initial startup and periodic sync) independently so any single field error never fails startup or overrides other valid settings (`1.1`–`1.8`).
- **Cycle-free sequential startup & periodic scheduling**: `LightStateSynchronizationSchedulerAdapter` (`src/adapters/in/lifecycle/`) implements `OnModuleDestroy` with an explicit `start(): Promise<void>` method (NOT an independent `OnApplicationBootstrap` provider, eliminating NestJS `Promise.all` startup races), awaited sequentially by `LightControlStartupAdapter.onApplicationBootstrap()` strictly **before** pending-command replay, and injected with `SYNCHRONIZE_MAPPED_LIGHT_STATES_USE_CASE` and `@Optional() @Inject(GET_PANEL_LED_CONFIGURATION_USE_CASE)` inside `LightControlModule`—achieving zero circular NestJS module imports (`MidiPanelFeedbackModule` imports only `SharedInfrastructureModule`) and preserving standalone `LightControlModule.register()`.
- **Target MIDI Output Device selection & default loopback exclusion**: Connects strictly to Target MIDI Output Devices selected deterministically right after `PanelLedConfiguration` is loaded (`1.4`, `3.1`)—using case-insensitive substring matching when a non-blank filter is configured, or excluding recognized OS MIDI Loopback Devices (`iac driver`, `midi through`, `loopmidi`, `loopbe`, `virtual midi`) when no filter is configured—while isolating zero connected devices (`3.2`, `3.3`), per-device delivery failures (`3.4`), and duplicate/concurrent `CommandId` events (`3.5`).
- **Zero-race self-echo suppression**: Records positive-velocity outbound Note On Indicator Signals in `MidiSelfEchoRegistry` **before** calling `MidiOutputPort.sendNoteOnIndicator(...)` whenever at least one Target MIDI Output Device is connected and `SelfEchoSuppressionWindow` is enabled (`> 0 ms`), retains each `(buttonId, velocity) -> expiresAt` entry until expiration so multiple rapid loopback echoes are all suppressed, and exposes the read side to Light Control solely through the shared `MidiEchoSuppressionPort` token (`3.6`, `3.7`).
- **Modular composition root & zero-mock real-transport testing**: Wires the capability via pure-TS `src/composition/midi-panel-feedback.wiring.ts` (reused by both `MidiPanelFeedbackModule` and `test/support/wiring.ts`) and NestJS `src/composition/midi-panel-feedback.module.ts`, keeping `src/app.module.ts` thin and cycle-free; tests reuse the approved `midi` `^2.0.0` package via `test/support/midi-virtual-device-stub.ts` with zero `jest.mock`/`jest.spyOn`/`jest.fn`, zero fixed sleeps, distinct test basenames, and unconditional repository-wide architecture enforcement.

## Architecture & Layer Mapping

```text
src/
├── domain/
│   ├── model/
│   │   ├── shared/                                  # Reused shared primitives: ButtonId, LightId, LightState, MidiVelocity, CommandId, DomainError, LightToggledEvent, HoldToDimLightTurnedOnEvent, LightStateSynchronizationPhase, MappedLightStateObservation, MappedLightStatesSynchronizedEvent
│   │   └── midi-panel-feedback/                     # Cohesive MIDI Panel Feedback domain subpackage (zero imports from light-control/)
│   │       ├── indicator-velocity.vo.ts             # IndicatorVelocity VO (0..127, DEFAULT_ON=127, DEFAULT_OFF=0)
│   │       ├── midi-output-device-filter.vo.ts      # MidiOutputDeviceFilter VO (trimmed non-empty filter, matchesDeviceName)
│   │       ├── self-echo-suppression-window.vo.ts   # SelfEchoSuppressionWindow VO (integer >= 0 ms, DEFAULT=250, isEnabled, computeExpiration)
│   │       ├── light-state-synchronization-interval.vo.ts # LightStateSynchronizationInterval VO (integer >= 0 s, DEFAULT=10, DISABLED=0, isEnabled)
│   │       ├── note-on-indicator-signal.vo.ts       # NoteOnIndicatorSignal VO (ButtonId + IndicatorVelocity)
│   │       ├── panel-led-configuration.aggregate.ts # PanelLedConfiguration AR (5 settings + resolveVelocityForLightState)
│   │       └── errors.ts                            # Capability domain errors extending DomainError from ../shared/errors
│   └── services/                                    # No midi-panel-feedback domain services required
├── ports/
│   ├── in/
│   │   └── midi-panel-feedback/
│   │       ├── load-panel-led-configuration.use-case.ts # LoadPanelLedConfigurationUseCase + LoadedPanelLedConfiguration + exported DI Symbol
│   │       └── get-panel-led-configuration.use-case.ts  # GetPanelLedConfigurationUseCase + exported DI Symbol (read-only snapshot query)
│   └── out/
│       ├── shared/                                  # Reused pure interfaces: ClockPort, LoggerPort, MidiEchoSuppressionPort
│       └── midi-panel-feedback/                     # Pure interfaces ONLY (ZERO DI Symbol exports)
│           ├── panel-led-configuration.port.ts      # PanelLedConfigurationPort + PanelLedConfigurationSettings (5 settings)
│           ├── panel-led-configuration.repository.ts # PanelLedConfigurationRepository (AR repository)
│           ├── midi-output.port.ts                  # MidiOutputPort (connectTargetDevices, hasConnectedTargetDevices, sendNoteOnIndicator, sendNoteOnIndicators)
│           └── midi-self-echo-registry.port.ts      # MidiSelfEchoRegistry extends MidiEchoSuppressionPort (+ recordOutboundSignal)
├── application/
│   └── midi-panel-feedback/
│       ├── load-panel-led-configuration.service.ts  # 1-to-1 implementation of LoadPanelLedConfigurationUseCase
│       ├── get-panel-led-configuration.service.ts   # 1-to-1 implementation of GetPanelLedConfigurationUseCase
│       └── sync-midi-panel-indicator.async-handler.ts # Dedicated async handler for LightToggledEvent, HoldToDimLightTurnedOnEvent & MappedLightStatesSynchronizedEvent (no ports/in; uses LoggerPort)
├── adapters/
│   ├── in/
│   │   └── lifecycle/
│   │       ├── midi-panel-feedback-startup.adapter.ts           # OnModuleInit driving adapter calling LOAD_PANEL_LED_CONFIGURATION_USE_CASE
│   │       └── light-state-synchronization-scheduler.adapter.ts # start() + OnModuleDestroy driving adapter awaited sequentially by LightControlStartupAdapter before pending replay
│   └── out/
│       ├── config/
│       │   └── env-panel-led-config.adapter.ts      # 5 independent per-field readers with safe fallbacks & LoggerPort
│       ├── persistence/
│       │   └── in-memory-panel-led-configuration.repository.ts # Stateful PanelLedConfiguration AR repository
│       ├── events/
│       │   └── in-process-async-event-bus.adapter.ts # Shared generic event bus (subscribe('LIGHT_TOGGLED', ...), subscribe('HOLD_TO_DIM_LIGHT_TURNED_ON', ...) & subscribe('MAPPED_LIGHT_STATES_SYNCHRONIZED', ...), single setImmediate boundary)
│       └── midi/
│           ├── in-memory-midi-self-echo-registry.ts # Ephemeral runtime MIDI self-echo registry
│           └── midi-hardware-output.adapter.ts      # Target MIDI Output Device filtering, loopback exclusion, lazy reusable portProbe, batch sendNoteOnIndicators & LoggerPort
├── composition/                                     # Modular composition root (outside the 4 layers)
│   ├── tokens.ts                                    # Adds MIDI_PANEL_FEEDBACK_GRAPH alongside shared tokens & MIDI_ECHO_SUPPRESSION_PORT
│   ├── env.helpers.ts                               # Adds resolveMidiOutputEnabled(configService)
│   ├── shared-infrastructure.module.ts              # Shared NestJS module exporting Clock, Logger, EventBus
│   ├── midi-panel-feedback.wiring.ts                # Pure-TS factory createMidiPanelFeedbackGraph(...) shared by NestJS module & test/support/wiring.ts
│   └── midi-panel-feedback.module.ts                # NestJS module importing SharedInfrastructureModule, exporting LOAD_PANEL_LED_CONFIGURATION_USE_CASE, GET_PANEL_LED_CONFIGURATION_USE_CASE & MIDI_ECHO_SUPPRESSION_PORT, closing ports on OnModuleDestroy
└── app.module.ts                                    # Thin root module importing ConfigModule, SharedInfrastructureModule, MidiPanelFeedbackModule, LightControlModule.register({ imports: [MidiPanelFeedbackModule] })
```

### Domain Core (`src/domain/`)

All types in `src/domain/` are pure TypeScript with zero `@nestjs/*`, zero third-party libraries, zero Node stdlib imports, zero I/O, zero logging (`console.*` or `LoggerPort`), and zero `Date.now()` / wall-clock `new Date()` / `crypto.randomUUID()` / `process.env` calls.

#### Shared Domain Primitives Reused (`src/domain/model/shared/`)

Reused directly from `src/domain/model/shared/` (zero imports from `src/domain/model/light-control/`):
- `DomainError` (`errors.ts`): Abstract base error class (`readonly errorCode: string`).
- `ButtonId` (`button-id.vo.ts`): Integer `0..127` Button Identifier VO (`2.1`, `2.2`, `3.1`, `3.6`, `3.7`).
- `LightState` (`light-state.vo.ts`): Closed `'ON' | 'OFF'` VO (`2.1`, `2.2`).
- `MidiVelocity` (`midi-velocity.vo.ts`): Integer `0..127` MIDI velocity VO used by `MidiEchoSuppressionPort` (`3.6`, `3.7`).
- `CommandId` (`command-id.vo.ts`): Unique Command Identifier VO used for idempotency and correlation logging (`3.5`).
- `LightToggledEvent` (`light-toggled.event.ts`): Past-tense shared integration Domain Event (`eventType: 'LIGHT_TOGGLED'`, `commandId`, `buttonId`, `lightId`, `previousState`, `newState`, `occurredAt`) emitted by Light Control strictly on `PROCESSED` toggles (`2.1`–`2.4`, `3.5`).
- `HoldToDimLightTurnedOnEvent` (`hold-to-dim-light-turned-on.event.ts`): Past-tense shared integration Domain Event (`eventType: 'HOLD_TO_DIM_LIGHT_TURNED_ON'`, `buttonId`, `lightId`, `occurredAt`) emitted by Light Control when a Hold-to-Dim ramp switches an `OFF` Dimmable Light to `ON` (`2.1`, `3.6`, `4.3`).
- `LightStateSynchronizationPhase`, `MappedLightStateObservation`, `MappedLightStatesSynchronizedEvent` (`light-state-synchronization-phase.vo.ts`, `mapped-light-state-observation.vo.ts`, `mapped-light-states-synchronized.event.ts`): Shared integration primitives and past-tense Domain Event (`eventType: 'MAPPED_LIGHT_STATES_SYNCHRONIZED'`, `phase`, `observations` sorted by `buttonId ASC`, `occurredAt`) emitted by Light Control after observing mapped Hue Lights (`4.2`, `4.7`).

#### MIDI Panel Feedback Domain Model (`src/domain/model/midi-panel-feedback/`)

Imports strictly from `domain/model/shared/` and `domain/model/midi-panel-feedback/` (legacy flat `src/domain/model/errors.ts` and flat capability model files are removed):

- **Value Objects** *(immutable, self-validating, structural `equals(...)`, static `create(...)` / `reconstitute(...)`)*:
  - `IndicatorVelocity` (`indicator-velocity.vo.ts`): Wraps integer MIDI velocity in `0..127` inclusive (`MIN_VALUE = 0`, `MAX_VALUE = 127`, `DEFAULT_ON = 127`, `DEFAULT_OFF = 0`) (`1.1`–`1.3`, `2.1`, `2.2`, `3.1`). Rejects non-integer or out-of-range values with `InvalidIndicatorVelocityError`, normalizing `-0` to `0`.
  - `MidiOutputDeviceFilter` (`midi-output-device-filter.vo.ts`): Wraps an explicit Target MIDI Output Device name filter (`readonly value: string`) (`1.4`, `3.1`).
    - `static create(rawValue: string): MidiOutputDeviceFilter` rejects non-string or blank/whitespace-only values with `InvalidMidiOutputDeviceFilterError`, trimming leading and trailing whitespace.
    - `static reconstitute(rawValue: string): MidiOutputDeviceFilter` delegates to `create(...)`.
    - `matchesDeviceName(deviceName: string): boolean`: case-insensitive substring check (`deviceName.toLowerCase().includes(this.value.toLowerCase())`), preserving full backward compatibility with prefix-based filters while matching mid-string device names.
    - Exposes `readonly value: string`, `equals(other: MidiOutputDeviceFilter): boolean`, and `toString(): string`.
  - `SelfEchoSuppressionWindow` (`self-echo-suppression-window.vo.ts`): Wraps the non-negative integer duration in milliseconds during which matching incoming Note On Messages are suppressed as self-generated echoes (`1.5`, `1.6`, `3.6`, `3.7`).
    - Constants: `MIN_MS = 0`, `DEFAULT_MS = 250`, `static readonly DEFAULT = SelfEchoSuppressionWindow.create(250)`, `static readonly DISABLED = SelfEchoSuppressionWindow.create(0)`.
    - `static create(milliseconds: number): SelfEchoSuppressionWindow` rejects non-number, non-safe-integer (`!Number.isSafeInteger(milliseconds)`), or negative (`< 0`) values with `InvalidSelfEchoSuppressionWindowError`, normalizing `-0` to `0`.
    - `static reconstitute(milliseconds: number)` delegates to `create(...)`; `static defaultWindow()` returns `DEFAULT`; `static disabled()` returns `DISABLED`.
    - Intention-revealing domain methods:
      - `isEnabled(): boolean` — returns `this.milliseconds > 0` (`1.5`, `3.6`, `3.7`).
      - `computeExpiration(sentAt: Date): Date` — validates `sentAt instanceof Date && !Number.isNaN(sentAt.getTime())` (throwing `InvalidSelfEchoSuppressionWindowError` on invalid timestamp) and returns `new Date(sentAt.getTime() + this.milliseconds)` using the injected timestamp (never wall-clock `new Date()`).
  - `LightStateSynchronizationInterval` (`light-state-synchronization-interval.vo.ts`): Wraps the non-negative integer duration in seconds specifying how frequently Light State Synchronization runs (`1.7`, `1.8`, `4.1`, `4.3`).
    - Constants: `MIN_SECONDS = 0`, `DEFAULT_SECONDS = 10`, `static readonly DEFAULT = LightStateSynchronizationInterval.create(10)`, `static readonly DISABLED = LightStateSynchronizationInterval.create(0)`.
    - `static create(seconds: number): LightStateSynchronizationInterval` rejects non-number, non-safe-integer (`!Number.isSafeInteger(seconds)`), negative (`< 0`), or overflow (`!Number.isSafeInteger(seconds * 1000)`) values with `InvalidLightStateSynchronizationIntervalError`, normalizing `-0` to `0`.
    - `static reconstitute(seconds: number)` delegates to `create(...)`; `static defaultInterval()` returns `DEFAULT`; `static disabled()` returns `DISABLED`.
    - Read-only getters: `readonly seconds: number` and `get milliseconds(): number` (`this.seconds * 1000`).
    - Intention-revealing method: `isEnabled(): boolean` (`this.seconds > 0`) (`1.7`, `4.1`, `4.3`); structural `equals(other)`.
  - `NoteOnIndicatorSignal` (`note-on-indicator-signal.vo.ts`): Immutable VO pairing `buttonId: ButtonId` (from `../shared/button-id.vo`) and `velocity: IndicatorVelocity` (`2.1`, `2.2`, `3.1`, `3.4`, `3.6`, `4.2`).

- **Aggregate Roots & Entities**:
  - `PanelLedConfiguration` (`panel-led-configuration.aggregate.ts`) — **Aggregate Root**: Owns all five startup Panel LED Configuration settings (`1.1`–`1.8`, `2.1`, `2.2`, `3.1`, `3.6`, `3.7`, `4.1`–`4.3`):
    - Read-only getters:
      - `ledOnVelocity: IndicatorVelocity`
      - `ledOffVelocity: IndicatorVelocity`
      - `targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined` (`undefined` when omitted/blank/unreadable -> default loopback exclusion)
      - `selfEchoSuppressionWindow: SelfEchoSuppressionWindow` (defaults to `SelfEchoSuppressionWindow.defaultWindow()` = `250 ms`)
      - `lightStateSynchronizationInterval: LightStateSynchronizationInterval` (defaults to `LightStateSynchronizationInterval.defaultInterval()` = `10 s`)
    - Factories:
      - `static create(ledOnVelocity, ledOffVelocity, targetOutputDeviceFilter?, selfEchoSuppressionWindow = SelfEchoSuppressionWindow.defaultWindow(), lightStateSynchronizationInterval = LightStateSynchronizationInterval.defaultInterval()): PanelLedConfiguration`
      - `static reconstitute(ledOnVelocity, ledOffVelocity, targetOutputDeviceFilter?, selfEchoSuppressionWindow = SelfEchoSuppressionWindow.defaultWindow(), lightStateSynchronizationInterval = LightStateSynchronizationInterval.defaultInterval()): PanelLedConfiguration`
      - `static defaultConfiguration(): PanelLedConfiguration` returning `(DEFAULT_ON, DEFAULT_OFF, undefined, DEFAULT_WINDOW, DEFAULT_INTERVAL)`.
    - `resolveVelocityForLightState(lightState: LightState): IndicatorVelocity`: exhaustive `switch (lightState.value)` with `never` check (`ON -> ledOnVelocity`, `OFF -> ledOffVelocity`) (`2.1`, `2.2`, `4.2`).
    - `equals(other: PanelLedConfiguration): boolean`: structural equality across all five fields.

- **Domain Exceptions (`src/domain/model/midi-panel-feedback/errors.ts`)** *(all extending `DomainError` from `../shared/errors`)*:
  - `InvalidIndicatorVelocityError` (`errorCode = 'INVALID_INDICATOR_VELOCITY'`) (`1.1`–`1.3`)
  - `InvalidMidiOutputDeviceFilterError` (`errorCode = 'INVALID_MIDI_OUTPUT_DEVICE_FILTER'`) (`1.4`)
  - `InvalidSelfEchoSuppressionWindowError` (`errorCode = 'INVALID_SELF_ECHO_SUPPRESSION_WINDOW'`) (`1.5`, `1.6`)
  - `InvalidLightStateSynchronizationIntervalError` (`errorCode = 'INVALID_LIGHT_STATE_SYNCHRONIZATION_INTERVAL'`) (`1.7`, `1.8`)

#### Domain Services (`src/domain/services/`)

- `None`. Velocity resolution belongs on `PanelLedConfiguration`, filter matching on `MidiOutputDeviceFilter`, and window expiration calculation on `SelfEchoSuppressionWindow`; OS-specific loopback port name recognition (`iac driver`, `midi through`, `loopmidi`, `loopbe`, `virtual midi`) is an infrastructure ACL concern confined to `MidiHardwareOutputAdapter`.

### Ports (`src/ports/`)

`ports/in` and `ports/out` depend strictly on `domain/model` + TypeScript stdlib, remain mutually independent, expose typed domain VOs/Aggregates (zero raw `string`/`number` primitives in domain signatures), and contain zero `@nestjs/*` decorators. DI `Symbol` tokens are exported from `ports/in` **only** (so `adapters/in` can inject use cases); `ports/out` exports pure TypeScript interfaces/types only (zero `Symbol` exports; internal wiring `Symbol`s live in `src/composition/tokens.ts`). No collection/list/search query ports are defined in `requirements.md` (strict scope).

#### Inbound Ports (`src/ports/in/midi-panel-feedback/`)

1. `LoadPanelLedConfigurationUseCase` (`load-panel-led-configuration.use-case.ts`, exported DI token `LOAD_PANEL_LED_CONFIGURATION_USE_CASE`) — **Requirements `1.1`–`1.8`, `3.1`, `3.2`**:
   - Result contract `LoadedPanelLedConfiguration`:
     ```ts
     export interface LoadedPanelLedConfiguration {
       readonly ledOnVelocity: IndicatorVelocity;
       readonly ledOffVelocity: IndicatorVelocity;
       readonly targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined;
       readonly selfEchoSuppressionWindow: SelfEchoSuppressionWindow;
       readonly lightStateSynchronizationInterval: LightStateSynchronizationInterval;
     }
     ```
   - `execute(): Promise<LoadedPanelLedConfiguration>`: Loads Panel LED Configuration at startup, constructs and persists the 5-field `PanelLedConfiguration` Aggregate Root, connects Target MIDI Output Devices using the resolved filter, and returns all five loaded settings.
   - *(Startup configuration use-case invoked during `OnModuleInit`—not a user-submitted mutating command—so it bypasses the `CommandStoredEvent` pipeline.)*
2. `GetPanelLedConfigurationUseCase` (`get-panel-led-configuration.use-case.ts`, exported DI token `GET_PANEL_LED_CONFIGURATION_USE_CASE`) — **Requirements `1.7`, `1.8`, `4.1`, `4.3`**:
   - `execute(): Promise<LoadedPanelLedConfiguration>`: Read-only single-aggregate query returning the currently persisted 5-field `PanelLedConfiguration` snapshot without re-reading environment variables or re-opening MIDI ports. Exported by `MidiPanelFeedbackModule` so `LightStateSynchronizationSchedulerAdapter` reads the loaded interval cleanly with zero circular module imports.

*(Cross-capability note on `3.6`/`3.7`: Incoming MIDI echo suppression during MIDI Input intake is handled in Light Control's `ReceiveMidiInputUseCase` (`src/ports/in/light-control/receive-midi-input.use-case.ts`, returning `{ outcome: 'IGNORED_SELF_ECHO'; readonly buttonId: ButtonId }`) via the shared `MidiEchoSuppressionPort` (`src/ports/out/shared/midi-echo-suppression.port.ts`)—with zero cross-capability imports between `light-control/` and `midi-panel-feedback/`.)*

#### Outbound Ports (`src/ports/out/`)

- **Reused Shared Outbound Ports (`src/ports/out/shared/`)** *(owned by `shared/`; pure interfaces with zero `Symbol` exports)*:
  1. `ClockPort` (`clock.port.ts`): `now(): Date` (`3.6`, `3.7`).
  2. `LoggerPort` (`logger.port.ts`): `{ info(message: string): void; warn(message: string): void; error(message: string): void }` for structured `CommandId` correlation and fault logging across `application` and `adapters/out` (`1.2`–`1.4`, `1.6`, `3.2`, `3.4`, `3.5`).
  3. `MidiEchoSuppressionPort` (`midi-echo-suppression.port.ts`): Read-side cross-capability SPI `{ isSuppressedEcho(buttonId: ButtonId, velocity: MidiVelocity, observedAt: Date): Promise<boolean> }` using strictly `domain/model/shared/` VOs (`3.6`, `3.7`).

- **MIDI Panel Feedback Outbound Ports (`src/ports/out/midi-panel-feedback/`)** *(pure TypeScript interfaces ONLY — ZERO DI `Symbol` exports; all legacy symbols `PANEL_LED_CONFIGURATION_PORT`, `PANEL_LED_CONFIGURATION_REPOSITORY`, `MIDI_OUTPUT_PORT`, and `MIDI_SELF_ECHO_REGISTRY` removed from `ports/out`)*:
  1. `PanelLedConfigurationPort` (`panel-led-configuration.port.ts`) — **Requirements `1.1`–`1.8`**:
     - Result contract `PanelLedConfigurationSettings`:
       ```ts
       export interface PanelLedConfigurationSettings {
         readonly ledOnVelocity: IndicatorVelocity;
         readonly ledOffVelocity: IndicatorVelocity;
         readonly targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined;
         readonly selfEchoSuppressionWindow: SelfEchoSuppressionWindow;
         readonly lightStateSynchronizationInterval: LightStateSynchronizationInterval;
       }
       ```
     - `loadPanelLedConfiguration(): Promise<PanelLedConfigurationSettings>`: Reads and validates all five startup settings independently with safe fallback defaults (`127`, `0`, `undefined`, `250 ms`, `10 s`).
  2. `PanelLedConfigurationRepository` (`panel-led-configuration.repository.ts`) — **Requirements `1.1`–`1.8`, `2.1`, `2.2`, `3.6`, `3.7`, `4.1`, `4.3`**:
     - Aggregate Root repository for `PanelLedConfiguration`: `save(configuration: PanelLedConfiguration): Promise<void>` and `get(): Promise<PanelLedConfiguration>`.
  3. `MidiOutputPort` (`midi-output.port.ts`) — **Requirements `1.4`, `2.1`, `2.2`, `3.1`–`3.4`, `3.6`**:
     - `connectTargetDevices(targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined): Promise<void>`: Connects to all Target MIDI Output Devices matching `targetOutputDeviceFilter` when defined, or all connected MIDI Output Devices excluding recognized MIDI Loopback Devices when `undefined` (`1.4`, `3.1`, `3.2`).
     - `hasConnectedTargetDevices(): boolean`: Reports whether one or more Target MIDI Output Devices are currently connected, preventing self-echo registration when zero target devices are connected (`3.3`, `3.6`).
     - `sendNoteOnIndicator(signal: NoteOnIndicatorSignal): Promise<void>`: Delivers a single `signal` to every connected Target MIDI Output Device (used by single-toggle feedback), safely no-oping when zero devices are connected (`3.3`) and isolating per-device failures (`3.4`).
     - `sendNoteOnIndicators(signals: ReadonlyArray<NoteOnIndicatorSignal>): Promise<void>`: Delivers a batch of signals across all connected Target MIDI Output Devices while probing OS output ports **once** per batch, safely no-oping on empty batch or zero devices (`3.3`, `4.6`), and isolating per-port and per-signal delivery failures (`3.4`, `4.2`, `4.8`).
  4. `MidiSelfEchoRegistry` (`midi-self-echo-registry.port.ts`) — **Requirements `3.6`, `3.7`**:
     - Extends `MidiEchoSuppressionPort` from `../shared/midi-echo-suppression.port` (inheriting `isSuppressedEcho(buttonId, velocity, observedAt)`) and adds the capability-local write side:
       ```ts
       export interface MidiSelfEchoRegistry extends MidiEchoSuppressionPort {
         recordOutboundSignal(
           signal: NoteOnIndicatorSignal,
           expiresAt: Date,
         ): Promise<void>;
       }
       ```

### Application Services (`src/application/midi-panel-feedback/`)

Pure TypeScript orchestration classes with zero `@nestjs/*` decorators, zero framework/I/O imports, zero raw `console.*` (logging strictly via `LoggerPort`), zero imports from `light-control/`, and zero business rules, wired via `src/composition/midi-panel-feedback.wiring.ts`.

#### Inbound Use-Case Services (strict 1-to-1 per `ports/in/midi-panel-feedback/`)

1. `LoadPanelLedConfigurationService` (`load-panel-led-configuration.service.ts`) -> implements `LoadPanelLedConfigurationUseCase` (**Requirements `1.1`–`1.8`, `3.1`, `3.2`**):
   - Injects `PanelLedConfigurationPort`, `PanelLedConfigurationRepository`, and `MidiOutputPort`.
   - Execution sequence:
     1. Calls `const settings = await this.panelLedConfigurationPort.loadPanelLedConfiguration()`.
     2. Constructs `const configuration = PanelLedConfiguration.create(settings.ledOnVelocity, settings.ledOffVelocity, settings.targetOutputDeviceFilter, settings.selfEchoSuppressionWindow, settings.lightStateSynchronizationInterval)`.
     3. Persists via `await this.panelLedConfigurationRepository.save(configuration)`.
     4. Calls `await this.midiOutputPort.connectTargetDevices(configuration.targetOutputDeviceFilter)` so Target MIDI Output Device selection is **deterministically applied right after configuration loads**.
     5. Returns `{ ledOnVelocity, ledOffVelocity, targetOutputDeviceFilter, selfEchoSuppressionWindow, lightStateSynchronizationInterval }`.
2. `GetPanelLedConfigurationService` (`get-panel-led-configuration.service.ts`) -> implements `GetPanelLedConfigurationUseCase` (**Requirements `1.7`, `1.8`, `4.1`, `4.3`**):
   - Injects `PanelLedConfigurationRepository`; loads `configuration = await panelLedConfigurationRepository.get()` and returns `{ ledOnVelocity, ledOffVelocity, targetOutputDeviceFilter, selfEchoSuppressionWindow, lightStateSynchronizationInterval }`.

#### Async Event Handlers (no `ports/in`)

1. `SyncMidiPanelIndicatorAsyncHandler` (`sync-midi-panel-indicator.async-handler.ts`) — **Requirements `2.1`–`2.4`, `3.1`, `3.3`–`3.7`, `4.2`, `4.6`, `4.8`**:
   - Implements zero `ports/in` interfaces (enforced by `test/architecture/hexagonal-dependencies.spec.ts`).
   - Subscribed in `src/composition/midi-panel-feedback.wiring.ts` via generic `eventBus.subscribe(...)` to `'LIGHT_TOGGLED'` (`handle`), `'HOLD_TO_DIM_LIGHT_TURNED_ON'` (`handleHoldToDimTurnedOn`), and `'MAPPED_LIGHT_STATES_SYNCHRONIZED'` (`handleSynchronizedStates`), sharing `prepareIndicatorSignal(...)` so positive-velocity Self-Echo Suppression entries are always recorded strictly before outbound MIDI transmission.
   - Injects `PanelLedConfigurationRepository`, `MidiOutputPort`, `MidiSelfEchoRegistry`, `ClockPort`, and `LoggerPort` (plus optional `maxProcessedCommandIds = 10_000`).
   - **Idempotency by `CommandId` (`3.5`)**: Guards duplicate and concurrent dispatches via `inFlightCommandIds` (always released in `finally`) + bounded FIFO `processedCommandIds` (`10_000` capacity), logging skipped duplicates with `CommandId` via `logger.info(...)`.
   - **Zero-Race Recording & Delivery (`2.1`, `2.2`, `3.1`, `3.3`, `3.4`, `3.6`, `3.7`)**:
     1. Loads `configuration = await this.panelLedConfigurationRepository.get()`.
     2. Resolves `velocity = configuration.resolveVelocityForLightState(event.newState)` (`ON -> ledOnVelocity`, `OFF -> ledOffVelocity`).
     3. Builds `signal = NoteOnIndicatorSignal.create(event.buttonId, velocity)`.
     4. **Zero-race self-echo registration BEFORE outbound MIDI delivery (`3.3`, `3.6`, `3.7`)**:
        - If `signal.velocity.value > 0 && configuration.selfEchoSuppressionWindow.isEnabled() && this.midiOutputPort.hasConnectedTargetDevices()`:
          - Computes `expiresAt = configuration.selfEchoSuppressionWindow.computeExpiration(this.clockPort.now())`.
          - Calls `await this.midiSelfEchoRegistry.recordOutboundSignal(signal, expiresAt)`.
        - Recording strictly before `sendNoteOnIndicator` guarantees that even a sub-millisecond OS/hardware loopback echo arriving on MIDI Input is classified and suppressed (`3.6`), while never recording when 0 Target MIDI Output Devices are connected (`3.3`), when `velocity === 0` (`3.6`), or when `SelfEchoSuppressionWindow` is `0 ms` (`3.7`).
     5. Delivers `await this.midiOutputPort.sendNoteOnIndicator(signal)`.
     6. Records `commandIdKey` in bounded `processedCommandIds` and logs `CommandId`, `buttonId`, `newState`, and `velocity` via `logger.info(...)`.
   - **Fault Isolation (`3.4`, `3.5`)**: Entire body wrapped in `try/catch/finally` logging unexpected errors with `CommandId` via `logger.error(...)` (never rethrows, never crashes the event bus or affects `ToggleLightCommand` `CommandStatus`).
   - **`2.3` & `2.4` by construction**: `ToggleLightCommandAsyncHandler` emits `LightToggledEvent` strictly on `PROCESSED` toggles and remains 100% decoupled from `midi-panel-feedback` (switching only its `ActiveLight` update block to `activeLightRepository.update(...)` for atomic concurrency safety).
   - **Hold-to-Dim Turn-On Feedback (`handleHoldToDimTurnedOn(event: HoldToDimLightTurnedOnEvent)`, `2.1`, `3.1`, `3.3`, `3.4`, `3.6`, `3.7`, `4.3`)**:
     - Fault-isolated `try/catch` logging via `LoggerPort.error(...)`; loads `PanelLedConfiguration`, invokes shared `prepareIndicatorSignal(configuration, event.buttonId, LightState.ON)` (resolving `ledOnVelocity` and recording positive-velocity self-echo entry before delivery when `>= 1` target device is connected and window is enabled), delivers via `midiOutputPort.sendNoteOnIndicator(signal)`, and works even when `LightStateSynchronizationInterval` is `0 s` (`4.3`).
   - **Periodic & Initial Sync Refresh (`handleSynchronizedStates`, `4.2`, `4.6`, `4.8`, `3.6`, `3.7`)**:
     1. Short-circuits when `event.observations.length === 0` (`4.5`) or `!this.midiOutputPort.hasConnectedTargetDevices()` (logging via `logger.info(...)`, zero MIDI signals and zero echo registrations per `4.6`), then loads `configuration = await this.panelLedConfigurationRepository.get()`.
     2. Iterates every accepted non-stale observation in `event.observations` (sorted ascending by `ButtonId`, active Button Mappings only—leaving intensity buttons unlit per `4.2`) inside a **per-observation `try/catch`** (`4.8`): builds `NoteOnIndicatorSignal` via `configuration.resolveVelocityForLightState(observation.lightState)`, guards `this.midiOutputPort.hasConnectedTargetDevices()` before recording positive-velocity signals in `MidiSelfEchoRegistry` whenever `selfEchoSuppressionWindow.isEnabled()` (`3.6`, `3.7`, `4.6`), and appends the signal to the cycle batch (delivering on **every cycle even when Light State is unchanged**, no `CommandId` deduplication).
     3. If `signals.length > 0 && this.midiOutputPort.hasConnectedTargetDevices()`, delivers the entire batch in **one** `await this.midiOutputPort.sendNoteOnIndicators(signals)` call (single OS port probe per cycle, per-port & per-signal fault isolation per `4.8`) and logs synchronized indicator delivery via `logger.info(...)`.
     4. Wrapped in an outer `try/catch` logging unexpected failures via `logger.error(...)` without rethrowing (`4.8`).

### Adapters (`src/adapters/`)

#### Driving Adapters (`src/adapters/in/`)

All driving adapters depend strictly on `ports/in` and `domain/model`; they never import `adapters/out`, `ports/out`, concrete `application` classes, or `src/composition/**`.

1. **MIDI Panel Feedback Startup Adapter (`src/adapters/in/lifecycle/midi-panel-feedback-startup.adapter.ts`)** — **Requirements `1.1`–`1.8`, `3.1`, `3.2`**:
   - `@Injectable()` class implementing NestJS `OnModuleInit`.
   - Injects **only** `@Inject(LOAD_PANEL_LED_CONFIGURATION_USE_CASE) private readonly loadPanelLedConfigurationUseCase: LoadPanelLedConfigurationUseCase` from `../../../ports/in/midi-panel-feedback/load-panel-led-configuration.use-case`.
   - In `onModuleInit()`, awaits `this.loadPanelLedConfigurationUseCase.execute()` (loading all 5 settings, persisting `PanelLedConfiguration`, and connecting Target MIDI Output Devices deterministically in one ordered step) and logs `ledOnVelocity`, `ledOffVelocity`, `targetOutputDeviceFilter`, `selfEchoSuppressionWindow`, and `lightStateSynchronizationInterval` via NestJS `Logger`.
2. **Light State Synchronization Scheduler Adapter (`src/adapters/in/lifecycle/light-state-synchronization-scheduler.adapter.ts`)** — **Requirements `4.1`, `4.3`–`4.8`, Light Control `6.4`–`6.5`**:
   - `@Injectable()` driving lifecycle adapter implementing `OnModuleDestroy` (NOT an independent `OnApplicationBootstrap` provider, avoiding NestJS `Promise.all` startup concurrency races against `LightControlStartupAdapter`); imports strictly `ports/in` (`SYNCHRONIZE_MAPPED_LIGHT_STATES_USE_CASE`, `@Optional() @Inject(GET_PANEL_LED_CONFIGURATION_USE_CASE)`) and shared `LightStateSynchronizationPhase`.
   - `async start(): Promise<void>` (explicitly awaited by `LightControlStartupAdapter.onApplicationBootstrap()` strictly **before** pending-command replay): if `getPanelLedConfigurationUseCase` is absent (standalone `LightControlModule.register()`) or `!config.lightStateSynchronizationInterval.isEnabled()` (`0 s`, `4.3`), returns cleanly with zero Hue Bridge queries and zero timers. Otherwise awaits initial sync (`phase: LightStateSynchronizationPhase.INITIAL`) inside `try/catch` (never failing startup per `4.5`–`4.8`, `6.5`), verifies `!this.destroyed` so rapid shutdown cannot leak a timer, and starts `setInterval(() => { void this.runSync(LightStateSynchronizationPhase.PERIODIC); }, Math.min(interval.milliseconds, MAX_INTERVAL_MS))` where `MAX_INTERVAL_MS = 2_147_483_647` (32-bit signed `setInterval` limit) (`4.1`, `4.4`).
   - `onModuleDestroy()`: sets `this.destroyed = true` and calls `clearInterval(this.intervalHandle)` so shutdown leaves zero open timer handles.
   - Registered in `LightControlModule` (injected `@Optional()` into `LightControlStartupAdapter`; receiving `MidiPanelFeedbackModule` via `options.imports` in `AppModule`), ensuring zero circular NestJS module imports and preserving standalone `LightControlModule.register()`.

*(No REST controller or OpenAPI changes: no HTTP endpoints are in scope.)*

#### Driven Adapters (`src/adapters/out/`)

All driven adapters are pure TypeScript classes with **zero `@nestjs/*` imports**, zero `adapters/in`, zero `ports/in`, zero `application`, zero `generated/openapi`, and zero `src/composition/**` imports, grouped strictly by technical role and logging exclusively via `LoggerPort` (zero raw `console.*` outside `src/adapters/out/system/console-logger.adapter.ts`):

1. **Configuration Loader Adapter (`src/adapters/out/config/env-panel-led-config.adapter.ts`)** — **Requirements `1.1`–`1.8`**:
   - Implements `PanelLedConfigurationPort` accepting `(configSource: EnvPanelLedConfigSource, logger: LoggerPort)` with five independent per-field reader callbacks (zero direct `process.env` reads inside the adapter):
     ```ts
     export interface EnvPanelLedConfigSource {
       readonly readLedOnVelocity?: () => string | undefined;
       readonly readLedOffVelocity?: () => string | undefined;
       readonly readTargetOutputDeviceFilter?: () => string | undefined;
       readonly readSelfEchoSuppressionMs?: () => string | undefined;
       readonly readLightStateSyncIntervalSeconds?: () => string | undefined;
     }
     ```
   - Evaluates each of the five settings in its **own independent `try/catch` block**, logging warnings via `logger.warn(...)` on invalid or unreadable values so any single field failure falls back strictly to that field's default without failing startup or overriding any other valid setting (`1.2`–`1.4`, `1.6`, `1.8`):
     1. `MIDI_PANEL_LED_ON_VELOCITY`: strict base-10 integer (`/^-?\d+$/`) -> `IndicatorVelocity.create(...)` (`0..127`); fallback `127`.
     2. `MIDI_PANEL_LED_OFF_VELOCITY`: strict base-10 integer (`/^-?\d+$/`) -> `IndicatorVelocity.create(...)` (`0..127`); fallback `0`.
     3. `MIDI_PANEL_OUTPUT_DEVICE_FILTER` *(fallback `MIDI_OUTPUT_PORT_NAME_PREFIX`)*: omitted/blank -> `undefined` (silent, default loopback exclusion); unreadable/non-string -> warns & `undefined`; non-blank -> `MidiOutputDeviceFilter.create(trimmed)` (`1.4`).
     4. `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS`: omitted -> `250 ms` (silent); unreadable/blank/non-integer/negative/unsafe -> warns & `250 ms`; `'0'` -> `0 ms` disabled (`1.5`, `1.6`).
     5. `MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS`: omitted / `undefined` -> `LightStateSynchronizationInterval.DEFAULT` (`10 s`, silent); reader throws, non-string, blank/whitespace, fails strict base-10 integer (`/^-?\d+$/`), negative, or unsafe/overflow -> warns via `logger.warn(...)` and falls back to `10 s`; `'0'` -> `LightStateSynchronizationInterval.DISABLED` (`0 s`, disabling both initial startup and periodic sync) (`1.7`, `1.8`, `4.3`).

2. **Stateful Persistence Repository (`src/adapters/out/persistence/in-memory-panel-led-configuration.repository.ts`)** — **Requirements `1.1`–`1.8`, `2.1`, `2.2`, `3.6`, `3.7`, `4.1`–`4.3`**:
   - Per-instance in-memory Aggregate Root repository implementing `PanelLedConfigurationRepository`, initialized to `PanelLedConfiguration.defaultConfiguration()`, defensively reconstituting all five fields on `save(...)` and `get()`.

3. **MIDI Output & Self-Echo Adapters (`src/adapters/out/midi/`)**:
   - `InMemoryMidiSelfEchoRegistry` (`in-memory-midi-self-echo-registry.ts`) *(moved from `adapters/out/persistence/` to `adapters/out/midi/` as an ephemeral runtime MIDI echo registry)* — **Requirements `3.6`, `3.7`**:
     - Pure TypeScript class implementing `MidiSelfEchoRegistry` (and therefore `MidiEchoSuppressionPort`) with zero `@nestjs/*` imports and zero wall-clock `Date.now()`.
     - Stores `Map<string, number>` keyed by `` `${buttonId.value}:${velocity.value}` `` -> `expiresAt.getTime()` (bounded naturally by MIDI protocol space to at most `128 * 127` entries).
     - `recordOutboundSignal(signal, expiresAt)`: ignores `signal.velocity.value <= 0` or invalid `expiresAt` safely; keeps `Math.max(existing, expiresAtMs)` per key so overlapping sends never shorten an active suppression window.
     - `isSuppressedEcho(buttonId, velocity, observedAt)`: returns `false` on invalid `observedAt`; prunes strictly expired entries (`entryExpiresAtMs < observedAtMs`); returns `true` iff key is present and `observedAtMs <= entryExpiresAtMs`. **Retains the entry until `expiresAt`** (never deletes on first match) so multiple rapid loopback echoes from one LED update are **all** suppressed (`3.6`), while any input after `expiresAt` proceeds normally (`3.7`).
   - `MidiHardwareOutputAdapter` (`midi-hardware-output.adapter.ts`) — **Requirements `1.4`, `2.1`, `2.2`, `3.1`–`3.4`, `3.6`**:
     - Pure TypeScript class implementing `MidiOutputPort` using approved `midi` `^2.0.0` and `LoggerPort` (zero `@nestjs/*`, zero raw `console.*`).
     - Recognized OS software MIDI Loopback Device name patterns (case-insensitive substring match; confined to `adapters/out/midi/` ACL): `'iac driver'`, `'midi through'`, `'loopmidi'`, `'loopbe'`, `'virtual midi'`.
     - Options contract: `{ readonly midiOutputEnabled: boolean; readonly targetOutputDeviceFilter?: MidiOutputDeviceFilter; readonly portNamePrefix?: string }`.
     - Reusable `portProbe: midi.Output | undefined`: lazily instantiated once on first `enumerateOutputPorts()`, safely closed/cleared and recreated only if probing throws, and closed + cleared in `closePorts()`, eliminating per-message native RtMidi client churn (~7,200/hr allocations).
     - `connectTargetDevices(targetOutputDeviceFilter)`: updates filter and runs idempotent `initializePorts()` (closing prior handles first, enumerating OS ports via the reusable `portProbe`, selecting filter-matching ports or excluding recognized loopback ports when unfiltered, opening each matching port inside per-port `try/catch`, logging via `logger.info`/`logger.warn`/`logger.error`, and never throwing when zero ports match per `3.2`).
     - `hasConnectedTargetDevices()`: returns `this.connectedPorts.length > 0` (`3.3`, `3.6`).
     - `sendNoteOnIndicators(signals)`: safe no-op on empty `signals` or 0 connected ports (`3.3`, `4.6`); probes active OS output port names **once** per batch, closes and prunes stale disconnected ports once, and sends `[0x90, buttonId, velocity]` for every signal across all live connected ports with per-port and per-signal `try/catch` fault isolation (`2.1`, `2.2`, `3.1`, `3.4`, `4.2`, `4.8`).
     - `sendNoteOnIndicator(signal)`: delegates cleanly to `this.sendNoteOnIndicators([signal])`.
     - `closePorts()`: closes all connected handles and closes/clears `this.portProbe`, invoked on `OnModuleDestroy`.

4. **Shared In-Process Async Event Bus (`src/adapters/out/events/in-process-async-event-bus.adapter.ts`)**:
   - Generic event-type-keyed bus with a single `setImmediate` async dispatch boundary and `LoggerPort` error boundary; `SyncMidiPanelIndicatorAsyncHandler` subscribes via `eventBus.subscribe<LightToggledEvent>('LIGHT_TOGGLED', (event) => syncHandler.handle(event))`, `eventBus.subscribe<HoldToDimLightTurnedOnEvent>('HOLD_TO_DIM_LIGHT_TURNED_ON', (event) => syncHandler.handleHoldToDimTurnedOn(event))`, and `eventBus.subscribe<MappedLightStatesSynchronizedEvent>('MAPPED_LIGHT_STATES_SYNCHRONIZED', (event) => syncHandler.handleSynchronizedStates(event))`.

#### Modular Composition Root (`src/composition/` & thin `src/app.module.ts`)

Lives outside the 4 architectural layers (forbidden to be imported by `domain`, `ports`, `application`, or `adapters`):

1. `src/composition/tokens.ts`: Adds `MIDI_PANEL_FEEDBACK_GRAPH = Symbol('MIDI_PANEL_FEEDBACK_GRAPH')` alongside shared infrastructure tokens (`CLOCK_PORT`, `COMMAND_ID_GENERATOR_PORT`, `LOGGER_PORT`, `IN_PROCESS_ASYNC_EVENT_BUS`, `DOMAIN_EVENT_PUBLISHER`), `MIDI_ECHO_SUPPRESSION_PORT`, and `LIGHT_CONTROL_GRAPH` (zero unused per-port `ports/out` tokens).
2. `src/composition/env.helpers.ts`: Adds `resolveMidiOutputEnabled(configService: ConfigService): boolean` (honoring `MIDI_OUTPUT_ENABLED`, falling back to `MIDI_ENABLED`, defaulting to `true`).
3. `src/composition/midi-panel-feedback.wiring.ts`: Pure TypeScript factory `createMidiPanelFeedbackGraph(options)` (zero `@nestjs/*` imports) constructing and wiring `EnvPanelLedConfigAdapter`, `InMemoryPanelLedConfigurationRepository`, `InMemoryMidiSelfEchoRegistry`, `MidiHardwareOutputAdapter`, `LoadPanelLedConfigurationService`, `GetPanelLedConfigurationService`, and `SyncMidiPanelIndicatorAsyncHandler` (subscribed via `eventBus.subscribe<LightToggledEvent>('LIGHT_TOGGLED', (event) => syncHandler.handle(event))`, `eventBus.subscribe<HoldToDimLightTurnedOnEvent>('HOLD_TO_DIM_LIGHT_TURNED_ON', (event) => syncHandler.handleHoldToDimTurnedOn(event))`, and `eventBus.subscribe<MappedLightStatesSynchronizedEvent>('MAPPED_LIGHT_STATES_SYNCHRONIZED', (event) => syncHandler.handleSynchronizedStates(event))`). Returns `{ loadPanelLedConfigurationUseCase, getPanelLedConfigurationUseCase, midiEchoSuppressionPort, midiHardwareOutputAdapter, syncMidiPanelIndicatorAsyncHandler, closePorts() }` and is reused directly by both `MidiPanelFeedbackModule` and `test/support/wiring.ts`.
4. `src/composition/midi-panel-feedback.module.ts`: `@Module` (`MidiPanelFeedbackModule implements OnModuleDestroy`):
   - `imports: [SharedInfrastructureModule]` (zero imports of `LightControlModule` — zero circular module dependencies).
   - Provides `MIDI_PANEL_FEEDBACK_GRAPH` via `useFactory` with all 5 independent `ConfigService.get<string>(...)` readers (adding `readLightStateSyncIntervalSeconds: () => configService.get<string>('MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS')`) and `midiOutputEnabled: resolveMidiOutputEnabled(configService)`.
   - Exposes `LOAD_PANEL_LED_CONFIGURATION_USE_CASE`, `GET_PANEL_LED_CONFIGURATION_USE_CASE`, and `MIDI_ECHO_SUPPRESSION_PORT`, registers `MidiPanelFeedbackStartupAdapter`, closes MIDI output ports in `onModuleDestroy()`, and exports `[LOAD_PANEL_LED_CONFIGURATION_USE_CASE, GET_PANEL_LED_CONFIGURATION_USE_CASE, MIDI_ECHO_SUPPRESSION_PORT]`.
5. `src/app.module.ts`: Unchanged—imports `ConfigModule.forRoot({ isGlobal: true })`, `SharedInfrastructureModule`, `MidiPanelFeedbackModule`, and `LightControlModule.register({ imports: [MidiPanelFeedbackModule] })` with zero circular module imports (single singleton `MidiPanelFeedbackModule` shared across both capabilities).
- **Deterministic Startup & Shutdown Lifecycle**:
  1. **`OnModuleInit` (Phase 1)**: `MidiPanelFeedbackStartupAdapter.onModuleInit()` loads all 5 Panel LED Configuration settings, saves `PanelLedConfiguration`, and connects Target MIDI Output Devices; `LightControlStartupAdapter.onModuleInit()` loads `LightCatalog` and active Button Mappings.
  2. **`OnApplicationBootstrap` (Phase 2)**: `LightControlStartupAdapter.onApplicationBootstrap()` executes **sequentially**: strictly **first**, awaits `LightStateSynchronizationSchedulerAdapter.start()` (reading `LightStateSynchronizationInterval` via `GET_PANEL_LED_CONFIGURATION_USE_CASE` and, when `> 0 s`, running `INITIAL` baseline sync inside `try/catch` and starting the `PERIODIC` `setInterval` clamped to `MAX_INTERVAL_MS = 2_147_483_647`); strictly **after** `INITIAL` sync completes, awaits pending Toggle and Intensity command replay (guaranteeing `INITIAL` sync never clobbers a replayed toggle's `ActiveLight`, `lastKnownLightStates`, or MIDI LED state). `MidiHardwareInputAdapter.onApplicationBootstrap()` opens MIDI input ports.
  3. **`OnModuleDestroy`** *(triggered cleanly on `SIGTERM`/`SIGINT` via `app.enableShutdownHooks()` in `src/main.ts`)*: `LightStateSynchronizationSchedulerAdapter.onModuleDestroy()` clears the `setInterval` handle; `LightControlModule.onModuleDestroy()` clears active Hold-to-Dim timers (`HoldTimerPort.clearAll()`); `MidiHardwareInputAdapter.onModuleDestroy()` closes MIDI input ports; `MidiPanelFeedbackModule.onModuleDestroy()` closes MIDI output ports and the reusable `portProbe`.

Runtime environment variables (100% backward-compatible):
- `MIDI_PANEL_LED_ON_VELOCITY` (optional integer `0..127`, default `'127'`)
- `MIDI_PANEL_LED_OFF_VELOCITY` (optional integer `0..127`, default `'0'`)
- `MIDI_PANEL_OUTPUT_DEVICE_FILTER` (optional non-blank Target MIDI Output Device name substring filter; falls back to `MIDI_OUTPUT_PORT_NAME_PREFIX` if omitted; when both omitted/blank, connects to all non-loopback MIDI Output Devices)
- `MIDI_OUTPUT_PORT_NAME_PREFIX` (backward-compatible alias when `MIDI_PANEL_OUTPUT_DEVICE_FILTER` is unset)
- `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS` (optional non-negative integer in ms, default `'250'`; `'0'` disables self-echo suppression)
- `MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS` (optional non-negative integer in seconds, default `'10'`; `'0'` disables both initial startup and periodic Light State Synchronization)
- `MIDI_OUTPUT_ENABLED` (optional `'true'`/`'false'`, defaults to `MIDI_ENABLED` if set, otherwise `'true'`)

## Error Handling & Invariants

| Requirement | Condition | Domain Exception / Result | Runtime / Bus Effect |
| :--- | :--- | :--- | :--- |
| 1.1 | Startup loads valid `MIDI_PANEL_LED_ON_VELOCITY` (`0..127`, default `127`) and `MIDI_PANEL_LED_OFF_VELOCITY` (`0..127`, default `0`) | `PanelLedConfiguration` created and persisted via `PanelLedConfigurationRepository` | Startup succeeds normally |
| 1.2 | `MIDI_PANEL_LED_ON_VELOCITY` is missing, unreadable, blank, non-integer, `< 0`, or `> 127` at startup | `InvalidIndicatorVelocityError` caught internally by `EnvPanelLedConfigAdapter`; falls back to `IndicatorVelocity.DEFAULT_ON` (`127`) | Warning logged via `LoggerPort` (when invalid/unreadable); startup continues; all other valid settings preserved untouched |
| 1.3 | `MIDI_PANEL_LED_OFF_VELOCITY` is missing, unreadable, blank, non-integer, `< 0`, or `> 127` at startup | `InvalidIndicatorVelocityError` caught internally by `EnvPanelLedConfigAdapter`; falls back to `IndicatorVelocity.DEFAULT_OFF` (`0`) | Warning logged via `LoggerPort` (when invalid/unreadable); startup continues; all other valid settings preserved untouched |
| 1.4 | Target MIDI Output Device filter is non-blank vs missing, unreadable, or blank at startup | Valid trimmed value wrapped in `MidiOutputDeviceFilter`; missing/unreadable/blank falls back to `undefined` (`InvalidMidiOutputDeviceFilterError` never escapes startup) | Non-blank filter selects matching connected devices only (case-insensitive substring); `undefined` selects all connected non-loopback devices; warning logged via `LoggerPort` on unreadable; other valid settings preserved untouched |
| 1.5 | Startup loads valid `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS` (non-negative integer, default `250 ms`, `0 ms` disables) | `SelfEchoSuppressionWindow` stored on `PanelLedConfiguration` | Startup succeeds; `0 ms` disables self-echo recording/suppression |
| 1.6 | `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS` is missing, unreadable, blank, non-integer, or negative at startup | `InvalidSelfEchoSuppressionWindowError` caught internally by `EnvPanelLedConfigAdapter`; falls back to `SelfEchoSuppressionWindow.DEFAULT` (`250 ms`) | Warning logged via `LoggerPort` (when invalid/unreadable); startup continues; all other valid settings preserved untouched |
| 2.1 | Completed `ToggleLightCommand` switches a mapped Hue Light to `ON` OR Hold-to-Dim ramp switches an `OFF` Dimmable Light to `ON` | `LightToggledEvent` or `HoldToDimLightTurnedOnEvent` -> `PanelLedConfiguration.resolveVelocityForLightState(ON)` -> `NoteOnIndicatorSignal(buttonId, ledOnVelocity)` | Delivers `[0x90, buttonId, ledOnVelocity]` to every connected Target MIDI Output Device (recording self-echo before delivery); logs via `LoggerPort` |
| 2.2 | Completed `ToggleLightCommand` switches a mapped Hue Light to `OFF` (MIDI Input or remote) | `LightToggledEvent` -> `PanelLedConfiguration.resolveVelocityForLightState(OFF)` -> `NoteOnIndicatorSignal(buttonId, ledOffVelocity)` | Delivers `[0x90, buttonId, ledOffVelocity]` to every connected Target MIDI Output Device; logs `CommandId` via `LoggerPort` |
| 2.3 | `ToggleLightCommand` fails during execution (Hue Bridge `GET`/`PUT` failure or unmapped button on replay) | `ToggleLightCommandAsyncHandler` marks command `FAILED` and emits `ToggleLightCommandFailedEvent` (no `LightToggledEvent`) | `SyncMidiPanelIndicatorAsyncHandler` is never triggered; zero Note On Indicator Signals emitted and zero echo entries recorded |
| 2.4 | Incoming MIDI Input or remote `ToggleLightCommand` is rejected or ignored without changing Light State | `IGNORED_*` result or `400`/`404` intake error in Light Control (no `LightToggledEvent`) | `SyncMidiPanelIndicatorAsyncHandler` is never triggered; zero Note On Indicator Signals emitted |
| 3.1 | Button Indicator Light update triggered for a mapped Button Identifier and Indicator Velocity | `NoteOnIndicatorSignal` delivered to every connected Target MIDI Output Device | Excludes recognized MIDI Loopback Devices when no filter is configured; targets only matching devices when filter is configured |
| 3.2 | Zero Target MIDI Output Devices connected (or OS MIDI enumeration fails) at startup | `MidiHardwareOutputAdapter.connectTargetDevices(...)` leaves `connectedPorts` empty | Warning/error logged via `LoggerPort`; application starts cleanly; Light Control operates unimpaired |
| 3.3 | Button Indicator Light update triggered while zero Target MIDI Output Devices are connected | `hasConnectedTargetDevices()` is `false` (no self-echo recorded); `sendNoteOnIndicator(...)` safely returns as a no-op | No crash or error; Hue Light state and `ToggleLightCommand` `PROCESSED` status remain unaffected |
| 3.4 | Delivering a Note On Indicator Signal to one connected Target MIDI Output Device fails (native send throw or port disconnected from OS port snapshot) | Per-port failure isolated in `MidiHardwareOutputAdapter` (error logged via `LoggerPort`; stale disconnected handle closed and pruned); outer error boundary in `SyncMidiPanelIndicatorAsyncHandler` | Delivery to all remaining connected Target MIDI Output Devices proceeds; subsequent updates continue working; Hue Light state and `ToggleLightCommand` `PROCESSED` status remain unaffected and unreverted |
| 3.5 | Duplicate or concurrent `LightToggledEvent` dispatched for the same `CommandId`, or unexpected failure inside feedback handler | Idempotent no-op via `inFlightCommandIds` + bounded `processedCommandIds` in `SyncMidiPanelIndicatorAsyncHandler`; fault-isolated error boundaries logging `CommandId` via `LoggerPort` | At most one Note On Indicator Signal delivered per connected Target MIDI Output Device per `CommandId`; Toggle Light Command processing is never disrupted |
| 3.6 | Outbound Note On Indicator Signal with velocity `> 0` delivered to `>= 1` connected Target MIDI Output Devices, followed by matching `(buttonId, velocity)` Note On Message on MIDI Input within `SelfEchoSuppressionWindow` | `ReceiveMidiInputService` checks `MidiEchoSuppressionPort` before routing/Hold-to-Dim and returns `{ outcome: 'IGNORED_SELF_ECHO', buttonId }` | Self-echo suppressed without accepting Toggle/Intensity commands, without starting Hold-to-Dim press tracking or a Light Intensity Ramp, and without calling the Hue Bridge |
| 3.7 | Incoming Note On Message has a different `ButtonId`, non-matching `velocity`, arrives after `SelfEchoSuppressionWindow` elapses, or `SelfEchoSuppressionWindow` is `0 ms` | `MidiEchoSuppressionPort.isSuppressedEcho(...)` returns `false` | Normal MIDI Input handling proceeds immediately without delay or interference |
| 1.7 | Startup loads valid `MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS` (non-negative integer in seconds, default `10 s`, `0 s` disables) | `LightStateSynchronizationInterval` stored on `PanelLedConfiguration` | `> 0 s` runs initial startup sync + periodic timer; `0 s` disables both |
| 1.8 | `MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS` is missing, unreadable, blank, non-integer, negative, or overflow at startup | `InvalidLightStateSynchronizationIntervalError` caught internally by `EnvPanelLedConfigAdapter`; falls back to `LightStateSynchronizationInterval.DEFAULT` (`10 s`) | Warning logged via `LoggerPort` (when invalid/unreadable); startup continues; all other 4 valid settings preserved untouched |
| 4.1 | System starts with `LightStateSynchronizationInterval > 0 s` | `LightControlStartupAdapter.onApplicationBootstrap()` awaits `LightStateSynchronizationSchedulerAdapter.start()` (`INITIAL` sync + `PERIODIC` `setInterval` clamped to `MAX_INTERVAL_MS = 2_147_483_647`) strictly before pending-command replay | Runs after `OnModuleInit` config load and strictly before pending replay; `clearInterval` on `OnModuleDestroy` |
| 4.2 | Sync cycle queries Hue Bridge Light State + Light Reachability to determine Observed Light State of active mapped Hue Lights | `MappedLightStatesSynchronizedEvent` (carrying resolved Observed Light States) -> `SyncMidiPanelIndicatorAsyncHandler.handleSynchronizedStates(...)` resolves LED On/Off Velocity per active mapped button | Delivers `[0x90, buttonId, velocity]` on every cycle even when unchanged; records positive-velocity signals for Self-Echo Suppression; intensity buttons remain unlit |
| 4.3 | `LightStateSynchronizationInterval` is `0 s` | `interval.isEnabled()` is `false` | Zero sync Hue Bridge queries, zero sync timers, zero sync signals; indicators update solely on completed Toggle Light Commands and Hold-to-Dim `OFF -> ON` turn-ons |
| 4.4 | Interval elapses while a sync cycle is already in progress | `SynchronizeMappedLightStatesService` returns `{ outcome: 'SKIPPED_IN_PROGRESS' }` | Overlapping trigger skipped cleanly; zero concurrent sync cycles |
| 4.5 | Zero active Button Mappings exist during a sync cycle | `SynchronizeMappedLightStatesService` short-circuits with empty observations | Zero Hue Bridge queries, zero MIDI signals, startup & future cycles unaffected |
| 4.6 | Zero Target MIDI Output Devices connected during a sync cycle | `hasConnectedTargetDevices()` is `false` in `handleSynchronizedStates(...)` | Safely omits MIDI delivery & echo recording while `SynchronizeMappedLightStatesService` still runs full Observed Light State + Light Reachability determination so `light-control` `6.4`–`6.6` Active Light tracking (including unreachable->`OFF` and reconnected->Active Light) stays unimpaired |
| 4.7 | Hue Bridge query fails for one or more mapped lights during sync | Failed `lightId`s isolated in `SynchronizeMappedLightStatesService` (`failedLightIds`, omitted from `MappedLightStatesSynchronizedEvent`) | Zero MIDI signals emitted for failed lights; remaining mapped lights proceed; startup, commands & future cycles unaffected |
| 4.8 | MIDI output delivery fails for a device or button during sync | Per-port & per-signal isolation in `MidiHardwareOutputAdapter.sendNoteOnIndicators(...)` + per-observation `try/catch` in `handleSynchronizedStates(...)` | Remaining devices, remaining buttons, future cycles & Light Control commands remain unaffected |
| 4.9 | Sync retrieves Light Reachability for a mapped Hue Light (`REACHABLE` vs `UNREACHABLE`) | `HueLightStateReading.resolveObservedLightState()` resolves `UNREACHABLE -> OFF` (even if `on.on === true`), `REACHABLE + ON -> ON`, `REACHABLE + OFF -> OFF`; published in `MappedLightStatesSynchronizedEvent` | Delivers `[0x90, buttonId, ledOffVelocity]` for unreachable or reachable+`OFF` lights and `[0x90, buttonId, ledOnVelocity]` only for reachable+`ON` lights |
| 4.10 | Hue Bridge bulk Light Reachability retrieval fails or reachability is absent for a mapped Hue Light during sync | `HueBridgeHttpAdapter` logs **one** warning per cycle via `LoggerPort.warn` on bulk connectivity failure (or a per-light warning when bulk succeeded and `owner.rid`/connectivity record is absent), assigns `LightReachability.UNKNOWN`, and `resolveObservedLightState()` falls back to reported `on.on` | Delivers LED On/Off Velocity from reported `on.on` without failing startup, failing the cycle, impairing `4.7` per-light HTTP failure isolation, or disrupting future cycles or Light Control |

## Testing Strategy

- **Modular Test Support (`test/support/`)**:
  - `test/support/polling.ts`: Shared `waitForCondition` / `WaitForConditionOptions` (sole authorized `setTimeout` polling primitive; zero `setTimeout` directly inside `*.spec.ts`).
  - `test/support/midi-virtual-device-stub.ts`: Real OS-level virtual MIDI receiver stub (`new midi.Input().openVirtualPort(portName)`) importing `waitForCondition` from `./polling`, supporting both prefix-based virtual devices (`createWithPrefix`) and explicit custom-named virtual devices (`MidiVirtualDeviceStub.create('IAC Driver ...')`, `'Midi Through ...'`, `'Launchpad Mini MK3 LPMiniMK3 MIDI ...'`) to exercise real OS loopback exclusion and substring/case-insensitive filter matching over real OS MIDI transport with zero mocks.
  - `test/support/wiring.ts`: Extended `MidiPanelFeedbackTestHarness` exposes `getPanelLedConfigurationUseCase`, `synchronizeMappedLightStatesUseCase`, and `recordedWarnings` / `clearRecordedWarnings()` via a real `ConsoleLoggerAdapter`-forwarding `LoggerPort` observer (zero duplicated wiring, zero `jest.spyOn`, zero code mocking).
- **Inbound Boundary Tests (Default)** *(capability-scoped under `test/ports/in/midi-panel-feedback/` with distinct basenames; invoke `ports/in` exclusively; zero direct domain behavior calls; zero `jest.mock`/`jest.spyOn`/`jest.fn`)*:
  - `test/ports/in/midi-panel-feedback/load-panel-led-configuration.use-case.spec.ts` (**EARS `1.1`–`1.8`**): Extends `1.1`–`1.6` with `1.7`–`1.8` (omitted -> `10 s`, custom positive & `'0'` disabled, independent fallback on unreadable/blank/decimal/non-numeric/hex/scientific/negative/overflow preserving the other 4 settings).
  - `test/ports/in/midi-panel-feedback/get-panel-led-configuration.use-case.spec.ts` (**EARS `1.7`, `1.8`, `4.1`, `4.3`**; required 1-to-1 by `testing-conventions.spec.ts`): Verifies default 5-field snapshot before load and persisted 5-field snapshot after `LoadPanelLedConfigurationUseCase.execute()`.
  - `test/ports/in/midi-panel-feedback/sync-midi-panel-indicator.spec.ts` (**EARS `1.4`, `2.1`–`2.4`, `3.1`–`3.7`, `4.2`, `4.3`, `4.5`–`4.10`**): Verifies toggle/Hold-to-Dim/filter/echo/sync & Light Reachability over real virtual MIDI devices (Hold-to-Dim `OFF -> ON` LED update `2.1`/`4.3`, self-echo preventing Hold-to-Dim press/ramp start `3.6`, `MidiPanelFeedbackTestHarness` calling `clearHoldTimers()` on `dispose()`). **Impacted existing tests (`light-control` `10.3`)**: tests calling `receiveMidiInputUseCase` on dimmable `hue-light-1` (button `64`) update from press-only to short-press + release before `HoldThreshold`.
- **Complex Pure Domain Unit Tests**: `None`. All domain rules (`0..127` velocity, non-blank filter, non-negative ms/s validation & expiration, exhaustive `LightState` lookup) are verified through inbound-boundary tests.
- **Real `AppModule` Lifecycle, Periodic Sync & Existing Test Compatibility**:
  - Because production default `MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS` is `10 s` (`1.7`, `4.1`), booting `AppModule` with the env var unset runs initial startup 2-request bulk sync (`GET /clip/v2/resource/zigbee_connectivity` + `GET /clip/v2/resource/light`) and sends initial indicator signals on `OnApplicationBootstrap`:
    1. `test/adapters/in/rest/light-control.controller.spec.ts`: Sets `MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS='0'` in `bootApplication()` (`4.3`) for REST-only determinism, and asserts `4` `startupCalls` on enabled `INITIAL` sync + pending replay.
    2. `test/adapters/in/lifecycle/midi-panel-feedback-startup.adapter.spec.ts`: Existing suites use non-dimmable lights (unaffected by `10.3`); extended with real-`AppModule` Hold-to-Dim tests verifying `2.1`/`4.3` (`OFF -> ON` LED update with sync interval `'0'`), `3.6` (self-echo does not start Hold-to-Dim press/ramp), and leak-free `app.close()` teardown while a Hold-to-Dim timer is pending.
- **HTTP APIs (`adapters.in.rest`)**: No new HTTP endpoints or OpenAPI changes (`src/api/midi-server-api.yaml` and `docs/api-examples.md` remain unchanged).
- **Real Wiring & External Systems**:
  - **Standard infrastructure**: `None` (local JSON files in per-test temp directories; in-memory `PanelLedConfigurationRepository` and `InMemoryMidiSelfEchoRegistry`).
  - **External HTTP APIs**: Existing wire-level `HueBridgeHttpStub` (`test/support/hue-bridge-http-stub.ts`).
  - **External MIDI Output Transport**: Real OS virtual MIDI devices via `test/support/midi-virtual-device-stub.ts` exercised through real `MidiHardwareOutputAdapter`.
- **Whole-Repository Architecture Enforcement (`test/architecture/`)**:
  - `test/architecture/hexagonal-dependencies.spec.ts` and `test/architecture/testing-conventions.spec.ts` enforce every invariant unconditionally across the entire repository (zero interim allowlists):
    1. Zero flat catch-all files under `src/domain/model/`, `src/domain/services/`, `src/ports/in/`, `src/ports/out/`, or `src/application/`.
    2. Strict sibling capability isolation: `midi-panel-feedback/` never imports `light-control/`, `light-control/` never imports `midi-panel-feedback/`, and `shared/` never imports any capability module.
    3. Zero `Symbol(...)`, `Symbol.for(...)`, or `unique symbol` anywhere in `src/ports/out/**`.
    4. Strict `adapters/out` technical-role placement: zero `*ConfigAdapter` or `*Registry` files in `src/adapters/out/persistence/**`.
    5. Zero raw `console.*` in `src/application/**` or `src/adapters/out/**` outside `src/adapters/out/system/console-logger.adapter.ts`.
    6. Zero duplicate test basenames across `test/ports/in/**` and `test/adapters/in/**`, strict 1-to-1 `src/ports/in/<capability>/<file>.ts` -> `test/ports/in/<capability>/<file-without-.ts>.spec.ts` mapping (covering `get-panel-led-configuration.use-case.spec.ts` and `synchronize-mapped-light-states.use-case.spec.ts`), and `FORBIDDEN_DOMAIN_BEHAVIOR_METHODS` covering `'resolveVelocityForLightState'`, `'matchesDeviceName'`, `'isEnabled'`, `'computeExpiration'`, `'recordSynchronizedLightStates'`, and `'resolveObservedLightState'`.

## Scoped Change Plan & Cross-Capability Coordination

This incremental Periodic Light State Synchronization update builds cleanly on the existing `shared/` + `<capability>/` DDD layout, technical-role `adapters/out`, and modular `src/composition/` root with zero file deletions and zero interim allowlists:

1. **5th configuration setting (`midi-panel-feedback/`)**: Add `LightStateSynchronizationInterval` VO (`0` disabled, default `10 s`) and `InvalidLightStateSynchronizationIntervalError`; extend `PanelLedConfiguration`, `PanelLedConfigurationPort`, `EnvPanelLedConfigAdapter` (5th independent reader), `InMemoryPanelLedConfigurationRepository`, and `LoadPanelLedConfigurationService`.
2. **Read-only configuration query & sync event handling**: Add `GetPanelLedConfigurationUseCase` (`src/ports/in/midi-panel-feedback/`) + `GetPanelLedConfigurationService` (`src/application/midi-panel-feedback/`); extend `SyncMidiPanelIndicatorAsyncHandler` with `handleSynchronizedStates(...)` sharing `deliverIndicatorSignal(...)` (re-checking `hasConnectedTargetDevices()` per observation before self-echo registration); wire both `'LIGHT_TOGGLED'` and `'MAPPED_LIGHT_STATES_SYNCHRONIZED'` subscriptions and export `GET_PANEL_LED_CONFIGURATION_USE_CASE` in `src/composition/midi-panel-feedback.{wiring,module}.ts`.
3. **Cross-capability coordination with `light-control/`**: `light-control/` owns `SynchronizeMappedLightStatesUseCase`, `ActiveLightRepository.update(...)`, per-light `lightToggleRevisions` staleness filtering, and sequential `LightControlStartupAdapter.onApplicationBootstrap()` -> `LightStateSynchronizationSchedulerAdapter.start()` (`MAX_INTERVAL_MS = 2_147_483_647`) before pending-command replay. Both capabilities communicate strictly through `shared/` (`MappedLightStatesSynchronizedEvent`, `LightStateSynchronizationPhase`, `MappedLightStateObservation`) and `GET_PANEL_LED_CONFIGURATION_USE_CASE` with zero circular imports.
4. **Light Reachability & Observed Light State (`4.2`, `4.9`, `4.10`)**: Handled entirely upstream in `light-control/` and `src/adapters/out/hue/` before publishing `MappedLightStatesSynchronizedEvent`, requiring zero production file changes in `midi-panel-feedback/` while preserving 100% cross-capability decoupling.
5. **Native MIDI Probe Reuse & Batch Delivery Hardening**: Extend `MidiOutputPort` with `sendNoteOnIndicators(signals)`; reuse a lazy `portProbe: midi.Output | undefined` (recreated only on error, closed in `closePorts()`) and probe OS output ports once per batch in `MidiHardwareOutputAdapter` (`sendNoteOnIndicator` delegates to `sendNoteOnIndicators([signal])`); update `SyncMidiPanelIndicatorAsyncHandler.handleSynchronizedStates(...)` to build all signals, guard & record positive-velocity self-echo entries inside per-observation `try/catch`, and send in one `sendNoteOnIndicators(signals)` call.
6. **Tests**: Update `sync-midi-panel-indicator.spec.ts` and `midi-panel-feedback-startup.adapter.spec.ts` to use bulk `/clip/v2/resource/light` stub controls and verify batch MIDI indicator delivery, reusable probe teardown, and `4.1`–`4.10` end-to-end.
7. **Direct Hold-to-Dim Cross-Capability Sync (`2.1`, `3.6`, `4.3`)**: Subscribe `SyncMidiPanelIndicatorAsyncHandler.handleHoldToDimTurnedOn(...)` to `HoldToDimLightTurnedOnEvent` (`domain/model/shared/`) in `src/composition/midi-panel-feedback.wiring.ts` with zero imports from `light-control/`; update `MidiPanelFeedbackTestHarness` (`rawHoldThresholdMs` + `clearHoldTimers()` on `dispose()`), update impacted dimmable press-only calls in `sync-midi-panel-indicator.spec.ts`, and add Hold-to-Dim feedback/echo/teardown tests.

## Build & Compatibility Notes

- **Approved EARS Sync**: Covers all approved EARS criteria in `.kiro/specs/midi-panel-feedback/requirements.md` (`1.1`–`1.8`, `2.1`–`2.4`, `3.1`–`3.7`, `4.1`–`4.10`) with **zero file deletions**, zero circular module imports, and zero EARS changes.
- **Zero OpenAPI / REST Changes**: `src/api/midi-server-api.yaml`, `generated/openapi/midi-server-api.d.ts`, `scripts/generate-openapi-types.mjs`, and `docs/api-examples.md` remain completely unchanged.
- **Zero New Dependencies & User-Approved Hardening Files**: Adds zero new npm dependencies; container (`Dockerfile`, `.dockerignore`) and `package.json` / `project.md` operational hardening updates are coordinated in `.kiro/specs/light-control/design.md` per explicit user approval.
- **Toggle Handler Decoupling**: `ToggleLightCommandAsyncHandler` remains 100% decoupled from `midi-panel-feedback` (communicates strictly via `LightToggledEvent`).
- **Backward Compatibility**: `MIDI_OUTPUT_PORT_NAME_PREFIX` remains supported as a fallback when `MIDI_PANEL_OUTPUT_DEVICE_FILTER` is unset.
