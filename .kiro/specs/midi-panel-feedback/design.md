# Design Document: MIDI Panel Feedback

## Overview

The MIDI Panel Feedback capability automatically synchronizes physical Button Indicator Lights on connected Target MIDI Output Devices whenever a Hue Light is toggled `ON` or `OFF` by a completed Toggle Light Command from the Light Control capability, while excluding recognized MIDI Loopback Devices by default and suppressing self-generated MIDI echoes. It fits strictly into the existing cycle-free, 4-layer Hexagonal + Domain-Driven Design (DDD) architecture under `src/` (`domain/model`, `domain/services`, `application`, `ports/in`, `ports/out`, `adapters/in`, `adapters/out`, with `src/app.module.ts` as the composition root).

It satisfies every approved EARS criterion in `.kiro/specs/midi-panel-feedback/requirements.md` (`1.1`–`1.6`, `2.1`–`2.4`, `3.1`–`3.7`) while enforcing:
- **Strict event-driven decoupling**: Reacts exclusively to the existing `LightToggledEvent` published on `InProcessAsyncEventBusAdapter` by the Light Control capability (`ToggleLightCommandAsyncHandler` requires **zero modifications**).
- **Strict scope**: Excludes startup Hue Bridge synchronization, new HTTP/REST or OpenAPI endpoints (`src/api/midi-server-api.yaml` and `docs/api-examples.md` remain unchanged), Active Light visual differentiation, and intensity button indicators.
- **Pure, framework-free core**: Zero `@nestjs/*`, zero third-party I/O libraries, and zero `Date.now()` / `new Date()` / `crypto.randomUUID()` / `process.env` calls in `domain`, `ports`, and `application`; zero `@nestjs/*` imports in `adapters/out`.
- **Independent 4-field startup configuration with safe defaults**: Loads `MIDI_PANEL_LED_ON_VELOCITY` (default `127`), `MIDI_PANEL_LED_OFF_VELOCITY` (default `0`), optional Target MIDI Output Device name filter (`MIDI_PANEL_OUTPUT_DEVICE_FILTER`, falling back to `MIDI_OUTPUT_PORT_NAME_PREFIX` for backward compatibility; default omitted -> exclude recognized MIDI Loopback Devices), and `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS` (default `250 ms`; `0 ms` disables) independently so a missing, unreadable, blank, or invalid value on any single field never fails startup or overrides other valid settings (`1.1`–`1.6`).
- **Target MIDI Output Device selection & default loopback exclusion**: Connects strictly to Target MIDI Output Devices selected after `PanelLedConfiguration` is loaded (`1.4`, `3.1`)—using case-insensitive substring matching when a non-blank filter is configured, or excluding recognized OS MIDI Loopback Devices (`iac driver`, `midi through`, `loopmidi`, `loopbe`, `virtual midi`) when no filter is configured—while isolating zero connected devices (`3.2`, `3.3`), per-device delivery failures (`3.4`), and duplicate/concurrent `CommandId` events (`3.5`).
- **Zero-race self-echo suppression**: Records positive-velocity outbound Note On Indicator Signals in `MidiSelfEchoRegistry` **before** calling `MidiOutputPort.sendNoteOnIndicator(...)` whenever at least one Target MIDI Output Device is connected and `SelfEchoSuppressionWindow` is enabled (`> 0 ms`), retains each `(buttonId, velocity) -> expiresAt` entry until expiration so multiple rapid loopback echoes are all suppressed, and checks `MidiSelfEchoRegistry` in `ReceiveMidiInputService` prior to both intensity-button and toggle-button routing (`3.6`, `3.7`).
- **Zero new dependencies & real-transport testing**: Reuses the already-approved `midi` `^2.0.0` package for both production MIDI output (`MidiHardwareOutputAdapter`) and real virtual MIDI receiver stubs (`MidiVirtualDeviceStub` using `new midi.Input().openVirtualPort(...)`), with zero `jest.mock`/`jest.spyOn`/`jest.fn`, zero hand-written fakes bypassing real adapters, and deterministic `waitForCondition` polling (zero fixed sleeps).

## Architecture & Layer Mapping

```text
src/
├── domain/
│   ├── model/
│   │   ├── indicator-velocity.vo.ts                     # EXISTING: IndicatorVelocity VO (0..127, DEFAULT_ON=127, DEFAULT_OFF=0)
│   │   ├── midi-output-device-filter.vo.ts              # NEW: MidiOutputDeviceFilter VO (trimmed non-empty filter, matchesDeviceName)
│   │   ├── self-echo-suppression-window.vo.ts           # NEW: SelfEchoSuppressionWindow VO (integer >= 0 ms, DEFAULT=250, isEnabled, computeExpiration)
│   │   ├── note-on-indicator-signal.vo.ts               # EXISTING: NoteOnIndicatorSignal VO (buttonId, velocity)
│   │   ├── panel-led-configuration.aggregate.ts         # EXTENDED: +targetOutputDeviceFilter, +selfEchoSuppressionWindow
│   │   └── errors.ts                                    # EXTENDED: +InvalidMidiOutputDeviceFilterError, +InvalidSelfEchoSuppressionWindowError
│   └── services/                                        # UNCHANGED (no new domain services required)
├── ports/
│   ├── in/
│   │   ├── load-panel-led-configuration.use-case.ts     # EXTENDED: LoadedPanelLedConfiguration exposes all 4 settings
│   │   └── receive-midi-input.use-case.ts               # EXTENDED: MidiInputHandlingResult +IGNORED_SELF_ECHO
│   └── out/
│       ├── panel-led-configuration.port.ts              # EXTENDED: returns all 4 independently validated PanelLedConfigurationSettings
│       ├── panel-led-configuration.repository.ts        # EXISTING: PanelLedConfiguration AR repository SPI
│       ├── midi-output.port.ts                          # EXTENDED: +connectTargetDevices(filter), +hasConnectedTargetDevices()
│       └── midi-self-echo-registry.port.ts              # NEW: MidiSelfEchoRegistry SPI (recordOutboundSignal, isSuppressedEcho)
├── application/
│   ├── load-panel-led-configuration.service.ts          # EXTENDED: persists full PanelLedConfiguration & calls midiOutputPort.connectTargetDevices(...)
│   ├── sync-midi-panel-indicator.async-handler.ts       # EXTENDED: injects MidiSelfEchoRegistry & ClockPort; zero-race record before send
│   └── receive-midi-input.service.ts                    # EXTENDED: injects MidiSelfEchoRegistry; suppresses self-echoes before intensity/toggle routing
├── adapters/
│   ├── in/
│   │   └── lifecycle/
│   │       ├── light-control-startup.adapter.ts         # EXISTING: OnModuleInit (config) -> OnApplicationBootstrap (PENDING replay)
│   │       └── midi-panel-feedback-startup.adapter.ts   # EXTENDED: logs all 4 loaded settings on OnModuleInit
│   └── out/
│       ├── events/
│       │   └── in-process-async-event-bus.adapter.ts    # EXISTING: LightToggledEvent bus with error boundary
│       ├── persistence/
│       │   ├── env-panel-led-config.adapter.ts          # EXTENDED: 4 independent per-field readers with safe fallbacks
│       │   ├── in-memory-panel-led-configuration.repository.ts # EXTENDED: preserves all 4 fields on save/get reconstitution
│       │   └── in-memory-midi-self-echo-registry.ts     # NEW: Pure TS in-memory MidiSelfEchoRegistry (retains until expiresAt, prunes expired)
│       └── midi/
│           └── midi-hardware-output.adapter.ts          # EXTENDED: Target MIDI Output Device filtering, default loopback exclusion, connectTargetDevices & hasConnectedTargetDevices
└── app.module.ts                                        # EXTENDED: wires MidiSelfEchoRegistry, 4-field EnvPanelLedConfigAdapter, updated services, OnModuleDestroy-only MIDI_OUTPUT_LIFECYCLE
```

