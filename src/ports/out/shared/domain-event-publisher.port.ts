import type { DomainEvent } from '../../../domain/model/shared/domain-event';

/**
 * Outbound port for publishing command-pipeline and business Domain Events asynchronously.
 */
export interface DomainEventPublisher {
  publish(event: DomainEvent): Promise<void>;
}
