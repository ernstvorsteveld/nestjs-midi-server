import { AdjustLightIntensityCommand } from '../domain/model/adjust-light-intensity-command.aggregate';
import { CommandKind } from '../domain/model/command-kind.vo';
import { CommandStoredEvent } from '../domain/model/command-stored.event';
import { PageRequest } from '../domain/model/page-request.vo';
import type {
  PendingIntensityCommandsReplayResult,
  ReplayPendingAdjustLightIntensityCommandsUseCase,
} from '../ports/in/replay-pending-adjust-light-intensity-commands.use-case';
import type { AdjustLightIntensityCommandRepository } from '../ports/out/adjust-light-intensity-command.repository';
import type { ClockPort } from '../ports/out/clock.port';
import type { DomainEventPublisher } from '../ports/out/domain-event-publisher.port';

/**
 * Application service replaying persisted PENDING Adjust Light Intensity Commands at startup.
 * Collects all pending command pages into an in-memory snapshot before publishing
 * CommandStoredEvent so concurrent async status transitions cannot shift pagination offsets.
 */
export class ReplayPendingAdjustLightIntensityCommandsService
  implements ReplayPendingAdjustLightIntensityCommandsUseCase
{
  private static readonly REPLAY_PAGE_SIZE = PageRequest.MAX_PAGE_SIZE;

  public constructor(
    private readonly adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
  ) {}

  public async execute(): Promise<PendingIntensityCommandsReplayResult> {
    const pendingSnapshot = await this.collectAllPendingCommands();

    for (const command of pendingSnapshot) {
      await this.domainEventPublisher.publish(
        CommandStoredEvent.create(
          command.commandId,
          CommandKind.ADJUST_LIGHT_INTENSITY,
          this.clockPort.now(),
        ),
      );
    }

    return Object.freeze({
      replayedCommandIds: Object.freeze(
        pendingSnapshot.map((command) => command.commandId),
      ),
    });
  }

  private async collectAllPendingCommands(): Promise<
    ReadonlyArray<AdjustLightIntensityCommand>
  > {
    const pendingCommands: AdjustLightIntensityCommand[] = [];
    let pageNumber = PageRequest.DEFAULT_PAGE_NUMBER;

    while (true) {
      const page = await this.adjustLightIntensityCommandRepository.findPending(
        PageRequest.create(
          pageNumber,
          ReplayPendingAdjustLightIntensityCommandsService.REPLAY_PAGE_SIZE,
        ),
      );
      pendingCommands.push(...page);
      if (
        page.length <
        ReplayPendingAdjustLightIntensityCommandsService.REPLAY_PAGE_SIZE
      ) {
        break;
      }
      pageNumber += 1;
    }

    return pendingCommands;
  }
}
