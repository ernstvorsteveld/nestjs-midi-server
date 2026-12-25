import { ButtonId } from '../shared/button-id.vo';
import { CommandId } from '../shared/command-id.vo';
import { CommandLifecycle } from '../shared/command-lifecycle';
import { CommandStatus } from '../shared/command-status.vo';
import { FailureReason } from '../shared/failure-reason.vo';

/**
 * Aggregate Root representing an accepted Toggle Light Command and its asynchronous lifecycle.
 */
export class ToggleLightCommand {
  public readonly commandId: CommandId;
  public readonly buttonId: ButtonId;
  private readonly lifecycle: CommandLifecycle;

  private constructor(
    commandId: CommandId,
    buttonId: ButtonId,
    lifecycle: CommandLifecycle,
  ) {
    this.commandId = commandId;
    this.buttonId = buttonId;
    this.lifecycle = lifecycle;
  }

  public static create(
    commandId: CommandId,
    buttonId: ButtonId,
    createdAt: Date,
  ): ToggleLightCommand {
    return new ToggleLightCommand(
      commandId,
      buttonId,
      CommandLifecycle.createPending(createdAt),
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
    return new ToggleLightCommand(
      commandId,
      buttonId,
      CommandLifecycle.reconstitute(
        commandId,
        createdAt,
        status,
        processedAt,
        failedAt,
        failureReason,
      ),
    );
  }

  public get createdAt(): Date {
    return this.lifecycle.createdAt;
  }

  public get status(): CommandStatus {
    return this.lifecycle.status;
  }

  public get processedAt(): Date | undefined {
    return this.lifecycle.processedAt;
  }

  public get failedAt(): Date | undefined {
    return this.lifecycle.failedAt;
  }

  public get failureReason(): FailureReason | undefined {
    return this.lifecycle.failureReason;
  }

  public isPending(): boolean {
    return this.lifecycle.isPending();
  }

  public markProcessed(processedAt: Date): void {
    this.lifecycle.markProcessed(this.commandId, processedAt);
  }

  public markFailed(reason: FailureReason, failedAt: Date): void {
    this.lifecycle.markFailed(this.commandId, reason, failedAt);
  }

  public equals(other: ToggleLightCommand): boolean {
    return this.commandId.equals(other.commandId);
  }
}
