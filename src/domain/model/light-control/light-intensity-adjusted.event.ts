import { CommandId } from '../shared/command-id.vo';
import type { DomainEvent } from '../shared/domain-event';
import { LightId } from '../shared/light-id.vo';
import { IntensityDirection } from './intensity-direction.vo';
import { LightIntensity } from './light-intensity.vo';

function copyValidDate(value: Date): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new RangeError('occurredAt must be a valid Date');
  }
  return new Date(value.getTime());
}

/**
 * Past-tense business Domain Event emitted after a Hue Light's Light Intensity is updated.
 */
export class LightIntensityAdjustedEvent implements DomainEvent {
  public readonly eventType = 'LIGHT_INTENSITY_ADJUSTED' as const;
  public readonly commandId: CommandId;
  public readonly lightId: LightId;
  public readonly direction: IntensityDirection;
  public readonly previousIntensity: LightIntensity;
  public readonly newIntensity: LightIntensity;
  private readonly _occurredAt: Date;

  private constructor(
    commandId: CommandId,
    lightId: LightId,
    direction: IntensityDirection,
    previousIntensity: LightIntensity,
    newIntensity: LightIntensity,
    occurredAt: Date,
  ) {
    this.commandId = commandId;
    this.lightId = lightId;
    this.direction = direction;
    this.previousIntensity = previousIntensity;
    this.newIntensity = newIntensity;
    this._occurredAt = occurredAt;
  }

  public static create(
    commandId: CommandId,
    lightId: LightId,
    direction: IntensityDirection,
    previousIntensity: LightIntensity,
    newIntensity: LightIntensity,
    occurredAt: Date,
  ): LightIntensityAdjustedEvent {
    return new LightIntensityAdjustedEvent(
      commandId,
      lightId,
      direction,
      previousIntensity,
      newIntensity,
      copyValidDate(occurredAt),
    );
  }

  public get occurredAt(): Date {
    return new Date(this._occurredAt.getTime());
  }
}
