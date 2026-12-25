import { InvalidIndicatorVelocityError } from './errors';

/**
 * Immutable Value Object representing MIDI indicator velocity in the inclusive range 0..127.
 */
export class IndicatorVelocity {
  public static readonly MIN_VALUE = 0;
  public static readonly MAX_VALUE = 127;
  public static readonly DEFAULT_ON_VALUE = 127;
  public static readonly DEFAULT_OFF_VALUE = 0;
  public static readonly DEFAULT_ON: IndicatorVelocity =
    IndicatorVelocity.create(IndicatorVelocity.DEFAULT_ON_VALUE);
  public static readonly DEFAULT_OFF: IndicatorVelocity =
    IndicatorVelocity.create(IndicatorVelocity.DEFAULT_OFF_VALUE);

  public readonly value: number;

  private constructor(value: number) {
    this.value = value;
  }

  public static create(value: number): IndicatorVelocity {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < IndicatorVelocity.MIN_VALUE ||
      value > IndicatorVelocity.MAX_VALUE
    ) {
      throw new InvalidIndicatorVelocityError(
        `Indicator velocity must be an integer between ${IndicatorVelocity.MIN_VALUE} and ${IndicatorVelocity.MAX_VALUE} inclusive`,
      );
    }
    const normalized = value === 0 ? 0 : value;
    return new IndicatorVelocity(normalized);
  }

  public static reconstitute(value: number): IndicatorVelocity {
    return IndicatorVelocity.create(value);
  }

  public static defaultOn(): IndicatorVelocity {
    return IndicatorVelocity.DEFAULT_ON;
  }

  public static defaultOff(): IndicatorVelocity {
    return IndicatorVelocity.DEFAULT_OFF;
  }

  public equals(other: IndicatorVelocity): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return String(this.value);
  }
}
