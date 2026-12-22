import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { AdjustLightIntensityCommand } from '../../../domain/model/adjust-light-intensity-command.aggregate';
import { CommandId } from '../../../domain/model/command-id.vo';
import { CommandStatus } from '../../../domain/model/command-status.vo';
import { FailureReason } from '../../../domain/model/failure-reason.vo';
import {
  IntensityDirection,
  type IntensityDirectionValue,
} from '../../../domain/model/intensity-direction.vo';
import { LightId } from '../../../domain/model/light-id.vo';
import { PageRequest } from '../../../domain/model/page-request.vo';
import type { AdjustLightIntensityCommandRepository } from '../../../ports/out/adjust-light-intensity-command.repository';

interface StoredAdjustLightIntensityCommandRecord {
  readonly commandId: string;
  readonly lightId: string;
  readonly direction: IntensityDirectionValue;
  readonly createdAt: string;
  readonly status: CommandStatus;
  readonly processedAt?: string;
  readonly failedAt?: string;
  readonly failureReason?: string;
}

/**
 * Local JSON file-backed AdjustLightIntensityCommandRepository with serialized atomic writes
 * and deterministic pending-command pagination.
 */
export class JsonFileAdjustLightIntensityCommandRepository
  implements AdjustLightIntensityCommandRepository
{
  private writeQueue: Promise<void> = Promise.resolve();

  public constructor(private readonly filePath: string) {}

  public save(command: AdjustLightIntensityCommand): Promise<void> {
    const operation = this.writeQueue.then(() => this.persistCommand(command));
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }

  public async findById(
    commandId: CommandId,
  ): Promise<AdjustLightIntensityCommand | undefined> {
    await this.writeQueue;
    const records = await this.readStoredRecords();
    const matched = records.find(
      (record) => record.commandId === commandId.value,
    );
    return matched !== undefined ? this.reconstituteRecord(matched) : undefined;
  }

  public async findPending(
    page: PageRequest,
  ): Promise<ReadonlyArray<AdjustLightIntensityCommand>> {
    await this.writeQueue;
    const records = await this.readStoredRecords();
    const pendingCommands = records
      .map((record) => this.reconstituteRecord(record))
      .filter((command) => command.isPending());

    pendingCommands.sort((a, b) => {
      const createdAtDiff = a.createdAt.getTime() - b.createdAt.getTime();
      if (createdAtDiff !== 0) {
        return createdAtDiff;
      }
      if (a.commandId.value < b.commandId.value) {
        return -1;
      }
      if (a.commandId.value > b.commandId.value) {
        return 1;
      }
      return 0;
    });

    return pendingCommands.slice(page.offset, page.offset + page.pageSize);
  }

  private async persistCommand(
    command: AdjustLightIntensityCommand,
  ): Promise<void> {
    const existingRecords = await this.readStoredRecords();
    const updatedRecord = this.serializeCommand(command);
    const updatedRecords = [...existingRecords];
    const existingIndex = updatedRecords.findIndex(
      (record) => record.commandId === updatedRecord.commandId,
    );

    if (existingIndex >= 0) {
      updatedRecords[existingIndex] = updatedRecord;
    } else {
      updatedRecords.push(updatedRecord);
    }

    await this.writeRecordsAtomically(updatedRecords);
  }

  private async readStoredRecords(): Promise<
    ReadonlyArray<StoredAdjustLightIntensityCommandRecord>
  > {
    let rawContent: string;
    try {
      rawContent = await readFile(this.filePath, 'utf-8');
    } catch (error: unknown) {
      if (this.isNodeErrorWithCode(error, 'ENOENT')) {
        return [];
      }
      throw error;
    }

    const parsed: unknown = JSON.parse(rawContent);
    if (!Array.isArray(parsed)) {
      throw new Error(
        `Intensity command store at '${this.filePath}' is malformed: expected a JSON array`,
      );
    }

    return parsed.map((entry) => this.validateStoredRecord(entry));
  }

  private async writeRecordsAtomically(
    records: ReadonlyArray<StoredAdjustLightIntensityCommandRecord>,
  ): Promise<void> {
    const parentDir = dirname(this.filePath);
    await mkdir(parentDir, { recursive: true });

    const tempPath = join(
      parentDir,
      `.adjust-light-intensity-commands.${process.pid}.${randomUUID()}.tmp`,
    );

    try {
      await writeFile(tempPath, JSON.stringify(records, null, 2), 'utf-8');
      await rename(tempPath, this.filePath);
    } catch (error: unknown) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  private serializeCommand(
    command: AdjustLightIntensityCommand,
  ): StoredAdjustLightIntensityCommandRecord {
    const processedAt = command.processedAt;
    const failedAt = command.failedAt;
    const failureReason = command.failureReason;

    return {
      commandId: command.commandId.value,
      lightId: command.lightId.value,
      direction: command.direction.value,
      createdAt: command.createdAt.toISOString(),
      status: command.status,
      ...(processedAt !== undefined
        ? { processedAt: processedAt.toISOString() }
        : {}),
      ...(failedAt !== undefined ? { failedAt: failedAt.toISOString() } : {}),
      ...(failureReason !== undefined
        ? { failureReason: failureReason.value }
        : {}),
    };
  }

  private reconstituteRecord(
    record: StoredAdjustLightIntensityCommandRecord,
  ): AdjustLightIntensityCommand {
    return AdjustLightIntensityCommand.reconstitute(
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
    );
  }

  private validateStoredRecord(
    entry: unknown,
  ): StoredAdjustLightIntensityCommandRecord {
    if (!this.isRecord(entry)) {
      throw new Error(
        `Intensity command store at '${this.filePath}' contains a non-object record`,
      );
    }

    const commandId = entry.commandId;
    const lightId = entry.lightId;
    const direction = entry.direction;
    const createdAt = entry.createdAt;
    const status = entry.status;
    const processedAt = entry.processedAt;
    const failedAt = entry.failedAt;
    const failureReason = entry.failureReason;

    if (
      typeof commandId !== 'string' ||
      typeof lightId !== 'string' ||
      !this.isIntensityDirectionValue(direction) ||
      typeof createdAt !== 'string' ||
      !this.isCommandStatus(status)
    ) {
      throw new Error(
        `Intensity command store at '${this.filePath}' contains an invalid intensity command record`,
      );
    }

    if (processedAt !== undefined && typeof processedAt !== 'string') {
      throw new Error(
        `Intensity command store at '${this.filePath}' contains a non-string processedAt`,
      );
    }

    if (failedAt !== undefined && typeof failedAt !== 'string') {
      throw new Error(
        `Intensity command store at '${this.filePath}' contains a non-string failedAt`,
      );
    }

    if (failureReason !== undefined && typeof failureReason !== 'string') {
      throw new Error(
        `Intensity command store at '${this.filePath}' contains a non-string failureReason`,
      );
    }

    return {
      commandId,
      lightId,
      direction,
      createdAt,
      status,
      ...(processedAt !== undefined ? { processedAt } : {}),
      ...(failedAt !== undefined ? { failedAt } : {}),
      ...(failureReason !== undefined ? { failureReason } : {}),
    };
  }

  private isIntensityDirectionValue(
    value: unknown,
  ): value is IntensityDirectionValue {
    return value === 'INCREASE' || value === 'DECREASE';
  }

  private isCommandStatus(value: unknown): value is CommandStatus {
    return (
      value === CommandStatus.PENDING ||
      value === CommandStatus.PROCESSED ||
      value === CommandStatus.FAILED
    );
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private isNodeErrorWithCode(error: unknown, code: string): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { readonly code?: unknown }).code === code
    );
  }
}
