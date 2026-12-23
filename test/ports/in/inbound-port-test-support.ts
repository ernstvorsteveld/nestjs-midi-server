import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InProcessAsyncEventBusAdapter } from '../../../src/adapters/out/events/in-process-async-event-bus.adapter';
import { HueBridgeHttpAdapter } from '../../../src/adapters/out/hue/hue-bridge-http.adapter';
import { MidiHardwareOutputAdapter } from '../../../src/adapters/out/midi/midi-hardware-output.adapter';
import { EnvIntensityControlConfigAdapter } from '../../../src/adapters/out/persistence/env-intensity-control-config.adapter';
import { EnvPanelLedConfigAdapter } from '../../../src/adapters/out/persistence/env-panel-led-config.adapter';
import { InMemoryActiveLightRepository } from '../../../src/adapters/out/persistence/in-memory-active-light.repository';
import { InMemoryLightCatalogRepository } from '../../../src/adapters/out/persistence/in-memory-light-catalog.repository';
import { InMemoryMidiSelfEchoRegistry } from '../../../src/adapters/out/persistence/in-memory-midi-self-echo-registry';
import { InMemoryPanelLedConfigurationRepository } from '../../../src/adapters/out/persistence/in-memory-panel-led-configuration.repository';
import { JsonButtonMappingConfigAdapter } from '../../../src/adapters/out/persistence/json-button-mapping-config.adapter';
import { JsonFileAdjustLightIntensityCommandRepository } from '../../../src/adapters/out/persistence/json-file-adjust-light-intensity-command.repository';
import { JsonFileToggleLightCommandRepository } from '../../../src/adapters/out/persistence/json-file-toggle-light-command.repository';
import { JsonLightCatalogConfigAdapter } from '../../../src/adapters/out/persistence/json-light-catalog-config.adapter';
import { SystemClockAdapter } from '../../../src/adapters/out/system/system-clock.adapter';
import { UuidCommandIdGeneratorAdapter } from '../../../src/adapters/out/system/uuid-command-id-generator.adapter';
import { AdjustLightIntensityCommandAsyncHandler } from '../../../src/application/adjust-light-intensity-command.async-handler';
import { LoadLightControlConfigurationService } from '../../../src/application/load-light-control-configuration.service';
import { LoadPanelLedConfigurationService } from '../../../src/application/load-panel-led-configuration.service';
import { ReceiveMidiInputService } from '../../../src/application/receive-midi-input.service';
import { ReplayPendingAdjustLightIntensityCommandsService } from '../../../src/application/replay-pending-adjust-light-intensity-commands.service';
import { ReplayPendingToggleLightCommandsService } from '../../../src/application/replay-pending-toggle-light-commands.service';
import { SubmitAdjustLightIntensityCommandService } from '../../../src/application/submit-adjust-light-intensity-command.service';
import { SubmitToggleLightCommandService } from '../../../src/application/submit-toggle-light-command.service';
import { SyncMidiPanelIndicatorAsyncHandler } from '../../../src/application/sync-midi-panel-indicator.async-handler';
import { ToggleLightCommandAsyncHandler } from '../../../src/application/toggle-light-command.async-handler';
import type { ButtonId } from '../../../src/domain/model/button-id.vo';
import type { CommandId } from '../../../src/domain/model/command-id.vo';
import { CommandKind } from '../../../src/domain/model/command-kind.vo';
import { CommandStatus } from '../../../src/domain/model/command-status.vo';
import { CommandStoredEvent } from '../../../src/domain/model/command-stored.event';
import type { IntensityDirectionValue } from '../../../src/domain/model/intensity-direction.vo';
import type { LightId } from '../../../src/domain/model/light-id.vo';
import type { LightState } from '../../../src/domain/model/light-state.vo';
import { LightToggledEvent } from '../../../src/domain/model/light-toggled.event';
import { ButtonMappingResolver } from '../../../src/domain/services/button-mapping-resolver.service';
import { MidiInputTriggerPolicy } from '../../../src/domain/services/midi-input-trigger.policy';
import type { LoadLightControlConfigurationUseCase } from '../../../src/ports/in/load-light-control-configuration.use-case';
import type { LoadPanelLedConfigurationUseCase } from '../../../src/ports/in/load-panel-led-configuration.use-case';
import type { ReceiveMidiInputUseCase } from '../../../src/ports/in/receive-midi-input.use-case';
import type { ReplayPendingAdjustLightIntensityCommandsUseCase } from '../../../src/ports/in/replay-pending-adjust-light-intensity-commands.use-case';
import type { ReplayPendingToggleLightCommandsUseCase } from '../../../src/ports/in/replay-pending-toggle-light-commands.use-case';
import type { SubmitAdjustLightIntensityCommandUseCase } from '../../../src/ports/in/submit-adjust-light-intensity-command.use-case';
import type { SubmitToggleLightCommandUseCase } from '../../../src/ports/in/submit-toggle-light-command.use-case';
import { HueBridgeHttpStub } from '../../support/hue-bridge-http-stub';

