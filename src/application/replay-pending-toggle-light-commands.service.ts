import { CommandKind } from '../domain/model/command-kind.vo';
import { CommandStoredEvent } from '../domain/model/command-stored.event';
import { PageRequest } from '../domain/model/page-request.vo';
import { ToggleLightCommand } from '../domain/model/toggle-light-command.aggregate';
import type {
  PendingCommandsReplayResult,
  ReplayPendingToggleLightCommandsUseCase,
} from '../ports/in/replay-pending-toggle-light-commands.use-case';
import type { ClockPort } from '../ports/out/clock.port';
import type { DomainEventPublisher } from '../ports/out/domain-event-publisher.port';
import type { ToggleLightCommandRepository } from '../ports/out/toggle-light-command.repository';

/**
 * Application service replaying persisted PENDING Toggle Light Commands at startup.
 * Collects all pending command pages into an in-memory snapshot before publishing
 * CommandStoredEvent so concurrent async status transitions cannot shift pagination offsets.
 */
export class ReplayPendingToggleLightCommandsService
  implements ReplayPendingToggleLightCommandsUseCase
{
  private static readonly REPLAY_PAGE_SIZE = PageRequest.MAX_PAGE_SIZE;

  public constructor(
    private readonly toggleLightCommandRepository: ToggleLightCommandRepository,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
  ) {}

  public async execute(): Promise<PendingCommandsReplayResult> {
    const pendingSnapshot = await this.collectAllPendingCommands();

    for (const command of pendingSnapshot) {
      await this.domainEventPublisher.publish(
        CommandStoredEvent.create(
          command.commandId,
          CommandKind.TOGGLE_LIGHT,
          this.clockPort.now(),
        ),
      );
    }

    return {
      replayedCommandIds: Object.freeze(
        pendingSnapshot.map((command) => command.commandId),
      ),
    };
  }

  private async collectAllPendingCommands(): Promise<
    ReadonlyArray<ToggleLightCommand>
  > {
    const pendingCommands: ToggleLightCommand[] = [];
    let pageNumber = PageRequest.DEFAULT_PAGE_NUMBER;

    while (true) {
      const page = await this.toggleLightCommandRepository.findPending(
        PageRequest.create(
          pageNumber,
          ReplayPendingToggleLightCommandsService.REPLAY_PAGE_SIZE,
        ),
      );
      pendingCommands.push(...page);
      if (
        page.length < ReplayPendingToggleLightCommandsService.REPLAY_PAGE_SIZE
      ) {
        break;
      }
      pageNumber += 1;
    }

    return pendingCommands;
  }
}
