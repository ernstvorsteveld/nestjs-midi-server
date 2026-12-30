import {
  EnvIntensityControlConfigAdapter,
  type EnvIntensityControlConfigSource,
} from '../adapters/out/config/env-intensity-control-config.adapter';
import { JsonButtonMappingConfigAdapter } from '../adapters/out/config/json-button-mapping-config.adapter';
import { JsonLightCatalogConfigAdapter } from '../adapters/out/config/json-light-catalog-config.adapter';
import type { InProcessAsyncEventBusAdapter } from '../adapters/out/events/in-process-async-event-bus.adapter';
import { HueBridgeHttpAdapter } from '../adapters/out/hue/hue-bridge-http.adapter';
import type { HueBridgeHttpConfig } from '../adapters/out/hue/hue-clip-v2.types';
import { InMemoryActiveLightRepository } from '../adapters/out/persistence/in-memory-active-light.repository';
import { InMemoryLightCatalogRepository } from '../adapters/out/persistence/in-memory-light-catalog.repository';
import { JsonFileAdjustLightIntensityCommandRepository } from '../adapters/out/persistence/json-file-adjust-light-intensity-command.repository';
import { JsonFileToggleLightCommandRepository } from '../adapters/out/persistence/json-file-toggle-light-command.repository';
import { NodeHoldTimerAdapter } from '../adapters/out/system/node-hold-timer.adapter';
import { AdjustLightIntensityCommandAsyncHandler } from '../application/light-control/adjust-light-intensity-command.async-handler';
import { HoldToDimCoordinator } from '../application/light-control/hold-to-dim.coordinator';
import { LoadLightControlConfigurationService } from '../application/light-control/load-light-control-configuration.service';
import { ReceiveMidiInputService } from '../application/light-control/receive-midi-input.service';
import { ReplayPendingAdjustLightIntensityCommandsService } from '../application/light-control/replay-pending-adjust-light-intensity-commands.service';
import { ReplayPendingToggleLightCommandsService } from '../application/light-control/replay-pending-toggle-light-commands.service';
import { SubmitAdjustLightIntensityCommandService } from '../application/light-control/submit-adjust-light-intensity-command.service';
import { SubmitToggleLightCommandService } from '../application/light-control/submit-toggle-light-command.service';
import { SynchronizeMappedLightStatesService } from '../application/light-control/synchronize-mapped-light-states.service';
import { ToggleLightCommandAsyncHandler } from '../application/light-control/toggle-light-command.async-handler';
import type { CommandStoredEvent } from '../domain/model/shared/command-stored.event';
import { ButtonMappingResolver } from '../domain/services/light-control/button-mapping-resolver.service';
import { MidiInputTriggerPolicy } from '../domain/services/light-control/midi-input-trigger.policy';
import type { LoadLightControlConfigurationUseCase } from '../ports/in/light-control/load-light-control-configuration.use-case';
import type { ReceiveMidiInputUseCase } from '../ports/in/light-control/receive-midi-input.use-case';
import type { ReplayPendingAdjustLightIntensityCommandsUseCase } from '../ports/in/light-control/replay-pending-adjust-light-intensity-commands.use-case';
import type { ReplayPendingToggleLightCommandsUseCase } from '../ports/in/light-control/replay-pending-toggle-light-commands.use-case';
import type { SubmitAdjustLightIntensityCommandUseCase } from '../ports/in/light-control/submit-adjust-light-intensity-command.use-case';
import type { SubmitToggleLightCommandUseCase } from '../ports/in/light-control/submit-toggle-light-command.use-case';
import type { SynchronizeMappedLightStatesUseCase } from '../ports/in/light-control/synchronize-mapped-light-states.use-case';
import type { ActiveLightRepository } from '../ports/out/light-control/active-light.repository';
import type { AdjustLightIntensityCommandRepository } from '../ports/out/light-control/adjust-light-intensity-command.repository';
import type { LightCatalogRepository } from '../ports/out/light-control/light-catalog.repository';
import type { ToggleLightCommandRepository } from '../ports/out/light-control/toggle-light-command.repository';
import type { ClockPort } from '../ports/out/shared/clock.port';
import type { CommandIdGeneratorPort } from '../ports/out/shared/command-id-generator.port';
import type { LoggerPort } from '../ports/out/shared/logger.port';
import type { MidiEchoSuppressionPort } from '../ports/out/shared/midi-echo-suppression.port';

export interface LightControlWiringOptions {
  readonly lightCatalogFilePath: string;
  readonly buttonMappingsFilePath: string;
  readonly commandStoreFilePath: string;
  readonly intensityCommandStoreFilePath: string;
  readonly intensityControlConfigSource: EnvIntensityControlConfigSource;
  readonly hueBridgeConfig: HueBridgeHttpConfig;
  readonly eventBus: InProcessAsyncEventBusAdapter;
  readonly clock: ClockPort;
  readonly commandIdGenerator: CommandIdGeneratorPort;
  readonly logger: LoggerPort;
  readonly midiEchoSuppressionPort?: MidiEchoSuppressionPort;
}

export interface LightControlGraph {
  readonly loadLightControlConfigurationUseCase: LoadLightControlConfigurationUseCase;
  readonly receiveMidiInputUseCase: ReceiveMidiInputUseCase;
  readonly submitToggleLightCommandUseCase: SubmitToggleLightCommandUseCase;
  readonly replayPendingToggleLightCommandsUseCase: ReplayPendingToggleLightCommandsUseCase;
  readonly submitAdjustLightIntensityCommandUseCase: SubmitAdjustLightIntensityCommandUseCase;
  readonly replayPendingAdjustLightIntensityCommandsUseCase: ReplayPendingAdjustLightIntensityCommandsUseCase;
  readonly synchronizeMappedLightStatesUseCase: SynchronizeMappedLightStatesUseCase;
  readonly lightCatalogRepository: LightCatalogRepository;
  readonly activeLightRepository: ActiveLightRepository;
  readonly toggleLightCommandRepository: ToggleLightCommandRepository;
  readonly adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository;
  readonly clearHoldTimers: () => void;
}

