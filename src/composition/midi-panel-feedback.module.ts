import { Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MidiPanelFeedbackStartupAdapter } from '../adapters/in/lifecycle/midi-panel-feedback-startup.adapter';
import type { InProcessAsyncEventBusAdapter } from '../adapters/out/events/in-process-async-event-bus.adapter';
import {
  GET_PANEL_LED_CONFIGURATION_USE_CASE,
  type GetPanelLedConfigurationUseCase,
} from '../ports/in/midi-panel-feedback/get-panel-led-configuration.use-case';
import {
  LOAD_PANEL_LED_CONFIGURATION_USE_CASE,
  type LoadPanelLedConfigurationUseCase,
} from '../ports/in/midi-panel-feedback/load-panel-led-configuration.use-case';
import type { ClockPort } from '../ports/out/shared/clock.port';
import type { LoggerPort } from '../ports/out/shared/logger.port';
import type { MidiEchoSuppressionPort } from '../ports/out/shared/midi-echo-suppression.port';
import { resolveMidiOutputEnabled } from './env.helpers';
import {
  createMidiPanelFeedbackGraph,
  type MidiPanelFeedbackGraph,
} from './midi-panel-feedback.wiring';
import { SharedInfrastructureModule } from './shared-infrastructure.module';
import {
  CLOCK_PORT,
  IN_PROCESS_ASYNC_EVENT_BUS,
  LOGGER_PORT,
  MIDI_ECHO_SUPPRESSION_PORT,
  MIDI_PANEL_FEEDBACK_GRAPH,
} from './tokens';

@Module({
  imports: [SharedInfrastructureModule],
  providers: [
    {
      provide: MIDI_PANEL_FEEDBACK_GRAPH,
      inject: [
        ConfigService,
        CLOCK_PORT,
        LOGGER_PORT,
        IN_PROCESS_ASYNC_EVENT_BUS,
      ],
      useFactory: (
        configService: ConfigService,
        clock: ClockPort,
        logger: LoggerPort,
        eventBus: InProcessAsyncEventBusAdapter,
      ): MidiPanelFeedbackGraph =>
        createMidiPanelFeedbackGraph({
          configSource: {
            readLedOnVelocity: () =>
              configService.get<string>('MIDI_PANEL_LED_ON_VELOCITY'),
            readLedOffVelocity: () =>
              configService.get<string>('MIDI_PANEL_LED_OFF_VELOCITY'),
            readTargetOutputDeviceFilter: () =>
              configService.get<string>('MIDI_PANEL_OUTPUT_DEVICE_FILTER') ??
              configService.get<string>('MIDI_OUTPUT_PORT_NAME_PREFIX'),
            readSelfEchoSuppressionMs: () =>
              configService.get<string>('MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS'),
            readLightStateSyncIntervalSeconds: () =>
              configService.get<string>(
                'MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS',
              ),
          },
          midiOutputEnabled: resolveMidiOutputEnabled(configService),
          eventBus,
          clock,
          logger,
        }),
    },
    {
      provide: LOAD_PANEL_LED_CONFIGURATION_USE_CASE,
      inject: [MIDI_PANEL_FEEDBACK_GRAPH],
      useFactory: (
        graph: MidiPanelFeedbackGraph,
      ): LoadPanelLedConfigurationUseCase =>
        graph.loadPanelLedConfigurationUseCase,
    },
    {
      provide: GET_PANEL_LED_CONFIGURATION_USE_CASE,
      inject: [MIDI_PANEL_FEEDBACK_GRAPH],
      useFactory: (
        graph: MidiPanelFeedbackGraph,
      ): GetPanelLedConfigurationUseCase =>
        graph.getPanelLedConfigurationUseCase,
    },
    {
      provide: MIDI_ECHO_SUPPRESSION_PORT,
      inject: [MIDI_PANEL_FEEDBACK_GRAPH],
      useFactory: (graph: MidiPanelFeedbackGraph): MidiEchoSuppressionPort =>
        graph.midiEchoSuppressionPort,
    },
    MidiPanelFeedbackStartupAdapter,
  ],
  exports: [
    LOAD_PANEL_LED_CONFIGURATION_USE_CASE,
    GET_PANEL_LED_CONFIGURATION_USE_CASE,
    MIDI_ECHO_SUPPRESSION_PORT,
  ],
})
export class MidiPanelFeedbackModule implements OnModuleDestroy {
  public constructor(
    @Inject(MIDI_PANEL_FEEDBACK_GRAPH)
    private readonly graph: MidiPanelFeedbackGraph,
  ) {}

  public onModuleDestroy(): void {
    this.graph.closePorts();
  }
}
