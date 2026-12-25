import { InvalidLightIdError } from './errors';

/**
 * Immutable Value Object representing a unique Hue Light identifier.
 */
export class LightId {
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  public static create(value: string): LightId {
    if (typeof value !== 'string') {
      throw new InvalidLightIdError('Light identifier must be a string');
    }
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw new InvalidLightIdError('Light identifier must not be blank');
    }
    return new LightId(trimmed);
  }

  public static reconstitute(value: string): LightId {
    return LightId.create(value);
  }

  public equals(other: LightId): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return this.value;
  }
}
