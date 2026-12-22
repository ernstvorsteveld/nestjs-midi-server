import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { LightControlStartupAdapter } from './adapters/in/lifecycle/light-control-startup.adapter';
import { MidiHardwareInputAdapter } from './adapters/in/midi/midi-hardware-input.adapter';
import { MidiMessageDecoder } from './adapters/in/midi/midi-message.decoder';
import { LightControlRestController } from './adapters/in/rest/light-control.controller';
import { RestExceptionFilter } from './adapters/in/rest/rest-exception.filter';
import { InProcessAsyncEventBusAdapter } from './adapters/out/events/in-process-async-event-bus.adapter';
import { HueBridgeHttpAdapter } from './adapters/out/hue/hue-bridge-http.adapter';
import { EnvIntensityControlConfigAdapter } from './adapters/out/persistence/env-intensity-control-config.adapter';
import { InMemoryActiveLightRepository } from './adapters/out/persistence/in-memory-active-light.repository';
import { InMemoryLightCatalogRepository } from './adapters/out/persistence/in-memory-light-catalog.repository';
import { JsonButtonMappingConfigAdapter } from './adapters/out/persistence/json-button-mapping-config.adapter';
import { JsonFileAdjustLightIntensityCommandRepository } from './adapters/out/persistence/json-file-adjust-light-intensity-command.repository';
import { JsonFileToggleLightCommandRepository } from './adapters/out/persistence/json-file-toggle-light-command.repository';
import { JsonLightCatalogConfigAdapter } from './adapters/out/persistence/json-light-catalog-config.adapter';
import { SystemClockAdapter } from './adapters/out/system/system-clock.adapter';
import { UuidCommandIdGeneratorAdapter } from './adapters/out/system/uuid-command-id-generator.adapter';
import { AdjustLightIntensityCommandAsyncHandler } from './application/adjust-light-intensity-command.async-handler';
import { LoadLightControlConfigurationService } from './application/load-light-control-configuration.service';
import { ReceiveMidiInputService } from './application/receive-midi-input.service';
import { ReplayPendingAdjustLightIntensityCommandsService } from './application/replay-pending-adjust-light-intensity-commands.service';
import { ReplayPendingToggleLightCommandsService } from './application/replay-pending-toggle-light-commands.service';
import { SubmitAdjustLightIntensityCommandService } from './application/submit-adjust-light-intensity-command.service';
import { SubmitToggleLightCommandService } from './application/submit-toggle-light-command.service';
import { ToggleLightCommandAsyncHandler } from './application/toggle-light-command.async-handler';
import { ButtonMappingResolver } from './domain/services/button-mapping-resolver.service';
import { MidiInputTriggerPolicy } from './domain/services/midi-input-trigger.policy';
import {
  LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE,
  type LoadLightControlConfigurationUseCase,
} from './ports/in/load-light-control-configuration.use-case';
import {
  RECEIVE_MIDI_INPUT_USE_CASE,
  type ReceiveMidiInputUseCase,
} from './ports/in/receive-midi-input.use-case';
import {
  REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE,
  type ReplayPendingAdjustLightIntensityCommandsUseCase,
} from './ports/in/replay-pending-adjust-light-intensity-commands.use-case';
import {
  REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE,
  type ReplayPendingToggleLightCommandsUseCase,
} from './ports/in/replay-pending-toggle-light-commands.use-case';
import {
  SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE,
  type SubmitAdjustLightIntensityCommandUseCase,
} from './ports/in/submit-adjust-light-intensity-command.use-case';
import {
  SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE,
  type SubmitToggleLightCommandUseCase,
} from './ports/in/submit-toggle-light-command.use-case';
import type { ActiveLightRepository } from './ports/out/active-light.repository';
import type { AdjustLightIntensityCommandRepository } from './ports/out/adjust-light-intensity-command.repository';
import type { ButtonMappingConfigurationPort } from './ports/out/button-mapping-configuration.port';
import type { ClockPort } from './ports/out/clock.port';
import type { CommandIdGeneratorPort } from './ports/out/command-id-generator.port';
import type { DomainEventPublisher } from './ports/out/domain-event-publisher.port';
import type { HueBridgePort } from './ports/out/hue-bridge.port';
import type { IntensityControlConfigurationPort } from './ports/out/intensity-control-configuration.port';
import type { LightCatalogConfigurationPort } from './ports/out/light-catalog-configuration.port';
import type { LightCatalogRepository } from './ports/out/light-catalog.repository';
import type { ToggleLightCommandRepository } from './ports/out/toggle-light-command.repository';

