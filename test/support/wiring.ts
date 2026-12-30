import { InProcessAsyncEventBusAdapter } from '../../src/adapters/out/events/in-process-async-event-bus.adapter';
import { ConsoleLoggerAdapter } from '../../src/adapters/out/system/console-logger.adapter';
import { SystemClockAdapter } from '../../src/adapters/out/system/system-clock.adapter';
import { UuidCommandIdGeneratorAdapter } from '../../src/adapters/out/system/uuid-command-id-generator.adapter';
import {
  createLightControlGraph,
  type LightControlGraph,
} from '../../src/composition/light-control.wiring';
import {
  createMidiPanelFeedbackGraph,
  type MidiPanelFeedbackGraph,
} from '../../src/composition/midi-panel-feedback.wiring';
import type { ButtonId } from '../../src/domain/model/shared/button-id.vo';
import type { CommandId } from '../../src/domain/model/shared/command-id.vo';
import { CommandKind } from '../../src/domain/model/shared/command-kind.vo';
import { CommandStoredEvent } from '../../src/domain/model/shared/command-stored.event';
import type { LightId } from '../../src/domain/model/shared/light-id.vo';
import type { LightState } from '../../src/domain/model/shared/light-state.vo';
import type { HoldToDimLightTurnedOnEvent } from '../../src/domain/model/shared/hold-to-dim-light-turned-on.event';
import { LightToggledEvent } from '../../src/domain/model/shared/light-toggled.event';
import type { MappedLightStatesSynchronizedEvent } from '../../src/domain/model/shared/mapped-light-states-synchronized.event';
import type { LoadLightControlConfigurationUseCase } from '../../src/ports/in/light-control/load-light-control-configuration.use-case';
import type { ReceiveMidiInputUseCase } from '../../src/ports/in/light-control/receive-midi-input.use-case';
import type { ReplayPendingAdjustLightIntensityCommandsUseCase } from '../../src/ports/in/light-control/replay-pending-adjust-light-intensity-commands.use-case';
import type { ReplayPendingToggleLightCommandsUseCase } from '../../src/ports/in/light-control/replay-pending-toggle-light-commands.use-case';
import type { SubmitAdjustLightIntensityCommandUseCase } from '../../src/ports/in/light-control/submit-adjust-light-intensity-command.use-case';
import type { SubmitToggleLightCommandUseCase } from '../../src/ports/in/light-control/submit-toggle-light-command.use-case';
import type { SynchronizeMappedLightStatesUseCase } from '../../src/ports/in/light-control/synchronize-mapped-light-states.use-case';
import type { GetPanelLedConfigurationUseCase } from '../../src/ports/in/midi-panel-feedback/get-panel-led-configuration.use-case';
import type { LoadPanelLedConfigurationUseCase } from '../../src/ports/in/midi-panel-feedback/load-panel-led-configuration.use-case';
import type { LoggerPort } from '../../src/ports/out/shared/logger.port';
import {
  type ButtonMappingFixtureEntry,
  type LightCatalogFixtureEntry,
  type PersistedAdjustLightIntensityCommandRecord,
  type PersistedToggleLightCommandRecord,
  TempLightControlWorkspace,
} from './fixtures';
import { HueBridgeHttpStub } from './hue-bridge-http-stub';

export interface ActiveLightSnapshot {
  readonly lightId: string | undefined;
  readonly selectedAt: Date | undefined;
}

export interface IntensityControlConfigOverrides {
  readonly rawIncreaseButtonId?: string;
  readonly rawDecreaseButtonId?: string;
  readonly rawIntensityStep?: string;
  readonly rawHoldThresholdMs?: string;
  readonly readHoldThresholdMs?: () => string | undefined;
  readonly unreadable?: boolean;
}

