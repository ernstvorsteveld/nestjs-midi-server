import { CommandId } from '../shared/command-id.vo';
import type { DomainEvent } from '../shared/domain-event';
import { FailureReason } from '../shared/failure-reason.vo';
import { LightId } from '../shared/light-id.vo';
import { IntensityDirection } from './intensity-direction.vo';

function copyValidDate(value: Date): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new RangeError('occurredAt must be a valid Date');
  }
  return new Date(value.getTime());
}

/**
 * Past-tense business Domain Event emitted after an Adjust Light Intensity Command is recorded as FAILED.
 */
export class AdjustLightIntensityCommandFailedEvent implements DomainEvent {
  public readonly eventType = 'ADJUST_LIGHT_INTENSITY_COMMAND_FAILED' as const;
  public readonly commandId: CommandId;
  public readonly lightId: LightId;
  public readonly direction: IntensityDirection;
  public readonly reason: FailureReason;
  private readonly _occurredAt: Date;

  private constructor(
    commandId: CommandId,
    lightId: LightId,
    direction: IntensityDirection,
    reason: FailureReason,
    occurredAt: Date,
  ) {
    this.commandId = commandId;
    this.lightId = lightId;
    this.direction = direction;
    this.reason = reason;
    this._occurredAt = occurredAt;
  }

  public static create(
    commandId: CommandId,
    lightId: LightId,
    direction: IntensityDirection,
    reason: FailureReason,
    occurredAt: Date,
  ): AdjustLightIntensityCommandFailedEvent {
    return new AdjustLightIntensityCommandFailedEvent(
      commandId,
      lightId,
      direction,
      reason,
      copyValidDate(occurredAt),
    );
  }

  public get occurredAt(): Date {
    return new Date(this._occurredAt.getTime());
  }
}
