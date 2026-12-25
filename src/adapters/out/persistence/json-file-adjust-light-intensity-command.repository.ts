import { AdjustLightIntensityCommand } from '../../../domain/model/light-control/adjust-light-intensity-command.aggregate';
import {
  IntensityDirection,
  type IntensityDirectionValue,
} from '../../../domain/model/light-control/intensity-direction.vo';
import { CommandId } from '../../../domain/model/shared/command-id.vo';
import { FailureReason } from '../../../domain/model/shared/failure-reason.vo';
import { LightId } from '../../../domain/model/shared/light-id.vo';
import { PageRequest } from '../../../domain/model/shared/page-request.vo';
import type { AdjustLightIntensityCommandRepository } from '../../../ports/out/light-control/adjust-light-intensity-command.repository';
import {
  JsonFileCommandStore,
  type StoredCommandBaseRecord,
} from './json-file-command-store';

interface StoredAdjustLightIntensityCommandRecord
  extends StoredCommandBaseRecord {
  readonly lightId: string;
  readonly direction: IntensityDirectionValue;
}

function isIntensityDirectionValue(
  value: unknown,
): value is IntensityDirectionValue {
  return value === 'INCREASE' || value === 'DECREASE';
}

/**
 * Local JSON file-backed AdjustLightIntensityCommandRepository delegating storage, concurrency
 * serialization, atomic writes, and deterministic pagination to JsonFileCommandStore.
 */
export class JsonFileAdjustLightIntensityCommandRepository
  implements AdjustLightIntensityCommandRepository
{
  private readonly store: JsonFileCommandStore<
    AdjustLightIntensityCommand,
    StoredAdjustLightIntensityCommandRecord
  >;

  public constructor(filePath: string) {
    this.store = new JsonFileCommandStore<
      AdjustLightIntensityCommand,
      StoredAdjustLightIntensityCommandRecord
    >(filePath, {
      storeLabel: 'Intensity command store',
      tempFilePrefix: 'adjust-light-intensity-commands',
      serialize: (command, baseRecord) => ({
        commandId: baseRecord.commandId,
        lightId: command.lightId.value,
        direction: command.direction.value,
        createdAt: baseRecord.createdAt,
        status: baseRecord.status,
        ...(baseRecord.processedAt !== undefined
          ? { processedAt: baseRecord.processedAt }
          : {}),
        ...(baseRecord.failedAt !== undefined
          ? { failedAt: baseRecord.failedAt }
          : {}),
        ...(baseRecord.failureReason !== undefined
          ? { failureReason: baseRecord.failureReason }
          : {}),
      }),
      validate: (entry, baseRecord, storeFilePath) => {
        const lightId = entry.lightId;
        const direction = entry.direction;
        if (
          typeof lightId !== 'string' ||
          !isIntensityDirectionValue(direction)
        ) {
          throw new Error(
            `Intensity command store at '${storeFilePath}' contains an invalid intensity command record`,
          );
        }
        return {
          ...baseRecord,
          lightId,
          direction,
        };
      },
      reconstitute: (record) =>
        AdjustLightIntensityCommand.reconstitute(
          CommandId.reconstitute(record.commandId),
          LightId.reconstitute(record.lightId),
          IntensityDirection.reconstitute(record.direction),
          new Date(record.createdAt),
          record.status,
          record.processedAt !== undefined
            ? new Date(record.processedAt)
            : undefined,
          record.failedAt !== undefined ? new Date(record.failedAt) : undefined,
          record.failureReason !== undefined
            ? FailureReason.reconstitute(record.failureReason)
            : undefined,
        ),
    });
  }

  public save(command: AdjustLightIntensityCommand): Promise<void> {
    return this.store.save(command);
  }

  public findById(
    commandId: CommandId,
  ): Promise<AdjustLightIntensityCommand | undefined> {
    return this.store.findById(commandId);
  }

  public findPending(
    page: PageRequest,
  ): Promise<ReadonlyArray<AdjustLightIntensityCommand>> {
    return this.store.findPending(page);
  }
}