export interface LightControlTestHarnessOptions {
  readonly hueApplicationKey?: string;
  readonly allowInsecureTls?: boolean;
  readonly timeoutMs?: number;
  readonly useSelfSignedHttps?: boolean;
  readonly rawIncreaseButtonId?: string;
  readonly rawDecreaseButtonId?: string;
  readonly rawIntensityStep?: string;
  readonly rawHoldThresholdMs?: string;
  readonly readHoldThresholdMs?: () => string | undefined;
  readonly unreadableIntensityConfig?: boolean;
}

/**
 * Modular Light Control inbound-port test harness composing an isolated temporary workspace,
 * a wire-level Philips Hue Bridge HTTP stub, and the shared production pure-TS wiring builder
 * (`createLightControlGraph`) with zero duplicated wiring and zero code mocking.
 */
class ObservingConsoleLogger implements LoggerPort {
  private readonly delegate = new ConsoleLoggerAdapter();
  private readonly _infos: string[] = [];
  private readonly _warnings: string[] = [];

  public get recordedInfos(): ReadonlyArray<string> {
    return [...this._infos];
  }

  public clearRecordedInfos(): void {
    this._infos.length = 0;
  }

  public get recordedWarnings(): ReadonlyArray<string> {
    return [...this._warnings];
  }

  public clearRecordedWarnings(): void {
    this._warnings.length = 0;
  }

  public info(message: string): void {
    this._infos.push(message);
    this.delegate.info(message);
  }

  public warn(message: string): void {
    this._warnings.push(message);
    this.delegate.warn(message);
  }

  public error(message: string): void {
    this.delegate.error(message);
  }
}

export class LightControlTestHarness {
  public readonly workspace: TempLightControlWorkspace;
  public readonly hueApplicationKey: string;
  public readonly hueBridgeStub: HueBridgeHttpStub;

  private _intensityConfigOverrides: IntensityControlConfigOverrides;
  private readonly _logger: ObservingConsoleLogger;
  private readonly _eventBus: InProcessAsyncEventBusAdapter;
  private readonly _clock: SystemClockAdapter;
  private readonly _graph: LightControlGraph;
  private readonly _synchronizedEvents: MappedLightStatesSynchronizedEvent[] =
    [];
  private readonly _holdToDimTurnedOnEvents: HoldToDimLightTurnedOnEvent[] = [];

  private constructor(
    workspace: TempLightControlWorkspace,
    hueBridgeStub: HueBridgeHttpStub,
    hueApplicationKey: string,
    intensityConfigOverrides: IntensityControlConfigOverrides,
    hueBridgeOptions: {
      readonly allowInsecureTls?: boolean;
      readonly timeoutMs?: number;
    },
  ) {
    this.workspace = workspace;
    this.hueBridgeStub = hueBridgeStub;
    this.hueApplicationKey = hueApplicationKey;
    this._intensityConfigOverrides = { ...intensityConfigOverrides };

    this._logger = new ObservingConsoleLogger();
    this._clock = new SystemClockAdapter();
    const commandIdGenerator = new UuidCommandIdGeneratorAdapter();
    this._eventBus = new InProcessAsyncEventBusAdapter(this._logger);
    this._eventBus.subscribe<MappedLightStatesSynchronizedEvent>(
      'MAPPED_LIGHT_STATES_SYNCHRONIZED',
      (event) => {
        this._synchronizedEvents.push(event);
      },
    );
    this._eventBus.subscribe<HoldToDimLightTurnedOnEvent>(
      'HOLD_TO_DIM_LIGHT_TURNED_ON',
      (event) => {
        this._holdToDimTurnedOnEvents.push(event);
      },
    );

    this._graph = createLightControlGraph({
      lightCatalogFilePath: this.workspace.lightCatalogFilePath,
      buttonMappingsFilePath: this.workspace.buttonMappingsFilePath,
      commandStoreFilePath: this.workspace.commandStoreFilePath,
      intensityCommandStoreFilePath:
        this.workspace.intensityCommandStoreFilePath,
      intensityControlConfigSource: () => {
        if (this._intensityConfigOverrides.unreadable === true) {
          throw new Error('Intensity control configuration is unreadable');
        }
        return {
          rawIncreaseButtonId:
            this._intensityConfigOverrides.rawIncreaseButtonId,
          rawDecreaseButtonId:
            this._intensityConfigOverrides.rawDecreaseButtonId,
          rawIntensityStep: this._intensityConfigOverrides.rawIntensityStep,
          rawHoldThresholdMs:
            this._intensityConfigOverrides.rawHoldThresholdMs,
          readHoldThresholdMs:
            this._intensityConfigOverrides.readHoldThresholdMs,
        };
      },
      hueBridgeConfig: {
        baseUrl: this.hueBridgeStub.baseUrl,
        applicationKey: this.hueApplicationKey,
        ...(hueBridgeOptions.timeoutMs !== undefined
          ? { timeoutMs: hueBridgeOptions.timeoutMs }
          : {}),
        ...(hueBridgeOptions.allowInsecureTls !== undefined
          ? { allowInsecureTls: hueBridgeOptions.allowInsecureTls }
          : {}),
      },
      eventBus: this._eventBus,
      clock: this._clock,
      commandIdGenerator,
      logger: this._logger,
    });
  }

