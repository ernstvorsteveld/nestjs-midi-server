import { ButtonId } from '../shared/button-id.vo';
import { IndicatorVelocity } from './indicator-velocity.vo';

/**
 * Immutable Value Object representing an outbound MIDI Note On Indicator Signal
 * carrying a target Button Identifier and Indicator Velocity.
 */
export class NoteOnIndicatorSignal {
  public readonly buttonId: ButtonId;
  public readonly velocity: IndicatorVelocity;

  private constructor(buttonId: ButtonId, velocity: IndicatorVelocity) {
    this.buttonId = buttonId;
    this.velocity = velocity;
  }

  public static create(
    buttonId: ButtonId,
    velocity: IndicatorVelocity,
  ): NoteOnIndicatorSignal {
    return new NoteOnIndicatorSignal(buttonId, velocity);
  }

  public static reconstitute(
    buttonId: ButtonId,
    velocity: IndicatorVelocity,
  ): NoteOnIndicatorSignal {
    return NoteOnIndicatorSignal.create(buttonId, velocity);
  }

  public equals(other: NoteOnIndicatorSignal): boolean {
    return (
      this.buttonId.equals(other.buttonId) &&
      this.velocity.equals(other.velocity)
    );
  }
}
