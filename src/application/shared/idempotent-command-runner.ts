import type { CommandId } from '../../domain/model/shared/command-id.vo';
import type { CommandKind } from '../../domain/model/shared/command-kind.vo';
import type { CommandStoredEvent } from '../../domain/model/shared/command-stored.event';
import type { LoggerPort } from '../../ports/out/shared/logger.port';

export interface IdempotentCommand {
  readonly commandId: CommandId;
  isPending(): boolean;
}

export interface IdempotentCommandRunnerConfig<
  TCommand extends IdempotentCommand,
> {
  readonly handlerName: string;
  readonly expectedCommandKind: CommandKind;
  readonly findById: (commandId: CommandId) => Promise<TCommand | undefined>;
  readonly logger: LoggerPort;
  readonly onUnexpectedFailure: (
    command: TCommand,
    detail: string,
  ) => Promise<void>;
}

export function extractErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return String(error);
}

/**
 * Shared async-handler runner encapsulating commandKind filtering, per-handler in-flight
 * CommandId concurrency protection, findById + isPending() idempotency checks,
 * LoggerPort correlation logging, and a fault-isolated outer error boundary.
 */
export class IdempotentCommandRunner<TCommand extends IdempotentCommand> {
  private readonly inFlightCommandIds = new Set<string>();

  public constructor(
    private readonly config: IdempotentCommandRunnerConfig<TCommand>,
  ) {}

  public async run(
    event: CommandStoredEvent,
    execute: (command: TCommand) => Promise<void>,
  ): Promise<void> {
    if (event.commandKind !== this.config.expectedCommandKind) {
      return;
    }

    const commandIdKey = event.commandId.value;
    if (this.inFlightCommandIds.has(commandIdKey)) {
      this.config.logger.info(
        `[${this.config.handlerName}] Skipping already in-flight CommandId=${commandIdKey}`,
      );
      return;
    }

    this.inFlightCommandIds.add(commandIdKey);
    let command: TCommand | undefined;

    try {
      command = await this.config.findById(event.commandId);
      if (!command || !command.isPending()) {
        this.config.logger.info(
          `[${this.config.handlerName}] Skipping missing or non-pending CommandId=${commandIdKey}`,
        );
        return;
      }

      await execute(command);
    } catch (unexpectedError: unknown) {
      const detail = extractErrorMessage(unexpectedError);
      this.config.logger.error(
        `[${this.config.handlerName}] Unexpected error executing CommandId=${commandIdKey}: ${detail}`,
      );
      if (command && command.isPending()) {
        try {
          await this.config.onUnexpectedFailure(command, detail);
        } catch (recordingError: unknown) {
          this.config.logger.error(
            `[${this.config.handlerName}] Failed to record FAILED status for CommandId=${commandIdKey}: ${extractErrorMessage(recordingError)}`,
          );
        }
      }
    } finally {
      this.inFlightCommandIds.delete(commandIdKey);
    }
  }
}