  public static async create(
    options: LightControlTestHarnessOptions = {},
  ): Promise<LightControlTestHarness> {
    const hueApplicationKey =
      options.hueApplicationKey ?? 'test-hue-application-key';
    const workspace = await TempLightControlWorkspace.create();
    const hueBridgeStub = new HueBridgeHttpStub({
      expectedApplicationKey: hueApplicationKey,
      protocol: options.useSelfSignedHttps === true ? 'https' : 'http',
    });

    try {
      await hueBridgeStub.start();
    } catch (error: unknown) {
      await workspace.dispose();
      throw error;
    }

    return new LightControlTestHarness(
      workspace,
      hueBridgeStub,
      hueApplicationKey,
      {
        rawIncreaseButtonId: options.rawIncreaseButtonId,
        rawDecreaseButtonId: options.rawDecreaseButtonId,
        rawIntensityStep: options.rawIntensityStep,
        rawHoldThresholdMs: options.rawHoldThresholdMs,
        readHoldThresholdMs: options.readHoldThresholdMs,
        unreadable: options.unreadableIntensityConfig,
      },
      {
        allowInsecureTls: options.allowInsecureTls,
        timeoutMs: options.timeoutMs,
      },
    );
  }

  public async dispose(): Promise<void> {
    this._graph.clearHoldTimers();
    try {
      await this.hueBridgeStub.stop();
    } finally {
      await this.workspace.dispose();
    }
  }

  public get tempDir(): string {
    return this.workspace.tempDir;
  }

  public get lightCatalogFilePath(): string {
    return this.workspace.lightCatalogFilePath;
  }

  public get buttonMappingsFilePath(): string {
    return this.workspace.buttonMappingsFilePath;
  }

  public get commandStoreFilePath(): string {
    return this.workspace.commandStoreFilePath;
  }

  public get intensityCommandStoreFilePath(): string {
    return this.workspace.intensityCommandStoreFilePath;
  }

  public get intensityControlConfigOverrides(): IntensityControlConfigOverrides {
    return { ...this._intensityConfigOverrides };
  }

  public setIntensityControlConfigOverrides(
    overrides: IntensityControlConfigOverrides,
  ): void {
    this._intensityConfigOverrides = { ...overrides };
  }

  public get loadLightControlConfigurationUseCase(): LoadLightControlConfigurationUseCase {
    return this._graph.loadLightControlConfigurationUseCase;
  }

  public get receiveMidiInputUseCase(): ReceiveMidiInputUseCase {
    return this._graph.receiveMidiInputUseCase;
  }