### Domain Core (`src/domain/`)

All types in `src/domain/` are pure TypeScript with zero `@nestjs/*`, zero third-party libraries, zero Node stdlib imports, zero I/O, and zero `Date.now()` / `new Date()` / `crypto.randomUUID()` / `process.env` calls.

#### Domain Model (`src/domain/model/`)

- **Value Objects** *(immutable, self-validating, structural `equals(...)`, static `create(...)` / `reconstitute(...)`)*:
  - `IndicatorVelocity` (`indicator-velocity.vo.ts`) *(existing)*: Wraps integer MIDI velocity in `0..127` (`DEFAULT_ON = 127`, `DEFAULT_OFF = 0`) (`1.1`–`1.3`, `2.1`, `2.2`, `3.1`).
  - `MidiOutputDeviceFilter` (`midi-output-device-filter.vo.ts`) *(new)*: Wraps an explicit Target MIDI Output Device name filter (`readonly value: string`) (`1.4`, `3.1`).
    - `static create(rawValue: string): MidiOutputDeviceFilter` rejects non-string or blank/whitespace-only values with `InvalidMidiOutputDeviceFilterError`, trimming leading and trailing whitespace.
    - `static reconstitute(rawValue: string): MidiOutputDeviceFilter` delegates to `create(...)`.
    - `matchesDeviceName(deviceName: string): boolean`: case-insensitive substring check (`deviceName.toLowerCase().includes(this.value.toLowerCase())`). This is a strict superset of prefix matching, preserving full backward compatibility with existing prefix-based filters while allowing operators to match mid-string device names (e.g., `LPMiniMK3 MIDI` inside `Launchpad Mini MK3 LPMiniMK3 MIDI`). *(Added to `FORBIDDEN_DOMAIN_BEHAVIOR_METHODS` in `test/architecture/architecture.spec.ts`.)*
    - Exposes `readonly value: string`, `equals(other: MidiOutputDeviceFilter): boolean`, and `toString(): string`.
  - `SelfEchoSuppressionWindow` (`self-echo-suppression-window.vo.ts`) *(new)*: Wraps the non-negative integer duration in milliseconds during which matching incoming Note On Messages are suppressed as self-generated echoes (`1.5`, `1.6`, `3.6`, `3.7`).
    - Constants: `MIN_MS = 0`, `DEFAULT_MS = 250`, `static readonly DEFAULT = SelfEchoSuppressionWindow.create(250)`, `static readonly DISABLED = SelfEchoSuppressionWindow.create(0)`.
    - `static create(milliseconds: number): SelfEchoSuppressionWindow` rejects non-number, non-integer, unsafe integer (`!Number.isSafeInteger(milliseconds)`), or negative (`< 0`) values with `InvalidSelfEchoSuppressionWindowError`, normalizing `-0` to `0`.
    - `static reconstitute(milliseconds: number): SelfEchoSuppressionWindow` delegates to `create(...)`; `static defaultWindow(): SelfEchoSuppressionWindow` returns `SelfEchoSuppressionWindow.DEFAULT`.
    - Exposes `readonly milliseconds: number`, `equals(other: SelfEchoSuppressionWindow): boolean`, and `toString(): string`.
    - Intention-revealing domain methods *(both added to `FORBIDDEN_DOMAIN_BEHAVIOR_METHODS` in `test/architecture/architecture.spec.ts`)*:
      - `isEnabled(): boolean` — returns `this.milliseconds > 0` (`1.5`, `3.6`, `3.7`).
      - `computeExpiration(sentAt: Date): Date` — validates `sentAt instanceof Date && !Number.isNaN(sentAt.getTime())` (throwing `InvalidSelfEchoSuppressionWindowError` on invalid timestamp) and returns `new Date(sentAt.getTime() + this.milliseconds)` using the injected timestamp (never wall-clock `new Date()`).
  - `NoteOnIndicatorSignal` (`note-on-indicator-signal.vo.ts`) *(existing)*: Immutable VO pairing `buttonId: ButtonId` and `velocity: IndicatorVelocity` (`2.1`, `2.2`, `3.1`, `3.4`, `3.6`).

- **Aggregate Roots & Entities**:
  - `PanelLedConfiguration` (`panel-led-configuration.aggregate.ts`) — **Aggregate Root** *(extended)*: Owns all four startup Panel LED Configuration settings (`1.1`–`1.6`, `2.1`, `2.2`, `3.1`, `3.6`, `3.7`):
    - Read-only getters:
      - `ledOnVelocity: IndicatorVelocity`
      - `ledOffVelocity: IndicatorVelocity`
      - `targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined` (`undefined` when omitted/blank/unreadable -> default loopback exclusion)
      - `selfEchoSuppressionWindow: SelfEchoSuppressionWindow` (defaults to `SelfEchoSuppressionWindow.defaultWindow()` = `250 ms`)
    - Factories (trailing optional parameters preserve clean backward compatibility with existing callers):
      - `static create(ledOnVelocity: IndicatorVelocity, ledOffVelocity: IndicatorVelocity, targetOutputDeviceFilter?: MidiOutputDeviceFilter, selfEchoSuppressionWindow: SelfEchoSuppressionWindow = SelfEchoSuppressionWindow.defaultWindow()): PanelLedConfiguration`
      - `static reconstitute(ledOnVelocity: IndicatorVelocity, ledOffVelocity: IndicatorVelocity, targetOutputDeviceFilter?: MidiOutputDeviceFilter, selfEchoSuppressionWindow: SelfEchoSuppressionWindow = SelfEchoSuppressionWindow.defaultWindow()): PanelLedConfiguration`
      - `static defaultConfiguration(): PanelLedConfiguration` returning `PanelLedConfiguration.create(IndicatorVelocity.DEFAULT_ON, IndicatorVelocity.DEFAULT_OFF, undefined, SelfEchoSuppressionWindow.defaultWindow())`.
    - `resolveVelocityForLightState(lightState: LightState): IndicatorVelocity`: unchanged exhaustive `switch` with `never` check (`2.1`, `2.2`).
    - `equals(other: PanelLedConfiguration): boolean`: structural equality across all four fields.

