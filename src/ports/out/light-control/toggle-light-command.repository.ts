import { ToggleLightCommand } from '../../../domain/model/light-control/toggle-light-command.aggregate';
import { CommandId } from '../../../domain/model/shared/command-id.vo';
import type { PendingCommandRepository } from '../shared/pending-command-repository.port';

/**
 * Outbound command-store repository for persisting and querying ToggleLightCommand aggregates.
 * findPending returns PENDING commands sorted deterministically by createdAt ASC, then commandId ASC.
 */
export interface ToggleLightCommandRepository
  extends PendingCommandRepository<ToggleLightCommand> {
  save(command: ToggleLightCommand): Promise<void>;
  findById(commandId: CommandId): Promise<ToggleLightCommand | undefined>;
}
