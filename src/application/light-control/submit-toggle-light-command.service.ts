import { ButtonMappingNotFoundError } from '../../domain/model/light-control/errors';
import { ToggleLightCommand } from '../../domain/model/light-control/toggle-light-command.aggregate';
import { CommandKind } from '../../domain/model/shared/command-kind.vo';
import type {
  AcceptedToggleLightCommand,
  SubmitToggleLightCommandRequest,
  SubmitToggleLightCommandUseCase,
} from '../../ports/in/light-control/submit-toggle-light-command.use-case';
import type { LightCatalogRepository } from '../../ports/out/light-control/light-catalog.repository';
import type { ToggleLightCommandRepository } from '../../ports/out/light-control/toggle-light-command.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { CommandIdGeneratorPort } from '../../ports/out/shared/command-id-generator.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';
import { acceptAndPublishCommand } from '../shared/command-intake';

/**
 * Application service handling synchronous Toggle Light Command intake (validate -> persist PENDING -> publish CommandStoredEvent).
 */
export class SubmitToggleLightCommandService
  implements SubmitToggleLightCommandUseCase
{
  public constructor(
    private readonly lightCatalogRepository: LightCatalogRepository,
    private readonly toggleLightCommandRepository: ToggleLightCommandRepository,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
    private readonly commandIdGeneratorPort: CommandIdGeneratorPort,
  ) {}

  public async execute(
    request: SubmitToggleLightCommandRequest,
  ): Promise<AcceptedToggleLightCommand> {
    const catalog = await this.lightCatalogRepository.get();
    const mapping = catalog.findMappingByButtonId(request.buttonId);
    if (!mapping) {
      throw new ButtonMappingNotFoundError(
        `No active Button Mapping found for Button Identifier ${request.buttonId.value}`,
      );
    }

    return acceptAndPublishCommand({
      commandKind: CommandKind.TOGGLE_LIGHT,
      commandIdGeneratorPort: this.commandIdGeneratorPort,
      clockPort: this.clockPort,
      domainEventPublisher: this.domainEventPublisher,
      createCommand: (commandId, createdAt) =>
        ToggleLightCommand.create(commandId, request.buttonId, createdAt),
      saveCommand: (command) => this.toggleLightCommandRepository.save(command),
    });
  }
}
