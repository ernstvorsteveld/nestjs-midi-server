import { EventEmitter } from 'node:events';
import { CommandId } from '../../../domain/model/shared/command-id.vo';
import type { DomainEvent } from '../../../domain/model/shared/domain-event';
import type { DomainEventPublisher } from '../../../ports/out/shared/domain-event-publisher.port';
import type { LoggerPort } from '../../../ports/out/shared/logger.port';

export type DomainEventHandler<TEvent extends DomainEvent = DomainEvent> = (
  event: TEvent,
) => Promise<void> | void;

/**
 * Generic, event-type-keyed in-process asynchronous event bus backed by Node EventEmitter
 * with a single setImmediate async dispatch boundary in publish(event).
 */
export class InProcessAsyncEventBusAdapter implements DomainEventPublisher {
  private readonly emitter = new EventEmitter();

  public constructor(private readonly logger: LoggerPort) {}

  public publish(event: DomainEvent): Promise<void> {
    setImmediate(() => {
      this.emitter.emit(event.eventType, event);
    });
    return Promise.resolve();
  }

  public subscribe<TEvent extends DomainEvent>(
    eventType: TEvent['eventType'],
    handler: DomainEventHandler<TEvent>,
  ): void {
    this.emitter.on(eventType, (event: TEvent) => {
      void Promise.resolve()
        .then(() => handler(event))
        .catch((error: unknown) => {
          const detail = error instanceof Error ? error.message : String(error);
          const commandIdSuffix =
            'commandId' in event && event.commandId instanceof CommandId
              ? ` for CommandId=${event.commandId.value}`
              : '';
          this.logger.error(
            `[InProcessAsyncEventBusAdapter] Unhandled error handling ${event.eventType}${commandIdSuffix}: ${detail}`,
          );
        });
    });
  }
}
