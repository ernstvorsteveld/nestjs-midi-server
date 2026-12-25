import { InvalidMinimumDimLevelError } from './errors';

/**
 * Immutable Value Object representing a Hue Light's lower brightness bound in (0, 100].
 * Defaults to 1% when omitted for a Dimmable Light.
 */
export class MinimumDimLevel {
  public static readonly MIN_EXCLUSIVE_VALUE = 0;
  public static readonly MAX_VALUE = 100;
  public static readonly DEFAULT_VALUE = 1;
  public static readonly DEFAULT: MinimumDimLevel = new MinimumDimLevel(
    MinimumDimLevel.DEFAULT_VALUE,
  );

  public readonly value: number;

  private constructor(value: number) {
    this.value = value;
  }

  public static create(value: number): MinimumDimLevel {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value <= MinimumDimLevel.MIN_EXCLUSIVE_VALUE ||
      value > MinimumDimLevel.MAX_VALUE
    ) {
      throw new InvalidMinimumDimLevelError(
        `Minimum dim level must be a finite number greater than ${MinimumDimLevel.MIN_EXCLUSIVE_VALUE} and at most ${MinimumDimLevel.MAX_VALUE}`,
      );
    }
    return new MinimumDimLevel(value);
  }

  public static reconstitute(value: number): MinimumDimLevel {
    return MinimumDimLevel.create(value);
  }

  public static defaultLevel(): MinimumDimLevel {
    return MinimumDimLevel.DEFAULT;
  }

  public equals(other: MinimumDimLevel): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return String(this.value);
  }
}