- **Domain Events / Pipeline Types / Exceptions**:
  - **Reused Domain Events & Pipeline Types** *(owned by `light-control`; zero changes required)*:
    - `CommandId`, `CommandStoredEvent`, and `LightToggledEvent` (`2.1`–`2.4`, `3.5`).
  - **Domain Exceptions (`src/domain/model/errors.ts`)**:
    - `InvalidIndicatorVelocityError` (`errorCode = 'INVALID_INDICATOR_VELOCITY'`) *(existing)*
    - `InvalidMidiOutputDeviceFilterError` (`errorCode = 'INVALID_MIDI_OUTPUT_DEVICE_FILTER'`) *(new, `1.4`)*
    - `InvalidSelfEchoSuppressionWindowError` (`errorCode = 'INVALID_SELF_ECHO_SUPPRESSION_WINDOW'`) *(new, `1.5`, `1.6`)*

#### Domain Services (`src/domain/services/`)

- `None`. Velocity resolution belongs on `PanelLedConfiguration`, filter matching on `MidiOutputDeviceFilter`, and window expiration calculation on `SelfEchoSuppressionWindow`; OS-specific loopback port name recognition (`iac driver`, `midi through`, etc.) is an infrastructure ACL concern placed in `MidiHardwareOutputAdapter`.

### Ports (`src/ports/`)

`ports/in` and `ports/out` depend strictly on `domain/model` + TypeScript stdlib, remain mutually independent, expose typed domain VOs/Aggregates (zero raw `string`/`number` primitives in domain signatures), and use plain TypeScript interfaces + `Symbol` tokens (zero `@nestjs/*` decorators). No collection/list/search query ports are defined in `requirements.md` (strict scope).

#### Inbound Ports (`src/ports/in/`)

1. `LoadPanelLedConfigurationUseCase` (`load-panel-led-configuration.use-case.ts`, token `LOAD_PANEL_LED_CONFIGURATION_USE_CASE`) — **Requirements `1.1`–`1.6`, `3.1`, `3.2`**:
   - Result contract `LoadedPanelLedConfiguration` *(extended to expose all four independently validated settings)*:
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
2. `ReceiveMidiInputUseCase` (`receive-midi-input.use-case.ts`, token `RECEIVE_MIDI_INPUT_USE_CASE`) — **Requirements `3.6`, `3.7` (extended)**:
   - Extends `MidiInputHandlingResult` discriminated union with:
     ```ts
     | {
         readonly outcome: 'IGNORED_SELF_ECHO';
         readonly buttonId: ButtonId;
       }
     ```
     returned when an incoming triggering `NoteOnMessage` matches a recently delivered positive-velocity Note On Indicator Signal within the active `SelfEchoSuppressionWindow` (`3.6`), without accepting any `ToggleLightCommand` or `AdjustLightIntensityCommand`.

#### Outbound Ports (`src/ports/out/`)

1. `PanelLedConfigurationPort` (`panel-led-configuration.port.ts`) — **Requirements `1.1`–`1.6`**:
   - Result contract `PanelLedConfigurationSettings` *(extending `PanelLedVelocitySettings`)*:
     ```ts
     export interface PanelLedConfigurationSettings {
       readonly ledOnVelocity: IndicatorVelocity;
       readonly ledOffVelocity: IndicatorVelocity;
       readonly targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined;
       readonly selfEchoSuppressionWindow: SelfEchoSuppressionWindow;
     }
     ```
   - `loadPanelLedConfiguration(): Promise<PanelLedConfigurationSettings>`: Reads and validates all four startup settings independently with safe fallback defaults (`127`, `0`, `undefined`, `250 ms`).
2. `PanelLedConfigurationRepository` (`panel-led-configuration.repository.ts`) *(existing)* — **Requirements `1.1`–`1.6`, `2.1`, `2.2`, `3.6`, `3.7`**:
   - Aggregate Root repository for `PanelLedConfiguration` (`save(configuration)` / `get()`).
3. `MidiOutputPort` (`midi-output.port.ts`) *(extended)* — **Requirements `1.4`, `2.1`, `2.2`, `3.1`–`3.4`, `3.6`**:
   - `connectTargetDevices(targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined): Promise<void>`: Connects to all Target MIDI Output Devices matching `targetOutputDeviceFilter` when defined, or all connected MIDI Output Devices excluding recognized MIDI Loopback Devices when `undefined` (`1.4`, `3.1`, `3.2`).
   - `hasConnectedTargetDevices(): boolean`: Reports whether one or more Target MIDI Output Devices are currently connected, preventing self-echo registration when zero target devices are connected (`3.3`, `3.6`).
   - `sendNoteOnIndicator(signal: NoteOnIndicatorSignal): Promise<void>`: Delivers `signal` to every connected Target MIDI Output Device, safely no-oping when zero devices are connected (`3.3`) and isolating per-device delivery failures (`3.4`).
4. `MidiSelfEchoRegistry` (`midi-self-echo-registry.port.ts`, token `MIDI_SELF_ECHO_REGISTRY`) *(new)* — **Requirements `3.6`, `3.7`**:
   - Non-repository runtime registry SPI (pure `domain/model` types only):
     ```ts
     export interface MidiSelfEchoRegistry {
       recordOutboundSignal(
         signal: NoteOnIndicatorSignal,
         expiresAt: Date,
       ): Promise<void>;
       isSuppressedEcho(
         buttonId: ButtonId,
         velocity: MidiVelocity,
         observedAt: Date,
       ): Promise<boolean>;
     }
     ```

### Application Services (`src/application/`)

Pure TypeScript orchestration classes with zero `@nestjs/*` decorators, zero framework/I/O imports, and zero business rules, wired via `useFactory` providers in `src/app.module.ts`.

#### Inbound Use-Case Services (strict 1-to-1 per `ports/in`)

1. `LoadPanelLedConfigurationService` (`load-panel-led-configuration.service.ts`) -> implements `LoadPanelLedConfigurationUseCase` (**Requirements `1.1`–`1.6`, `3.1`, `3.2`**):
   - Injects `PanelLedConfigurationPort`, `PanelLedConfigurationRepository`, and `MidiOutputPort`.
   - Execution sequence:
     1. Calls `const settings = await this.panelLedConfigurationPort.loadPanelLedConfiguration()`.
     2. Constructs `const configuration = PanelLedConfiguration.create(settings.ledOnVelocity, settings.ledOffVelocity, settings.targetOutputDeviceFilter, settings.selfEchoSuppressionWindow)`.
     3. Persists via `await this.panelLedConfigurationRepository.save(configuration)`.
     4. Calls `await this.midiOutputPort.connectTargetDevices(configuration.targetOutputDeviceFilter)` so Target MIDI Output Device selection is **deterministically applied right after configuration loads** (eliminating any concurrent `OnModuleInit` race between loading `targetOutputDeviceFilter` and opening MIDI output ports).
     5. Returns `{ ledOnVelocity, ledOffVelocity, targetOutputDeviceFilter, selfEchoSuppressionWindow }`.

