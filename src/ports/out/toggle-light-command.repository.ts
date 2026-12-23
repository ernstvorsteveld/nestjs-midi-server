import { CommandId } from '../../domain/model/command-id.vo';
import { PageRequest } from '../../domain/model/page-request.vo';
import { ToggleLightCommand } from '../../domain/model/toggle-light-command.aggregate';

export const TOGGLE_LIGHT_COMMAND_REPOSITORY = Symbol(
  'TOGGLE_LIGHT_COMMAND_REPOSITORY',
);

/**
 * Outbound command-store repository for persisting and querying ToggleLightCommand aggregates.
 * findPending returns PENDING commands sorted deterministically by createdAt ASC, then commandId ASC.
 */
export interface ToggleLightCommandRepository {
  save(command: ToggleLightCommand): Promise<void>;
  findById(commandId: CommandId): Promise<ToggleLightCommand | undefined>;
  findPending(page: PageRequest): Promise<ReadonlyArray<ToggleLightCommand>>;
}
