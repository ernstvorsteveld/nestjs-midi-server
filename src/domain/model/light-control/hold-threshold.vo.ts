import { InvalidHoldThresholdError } from './errors';

/**
 * Immutable Value Object representing the Hold Threshold duration in milliseconds before Hold-to-Dim starts.
 */
export class HoldThreshold {
  public static readonly DEFAULT_MS = 400;
  public static readonly MIN_MS = 1;
  public static readonly MAX_MS = 2_147_483_647;
  public static readonly DEFAULT: HoldThreshold = new HoldThreshold(
    HoldThreshold.DEFAULT_MS,
  );

  public readonly milliseconds: number;

  private constructor(milliseconds: number) {
    this.milliseconds = milliseconds;
  }

  public static create(milliseconds: number): HoldThreshold {
    if (
      typeof milliseconds !== 'number' ||
      !Number.isSafeInteger(milliseconds) ||
      milliseconds < HoldThreshold.MIN_MS ||
      milliseconds > HoldThreshold.MAX_MS
    ) {
      throw new InvalidHoldThresholdError(
        `Hold threshold must be a positive safe integer between ${HoldThreshold.MIN_MS} and ${HoldThreshold.MAX_MS} milliseconds inclusive`,
      );
    }
    return new HoldThreshold(milliseconds);
  }

  public static reconstitute(milliseconds: number): HoldThreshold {
    return HoldThreshold.create(milliseconds);
  }

  public equals(other: HoldThreshold): boolean {
    return this.milliseconds === other.milliseconds;
  }
}
