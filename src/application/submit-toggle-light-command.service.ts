import { CommandKind } from '../domain/model/command-kind.vo';
import { CommandStoredEvent } from '../domain/model/command-stored.event';
import { ButtonMappingNotFoundError } from '../domain/model/errors';
import { ToggleLightCommand } from '../domain/model/toggle-light-command.aggregate';
import type {
  AcceptedToggleLightCommand,
  SubmitToggleLightCommandRequest,
  SubmitToggleLightCommandUseCase,
} from '../ports/in/submit-toggle-light-command.use-case';
import type { ClockPort } from '../ports/out/clock.port';
import type { CommandIdGeneratorPort } from '../ports/out/command-id-generator.port';
import type { DomainEventPublisher } from '../ports/out/domain-event-publisher.port';
import type { LightCatalogRepository } from '../ports/out/light-catalog.repository';
import type { ToggleLightCommandRepository } from '../ports/out/toggle-light-command.repository';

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

    const commandId = this.commandIdGeneratorPort.generate();
    const createdAt = this.clockPort.now();
    const command = ToggleLightCommand.create(
      commandId,
      request.buttonId,
      createdAt,
    );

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
      commandId,
      timestamp: persistedTimestamp,
    };
  }
}
