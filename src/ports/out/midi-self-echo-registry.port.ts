import type { ButtonId } from '../../domain/model/button-id.vo';
import type { MidiVelocity } from '../../domain/model/midi-velocity.vo';
import type { NoteOnIndicatorSignal } from '../../domain/model/note-on-indicator-signal.vo';

export const MIDI_SELF_ECHO_REGISTRY = Symbol('MIDI_SELF_ECHO_REGISTRY');

/**
 * Outbound SPI tracking recently delivered positive-velocity Note On Indicator Signals
 * to classify and suppress self-generated MIDI echoes within the active Self-Echo Suppression Window.
 */
export interface MidiSelfEchoRegistry {
  recordOutboundSignal(
    signal: NoteOnIndicatorSignal,
    expiresAt: Date,
  ): Promise<void>;
  isSuppressedEcho(
    buttonId: ButtonId,
    velocity: MidiVelocity,
    observedAt: Date,
  ): Promise<boolean>;
}
