import { CommandKind } from '../../domain/model/shared/command-kind.vo';
import type {
  PendingCommandsReplayResult,
  ReplayPendingToggleLightCommandsUseCase,
} from '../../ports/in/light-control/replay-pending-toggle-light-commands.use-case';
import type { ToggleLightCommandRepository } from '../../ports/out/light-control/toggle-light-command.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';
import { replayAllPendingCommands } from '../shared/pending-command-replay';

/**
 * Application service replaying persisted PENDING Toggle Light Commands at startup.
 */
export class ReplayPendingToggleLightCommandsService
  implements ReplayPendingToggleLightCommandsUseCase
{
  public constructor(
    private readonly toggleLightCommandRepository: ToggleLightCommandRepository,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
  ) {}

  public async execute(): Promise<PendingCommandsReplayResult> {
    const replayedCommandIds = await replayAllPendingCommands({
      repository: this.toggleLightCommandRepository,
      commandKind: CommandKind.TOGGLE_LIGHT,
      domainEventPublisher: this.domainEventPublisher,
      clockPort: this.clockPort,
    });

    return {
      replayedCommandIds,
    };
  }
}
