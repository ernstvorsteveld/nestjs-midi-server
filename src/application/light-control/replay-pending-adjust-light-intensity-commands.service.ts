import { CommandKind } from '../../domain/model/shared/command-kind.vo';
import type {
  PendingIntensityCommandsReplayResult,
  ReplayPendingAdjustLightIntensityCommandsUseCase,
} from '../../ports/in/light-control/replay-pending-adjust-light-intensity-commands.use-case';
import type { AdjustLightIntensityCommandRepository } from '../../ports/out/light-control/adjust-light-intensity-command.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';
import { replayAllPendingCommands } from '../shared/pending-command-replay';

/**
 * Application service replaying persisted PENDING Adjust Light Intensity Commands at startup.
 */
export class ReplayPendingAdjustLightIntensityCommandsService
  implements ReplayPendingAdjustLightIntensityCommandsUseCase
{
  public constructor(
    private readonly adjustLightIntensityCommandRepository: AdjustLightIntensityCommandRepository,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
  ) {}

  public async execute(): Promise<PendingIntensityCommandsReplayResult> {
    const replayedCommandIds = await replayAllPendingCommands({
      repository: this.adjustLightIntensityCommandRepository,
      commandKind: CommandKind.ADJUST_LIGHT_INTENSITY,
      domainEventPublisher: this.domainEventPublisher,
      clockPort: this.clockPort,
    });

    return Object.freeze({
      replayedCommandIds,
    });
  }
}
