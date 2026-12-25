import { ToggleLightCommandFailedEvent } from '../../domain/model/light-control/toggle-light-command-failed.event';
import { ToggleLightCommand } from '../../domain/model/light-control/toggle-light-command.aggregate';
import { CommandKind } from '../../domain/model/shared/command-kind.vo';
import { CommandStoredEvent } from '../../domain/model/shared/command-stored.event';
import { FailureReason } from '../../domain/model/shared/failure-reason.vo';
import { LightState } from '../../domain/model/shared/light-state.vo';
import { LightToggledEvent } from '../../domain/model/shared/light-toggled.event';
import type { ActiveLightRepository } from '../../ports/out/light-control/active-light.repository';
import type { HueBridgePort } from '../../ports/out/light-control/hue-bridge.port';
import type { LightCatalogRepository } from '../../ports/out/light-control/light-catalog.repository';
import type { ToggleLightCommandRepository } from '../../ports/out/light-control/toggle-light-command.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';
import type { LoggerPort } from '../../ports/out/shared/logger.port';
import {
  extractErrorMessage,
  IdempotentCommandRunner,
} from '../shared/idempotent-command-runner';

/**
 * Dedicated asynchronous handler executing stored Toggle Light Commands idempotently against the Hue Bridge.
 */
export class ToggleLightCommandAsyncHandler {
  private readonly commandRunner: IdempotentCommandRunner<ToggleLightCommand>;

  public constructor(
    private readonly toggleLightCommandRepository: ToggleLightCommandRepository,
    private readonly lightCatalogRepository: LightCatalogRepository,
    private readonly activeLightRepository: ActiveLightRepository,
    private readonly hueBridgePort: HueBridgePort,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
    private readonly logger: LoggerPort,
  ) {
    this.commandRunner = new IdempotentCommandRunner<ToggleLightCommand>({
      handlerName: 'ToggleLightCommandAsyncHandler',
      expectedCommandKind: CommandKind.TOGGLE_LIGHT,
      findById: (commandId) =>
        this.toggleLightCommandRepository.findById(commandId),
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

  private async executeCommand(command: ToggleLightCommand): Promise<void> {
    const commandIdKey = command.commandId.value;
    this.logger.info(
      `[ToggleLightCommandAsyncHandler] Executing CommandId=${commandIdKey} for buttonId=${command.buttonId.value}`,
    );

    const catalog = await this.lightCatalogRepository.get();
    const mapping = catalog.findMappingByButtonId(command.buttonId);
    if (!mapping) {
      await this.recordFailure(
        command,
        `No active Button Mapping found for Button Identifier ${command.buttonId.value}`,
      );
      return;
    }

    let currentState: LightState;
    try {
      currentState = await this.hueBridgePort.getLightState(mapping.lightId);
    } catch (error: unknown) {
      await this.recordFailure(
        command,
        `Failed to query Hue Bridge light state for '${mapping.lightId.value}': ${extractErrorMessage(error)}`,
      );
      return;
    }

    let nextState: LightState;
    try {
      nextState = catalog.determineNextLightState(
        mapping.lightId,
        currentState,
      );
    } catch (error: unknown) {
      await this.recordFailure(
        command,
        `Failed to determine next light state for '${mapping.lightId.value}': ${extractErrorMessage(error)}`,
      );
      return;
    }

    try {
      await this.hueBridgePort.setLightState(mapping.lightId, nextState);
    } catch (error: unknown) {
      await this.recordFailure(
        command,
        `Failed to update Hue Bridge light state for '${mapping.lightId.value}': ${extractErrorMessage(error)}`,
      );
      return;
    }

    const processedAt = this.clockPort.now();

    const activeLight = await this.activeLightRepository.get();
    activeLight.recordLightToggled(
      mapping.lightId,
      currentState,
      nextState,
      processedAt,
    );
    await this.activeLightRepository.save(activeLight);

    command.markProcessed(processedAt);
    await this.toggleLightCommandRepository.save(command);

    await this.domainEventPublisher.publish(
      LightToggledEvent.create(
        command.commandId,
        command.buttonId,
        mapping.lightId,
        currentState,
        nextState,
        processedAt,
      ),
    );

    this.logger.info(
      `[ToggleLightCommandAsyncHandler] Processed CommandId=${commandIdKey}: lightId=${mapping.lightId.value} ${currentState.value} -> ${nextState.value}`,
    );
  }

  private async recordFailure(
    command: ToggleLightCommand,
    message: string,
  ): Promise<void> {
    const normalizedMessage =
      message.trim().length > 0 ? message.trim() : 'Command execution failed';
    const reason = FailureReason.create(normalizedMessage);
    const failedAt = this.clockPort.now();

    command.markFailed(reason, failedAt);
    await this.toggleLightCommandRepository.save(command);

    await this.domainEventPublisher.publish(
      ToggleLightCommandFailedEvent.create(
        command.commandId,
        command.buttonId,
        reason,
        failedAt,
      ),
    );

    this.logger.error(
      `[ToggleLightCommandAsyncHandler] Failed CommandId=${command.commandId.value}: ${reason.value}`,
    );
  }
}
