import type { CommandId } from '../../domain/model/shared/command-id.vo';
import type { CommandKind } from '../../domain/model/shared/command-kind.vo';
import { CommandStoredEvent } from '../../domain/model/shared/command-stored.event';
import { PageRequest } from '../../domain/model/shared/page-request.vo';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';
import type { PendingCommandRepository } from '../../ports/out/shared/pending-command-repository.port';

export interface PendingReplayableCommand {
  readonly commandId: CommandId;
}

export interface ReplayAllPendingCommandsParams<
  TCommand extends PendingReplayableCommand,
> {
  readonly repository: PendingCommandRepository<TCommand>;
  readonly commandKind: CommandKind;
  readonly domainEventPublisher: DomainEventPublisher;
  readonly clockPort: ClockPort;
}

/**
 * Snapshots all PENDING commands across bounded pages before publishing CommandStoredEvent
 * for each command so concurrent async status transitions cannot shift pagination offsets.
 */
export async function replayAllPendingCommands<
  TCommand extends PendingReplayableCommand,
>(
  params: ReplayAllPendingCommandsParams<TCommand>,
): Promise<ReadonlyArray<CommandId>> {
  const pendingSnapshot: TCommand[] = [];
  let pageNumber = PageRequest.DEFAULT_PAGE_NUMBER;

  while (true) {
    const page = await params.repository.findPending(
      PageRequest.create(pageNumber, PageRequest.MAX_PAGE_SIZE),
    );
    pendingSnapshot.push(...page);
    if (page.length < PageRequest.MAX_PAGE_SIZE) {
      break;
    }
    pageNumber += 1;
  }

  for (const command of pendingSnapshot) {
    await params.domainEventPublisher.publish(
      CommandStoredEvent.create(
        command.commandId,
        params.commandKind,
        params.clockPort.now(),
      ),
    );
  }

  return Object.freeze(pendingSnapshot.map((command) => command.commandId));
}