2. `ReceiveMidiInputService` (`receive-midi-input.service.ts`) -> implements `ReceiveMidiInputUseCase` (**Requirements `3.6`, `3.7`**, preserving all `light-control` requirements):
   - Injects `MidiSelfEchoRegistry` alongside its existing dependencies (all wired in `AppModule` and `InboundPortTestSupport`).
   - Execution order in `execute(input: MidiInput)`:
     1. Resolves `triggeringButtonId = this.midiInputTriggerPolicy.resolveTriggeringButtonId(input)`; returns `{ outcome: 'IGNORED_NON_TRIGGERING' }` if `undefined` (Note Off, Unsupported, or Note On with velocity `0`).
     2. **Self-echo check BEFORE both intensity-button and toggle-button routing (`3.6`, `3.7`)**:
        - When `input.kind === 'NOTE_ON'`, awaits `this.midiSelfEchoRegistry.isSuppressedEcho(triggeringButtonId, input.velocity, this.clockPort.now())`.
        - If `true`: logs `buttonId` and `velocity` via `console.info` and immediately returns `{ outcome: 'IGNORED_SELF_ECHO', buttonId: triggeringButtonId }` without loading `LightCatalog`, accepting any `ToggleLightCommand` or `AdjustLightIntensityCommand`, publishing any `CommandStoredEvent`, or calling the Hue Bridge (`3.6`).
        - If `false` (different button, different velocity, expired window, `0 ms` window, or zero target devices connected on outbound send): proceeds immediately to intensity-button routing and toggle-button routing with zero delay or interference (`3.7`).

#### Async Event Handlers (no `ports/in`)

1. `SyncMidiPanelIndicatorAsyncHandler` (`sync-midi-panel-indicator.async-handler.ts`) — **Requirements `2.1`–`2.4`, `3.1`, `3.3`–`3.7`**:
   - Implements zero `ports/in` interfaces (enforced by `test/architecture/architecture.spec.ts`).
   - Subscribed at `src/app.module.ts` to `LightToggledEvent` via `InProcessAsyncEventBusAdapter.subscribeToLightToggled((event) => syncHandler.handle(event))`.
   - Injects `PanelLedConfigurationRepository`, `MidiOutputPort`, `MidiSelfEchoRegistry`, and `ClockPort` (plus optional `maxProcessedCommandIds = 10_000`).
   - **Idempotency by `CommandId` (`3.5`)**: Unchanged `inFlightCommandIds` (released in `finally`) + bounded FIFO `processedCommandIds` (`10_000` capacity).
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
     6. Records `commandIdKey` in bounded `processedCommandIds` and logs `CommandId`, `buttonId`, `newState`, and `velocity` via `console.info`.
   - **Fault Isolation (`3.4`, `3.5`)**: Entire body wrapped in `try/catch/finally` (never rethrows, never crashes the event bus or affects `ToggleLightCommand` `CommandStatus`).
   - **`2.3` & `2.4` by construction**: `ToggleLightCommandAsyncHandler` remains untouched and emits `LightToggledEvent` strictly on `PROCESSED` toggles.

### Adapters (`src/adapters/`)

#### Driving Adapters (`src/adapters/in/`)

All driving adapters depend strictly on `ports/in` and `domain/model`; they never import `adapters/out`, `ports/out`, or concrete `application` classes.

1. **MIDI Panel Feedback Startup Adapter (`src/adapters/in/lifecycle/midi-panel-feedback-startup.adapter.ts`)** — **Requirements `1.1`–`1.6`, `3.1`, `3.2`**:
   - `@Injectable()` class implementing NestJS `OnModuleInit`.
   - Injects **only** `@Inject(LOAD_PANEL_LED_CONFIGURATION_USE_CASE) private readonly loadPanelLedConfigurationUseCase: LoadPanelLedConfigurationUseCase`.
   - In `onModuleInit()`, awaits `this.loadPanelLedConfigurationUseCase.execute()` (which loads all 4 settings, persists `PanelLedConfiguration`, and connects Target MIDI Output Devices deterministically in one ordered step) and logs `ledOnVelocity`, `ledOffVelocity`, `targetOutputDeviceFilter` (`<none (excluding loopback devices)>` when omitted), and `selfEchoSuppressionWindow` via NestJS `Logger`.

2. **Light Control Startup Adapter (`src/adapters/in/lifecycle/light-control-startup.adapter.ts`)** *(unchanged)*:
   - Remains 100% decoupled from `midi-panel-feedback`.
   - `onModuleInit()` loads Light Control configuration in Phase 1; `onApplicationBootstrap()` replays persisted `PENDING` commands in Phase 2 strictly after all `OnModuleInit` hooks (including `MidiPanelFeedbackStartupAdapter.onModuleInit()`, which has already loaded `PanelLedConfiguration` and connected Target MIDI Output Devices) have completed.

*(No REST controller or OpenAPI changes: no HTTP endpoints are in scope.)*

#### Driven Adapters (`src/adapters/out/`)

All driven adapters are pure TypeScript classes with **zero `@nestjs/*` imports**, zero `adapters/in`, zero `ports/in`, zero `application`, and zero `generated/openapi` imports, wired in `src/app.module.ts`.

