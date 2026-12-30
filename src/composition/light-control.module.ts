import {
  type DynamicModule,
  Inject,
  Module,
  type ModuleMetadata,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { LightControlStartupAdapter } from '../adapters/in/lifecycle/light-control-startup.adapter';
import { LightStateSynchronizationSchedulerAdapter } from '../adapters/in/lifecycle/light-state-synchronization-scheduler.adapter';
import { MidiHardwareInputAdapter } from '../adapters/in/midi/midi-hardware-input.adapter';
import { MidiMessageDecoder } from '../adapters/in/midi/midi-message.decoder';
import { LightControlRestController } from '../adapters/in/rest/light-control.controller';
import { RestExceptionFilter } from '../adapters/in/rest/rest-exception.filter';
import type { InProcessAsyncEventBusAdapter } from '../adapters/out/events/in-process-async-event-bus.adapter';
import {
  LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE,
  type LoadLightControlConfigurationUseCase,
} from '../ports/in/light-control/load-light-control-configuration.use-case';
import {
  RECEIVE_MIDI_INPUT_USE_CASE,
  type ReceiveMidiInputUseCase,
} from '../ports/in/light-control/receive-midi-input.use-case';
import {
  REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE,
  type ReplayPendingAdjustLightIntensityCommandsUseCase,
} from '../ports/in/light-control/replay-pending-adjust-light-intensity-commands.use-case';
import {
  REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE,
  type ReplayPendingToggleLightCommandsUseCase,
} from '../ports/in/light-control/replay-pending-toggle-light-commands.use-case';
import {
  SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE,
  type SubmitAdjustLightIntensityCommandUseCase,
} from '../ports/in/light-control/submit-adjust-light-intensity-command.use-case';
import {
  SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE,
  type SubmitToggleLightCommandUseCase,
} from '../ports/in/light-control/submit-toggle-light-command.use-case';
import {
  SYNCHRONIZE_MAPPED_LIGHT_STATES_USE_CASE,
  type SynchronizeMappedLightStatesUseCase,
} from '../ports/in/light-control/synchronize-mapped-light-states.use-case';
import type { ClockPort } from '../ports/out/shared/clock.port';
import type { CommandIdGeneratorPort } from '../ports/out/shared/command-id-generator.port';
import type { LoggerPort } from '../ports/out/shared/logger.port';
import type { MidiEchoSuppressionPort } from '../ports/out/shared/midi-echo-suppression.port';
import {
  DEFAULT_BUTTON_MAPPINGS_FILE_PATH,
  DEFAULT_COMMAND_STORE_FILE_PATH,
  DEFAULT_INTENSITY_COMMAND_STORE_FILE_PATH,
  DEFAULT_LIGHT_CATALOG_FILE_PATH,
  normalizeHueBridgeBaseUrl,
  resolveBooleanEnvFlag,
  resolveEnvString,
  resolvePositiveIntEnv,
} from './env.helpers';
import {
  createLightControlGraph,
  type LightControlGraph,
} from './light-control.wiring';
import { SharedInfrastructureModule } from './shared-infrastructure.module';
import {
  CLOCK_PORT,
  COMMAND_ID_GENERATOR_PORT,
  IN_PROCESS_ASYNC_EVENT_BUS,
  LIGHT_CONTROL_GRAPH,
  LOGGER_PORT,
  MIDI_ECHO_SUPPRESSION_PORT,
} from './tokens';

export interface LightControlModuleOptions {
  readonly imports?: ModuleMetadata['imports'];
}

@Module({})
export class LightControlModule implements OnModuleDestroy {
  public constructor(
    @Inject(LIGHT_CONTROL_GRAPH)
    private readonly graph: LightControlGraph,
  ) {}

  public onModuleDestroy(): void {
    this.graph.clearHoldTimers();
  }

  public static register(options?: LightControlModuleOptions): DynamicModule {
    return {
      module: LightControlModule,
      imports: [SharedInfrastructureModule, ...(options?.imports ?? [])],
      controllers: [LightControlRestController],
      providers: [
        {
          provide: APP_FILTER,
          useClass: RestExceptionFilter,
        },
        {
          provide: LIGHT_CONTROL_GRAPH,
          inject: [
            ConfigService,
            CLOCK_PORT,
            COMMAND_ID_GENERATOR_PORT,
            LOGGER_PORT,
            IN_PROCESS_ASYNC_EVENT_BUS,
            { token: MIDI_ECHO_SUPPRESSION_PORT, optional: true },
          ],
          useFactory: (
            configService: ConfigService,
            clock: ClockPort,
            commandIdGenerator: CommandIdGeneratorPort,
            logger: LoggerPort,
            eventBus: InProcessAsyncEventBusAdapter,
            midiEchoSuppressionPort?: MidiEchoSuppressionPort,
          ): LightControlGraph =>
            createLightControlGraph({
              lightCatalogFilePath: resolveEnvString(
                configService,
                'LIGHT_CATALOG_FILE_PATH',
                DEFAULT_LIGHT_CATALOG_FILE_PATH,
              ),
              buttonMappingsFilePath: resolveEnvString(
                configService,
                'BUTTON_MAPPINGS_FILE_PATH',
                DEFAULT_BUTTON_MAPPINGS_FILE_PATH,
              ),
              commandStoreFilePath: resolveEnvString(
                configService,
                'COMMAND_STORE_FILE_PATH',
                DEFAULT_COMMAND_STORE_FILE_PATH,
              ),
              intensityCommandStoreFilePath: resolveEnvString(
                configService,
                'INTENSITY_COMMAND_STORE_FILE_PATH',
                DEFAULT_INTENSITY_COMMAND_STORE_FILE_PATH,
              ),
              intensityControlConfigSource: () => ({
                rawIncreaseButtonId: configService.get<string>(
                  'INTENSITY_INCREASE_BUTTON_ID',
                ),
                rawDecreaseButtonId: configService.get<string>(
                  'INTENSITY_DECREASE_BUTTON_ID',
                ),
                rawIntensityStep: configService.get<string>('INTENSITY_STEP'),
                rawHoldThresholdMs:
                  configService.get<string>('HOLD_THRESHOLD_MS'),
              }),
              hueBridgeConfig: {
                baseUrl: normalizeHueBridgeBaseUrl(
                  configService.get<string>('HUE_BRIDGE_HOST'),
                ),
                applicationKey:
                  configService.get<string>('HUE_APPLICATION_KEY') ?? '',
                timeoutMs: resolvePositiveIntEnv(
                  configService,
                  'HUE_BRIDGE_TIMEOUT_MS',
                  5000,
                ),
                allowInsecureTls: resolveBooleanEnvFlag(
                  configService,
                  'HUE_BRIDGE_ALLOW_INSECURE_TLS',
                  true,
                ),
              },
              eventBus,
              clock,
              commandIdGenerator,
              logger,
              midiEchoSuppressionPort,
            }),
        },
        {
          provide: LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE,
          inject: [LIGHT_CONTROL_GRAPH],
          useFactory: (
            graph: LightControlGraph,
          ): LoadLightControlConfigurationUseCase =>
            graph.loadLightControlConfigurationUseCase,
        },
        {
          provide: RECEIVE_MIDI_INPUT_USE_CASE,
          inject: [LIGHT_CONTROL_GRAPH],
          useFactory: (graph: LightControlGraph): ReceiveMidiInputUseCase =>
            graph.receiveMidiInputUseCase,
        },
        {
          provide: SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE,
          inject: [LIGHT_CONTROL_GRAPH],
          useFactory: (
            graph: LightControlGraph,
          ): SubmitToggleLightCommandUseCase =>
            graph.submitToggleLightCommandUseCase,
        },
        {
          provide: REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE,
          inject: [LIGHT_CONTROL_GRAPH],
          useFactory: (
            graph: LightControlGraph,
          ): ReplayPendingToggleLightCommandsUseCase =>
            graph.replayPendingToggleLightCommandsUseCase,
        },
        {
          provide: SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE,
          inject: [LIGHT_CONTROL_GRAPH],
          useFactory: (
            graph: LightControlGraph,
          ): SubmitAdjustLightIntensityCommandUseCase =>
            graph.submitAdjustLightIntensityCommandUseCase,
        },
        {
          provide: REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE,
          inject: [LIGHT_CONTROL_GRAPH],
          useFactory: (
            graph: LightControlGraph,
          ): ReplayPendingAdjustLightIntensityCommandsUseCase =>
            graph.replayPendingAdjustLightIntensityCommandsUseCase,
        },
        {
          provide: SYNCHRONIZE_MAPPED_LIGHT_STATES_USE_CASE,
          inject: [LIGHT_CONTROL_GRAPH],
          useFactory: (
            graph: LightControlGraph,
          ): SynchronizeMappedLightStatesUseCase =>
            graph.synchronizeMappedLightStatesUseCase,
        },
        LightStateSynchronizationSchedulerAdapter,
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
          ): MidiHardwareInputAdapter =>
            new MidiHardwareInputAdapter(
              midiMessageDecoder,
              receiveMidiInputUseCase,
              {
                midiEnabled: resolveBooleanEnvFlag(
                  configService,
                  'MIDI_ENABLED',
                  true,
                ),
              },
            ),
        },
      ],
      exports: [
        LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE,
        RECEIVE_MIDI_INPUT_USE_CASE,
        SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE,
        REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE,
        SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE,
        REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE,
        SYNCHRONIZE_MAPPED_LIGHT_STATES_USE_CASE,
      ],
    };
  }
}