  public get submitToggleLightCommandUseCase(): SubmitToggleLightCommandUseCase {
    return this._graph.submitToggleLightCommandUseCase;
  }

  public get replayPendingToggleLightCommandsUseCase(): ReplayPendingToggleLightCommandsUseCase {
    return this._graph.replayPendingToggleLightCommandsUseCase;
  }

  public get submitAdjustLightIntensityCommandUseCase(): SubmitAdjustLightIntensityCommandUseCase {
    return this._graph.submitAdjustLightIntensityCommandUseCase;
  }

  public get replayPendingAdjustLightIntensityCommandsUseCase(): ReplayPendingAdjustLightIntensityCommandsUseCase {
    return this._graph.replayPendingAdjustLightIntensityCommandsUseCase;
  }

  public get synchronizeMappedLightStatesUseCase(): SynchronizeMappedLightStatesUseCase {
    return this._graph.synchronizeMappedLightStatesUseCase;
  }

  public get synchronizedEvents(): ReadonlyArray<MappedLightStatesSynchronizedEvent> {
    return [...this._synchronizedEvents];
  }

  public clearSynchronizedEvents(): void {
    this._synchronizedEvents.length = 0;
  }

  public get holdToDimTurnedOnEvents(): ReadonlyArray<HoldToDimLightTurnedOnEvent> {
    return [...this._holdToDimTurnedOnEvents];
  }

  public clearHoldToDimTurnedOnEvents(): void {
    this._holdToDimTurnedOnEvents.length = 0;
  }

  public get recordedInfos(): ReadonlyArray<string> {
    return this._logger.recordedInfos;
  }

  public clearRecordedInfos(): void {
    this._logger.clearRecordedInfos();
  }

  public get recordedWarnings(): ReadonlyArray<string> {
    return this._logger.recordedWarnings;
  }

  public clearRecordedWarnings(): void {
    this._logger.clearRecordedWarnings();
  }

  /**
   * Getter-only inspection of the currently tracked Active Light.
   */
  public async getActiveLightSnapshot(): Promise<ActiveLightSnapshot> {
    const activeLight = await this._graph.activeLightRepository.get();
    return {
      lightId: activeLight.lightId?.value,
      selectedAt: activeLight.selectedAt,
    };
  }

  /**
   * Re-dispatches a CommandStoredEvent on the real InProcessAsyncEventBusAdapter
   * to test duplicate and concurrent CommandId idempotency (EARS 4.5, 9.7).
   */
  public async redispatchCommandStoredEvent(
    commandId: CommandId,
    commandKind: CommandKind = CommandKind.TOGGLE_LIGHT,
  ): Promise<void> {
    await this._eventBus.publish(
      CommandStoredEvent.create(commandId, commandKind, this._clock.now()),
    );
  }

  /**
   * Re-dispatches a CommandStoredEvent for an Adjust Light Intensity Command
   * to test duplicate and concurrent CommandId idempotency (EARS 9.7).
   */
  public async redispatchIntensityCommandStoredEvent(
    commandId: CommandId,
  ): Promise<void> {
    await this.redispatchCommandStoredEvent(
      commandId,
      CommandKind.ADJUST_LIGHT_INTENSITY,
    );
  }

  public writeLightCatalogFixture(
    lights: ReadonlyArray<LightCatalogFixtureEntry>,
  ): Promise<void> {
    return this.workspace.writeLightCatalogFixture(lights);
  }

  public writeRawLightCatalogFile(content: string): Promise<void> {
    return this.workspace.writeRawLightCatalogFile(content);
  }

  public makeLightCatalogUnreadable(): Promise<void> {
    return this.workspace.makeLightCatalogUnreadable();
  }

  public removeLightCatalogFile(): Promise<void> {
    return this.workspace.removeLightCatalogFile();
  }

  public writeButtonMappingsFixture(
    mappings: ReadonlyArray<ButtonMappingFixtureEntry>,
  ): Promise<void> {
    return this.workspace.writeButtonMappingsFixture(mappings);
  }

