import { AdjustLightIntensityCommand } from '../../domain/model/adjust-light-intensity-command.aggregate';
import { CommandId } from '../../domain/model/command-id.vo';
import { PageRequest } from '../../domain/model/page-request.vo';

export const ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY = Symbol(
  'ADJUST_LIGHT_INTENSITY_COMMAND_REPOSITORY',
);

/**
 * Outbound command-store repository for persisting and querying AdjustLightIntensityCommand aggregates.
 * findPending returns PENDING commands sorted deterministically by createdAt ASC, then commandId ASC.
 */
export interface AdjustLightIntensityCommandRepository {
  save(command: AdjustLightIntensityCommand): Promise<void>;
  findById(
    commandId: CommandId,
  ): Promise<AdjustLightIntensityCommand | undefined>;
  findPending(
    page: PageRequest,
  ): Promise<ReadonlyArray<AdjustLightIntensityCommand>>;
}
