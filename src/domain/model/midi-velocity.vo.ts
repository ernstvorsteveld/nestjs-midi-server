import { InvalidMidiVelocityError } from './errors';

/**
 * Immutable Value Object representing MIDI note velocity in the inclusive range 0..127.
 */
export class MidiVelocity {
  public static readonly MIN_VALUE = 0;
  public static readonly MAX_VALUE = 127;

  public readonly value: number;

  private constructor(value: number) {
    this.value = value;
  }

  public static create(value: number): MidiVelocity {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < MidiVelocity.MIN_VALUE ||
      value > MidiVelocity.MAX_VALUE
    ) {
      throw new InvalidMidiVelocityError(
        `MIDI velocity must be an integer between ${MidiVelocity.MIN_VALUE} and ${MidiVelocity.MAX_VALUE} inclusive`,
      );
    }
    const normalized = value === 0 ? 0 : value;
    return new MidiVelocity(normalized);
  }

  public static reconstitute(value: number): MidiVelocity {
    return MidiVelocity.create(value);
  }

  public isTriggering(): boolean {
    return this.value > 0;
  }

  public equals(other: MidiVelocity): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return String(this.value);
  }
}