  public writeRawButtonMappingsFile(content: string): Promise<void> {
    return this.workspace.writeRawButtonMappingsFile(content);
  }

  public makeButtonMappingsUnreadable(): Promise<void> {
    return this.workspace.makeButtonMappingsUnreadable();
  }

  public removeButtonMappingsFile(): Promise<void> {
    return this.workspace.removeButtonMappingsFile();
  }

  public seedCommandStore(
    records: ReadonlyArray<PersistedToggleLightCommandRecord>,
  ): Promise<void> {
    return this.workspace.seedCommandStore(records);
  }

  public readCommandStore(): Promise<
    ReadonlyArray<PersistedToggleLightCommandRecord>
  > {
    return this.workspace.readCommandStore();
  }

  public findPersistedCommand(
    commandId: string,
  ): Promise<PersistedToggleLightCommandRecord | undefined> {
    return this.workspace.findPersistedCommand(commandId);
  }

  public seedIntensityCommandStore(
    records: ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>,
  ): Promise<void> {
    return this.workspace.seedIntensityCommandStore(records);
  }

  public readIntensityCommandStore(): Promise<
    ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>
  > {
    return this.workspace.readIntensityCommandStore();
  }

  public findPersistedIntensityCommand(
    commandId: string,
  ): Promise<PersistedAdjustLightIntensityCommandRecord | undefined> {
    return this.workspace.findPersistedIntensityCommand(commandId);
  }
}

export interface PanelLedConfigOverrides {
  readonly readLedOnVelocity?: () => string | undefined;
  readonly readLedOffVelocity?: () => string | undefined;
  readonly readTargetOutputDeviceFilter?: () => string | undefined;
  readonly readSelfEchoSuppressionMs?: () => string | undefined;
  readonly readLightStateSyncIntervalSeconds?: () => string | undefined;
}

export interface RedispatchLightToggledEventInput {
  readonly commandId: CommandId;
  readonly buttonId: ButtonId;
  readonly lightId: LightId;
  readonly previousState: LightState;
  readonly newState: LightState;
}

export interface MidiPanelFeedbackTestHarnessOptions {
  readonly hueApplicationKey?: string;
  readonly rawIncreaseButtonId?: string;
  readonly rawDecreaseButtonId?: string;
  readonly rawIntensityStep?: string;
  readonly rawHoldThresholdMs?: string;
  readonly unreadableIntensityConfig?: boolean;
  readonly readLedOnVelocity?: () => string | undefined;
  readonly readLedOffVelocity?: () => string | undefined;
  readonly readTargetOutputDeviceFilter?: () => string | undefined;
  readonly readSelfEchoSuppressionMs?: () => string | undefined;
  readonly readLightStateSyncIntervalSeconds?: () => string | undefined;
  readonly midiOutputEnabled?: boolean;
  readonly midiOutputPortNamePrefix?: string;
}

/**
 * Modular MIDI Panel Feedback inbound-port test harness composing both production pure-TS
 * wiring builders (`createMidiPanelFeedbackGraph` and `createLightControlGraph`) over a
 * single shared event bus, clock, logger, and `midiEchoSuppressionPort` with zero code mocking.
 */
export class MidiPanelFeedbackTestHarness {
  public readonly workspace: TempLightControlWorkspace;
  public readonly hueApplicationKey: string;
  public readonly hueBridgeStub: HueBridgeHttpStub;
  public readonly midiOutputEnabled: boolean;
  public readonly midiOutputPortNamePrefix: string | undefined;

  private _intensityConfigOverrides: IntensityControlConfigOverrides;
  private _panelLedConfigOverrides: PanelLedConfigOverrides;
  private _hasExplicitTargetOutputDeviceFilterOverride: boolean;
  private readonly _logger: ObservingConsoleLogger;
  private readonly _eventBus: InProcessAsyncEventBusAdapter;
  private readonly _clock: SystemClockAdapter;
  private readonly _midiPanelFeedbackGraph: MidiPanelFeedbackGraph;
  private readonly _lightControlGraph: LightControlGraph;

