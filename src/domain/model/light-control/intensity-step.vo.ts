import { InvalidIntensityStepError } from './errors';

/**
 * Immutable Value Object representing the positive percentage step in (0, 100] applied per intensity adjustment.
 * Defaults to 10%.
 */
export class IntensityStep {
  public static readonly MIN_EXCLUSIVE_VALUE = 0;
  public static readonly MAX_VALUE = 100;
  public static readonly DEFAULT_VALUE = 10;
  public static readonly DEFAULT: IntensityStep = new IntensityStep(
    IntensityStep.DEFAULT_VALUE,
  );

  public readonly value: number;

  private constructor(value: number) {
    this.value = value;
  }

  public static create(value: number): IntensityStep {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value <= IntensityStep.MIN_EXCLUSIVE_VALUE ||
      value > IntensityStep.MAX_VALUE
    ) {
      throw new InvalidIntensityStepError(
        `Intensity step must be a finite number greater than ${IntensityStep.MIN_EXCLUSIVE_VALUE} and at most ${IntensityStep.MAX_VALUE}`,
      );
    }
    return new IntensityStep(value);
  }

  public static reconstitute(value: number): IntensityStep {
    return IntensityStep.create(value);
  }

  public static defaultStep(): IntensityStep {
    return IntensityStep.DEFAULT;
  }

  public equals(other: IntensityStep): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return String(this.value);
  }
}
