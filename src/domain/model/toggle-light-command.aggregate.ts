import { ButtonId } from './button-id.vo';
import { CommandId } from './command-id.vo';
import { CommandStatus } from './command-status.vo';
import { InvalidCommandStateTransitionError } from './errors';
import { FailureReason } from './failure-reason.vo';

function copyValidDate(value: Date, fieldName: string): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new InvalidCommandStateTransitionError(
      `${fieldName} must be a valid Date`,
    );
  }
  return new Date(value.getTime());
}

/**
 * Aggregate Root representing an accepted Toggle Light Command and its asynchronous lifecycle.
 */
export class ToggleLightCommand {
  public readonly commandId: CommandId;
  public readonly buttonId: ButtonId;
  private readonly _createdAt: Date;
  private _status: CommandStatus;
  private _processedAt: Date | undefined;
  private _failedAt: Date | undefined;
  private _failureReason: FailureReason | undefined;

  private constructor(
    commandId: CommandId,
    buttonId: ButtonId,
    createdAt: Date,
    status: CommandStatus,
    processedAt: Date | undefined,
    failedAt: Date | undefined,
    failureReason: FailureReason | undefined,
  ) {
    this.commandId = commandId;
    this.buttonId = buttonId;
    this._createdAt = createdAt;
    this._status = status;
    this._processedAt = processedAt;
    this._failedAt = failedAt;
    this._failureReason = failureReason;
  }

  public static create(
    commandId: CommandId,
    buttonId: ButtonId,
    createdAt: Date,
  ): ToggleLightCommand {
    return new ToggleLightCommand(
      commandId,
      buttonId,
      copyValidDate(createdAt, 'createdAt'),
      CommandStatus.PENDING,
      undefined,
      undefined,
      undefined,
    );
  }

  public static reconstitute(
    commandId: CommandId,
    buttonId: ButtonId,
    createdAt: Date,
    status: CommandStatus,
    processedAt: Date | undefined,
    failedAt: Date | undefined,
    failureReason: FailureReason | undefined,
  ): ToggleLightCommand {
    const copiedCreatedAt = copyValidDate(createdAt, 'createdAt');

    switch (status) {
      case CommandStatus.PENDING: {
        if (
          processedAt !== undefined ||
          failedAt !== undefined ||
          failureReason !== undefined
        ) {
          throw new InvalidCommandStateTransitionError(
            `PENDING command ${commandId.value} must not have processedAt, failedAt, or failureReason`,
          );
        }
        return new ToggleLightCommand(
          commandId,
          buttonId,
          copiedCreatedAt,
          CommandStatus.PENDING,
          undefined,
          undefined,
          undefined,
        );
      }
      case CommandStatus.PROCESSED: {
        if (processedAt === undefined) {
          throw new InvalidCommandStateTransitionError(
            `PROCESSED command ${commandId.value} must have processedAt`,
          );
        }
        if (failedAt !== undefined || failureReason !== undefined) {
          throw new InvalidCommandStateTransitionError(
            `PROCESSED command ${commandId.value} must not have failedAt or failureReason`,
          );
        }
        return new ToggleLightCommand(
          commandId,
          buttonId,
          copiedCreatedAt,
          CommandStatus.PROCESSED,
          copyValidDate(processedAt, 'processedAt'),
          undefined,
          undefined,
        );
      }
      case CommandStatus.FAILED: {
        if (failedAt === undefined || failureReason === undefined) {
          throw new InvalidCommandStateTransitionError(
            `FAILED command ${commandId.value} must have failedAt and failureReason`,
          );
        }
        if (processedAt !== undefined) {
          throw new InvalidCommandStateTransitionError(
            `FAILED command ${commandId.value} must not have processedAt`,
          );
        }
        return new ToggleLightCommand(
          commandId,
          buttonId,
          copiedCreatedAt,
          CommandStatus.FAILED,
          undefined,
          copyValidDate(failedAt, 'failedAt'),
          failureReason,
        );
      }
      default: {
        const exhaustiveCheck: never = status;
        throw new InvalidCommandStateTransitionError(
          `Unknown command status: ${String(exhaustiveCheck)}`,
        );
      }
    }
  }

  public get createdAt(): Date {
    return new Date(this._createdAt.getTime());
  }

  public get status(): CommandStatus {
    return this._status;
  }

  public get processedAt(): Date | undefined {
    return this._processedAt !== undefined
      ? new Date(this._processedAt.getTime())
      : undefined;
  }

  public get failedAt(): Date | undefined {
    return this._failedAt !== undefined
      ? new Date(this._failedAt.getTime())
      : undefined;
  }

  public get failureReason(): FailureReason | undefined {
    return this._failureReason;
  }

  public isPending(): boolean {
    return this._status === CommandStatus.PENDING;
  }

  public markProcessed(processedAt: Date): void {
    if (!this.isPending()) {
      throw new InvalidCommandStateTransitionError(
        `Cannot mark command ${this.commandId.value} as PROCESSED from status ${this._status}`,
      );
    }
    this._processedAt = copyValidDate(processedAt, 'processedAt');
    this._failedAt = undefined;
    this._failureReason = undefined;
    this._status = CommandStatus.PROCESSED;
  }

  public markFailed(reason: FailureReason, failedAt: Date): void {
    if (!this.isPending()) {
      throw new InvalidCommandStateTransitionError(
        `Cannot mark command ${this.commandId.value} as FAILED from status ${this._status}`,
      );
    }
    this._failedAt = copyValidDate(failedAt, 'failedAt');
    this._failureReason = reason;
    this._processedAt = undefined;
    this._status = CommandStatus.FAILED;
  }

  public equals(other: ToggleLightCommand): boolean {
    return this.commandId.equals(other.commandId);
  }
}
