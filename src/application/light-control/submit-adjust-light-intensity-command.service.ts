import { AdjustLightIntensityCommand } from '../../domain/model/light-control/adjust-light-intensity-command.aggregate';
import {
  LightNotDimmableError,
  NoActiveLightSelectedError,
} from '../../domain/model/light-control/errors';
import { CommandKind } from '../../domain/model/shared/command-kind.vo';
import type {
  AcceptedAdjustLightIntensityCommand,
  SubmitAdjustLightIntensityCommandRequest,
  SubmitAdjustLightIntensityCommandUseCase,
} from '../../ports/in/light-control/submit-adjust-light-intensity-command.use-case';
import type { ActiveLightRepository } from '../../ports/out/light-control/active-light.repository';
import type { AdjustLightIntensityCommandRepository } from '../../ports/out/light-control/adjust-light-intensity-command.repository';
import type { LightCatalogRepository } from '../../ports/out/light-control/light-catalog.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { CommandIdGeneratorPort } from '../../ports/out/shared/command-id-generator.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';
import { acceptAndPublishCommand } from '../shared/command-intake';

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

    const activeLightId = activeLight.lightId;
    const catalog = await this.lightCatalogRepository.get();
    const light = catalog.findLightById(activeLightId);
    if (!light || !light.dimmingCapability.isDimmable) {
      throw new LightNotDimmableError(
        `Active Light '${activeLightId.value}' is not a Dimmable Light`,
      );
    }

    return acceptAndPublishCommand({
      commandKind: CommandKind.ADJUST_LIGHT_INTENSITY,
      commandIdGeneratorPort: this.commandIdGeneratorPort,
      clockPort: this.clockPort,
      domainEventPublisher: this.domainEventPublisher,
      createCommand: (commandId, createdAt) =>
        AdjustLightIntensityCommand.create(
          commandId,
          activeLightId,
          request.direction,
          createdAt,
        ),
      saveCommand: (command) =>
        this.adjustLightIntensityCommandRepository.save(command),
    });
  }
}
