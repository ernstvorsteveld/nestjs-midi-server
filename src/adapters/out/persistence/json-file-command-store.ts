import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { CommandId } from '../../../domain/model/shared/command-id.vo';
import { CommandStatus } from '../../../domain/model/shared/command-status.vo';
import type { FailureReason } from '../../../domain/model/shared/failure-reason.vo';
import type { PageRequest } from '../../../domain/model/shared/page-request.vo';

export interface StoredCommandBaseRecord {
  readonly commandId: string;
  readonly createdAt: string;
  readonly status: CommandStatus;
  readonly processedAt?: string;
  readonly failedAt?: string;
  readonly failureReason?: string;
}

export interface PersistableCommand {
  readonly commandId: CommandId;
  readonly createdAt: Date;
  readonly status: CommandStatus;
  readonly processedAt: Date | undefined;
  readonly failedAt: Date | undefined;
  readonly failureReason: FailureReason | undefined;
  isPending(): boolean;
}

export interface JsonFileCommandCodec<
  TCommand extends PersistableCommand,
  TRecord extends StoredCommandBaseRecord,
> {
  readonly storeLabel: string;
  readonly tempFilePrefix: string;
  serialize(command: TCommand, baseRecord: StoredCommandBaseRecord): TRecord;
  validate(
    entry: Record<string, unknown>,
    baseRecord: StoredCommandBaseRecord,
    filePath: string,
  ): TRecord;
  reconstitute(record: TRecord): TCommand;
}

/**
 * Generic local JSON file command-store engine providing serialized writes,
 * ENOENT-safe reads, base-field validation, atomic temp-file + rename persistence,
 * CommandId lookup, and deterministic pending-command pagination (createdAt ASC, commandId ASC).
 */
export class JsonFileCommandStore<
  TCommand extends PersistableCommand,
  TRecord extends StoredCommandBaseRecord,
> {
  private writeQueue: Promise<void> = Promise.resolve();

  public constructor(
    private readonly filePath: string,
    private readonly codec: JsonFileCommandCodec<TCommand, TRecord>,
  ) {}

  public save(command: TCommand): Promise<void> {
    const operation = this.writeQueue.then(() => this.persistCommand(command));
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }

  public async findById(commandId: CommandId): Promise<TCommand | undefined> {
    await this.writeQueue;
    const records = await this.readStoredRecords();
    const matched = records.find(
      (record) => record.commandId === commandId.value,
    );
    return matched !== undefined
      ? this.codec.reconstitute(matched)
      : undefined;
  }

  public async findPending(
    page: PageRequest,
  ): Promise<ReadonlyArray<TCommand>> {
    await this.writeQueue;
    const records = await this.readStoredRecords();
    const pendingCommands = records
      .map((record) => this.codec.reconstitute(record))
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

  private async persistCommand(command: TCommand): Promise<void> {
    const existingRecords = await this.readStoredRecords();
    const baseRecord = this.serializeBaseRecord(command);
    const updatedRecord = this.codec.serialize(command, baseRecord);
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

  private async readStoredRecords(): Promise<ReadonlyArray<TRecord>> {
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
        `${this.codec.storeLabel} at '${this.filePath}' is malformed: expected a JSON array`,
      );
    }

    return parsed.map((entry) => this.validateStoredRecord(entry));
  }

  private async writeRecordsAtomically(
    records: ReadonlyArray<TRecord>,
  ): Promise<void> {
    const parentDir = dirname(this.filePath);
    await mkdir(parentDir, { recursive: true });

    const tempPath = join(
      parentDir,
      `.${this.codec.tempFilePrefix}.${process.pid}.${randomUUID()}.tmp`,
    );

    try {
      await writeFile(tempPath, JSON.stringify(records, null, 2), 'utf-8');
      await rename(tempPath, this.filePath);
    } catch (error: unknown) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  private serializeBaseRecord(command: TCommand): StoredCommandBaseRecord {
    const processedAt = command.processedAt;
    const failedAt = command.failedAt;
    const failureReason = command.failureReason;

    return {
      commandId: command.commandId.value,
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

  private validateStoredRecord(entry: unknown): TRecord {
    if (!this.isRecord(entry)) {
      throw new Error(
        `${this.codec.storeLabel} at '${this.filePath}' contains a non-object record`,
      );
    }

    const commandId = entry.commandId;
    const createdAt = entry.createdAt;
    const status = entry.status;
    const processedAt = entry.processedAt;
    const failedAt = entry.failedAt;
    const failureReason = entry.failureReason;

    if (
      typeof commandId !== 'string' ||
      typeof createdAt !== 'string' ||
      !this.isCommandStatus(status)
    ) {
      throw new Error(
        `${this.codec.storeLabel} at '${this.filePath}' contains an invalid command record`,
      );
    }

    if (processedAt !== undefined && typeof processedAt !== 'string') {
      throw new Error(
        `${this.codec.storeLabel} at '${this.filePath}' contains a non-string processedAt`,
      );
    }

    if (failedAt !== undefined && typeof failedAt !== 'string') {
      throw new Error(
        `${this.codec.storeLabel} at '${this.filePath}' contains a non-string failedAt`,
      );
    }

    if (failureReason !== undefined && typeof failureReason !== 'string') {
      throw new Error(
        `${this.codec.storeLabel} at '${this.filePath}' contains a non-string failureReason`,
      );
    }

    const baseRecord: StoredCommandBaseRecord = {
      commandId,
      createdAt,
      status,
      ...(processedAt !== undefined ? { processedAt } : {}),
      ...(failedAt !== undefined ? { failedAt } : {}),
      ...(failureReason !== undefined ? { failureReason } : {}),
    };

    return this.codec.validate(entry, baseRecord, this.filePath);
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