  private constructor(
    workspace: TempLightControlWorkspace,
    hueBridgeStub: HueBridgeHttpStub,
    hueApplicationKey: string,
    intensityConfigOverrides: IntensityControlConfigOverrides,
    panelLedConfigOverrides: PanelLedConfigOverrides,
    hasExplicitTargetOutputDeviceFilterOverride: boolean,
    midiOutputEnabled: boolean,
    midiOutputPortNamePrefix: string | undefined,
  ) {
    this.workspace = workspace;
    this.hueBridgeStub = hueBridgeStub;
    this.hueApplicationKey = hueApplicationKey;
    this.midiOutputEnabled = midiOutputEnabled;
    this.midiOutputPortNamePrefix = midiOutputPortNamePrefix;
    this._intensityConfigOverrides = { ...intensityConfigOverrides };
    this._panelLedConfigOverrides = { ...panelLedConfigOverrides };
    this._hasExplicitTargetOutputDeviceFilterOverride =
      hasExplicitTargetOutputDeviceFilterOverride;

    this._logger = new ObservingConsoleLogger();
    this._clock = new SystemClockAdapter();
    const commandIdGenerator = new UuidCommandIdGeneratorAdapter();
    this._eventBus = new InProcessAsyncEventBusAdapter(this._logger);

    this._midiPanelFeedbackGraph = createMidiPanelFeedbackGraph({
      configSource: {
        readLedOnVelocity: () =>
          this._panelLedConfigOverrides.readLedOnVelocity?.(),
        readLedOffVelocity: () =>
          this._panelLedConfigOverrides.readLedOffVelocity?.(),
        readTargetOutputDeviceFilter: () => {
          if (
            this._panelLedConfigOverrides.readTargetOutputDeviceFilter !==
            undefined
          ) {
            return this._panelLedConfigOverrides.readTargetOutputDeviceFilter();
          }
          return this._hasExplicitTargetOutputDeviceFilterOverride
            ? undefined
            : this.midiOutputPortNamePrefix;
        },
        readSelfEchoSuppressionMs: () =>
          this._panelLedConfigOverrides.readSelfEchoSuppressionMs?.(),
        readLightStateSyncIntervalSeconds: () =>
          this._panelLedConfigOverrides.readLightStateSyncIntervalSeconds?.(),
      },
      midiOutputEnabled: this.midiOutputEnabled,
      portNamePrefix: this.midiOutputPortNamePrefix,
      eventBus: this._eventBus,
      clock: this._clock,
      logger: this._logger,
    });

    this._lightControlGraph = createLightControlGraph({
      lightCatalogFilePath: this.workspace.lightCatalogFilePath,
      buttonMappingsFilePath: this.workspace.buttonMappingsFilePath,
      commandStoreFilePath: this.workspace.commandStoreFilePath,
      intensityCommandStoreFilePath:
        this.workspace.intensityCommandStoreFilePath,
      intensityControlConfigSource: () => {
        if (this._intensityConfigOverrides.unreadable === true) {
          throw new Error('Intensity control configuration is unreadable');
        }
        return {
          rawIncreaseButtonId:
            this._intensityConfigOverrides.rawIncreaseButtonId,
          rawDecreaseButtonId:
            this._intensityConfigOverrides.rawDecreaseButtonId,
          rawIntensityStep: this._intensityConfigOverrides.rawIntensityStep,
          rawHoldThresholdMs:
            this._intensityConfigOverrides.rawHoldThresholdMs,
          readHoldThresholdMs:
            this._intensityConfigOverrides.readHoldThresholdMs,
        };
      },
      hueBridgeConfig: {
        baseUrl: this.hueBridgeStub.baseUrl,
        applicationKey: this.hueApplicationKey,
      },
      eventBus: this._eventBus,
      clock: this._clock,
      commandIdGenerator,
      logger: this._logger,
      midiEchoSuppressionPort:
        this._midiPanelFeedbackGraph.midiEchoSuppressionPort,
    });
  }

