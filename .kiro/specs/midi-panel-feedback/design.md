# Design Document: MIDI Panel Feedback

## Overview

The MIDI Panel Feedback capability automatically synchronizes physical Button Indicator Lights on connected Target MIDI Output Devices whenever a Hue Light is toggled `ON` or `OFF` by a completed Toggle Light Command from the Light Control capability, while excluding recognized MIDI Loopback Devices by default and suppressing self-generated MIDI echoes. It fits strictly into the cycle-free, 4-layer Hexagonal + Domain-Driven Design (DDD) architecture under `src/`, organized into cohesive DDD module subpackages (`shared/` + `midi-panel-feedback/`) across `domain`, `ports`, and `application`, technical-role subpackages in `adapters/out`, and a modular composition root under `src/composition/` imported by a thin `src/app.module.ts`.

It preserves 100% of the approved EARS criteria in `.kiro/specs/midi-panel-feedback/requirements.md` (`1.1`–`1.6`, `2.1`–`2.4`, `3.1`–`3.7`) while enforcing:
- **Strict subdomain & event-driven decoupling**: `midi-panel-feedback/` has **zero imports from `light-control/`**. It interacts strictly via `shared/` primitives (`ButtonId`, `LightState`, `MidiVelocity`, `CommandId`, `DomainError`, `LightToggledEvent`, `ClockPort`, `LoggerPort`, `MidiEchoSuppressionPort`), reacting exclusively to `LightToggledEvent` published on `InProcessAsyncEventBusAdapter` (`ToggleLightCommandAsyncHandler` requires **zero modifications**).
- **Strict scope**: Excludes startup Hue Bridge synchronization, new HTTP/REST or OpenAPI endpoints (`src/api/midi-server-api.yaml` and `docs/api-examples.md` remain unchanged), Active Light visual differentiation, and intensity button indicators.
- **Pure, framework-free core**: Zero `@nestjs/*`, zero third-party I/O libraries, zero decorators, zero logging, and zero `Date.now()` / wall-clock `new Date()` / `randomUUID()` / `process.env` calls in `domain`; zero `@nestjs/*` or decorators in `ports` and `application`; DI `Symbol` tokens exported from `ports/in` only (`ports/out` remains pure interfaces with zero `Symbol` exports; internal wiring `Symbol`s live in `src/composition/tokens.ts`).
- **Technical-role grouping, structured logging & generic async event bus**: `EnvPanelLedConfigAdapter` lives in `adapters/out/config/`, `InMemoryMidiSelfEchoRegistry` and `MidiHardwareOutputAdapter` live in `adapters/out/midi/`, and `InMemoryPanelLedConfigurationRepository` stays in `adapters/out/persistence/`; `LoggerPort` (`ports/out/shared/`) replaces all raw `console.*` calls across `SyncMidiPanelIndicatorAsyncHandler`, `EnvPanelLedConfigAdapter`, and `MidiHardwareOutputAdapter`; `SyncMidiPanelIndicatorAsyncHandler` subscribes via generic `InProcessAsyncEventBusAdapter.subscribe<LightToggledEvent>('LIGHT_TOGGLED', ...)` with a single `setImmediate` async dispatch boundary.
- **Independent 4-field startup configuration with safe defaults**: Loads `MIDI_PANEL_LED_ON_VELOCITY` (default `127`), `MIDI_PANEL_LED_OFF_VELOCITY` (default `0`), optional Target MIDI Output Device name filter (`MIDI_PANEL_OUTPUT_DEVICE_FILTER`, falling back to `MIDI_OUTPUT_PORT_NAME_PREFIX` for backward compatibility; default omitted -> exclude recognized MIDI Loopback Devices), and `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS` (default `250 ms`; `0 ms` disables) independently so a missing, unreadable, blank, or invalid value on any single field never fails startup or overrides other valid settings (`1.1`–`1.6`).
- **Target MIDI Output Device selection & default loopback exclusion**: Connects strictly to Target MIDI Output Devices selected deterministically right after `PanelLedConfiguration` is loaded (`1.4`, `3.1`)—using case-insensitive substring matching when a non-blank filter is configured, or excluding recognized OS MIDI Loopback Devices (`iac driver`, `midi through`, `loopmidi`, `loopbe`, `virtual midi`) when no filter is configured—while isolating zero connected devices (`3.2`, `3.3`), per-device delivery failures (`3.4`), and duplicate/concurrent `CommandId` events (`3.5`).
- **Zero-race self-echo suppression**: Records positive-velocity outbound Note On Indicator Signals in `MidiSelfEchoRegistry` **before** calling `MidiOutputPort.sendNoteOnIndicator(...)` whenever at least one Target MIDI Output Device is connected and `SelfEchoSuppressionWindow` is enabled (`> 0 ms`), retains each `(buttonId, velocity) -> expiresAt` entry until expiration so multiple rapid loopback echoes are all suppressed, and exposes the read side to Light Control solely through the shared `MidiEchoSuppressionPort` token (`3.6`, `3.7`).
- **Modular composition root & zero-mock real-transport testing**: Wires the capability via pure-TS `src/composition/midi-panel-feedback.wiring.ts` (reused by both `MidiPanelFeedbackModule` and `test/support/wiring.ts`) and NestJS `src/composition/midi-panel-feedback.module.ts`, keeping `src/app.module.ts` thin and cycle-free; tests reuse the approved `midi` `^2.0.0` package via `test/support/midi-virtual-device-stub.ts` with zero `jest.mock`/`jest.spyOn`/`jest.fn`, zero fixed sleeps, distinct test basenames, and unconditional repository-wide architecture enforcement.

## Architecture & Layer Mapping

