import { ButtonId } from '../shared/button-id.vo';
import { InvalidIntensityButtonMappingError } from './errors';
import { IntensityDirection } from './intensity-direction.vo';

/**
 * Immutable Value Object associating two distinct Button Identifiers with INCREASE and DECREASE directions.
 */
export class IntensityButtonMapping {
  public static readonly DEFAULT_INCREASE_BUTTON_ID: ButtonId =
    ButtonId.create(36);
  public static readonly DEFAULT_DECREASE_BUTTON_ID: ButtonId =
    ButtonId.create(37);
  private static readonly DEFAULT_MAPPING: IntensityButtonMapping =
    new IntensityButtonMapping(
      IntensityButtonMapping.DEFAULT_INCREASE_BUTTON_ID,
      IntensityButtonMapping.DEFAULT_DECREASE_BUTTON_ID,
    );

  public readonly increaseButtonId: ButtonId;
  public readonly decreaseButtonId: ButtonId;

  private constructor(
    increaseButtonId: ButtonId,
    decreaseButtonId: ButtonId,
  ) {
    this.increaseButtonId = increaseButtonId;
    this.decreaseButtonId = decreaseButtonId;
  }

  public static defaultMapping(): IntensityButtonMapping {
    return IntensityButtonMapping.DEFAULT_MAPPING;
  }

  public static create(
    increaseButtonId: ButtonId,
    decreaseButtonId: ButtonId,
  ): IntensityButtonMapping {
    if (increaseButtonId.equals(decreaseButtonId)) {
      throw new InvalidIntensityButtonMappingError(
        `Increase and decrease intensity button identifiers must be distinct (received ${increaseButtonId.value})`,
      );
    }
    return new IntensityButtonMapping(increaseButtonId, decreaseButtonId);
  }

  public static reconstitute(
    increaseButtonId: ButtonId,
    decreaseButtonId: ButtonId,
  ): IntensityButtonMapping {
    return IntensityButtonMapping.create(increaseButtonId, decreaseButtonId);
  }

  public findDirectionByButtonId(
    buttonId: ButtonId,
  ): IntensityDirection | undefined {
    if (this.increaseButtonId.equals(buttonId)) {
      return IntensityDirection.INCREASE;
    }
    if (this.decreaseButtonId.equals(buttonId)) {
      return IntensityDirection.DECREASE;
    }
    return undefined;
  }

  public containsButtonId(buttonId: ButtonId): boolean {
    return (
      this.increaseButtonId.equals(buttonId) ||
      this.decreaseButtonId.equals(buttonId)
    );
  }

  public equals(other: IntensityButtonMapping): boolean {
    return (
      this.increaseButtonId.equals(other.increaseButtonId) &&
      this.decreaseButtonId.equals(other.decreaseButtonId)
    );
  }
}
