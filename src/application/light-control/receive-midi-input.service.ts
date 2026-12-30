import { AdjustLightIntensityCommand } from '../../domain/model/light-control/adjust-light-intensity-command.aggregate';
import { IntensityDirection } from '../../domain/model/light-control/intensity-direction.vo';
import { LightCatalog } from '../../domain/model/light-control/light-catalog.aggregate';
import { MidiInput } from '../../domain/model/light-control/midi-input.vo';
import { ToggleLightCommand } from '../../domain/model/light-control/toggle-light-command.aggregate';
import { ButtonId } from '../../domain/model/shared/button-id.vo';
import { CommandKind } from '../../domain/model/shared/command-kind.vo';
import { MidiInputTriggerPolicy } from '../../domain/services/light-control/midi-input-trigger.policy';
import type {
  MidiInputHandlingResult,
  ReceiveMidiInputUseCase,
} from '../../ports/in/light-control/receive-midi-input.use-case';
import type { ActiveLightRepository } from '../../ports/out/light-control/active-light.repository';
import type { AdjustLightIntensityCommandRepository } from '../../ports/out/light-control/adjust-light-intensity-command.repository';
import type { LightCatalogRepository } from '../../ports/out/light-control/light-catalog.repository';
import type { ToggleLightCommandRepository } from '../../ports/out/light-control/toggle-light-command.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { CommandIdGeneratorPort } from '../../ports/out/shared/command-id-generator.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';
import type { LoggerPort } from '../../ports/out/shared/logger.port';
import type { MidiEchoSuppressionPort } from '../../ports/out/shared/midi-echo-suppression.port';
import { acceptAndPublishCommand } from '../shared/command-intake';
import { HoldToDimCoordinator } from './hold-to-dim.coordinator';

/**
 * Application service handling decoded MIDI controller inputs and initiating
 * Adjust Light Intensity Commands, Toggle Light Commands, or Hold-to-Dim flows.
 */
export class ReceiveMidiInputService implements ReceiveMidiInputUseCase {
  public constructor(
    private readonly midiInputTriggerPolicy: MidiInputTriggerPolicy,
    private readonly lightCatalogRepository: LightCatalogRepository,
    private readonly activeLightRepository: ActiveLightRepository,
    private readonly toggleLightCommandRepository: ToggleLightCommandRepository,
    private readonly adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
    private readonly holdToDimCoordinator: HoldToDimCoordinator,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
    private readonly commandIdGeneratorPort: CommandIdGeneratorPort,
    private readonly logger: LoggerPort,
    private readonly midiEchoSuppressionPort?: MidiEchoSuppressionPort,
  ) {}

  public async execute(input: MidiInput): Promise<MidiInputHandlingResult> {
    const action = this.midiInputTriggerPolicy.classifyInput(input);
    switch (action.kind) {
      case 'IGNORED':
        return { outcome: 'IGNORED_NON_TRIGGERING' };
      case 'RELEASE':
        return this.handleRelease(action.buttonId);
      case 'PRESS': {
        if (
          this.midiEchoSuppressionPort !== undefined &&
          (await this.midiEchoSuppressionPort.isSuppressedEcho(
            action.buttonId,
            action.velocity,
            this.clockPort.now(),
          ))
        ) {
          this.logger.info(
            `[ReceiveMidiInputService] Suppressed self-generated MIDI echo for buttonId=${action.buttonId.value}, velocity=${action.velocity.value}`,
          );
          return {
            outcome: 'IGNORED_SELF_ECHO',
            buttonId: action.buttonId,
          };
        }

        const catalog = await this.lightCatalogRepository.get();
        const intensityDirection = catalog.findIntensityDirectionByButtonId(
          action.buttonId,
        );
        if (intensityDirection !== undefined) {
          return this.handleIntensityButton(
            catalog,
            action.buttonId,
            intensityDirection,
          );
        }

        return this.handleToggleButton(catalog, action.buttonId);
      }
      default: {
        const exhaustiveCheck: never = action;
        return exhaustiveCheck;
      }
    }
  }