const DEFAULT_LIGHT_CATALOG_FILE_PATH = '.device_info/device-info.json';
const DEFAULT_BUTTON_MAPPINGS_FILE_PATH = '.device_info/device-mappings.json';
const DEFAULT_COMMAND_STORE_FILE_PATH =
  '.device_info/toggle-light-commands.json';
const DEFAULT_INTENSITY_COMMAND_STORE_FILE_PATH =
  '.device_info/adjust-light-intensity-commands.json';

const LIGHT_CATALOG_CONFIGURATION_PORT = Symbol(
  'LIGHT_CATALOG_CONFIGURATION_PORT',
);
const BUTTON_MAPPING_CONFIGURATION_PORT = Symbol(
  'BUTTON_MAPPING_CONFIGURATION_PORT',
);
const INTENSITY_CONTROL_CONFIGURATION_PORT = Symbol(
  'INTENSITY_CONTROL_CONFIGURATION_PORT',
);
const LIGHT_CATALOG_REPOSITORY = Symbol('LIGHT_CATALOG_REPOSITORY');
const ACTIVE_LIGHT_REPOSITORY = Symbol('ACTIVE_LIGHT_REPOSITORY');
const TOGGLE_LIGHT_COMMAND_REPOSITORY = Symbol(
  'TOGGLE_LIGHT_COMMAND_REPOSITORY',
);
const ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY = Symbol(
  'ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY',
);
const HUE_BRIDGE_PORT = Symbol('HUE_BRIDGE_PORT');
const CLOCK_PORT = Symbol('CLOCK_PORT');
const COMMAND_ID_GENERATOR_PORT = Symbol('COMMAND_ID_GENERATOR_PORT');
const IN_PROCESS_ASYNC_EVENT_BUS = Symbol('IN_PROCESS_ASYNC_EVENT_BUS');
const DOMAIN_EVENT_PUBLISHER = Symbol('DOMAIN_EVENT_PUBLISHER');
const BUTTON_MAPPING_RESOLVER = Symbol('BUTTON_MAPPING_RESOLVER');
const MIDI_INPUT_TRIGGER_POLICY = Symbol('MIDI_INPUT_TRIGGER_POLICY');
const TOGGLE_LIGHT_COMMAND_ASYNC_HANDLER = Symbol(
  'TOGGLE_LIGHT_COMMAND_ASYNC_HANDLER',
);
const ADJUST_LIGHT_INTENSITY_COMMAND_ASYNC_HANDLER = Symbol(
  'ADJUST_LIGHT_INTENSITY_COMMAND_ASYNC_HANDLER',
);