  public static async create(
    options: MidiPanelFeedbackTestHarnessOptions = {},
  ): Promise<MidiPanelFeedbackTestHarness> {
    const hueApplicationKey =
      options.hueApplicationKey ?? 'test-hue-application-key';
    const workspace = await TempLightControlWorkspace.create();
    const hueBridgeStub = new HueBridgeHttpStub({
      expectedApplicationKey: hueApplicationKey,
    });

    try {
      await hueBridgeStub.start();
    } catch (error: unknown) {
      await workspace.dispose();
      throw error;
    }

    const midiOutputEnabled =
      options.midiOutputEnabled ??
      options.midiOutputPortNamePrefix !== undefined;

    const hasExplicitTargetOutputDeviceFilterOverride =
      Object.prototype.hasOwnProperty.call(
        options,
        'readTargetOutputDeviceFilter',
      );

    return new MidiPanelFeedbackTestHarness(
      workspace,
      hueBridgeStub,
      hueApplicationKey,
      {
        rawIncreaseButtonId: options.rawIncreaseButtonId,
        rawDecreaseButtonId: options.rawDecreaseButtonId,
        rawIntensityStep: options.rawIntensityStep,
        rawHoldThresholdMs: options.rawHoldThresholdMs,
        unreadable: options.unreadableIntensityConfig,
      },
      {
        readLedOnVelocity: options.readLedOnVelocity,
        readLedOffVelocity: options.readLedOffVelocity,
        readTargetOutputDeviceFilter: options.readTargetOutputDeviceFilter,
        readSelfEchoSuppressionMs: options.readSelfEchoSuppressionMs,
        readLightStateSyncIntervalSeconds:
          options.readLightStateSyncIntervalSeconds,
      },
      hasExplicitTargetOutputDeviceFilterOverride,
      midiOutputEnabled,
      options.midiOutputPortNamePrefix,
    );
  }

  public async dispose(): Promise<void> {
    this._lightControlGraph.clearHoldTimers();
    this.closeMidiOutputPorts();
    try {
      await this.hueBridgeStub.stop();
    } finally {
      await this.workspace.dispose();
    }
  }

  public get intensityControlConfigOverrides(): IntensityControlConfigOverrides {
    return { ...this._intensityConfigOverrides };
  }

  public setIntensityControlConfigOverrides(
    overrides: IntensityControlConfigOverrides,
  ): void {
    this._intensityConfigOverrides = { ...overrides };
  }

  public get panelLedConfigOverrides(): PanelLedConfigOverrides {
    return { ...this._panelLedConfigOverrides };
  }

  public setPanelLedConfigOverrides(overrides: PanelLedConfigOverrides): void {
    this._panelLedConfigOverrides = { ...overrides };
    this._hasExplicitTargetOutputDeviceFilterOverride =
      Object.prototype.hasOwnProperty.call(
        overrides,
        'readTargetOutputDeviceFilter',
      );
  }

  public get loadLightControlConfigurationUseCase(): LoadLightControlConfigurationUseCase {
    return this._lightControlGraph.loadLightControlConfigurationUseCase;
  }

  public get loadPanelLedConfigurationUseCase(): LoadPanelLedConfigurationUseCase {
    return this._midiPanelFeedbackGraph.loadPanelLedConfigurationUseCase;
  }

  public get getPanelLedConfigurationUseCase(): GetPanelLedConfigurationUseCase {
    return this._midiPanelFeedbackGraph.getPanelLedConfigurationUseCase;
  }

