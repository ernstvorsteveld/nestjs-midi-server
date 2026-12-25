import { AdjustLightIntensityCommandFailedEvent } from '../../domain/model/light-control/adjust-light-intensity-command-failed.event';
import { AdjustLightIntensityCommand } from '../../domain/model/light-control/adjust-light-intensity-command.aggregate';
import { HueLightStatus } from '../../domain/model/light-control/hue-light-status.vo';
import { LightIntensityAdjustedEvent } from '../../domain/model/light-control/light-intensity-adjusted.event';
import { LightIntensityAdjustmentIgnoredEvent } from '../../domain/model/light-control/light-intensity-adjustment-ignored.event';
import { LightIntensity } from '../../domain/model/light-control/light-intensity.vo';
import { CommandKind } from '../../domain/model/shared/command-kind.vo';
import { CommandStoredEvent } from '../../domain/model/shared/command-stored.event';
import { FailureReason } from '../../domain/model/shared/failure-reason.vo';
import type { AdjustLightIntensityCommandRepository } from '../../ports/out/light-control/adjust-light-intensity-command.repository';
import type { HueBridgePort } from '../../ports/out/light-control/hue-bridge.port';
import type { LightCatalogRepository } from '../../ports/out/light-control/light-catalog.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';
import type { LoggerPort } from '../../ports/out/shared/logger.port';
import {
  extractErrorMessage,
  IdempotentCommandRunner,
} from '../shared/idempotent-command-runner';

/**
 * Dedicated asynchronous handler executing stored Adjust Light Intensity Commands idempotently against the Hue Bridge.
 */
export class AdjustLightIntensityCommandAsyncHandler {
  private readonly commandRunner: IdempotentCommandRunner<AdjustLightIntensityCommand>;

  public constructor(
    private readonly adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
    private readonly lightCatalogRepository: LightCatalogRepository,
    private readonly hueBridgePort: HueBridgePort,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
    private readonly logger: LoggerPort,
  ) {
    this.commandRunner =
      new IdempotentCommandRunner<AdjustLightIntensityCommand>({
        handlerName: 'AdjustLightIntensityCommandAsyncHandler',
        expectedCommandKind: CommandKind.ADJUST_LIGHT_INTENSITY,
        findById: (commandId) =>
          this.adjustLightIntensityCommandRepository.findById(commandId),
        logger: this.logger,
        onUnexpectedFailure: (command, detail) =>
          this.recordFailure(
            command,
            `Unexpected command execution failure: ${detail}`,
          ),
      });
  }

  public async handle(event: CommandStoredEvent): Promise<void> {
    await this.commandRunner.run(event, (command) =>
      this.executeCommand(command),
    );
  }

  private async executeCommand(
    command: AdjustLightIntensityCommand,
  ): Promise<void> {
    const commandIdKey = command.commandId.value;
    this.logger.info(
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
        `Failed to query Hue Bridge light status for '${command.lightId.value}': ${extractErrorMessage(error)}`,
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

      this.logger.info(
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
        `Failed to calculate adjusted intensity for '${command.lightId.value}': ${extractErrorMessage(error)}`,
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
        `Failed to update Hue Bridge light intensity for '${command.lightId.value}': ${extractErrorMessage(error)}`,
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

    this.logger.info(
      `[AdjustLightIntensityCommandAsyncHandler] Processed CommandId=${commandIdKey}: lightId=${command.lightId.value} ${status.dimming.lightIntensity.value} -> ${targetIntensity.value}`,
    );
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

    this.logger.error(
      `[AdjustLightIntensityCommandAsyncHandler] Failed CommandId=${command.commandId.value}: ${reason.value}`,
    );
  }
}
