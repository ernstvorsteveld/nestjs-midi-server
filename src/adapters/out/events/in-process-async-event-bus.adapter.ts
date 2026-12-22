import { EventEmitter } from 'node:events';
import { CommandStoredEvent } from '../../../domain/model/command-stored.event';
import type { DomainEvent } from '../../../domain/model/domain-event';
import type { DomainEventPublisher } from '../../../ports/out/domain-event-publisher.port';

export type CommandStoredEventHandler = (
  event: CommandStoredEvent,
) => Promise<void> | void;

/**
 * In-process asynchronous event bus backed by Node EventEmitter + setImmediate.
 */
export class InProcessAsyncEventBusAdapter implements DomainEventPublisher {
  private readonly emitter = new EventEmitter();

  public publish(event: DomainEvent): Promise<void> {
    setImmediate(() => {
      this.emitter.emit(event.eventType, event);
    });
    return Promise.resolve();
  }

  public subscribeToCommandStored(handler: CommandStoredEventHandler): void {
    this.emitter.on('COMMAND_STORED', (event: CommandStoredEvent) => {
      void Promise.resolve()
        .then(() => handler(event))
        .catch((error: unknown) => {
          const detail = error instanceof Error ? error.message : String(error);
          console.error(
            `[InProcessAsyncEventBusAdapter] Unhandled error handling CommandStoredEvent for CommandId=${event.commandId.value} (commandKind=${event.commandKind}): ${detail}`,
          );
        });
    });
  }
}