1. **Configuration & Persistence Adapters (`src/adapters/out/persistence/`)**:
   - `EnvPanelLedConfigAdapter` (`env-panel-led-config.adapter.ts`) — **Requirements `1.1`–`1.6`**:
     - Implements `PanelLedConfigurationPort`.
     - Accepts four independent per-field reader callbacks (zero direct `process.env` reads inside the adapter):
       ```ts
       export interface EnvPanelLedConfigSource {
         readonly readLedOnVelocity?: () => string | undefined;
         readonly readLedOffVelocity?: () => string | undefined;
         readonly readTargetOutputDeviceFilter?: () => string | undefined;
         readonly readSelfEchoSuppressionMs?: () => string | undefined;
       }
       ```
     - Evaluates each of the four settings in its **own independent `try/catch` block** so a missing, unreadable, blank, or invalid value on any setting falls back strictly to that setting's default without failing startup or overriding any other valid setting (`1.2`, `1.3`, `1.4`, `1.6`):
       1. `MIDI_PANEL_LED_ON_VELOCITY`: strict base-10 integer (`/^-?\d+$/`) validated by `IndicatorVelocity.create(...)` (`0..127`); fallback `IndicatorVelocity.DEFAULT_ON` (`127`).
       2. `MIDI_PANEL_LED_OFF_VELOCITY`: strict base-10 integer (`/^-?\d+$/`) validated by `IndicatorVelocity.create(...)` (`0..127`); fallback `IndicatorVelocity.DEFAULT_OFF` (`0`).
       3. `MIDI_PANEL_OUTPUT_DEVICE_FILTER` *(fallback env var `MIDI_OUTPUT_PORT_NAME_PREFIX`)*: omitted / `undefined` / blank whitespace -> `undefined` (default loopback exclusion, silent when omitted or blank); reader throws or non-string -> logs warning via `console.warn` and falls back to `undefined`; non-blank string -> `MidiOutputDeviceFilter.create(rawValue)` (`1.4`).
       4. `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS`: omitted / `undefined` -> `SelfEchoSuppressionWindow.DEFAULT` (`250 ms`, silent); reader throws, non-string, blank/whitespace, fails strict base-10 integer (`/^-?\d+$/`), or fails `SelfEchoSuppressionWindow.create(Number(trimmed))` (negative or unsafe integer) -> logs warning via `console.warn` and falls back to `SelfEchoSuppressionWindow.DEFAULT` (`250 ms`); `'0'` -> `SelfEchoSuppressionWindow.DISABLED` (`0 ms`) (`1.5`, `1.6`).
   - `InMemoryPanelLedConfigurationRepository` (`in-memory-panel-led-configuration.repository.ts`) — **Requirements `1.1`–`1.6`, `2.1`, `2.2`, `3.6`, `3.7`**:
     - Per-instance in-memory AR repository initialized to `PanelLedConfiguration.defaultConfiguration()`, reconstituting all four fields defensively on `save(...)` and `get()`.
   - `InMemoryMidiSelfEchoRegistry` (`in-memory-midi-self-echo-registry.ts`) *(new)* — **Requirements `3.6`, `3.7`**:
     - Pure TypeScript class implementing `MidiSelfEchoRegistry` (zero `@nestjs/*` imports, zero wall-clock `Date.now()`).
     - Stores `Map<string, number>` keyed by `` `${buttonId.value}:${velocity.value}` `` -> `expiresAt.getTime()` (bounded naturally by MIDI protocol space to at most `128 * 127` entries).
     - `recordOutboundSignal(signal, expiresAt)`:
       - Ignores `signal.velocity.value === 0` or invalid `expiresAt` (`Number.isNaN(expiresAt.getTime())`) safely.
       - Keeps the **latest** expiration timestamp per `(buttonId, velocity)` key (`Math.max(existing, expiresAtMs)`) so overlapping sends never shorten an active suppression window.
     - `isSuppressedEcho(buttonId, velocity, observedAt)`:
       - Returns `false` if `Number.isNaN(observedAt.getTime())`.
       - Prunes all entries where `entryExpiresAtMs < observedAtMs` (strictly expired).
       - Looks up `` `${buttonId.value}:${velocity.value}` ``: returns `true` iff present and `observedAtMs <= entryExpiresAtMs`.
       - **Does NOT remove on first match**: retains the entry until `expiresAt` so multiple simultaneous/rapid loopback echoes from a single LED update (e.g., 2–4 hardware/OS echoes within milliseconds) are **all** suppressed (`3.6`), while any input after `expiresAt` is allowed (`3.7`).

2. **In-Process Async Event Bus (`src/adapters/out/events/in-process-async-event-bus.adapter.ts`)** *(unchanged)*:
   - Preserves `publish(event)`, `subscribeToCommandStored(handler)`, and fault-isolated `subscribeToLightToggled(handler)`.

3. **Hardware MIDI Output Adapter (`src/adapters/out/midi/midi-hardware-output.adapter.ts`)** — **Requirements `1.4`, `2.1`, `2.2`, `3.1`–`3.4`, `3.6`**:
   - Pure TypeScript class implementing `MidiOutputPort` using the already-approved `midi` `^2.0.0` library (**zero `@nestjs/*` imports**).
   - Recognized OS software MIDI Loopback Device name patterns (case-insensitive substring match; confined to `adapters/out` ACL):
     ```ts
     const RECOGNIZED_LOOPBACK_PORT_PATTERNS: ReadonlyArray<string> = [
       'iac driver',
       'midi through',
       'loopmidi',
       'loopbe',
       'virtual midi',
     ];
     ```
   - Options contract:
     ```ts
     export interface MidiHardwareOutputAdapterOptions {
       readonly midiOutputEnabled: boolean;
       readonly targetOutputDeviceFilter?: MidiOutputDeviceFilter;
       readonly portNamePrefix?: string; // backward-compatible fallback when targetOutputDeviceFilter is omitted
     }
     ```
   - Target device connection & introspection:
     - `connectTargetDevices(targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined): Promise<void>`: updates `this.targetOutputDeviceFilter = targetOutputDeviceFilter`, invokes `this.initializePorts()`, and resolves cleanly.
     - `hasConnectedTargetDevices(): boolean`: returns `this.connectedPorts.length > 0` (`3.3`, `3.6`).
     - `initializePorts(): void`:
       - Calls `this.closePorts()` first (idempotent, zero native handle leaks).
       - If `!this.midiOutputEnabled`, logs info and returns cleanly with `0` connected ports.
       - Enumerates OS MIDI output ports via a temporary `new midi.Output()` probe (closing probe in `finally`; on enumeration error logs error and returns cleanly with `0` connected ports per `3.2`).
       - **Target MIDI Output Device selection (`1.4`, `3.1`)**:
         - When `this.targetOutputDeviceFilter !== undefined`: selects all discovered ports where `this.targetOutputDeviceFilter.matchesDeviceName(port.portName)` (case-insensitive substring match; permits explicitly targeting a loopback device only when explicitly named by the configured filter).
         - When `this.targetOutputDeviceFilter === undefined`: excludes discovered ports matching `isRecognizedLoopbackPort(port.portName)` (logging info for each excluded loopback port) and selects all remaining connected MIDI Output Devices (`1.4`, `3.1`).
       - If zero Target MIDI Output Devices match, logs warning via `console.warn` and returns cleanly without failing startup (`3.2`).
       - Opens each matching port independently inside `try/catch`, isolating individual port open failures (`3.4`).
     - `sendNoteOnIndicator(signal: NoteOnIndicatorSignal): Promise<void>`: unchanged safe no-op on 0 connected ports (`3.3`), `[0x90, buttonId, velocity]` encoding (`2.1`, `2.2`, `3.1`), active OS port snapshot check, per-port `try/catch`, and stale disconnected port pruning (`3.4`).
     - `closePorts(): void`: unchanged clean teardown on `OnModuleDestroy`.

#### Composition Root (`src/app.module.ts`)

