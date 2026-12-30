import { NoteOnIndicatorSignal } from '../../domain/model/midi-panel-feedback/note-on-indicator-signal.vo';
import type { PanelLedConfiguration } from '../../domain/model/midi-panel-feedback/panel-led-configuration.aggregate';
import type { ButtonId } from '../../domain/model/shared/button-id.vo';
import type { HoldToDimLightTurnedOnEvent } from '../../domain/model/shared/hold-to-dim-light-turned-on.event';
import { LightState } from '../../domain/model/shared/light-state.vo';
import type { LightToggledEvent } from '../../domain/model/shared/light-toggled.event';
import type { MappedLightStatesSynchronizedEvent } from '../../domain/model/shared/mapped-light-states-synchronized.event';
import type { MidiOutputPort } from '../../ports/out/midi-panel-feedback/midi-output.port';
import type { MidiSelfEchoRegistry } from '../../ports/out/midi-panel-feedback/midi-self-echo-registry.port';
import type { PanelLedConfigurationRepository } from '../../ports/out/midi-panel-feedback/panel-led-configuration.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { LoggerPort } from '../../ports/out/shared/logger.port';

/**
 * Dedicated asynchronous event handler synchronizing physical MIDI Button Indicator Lights
 * in response to completed LightToggledEvents (idempotently by CommandId),
 * HoldToDimLightTurnedOnEvents, and MappedLightStatesSynchronizedEvents
 * (full refresh every cycle), with full fault isolation.
 */
export class SyncMidiPanelIndicatorAsyncHandler {
  private static readonly DEFAULT_MAX_PROCESSED_COMMAND_IDS = 10_000;

  private readonly inFlightCommandIds = new Set<string>();
  private readonly processedCommandIds = new Set<string>();
  private readonly maxProcessedCommandIds: number;

  public constructor(
    private readonly panelLedConfigurationRepository: PanelLedConfigurationRepository,
    private readonly midiOutputPort: MidiOutputPort,
    private readonly midiSelfEchoRegistry: MidiSelfEchoRegistry,
    private readonly clockPort: ClockPort,
    private readonly logger: LoggerPort,
    maxProcessedCommandIds: number = SyncMidiPanelIndicatorAsyncHandler.DEFAULT_MAX_PROCESSED_COMMAND_IDS,
  ) {
    this.maxProcessedCommandIds =
      Number.isInteger(maxProcessedCommandIds) && maxProcessedCommandIds > 0
        ? maxProcessedCommandIds
        : SyncMidiPanelIndicatorAsyncHandler.DEFAULT_MAX_PROCESSED_COMMAND_IDS;
  }

