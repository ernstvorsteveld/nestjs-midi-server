import { InvalidLightNameError } from './errors';

/**
 * Immutable Value Object representing a Hue Light name used to resolve Button Mappings.
 */
export class LightName {
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  public static create(value: string): LightName {
    if (typeof value !== 'string') {
      throw new InvalidLightNameError('Light name must be a string');
    }
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw new InvalidLightNameError('Light name must not be blank');
    }
    return new LightName(trimmed);
  }

  public static reconstitute(value: string): LightName {
    return LightName.create(value);
  }

  public equals(other: LightName): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return this.value;
  }
}
