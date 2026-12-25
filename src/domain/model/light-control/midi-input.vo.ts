import { ButtonId } from '../shared/button-id.vo';
import { MidiVelocity } from '../shared/midi-velocity.vo';

/**
 * Immutable Value Object representing a MIDI Note On Message.
 */
export class NoteOnMessage {
  public readonly kind = 'NOTE_ON' as const;
  public readonly buttonId: ButtonId;
  public readonly velocity: MidiVelocity;

  private constructor(buttonId: ButtonId, velocity: MidiVelocity) {
    this.buttonId = buttonId;
    this.velocity = velocity;
  }

  public static create(
    buttonId: ButtonId,
    velocity: MidiVelocity,
  ): NoteOnMessage {
    return new NoteOnMessage(buttonId, velocity);
  }

  public equals(other: MidiInput): boolean {
    return (
      other.kind === 'NOTE_ON' &&
      this.buttonId.equals(other.buttonId) &&
      this.velocity.equals(other.velocity)
    );
  }
}

/**
 * Immutable Value Object representing a MIDI Note Off Message.
 */
export class NoteOffMessage {
  public readonly kind = 'NOTE_OFF' as const;
  public readonly buttonId: ButtonId;
  public readonly velocity: MidiVelocity;

  private constructor(buttonId: ButtonId, velocity: MidiVelocity) {
    this.buttonId = buttonId;
    this.velocity = velocity;
  }

  public static create(
    buttonId: ButtonId,
    velocity: MidiVelocity,
  ): NoteOffMessage {
    return new NoteOffMessage(buttonId, velocity);
  }

  public equals(other: MidiInput): boolean {
    return (
      other.kind === 'NOTE_OFF' &&
      this.buttonId.equals(other.buttonId) &&
      this.velocity.equals(other.velocity)
    );
  }
}

/**
 * Immutable Value Object representing an unsupported or malformed MIDI message.
 */
export class UnsupportedMidiMessage {
  public readonly kind = 'UNSUPPORTED' as const;

  private constructor() {}

  public static create(): UnsupportedMidiMessage {
    return new UnsupportedMidiMessage();
  }

  public equals(other: MidiInput): boolean {
    return other.kind === 'UNSUPPORTED';
  }
}

/**
 * Discriminated union of incoming MIDI Input domain Value Objects.
 */
export type MidiInput = NoteOnMessage | NoteOffMessage | UnsupportedMidiMessage;
