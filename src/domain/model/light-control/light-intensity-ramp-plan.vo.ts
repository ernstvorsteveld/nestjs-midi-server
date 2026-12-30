import { InvalidLightIntensityRampPlanError } from './errors';
import { IntensityDirection } from './intensity-direction.vo';
import { LightIntensity } from './light-intensity.vo';

/**
 * Immutable Value Object describing a clamped continuous light intensity ramp plan.
 */
export class LightIntensityRampPlan {
  public readonly direction: IntensityDirection;
  public readonly targetIntensity: LightIntensity;
  public readonly brightnessDelta: number;

  private constructor(
    direction: IntensityDirection,
    targetIntensity: LightIntensity,
    brightnessDelta: number,
  ) {
    this.direction = direction;
    this.targetIntensity = targetIntensity;
    this.brightnessDelta = brightnessDelta;
  }

  public static create(
    direction: IntensityDirection,
    targetIntensity: LightIntensity,
    brightnessDelta: number,
  ): LightIntensityRampPlan {
    if (
      typeof brightnessDelta !== 'number' ||
      !Number.isFinite(brightnessDelta) ||
      brightnessDelta < 0 ||
      brightnessDelta > 100
    ) {
      throw new InvalidLightIntensityRampPlanError(
        'Light intensity ramp brightnessDelta must be a finite number between 0 and 100 inclusive',
      );
    }
    const rounded = Math.round(brightnessDelta * 100) / 100;
    const normalized = Object.is(rounded, -0) ? 0 : rounded;
    return new LightIntensityRampPlan(direction, targetIntensity, normalized);
  }

  public static reconstitute(
    direction: IntensityDirection,
    targetIntensity: LightIntensity,
    brightnessDelta: number,
  ): LightIntensityRampPlan {
    return LightIntensityRampPlan.create(
      direction,
      targetIntensity,
      brightnessDelta,
    );
  }

  public equals(other: LightIntensityRampPlan): boolean {
    return (
      this.direction.equals(other.direction) &&
      this.targetIntensity.equals(other.targetIntensity) &&
      this.brightnessDelta === other.brightnessDelta
    );
  }
}
