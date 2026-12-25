import { ButtonId } from './button-id.vo';
import { CommandId } from './command-id.vo';
import type { DomainEvent } from './domain-event';
import { LightId } from './light-id.vo';
import { LightState } from './light-state.vo';

function copyValidDate(value: Date): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new RangeError('occurredAt must be a valid Date');
  }
  return new Date(value.getTime());
}

/**
 * Past-tense shared integration Domain Event emitted after a Hue Light successfully toggles state.
 */
export class LightToggledEvent implements DomainEvent {
  public readonly eventType = 'LIGHT_TOGGLED' as const;
  public readonly commandId: CommandId;
  public readonly buttonId: ButtonId;
  public readonly lightId: LightId;
  public readonly previousState: LightState;
  public readonly newState: LightState;
  private readonly _occurredAt: Date;

  private constructor(
    commandId: CommandId,
    buttonId: ButtonId,
    lightId: LightId,
    previousState: LightState,
    newState: LightState,
    occurredAt: Date,
  ) {
    this.commandId = commandId;
    this.buttonId = buttonId;
    this.lightId = lightId;
    this.previousState = previousState;
    this.newState = newState;
    this._occurredAt = occurredAt;
  }

  public static create(
    commandId: CommandId,
    buttonId: ButtonId,
    lightId: LightId,
    previousState: LightState,
    newState: LightState,
    occurredAt: Date,
  ): LightToggledEvent {
    return new LightToggledEvent(
      commandId,
      buttonId,
      lightId,
      previousState,
      newState,
      copyValidDate(occurredAt),
    );
  }

  public get occurredAt(): Date {
    return new Date(this._occurredAt.getTime());
  }
}