export interface LightCatalogFixtureDimmingEntry {
  readonly brightness?: number;
  readonly min_dim_level?: unknown;
}

export interface LightCatalogFixtureEntry {
  readonly id: string;
  readonly name: string;
  readonly isOn?: boolean;
  readonly dimming?: LightCatalogFixtureDimmingEntry | unknown;
}

export interface ButtonMappingFixtureEntry {
  readonly commandId: number | string;
  readonly name: string;
  readonly deviceId?: string;
}

export interface PersistedToggleLightCommandRecord {
  readonly commandId: string;
  readonly buttonId: number;
  readonly createdAt: string;
  readonly status: CommandStatus;
  readonly processedAt?: string;
  readonly failedAt?: string;
  readonly failureReason?: string;
}

export interface PersistedAdjustLightIntensityCommandRecord {
  readonly commandId: string;
  readonly lightId: string;
  readonly direction: IntensityDirectionValue;
  readonly createdAt: string;
  readonly status: CommandStatus;
  readonly processedAt?: string;
  readonly failedAt?: string;
  readonly failureReason?: string;
}

export interface ActiveLightSnapshot {
  readonly lightId: string | undefined;
  readonly selectedAt: Date | undefined;
}

export interface IntensityControlConfigOverrides {
  readonly rawIncreaseButtonId?: string;
  readonly rawDecreaseButtonId?: string;
  readonly rawIntensityStep?: string;
  readonly unreadable?: boolean;
}

export interface PanelLedConfigOverrides {
  readonly readLedOnVelocity?: () => string | undefined;
  readonly readLedOffVelocity?: () => string | undefined;
  readonly readTargetOutputDeviceFilter?: () => string | undefined;
  readonly readSelfEchoSuppressionMs?: () => string | undefined;
}

export interface RedispatchLightToggledEventInput {
  readonly commandId: CommandId;
  readonly buttonId: ButtonId;
  readonly lightId: LightId;
  readonly previousState: LightState;
  readonly newState: LightState;
}

export interface WaitForConditionOptions {
  readonly timeoutMs?: number;
  readonly intervalMs?: number;
  readonly description?: string;
}

export interface InboundPortTestSupportOptions {
  readonly hueApplicationKey?: string;
  readonly rawIncreaseButtonId?: string;
  readonly rawDecreaseButtonId?: string;
  readonly rawIntensityStep?: string;
  readonly unreadableIntensityConfig?: boolean;
  readonly readLedOnVelocity?: () => string | undefined;
  readonly readLedOffVelocity?: () => string | undefined;
  readonly readTargetOutputDeviceFilter?: () => string | undefined;
  readonly readSelfEchoSuppressionMs?: () => string | undefined;
  readonly midiOutputEnabled?: boolean;
  readonly midiOutputPortNamePrefix?: string;
}

/**
 * Polls a condition on a short interval until it returns a truthy result or times out.
 * Never performs a blind fixed sleep.
 */
