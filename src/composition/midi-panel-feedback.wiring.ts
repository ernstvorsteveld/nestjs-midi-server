import {
  EnvPanelLedConfigAdapter,
  type EnvPanelLedConfigSource,
} from '../adapters/out/config/env-panel-led-config.adapter';
import type { InProcessAsyncEventBusAdapter } from '../adapters/out/events/in-process-async-event-bus.adapter';
import { InMemoryMidiSelfEchoRegistry } from '../adapters/out/midi/in-memory-midi-self-echo-registry';
import { MidiHardwareOutputAdapter } from '../adapters/out/midi/midi-hardware-output.adapter';
import { InMemoryPanelLedConfigurationRepository } from '../adapters/out/persistence/in-memory-panel-led-configuration.repository';
import { GetPanelLedConfigurationService } from '../application/midi-panel-feedback/get-panel-led-configuration.service';
import { LoadPanelLedConfigurationService } from '../application/midi-panel-feedback/load-panel-led-configuration.service';
import { SyncMidiPanelIndicatorAsyncHandler } from '../application/midi-panel-feedback/sync-midi-panel-indicator.async-handler';
import type { MidiOutputDeviceFilter } from '../domain/model/midi-panel-feedback/midi-output-device-filter.vo';
import type { HoldToDimLightTurnedOnEvent } from '../domain/model/shared/hold-to-dim-light-turned-on.event';
import type { LightToggledEvent } from '../domain/model/shared/light-toggled.event';
import type { MappedLightStatesSynchronizedEvent } from '../domain/model/shared/mapped-light-states-synchronized.event';
import type { GetPanelLedConfigurationUseCase } from '../ports/in/midi-panel-feedback/get-panel-led-configuration.use-case';
import type { LoadPanelLedConfigurationUseCase } from '../ports/in/midi-panel-feedback/load-panel-led-configuration.use-case';
import type { ClockPort } from '../ports/out/shared/clock.port';
import type { LoggerPort } from '../ports/out/shared/logger.port';
import type { MidiEchoSuppressionPort } from '../ports/out/shared/midi-echo-suppression.port';

export interface MidiPanelFeedbackWiringOptions {
  readonly configSource: EnvPanelLedConfigSource;
  readonly midiOutputEnabled: boolean;
  readonly targetOutputDeviceFilter?: MidiOutputDeviceFilter;
  readonly portNamePrefix?: string;
  readonly eventBus: InProcessAsyncEventBusAdapter;
  readonly clock: ClockPort;
  readonly logger: LoggerPort;
}

export interface MidiPanelFeedbackGraph {
  readonly loadPanelLedConfigurationUseCase: LoadPanelLedConfigurationUseCase;
  readonly getPanelLedConfigurationUseCase: GetPanelLedConfigurationUseCase;
  readonly midiEchoSuppressionPort: MidiEchoSuppressionPort;
  readonly midiHardwareOutputAdapter: MidiHardwareOutputAdapter;
  readonly syncMidiPanelIndicatorAsyncHandler: SyncMidiPanelIndicatorAsyncHandler;
  closePorts(): void;
}

/**
 * Pure TypeScript wiring builder for the MIDI Panel Feedback capability graph.
 * Shared by the production MidiPanelFeedbackModule and inbound-port test harnesses
 * so production and test wiring stay identical without NestJS coupling.
 */
export function createMidiPanelFeedbackGraph(
  options: MidiPanelFeedbackWiringOptions,
): MidiPanelFeedbackGraph {
  const panelLedConfigurationPort = new EnvPanelLedConfigAdapter(
    options.configSource,
    options.logger,
  );
  const panelLedConfigurationRepository =
    new InMemoryPanelLedConfigurationRepository();
  const midiSelfEchoRegistry = new InMemoryMidiSelfEchoRegistry();
  const midiHardwareOutputAdapter = new MidiHardwareOutputAdapter(
    {
      midiOutputEnabled: options.midiOutputEnabled,
      targetOutputDeviceFilter: options.targetOutputDeviceFilter,
      portNamePrefix: options.portNamePrefix,
    },
    options.logger,
  );

  const loadPanelLedConfigurationUseCase = new LoadPanelLedConfigurationService(
    panelLedConfigurationPort,
    panelLedConfigurationRepository,
    midiHardwareOutputAdapter,
  );
  const getPanelLedConfigurationUseCase = new GetPanelLedConfigurationService(
    panelLedConfigurationRepository,
  );

  const syncMidiPanelIndicatorAsyncHandler =
    new SyncMidiPanelIndicatorAsyncHandler(
      panelLedConfigurationRepository,
      midiHardwareOutputAdapter,
      midiSelfEchoRegistry,
      options.clock,
      options.logger,
    );

  options.eventBus.subscribe<LightToggledEvent>('LIGHT_TOGGLED', (event) =>
    syncMidiPanelIndicatorAsyncHandler.handle(event),
  );
  options.eventBus.subscribe<HoldToDimLightTurnedOnEvent>(
    'HOLD_TO_DIM_LIGHT_TURNED_ON',
    (event) =>
      syncMidiPanelIndicatorAsyncHandler.handleHoldToDimTurnedOn(event),
  );
  options.eventBus.subscribe<MappedLightStatesSynchronizedEvent>(
    'MAPPED_LIGHT_STATES_SYNCHRONIZED',
    (event) =>
      syncMidiPanelIndicatorAsyncHandler.handleSynchronizedStates(event),
  );

  return {
    loadPanelLedConfigurationUseCase,
    getPanelLedConfigurationUseCase,
    midiEchoSuppressionPort: midiSelfEchoRegistry,
    midiHardwareOutputAdapter,
    syncMidiPanelIndicatorAsyncHandler,
    closePorts: (): void => {
      midiHardwareOutputAdapter.closePorts();
    },
  };
}
