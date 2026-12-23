import { Module, type OnModuleDestroy } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { LightControlStartupAdapter } from './adapters/in/lifecycle/light-control-startup.adapter';
import { MidiPanelFeedbackStartupAdapter } from './adapters/in/lifecycle/midi-panel-feedback-startup.adapter';
import { MidiHardwareInputAdapter } from './adapters/in/midi/midi-hardware-input.adapter';
import { MidiMessageDecoder } from './adapters/in/midi/midi-message.decoder';
import { LightControlRestController } from './adapters/in/rest/light-control.controller';
import { RestExceptionFilter } from './adapters/in/rest/rest-exception.filter';
import { InProcessAsyncEventBusAdapter } from './adapters/out/events/in-process-async-event-bus.adapter';
import { HueBridgeHttpAdapter } from './adapters/out/hue/hue-bridge-http.adapter';
import { MidiHardwareOutputAdapter } from './adapters/out/midi/midi-hardware-output.adapter';
import { EnvIntensityControlConfigAdapter } from './adapters/out/persistence/env-intensity-control-config.adapter';
import { EnvPanelLedConfigAdapter } from './adapters/out/persistence/env-panel-led-config.adapter';
import { InMemoryActiveLightRepository } from './adapters/out/persistence/in-memory-active-light.repository';
import { InMemoryLightCatalogRepository } from './adapters/out/persistence/in-memory-light-catalog.repository';
import { InMemoryMidiSelfEchoRegistry } from './adapters/out/persistence/in-memory-midi-self-echo-registry';
import { InMemoryPanelLedConfigurationRepository } from './adapters/out/persistence/in-memory-panel-led-configuration.repository';
import { JsonButtonMappingConfigAdapter } from './adapters/out/persistence/json-button-mapping-config.adapter';
import { JsonFileAdjustLightIntensityCommandRepository } from './adapters/out/persistence/json-file-adjust-light-intensity-command.repository';
import { JsonFileToggleLightCommandRepository } from './adapters/out/persistence/json-file-toggle-light-command.repository';
import { JsonLightCatalogConfigAdapter } from './adapters/out/persistence/json-light-catalog-config.adapter';
import { SystemClockAdapter } from './adapters/out/system/system-clock.adapter';
import { UuidCommandIdGeneratorAdapter } from './adapters/out/system/uuid-command-id-generator.adapter';
import { AdjustLightIntensityCommandAsyncHandler } from './application/adjust-light-intensity-command.async-handler';
import { LoadLightControlConfigurationService } from './application/load-light-control-configuration.service';
import { LoadPanelLedConfigurationService } from './application/load-panel-led-configuration.service';
import { ReceiveMidiInputService } from './application/receive-midi-input.service';
import { ReplayPendingAdjustLightIntensityCommandsService } from './application/replay-pending-adjust-light-intensity-commands.service';
import { ReplayPendingToggleLightCommandsService } from './application/replay-pending-toggle-light-commands.service';
import { SubmitAdjustLightIntensityCommandService } from './application/submit-adjust-light-intensity-command.service';
import { SubmitToggleLightCommandService } from './application/submit-toggle-light-command.service';
import { SyncMidiPanelIndicatorAsyncHandler } from './application/sync-midi-panel-indicator.async-handler';
import { ToggleLightCommandAsyncHandler } from './application/toggle-light-command.async-handler';
import { ButtonMappingResolver } from './domain/services/button-mapping-resolver.service';
import { MidiInputTriggerPolicy } from './domain/services/midi-input-trigger.policy';
import {
  LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE,
  type LoadLightControlConfigurationUseCase,
} from './ports/in/load-light-control-configuration.use-case';
import {
  LOAD_PANEL_LED_CONFIGURATION_USE_CASE,
  type LoadPanelLedConfigurationUseCase,
} from './ports/in/load-panel-led-configuration.use-case';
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
import type { MidiOutputPort } from './ports/out/midi-output.port';
import {
  MIDI_SELF_ECHO_REGISTRY,
  type MidiSelfEchoRegistry,
} from './ports/out/midi-self-echo-registry.port';
import type { PanelLedConfigurationPort } from './ports/out/panel-led-configuration.port';
import type { PanelLedConfigurationRepository } from './ports/out/panel-led-configuration.repository';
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
const PANEL_LED_CONFIGURATION_PORT = Symbol('PANEL_LED_CONFIGURATION_PORT');
const LIGHT_CATALOG_REPOSITORY = Symbol('LIGHT_CATALOG_REPOSITORY');
const ACTIVE_LIGHT_REPOSITORY = Symbol('ACTIVE_LIGHT_REPOSITORY');
const PANEL_LED_CONFIGURATION_REPOSITORY = Symbol(
  'PANEL_LED_CONFIGURATION_REPOSITORY',
);
const TOGGLE_LIGHT_COMMAND_REPOSITORY = Symbol(
  'TOGGLE_LIGHT_COMMAND_REPOSITORY',
);
const ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY = Symbol(
  'ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY',
);
const HUE_BRIDGE_PORT = Symbol('HUE_BRIDGE_PORT');
const MIDI_HARDWARE_OUTPUT_ADAPTER = Symbol('MIDI_HARDWARE_OUTPUT_ADAPTER');
const MIDI_OUTPUT_PORT = Symbol('MIDI_OUTPUT_PORT');
const MIDI_OUTPUT_LIFECYCLE = Symbol('MIDI_OUTPUT_LIFECYCLE');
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
const SYNC_MIDI_PANEL_INDICATOR_ASYNC_HANDLER = Symbol(
  'SYNC_MIDI_PANEL_INDICATOR_ASYNC_HANDLER',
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

function resolveOptionalEnvString(
  configService: ConfigService,
  key: string,
): string | undefined {
  const value = configService.get<string>(key);
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function resolveMidiOutputEnabled(configService: ConfigService): boolean {
  const rawMidiOutputEnabled = resolveOptionalEnvString(
    configService,
    'MIDI_OUTPUT_ENABLED',
  );
  if (rawMidiOutputEnabled !== undefined) {
    return rawMidiOutputEnabled.toLowerCase() !== 'false';
  }
  const rawMidiEnabled = resolveOptionalEnvString(
    configService,
    'MIDI_ENABLED',
  );
  if (rawMidiEnabled !== undefined) {
    return rawMidiEnabled.toLowerCase() !== 'false';
  }
  return true;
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
      provide: PANEL_LED_CONFIGURATION_PORT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): PanelLedConfigurationPort =>
        new EnvPanelLedConfigAdapter({
          readLedOnVelocity: () =>
            configService.get<string>('MIDI_PANEL_LED_ON_VELOCITY'),
          readLedOffVelocity: () =>
            configService.get<string>('MIDI_PANEL_LED_OFF_VELOCITY'),
          readTargetOutputDeviceFilter: () =>
            configService.get<string>('MIDI_PANEL_OUTPUT_DEVICE_FILTER') ??
            configService.get<string>('MIDI_OUTPUT_PORT_NAME_PREFIX'),
          readSelfEchoSuppressionMs: () =>
            configService.get<string>('MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS'),
        }),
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
      provide: PANEL_LED_CONFIGURATION_REPOSITORY,
      useFactory: (): PanelLedConfigurationRepository =>
        new InMemoryPanelLedConfigurationRepository(),
    },
    {
      provide: MIDI_SELF_ECHO_REGISTRY,
      useFactory: (): MidiSelfEchoRegistry =>
        new InMemoryMidiSelfEchoRegistry(),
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
      provide: MIDI_HARDWARE_OUTPUT_ADAPTER,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): MidiHardwareOutputAdapter =>
        new MidiHardwareOutputAdapter({
          midiOutputEnabled: resolveMidiOutputEnabled(configService),
        }),
    },
    {
      provide: MIDI_OUTPUT_PORT,
      useExisting: MIDI_HARDWARE_OUTPUT_ADAPTER,
    },
    {
      provide: MIDI_OUTPUT_LIFECYCLE,
      inject: [MIDI_HARDWARE_OUTPUT_ADAPTER],
      useFactory: (
        midiHardwareOutputAdapter: MidiHardwareOutputAdapter,
      ): OnModuleDestroy => ({
        onModuleDestroy(): void {
          midiHardwareOutputAdapter.closePorts();
        },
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
      provide: SYNC_MIDI_PANEL_INDICATOR_ASYNC_HANDLER,
      inject: [
        PANEL_LED_CONFIGURATION_REPOSITORY,
        MIDI_OUTPUT_PORT,
        MIDI_SELF_ECHO_REGISTRY,
        CLOCK_PORT,
        IN_PROCESS_ASYNC_EVENT_BUS,
      ],
      useFactory: (
        panelLedConfigurationRepository: PanelLedConfigurationRepository,
        midiOutputPort: MidiOutputPort,
        midiSelfEchoRegistry: MidiSelfEchoRegistry,
        clockPort: ClockPort,
        eventBus: InProcessAsyncEventBusAdapter,
      ): SyncMidiPanelIndicatorAsyncHandler => {
        const asyncHandler = new SyncMidiPanelIndicatorAsyncHandler(
          panelLedConfigurationRepository,
          midiOutputPort,
          midiSelfEchoRegistry,
          clockPort,
        );
        eventBus.subscribeToLightToggled((event) =>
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
      provide: LOAD_PANEL_LED_CONFIGURATION_USE_CASE,
      inject: [
        PANEL_LED_CONFIGURATION_PORT,
        PANEL_LED_CONFIGURATION_REPOSITORY,
        MIDI_OUTPUT_PORT,
      ],
      useFactory: (
        panelLedConfigurationPort: PanelLedConfigurationPort,
        panelLedConfigurationRepository: PanelLedConfigurationRepository,
        midiOutputPort: MidiOutputPort,
      ): LoadPanelLedConfigurationUseCase =>
        new LoadPanelLedConfigurationService(
          panelLedConfigurationPort,
          panelLedConfigurationRepository,
          midiOutputPort,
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
        MIDI_SELF_ECHO_REGISTRY,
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
        midiSelfEchoRegistry: MidiSelfEchoRegistry,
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
          midiSelfEchoRegistry,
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
    MidiPanelFeedbackStartupAdapter,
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
