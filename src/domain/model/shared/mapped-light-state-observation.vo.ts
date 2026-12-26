import { ButtonId } from './button-id.vo';
import { LightId } from './light-id.vo';
import { LightState } from './light-state.vo';

/**
 * Immutable Value Object pairing an active mapped Button Identifier, its target Hue Light Identifier,
 * and the Hue Light State observed during Light State Synchronization.
 */
export class MappedLightStateObservation {
  public readonly buttonId: ButtonId;
  public readonly lightId: LightId;
  public readonly lightState: LightState;

  private constructor(
    buttonId: ButtonId,
    lightId: LightId,
    lightState: LightState,
  ) {
    this.buttonId = buttonId;
    this.lightId = lightId;
    this.lightState = lightState;
  }

  public static create(
    buttonId: ButtonId,
    lightId: LightId,
    lightState: LightState,
  ): MappedLightStateObservation {
    return new MappedLightStateObservation(buttonId, lightId, lightState);
  }

  public static reconstitute(
    buttonId: ButtonId,
    lightId: LightId,
    lightState: LightState,
  ): MappedLightStateObservation {
    return MappedLightStateObservation.create(buttonId, lightId, lightState);
  }

  public equals(other: MappedLightStateObservation): boolean {
    return (
      this.buttonId.equals(other.buttonId) &&
      this.lightId.equals(other.lightId) &&
      this.lightState.equals(other.lightState)
    );
  }
}
