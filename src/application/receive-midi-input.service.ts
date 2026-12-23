import { AdjustLightIntensityCommand } from '../domain/model/adjust-light-intensity-command.aggregate';
import { ButtonId } from '../domain/model/button-id.vo';
import { CommandKind } from '../domain/model/command-kind.vo';
import { CommandStoredEvent } from '../domain/model/command-stored.event';
import { IntensityDirection } from '../domain/model/intensity-direction.vo';
import { LightCatalog } from '../domain/model/light-catalog.aggregate';
import { MidiInput } from '../domain/model/midi-input.vo';
import { ToggleLightCommand } from '../domain/model/toggle-light-command.aggregate';
import { MidiInputTriggerPolicy } from '../domain/services/midi-input-trigger.policy';
import type {
  MidiInputHandlingResult,
  ReceiveMidiInputUseCase,
} from '../ports/in/receive-midi-input.use-case';
import type { ActiveLightRepository } from '../ports/out/active-light.repository';
import type { AdjustLightIntensityCommandRepository } from '../ports/out/adjust-light-intensity-command.repository';
import type { ClockPort } from '../ports/out/clock.port';
import type { CommandIdGeneratorPort } from '../ports/out/command-id-generator.port';
import type { DomainEventPublisher } from '../ports/out/domain-event-publisher.port';
import type { LightCatalogRepository } from '../ports/out/light-catalog.repository';
import type { MidiSelfEchoRegistry } from '../ports/out/midi-self-echo-registry.port';
import type { ToggleLightCommandRepository } from '../ports/out/toggle-light-command.repository';

/**
 * Application service handling decoded MIDI controller inputs and initiating
 * Adjust Light Intensity Commands or Toggle Light Commands (giving precedence to
 * active Intensity Button Mappings over colliding toggle Button Mappings).
 */
export class ReceiveMidiInputService implements ReceiveMidiInputUseCase {
  public constructor(
    private readonly midiInputTriggerPolicy: MidiInputTriggerPolicy,
    private readonly lightCatalogRepository: LightCatalogRepository,
    private readonly activeLightRepository: ActiveLightRepository,
    private readonly toggleLightCommandRepository: ToggleLightCommandRepository,
    private readonly adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
    private readonly commandIdGeneratorPort: CommandIdGeneratorPort,
    private readonly midiSelfEchoRegistry: MidiSelfEchoRegistry,
  ) {}

  public async execute(input: MidiInput): Promise<MidiInputHandlingResult> {
    const triggeringButtonId =
      this.midiInputTriggerPolicy.resolveTriggeringButtonId(input);
    if (triggeringButtonId === undefined) {
      return { outcome: 'IGNORED_NON_TRIGGERING' };
    }

    if (
      input.kind === 'NOTE_ON' &&
      (await this.midiSelfEchoRegistry.isSuppressedEcho(
        triggeringButtonId,
        input.velocity,
        this.clockPort.now(),
      ))
    ) {
      console.info(
        `[ReceiveMidiInputService] Suppressed self-generated MIDI echo for buttonId=${triggeringButtonId.value}, velocity=${input.velocity.value}`,
      );
      return {
        outcome: 'IGNORED_SELF_ECHO',
        buttonId: triggeringButtonId,
      };
    }

    const catalog = await this.lightCatalogRepository.get();
    const intensityDirection =
      catalog.findIntensityDirectionByButtonId(triggeringButtonId);
    if (intensityDirection !== undefined) {
      return this.handleIntensityButton(
        catalog,
        triggeringButtonId,
        intensityDirection,
      );
    }

    return this.handleToggleButton(catalog, triggeringButtonId);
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

    const commandId = this.commandIdGeneratorPort.generate();
    const createdAt = this.clockPort.now();
    const command = AdjustLightIntensityCommand.create(
      commandId,
      activeLightId,
      direction,
      createdAt,
    );

    await this.adjustLightIntensityCommandRepository.save(command);

    const persistedTimestamp = command.createdAt;
    await this.domainEventPublisher.publish(
      CommandStoredEvent.create(
        commandId,
        CommandKind.ADJUST_LIGHT_INTENSITY,
        persistedTimestamp,
      ),
    );

    return {
      outcome: 'ACCEPTED',
      commandKind: CommandKind.ADJUST_LIGHT_INTENSITY,
      commandId,
      timestamp: persistedTimestamp,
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

    const commandId = this.commandIdGeneratorPort.generate();
    const createdAt = this.clockPort.now();
    const command = ToggleLightCommand.create(commandId, buttonId, createdAt);

    await this.toggleLightCommandRepository.save(command);

    const persistedTimestamp = command.createdAt;
    await this.domainEventPublisher.publish(
      CommandStoredEvent.create(
        commandId,
        CommandKind.TOGGLE_LIGHT,
        persistedTimestamp,
      ),
    );

    return {
      outcome: 'ACCEPTED',
      commandKind: CommandKind.TOGGLE_LIGHT,
      commandId,
      timestamp: persistedTimestamp,
    };
  }
}
