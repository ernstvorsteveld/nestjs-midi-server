import { InvalidFailureReasonError } from './errors';

/**
 * Immutable Value Object wrapping a non-empty failure diagnostic for a FAILED command.
 */
export class FailureReason {
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  public static create(value: string): FailureReason {
    if (typeof value !== 'string') {
      throw new InvalidFailureReasonError('Failure reason must be a string');
    }
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw new InvalidFailureReasonError('Failure reason must not be blank');
    }
    return new FailureReason(trimmed);
  }

  public static reconstitute(value: string): FailureReason {
    return FailureReason.create(value);
  }

  public equals(other: FailureReason): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return this.value;
  }
}
