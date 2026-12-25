import { ButtonId } from '../shared/button-id.vo';
import { LightId } from '../shared/light-id.vo';
import { LightName } from './light-name.vo';

/**
 * Resolved active association between a Button Identifier and a target Hue Light identity.
 */
export class ButtonMapping {
  public readonly buttonId: ButtonId;
  public readonly lightId: LightId;
  public readonly lightName: LightName;

  private constructor(
    buttonId: ButtonId,
    lightId: LightId,
    lightName: LightName,
  ) {
    this.buttonId = buttonId;
    this.lightId = lightId;
    this.lightName = lightName;
  }

  public static create(
    buttonId: ButtonId,
    lightId: LightId,
    lightName: LightName,
  ): ButtonMapping {
    return new ButtonMapping(buttonId, lightId, lightName);
  }

  public static reconstitute(
    buttonId: ButtonId,
    lightId: LightId,
    lightName: LightName,
  ): ButtonMapping {
    return ButtonMapping.create(buttonId, lightId, lightName);
  }

  public equals(other: ButtonMapping): boolean {
    return (
      this.buttonId.equals(other.buttonId) &&
      this.lightId.equals(other.lightId) &&
      this.lightName.equals(other.lightName)
    );
  }
}
