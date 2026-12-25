import { ButtonId } from '../shared/button-id.vo';
import { CommandId } from '../shared/command-id.vo';
import type { DomainEvent } from '../shared/domain-event';
import { FailureReason } from '../shared/failure-reason.vo';

function copyValidDate(value: Date): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new RangeError('occurredAt must be a valid Date');
  }
  return new Date(value.getTime());
}

/**
 * Past-tense business Domain Event emitted after a Toggle Light Command is recorded as FAILED.
 */
export class ToggleLightCommandFailedEvent implements DomainEvent {
  public readonly eventType = 'TOGGLE_LIGHT_COMMAND_FAILED' as const;
  public readonly commandId: CommandId;
  public readonly buttonId: ButtonId;
  public readonly reason: FailureReason;
  private readonly _occurredAt: Date;

  private constructor(
    commandId: CommandId,
    buttonId: ButtonId,
    reason: FailureReason,
    occurredAt: Date,
  ) {
    this.commandId = commandId;
    this.buttonId = buttonId;
    this.reason = reason;
    this._occurredAt = occurredAt;
  }

  public static create(
    commandId: CommandId,
    buttonId: ButtonId,
    reason: FailureReason,
    occurredAt: Date,
  ): ToggleLightCommandFailedEvent {
    return new ToggleLightCommandFailedEvent(
      commandId,
      buttonId,
      reason,
      copyValidDate(occurredAt),
    );
  }

  public get occurredAt(): Date {
    return new Date(this._occurredAt.getTime());
  }
}