  public get synchronizeMappedLightStatesUseCase(): SynchronizeMappedLightStatesUseCase {
    return this._lightControlGraph.synchronizeMappedLightStatesUseCase;
  }

  public get receiveMidiInputUseCase(): ReceiveMidiInputUseCase {
    return this._lightControlGraph.receiveMidiInputUseCase;
  }

  public get submitToggleLightCommandUseCase(): SubmitToggleLightCommandUseCase {
    return this._lightControlGraph.submitToggleLightCommandUseCase;
  }

  public get replayPendingToggleLightCommandsUseCase(): ReplayPendingToggleLightCommandsUseCase {
    return this._lightControlGraph.replayPendingToggleLightCommandsUseCase;
  }

  public get submitAdjustLightIntensityCommandUseCase(): SubmitAdjustLightIntensityCommandUseCase {
    return this._lightControlGraph.submitAdjustLightIntensityCommandUseCase;
  }

  public get replayPendingAdjustLightIntensityCommandsUseCase(): ReplayPendingAdjustLightIntensityCommandsUseCase {
    return this._lightControlGraph
      .replayPendingAdjustLightIntensityCommandsUseCase;
  }

  public initializeMidiOutputPorts(): void {
    this._midiPanelFeedbackGraph.midiHardwareOutputAdapter.initializePorts();
  }

  public closeMidiOutputPorts(): void {
    this._midiPanelFeedbackGraph.closePorts();
  }

  public get recordedInfos(): ReadonlyArray<string> {
    return this._logger.recordedInfos;
  }

  public clearRecordedInfos(): void {
    this._logger.clearRecordedInfos();
  }

  public get recordedWarnings(): ReadonlyArray<string> {
    return this._logger.recordedWarnings;
  }

  public clearRecordedWarnings(): void {
    this._logger.clearRecordedWarnings();
  }

  public async getActiveLightSnapshot(): Promise<ActiveLightSnapshot> {
    const activeLight =
      await this._lightControlGraph.activeLightRepository.get();
    return {
      lightId: activeLight.lightId?.value,
      selectedAt: activeLight.selectedAt,
    };
  }

  public async redispatchLightToggledEvent(
    input: RedispatchLightToggledEventInput,
  ): Promise<void> {
    await this._eventBus.publish(
      LightToggledEvent.create(
        input.commandId,
        input.buttonId,
        input.lightId,
        input.previousState,
        input.newState,
        this._clock.now(),
      ),
    );
  }

  public writeLightCatalogFixture(
    lights: ReadonlyArray<LightCatalogFixtureEntry>,
  ): Promise<void> {
    return this.workspace.writeLightCatalogFixture(lights);
  }

  public writeButtonMappingsFixture(
    mappings: ReadonlyArray<ButtonMappingFixtureEntry>,
  ): Promise<void> {
    return this.workspace.writeButtonMappingsFixture(mappings);
  }

  public seedCommandStore(
    records: ReadonlyArray<PersistedToggleLightCommandRecord>,
  ): Promise<void> {
    return this.workspace.seedCommandStore(records);
  }

  public readCommandStore(): Promise<
    ReadonlyArray<PersistedToggleLightCommandRecord>
  > {
    return this.workspace.readCommandStore();
  }

  public findPersistedCommand(
    commandId: string,
  ): Promise<PersistedToggleLightCommandRecord | undefined> {
    return this.workspace.findPersistedCommand(commandId);
  }

  public seedIntensityCommandStore(
    records: ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>,
  ): Promise<void> {
    return this.workspace.seedIntensityCommandStore(records);
  }

  public readIntensityCommandStore(): Promise<
    ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>
  > {
    return this.workspace.readIntensityCommandStore();
  }

  public findPersistedIntensityCommand(
    commandId: string,
  ): Promise<PersistedAdjustLightIntensityCommandRecord | undefined> {
    return this.workspace.findPersistedIntensityCommand(commandId);
  }
}
