import { InvalidIntensityDirectionError } from './errors';

export type IntensityDirectionValue = 'INCREASE' | 'DECREASE';

/**
 * Closed immutable Value Object representing the direction of a Light Intensity adjustment.
 */
export class IntensityDirection {
  public static readonly INCREASE: IntensityDirection = new IntensityDirection(
    'INCREASE',
  );
  public static readonly DECREASE: IntensityDirection = new IntensityDirection(
    'DECREASE',
  );

  public readonly value: IntensityDirectionValue;

  private constructor(value: IntensityDirectionValue) {
    this.value = value;
  }

  public static fromString(raw: string): IntensityDirection {
    if (raw === 'INCREASE') {
      return IntensityDirection.INCREASE;
    }
    if (raw === 'DECREASE') {
      return IntensityDirection.DECREASE;
    }
    throw new InvalidIntensityDirectionError(
      `Intensity direction must be either 'INCREASE' or 'DECREASE'`,
    );
  }

  public static reconstitute(
    value: IntensityDirectionValue,
  ): IntensityDirection {
    switch (value) {
      case 'INCREASE':
        return IntensityDirection.INCREASE;
      case 'DECREASE':
        return IntensityDirection.DECREASE;
      default: {
        const exhaustiveCheck: never = value;
        throw new InvalidIntensityDirectionError(
          `Invalid IntensityDirection value: ${String(exhaustiveCheck)}`,
        );
      }
    }
  }

  public opposite(): IntensityDirection {
    switch (this.value) {
      case 'INCREASE':
        return IntensityDirection.DECREASE;
      case 'DECREASE':
        return IntensityDirection.INCREASE;
      default: {
        const exhaustiveCheck: never = this.value;
        throw new InvalidIntensityDirectionError(
          `Invalid IntensityDirection value: ${String(exhaustiveCheck)}`,
        );
      }
    }
  }

  public equals(other: IntensityDirection): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return this.value;
  }
}
