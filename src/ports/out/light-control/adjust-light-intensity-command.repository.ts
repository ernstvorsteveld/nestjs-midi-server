import { AdjustLightIntensityCommand } from '../../../domain/model/light-control/adjust-light-intensity-command.aggregate';
import { CommandId } from '../../../domain/model/shared/command-id.vo';
import type { PendingCommandRepository } from '../shared/pending-command-repository.port';

/**
 * Outbound command-store repository for persisting and querying AdjustLightIntensityCommand aggregates.
 * findPending returns PENDING commands sorted deterministically by createdAt ASC, then commandId ASC.
 */
export interface AdjustLightIntensityCommandRepository
  extends PendingCommandRepository<AdjustLightIntensityCommand> {
  save(command: AdjustLightIntensityCommand): Promise<void>;
  findById(
    commandId: CommandId,
  ): Promise<AdjustLightIntensityCommand | undefined>;
}
