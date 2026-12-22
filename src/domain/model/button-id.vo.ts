import { InvalidButtonIdError } from './errors';

/**
 * Immutable Value Object representing a MIDI Button Identifier in the inclusive range 0..127.
 */
export class ButtonId {
  public static readonly MIN_VALUE = 0;
  public static readonly MAX_VALUE = 127;

  public readonly value: number;

  private constructor(value: number) {
    this.value = value;
  }

  public static create(value: number): ButtonId {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < ButtonId.MIN_VALUE ||
      value > ButtonId.MAX_VALUE
    ) {
      throw new InvalidButtonIdError(
        `Button identifier must be an integer between ${ButtonId.MIN_VALUE} and ${ButtonId.MAX_VALUE} inclusive`,
      );
    }
    const normalized = value === 0 ? 0 : value;
    return new ButtonId(normalized);
  }

  public static reconstitute(value: number): ButtonId {
    return ButtonId.create(value);
  }

  public equals(other: ButtonId): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return String(this.value);
  }
}
