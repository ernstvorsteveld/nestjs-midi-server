import { CommandKind } from '../domain/model/command-kind.vo';
import { CommandStoredEvent } from '../domain/model/command-stored.event';
import { FailureReason } from '../domain/model/failure-reason.vo';
import { LightState } from '../domain/model/light-state.vo';
import { LightToggledEvent } from '../domain/model/light-toggled.event';
import { ToggleLightCommandFailedEvent } from '../domain/model/toggle-light-command-failed.event';
import { ToggleLightCommand } from '../domain/model/toggle-light-command.aggregate';
import type { ActiveLightRepository } from '../ports/out/active-light.repository';
import type { ClockPort } from '../ports/out/clock.port';
import type { DomainEventPublisher } from '../ports/out/domain-event-publisher.port';
import type { HueBridgePort } from '../ports/out/hue-bridge.port';
import type { LightCatalogRepository } from '../ports/out/light-catalog.repository';
import type { ToggleLightCommandRepository } from '../ports/out/toggle-light-command.repository';

/**
 * Dedicated asynchronous handler executing stored Toggle Light Commands idempotently against the Hue Bridge.
 */
export class ToggleLightCommandAsyncHandler {
  private readonly inFlightCommandIds = new Set<string>();

  public constructor(
    private readonly toggleLightCommandRepository: ToggleLightCommandRepository,
    private readonly lightCatalogRepository: LightCatalogRepository,
    private readonly activeLightRepository: ActiveLightRepository,
    private readonly hueBridgePort: HueBridgePort,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
  ) {}

  public async handle(event: CommandStoredEvent): Promise<void> {
    if (event.commandKind !== CommandKind.TOGGLE_LIGHT) {
      return;
    }

    const commandIdKey = event.commandId.value;
    if (this.inFlightCommandIds.has(commandIdKey)) {
      console.info(
        `[ToggleLightCommandAsyncHandler] Skipping already in-flight CommandId=${commandIdKey}`,
      );
      return;
    }

    this.inFlightCommandIds.add(commandIdKey);
    let command: ToggleLightCommand | undefined;

    try {
      command = await this.toggleLightCommandRepository.findById(
        event.commandId,
      );
      if (!command || !command.isPending()) {
        console.info(
          `[ToggleLightCommandAsyncHandler] Skipping missing or non-pending CommandId=${commandIdKey}`,
        );
        return;
      }

      console.info(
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
          `Failed to query Hue Bridge light state for '${mapping.lightId.value}': ${this.extractErrorMessage(error)}`,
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
          `Failed to determine next light state for '${mapping.lightId.value}': ${this.extractErrorMessage(error)}`,
        );
        return;
      }

      try {
        await this.hueBridgePort.setLightState(mapping.lightId, nextState);
      } catch (error: unknown) {
        await this.recordFailure(
          command,
          `Failed to update Hue Bridge light state for '${mapping.lightId.value}': ${this.extractErrorMessage(error)}`,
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

      console.info(
        `[ToggleLightCommandAsyncHandler] Processed CommandId=${commandIdKey}: lightId=${mapping.lightId.value} ${currentState.value} -> ${nextState.value}`,
      );
    } catch (unexpectedError: unknown) {
      const detail = this.extractErrorMessage(unexpectedError);
      console.error(
        `[ToggleLightCommandAsyncHandler] Unexpected error executing CommandId=${commandIdKey}: ${detail}`,
      );
      if (command && command.isPending()) {
        try {
          await this.recordFailure(
            command,
            `Unexpected command execution failure: ${detail}`,
          );
        } catch (recordingError: unknown) {
          console.error(
            `[ToggleLightCommandAsyncHandler] Failed to record FAILED status for CommandId=${commandIdKey}: ${this.extractErrorMessage(recordingError)}`,
          );
        }
      }
    } finally {
      this.inFlightCommandIds.delete(commandIdKey);
    }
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

    console.error(
      `[ToggleLightCommandAsyncHandler] Failed CommandId=${command.commandId.value}: ${reason.value}`,
    );
  }

  private extractErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message.trim().length > 0) {
      return error.message;
    }
    return String(error);
  }
}