/**
 * Pure TypeScript wiring builder for the Light Control capability graph.
 * Shared by the production LightControlModule and inbound-port test harnesses so
 * production and test wiring stay identical without NestJS coupling.
 */
export function createLightControlGraph(
  options: LightControlWiringOptions,
): LightControlGraph {
  const lightCatalogConfigAdapter = new JsonLightCatalogConfigAdapter(
    options.lightCatalogFilePath,
    options.logger,
  );
  const buttonMappingConfigAdapter = new JsonButtonMappingConfigAdapter(
    options.buttonMappingsFilePath,
    options.logger,
  );
  const intensityControlConfigAdapter = new EnvIntensityControlConfigAdapter(
    options.intensityControlConfigSource,
    options.logger,
  );

  const lightCatalogRepository = new InMemoryLightCatalogRepository();
  const activeLightRepository = new InMemoryActiveLightRepository();
  const toggleLightCommandRepository = new JsonFileToggleLightCommandRepository(
    options.commandStoreFilePath,
  );
  const adjustLightIntensityCommandRepository =
    new JsonFileAdjustLightIntensityCommandRepository(
      options.intensityCommandStoreFilePath,
    );

  const hueBridgeAdapter = new HueBridgeHttpAdapter(
    options.hueBridgeConfig,
    options.logger,
  );

  const holdTimerAdapter = new NodeHoldTimerAdapter();
  const holdToDimCoordinator = new HoldToDimCoordinator(
    lightCatalogRepository,
    activeLightRepository,
    hueBridgeAdapter,
    holdTimerAdapter,
    options.eventBus,
    options.clock,
    options.logger,
  );

  const buttonMappingResolver = new ButtonMappingResolver();
  const midiInputTriggerPolicy = new MidiInputTriggerPolicy();

  const toggleLightCommandAsyncHandler = new ToggleLightCommandAsyncHandler(
    toggleLightCommandRepository,
    lightCatalogRepository,
    activeLightRepository,
    hueBridgeAdapter,
    options.eventBus,
    options.clock,
    options.logger,
  );
  const adjustLightIntensityCommandAsyncHandler =
    new AdjustLightIntensityCommandAsyncHandler(
      adjustLightIntensityCommandRepository,
      lightCatalogRepository,
      hueBridgeAdapter,
      options.eventBus,
      options.clock,
      options.logger,
    );

  options.eventBus.subscribe<CommandStoredEvent>('COMMAND_STORED', (event) =>
    toggleLightCommandAsyncHandler.handle(event),
  );
  options.eventBus.subscribe<CommandStoredEvent>('COMMAND_STORED', (event) =>
    adjustLightIntensityCommandAsyncHandler.handle(event),
  );

  const loadLightControlConfigurationUseCase =
    new LoadLightControlConfigurationService(
      lightCatalogConfigAdapter,
      buttonMappingConfigAdapter,
      intensityControlConfigAdapter,
      buttonMappingResolver,
      lightCatalogRepository,
    );
  const receiveMidiInputUseCase = new ReceiveMidiInputService(
    midiInputTriggerPolicy,
    lightCatalogRepository,
    activeLightRepository,
    toggleLightCommandRepository,
    adjustLightIntensityCommandRepository,
    holdToDimCoordinator,
    options.eventBus,
    options.clock,
    options.commandIdGenerator,
    options.logger,
    options.midiEchoSuppressionPort,
  );
  const submitToggleLightCommandUseCase = new SubmitToggleLightCommandService(
    lightCatalogRepository,
    toggleLightCommandRepository,
    options.eventBus,
    options.clock,
    options.commandIdGenerator,
  );
  const replayPendingToggleLightCommandsUseCase =
    new ReplayPendingToggleLightCommandsService(
      toggleLightCommandRepository,
      options.eventBus,
      options.clock,
    );
  const submitAdjustLightIntensityCommandUseCase =
    new SubmitAdjustLightIntensityCommandService(
      activeLightRepository,
      lightCatalogRepository,
      adjustLightIntensityCommandRepository,
      options.eventBus,
      options.clock,
      options.commandIdGenerator,
    );
  const replayPendingAdjustLightIntensityCommandsUseCase =
    new ReplayPendingAdjustLightIntensityCommandsService(
      adjustLightIntensityCommandRepository,
      options.eventBus,
      options.clock,
    );
  const synchronizeMappedLightStatesUseCase =
    new SynchronizeMappedLightStatesService(
      lightCatalogRepository,
      activeLightRepository,
      hueBridgeAdapter,
      options.eventBus,
      options.clock,
      options.logger,
    );

  return {
    loadLightControlConfigurationUseCase,
    receiveMidiInputUseCase,
    submitToggleLightCommandUseCase,
    replayPendingToggleLightCommandsUseCase,
    submitAdjustLightIntensityCommandUseCase,
    replayPendingAdjustLightIntensityCommandsUseCase,
    synchronizeMappedLightStatesUseCase,
    lightCatalogRepository,
    activeLightRepository,
    toggleLightCommandRepository,
    adjustLightIntensityCommandRepository,
    clearHoldTimers: () => {
      holdToDimCoordinator.reset();
    },
  };
}