Wires providers in `AppModule` while keeping all `@nestjs/*` lifecycle hooks confined to `src/adapters/in/` and `src/app.module.ts`:
- `PANEL_LED_CONFIGURATION_PORT` -> `EnvPanelLedConfigAdapter` with 4 independent `ConfigService.get<string>(...)` readers:
  - `readLedOnVelocity`: `MIDI_PANEL_LED_ON_VELOCITY`
  - `readLedOffVelocity`: `MIDI_PANEL_LED_OFF_VELOCITY`
  - `readTargetOutputDeviceFilter`: `configService.get<string>('MIDI_PANEL_OUTPUT_DEVICE_FILTER') ?? configService.get<string>('MIDI_OUTPUT_PORT_NAME_PREFIX')` *(primary operator env var with seamless backward compatibility for existing `MIDI_OUTPUT_PORT_NAME_PREFIX`)*
  - `readSelfEchoSuppressionMs`: `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS`
- `PANEL_LED_CONFIGURATION_REPOSITORY` -> `InMemoryPanelLedConfigurationRepository`.
- `MIDI_SELF_ECHO_REGISTRY` -> `InMemoryMidiSelfEchoRegistry` (shared singleton per `AppModule` instance between `SyncMidiPanelIndicatorAsyncHandler` and `ReceiveMidiInputService`).
- `MIDI_HARDWARE_OUTPUT_ADAPTER` -> `MidiHardwareOutputAdapter` configured with `{ midiOutputEnabled: resolveMidiOutputEnabled(configService) }` (target device filter is applied deterministically via `LoadPanelLedConfigurationService` -> `connectTargetDevices(...)` during `OnModuleInit`).
- `MIDI_OUTPUT_PORT` -> `useExisting: MIDI_HARDWARE_OUTPUT_ADAPTER`.
- `MIDI_OUTPUT_LIFECYCLE` -> Composition-root teardown provider (`OnModuleDestroy` only) calling `midiHardwareOutputAdapter.closePorts()` on shutdown (port initialization now runs strictly inside `MidiPanelFeedbackStartupAdapter.onModuleInit()` -> `LoadPanelLedConfigurationUseCase.execute()` so `targetOutputDeviceFilter` is guaranteed loaded before ports are opened, eliminating any concurrent `OnModuleInit` race).
- `SYNC_MIDI_PANEL_INDICATOR_ASYNC_HANDLER` -> `SyncMidiPanelIndicatorAsyncHandler(panelLedConfigurationRepository, midiOutputPort, midiSelfEchoRegistry, clockPort)` subscribed to `InProcessAsyncEventBusAdapter.subscribeToLightToggled(...)`.
- `LOAD_PANEL_LED_CONFIGURATION_USE_CASE` -> `LoadPanelLedConfigurationService(panelLedConfigurationPort, panelLedConfigurationRepository, midiOutputPort)`.
- `RECEIVE_MIDI_INPUT_USE_CASE` -> `ReceiveMidiInputService(..., midiSelfEchoRegistry)`.
- **Deterministic Two-Phase Startup Lifecycle**:
  1. **`OnModuleInit` (Phase 1 — Config Load & Target MIDI Output Connection)**: `LightControlStartupAdapter.onModuleInit()` loads `LightCatalog`, Button Mappings, and Intensity Control Config; `MidiPanelFeedbackStartupAdapter.onModuleInit()` loads all 4 Panel LED Configuration settings, saves `PanelLedConfiguration`, and connects Target MIDI Output Devices via `connectTargetDevices(targetOutputDeviceFilter)`.
  2. **`OnApplicationBootstrap` (Phase 2 — Recovery Replay & MIDI Input Activation)**: `LightControlStartupAdapter.onApplicationBootstrap()` replays persisted `PENDING` commands and `MidiHardwareInputAdapter.onApplicationBootstrap()` opens hardware MIDI input ports strictly after Phase 1 completes.

Runtime environment variables (all optional; zero breaking changes to existing env vars):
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
| 1.2 | `MIDI_PANEL_LED_ON_VELOCITY` is missing, unreadable, blank, non-integer, `< 0`, or `> 127` at startup | `InvalidIndicatorVelocityError` caught internally by `EnvPanelLedConfigAdapter`; falls back to `IndicatorVelocity.DEFAULT_ON` (`127`) | Warning logged (when invalid/unreadable); startup continues; all other valid settings preserved untouched |
| 1.3 | `MIDI_PANEL_LED_OFF_VELOCITY` is missing, unreadable, blank, non-integer, `< 0`, or `> 127` at startup | `InvalidIndicatorVelocityError` caught internally by `EnvPanelLedConfigAdapter`; falls back to `IndicatorVelocity.DEFAULT_OFF` (`0`) | Warning logged (when invalid/unreadable); startup continues; all other valid settings preserved untouched |
| 1.4 | Target MIDI Output Device filter is non-blank vs missing, unreadable, or blank at startup | Valid trimmed value wrapped in `MidiOutputDeviceFilter`; missing/unreadable/blank falls back to `undefined` (`InvalidMidiOutputDeviceFilterError` never escapes startup) | Non-blank filter selects matching connected devices only (case-insensitive substring); `undefined` selects all connected non-loopback devices; warning logged on unreadable; other valid settings preserved untouched |
| 1.5 | Startup loads valid `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS` (non-negative integer, default `250 ms`, `0 ms` disables) | `SelfEchoSuppressionWindow` stored on `PanelLedConfiguration` | Startup succeeds; `0 ms` disables self-echo recording/suppression |
| 1.6 | `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS` is missing, unreadable, blank, non-integer, or negative at startup | `InvalidSelfEchoSuppressionWindowError` caught internally by `EnvPanelLedConfigAdapter`; falls back to `SelfEchoSuppressionWindow.DEFAULT` (`250 ms`) | Warning logged (when invalid/unreadable); startup continues; all other valid settings preserved untouched |
| 2.3 | `ToggleLightCommand` fails during execution (Hue Bridge `GET`/`PUT` failure or unmapped button on replay) | `ToggleLightCommandAsyncHandler` marks command `FAILED` and emits `ToggleLightCommandFailedEvent` (no `LightToggledEvent`) | `SyncMidiPanelIndicatorAsyncHandler` is never triggered; zero Note On Indicator Signals emitted and zero echo entries recorded |
| 2.4 | Incoming MIDI Input or remote `ToggleLightCommand` is rejected or ignored without changing Light State | `IGNORED_*` result or `400`/`404` intake error in Light Control (no `LightToggledEvent`) | `SyncMidiPanelIndicatorAsyncHandler` is never triggered; zero Note On Indicator Signals emitted |
| 3.1 | Button Indicator Light update triggered for a mapped Button Identifier and Indicator Velocity | `NoteOnIndicatorSignal` delivered to every connected Target MIDI Output Device | Excludes recognized MIDI Loopback Devices when no filter is configured; targets only matching devices when filter is configured |
| 3.2 | Zero Target MIDI Output Devices connected (or OS MIDI enumeration fails) at startup | `MidiHardwareOutputAdapter.connectTargetDevices(...)` leaves `connectedPorts` empty | Warning/error logged; application starts cleanly; Light Control operates unimpaired |
| 3.3 | Button Indicator Light update triggered while zero Target MIDI Output Devices are connected | `hasConnectedTargetDevices()` is `false` (no self-echo recorded); `sendNoteOnIndicator(...)` safely returns as a no-op | No crash or error; Hue Light state and `ToggleLightCommand` `PROCESSED` status remain unaffected |
| 3.4 | Delivering a Note On Indicator Signal to one connected Target MIDI Output Device fails (native send throw or port disconnected from OS port snapshot) | Per-port failure isolated in `MidiHardwareOutputAdapter` (error logged; stale disconnected handle closed and pruned); outer error boundary in `SyncMidiPanelIndicatorAsyncHandler` | Delivery to all remaining connected Target MIDI Output Devices proceeds; subsequent updates continue working; Hue Light state and `ToggleLightCommand` `PROCESSED` status remain unaffected and unreverted |
| 3.5 | Duplicate or concurrent `LightToggledEvent` dispatched for the same `CommandId`, or unexpected failure inside feedback handler | Idempotent no-op via `inFlightCommandIds` + bounded `processedCommandIds` in `SyncMidiPanelIndicatorAsyncHandler`; fault-isolated error boundaries | At most one Note On Indicator Signal delivered per connected Target MIDI Output Device per `CommandId`; Toggle Light Command processing is never disrupted |
| 3.6 | Outbound Note On Indicator Signal with velocity `> 0` delivered to `>= 1` connected Target MIDI Output Devices, followed by matching `(buttonId, velocity)` Note On Message on MIDI Input within `SelfEchoSuppressionWindow` | `ReceiveMidiInputService` returns `{ outcome: 'IGNORED_SELF_ECHO', buttonId }` | Self-echo suppressed (including multiple rapid echoes within the window) without accepting a Toggle Light Command or Adjust Light Intensity Command and without calling the Hue Bridge |
| 3.7 | Incoming Note On Message has a different `ButtonId`, non-matching `velocity`, arrives after `SelfEchoSuppressionWindow` elapses, or `SelfEchoSuppressionWindow` is `0 ms` | `MidiSelfEchoRegistry.isSuppressedEcho(...)` returns `false` | Normal MIDI Input handling proceeds immediately without delay or interference |