  private async handleRelease(
    buttonId: ButtonId,
  ): Promise<MidiInputHandlingResult> {
    const releaseResult =
      await this.holdToDimCoordinator.handleRelease(buttonId);
    switch (releaseResult.kind) {
      case 'NONE':
        return { outcome: 'IGNORED_NON_TRIGGERING' };
      case 'SHORT_PRESS_TOGGLE': {
        const catalog = await this.lightCatalogRepository.get();
        if (!catalog.findMappingByButtonId(buttonId)) {
          return { outcome: 'IGNORED_NON_TRIGGERING' };
        }
        return this.acceptToggleLightCommand(buttonId);
      }
      case 'RAMP_STOPPED':
        return {
          outcome: 'HOLD_RAMP_STOPPED',
          buttonId: releaseResult.buttonId,
          lightId: releaseResult.lightId,
        };
      case 'RAMP_STOP_FAILED':
        return {
          outcome: 'HOLD_RAMP_STOP_FAILED',
          buttonId: releaseResult.buttonId,
          lightId: releaseResult.lightId,
        };
      default: {
        const exhaustiveCheck: never = releaseResult;
        return exhaustiveCheck;
      }
    }
  }

  private async handleIntensityButton(
    catalog: LightCatalog,
    buttonId: ButtonId,
    direction: IntensityDirection,
  ): Promise<MidiInputHandlingResult> {
    const activeLight = await this.activeLightRepository.get();
    if (!activeLight.hasSelection() || !activeLight.lightId) {
      return {
        outcome: 'IGNORED_NO_ACTIVE_LIGHT',
        buttonId,
        direction,
      };
    }

    const activeLightId = activeLight.lightId;
    const light = catalog.findLightById(activeLightId);
    if (!light || !light.dimmingCapability.isDimmable) {
      return {
        outcome: 'IGNORED_NON_DIMMABLE_ACTIVE_LIGHT',
        buttonId,
        direction,
        activeLightId,
      };
    }

    const accepted = await acceptAndPublishCommand({
      commandKind: CommandKind.ADJUST_LIGHT_INTENSITY,
      commandIdGeneratorPort: this.commandIdGeneratorPort,
      clockPort: this.clockPort,
      domainEventPublisher: this.domainEventPublisher,
      createCommand: (commandId, createdAt) =>
        AdjustLightIntensityCommand.create(
          commandId,
          activeLightId,
          direction,
          createdAt,
        ),
      saveCommand: (command) =>
        this.adjustLightIntensityCommandRepository.save(command),
    });

    return {
      outcome: 'ACCEPTED',
      commandKind: CommandKind.ADJUST_LIGHT_INTENSITY,
      commandId: accepted.commandId,
      timestamp: accepted.timestamp,
    };
  }

  private async handleToggleButton(
    catalog: LightCatalog,
    buttonId: ButtonId,
  ): Promise<MidiInputHandlingResult> {
    const mapping = catalog.findMappingByButtonId(buttonId);
    if (!mapping) {
      return {
        outcome: 'IGNORED_UNMAPPED',
        buttonId,
      };
    }

    const light = catalog.findLightById(mapping.lightId);
    if (!light || !light.dimmingCapability.isDimmable) {
      return this.acceptToggleLightCommand(buttonId);
    }

    const pressResult = this.holdToDimCoordinator.handleDimmablePress(
      buttonId,
      mapping.lightId,
      catalog.holdThreshold,
    );
    switch (pressResult) {
      case 'HOLD_PRESS_STARTED':
        return {
          outcome: 'HOLD_PRESS_STARTED',
          buttonId,
          lightId: mapping.lightId,
        };
      case 'IGNORED_DUPLICATE_PRESS':
        return {
          outcome: 'IGNORED_DUPLICATE_PRESS',
          buttonId,
        };
      default: {
        const exhaustiveCheck: never = pressResult;
        return exhaustiveCheck;
      }
    }
  }

  private async acceptToggleLightCommand(
    buttonId: ButtonId,
  ): Promise<MidiInputHandlingResult> {
    const accepted = await acceptAndPublishCommand({
      commandKind: CommandKind.TOGGLE_LIGHT,
      commandIdGeneratorPort: this.commandIdGeneratorPort,
      clockPort: this.clockPort,
      domainEventPublisher: this.domainEventPublisher,
      createCommand: (commandId, createdAt) =>
        ToggleLightCommand.create(commandId, buttonId, createdAt),
      saveCommand: (command) => this.toggleLightCommandRepository.save(command),
    });

    return {
      outcome: 'ACCEPTED',
      commandKind: CommandKind.TOGGLE_LIGHT,
      commandId: accepted.commandId,
      timestamp: accepted.timestamp,
    };
  }
}
