import { CommandId } from '../shared/command-id.vo';
import type { DomainEvent } from '../shared/domain-event';
import { LightId } from '../shared/light-id.vo';
import { LightState } from '../shared/light-state.vo';
import { IntensityDirection } from './intensity-direction.vo';

function copyValidDate(value: Date): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new RangeError('occurredAt must be a valid Date');
  }
  return new Date(value.getTime());
}

/**
 * Past-tense business Domain Event emitted when a Light Intensity adjustment is ignored because the light is OFF.
 */
export class LightIntensityAdjustmentIgnoredEvent implements DomainEvent {
  public readonly eventType = 'LIGHT_INTENSITY_ADJUSTMENT_IGNORED' as const;
  public readonly commandId: CommandId;
  public readonly lightId: LightId;
  public readonly direction: IntensityDirection;
  public readonly lightState: LightState;
  private readonly _occurredAt: Date;

  private constructor(
    commandId: CommandId,
    lightId: LightId,
    direction: IntensityDirection,
    lightState: LightState,
    occurredAt: Date,
  ) {
    this.commandId = commandId;
    this.lightId = lightId;
    this.direction = direction;
    this.lightState = lightState;
    this._occurredAt = occurredAt;
  }

  public static create(
    commandId: CommandId,
    lightId: LightId,
    direction: IntensityDirection,
    lightState: LightState,
    occurredAt: Date,
  ): LightIntensityAdjustmentIgnoredEvent {
    return new LightIntensityAdjustmentIgnoredEvent(
      commandId,
      lightId,
      direction,
      lightState,
      copyValidDate(occurredAt),
    );
  }

  public get occurredAt(): Date {
    return new Date(this._occurredAt.getTime());
  }
}
