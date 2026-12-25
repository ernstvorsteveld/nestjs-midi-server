import type { CommandId } from '../../domain/model/shared/command-id.vo';
import type { CommandKind } from '../../domain/model/shared/command-kind.vo';
import { CommandStoredEvent } from '../../domain/model/shared/command-stored.event';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { CommandIdGeneratorPort } from '../../ports/out/shared/command-id-generator.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';

export interface AcceptedCommandResult {
  readonly commandId: CommandId;
  readonly timestamp: Date;
}

export interface StoredCommand {
  readonly commandId: CommandId;
  readonly createdAt: Date;
}

export interface AcceptAndPublishCommandParams<
  TCommand extends StoredCommand,
> {
  readonly commandKind: CommandKind;
  readonly commandIdGeneratorPort: CommandIdGeneratorPort;
  readonly clockPort: ClockPort;
  readonly domainEventPublisher: DomainEventPublisher;
  readonly createCommand: (commandId: CommandId, createdAt: Date) => TCommand;
  readonly saveCommand: (command: TCommand) => Promise<void>;
}

/**
 * Executes command intake steps 2-3 uniformly: generate CommandId, capture timestamp,
 * instantiate and persist the PENDING command, publish CommandStoredEvent, and return { commandId, timestamp }.
 */
export async function acceptAndPublishCommand<TCommand extends StoredCommand>(
  params: AcceptAndPublishCommandParams<TCommand>,
): Promise<AcceptedCommandResult> {
  const commandId = params.commandIdGeneratorPort.generate();
  const createdAt = params.clockPort.now();
  const command = params.createCommand(commandId, createdAt);

  await params.saveCommand(command);

  const persistedTimestamp = command.createdAt;
  await params.domainEventPublisher.publish(
    CommandStoredEvent.create(
      commandId,
      params.commandKind,
      persistedTimestamp,
    ),
  );

  return {
    commandId,
    timestamp: persistedTimestamp,
  };
}
