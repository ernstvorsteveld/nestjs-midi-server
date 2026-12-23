import { AdjustLightIntensityCommandFailedEvent } from '../domain/model/adjust-light-intensity-command-failed.event';
import { AdjustLightIntensityCommand } from '../domain/model/adjust-light-intensity-command.aggregate';
import { CommandKind } from '../domain/model/command-kind.vo';
import { CommandStoredEvent } from '../domain/model/command-stored.event';
import { FailureReason } from '../domain/model/failure-reason.vo';
import { HueLightStatus } from '../domain/model/hue-light-status.vo';
import { LightIntensityAdjustedEvent } from '../domain/model/light-intensity-adjusted.event';
import { LightIntensityAdjustmentIgnoredEvent } from '../domain/model/light-intensity-adjustment-ignored.event';
import { LightIntensity } from '../domain/model/light-intensity.vo';
import type { AdjustLightIntensityCommandRepository } from '../ports/out/adjust-light-intensity-command.repository';
import type { ClockPort } from '../ports/out/clock.port';
import type { DomainEventPublisher } from '../ports/out/domain-event-publisher.port';
import type { HueBridgePort } from '../ports/out/hue-bridge.port';
import type { LightCatalogRepository } from '../ports/out/light-catalog.repository';

/**
 * Dedicated asynchronous handler executing stored Adjust Light Intensity Commands idempotently against the Hue Bridge.
 */
export class AdjustLightIntensityCommandAsyncHandler {
  private readonly inFlightCommandIds = new Set<string>();

  public constructor(
    private readonly adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
    private readonly lightCatalogRepository: LightCatalogRepository,
    private readonly hueBridgePort: HueBridgePort,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
  ) {}

  public async handle(event: CommandStoredEvent): Promise<void> {
    if (event.commandKind !== CommandKind.ADJUST_LIGHT_INTENSITY) {
      return;
    }

    const commandIdKey = event.commandId.value;
    if (this.inFlightCommandIds.has(commandIdKey)) {
      console.info(
        `[AdjustLightIntensityCommandAsyncHandler] Skipping already in-flight CommandId=${commandIdKey}`,
      );
      return;
    }

    this.inFlightCommandIds.add(commandIdKey);
    let command: AdjustLightIntensityCommand | undefined;

    try {
      command = await this.adjustLightIntensityCommandRepository.findById(
        event.commandId,
      );
      if (!command || !command.isPending()) {
        console.info(
          `[AdjustLightIntensityCommandAsyncHandler] Skipping missing or non-pending CommandId=${commandIdKey}`,
        );
        return;
      }

      console.info(
        `[AdjustLightIntensityCommandAsyncHandler] Executing CommandId=${commandIdKey} for lightId=${command.lightId.value} direction=${command.direction.value}`,
      );

      const catalog = await this.lightCatalogRepository.get();
      const light = catalog.findLightById(command.lightId);
      if (!light || !light.dimmingCapability.isDimmable) {
        await this.recordFailure(
          command,
          `Target Hue Light '${command.lightId.value}' is not present as a Dimmable Light in LightCatalog`,
        );
        return;
      }

      let status: HueLightStatus;
      try {
        status = await this.hueBridgePort.getLightStatus(command.lightId);
      } catch (error: unknown) {
        await this.recordFailure(
          command,
          `Failed to query Hue Bridge light status for '${command.lightId.value}': ${this.extractErrorMessage(error)}`,
        );
        return;
      }

      if (!status.dimming.dimmable) {
        await this.recordFailure(
          command,
          `Hue Bridge reported target light '${command.lightId.value}' as not a Dimmable Light`,
        );
        return;
      }

      if (!status.lightState.isOn()) {
        const processedAt = this.clockPort.now();
        command.markProcessed(processedAt);
        await this.adjustLightIntensityCommandRepository.save(command);

        await this.domainEventPublisher.publish(
          LightIntensityAdjustmentIgnoredEvent.create(
            command.commandId,
            command.lightId,
            command.direction,
            status.lightState,
            processedAt,
          ),
        );

        console.info(
          `[AdjustLightIntensityCommandAsyncHandler] Ignored CommandId=${commandIdKey}: lightId=${command.lightId.value} is OFF`,
        );
        return;
      }

      let targetIntensity: LightIntensity;
      try {
        targetIntensity = catalog.calculateAdjustedIntensity(
          command.lightId,
          status.dimming.lightIntensity,
          command.direction,
          status.dimming.minimumDimLevel,
        );
      } catch (error: unknown) {
        await this.recordFailure(
          command,
          `Failed to calculate adjusted intensity for '${command.lightId.value}': ${this.extractErrorMessage(error)}`,
        );
        return;
      }

      try {
        await this.hueBridgePort.setLightIntensity(
          command.lightId,
          targetIntensity,
        );
      } catch (error: unknown) {
        await this.recordFailure(
          command,
          `Failed to update Hue Bridge light intensity for '${command.lightId.value}': ${this.extractErrorMessage(error)}`,
        );
        return;
      }

      const processedAt = this.clockPort.now();
      command.markProcessed(processedAt);
      await this.adjustLightIntensityCommandRepository.save(command);

      await this.domainEventPublisher.publish(
        LightIntensityAdjustedEvent.create(
          command.commandId,
          command.lightId,
          command.direction,
          status.dimming.lightIntensity,
          targetIntensity,
          processedAt,
        ),
      );

      console.info(
        `[AdjustLightIntensityCommandAsyncHandler] Processed CommandId=${commandIdKey}: lightId=${command.lightId.value} ${status.dimming.lightIntensity.value} -> ${targetIntensity.value}`,
      );
    } catch (unexpectedError: unknown) {
      const detail = this.extractErrorMessage(unexpectedError);
      console.error(
        `[AdjustLightIntensityCommandAsyncHandler] Unexpected error executing CommandId=${commandIdKey}: ${detail}`,
      );
      if (command && command.isPending()) {
        try {
          await this.recordFailure(
            command,
            `Unexpected command execution failure: ${detail}`,
          );
        } catch (recordingError: unknown) {
          console.error(
            `[AdjustLightIntensityCommandAsyncHandler] Failed to record FAILED status for CommandId=${commandIdKey}: ${this.extractErrorMessage(recordingError)}`,
          );
        }
      }
    } finally {
      this.inFlightCommandIds.delete(commandIdKey);
    }
  }

  private async recordFailure(
    command: AdjustLightIntensityCommand,
    message: string,
  ): Promise<void> {
    const normalizedMessage =
      message.trim().length > 0 ? message.trim() : 'Command execution failed';
    const reason = FailureReason.create(normalizedMessage);
    const failedAt = this.clockPort.now();

    command.markFailed(reason, failedAt);
    await this.adjustLightIntensityCommandRepository.save(command);

    await this.domainEventPublisher.publish(
      AdjustLightIntensityCommandFailedEvent.create(
        command.commandId,
        command.lightId,
        command.direction,
        reason,
        failedAt,
      ),
    );

    console.error(
      `[AdjustLightIntensityCommandAsyncHandler] Failed CommandId=${command.commandId.value}: ${reason.value}`,
    );
  }

  private extractErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message.trim().length > 0) {
      return error.message;
    }
    return String(error);
  }
}
