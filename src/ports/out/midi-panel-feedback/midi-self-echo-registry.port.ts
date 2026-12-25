import type { NoteOnIndicatorSignal } from '../../../domain/model/midi-panel-feedback/note-on-indicator-signal.vo';
import type { MidiEchoSuppressionPort } from '../shared/midi-echo-suppression.port';

/**
 * Outbound SPI tracking recently delivered positive-velocity Note On Indicator Signals
 * to classify and suppress self-generated MIDI echoes within the active Self-Echo Suppression Window.
 */
export interface MidiSelfEchoRegistry extends MidiEchoSuppressionPort {
  recordOutboundSignal(
    signal: NoteOnIndicatorSignal,
    expiresAt: Date,
  ): Promise<void>;
}