export async function waitForCondition<T>(
  predicate: () => Promise<T | undefined | false> | T | undefined | false,
  options: WaitForConditionOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 5000;
  const intervalMs = options.intervalMs ?? 10;
  const description = options.description ?? 'condition to be met';
  const deadline = Date.now() + timeoutMs;

  let lastError: unknown;
  while (Date.now() <= deadline) {
    try {
      const result = await predicate();
      if (result !== false && result !== undefined) {
        return result;
      }
      lastError = undefined;
    } catch (error: unknown) {
      lastError = error;
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      break;
    }
    const pollDelayMs = Math.min(intervalMs, remainingMs);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, pollDelayMs);
    });
  }

  const errorSuffix =
    lastError instanceof Error ? ` (last error: ${lastError.message})` : '';
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for ${description}${errorSuffix}`,
  );
}

/**
 * Shared inbound-port test harness with per-test isolated temp JSON storage and a wire-level Hue Bridge HTTP stub.
 * Real intensity application and adapter components are wired incrementally in Slices 9-11 (zero hand-written fakes or mocks).
 */
export class InboundPortTestSupport {
  public readonly tempDir: string;
  public readonly lightCatalogFilePath: string;
  public readonly buttonMappingsFilePath: string;
  public readonly commandStoreFilePath: string;
  public readonly intensityCommandStoreFilePath: string;
  public readonly hueApplicationKey: string;
  public readonly hueBridgeStub: HueBridgeHttpStub;
  public readonly midiOutputEnabled: boolean;
  public readonly midiOutputPortNamePrefix: string | undefined;

  private _intensityConfigOverrides: IntensityControlConfigOverrides;
  private _panelLedConfigOverrides: PanelLedConfigOverrides;
  private _hasExplicitTargetOutputDeviceFilterOverride: boolean;
  private readonly _lightCatalogRepository: InMemoryLightCatalogRepository;
  private readonly _panelLedConfigurationRepository: InMemoryPanelLedConfigurationRepository;
  private readonly _activeLightRepository: InMemoryActiveLightRepository;
  private readonly _commandRepository: JsonFileToggleLightCommandRepository;
  private readonly _intensityCommandRepository: JsonFileAdjustLightIntensityCommandRepository;
  private readonly _eventBus: InProcessAsyncEventBusAdapter;
  private readonly _midiHardwareOutputAdapter: MidiHardwareOutputAdapter;
  private readonly _clock: SystemClockAdapter;
  private readonly _loadLightControlConfigurationUseCase: LoadLightControlConfigurationUseCase;
  private readonly _loadPanelLedConfigurationUseCase: LoadPanelLedConfigurationUseCase;
  private readonly _receiveMidiInputUseCase: ReceiveMidiInputUseCase;
  private readonly _submitToggleLightCommandUseCase: SubmitToggleLightCommandUseCase;
  private readonly _replayPendingToggleLightCommandsUseCase: ReplayPendingToggleLightCommandsUseCase;
  private readonly _submitAdjustLightIntensityCommandUseCase: SubmitAdjustLightIntensityCommandUseCase;
  private readonly _replayPendingAdjustLightIntensityCommandsUseCase: ReplayPendingAdjustLightIntensityCommandsUseCase;

  private constructor(
    tempDir: string,
    hueBridgeStub: HueBridgeHttpStub,
    hueApplicationKey: string,
    intensityConfigOverrides: IntensityControlConfigOverrides,
    panelLedConfigOverrides: PanelLedConfigOverrides,
    hasExplicitTargetOutputDeviceFilterOverride: boolean,
    midiOutputEnabled: boolean,
    midiOutputPortNamePrefix: string | undefined,
  ) {
    this.tempDir = tempDir;
    this.lightCatalogFilePath = join(tempDir, 'device-info.json');
    this.buttonMappingsFilePath = join(tempDir, 'device-mappings.json');
    this.commandStoreFilePath = join(tempDir, 'toggle-light-commands.json');
    this.intensityCommandStoreFilePath = join(
      tempDir,
      'adjust-light-intensity-commands.json',
    );
    this.hueApplicationKey = hueApplicationKey;
    this.hueBridgeStub = hueBridgeStub;
    this.midiOutputEnabled = midiOutputEnabled;
    this.midiOutputPortNamePrefix = midiOutputPortNamePrefix;
    this._intensityConfigOverrides = { ...intensityConfigOverrides };
    this._panelLedConfigOverrides = { ...panelLedConfigOverrides };
    this._hasExplicitTargetOutputDeviceFilterOverride =
      hasExplicitTargetOutputDeviceFilterOverride;

    const lightCatalogConfigAdapter = new JsonLightCatalogConfigAdapter(
      this.lightCatalogFilePath,
    );
    const buttonMappingConfigAdapter = new JsonButtonMappingConfigAdapter(
      this.buttonMappingsFilePath,
    );
    const intensityControlConfigAdapter = new EnvIntensityControlConfigAdapter(
      () => {
        if (this._intensityConfigOverrides.unreadable === true) {
          throw new Error('Intensity control configuration is unreadable');
        }
        return {
          rawIncreaseButtonId:
            this._intensityConfigOverrides.rawIncreaseButtonId,
          rawDecreaseButtonId:
            this._intensityConfigOverrides.rawDecreaseButtonId,
          rawIntensityStep: this._intensityConfigOverrides.rawIntensityStep,
        };
      },
    );
    const panelLedConfigAdapter = new EnvPanelLedConfigAdapter({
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
    });
    const buttonMappingResolver = new ButtonMappingResolver();
    const midiInputTriggerPolicy = new MidiInputTriggerPolicy();
    this._lightCatalogRepository = new InMemoryLightCatalogRepository();
    this._panelLedConfigurationRepository =
      new InMemoryPanelLedConfigurationRepository();
    this._activeLightRepository = new InMemoryActiveLightRepository();
    this._commandRepository = new JsonFileToggleLightCommandRepository(
      this.commandStoreFilePath,
    );
    this._intensityCommandRepository =
      new JsonFileAdjustLightIntensityCommandRepository(
        this.intensityCommandStoreFilePath,
      );
    const midiSelfEchoRegistry = new InMemoryMidiSelfEchoRegistry();
    this._eventBus = new InProcessAsyncEventBusAdapter();
    this._midiHardwareOutputAdapter = new MidiHardwareOutputAdapter({
      midiOutputEnabled: this.midiOutputEnabled,
      portNamePrefix: this.midiOutputPortNamePrefix,
    });
    this._clock = new SystemClockAdapter();
    const commandIdGenerator = new UuidCommandIdGeneratorAdapter();
    const hueBridgeAdapter = new HueBridgeHttpAdapter({
      baseUrl: this.hueBridgeStub.baseUrl,
      applicationKey: this.hueApplicationKey,
    });

    const toggleLightCommandAsyncHandler = new ToggleLightCommandAsyncHandler(
      this._commandRepository,
      this._lightCatalogRepository,
      this._activeLightRepository,
      hueBridgeAdapter,
      this._eventBus,
      this._clock,
    );
    const adjustLightIntensityCommandAsyncHandler =
      new AdjustLightIntensityCommandAsyncHandler(
        this._intensityCommandRepository,
        this._lightCatalogRepository,
        hueBridgeAdapter,
        this._eventBus,
        this._clock,
      );
    const syncMidiPanelIndicatorAsyncHandler =
      new SyncMidiPanelIndicatorAsyncHandler(
        this._panelLedConfigurationRepository,
        this._midiHardwareOutputAdapter,
        midiSelfEchoRegistry,
        this._clock,
      );
    this._eventBus.subscribeToCommandStored((event) =>
      toggleLightCommandAsyncHandler.handle(event),
    );
    this._eventBus.subscribeToCommandStored((event) =>
      adjustLightIntensityCommandAsyncHandler.handle(event),
    );
    this._eventBus.subscribeToLightToggled((event) =>
      syncMidiPanelIndicatorAsyncHandler.handle(event),
    );

    this._loadLightControlConfigurationUseCase =
      new LoadLightControlConfigurationService(
        lightCatalogConfigAdapter,
        buttonMappingConfigAdapter,
        intensityControlConfigAdapter,
        buttonMappingResolver,
        this._lightCatalogRepository,
      );
    this._loadPanelLedConfigurationUseCase =
      new LoadPanelLedConfigurationService(
        panelLedConfigAdapter,
        this._panelLedConfigurationRepository,
        this._midiHardwareOutputAdapter,
      );
    this._receiveMidiInputUseCase = new ReceiveMidiInputService(
      midiInputTriggerPolicy,
      this._lightCatalogRepository,
      this._activeLightRepository,
      this._commandRepository,
      this._intensityCommandRepository,
      this._eventBus,
      this._clock,
      commandIdGenerator,
      midiSelfEchoRegistry,
    );
    this._submitToggleLightCommandUseCase =
      new SubmitToggleLightCommandService(
        this._lightCatalogRepository,
        this._commandRepository,
        this._eventBus,
        this._clock,
        commandIdGenerator,
      );
    this._replayPendingToggleLightCommandsUseCase =
      new ReplayPendingToggleLightCommandsService(
        this._commandRepository,
        this._eventBus,
        this._clock,
      );
    this._submitAdjustLightIntensityCommandUseCase =
      new SubmitAdjustLightIntensityCommandService(
        this._activeLightRepository,
        this._lightCatalogRepository,
        this._intensityCommandRepository,
        this._eventBus,
        this._clock,
        commandIdGenerator,
      );
    this._replayPendingAdjustLightIntensityCommandsUseCase =
      new ReplayPendingAdjustLightIntensityCommandsService(
        this._intensityCommandRepository,
        this._eventBus,
        this._clock,
      );
  }

  public static async create(
    options: InboundPortTestSupportOptions = {},
  ): Promise<InboundPortTestSupport> {
    const hueApplicationKey =
      options.hueApplicationKey ?? 'test-hue-application-key';
    const tempDir = await mkdtemp(join(tmpdir(), 'light-control-test-'));
    const hueBridgeStub = new HueBridgeHttpStub({
      expectedApplicationKey: hueApplicationKey,
    });

    try {
      await hueBridgeStub.start();
    } catch (error: unknown) {
      await rm(tempDir, { recursive: true, force: true });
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

    return new InboundPortTestSupport(
      tempDir,
      hueBridgeStub,
      hueApplicationKey,
      {
        rawIncreaseButtonId: options.rawIncreaseButtonId,
        rawDecreaseButtonId: options.rawDecreaseButtonId,
        rawIntensityStep: options.rawIntensityStep,
        unreadable: options.unreadableIntensityConfig,
      },
      {
        readLedOnVelocity: options.readLedOnVelocity,
        readLedOffVelocity: options.readLedOffVelocity,
        readTargetOutputDeviceFilter: options.readTargetOutputDeviceFilter,
        readSelfEchoSuppressionMs: options.readSelfEchoSuppressionMs,
      },
      hasExplicitTargetOutputDeviceFilterOverride,
      midiOutputEnabled,
      options.midiOutputPortNamePrefix,
    );
  }

  public async dispose(): Promise<void> {
    this.closeMidiOutputPorts();
    await this.hueBridgeStub.stop();
    await rm(this.tempDir, { recursive: true, force: true });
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
    return this._loadLightControlConfigurationUseCase;
  }

  public get loadPanelLedConfigurationUseCase(): LoadPanelLedConfigurationUseCase {
    return this._loadPanelLedConfigurationUseCase;
  }

  /**
   * Initializes MIDI output ports via the real MidiHardwareOutputAdapter.
   */
  public initializeMidiOutputPorts(): void {
    this._midiHardwareOutputAdapter.initializePorts();
  }

  /**
   * Closes any open MIDI output ports held by the test harness (auto-called in dispose()).
   */
  public closeMidiOutputPorts(): void {
    this._midiHardwareOutputAdapter.closePorts();
  }

  public get receiveMidiInputUseCase(): ReceiveMidiInputUseCase {
    return this._receiveMidiInputUseCase;
  }

  public get submitToggleLightCommandUseCase(): SubmitToggleLightCommandUseCase {
    return this._submitToggleLightCommandUseCase;
  }

  public get replayPendingToggleLightCommandsUseCase(): ReplayPendingToggleLightCommandsUseCase {
    return this._replayPendingToggleLightCommandsUseCase;
  }

  public get submitAdjustLightIntensityCommandUseCase(): SubmitAdjustLightIntensityCommandUseCase {
    return this._submitAdjustLightIntensityCommandUseCase;
  }

  public get replayPendingAdjustLightIntensityCommandsUseCase(): ReplayPendingAdjustLightIntensityCommandsUseCase {
    return this._replayPendingAdjustLightIntensityCommandsUseCase;
  }

  /**
   * Getter-only inspection of the currently tracked Active Light.
   */
  public async getActiveLightSnapshot(): Promise<ActiveLightSnapshot> {
    const activeLight = await this._activeLightRepository.get();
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

  /**
   * Re-dispatches a LightToggledEvent on the real InProcessAsyncEventBusAdapter
   * to test duplicate and concurrent CommandId idempotency for MIDI Panel Feedback (EARS 3.5).
   */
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

  public async writeLightCatalogFixture(
    lights: ReadonlyArray<LightCatalogFixtureEntry>,
  ): Promise<void> {
    const payload = {
      errors: [],
      data: lights.map((light) => {
        const entry: Record<string, unknown> = {
          id: light.id,
          metadata: {
            name: light.name,
          },
          on: {
            on: light.isOn ?? false,
          },
          type: 'light',
        };
        if (light.dimming !== undefined) {
          entry.dimming = light.dimming;
        }
        return entry;
      }),
    };
    await this.replaceFileContent(
      this.lightCatalogFilePath,
      JSON.stringify(payload, null, 2),
    );
  }

  public async writeRawLightCatalogFile(content: string): Promise<void> {
    await this.replaceFileContent(this.lightCatalogFilePath, content);
  }

  public async makeLightCatalogUnreadable(): Promise<void> {
    await this.replacePathWithDirectory(this.lightCatalogFilePath);
  }

  public async removeLightCatalogFile(): Promise<void> {
    await rm(this.lightCatalogFilePath, { recursive: true, force: true });
  }

  public async writeButtonMappingsFixture(
    mappings: ReadonlyArray<ButtonMappingFixtureEntry>,
  ): Promise<void> {
    const payload = mappings.map((mapping) => ({
      commandId: String(mapping.commandId),
      deviceId: mapping.deviceId ?? '',
      name: mapping.name,
    }));
    await this.replaceFileContent(
      this.buttonMappingsFilePath,
      JSON.stringify(payload, null, 2),
    );
  }

  public async writeRawButtonMappingsFile(content: string): Promise<void> {
    await this.replaceFileContent(this.buttonMappingsFilePath, content);
  }

  public async makeButtonMappingsUnreadable(): Promise<void> {
    await this.replacePathWithDirectory(this.buttonMappingsFilePath);
  }

  public async removeButtonMappingsFile(): Promise<void> {
    await rm(this.buttonMappingsFilePath, { recursive: true, force: true });
  }

  public async seedCommandStore(
    records: ReadonlyArray<PersistedToggleLightCommandRecord>,
  ): Promise<void> {
    await this.replaceFileContent(
      this.commandStoreFilePath,
      JSON.stringify(records, null, 2),
    );
  }

  public async readCommandStore(): Promise<
    ReadonlyArray<PersistedToggleLightCommandRecord>
  > {
    return this.readJsonRecordArray<PersistedToggleLightCommandRecord>(
      this.commandStoreFilePath,
    );
  }

  public async findPersistedCommand(
    commandId: string,
  ): Promise<PersistedToggleLightCommandRecord | undefined> {
    const records = await this.readCommandStore();
    return records.find((record) => record.commandId === commandId);
  }

  public async seedIntensityCommandStore(
    records: ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>,
  ): Promise<void> {
    await this.replaceFileContent(
      this.intensityCommandStoreFilePath,
      JSON.stringify(records, null, 2),
    );
  }

  public async readIntensityCommandStore(): Promise<
    ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>
  > {
    return this.readJsonRecordArray<PersistedAdjustLightIntensityCommandRecord>(
      this.intensityCommandStoreFilePath,
    );
  }

  public async findPersistedIntensityCommand(
    commandId: string,
  ): Promise<PersistedAdjustLightIntensityCommandRecord | undefined> {
    const records = await this.readIntensityCommandStore();
    return records.find((record) => record.commandId === commandId);
  }

  private async readJsonRecordArray<T>(
    filePath: string,
  ): Promise<ReadonlyArray<T>> {
    try {
      const raw = await readFile(filePath, 'utf-8');
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error(
          `Expected JSON array in ${filePath}, received ${typeof parsed}`,
        );
      }
      return parsed as ReadonlyArray<T>;
    } catch (error: unknown) {
      if (this.isNodeErrorWithCode(error, 'ENOENT')) {
        return [];
      }
      throw error;
    }
  }

  private async replaceFileContent(
    filePath: string,
    content: string,
  ): Promise<void> {
    await rm(filePath, { recursive: true, force: true });
    await writeFile(filePath, content, 'utf-8');
  }

  private async replacePathWithDirectory(targetPath: string): Promise<void> {
    await rm(targetPath, { recursive: true, force: true });
    await mkdir(targetPath);
  }

  private isNodeErrorWithCode(error: unknown, code: string): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { readonly code?: unknown }).code === code
    );
  }
}