```text
src/
├── domain/
│   ├── model/
│   │   ├── shared/                                  # Reused shared primitives: ButtonId, LightState, MidiVelocity, CommandId, DomainError, LightToggledEvent
│   │   └── midi-panel-feedback/                     # Cohesive MIDI Panel Feedback domain subpackage (zero imports from light-control/)
│   │       ├── indicator-velocity.vo.ts             # IndicatorVelocity VO (0..127, DEFAULT_ON=127, DEFAULT_OFF=0)
│   │       ├── midi-output-device-filter.vo.ts      # MidiOutputDeviceFilter VO (trimmed non-empty filter, matchesDeviceName)
│   │       ├── self-echo-suppression-window.vo.ts   # SelfEchoSuppressionWindow VO (integer >= 0 ms, DEFAULT=250, isEnabled, computeExpiration)
│   │       ├── note-on-indicator-signal.vo.ts       # NoteOnIndicatorSignal VO (ButtonId + IndicatorVelocity)
│   │       ├── panel-led-configuration.aggregate.ts # PanelLedConfiguration AR (4 settings + resolveVelocityForLightState)
│   │       └── errors.ts                            # Capability domain errors extending DomainError from ../shared/errors
│   └── services/                                    # No midi-panel-feedback domain services required
├── ports/
│   ├── in/
│   │   └── midi-panel-feedback/
│   │       └── load-panel-led-configuration.use-case.ts # LoadPanelLedConfigurationUseCase + LoadedPanelLedConfiguration + exported DI Symbol
│   └── out/
│       ├── shared/                                  # Reused pure interfaces: ClockPort, LoggerPort, MidiEchoSuppressionPort
│       └── midi-panel-feedback/                     # Pure interfaces ONLY (ZERO DI Symbol exports)
│           ├── panel-led-configuration.port.ts      # PanelLedConfigurationPort + PanelLedConfigurationSettings
│           ├── panel-led-configuration.repository.ts # PanelLedConfigurationRepository (AR repository)
│           ├── midi-output.port.ts                  # MidiOutputPort (connectTargetDevices, hasConnectedTargetDevices, sendNoteOnIndicator)
│           └── midi-self-echo-registry.port.ts      # MidiSelfEchoRegistry extends MidiEchoSuppressionPort (+ recordOutboundSignal)
├── application/
│   └── midi-panel-feedback/
│       ├── load-panel-led-configuration.service.ts  # 1-to-1 implementation of LoadPanelLedConfigurationUseCase
│       └── sync-midi-panel-indicator.async-handler.ts # Dedicated LightToggledEvent async handler (no ports/in; uses LoggerPort)
├── adapters/
│   ├── in/
│   │   └── lifecycle/
│   │       └── midi-panel-feedback-startup.adapter.ts # OnModuleInit driving adapter calling LOAD_PANEL_LED_CONFIGURATION_USE_CASE
│   └── out/
│       ├── config/
│       │   └── env-panel-led-config.adapter.ts      # 4 independent per-field readers with safe fallbacks & LoggerPort (moved from persistence/)
│       ├── persistence/
│       │   └── in-memory-panel-led-configuration.repository.ts # Stateful PanelLedConfiguration AR repository
│       ├── events/
│       │   └── in-process-async-event-bus.adapter.ts # Shared generic event bus (subscribe('LIGHT_TOGGLED', ...), single setImmediate boundary)
│       └── midi/
│           ├── in-memory-midi-self-echo-registry.ts # Ephemeral runtime MIDI self-echo registry (moved from persistence/)
│           └── midi-hardware-output.adapter.ts      # Target MIDI Output Device filtering, default loopback exclusion & LoggerPort
├── composition/                                     # Modular composition root (outside the 4 layers)
│   ├── tokens.ts                                    # Adds MIDI_PANEL_FEEDBACK_GRAPH alongside shared tokens & MIDI_ECHO_SUPPRESSION_PORT
│   ├── env.helpers.ts                               # Adds resolveMidiOutputEnabled(configService)
│   ├── shared-infrastructure.module.ts              # Shared NestJS module exporting Clock, Logger, EventBus
│   ├── midi-panel-feedback.wiring.ts                # Pure-TS factory createMidiPanelFeedbackGraph(...) shared by NestJS module & test/support/wiring.ts
│   └── midi-panel-feedback.module.ts                # NestJS module importing SharedInfrastructureModule, exporting LOAD_PANEL_LED_CONFIGURATION_USE_CASE & MIDI_ECHO_SUPPRESSION_PORT, closing ports on OnModuleDestroy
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
  - `NoteOnIndicatorSignal` (`note-on-indicator-signal.vo.ts`): Immutable VO pairing `buttonId: ButtonId` (from `../shared/button-id.vo`) and `velocity: IndicatorVelocity` (`2.1`, `2.2`, `3.1`, `3.4`, `3.6`).

- **Aggregate Roots & Entities**:
  - `PanelLedConfiguration` (`panel-led-configuration.aggregate.ts`) — **Aggregate Root**: Owns all four startup Panel LED Configuration settings (`1.1`–`1.6`, `2.1`, `2.2`, `3.1`, `3.6`, `3.7`):
    - Read-only getters:
      - `ledOnVelocity: IndicatorVelocity`
      - `ledOffVelocity: IndicatorVelocity`
      - `targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined` (`undefined` when omitted/blank/unreadable -> default loopback exclusion)
      - `selfEchoSuppressionWindow: SelfEchoSuppressionWindow` (defaults to `SelfEchoSuppressionWindow.defaultWindow()` = `250 ms`)
    - Factories:
      - `static create(ledOnVelocity, ledOffVelocity, targetOutputDeviceFilter?, selfEchoSuppressionWindow = SelfEchoSuppressionWindow.defaultWindow()): PanelLedConfiguration`
      - `static reconstitute(ledOnVelocity, ledOffVelocity, targetOutputDeviceFilter?, selfEchoSuppressionWindow = SelfEchoSuppressionWindow.defaultWindow()): PanelLedConfiguration`
      - `static defaultConfiguration(): PanelLedConfiguration` returning `(DEFAULT_ON, DEFAULT_OFF, undefined, DEFAULT)`.
    - `resolveVelocityForLightState(lightState: LightState): IndicatorVelocity`: exhaustive `switch (lightState.value)` with `never` check (`ON -> ledOnVelocity`, `OFF -> ledOffVelocity`) (`2.1`, `2.2`).
    - `equals(other: PanelLedConfiguration): boolean`: structural equality across all four fields.

- **Domain Exceptions (`src/domain/model/midi-panel-feedback/errors.ts`)** *(all extending `DomainError` from `../shared/errors`)*:
  - `InvalidIndicatorVelocityError` (`errorCode = 'INVALID_INDICATOR_VELOCITY'`) (`1.1`–`1.3`)
  - `InvalidMidiOutputDeviceFilterError` (`errorCode = 'INVALID_MIDI_OUTPUT_DEVICE_FILTER'`) (`1.4`)
  - `InvalidSelfEchoSuppressionWindowError` (`errorCode = 'INVALID_SELF_ECHO_SUPPRESSION_WINDOW'`) (`1.5`, `1.6`)

#### Domain Services (`src/domain/services/`)

- `None`. Velocity resolution belongs on `PanelLedConfiguration`, filter matching on `MidiOutputDeviceFilter`, and window expiration calculation on `SelfEchoSuppressionWindow`; OS-specific loopback port name recognition (`iac driver`, `midi through`, `loopmidi`, `loopbe`, `virtual midi`) is an infrastructure ACL concern confined to `MidiHardwareOutputAdapter`.

### Ports (`src/ports/`)

`ports/in` and `ports/out` depend strictly on `domain/model` + TypeScript stdlib, remain mutually independent, expose typed domain VOs/Aggregates (zero raw `string`/`number` primitives in domain signatures), and contain zero `@nestjs/*` decorators. DI `Symbol` tokens are exported from `ports/in` **only** (so `adapters/in` can inject use cases); `ports/out` exports pure TypeScript interfaces/types only (zero `Symbol` exports; internal wiring `Symbol`s live in `src/composition/tokens.ts`). No collection/list/search query ports are defined in `requirements.md` (strict scope).

#### Inbound Ports (`src/ports/in/midi-panel-feedback/`)

1. `LoadPanelLedConfigurationUseCase` (`load-panel-led-configuration.use-case.ts`, exported DI token `LOAD_PANEL_LED_CONFIGURATION_USE_CASE`) — **Requirements `1.1`–`1.6`, `3.1`, `3.2`**:
   - Result contract `LoadedPanelLedConfiguration`:
     ```ts
     export interface LoadedPanelLedConfiguration {
       readonly ledOnVelocity: IndicatorVelocity;
       readonly ledOffVelocity: IndicatorVelocity;
       readonly targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined;
       readonly selfEchoSuppressionWindow: SelfEchoSuppressionWindow;
     }
     ```
   - `execute(): Promise<LoadedPanelLedConfiguration>`: Loads Panel LED Configuration at startup, constructs and persists the `PanelLedConfiguration` Aggregate Root, connects Target MIDI Output Devices using the resolved filter, and returns all four loaded settings.
   - *(Startup configuration use-case invoked during `OnModuleInit`—not a user-submitted mutating command—so it bypasses the `CommandStoredEvent` pipeline.)*

*(Cross-capability note on `3.6`/`3.7`: Incoming MIDI echo suppression during MIDI Input intake is handled in Light Control's `ReceiveMidiInputUseCase` (`src/ports/in/light-control/receive-midi-input.use-case.ts`, returning `{ outcome: 'IGNORED_SELF_ECHO'; readonly buttonId: ButtonId }`) via the shared `MidiEchoSuppressionPort` (`src/ports/out/shared/midi-echo-suppression.port.ts`)—with zero cross-capability imports between `light-control/` and `midi-panel-feedback/`.)*

#### Outbound Ports (`src/ports/out/`)

- **Reused Shared Outbound Ports (`src/ports/out/shared/`)** *(owned by `shared/`; pure interfaces with zero `Symbol` exports)*:
  1. `ClockPort` (`clock.port.ts`): `now(): Date` (`3.6`, `3.7`).
  2. `LoggerPort` (`logger.port.ts`): `{ info(message: string): void; warn(message: string): void; error(message: string): void }` for structured `CommandId` correlation and fault logging across `application` and `adapters/out` (`1.2`–`1.4`, `1.6`, `3.2`, `3.4`, `3.5`).
  3. `MidiEchoSuppressionPort` (`midi-echo-suppression.port.ts`): Read-side cross-capability SPI `{ isSuppressedEcho(buttonId: ButtonId, velocity: MidiVelocity, observedAt: Date): Promise<boolean> }` using strictly `domain/model/shared/` VOs (`3.6`, `3.7`).

- **MIDI Panel Feedback Outbound Ports (`src/ports/out/midi-panel-feedback/`)** *(pure TypeScript interfaces ONLY — ZERO DI `Symbol` exports; all legacy symbols `PANEL_LED_CONFIGURATION_PORT`, `PANEL_LED_CONFIGURATION_REPOSITORY`, `MIDI_OUTPUT_PORT`, and `MIDI_SELF_ECHO_REGISTRY` removed from `ports/out`)*:
  1. `PanelLedConfigurationPort` (`panel-led-configuration.port.ts`) — **Requirements `1.1`–`1.6`**:
     - Result contract `PanelLedConfigurationSettings`:
       ```ts
       export interface PanelLedConfigurationSettings {
         readonly ledOnVelocity: IndicatorVelocity;
         readonly ledOffVelocity: IndicatorVelocity;
         readonly targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined;
         readonly selfEchoSuppressionWindow: SelfEchoSuppressionWindow;
       }
       ```
     - `loadPanelLedConfiguration(): Promise<PanelLedConfigurationSettings>`: Reads and validates all four startup settings independently with safe fallback defaults (`127`, `0`, `undefined`, `250 ms`).
  2. `PanelLedConfigurationRepository` (`panel-led-configuration.repository.ts`) — **Requirements `1.1`–`1.6`, `2.1`, `2.2`, `3.6`, `3.7`**:
     - Aggregate Root repository for `PanelLedConfiguration`: `save(configuration: PanelLedConfiguration): Promise<void>` and `get(): Promise<PanelLedConfiguration>`.
  3. `MidiOutputPort` (`midi-output.port.ts`) — **Requirements `1.4`, `2.1`, `2.2`, `3.1`–`3.4`, `3.6`**:
     - `connectTargetDevices(targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined): Promise<void>`: Connects to all Target MIDI Output Devices matching `targetOutputDeviceFilter` when defined, or all connected MIDI Output Devices excluding recognized MIDI Loopback Devices when `undefined` (`1.4`, `3.1`, `3.2`).
     - `hasConnectedTargetDevices(): boolean`: Reports whether one or more Target MIDI Output Devices are currently connected, preventing self-echo registration when zero target devices are connected (`3.3`, `3.6`).
     - `sendNoteOnIndicator(signal: NoteOnIndicatorSignal): Promise<void>`: Delivers `signal` to every connected Target MIDI Output Device, safely no-oping when zero devices are connected (`3.3`) and isolating per-device delivery failures (`3.4`).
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

1. `LoadPanelLedConfigurationService` (`load-panel-led-configuration.service.ts`) -> implements `LoadPanelLedConfigurationUseCase` (**Requirements `1.1`–`1.6`, `3.1`, `3.2`**):
   - Injects `PanelLedConfigurationPort`, `PanelLedConfigurationRepository`, and `MidiOutputPort`.
   - Execution sequence:
     1. Calls `const settings = await this.panelLedConfigurationPort.loadPanelLedConfiguration()`.
     2. Constructs `const configuration = PanelLedConfiguration.create(settings.ledOnVelocity, settings.ledOffVelocity, settings.targetOutputDeviceFilter, settings.selfEchoSuppressionWindow)`.
     3. Persists via `await this.panelLedConfigurationRepository.save(configuration)`.
     4. Calls `await this.midiOutputPort.connectTargetDevices(configuration.targetOutputDeviceFilter)` so Target MIDI Output Device selection is **deterministically applied right after configuration loads** (eliminating any concurrent `OnModuleInit` race between loading `targetOutputDeviceFilter` and opening MIDI output ports).
     5. Returns `{ ledOnVelocity, ledOffVelocity, targetOutputDeviceFilter, selfEchoSuppressionWindow }`.

#### Async Event Handlers (no `ports/in`)

1. `SyncMidiPanelIndicatorAsyncHandler` (`sync-midi-panel-indicator.async-handler.ts`) — **Requirements `2.1`–`2.4`, `3.1`, `3.3`–`3.7`**:
   - Implements zero `ports/in` interfaces (enforced by `test/architecture/hexagonal-dependencies.spec.ts`).
   - Subscribed in `src/composition/midi-panel-feedback.wiring.ts` via generic `eventBus.subscribe<LightToggledEvent>('LIGHT_TOGGLED', (event) => asyncHandler.handle(event))`.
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
   - **`2.3` & `2.4` by construction**: `ToggleLightCommandAsyncHandler` remains untouched and emits `LightToggledEvent` strictly on `PROCESSED` toggles.

### Adapters (`src/adapters/`)

#### Driving Adapters (`src/adapters/in/`)

All driving adapters depend strictly on `ports/in` and `domain/model`; they never import `adapters/out`, `ports/out`, concrete `application` classes, or `src/composition/**`.

1. **MIDI Panel Feedback Startup Adapter (`src/adapters/in/lifecycle/midi-panel-feedback-startup.adapter.ts`)** — **Requirements `1.1`–`1.6`, `3.1`, `3.2`**:
   - `@Injectable()` class implementing NestJS `OnModuleInit`.
   - Injects **only** `@Inject(LOAD_PANEL_LED_CONFIGURATION_USE_CASE) private readonly loadPanelLedConfigurationUseCase: LoadPanelLedConfigurationUseCase` from `../../../ports/in/midi-panel-feedback/load-panel-led-configuration.use-case`.
   - In `onModuleInit()`, awaits `this.loadPanelLedConfigurationUseCase.execute()` (loading all 4 settings, persisting `PanelLedConfiguration`, and connecting Target MIDI Output Devices deterministically in one ordered step) and logs `ledOnVelocity`, `ledOffVelocity`, `targetOutputDeviceFilter` (`<none (excluding loopback devices)>` when omitted), and `selfEchoSuppressionWindow` via NestJS `Logger`.

*(No REST controller or OpenAPI changes: no HTTP endpoints are in scope.)*

#### Driven Adapters (`src/adapters/out/`)

All driven adapters are pure TypeScript classes with **zero `@nestjs/*` imports**, zero `adapters/in`, zero `ports/in`, zero `application`, zero `generated/openapi`, and zero `src/composition/**` imports, grouped strictly by technical role and logging exclusively via `LoggerPort` (zero raw `console.*` outside `src/adapters/out/system/console-logger.adapter.ts`):

1. **Configuration Loader Adapter (`src/adapters/out/config/env-panel-led-config.adapter.ts`)** *(moved from `adapters/out/persistence/` per technical-role grouping)* — **Requirements `1.1`–`1.6`**:
   - Implements `PanelLedConfigurationPort` accepting `(configSource: EnvPanelLedConfigSource, logger: LoggerPort)` with four independent per-field reader callbacks (zero direct `process.env` reads inside the adapter):
     ```ts
     export interface EnvPanelLedConfigSource {
       readonly readLedOnVelocity?: () => string | undefined;
       readonly readLedOffVelocity?: () => string | undefined;
       readonly readTargetOutputDeviceFilter?: () => string | undefined;
       readonly readSelfEchoSuppressionMs?: () => string | undefined;
     }
     ```
   - Evaluates each of the four settings in its **own independent `try/catch` block**, logging warnings via `logger.warn(...)` on invalid or unreadable values so any single field failure falls back strictly to that field's default without failing startup or overriding any other valid setting (`1.2`, `1.3`, `1.4`, `1.6`):
     1. `MIDI_PANEL_LED_ON_VELOCITY`: strict base-10 integer (`/^-?\d+$/`) validated by `IndicatorVelocity.create(...)` (`0..127`); fallback `IndicatorVelocity.DEFAULT_ON` (`127`).
     2. `MIDI_PANEL_LED_OFF_VELOCITY`: strict base-10 integer (`/^-?\d+$/`) validated by `IndicatorVelocity.create(...)` (`0..127`); fallback `IndicatorVelocity.DEFAULT_OFF` (`0`).
     3. `MIDI_PANEL_OUTPUT_DEVICE_FILTER` *(fallback env var `MIDI_OUTPUT_PORT_NAME_PREFIX`)*: omitted / `undefined` / blank whitespace -> `undefined` (default loopback exclusion, silent when omitted or blank); reader throws or non-string -> logs warning via `logger.warn(...)` and falls back to `undefined`; non-blank string -> `MidiOutputDeviceFilter.create(trimmed)` (`1.4`).
     4. `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS`: omitted / `undefined` -> `SelfEchoSuppressionWindow.DEFAULT` (`250 ms`, silent); reader throws, non-string, blank/whitespace, fails strict base-10 integer (`/^-?\d+$/`), or fails `SelfEchoSuppressionWindow.create(Number(trimmed))` (negative or unsafe integer) -> logs warning via `logger.warn(...)` and falls back to `SelfEchoSuppressionWindow.DEFAULT` (`250 ms`); `'0'` -> `SelfEchoSuppressionWindow.DISABLED` (`0 ms`) (`1.5`, `1.6`).

2. **Stateful Persistence Repository (`src/adapters/out/persistence/in-memory-panel-led-configuration.repository.ts`)** — **Requirements `1.1`–`1.6`, `2.1`, `2.2`, `3.6`, `3.7`**:
   - Per-instance in-memory Aggregate Root repository implementing `PanelLedConfigurationRepository`, initialized to `PanelLedConfiguration.defaultConfiguration()`, defensively reconstituting all four fields on `save(...)` and `get()`.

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
     - `connectTargetDevices(targetOutputDeviceFilter)`: updates filter and runs idempotent `initializePorts()` (closing prior handles first, enumerating OS ports in a `finally`-closed probe, selecting filter-matching ports or excluding recognized loopback ports when unfiltered, opening each matching port inside per-port `try/catch`, logging via `logger.info`/`logger.warn`/`logger.error`, and never throwing when zero ports match per `3.2`).
     - `hasConnectedTargetDevices()`: returns `this.connectedPorts.length > 0` (`3.3`, `3.6`).
     - `sendNoteOnIndicator(signal)`: safe no-op on 0 connected ports (`3.3`), `[0x90, buttonId, velocity]` encoding (`2.1`, `2.2`, `3.1`), active OS port snapshot check, per-port `try/catch` logging via `logger.error`, and stale disconnected port pruning (`3.4`).
     - `closePorts()`: clean handle teardown invoked on `OnModuleDestroy`.

4. **Shared In-Process Async Event Bus (`src/adapters/out/events/in-process-async-event-bus.adapter.ts`)**:
   - Generic event-type-keyed bus with a single `setImmediate` async dispatch boundary and `LoggerPort` error boundary; `SyncMidiPanelIndicatorAsyncHandler` subscribes via `eventBus.subscribe<LightToggledEvent>('LIGHT_TOGGLED', (event) => syncHandler.handle(event))`.

#### Modular Composition Root (`src/composition/` & thin `src/app.module.ts`)

Lives outside the 4 architectural layers (forbidden to be imported by `domain`, `ports`, `application`, or `adapters`):

1. `src/composition/tokens.ts`: Adds `MIDI_PANEL_FEEDBACK_GRAPH = Symbol('MIDI_PANEL_FEEDBACK_GRAPH')` alongside shared infrastructure tokens (`CLOCK_PORT`, `COMMAND_ID_GENERATOR_PORT`, `LOGGER_PORT`, `IN_PROCESS_ASYNC_EVENT_BUS`, `DOMAIN_EVENT_PUBLISHER`), `MIDI_ECHO_SUPPRESSION_PORT`, and `LIGHT_CONTROL_GRAPH` (zero unused per-port `ports/out` tokens).
2. `src/composition/env.helpers.ts`: Adds `resolveMidiOutputEnabled(configService: ConfigService): boolean` (honoring `MIDI_OUTPUT_ENABLED`, falling back to `MIDI_ENABLED`, defaulting to `true`).
3. `src/composition/midi-panel-feedback.wiring.ts`: Pure TypeScript factory `createMidiPanelFeedbackGraph(options)` (zero `@nestjs/*` imports) constructing and wiring `EnvPanelLedConfigAdapter`, `InMemoryPanelLedConfigurationRepository`, `InMemoryMidiSelfEchoRegistry`, `MidiHardwareOutputAdapter`, `LoadPanelLedConfigurationService`, and `SyncMidiPanelIndicatorAsyncHandler` (subscribed via `eventBus.subscribe<LightToggledEvent>('LIGHT_TOGGLED', (event) => syncHandler.handle(event))`) from plain options (`configSource`, `midiOutputEnabled`, optional `targetOutputDeviceFilter`/`portNamePrefix`) + shared infrastructure (`eventBus`, `clock`, `logger`). Returns `{ loadPanelLedConfigurationUseCase, midiEchoSuppressionPort, midiHardwareOutputAdapter, syncMidiPanelIndicatorAsyncHandler, closePorts() }` and is reused directly by both `MidiPanelFeedbackModule` and `test/support/wiring.ts`.
4. `src/composition/midi-panel-feedback.module.ts`: `@Module` (`MidiPanelFeedbackModule implements OnModuleDestroy`):
   - `imports: [SharedInfrastructureModule]` (zero imports of `LightControlModule` — zero circular module dependencies).
   - Provides `MIDI_PANEL_FEEDBACK_GRAPH` via `useFactory` injecting `ConfigService`, `CLOCK_PORT`, `LOGGER_PORT`, `IN_PROCESS_ASYNC_EVENT_BUS` and calling `createMidiPanelFeedbackGraph(...)` with independent `ConfigService.get<string>(...)` readers (`MIDI_PANEL_LED_ON_VELOCITY`, `MIDI_PANEL_LED_OFF_VELOCITY`, `MIDI_PANEL_OUTPUT_DEVICE_FILTER ?? MIDI_OUTPUT_PORT_NAME_PREFIX`, `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS`) and `midiOutputEnabled: resolveMidiOutputEnabled(configService)`.
   - Exposes `LOAD_PANEL_LED_CONFIGURATION_USE_CASE` (`graph.loadPanelLedConfigurationUseCase`) and `MIDI_ECHO_SUPPRESSION_PORT` (`graph.midiEchoSuppressionPort`), registers `MidiPanelFeedbackStartupAdapter`, closes MIDI output ports cleanly in `onModuleDestroy()` (`this.graph.closePorts()`), and exports `[LOAD_PANEL_LED_CONFIGURATION_USE_CASE, MIDI_ECHO_SUPPRESSION_PORT]`.
5. `src/app.module.ts`: Drops the interim `MidiEchoSuppressionBridgeModule` and all inline `midi-panel-feedback` providers; imports `ConfigModule.forRoot({ isGlobal: true })`, `SharedInfrastructureModule`, `MidiPanelFeedbackModule`, and `LightControlModule.register({ imports: [MidiPanelFeedbackModule] })` with zero circular module imports (NestJS caches the static `MidiPanelFeedbackModule` as a single singleton module instance, guaranteeing `SyncMidiPanelIndicatorAsyncHandler` and `ReceiveMidiInputService` share the exact same `InMemoryMidiSelfEchoRegistry` instance).
- **Deterministic Two-Phase Startup Lifecycle**:
  1. **`OnModuleInit` (Phase 1)**: `LightControlStartupAdapter.onModuleInit()` loads Light Control config; `MidiPanelFeedbackStartupAdapter.onModuleInit()` loads all 4 Panel LED Configuration settings, saves `PanelLedConfiguration`, and connects Target MIDI Output Devices deterministically via `connectTargetDevices(...)`.
  2. **`OnApplicationBootstrap` (Phase 2)**: `LightControlStartupAdapter.onApplicationBootstrap()` replays persisted `PENDING` commands and `MidiHardwareInputAdapter.onApplicationBootstrap()` opens MIDI input ports strictly after Phase 1 completes.

Runtime environment variables (100% backward-compatible; zero additions or breaking changes):
- `MIDI_PANEL_LED_ON_VELOCITY` (optional integer `0..127`, default `'127'`)
- `MIDI_PANEL_LED_OFF_VELOCITY` (optional integer `0..127`, default `'0'`)
- `MIDI_PANEL_OUTPUT_DEVICE_FILTER` (optional non-blank Target MIDI Output Device name substring filter; falls back to `MIDI_OUTPUT_PORT_NAME_PREFIX` if omitted; when both omitted/blank, connects to all non-loopback MIDI Output Devices)
- `MIDI_OUTPUT_PORT_NAME_PREFIX` (backward-compatible alias when `MIDI_PANEL_OUTPUT_DEVICE_FILTER` is unset)
- `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS` (optional non-negative integer in ms, default `'250'`; `'0'` disables self-echo suppression)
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
| 2.1 | Completed `ToggleLightCommand` switches a mapped Hue Light to `ON` (MIDI Input or remote) | `LightToggledEvent` -> `PanelLedConfiguration.resolveVelocityForLightState(ON)` -> `NoteOnIndicatorSignal(buttonId, ledOnVelocity)` | Delivers `[0x90, buttonId, ledOnVelocity]` to every connected Target MIDI Output Device; logs `CommandId` via `LoggerPort` |
| 2.2 | Completed `ToggleLightCommand` switches a mapped Hue Light to `OFF` (MIDI Input or remote) | `LightToggledEvent` -> `PanelLedConfiguration.resolveVelocityForLightState(OFF)` -> `NoteOnIndicatorSignal(buttonId, ledOffVelocity)` | Delivers `[0x90, buttonId, ledOffVelocity]` to every connected Target MIDI Output Device; logs `CommandId` via `LoggerPort` |
| 2.3 | `ToggleLightCommand` fails during execution (Hue Bridge `GET`/`PUT` failure or unmapped button on replay) | `ToggleLightCommandAsyncHandler` marks command `FAILED` and emits `ToggleLightCommandFailedEvent` (no `LightToggledEvent`) | `SyncMidiPanelIndicatorAsyncHandler` is never triggered; zero Note On Indicator Signals emitted and zero echo entries recorded |
| 2.4 | Incoming MIDI Input or remote `ToggleLightCommand` is rejected or ignored without changing Light State | `IGNORED_*` result or `400`/`404` intake error in Light Control (no `LightToggledEvent`) | `SyncMidiPanelIndicatorAsyncHandler` is never triggered; zero Note On Indicator Signals emitted |
| 3.1 | Button Indicator Light update triggered for a mapped Button Identifier and Indicator Velocity | `NoteOnIndicatorSignal` delivered to every connected Target MIDI Output Device | Excludes recognized MIDI Loopback Devices when no filter is configured; targets only matching devices when filter is configured |
| 3.2 | Zero Target MIDI Output Devices connected (or OS MIDI enumeration fails) at startup | `MidiHardwareOutputAdapter.connectTargetDevices(...)` leaves `connectedPorts` empty | Warning/error logged via `LoggerPort`; application starts cleanly; Light Control operates unimpaired |
| 3.3 | Button Indicator Light update triggered while zero Target MIDI Output Devices are connected | `hasConnectedTargetDevices()` is `false` (no self-echo recorded); `sendNoteOnIndicator(...)` safely returns as a no-op | No crash or error; Hue Light state and `ToggleLightCommand` `PROCESSED` status remain unaffected |
| 3.4 | Delivering a Note On Indicator Signal to one connected Target MIDI Output Device fails (native send throw or port disconnected from OS port snapshot) | Per-port failure isolated in `MidiHardwareOutputAdapter` (error logged via `LoggerPort`; stale disconnected handle closed and pruned); outer error boundary in `SyncMidiPanelIndicatorAsyncHandler` | Delivery to all remaining connected Target MIDI Output Devices proceeds; subsequent updates continue working; Hue Light state and `ToggleLightCommand` `PROCESSED` status remain unaffected and unreverted |
| 3.5 | Duplicate or concurrent `LightToggledEvent` dispatched for the same `CommandId`, or unexpected failure inside feedback handler | Idempotent no-op via `inFlightCommandIds` + bounded `processedCommandIds` in `SyncMidiPanelIndicatorAsyncHandler`; fault-isolated error boundaries logging `CommandId` via `LoggerPort` | At most one Note On Indicator Signal delivered per connected Target MIDI Output Device per `CommandId`; Toggle Light Command processing is never disrupted |
| 3.6 | Outbound Note On Indicator Signal with velocity `> 0` delivered to `>= 1` connected Target MIDI Output Devices, followed by matching `(buttonId, velocity)` Note On Message on MIDI Input within `SelfEchoSuppressionWindow` | `ReceiveMidiInputService` checks `MidiEchoSuppressionPort` and returns `{ outcome: 'IGNORED_SELF_ECHO', buttonId }` | Self-echo suppressed (including multiple rapid echoes within the window) without accepting a Toggle Light Command or Adjust Light Intensity Command and without calling the Hue Bridge |
| 3.7 | Incoming Note On Message has a different `ButtonId`, non-matching `velocity`, arrives after `SelfEchoSuppressionWindow` elapses, or `SelfEchoSuppressionWindow` is `0 ms` | `MidiEchoSuppressionPort.isSuppressedEcho(...)` returns `false` | Normal MIDI Input handling proceeds immediately without delay or interference |

## Testing Strategy

- **Modular Test Support (`test/support/`)**:
  - `test/support/polling.ts`: Shared `waitForCondition` / `WaitForConditionOptions` (sole authorized `setTimeout` polling primitive; zero `setTimeout` directly inside `*.spec.ts`).
  - `test/support/midi-virtual-device-stub.ts`: Real OS-level virtual MIDI receiver stub (`new midi.Input().openVirtualPort(portName)`) importing `waitForCondition` from `./polling`, supporting both prefix-based virtual devices (`createWithPrefix`) and explicit custom-named virtual devices (`MidiVirtualDeviceStub.create('IAC Driver ...')`, `'Midi Through ...'`, `'Launchpad Mini MK3 LPMiniMK3 MIDI ...'`) to exercise real OS loopback exclusion and substring/case-insensitive filter matching over real OS MIDI transport with zero mocks.
  - `test/support/wiring.ts`: Extended with `MidiPanelFeedbackTestHarness` composing `TempLightControlWorkspace`, `HueBridgeHttpStub`, and **reusing both `createMidiPanelFeedbackGraph(...)` (`src/composition/midi-panel-feedback.wiring.ts`) and `createLightControlGraph(...)` (`src/composition/light-control.wiring.ts`)** over the same shared `InProcessAsyncEventBusAdapter`, `SystemClockAdapter`, `UuidCommandIdGeneratorAdapter`, `ConsoleLoggerAdapter`, and `midiEchoSuppressionPort` (zero duplicated wiring graph, zero code mocking). Supports mutable per-field `PanelLedConfigOverrides` callbacks (`readLedOnVelocity`, `readLedOffVelocity`, `readTargetOutputDeviceFilter`, `readSelfEchoSuppressionMs`, falling back to `() => this.midiOutputPortNamePrefix` when `midiOutputPortNamePrefix` is supplied and `readTargetOutputDeviceFilter` is unset), `redispatchLightToggledEvent(...)` for `3.5` idempotency tests, and clean `closePorts()` disposal.
- **Inbound Boundary Tests (Default)** *(capability-scoped under `test/ports/in/midi-panel-feedback/` with distinct basenames — zero duplicate basenames across `test/ports/in/**` and `test/adapters/in/**`; invoke `ports/in` exclusively; assert getters, Hue stub state, persisted command store, and real virtual MIDI stub messages via `waitForCondition`; zero direct domain behavior calls; zero `jest.mock`/`jest.spyOn`/`jest.fn`)*:
  - `test/ports/in/midi-panel-feedback/load-panel-led-configuration.use-case.spec.ts` (**EARS `1.1`–`1.6`**):
    - `1.1`–`1.3`: Valid/default LED On Velocity (`127`) and LED Off Velocity (`0`) loading and independent per-field fallback verification across omitted, `undefined`, unreadable, blank, non-integer, and out-of-range (`< 0`, `> 127`) inputs.
    - `1.4`: Non-blank trimmed Target MIDI Output Device filter loads cleanly (`targetOutputDeviceFilter?.value`); missing, `undefined`, unreadable, empty (`''`), and whitespace-only (`'   '`) filter resolves to `undefined` without failing startup and while preserving valid velocities and Self-Echo Suppression Window.
    - `1.5`, `1.6`: Omitted Self-Echo Suppression Window defaults to `250 ms`; valid custom positive integers and `'0'` (disabled) load cleanly; unreadable, blank, decimal, non-numeric, hex, scientific notation, and negative values fall back to `250 ms` without failing startup and while preserving all other valid settings.
  - `test/ports/in/midi-panel-feedback/sync-midi-panel-indicator.spec.ts` (**EARS `1.4`, `2.1`–`2.4`, `3.1`–`3.7`**):
    - `2.1`–`2.4`, `3.1`–`3.5`: MIDI Input & remote `ON`/`OFF` toggles delivering configured LED On/Off Velocity signals across multiple Target MIDI Output Devices, suppression on failed/rejected commands, zero connected devices, disconnected device isolation, and `CommandId` idempotency.
    - `1.4`, `3.1`: Unfiltered default loopback exclusion (`IAC Driver ...`, `Midi Through ...` excluded while non-loopback virtual panel receives `[0x90, 64, 127]`) and explicit case-insensitive substring / explicit loopback filter matching.
    - `3.6`, `3.7`: Zero-race self-echo suppression (single and multiple rapid echoes, custom positive `ledOffVelocity`, pre-intensity-routing suppression, zero-connected-device guard) and non-suppression (different `ButtonId`, different velocity, post-window expiration via `waitForCondition`, and `0 ms` disabled window).
- **Complex Pure Domain Unit Tests**: `None`. All domain rules (`0..127` velocity validation, non-blank filter substring matching, non-negative ms window expiration math, exhaustive `LightState` velocity lookup) are straightforward and thoroughly verified through inbound-boundary tests.
- **Real `AppModule` Lifecycle & End-to-End Integration Tests (`test/adapters/in/lifecycle/midi-panel-feedback-startup.adapter.spec.ts`)** *(renamed from `midi-panel-feedback.spec.ts` for distinct basename compliance)*:
  - Boots the real `AppModule` (exercising `SharedInfrastructureModule`, `MidiPanelFeedbackModule`, and `LightControlModule.register({ imports: [MidiPanelFeedbackModule] })`) with `test/support/polling.ts`, `test/support/hue-bridge-http-stub.ts`, and `test/support/midi-virtual-device-stub.ts`.
  - Verifies two-phase `OnModuleInit` -> `OnApplicationBootstrap` startup ordering, env loading & independent fallbacks for all 4 settings (`1.1`–`1.6`), multi-device HTTP `POST /midi/flip` broadcasts and failure/rejection suppression (`2.1`–`2.4`, `3.1`), zero connected devices & disconnect fault isolation (`3.2`–`3.4`), default loopback exclusion vs `MIDI_PANEL_OUTPUT_DEVICE_FILTER` (`1.4`, `3.1`), and end-to-end echo suppression via `RECEIVE_MIDI_INPUT_USE_CASE` after `POST /midi/flip` (`3.6`, `3.7`) plus clean `OnModuleDestroy` port teardown.
- **HTTP APIs (`adapters.in.rest`)**: No new HTTP endpoints or OpenAPI changes (`src/api/midi-server-api.yaml` unchanged); `test/adapters/in/rest/light-control.controller.spec.ts` remains green and untouched.
- **Real Wiring & External Systems**:
  - **Standard infrastructure**: `None` (local JSON files in per-test temp directories; in-memory `PanelLedConfigurationRepository` and `InMemoryMidiSelfEchoRegistry`).
  - **External HTTP APIs**: Existing wire-level `HueBridgeHttpStub` (`test/support/hue-bridge-http-stub.ts`).
  - **External MIDI Output Transport**: Real OS virtual MIDI devices via `test/support/midi-virtual-device-stub.ts` exercised through real `MidiHardwareOutputAdapter`.
- **Whole-Repository Architecture Enforcement (`test/architecture/`)**:
  - Empty **all** interim `midi-panel-feedback` allowlists in `test/architecture/hexagonal-dependencies.spec.ts` and `test/architecture/testing-conventions.spec.ts` so every architectural invariant is enforced unconditionally repository-wide:
    1. Zero flat catch-all files directly under `src/domain/model/`, `src/domain/services/`, `src/ports/in/`, `src/ports/out/`, or `src/application/` (all 13 interim allowlisted files removed).
    2. Strict sibling capability isolation: `midi-panel-feedback/` never imports `light-control/`, `light-control/` never imports `midi-panel-feedback/`, and `shared/` never imports any capability module.
    3. Zero `Symbol(...)` exports anywhere in `src/ports/out/**` (interim `midi-self-echo-registry.port.ts` allowlist removed).
    4. Strict `adapters/out` technical-role placement: zero `*ConfigAdapter` or `*Registry` files in `src/adapters/out/persistence/**` (interim 2-file allowlist removed).
    5. Zero raw `console.*` in `src/application/**` or `src/adapters/out/**` outside `src/adapters/out/system/console-logger.adapter.ts` (interim 3-file allowlist removed).
    6. Zero duplicate test basenames across `test/ports/in/**` and `test/adapters/in/**` (interim `midi-panel-feedback.spec.ts` allowlist removed), 1-to-1 `src/ports/in/<capability>/<basename>.use-case.ts` -> `test/ports/in/<capability>/<basename>.spec.ts` mapping, and `FORBIDDEN_DOMAIN_BEHAVIOR_METHODS` retaining `'resolveVelocityForLightState'`, `'matchesDeviceName'`, `'isEnabled'`, and `'computeExpiration'`.

## Scoped Reorganization Plan & Cross-Capability Coordination

Because this sync migrates existing `midi-panel-feedback` files into cohesive DDD module subpackages, technical-role `adapters/out` directories, a modular composition root, structured `LoggerPort` logging, and modular tests while finalizing repository-wide architecture enforcement, the scoped reorganization steps (requiring explicit Phase 2 user approval before execution) are:

1. **Migrate to `midi-panel-feedback/` DDD subpackages & eliminate legacy flat files**: Move the 5 domain model files into `src/domain/model/midi-panel-feedback/`, move the 3 capability error classes into `src/domain/model/midi-panel-feedback/errors.ts` extending `DomainError` from `../shared/errors` and delete legacy flat `src/domain/model/errors.ts`, move `LoadPanelLedConfigurationUseCase` into `src/ports/in/midi-panel-feedback/`, move the 4 outbound port interfaces into `src/ports/out/midi-panel-feedback/` (removing all `Symbol` exports and having `MidiSelfEchoRegistry` extend `MidiEchoSuppressionPort`), and move `LoadPanelLedConfigurationService` and `SyncMidiPanelIndicatorAsyncHandler` into `src/application/midi-panel-feedback/`.
2. **Group `adapters/out` by technical role, adopt `LoggerPort` & generic event bus**: Move `EnvPanelLedConfigAdapter` to `src/adapters/out/config/env-panel-led-config.adapter.ts` and `InMemoryMidiSelfEchoRegistry` to `src/adapters/out/midi/in-memory-midi-self-echo-registry.ts`; keep `InMemoryPanelLedConfigurationRepository` in `src/adapters/out/persistence/` and `MidiHardwareOutputAdapter` in `src/adapters/out/midi/`; inject `LoggerPort` into `SyncMidiPanelIndicatorAsyncHandler`, `EnvPanelLedConfigAdapter`, and `MidiHardwareOutputAdapter` (eliminating all raw `console.*`); subscribe `SyncMidiPanelIndicatorAsyncHandler` via generic `InProcessAsyncEventBusAdapter.subscribe<LightToggledEvent>('LIGHT_TOGGLED', ...)`.
3. **Add `MidiPanelFeedbackModule` & finalize thin `src/app.module.ts`**: Add `MIDI_PANEL_FEEDBACK_GRAPH` to `src/composition/tokens.ts`, `resolveMidiOutputEnabled` to `src/composition/env.helpers.ts`, `src/composition/midi-panel-feedback.wiring.ts` (`createMidiPanelFeedbackGraph`), and `src/composition/midi-panel-feedback.module.ts` (`MidiPanelFeedbackModule` importing `SharedInfrastructureModule`, exporting `LOAD_PANEL_LED_CONFIGURATION_USE_CASE` and `MIDI_ECHO_SUPPRESSION_PORT`, and closing ports on `OnModuleDestroy`); drop the interim bridge module in `src/app.module.ts` so `AppModule` imports `MidiPanelFeedbackModule` and `LightControlModule.register({ imports: [MidiPanelFeedbackModule] })` with zero circular module imports.
4. **Modularize tests, empty architecture allowlists & sync `project.md`**: Update `test/support/midi-virtual-device-stub.ts` to use `test/support/polling.ts`, extend `test/support/wiring.ts` to reuse `createMidiPanelFeedbackGraph(...)` alongside `createLightControlGraph(...)`, relocate/rename tests to `test/ports/in/midi-panel-feedback/load-panel-led-configuration.use-case.spec.ts`, `test/ports/in/midi-panel-feedback/sync-midi-panel-indicator.spec.ts`, and `test/adapters/in/lifecycle/midi-panel-feedback-startup.adapter.spec.ts`, empty all interim `midi-panel-feedback` allowlists in `test/architecture/hexagonal-dependencies.spec.ts` and `test/architecture/testing-conventions.spec.ts`, and sync `project.md` (`Hexagonal layout`) to document the finalized `shared/` + `<capability>/` subpackages, technical-role `adapters/out`, and `src/composition/`.

## Build & Compatibility Notes

- **Zero EARS Changes**: Every approved EARS criterion in `.kiro/specs/midi-panel-feedback/requirements.md` (`1.1`–`1.6`, `2.1`–`2.4`, `3.1`–`3.7`) remains completely unchanged.
- **Zero OpenAPI / REST Changes**: `src/api/midi-server-api.yaml`, `generated/openapi/midi-server-api.d.ts`, `scripts/generate-openapi-types.mjs`, and `docs/api-examples.md` remain completely unchanged.
- **Zero New Dependencies & Zero Sensitive-File Changes**: Requires zero modifications to `package.json`, `package-lock.json`, `tsconfig.json`, `Dockerfile`, or `compose.yaml`.
- **Zero Modifications to `ToggleLightCommandAsyncHandler`**: Decouples strictly via the shared `LightToggledEvent` published on `InProcessAsyncEventBusAdapter`.
- **Backward Compatibility**: `MIDI_OUTPUT_PORT_NAME_PREFIX` remains supported as a fallback when `MIDI_PANEL_OUTPUT_DEVICE_FILTER` is unset.
- **File Deletion Permission Note**: Executing this scoped reorganization deletes relocated legacy flat files (legacy flat `src/domain/model/errors.ts`, relocated `src/` files, and renamed legacy test files), which will require explicit user permission for deletions per `.agents/rules/safety.md` during Phase 4 execution.