  public async handle(event: LightToggledEvent): Promise<void> {
    const commandIdKey = event.commandId.value;
    if (
      this.inFlightCommandIds.has(commandIdKey) ||
      this.processedCommandIds.has(commandIdKey)
    ) {
      this.logger.info(
        `[SyncMidiPanelIndicatorAsyncHandler] Skipping duplicate or in-flight CommandId=${commandIdKey}`,
      );
      return;
    }

    this.inFlightCommandIds.add(commandIdKey);

    try {
      const configuration = await this.panelLedConfigurationRepository.get();
      const signal = await this.prepareIndicatorSignal(
        configuration,
        event.buttonId,
        event.newState,
      );
      await this.midiOutputPort.sendNoteOnIndicator(signal);
      this.recordProcessedCommandId(commandIdKey);

      this.logger.info(
        `[SyncMidiPanelIndicatorAsyncHandler] Synchronized MIDI panel indicator for CommandId=${commandIdKey}: buttonId=${signal.buttonId.value}, lightState=${event.newState.value}, velocity=${signal.velocity.value}`,
      );
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `[SyncMidiPanelIndicatorAsyncHandler] Failed to synchronize MIDI panel indicator for CommandId=${commandIdKey}: ${detail}`,
      );
    } finally {
      this.inFlightCommandIds.delete(commandIdKey);
    }
  }

  public async handleHoldToDimTurnedOn(
    event: HoldToDimLightTurnedOnEvent,
  ): Promise<void> {
    try {
      if (!this.midiOutputPort.hasConnectedTargetDevices()) {
        this.logger.info(
          `[SyncMidiPanelIndicatorAsyncHandler] Skipping Hold-to-Dim MIDI panel indicator for buttonId=${event.buttonId.value}, lightId=${event.lightId.value}: no connected Target MIDI Output Devices`,
        );
        return;
      }

      const configuration = await this.panelLedConfigurationRepository.get();
      const signal = await this.prepareIndicatorSignal(
        configuration,
        event.buttonId,
        LightState.ON,
      );

      if (!this.midiOutputPort.hasConnectedTargetDevices()) {
        return;
      }

      await this.midiOutputPort.sendNoteOnIndicator(signal);
      this.logger.info(
        `[SyncMidiPanelIndicatorAsyncHandler] Synchronized MIDI panel indicator for Hold-to-Dim turn-on: buttonId=${signal.buttonId.value}, lightId=${event.lightId.value}, lightState=${LightState.ON.value}, velocity=${signal.velocity.value}`,
      );
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `[SyncMidiPanelIndicatorAsyncHandler] Failed to synchronize MIDI panel indicator for Hold-to-Dim turn-on buttonId=${event.buttonId.value}, lightId=${event.lightId.value}: ${detail}`,
      );
    }
  }

  public async handleSynchronizedStates(
    event: MappedLightStatesSynchronizedEvent,
  ): Promise<void> {
    try {
      if (event.observations.length === 0) {
        return;
      }

      if (!this.midiOutputPort.hasConnectedTargetDevices()) {
        this.logger.info(
          `[SyncMidiPanelIndicatorAsyncHandler] Skipping synchronized MIDI panel indicators (phase=${event.phase}): no connected Target MIDI Output Devices`,
        );
        return;
      }

      const configuration = await this.panelLedConfigurationRepository.get();
      const signals: NoteOnIndicatorSignal[] = [];

      for (const observation of event.observations) {
        try {
          const signal = await this.prepareIndicatorSignal(
            configuration,
            observation.buttonId,
            observation.lightState,
          );
          signals.push(signal);
        } catch (error: unknown) {
          const detail = error instanceof Error ? error.message : String(error);
          this.logger.error(
            `[SyncMidiPanelIndicatorAsyncHandler] Failed to prepare MIDI panel indicator (phase=${event.phase}) for buttonId=${observation.buttonId.value}: ${detail}`,
          );
        }
      }

      if (
        signals.length > 0 &&
        this.midiOutputPort.hasConnectedTargetDevices()
      ) {
        await this.midiOutputPort.sendNoteOnIndicators(signals);
        this.logger.info(
          `[SyncMidiPanelIndicatorAsyncHandler] Synchronized ${signals.length} MIDI panel indicator(s) (phase=${event.phase})`,
        );
      }
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `[SyncMidiPanelIndicatorAsyncHandler] Failed to handle MappedLightStatesSynchronizedEvent (phase=${event.phase}): ${detail}`,
      );
    }
  }

  private async prepareIndicatorSignal(
    configuration: PanelLedConfiguration,
    buttonId: ButtonId,
    lightState: LightState,
  ): Promise<NoteOnIndicatorSignal> {
    const velocity = configuration.resolveVelocityForLightState(lightState);
    const signal = NoteOnIndicatorSignal.create(buttonId, velocity);

    if (
      signal.velocity.value > 0 &&
      configuration.selfEchoSuppressionWindow.isEnabled() &&
      this.midiOutputPort.hasConnectedTargetDevices()
    ) {
      const expiresAt =
        configuration.selfEchoSuppressionWindow.computeExpiration(
          this.clockPort.now(),
        );
      await this.midiSelfEchoRegistry.recordOutboundSignal(signal, expiresAt);
    }

    return signal;
  }

  private recordProcessedCommandId(commandIdKey: string): void {
    if (this.processedCommandIds.size >= this.maxProcessedCommandIds) {
      const oldestCommandId = this.processedCommandIds.values().next().value;
      if (oldestCommandId !== undefined) {
        this.processedCommandIds.delete(oldestCommandId);
      }
    }
    this.processedCommandIds.add(commandIdKey);
  }
}
