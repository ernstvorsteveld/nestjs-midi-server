import { ToggleLightCommand } from '../../../domain/model/light-control/toggle-light-command.aggregate';
import { ButtonId } from '../../../domain/model/shared/button-id.vo';
import { CommandId } from '../../../domain/model/shared/command-id.vo';
import { FailureReason } from '../../../domain/model/shared/failure-reason.vo';
import { PageRequest } from '../../../domain/model/shared/page-request.vo';
import type { ToggleLightCommandRepository } from '../../../ports/out/light-control/toggle-light-command.repository';
import {
  JsonFileCommandStore,
  type StoredCommandBaseRecord,
} from './json-file-command-store';

interface StoredToggleLightCommandRecord extends StoredCommandBaseRecord {
  readonly buttonId: number;
}

/**
 * Local JSON file-backed ToggleLightCommandRepository delegating storage, concurrency
 * serialization, atomic writes, and deterministic pagination to JsonFileCommandStore.
 */
export class JsonFileToggleLightCommandRepository
  implements ToggleLightCommandRepository
{
  private readonly store: JsonFileCommandStore<
    ToggleLightCommand,
    StoredToggleLightCommandRecord
  >;

  public constructor(filePath: string) {
    this.store = new JsonFileCommandStore<
      ToggleLightCommand,
      StoredToggleLightCommandRecord
    >(filePath, {
      storeLabel: 'Command store',
      tempFilePrefix: 'toggle-light-commands',
      serialize: (command, baseRecord) => ({
        commandId: baseRecord.commandId,
        buttonId: command.buttonId.value,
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
        const buttonId = entry.buttonId;
        if (typeof buttonId !== 'number') {
          throw new Error(
            `Command store at '${storeFilePath}' contains an invalid command record`,
          );
        }
        return {
          ...baseRecord,
          buttonId,
        };
      },
      reconstitute: (record) =>
        ToggleLightCommand.reconstitute(
          CommandId.reconstitute(record.commandId),
          ButtonId.reconstitute(record.buttonId),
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

  public save(command: ToggleLightCommand): Promise<void> {
    return this.store.save(command);
  }

  public findById(
    commandId: CommandId,
  ): Promise<ToggleLightCommand | undefined> {
    return this.store.findById(commandId);
  }

  public findPending(
    page: PageRequest,
  ): Promise<ReadonlyArray<ToggleLightCommand>> {
    return this.store.findPending(page);
  }
}
