import { ButtonId } from '../shared/button-id.vo';
import { LightName } from './light-name.vo';

/**
 * Unresolved startup configuration entry pairing a Button Identifier with a target light name.
 */
export class ButtonMappingDefinition {
  public readonly buttonId: ButtonId;
  public readonly targetLightName: LightName;

  private constructor(buttonId: ButtonId, targetLightName: LightName) {
    this.buttonId = buttonId;
    this.targetLightName = targetLightName;
  }

  public static create(
    buttonId: ButtonId,
    targetLightName: LightName,
  ): ButtonMappingDefinition {
    return new ButtonMappingDefinition(buttonId, targetLightName);
  }

  public static reconstitute(
    buttonId: ButtonId,
    targetLightName: LightName,
  ): ButtonMappingDefinition {
    return ButtonMappingDefinition.create(buttonId, targetLightName);
  }

  public equals(other: ButtonMappingDefinition): boolean {
    return (
      this.buttonId.equals(other.buttonId) &&
      this.targetLightName.equals(other.targetLightName)
    );
  }
}