## Testing Strategy

- **Inbound Boundary Tests (Default)**:
  - **Real Virtual MIDI Device Stub (`test/support/midi-virtual-device-stub.ts`)**: Reuses existing real `node-midi` virtual ports (`new midi.Input().openVirtualPort(portName)`), supporting both prefix-based virtual devices (`createWithPrefix`) and explicit custom-named virtual devices (`MidiVirtualDeviceStub.create('IAC Driver ...')`, `'Midi Through ...'`, `'Launchpad Mini MK3 LPMiniMK3 MIDI ...'`) to exercise real OS loopback exclusion and substring/case-insensitive filter matching over real OS MIDI transport with zero mocks.
  - **Shared Inbound-Port Harness (`test/ports/in/inbound-port-test-support.ts`)**: Extended backward-compatibly to wire real `InMemoryMidiSelfEchoRegistry` into both `SyncMidiPanelIndicatorAsyncHandler` (with `this._clock`) and `ReceiveMidiInputService`, pass `this._midiHardwareOutputAdapter` to `LoadPanelLedConfigurationService`, and extend `PanelLedConfigOverrides` / `InboundPortTestSupportOptions` with:
    - `readTargetOutputDeviceFilter?: () => string | undefined` (falling back to `() => this.midiOutputPortNamePrefix` when `midiOutputPortNamePrefix` is supplied and `readTargetOutputDeviceFilter` is not explicitly set, preserving 100% compatibility with all existing tests while allowing explicit unfiltered tests when both are omitted)
    - `readSelfEchoSuppressionMs?: () => string | undefined`
  - **Inbound Port Suites (`test/ports/in/`)** *(1-to-1 EARS traceability; invoke `ports/in` exclusively; assert getters, Hue stub state, persisted command store, and real virtual MIDI stub messages via `waitForCondition` polling; never call domain behavior methods directly)*:
    - `test/ports/in/load-panel-led-configuration.use-case.spec.ts` (**EARS `1.1`–`1.6`**):
      - `1.1`–`1.3`: Existing LED On/Off Velocity valid/default/independent fallback tests (asserting all four fields remain preserved independently).
      - `1.4`: Non-blank trimmed Target MIDI Output Device filter loads cleanly (`targetOutputDeviceFilter?.value`); missing, `undefined`, unreadable (throwing reader), empty (`''`), and whitespace-only (`'   '`) filter resolves to `undefined` without failing startup and while preserving valid LED On/Off Velocities and Self-Echo Suppression Window.
      - `1.5`: Omitted Self-Echo Suppression Window defaults to `250 ms`; valid custom positive integer (`'500'`, `' 120 '`) and `'0'` (disabling suppression) load cleanly (`selfEchoSuppressionWindow.milliseconds`).
      - `1.6`: Unreadable (throwing reader), empty (`''`), whitespace-only (`'   '`), decimal (`'250.5'`), non-numeric (`'abc'`), hex (`'0xfa'`), scientific notation (`'2e2'`), and negative (`'-1'`, `'-250'`) Self-Echo Suppression Window falls back to `250 ms` without failing startup and while preserving valid LED On/Off Velocities and Target MIDI Output Device filter.
    - `test/ports/in/midi-panel-feedback.spec.ts` (**EARS `1.4`, `2.1`–`2.4`, `3.1`–`3.7`**):
      - `2.1`–`2.4`, `3.1`–`3.5`: Existing full-suite assertions preserved (note: the existing `3.4` follow-up toggle uses a human press velocity distinct from the `ledOnVelocity` of `100`, e.g., `90`, because matching velocity `100` within `250 ms` is now classified as a self-echo per `3.6`).
      - `1.4`, `3.1` **(Target Filtering & Default Loopback Exclusion)**:
        - **Unfiltered default loopback exclusion**: With both a real non-loopback virtual device (e.g., `midi-panel-feedback-panel-<uuid>`) and recognized loopback-named virtual devices (e.g., `IAC Driver midi-panel-feedback-<uuid>`, `Midi Through midi-panel-feedback-<uuid>`) registered and NO filter configured (omitted and blank `'   '`), `LoadPanelLedConfigurationUseCase.execute()` connects to the non-loopback device and excludes the loopback devices; toggling delivers `[0x90, 64, 127]` to the non-loopback device and zero messages to the loopback devices.
        - **Explicit filter matching (case-insensitive substring & explicit loopback targeting)**: Configuring a non-blank filter (e.g., mid-string case-insensitive substring matching only one of two connected non-loopback devices, OR explicitly matching an `IAC Driver ...` virtual device) delivers Note On Indicator Signals strictly to the matching Target MIDI Output Device(s) and zero messages to non-matching devices.
      - `3.6` **(Self-Echo Suppression)**:
        - After toggling light 1 `OFF -> ON` (delivering `[0x90, 64, 127]` to a connected Target MIDI Output Device), immediately sending one or multiple rapid incoming `NoteOnMessage(64, 127)` events via `ReceiveMidiInputUseCase` returns `{ outcome: 'IGNORED_SELF_ECHO', buttonId: ButtonId(64) }` for EVERY echo, persists zero new `ToggleLightCommand`s, and leaves Hue Bridge state `ON` unchanged.
        - Also verifies OFF toggles with a positive custom `ledOffVelocity` (e.g., `14`) suppress incoming `NoteOnMessage(64, 14)` echoes, and verifies self-echo suppression runs before intensity-button routing when a signal is delivered for an intensity-mapped button (zero `AdjustLightIntensityCommand`s accepted).
        - Verifies zero-connected-device guard (`3.3`, `3.6`): when 0 Target MIDI Output Devices are connected, toggling light 1 `OFF -> ON` does NOT record a self-echo entry, so an immediate `NoteOnMessage(64, 127)` is `ACCEPTED` normally.
      - `3.7` **(Non-Suppression Conditions)**:
        - Within an active window after delivering `[0x90, 64, 127]`:
          - Incoming `NoteOnMessage(127, 127)` (different `ButtonId`, same velocity) -> `ACCEPTED` immediately.
          - Incoming `NoteOnMessage(64, 100)` (same `ButtonId`, different velocity) -> `ACCEPTED` immediately.
        - **Window expiration (zero `setTimeout` in `*.spec.ts`)**: With a short configured window (`readSelfEchoSuppressionMs: () => '40'`), verifies an immediate `NoteOnMessage(64, 127)` returns `IGNORED_SELF_ECHO`, then polls via `waitForCondition` until `receiveMidiInputUseCase.execute(NoteOnMessage(64, 127))` returns `outcome === 'ACCEPTED'`, and asserts the resulting toggle command reaches `PROCESSED` and flips the Hue Light `OFF`.
        - **`0 ms` disables suppression**: With `readSelfEchoSuppressionMs: () => '0'`, after delivering `[0x90, 64, 127]`, an immediate `NoteOnMessage(64, 127)` returns `ACCEPTED` and toggles the Hue Light `OFF`.
  - **Complex Pure Domain Unit Tests**: `None`. All domain rules (`0..127` velocity validation, non-blank filter substring matching, non-negative ms window expiration math, exhaustive `LightState` velocity lookup) are straightforward and thoroughly verified through inbound-boundary tests.
  - **Real `AppModule` Lifecycle & End-to-End Integration Tests (`test/adapters/in/lifecycle/midi-panel-feedback.spec.ts`)**:
    - Extends managed env vars with `MIDI_PANEL_OUTPUT_DEVICE_FILTER` and `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS`.
    - Verifies real `AppModule` startup with `MIDI_PANEL_OUTPUT_DEVICE_FILTER` (case-insensitive substring selection) vs omitted/blank filter (default loopback exclusion on a real `IAC Driver ...` virtual port alongside a non-loopback virtual port) (`1.4`, `3.1`).
    - Verifies `MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS` loading, invalid fallback (`'-10'` -> `250 ms` preserving valid velocities and filter), `'0'` disabling suppression, and real end-to-end echo suppression via `RECEIVE_MIDI_INPUT_USE_CASE` resolved from `AppModule` after an HTTP `POST /midi/flip` (`1.5`, `1.6`, `3.6`, `3.7`).
  - **HTTP APIs (`adapters.in.rest`)**: No new HTTP endpoints or OpenAPI changes (`src/api/midi-server-api.yaml` unchanged); all existing `test/adapters/in/rest/light-control.controller.spec.ts` tests remain green and untouched.
