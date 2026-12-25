import type { ButtonId } from '../../../domain/model/shared/button-id.vo';
import type { MidiVelocity } from '../../../domain/model/shared/midi-velocity.vo';

/**
 * Minimal read-side cross-capability SPI checking whether an incoming MIDI Note On message
 * matches an active self-generated echo suppression entry.
 */
export interface MidiEchoSuppressionPort {
  isSuppressedEcho(
    buttonId: ButtonId,
    velocity: MidiVelocity,
    observedAt: Date,
  ): Promise<boolean>;
}
