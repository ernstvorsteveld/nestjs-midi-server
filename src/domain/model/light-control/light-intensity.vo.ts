import { InvalidLightIntensityError } from './errors';

/**
 * Immutable Value Object representing a Hue Light brightness percentage in [0, 100] inclusive.
 */
export class LightIntensity {
  public static readonly MIN_VALUE = 0;
  public static readonly MAX_VALUE = 100;

  public readonly value: number;

  private constructor(value: number) {
    this.value = value;
  }

  public static create(value: number): LightIntensity {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < LightIntensity.MIN_VALUE ||
      value > LightIntensity.MAX_VALUE
    ) {
      throw new InvalidLightIntensityError(
        `Light intensity must be a finite number between ${LightIntensity.MIN_VALUE} and ${LightIntensity.MAX_VALUE} inclusive`,
      );
    }
    const normalized = Object.is(value, -0) ? 0 : value;
    return new LightIntensity(normalized);
  }

  public static reconstitute(value: number): LightIntensity {
    return LightIntensity.create(value);
  }

  public equals(other: LightIntensity): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return String(this.value);
  }
}
