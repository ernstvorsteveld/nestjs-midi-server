import { AdjustLightIntensityCommand } from '../domain/model/adjust-light-intensity-command.aggregate';
import { CommandKind } from '../domain/model/command-kind.vo';
import { CommandStoredEvent } from '../domain/model/command-stored.event';
import {
  LightNotDimmableError,
  NoActiveLightSelectedError,
} from '../domain/model/errors';
import type {
  AcceptedAdjustLightIntensityCommand,
  SubmitAdjustLightIntensityCommandRequest,
  SubmitAdjustLightIntensityCommandUseCase,
} from '../ports/in/submit-adjust-light-intensity-command.use-case';
import type { ActiveLightRepository } from '../ports/out/active-light.repository';
import type { AdjustLightIntensityCommandRepository } from '../ports/out/adjust-light-intensity-command.repository';
import type { ClockPort } from '../ports/out/clock.port';
import type { CommandIdGeneratorPort } from '../ports/out/command-id-generator.port';
import type { DomainEventPublisher } from '../ports/out/domain-event-publisher.port';
import type { LightCatalogRepository } from '../ports/out/light-catalog.repository';

/**
 * Application service handling synchronous Adjust Light Intensity Command intake
 * (validate Active Light & dimmability -> persist PENDING -> publish CommandStoredEvent).
 */
export class SubmitAdjustLightIntensityCommandService
  implements SubmitAdjustLightIntensityCommandUseCase
{
  public constructor(
    private readonly activeLightRepository: ActiveLightRepository,
    private readonly lightCatalogRepository: LightCatalogRepository,
    private readonly adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
    private readonly commandIdGeneratorPort: CommandIdGeneratorPort,
  ) {}

  public async execute(
    request: SubmitAdjustLightIntensityCommandRequest,
  ): Promise<AcceptedAdjustLightIntensityCommand> {
    const activeLight = await this.activeLightRepository.get();
    if (!activeLight.hasSelection() || !activeLight.lightId) {
      throw new NoActiveLightSelectedError(
        'No Active Light is currently selected',
      );
    }

    const catalog = await this.lightCatalogRepository.get();
    const light = catalog.findLightById(activeLight.lightId);
    if (!light || !light.dimmingCapability.isDimmable) {
      throw new LightNotDimmableError(
        `Active Light '${activeLight.lightId.value}' is not a Dimmable Light`,
      );
    }

    const commandId = this.commandIdGeneratorPort.generate();
    const createdAt = this.clockPort.now();
    const command = AdjustLightIntensityCommand.create(
      commandId,
      activeLight.lightId,
      request.direction,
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
      commandId,
      timestamp: persistedTimestamp,
    };
  }
}
