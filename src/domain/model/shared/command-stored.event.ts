import { CommandId } from './command-id.vo';
import { CommandKind } from './command-kind.vo';
import type { DomainEvent } from './domain-event';

function copyValidDate(value: Date): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new RangeError('occurredAt must be a valid Date');
  }
  return new Date(value.getTime());
}

/**
 * Immutable command-pipeline event emitted immediately after persisting a PENDING command.
 */
export class CommandStoredEvent implements DomainEvent {
  public readonly eventType = 'COMMAND_STORED' as const;
  public readonly commandId: CommandId;
  public readonly commandKind: CommandKind;
  private readonly _occurredAt: Date;

  private constructor(
    commandId: CommandId,
    commandKind: CommandKind,
    occurredAt: Date,
  ) {
    this.commandId = commandId;
    this.commandKind = commandKind;
    this._occurredAt = occurredAt;
  }

  public static create(
    commandId: CommandId,
    commandKind: CommandKind,
    occurredAt: Date,
  ): CommandStoredEvent {
    return new CommandStoredEvent(
      commandId,
      commandKind,
      copyValidDate(occurredAt),
    );
  }

  public get occurredAt(): Date {
    return new Date(this._occurredAt.getTime());
  }
}
