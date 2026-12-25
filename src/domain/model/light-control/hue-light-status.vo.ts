import { LightState } from '../shared/light-state.vo';
import { LightIntensity } from './light-intensity.vo';
import { MinimumDimLevel } from './minimum-dim-level.vo';

export type HueLightDimmingStatus =
  | {
      readonly dimmable: true;
      readonly lightIntensity: LightIntensity;
      readonly minimumDimLevel: MinimumDimLevel;
    }
  | {
      readonly dimmable: false;
    };

/**
 * Immutable snapshot Value Object queried from the Hue Bridge during Light Intensity adjustment.
 */
export class HueLightStatus {
  public readonly lightState: LightState;
  public readonly dimming: HueLightDimmingStatus;

  private constructor(
    lightState: LightState,
    dimming: HueLightDimmingStatus,
  ) {
    this.lightState = lightState;
    this.dimming = dimming;
  }

  public static dimmable(
    lightState: LightState,
    lightIntensity: LightIntensity,
    minimumDimLevel: MinimumDimLevel = MinimumDimLevel.DEFAULT,
  ): HueLightStatus {
    return new HueLightStatus(
      lightState,
      Object.freeze({
        dimmable: true,
        lightIntensity,
        minimumDimLevel,
      }),
    );
  }

  public static nonDimmable(lightState: LightState): HueLightStatus {
    return new HueLightStatus(
      lightState,
      Object.freeze({
        dimmable: false,
      }),
    );
  }

  public equals(other: HueLightStatus): boolean {
    if (!this.lightState.equals(other.lightState)) {
      return false;
    }
    if (!this.dimming.dimmable && !other.dimming.dimmable) {
      return true;
    }
    if (this.dimming.dimmable && other.dimming.dimmable) {
      return (
        this.dimming.lightIntensity.equals(other.dimming.lightIntensity) &&
        this.dimming.minimumDimLevel.equals(other.dimming.minimumDimLevel)
      );
    }
    return false;
  }
}
