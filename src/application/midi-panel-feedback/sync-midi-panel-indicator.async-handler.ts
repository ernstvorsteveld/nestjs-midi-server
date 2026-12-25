import { NoteOnIndicatorSignal } from '../../domain/model/midi-panel-feedback/note-on-indicator-signal.vo';
import { LightToggledEvent } from '../../domain/model/shared/light-toggled.event';
import type { MidiOutputPort } from '../../ports/out/midi-panel-feedback/midi-output.port';
import type { MidiSelfEchoRegistry } from '../../ports/out/midi-panel-feedback/midi-self-echo-registry.port';
import type { PanelLedConfigurationRepository } from '../../ports/out/midi-panel-feedback/panel-led-configuration.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { LoggerPort } from '../../ports/out/shared/logger.port';

/**
 * Dedicated asynchronous event handler synchronizing physical MIDI Button Indicator Lights
 * in response to completed LightToggledEvents, idempotently by CommandId and with full fault isolation.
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
      const velocity = configuration.resolveVelocityForLightState(
        event.newState,
      );
      const signal = NoteOnIndicatorSignal.create(event.buttonId, velocity);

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