function resolveEnvString(
  configService: ConfigService,
  key: string,
  defaultValue: string,
): string {
  const value = configService.get<string>(key);
  if (value === undefined) {
    return defaultValue;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : defaultValue;
}

function normalizeHueBridgeBaseUrl(rawHost: string | undefined): string {
  if (rawHost === undefined) {
    return '';
  }
  const trimmed = rawHost.trim().replace(/\/+$/, '');
  if (trimmed.length === 0) {
    return '';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
  ],
  controllers: [LightControlRestController],
  providers: [
    {
      provide: APP_FILTER,
      useClass: RestExceptionFilter,
    },
    {
      provide: LIGHT_CATALOG_CONFIGURATION_PORT,
      inject: [ConfigService],
      useFactory: (
        configService: ConfigService,
      ): LightCatalogConfigurationPort =>
        new JsonLightCatalogConfigAdapter(
          resolveEnvString(
            configService,
            'LIGHT_CATALOG_FILE_PATH',
            DEFAULT_LIGHT_CATALOG_FILE_PATH,
          ),
        ),
    },
    {
      provide: BUTTON_MAPPING_CONFIGURATION_PORT,
      inject: [ConfigService],
      useFactory: (
        configService: ConfigService,
      ): ButtonMappingConfigurationPort =>
        new JsonButtonMappingConfigAdapter(
          resolveEnvString(
            configService,
            'BUTTON_MAPPINGS_FILE_PATH',
            DEFAULT_BUTTON_MAPPINGS_FILE_PATH,
          ),
        ),
    },
    {
      provide: INTENSITY_CONTROL_CONFIGURATION_PORT,
      inject: [ConfigService],
      useFactory: (
        configService: ConfigService,
      ): IntensityControlConfigurationPort =>
        new EnvIntensityControlConfigAdapter(() => ({
          rawIncreaseButtonId: configService.get<string>(
            'INTENSITY_INCREASE_BUTTON_ID',
          ),
          rawDecreaseButtonId: configService.get<string>(
            'INTENSITY_DECREASE_BUTTON_ID',
          ),
          rawIntensityStep: configService.get<string>('INTENSITY_STEP'),
        })),
    },
    {
      provide: LIGHT_CATALOG_REPOSITORY,
      useFactory: (): LightCatalogRepository =>
        new InMemoryLightCatalogRepository(),
    },
    {
      provide: ACTIVE_LIGHT_REPOSITORY,
      useFactory: (): ActiveLightRepository =>
        new InMemoryActiveLightRepository(),
    },
    {
      provide: TOGGLE_LIGHT_COMMAND_REPOSITORY,
      inject: [ConfigService],
      useFactory: (
        configService: ConfigService,
      ): ToggleLightCommandRepository =>
        new JsonFileToggleLightCommandRepository(
          resolveEnvString(
            configService,
            'COMMAND_STORE_FILE_PATH',
            DEFAULT_COMMAND_STORE_FILE_PATH,
          ),
        ),
    },
    {
      provide: ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY,
      inject: [ConfigService],
      useFactory: (
        configService: ConfigService,
      ): AdjustLightIntensityCommandRepository =>
        new JsonFileAdjustLightIntensityCommandRepository(
          resolveEnvString(
            configService,
            'INTENSITY_COMMAND_STORE_FILE_PATH',
            DEFAULT_INTENSITY_COMMAND_STORE_FILE_PATH,
          ),
        ),
    },
    {
      provide: HUE_BRIDGE_PORT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): HueBridgePort =>
        new HueBridgeHttpAdapter({
          baseUrl: normalizeHueBridgeBaseUrl(
            configService.get<string>('HUE_BRIDGE_HOST'),
          ),
          applicationKey:
            configService.get<string>('HUE_APPLICATION_KEY') ?? '',
        }),
    },
    {
      provide: CLOCK_PORT,
      useFactory: (): ClockPort => new SystemClockAdapter(),
    },
    {
      provide: COMMAND_ID_GENERATOR_PORT,
      useFactory: (): CommandIdGeneratorPort =>
        new UuidCommandIdGeneratorAdapter(),
    },
    {
      provide: IN_PROCESS_ASYNC_EVENT_BUS,
      useFactory: (): InProcessAsyncEventBusAdapter =>
        new InProcessAsyncEventBusAdapter(),
    },
    {
      provide: DOMAIN_EVENT_PUBLISHER,
      useExisting: IN_PROCESS_ASYNC_EVENT_BUS,
    },
    {
      provide: BUTTON_MAPPING_RESOLVER,
      useFactory: (): ButtonMappingResolver => new ButtonMappingResolver(),
    },
    {
      provide: MIDI_INPUT_TRIGGER_POLICY,
      useFactory: (): MidiInputTriggerPolicy => new MidiInputTriggerPolicy(),
    },
    {
      provide: TOGGLE_LIGHT_COMMAND_ASYNC_HANDLER,
      inject: [
        TOGGLE_LIGHT_COMMAND_REPOSITORY,
        LIGHT_CATALOG_REPOSITORY,
        ACTIVE_LIGHT_REPOSITORY,
        HUE_BRIDGE_PORT,
        DOMAIN_EVENT_PUBLISHER,
        CLOCK_PORT,
        IN_PROCESS_ASYNC_EVENT_BUS,
      ],
      useFactory: (
        toggleLightCommandRepository: ToggleLightCommandRepository,
        lightCatalogRepository: LightCatalogRepository,
        activeLightRepository: ActiveLightRepository,
        hueBridgePort: HueBridgePort,
        domainEventPublisher: DomainEventPublisher,
        clockPort: ClockPort,
        eventBus: InProcessAsyncEventBusAdapter,
      ): ToggleLightCommandAsyncHandler => {
        const asyncHandler = new ToggleLightCommandAsyncHandler(
          toggleLightCommandRepository,
          lightCatalogRepository,
          activeLightRepository,
          hueBridgePort,
          domainEventPublisher,
          clockPort,
        );
        eventBus.subscribeToCommandStored((event) =>
          asyncHandler.handle(event),
        );
        return asyncHandler;
      },
    },
    {
      provide: ADJUST_LIGHT_INTENSITY_COMMAND_ASYNC_HANDLER,
      inject: [
        ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY,
        LIGHT_CATALOG_REPOSITORY,
        HUE_BRIDGE_PORT,
        DOMAIN_EVENT_PUBLISHER,
        CLOCK_PORT,
        IN_PROCESS_ASYNC_EVENT_BUS,
      ],
      useFactory: (
        adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
        lightCatalogRepository: LightCatalogRepository,
        hueBridgePort: HueBridgePort,
        domainEventPublisher: DomainEventPublisher,
        clockPort: ClockPort,
        eventBus: InProcessAsyncEventBusAdapter,
      ): AdjustLightIntensityCommandAsyncHandler => {
        const asyncHandler = new AdjustLightIntensityCommandAsyncHandler(
          adjustLightIntensityCommandRepository,
          lightCatalogRepository,
          hueBridgePort,
          domainEventPublisher,
          clockPort,
        );
        eventBus.subscribeToCommandStored((event) =>
          asyncHandler.handle(event),
        );
        return asyncHandler;
      },
    },
    {
      provide: LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE,
      inject: [
        LIGHT_CATALOG_CONFIGURATION_PORT,
        BUTTON_MAPPING_CONFIGURATION_PORT,
        INTENSITY_CONTROL_CONFIGURATION_PORT,
        BUTTON_MAPPING_RESOLVER,
        LIGHT_CATALOG_REPOSITORY,
      ],
      useFactory: (
        lightCatalogConfigPort: LightCatalogConfigurationPort,
        buttonMappingConfigPort: ButtonMappingConfigurationPort,
        intensityControlConfigPort: IntensityControlConfigurationPort,
        buttonMappingResolver: ButtonMappingResolver,
        lightCatalogRepository: LightCatalogRepository,
      ): LoadLightControlConfigurationUseCase =>
        new LoadLightControlConfigurationService(
          lightCatalogConfigPort,
          buttonMappingConfigPort,
          intensityControlConfigPort,
          buttonMappingResolver,
          lightCatalogRepository,
        ),
    },
    {
      provide: SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE,
      inject: [
        LIGHT_CATALOG_REPOSITORY,
        TOGGLE_LIGHT_COMMAND_REPOSITORY,
        DOMAIN_EVENT_PUBLISHER,
        CLOCK_PORT,
        COMMAND_ID_GENERATOR_PORT,
      ],
      useFactory: (
        lightCatalogRepository: LightCatalogRepository,
        toggleLightCommandRepository: ToggleLightCommandRepository,
        domainEventPublisher: DomainEventPublisher,
        clockPort: ClockPort,
        commandIdGeneratorPort: CommandIdGeneratorPort,
      ): SubmitToggleLightCommandUseCase =>
        new SubmitToggleLightCommandService(
          lightCatalogRepository,
          toggleLightCommandRepository,
          domainEventPublisher,
          clockPort,
          commandIdGeneratorPort,
        ),
    },
    {
      provide: RECEIVE_MIDI_INPUT_USE_CASE,
      inject: [
        MIDI_INPUT_TRIGGER_POLICY,
        LIGHT_CATALOG_REPOSITORY,
        ACTIVE_LIGHT_REPOSITORY,
        TOGGLE_LIGHT_COMMAND_REPOSITORY,
        ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY,
        DOMAIN_EVENT_PUBLISHER,
        CLOCK_PORT,
        COMMAND_ID_GENERATOR_PORT,
      ],
      useFactory: (
        midiInputTriggerPolicy: MidiInputTriggerPolicy,
        lightCatalogRepository: LightCatalogRepository,
        activeLightRepository: ActiveLightRepository,
        toggleLightCommandRepository: ToggleLightCommandRepository,
        adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
        domainEventPublisher: DomainEventPublisher,
        clockPort: ClockPort,
        commandIdGeneratorPort: CommandIdGeneratorPort,
      ): ReceiveMidiInputUseCase =>
        new ReceiveMidiInputService(
          midiInputTriggerPolicy,
          lightCatalogRepository,
          activeLightRepository,
          toggleLightCommandRepository,
          adjustLightIntensityCommandRepository,
          domainEventPublisher,
          clockPort,
          commandIdGeneratorPort,
        ),
    },
    {
      provide: SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE,
      inject: [
        ACTIVE_LIGHT_REPOSITORY,
        LIGHT_CATALOG_REPOSITORY,
        ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY,
        DOMAIN_EVENT_PUBLISHER,
        CLOCK_PORT,
        COMMAND_ID_GENERATOR_PORT,
      ],
      useFactory: (
        activeLightRepository: ActiveLightRepository,
        lightCatalogRepository: LightCatalogRepository,
        adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
        domainEventPublisher: DomainEventPublisher,
        clockPort: ClockPort,
        commandIdGeneratorPort: CommandIdGeneratorPort,
      ): SubmitAdjustLightIntensityCommandUseCase =>
        new SubmitAdjustLightIntensityCommandService(
          activeLightRepository,
          lightCatalogRepository,
          adjustLightIntensityCommandRepository,
          domainEventPublisher,
          clockPort,
          commandIdGeneratorPort,
        ),
    },
    {
      provide: REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE,
      inject: [
        TOGGLE_LIGHT_COMMAND_REPOSITORY,
        DOMAIN_EVENT_PUBLISHER,
        CLOCK_PORT,
      ],
      useFactory: (
        toggleLightCommandRepository: ToggleLightCommandRepository,
        domainEventPublisher: DomainEventPublisher,
        clockPort: ClockPort,
      ): ReplayPendingToggleLightCommandsUseCase =>
        new ReplayPendingToggleLightCommandsService(
          toggleLightCommandRepository,
          domainEventPublisher,
          clockPort,
        ),
    },
    {
      provide: REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE,
      inject: [
        ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY,
        DOMAIN_EVENT_PUBLISHER,
        CLOCK_PORT,
      ],
      useFactory: (
        adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
        domainEventPublisher: DomainEventPublisher,
        clockPort: ClockPort,
      ): ReplayPendingAdjustLightIntensityCommandsUseCase =>
        new ReplayPendingAdjustLightIntensityCommandsService(
          adjustLightIntensityCommandRepository,
          domainEventPublisher,
          clockPort,
        ),
    },
    LightControlStartupAdapter,
    {
      provide: MidiMessageDecoder,
      useFactory: (): MidiMessageDecoder => new MidiMessageDecoder(),
    },
    {
      provide: MidiHardwareInputAdapter,
      inject: [
        MidiMessageDecoder,
        RECEIVE_MIDI_INPUT_USE_CASE,
        ConfigService,
      ],
      useFactory: (
        midiMessageDecoder: MidiMessageDecoder,
        receiveMidiInputUseCase: ReceiveMidiInputUseCase,
        configService: ConfigService,
      ): MidiHardwareInputAdapter => {
        const rawMidiEnabled = configService.get<string>('MIDI_ENABLED');
        const midiEnabled = rawMidiEnabled?.trim().toLowerCase() !== 'false';
        return new MidiHardwareInputAdapter(
          midiMessageDecoder,
          receiveMidiInputUseCase,
          { midiEnabled },
        );
      },
    },
  ],
})
export class AppModule {}
