import { LightId } from '../shared/light-id.vo';
import { LightState } from '../shared/light-state.vo';
import { DimmingCapability } from './dimming-capability.vo';
import {
  InvalidIntensityDirectionError,
  LightNotDimmableError,
} from './errors';
import { IntensityDirection } from './intensity-direction.vo';
import { IntensityStep } from './intensity-step.vo';
import { LightIntensityRampPlan } from './light-intensity-ramp-plan.vo';
import { LightIntensity } from './light-intensity.vo';
import { LightName } from './light-name.vo';
import { MinimumDimLevel } from './minimum-dim-level.vo';

/**
 * Child Entity owned by LightCatalog representing a configured Philips Hue Light.
 */
export class HueLight {
  public readonly lightId: LightId;
  public readonly name: LightName;
  public readonly dimmingCapability: DimmingCapability;

  private constructor(
    lightId: LightId,
    name: LightName,
    dimmingCapability: DimmingCapability,
  ) {
    this.lightId = lightId;
    this.name = name;
    this.dimmingCapability = dimmingCapability;
  }

  public static create(
    lightId: LightId,
    name: LightName,
    dimmingCapability: DimmingCapability = DimmingCapability.nonDimmable(),
  ): HueLight {
    return new HueLight(lightId, name, dimmingCapability);
  }

  public static reconstitute(
    lightId: LightId,
    name: LightName,
    dimmingCapability: DimmingCapability = DimmingCapability.nonDimmable(),
  ): HueLight {
    return HueLight.create(lightId, name, dimmingCapability);
  }

  public determineNextLightState(currentState: LightState): LightState {
    return currentState.toggle();
  }

  public calculateAdjustedIntensity(
    currentIntensity: LightIntensity,
    direction: IntensityDirection,
    step: IntensityStep,
    effectiveMinimumDimLevel: MinimumDimLevel,
  ): LightIntensity {
    if (!this.dimmingCapability.isDimmable) {
      throw new LightNotDimmableError(
        `Hue Light '${this.lightId.value}' is not a Dimmable Light`,
      );
    }

    let rawIntensity: number;
    switch (direction.value) {
      case 'INCREASE': {
        rawIntensity = currentIntensity.value + step.value;
        break;
      }
      case 'DECREASE': {
        rawIntensity = currentIntensity.value - step.value;
        break;
      }
      default: {
        const exhaustiveCheck: never = direction.value;
        throw new InvalidIntensityDirectionError(
          `Unsupported intensity direction: ${String(exhaustiveCheck)}`,
        );
      }
    }

    const normalized = Math.round(rawIntensity * 100) / 100;
    const clamped = Math.min(
      LightIntensity.MAX_VALUE,
      Math.max(effectiveMinimumDimLevel.value, normalized),
    );
    return LightIntensity.create(clamped);
  }

  public planLightIntensityRamp(
    currentIntensity: LightIntensity,
    effectiveMinimumDimLevel: MinimumDimLevel,
    previousDirection: IntensityDirection | undefined,
  ): LightIntensityRampPlan {
    if (!this.dimmingCapability.isDimmable) {
      throw new LightNotDimmableError(
        `Hue Light '${this.lightId.value}' is not a Dimmable Light`,
      );
    }

    let direction: IntensityDirection =
      previousDirection === undefined
        ? IntensityDirection.INCREASE
        : previousDirection.opposite();

    if (currentIntensity.value >= LightIntensity.MAX_VALUE) {
      direction = IntensityDirection.DECREASE;
    } else if (currentIntensity.value <= effectiveMinimumDimLevel.value) {
      direction = IntensityDirection.INCREASE;
    }

    let targetIntensity: LightIntensity;
    switch (direction.value) {
      case 'INCREASE': {
        targetIntensity = LightIntensity.create(LightIntensity.MAX_VALUE);
        break;
      }
      case 'DECREASE': {
        targetIntensity = LightIntensity.create(effectiveMinimumDimLevel.value);
        break;
      }
      default: {
        const exhaustiveCheck: never = direction.value;
        throw new InvalidIntensityDirectionError(
          `Unsupported intensity direction: ${String(exhaustiveCheck)}`,
        );
      }
    }

    const brightnessDelta = Math.max(
      0,
      Math.round(Math.abs(targetIntensity.value - currentIntensity.value) * 100) /
        100,
    );
    return LightIntensityRampPlan.create(
      direction,
      targetIntensity,
      brightnessDelta,
    );
  }

  public equals(other: HueLight): boolean {
    return this.lightId.equals(other.lightId);
  }
}
