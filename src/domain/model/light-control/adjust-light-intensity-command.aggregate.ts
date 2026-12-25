import { CommandId } from '../shared/command-id.vo';
import { CommandLifecycle } from '../shared/command-lifecycle';
import { CommandStatus } from '../shared/command-status.vo';
import { FailureReason } from '../shared/failure-reason.vo';
import { LightId } from '../shared/light-id.vo';
import { IntensityDirection } from './intensity-direction.vo';

/**
 * Aggregate Root representing an accepted Adjust Light Intensity Command and its asynchronous lifecycle.
 */
export class AdjustLightIntensityCommand {
  public readonly commandId: CommandId;
  public readonly lightId: LightId;
  public readonly direction: IntensityDirection;
  private readonly lifecycle: CommandLifecycle;

  private constructor(
    commandId: CommandId,
    lightId: LightId,
    direction: IntensityDirection,
    lifecycle: CommandLifecycle,
  ) {
    this.commandId = commandId;
    this.lightId = lightId;
    this.direction = direction;
    this.lifecycle = lifecycle;
  }

  public static create(
    commandId: CommandId,
    lightId: LightId,
    direction: IntensityDirection,
    createdAt: Date,
  ): AdjustLightIntensityCommand {
    return new AdjustLightIntensityCommand(
      commandId,
      lightId,
      direction,
      CommandLifecycle.createPending(createdAt),
    );
  }

  public static reconstitute(
    commandId: CommandId,
    lightId: LightId,
    direction: IntensityDirection,
    createdAt: Date,
    status: CommandStatus,
    processedAt: Date | undefined,
    failedAt: Date | undefined,
    failureReason: FailureReason | undefined,
  ): AdjustLightIntensityCommand {
    return new AdjustLightIntensityCommand(
      commandId,
      lightId,
      direction,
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

  public equals(other: AdjustLightIntensityCommand): boolean {
    return this.commandId.equals(other.commandId);
  }
}