- **Real Wiring & External Systems**:
  - **Standard infrastructure**: `None` (local JSON files in per-test temp directories; in-memory `PanelLedConfigurationRepository` and `InMemoryMidiSelfEchoRegistry`; no external DB or broker).
  - **External HTTP APIs**: Existing wire-level `HueBridgeHttpStub` (`node:http` bound to `127.0.0.1:0`).
  - **External MIDI Output Transport**: Real OS virtual MIDI devices via `test/support/midi-virtual-device-stub.ts` (`node-midi` `midi.Input.openVirtualPort(...)`) exercised through the real `MidiHardwareOutputAdapter` (`midi.Output`).
- **Architecture Tests (`test/architecture/architecture.spec.ts`)**:
  - Update `FORBIDDEN_DOMAIN_BEHAVIOR_METHODS` to include `'isEnabled'`, `'computeExpiration'`, and `'matchesDeviceName'`.
  - Existing automated TypeScript Compiler API checks continue enforcing cycle-free 4-layer hexagonal dependencies, pure `domain`, zero `@nestjs/*` in `domain`/`ports`/`application`/`adapters/out` (including `InMemoryMidiSelfEchoRegistry` and `MidiHardwareOutputAdapter`), strict 1-to-1 `ports/in` -> `application` cardinality, zero `ports/in` on `SyncMidiPanelIndicatorAsyncHandler`, zero isolated unit tests, zero `jest.mock`/`jest.spyOn`/`jest.fn`, and zero direct `setTimeout` in `*.spec.ts`.

## Build & Compatibility Notes

- **Zero New Dependencies & Zero Sensitive-File Changes**: Requires zero modifications to `package.json`, `package-lock.json`, `tsconfig.json`, `Dockerfile`, or `compose.yaml`.
- **Zero OpenAPI / REST Changes**: `src/api/midi-server-api.yaml`, `generated/openapi/midi-server-api.d.ts`, `scripts/generate-openapi-types.mjs`, and `docs/api-examples.md` remain completely unchanged.
- **Zero Modifications to `ToggleLightCommandAsyncHandler`**: Decouples strictly via the existing `LightToggledEvent` published on `InProcessAsyncEventBusAdapter`.
- **Backward Compatibility**:
  - `MIDI_OUTPUT_PORT_NAME_PREFIX` remains supported as a fallback when `MIDI_PANEL_OUTPUT_DEVICE_FILTER` is unset, keeping all existing Slice 1–4 lifecycle tests and env configs working seamlessly.
  - Existing EARS `3.4` test in `test/ports/in/midi-panel-feedback.spec.ts` (which coincidentally sent a follow-up `NoteOnMessage(64, 100)` immediately after delivering `ledOnVelocity = 100`) must be updated to use a distinct human press velocity (e.g., `90`) or distinct `ledOnVelocity` (e.g., `105`), reflecting EARS `3.6`.
