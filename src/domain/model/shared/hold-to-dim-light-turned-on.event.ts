import { ButtonId } from './button-id.vo';
import type { DomainEvent } from './domain-event';
import { LightId } from './light-id.vo';

/**
 * Past-tense shared integration Domain Event emitted when Hold-to-Dim turns an OFF Dimmable Light ON.
 */
export class HoldToDimLightTurnedOnEvent implements DomainEvent {
  public readonly eventType = 'HOLD_TO_DIM_LIGHT_TURNED_ON' as const;
  public readonly buttonId: ButtonId;
  public readonly lightId: LightId;
  private readonly _occurredAt: Date;

  private constructor(buttonId: ButtonId, lightId: LightId, occurredAt: Date) {
    this.buttonId = buttonId;
    this.lightId = lightId;
    this._occurredAt = occurredAt;
  }

  public static create(
    buttonId: ButtonId,
    lightId: LightId,
    occurredAt: Date,
  ): HoldToDimLightTurnedOnEvent {
    if (!(occurredAt instanceof Date) || Number.isNaN(occurredAt.getTime())) {
      throw new RangeError('occurredAt must be a valid Date');
    }
    return new HoldToDimLightTurnedOnEvent(
      buttonId,
      lightId,
      new Date(occurredAt.getTime()),
    );
  }

  public get occurredAt(): Date {
    return new Date(this._occurredAt.getTime());
  }
}
