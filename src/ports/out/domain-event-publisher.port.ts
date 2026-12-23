import { DomainEvent } from '../../domain/model/domain-event';

export const DOMAIN_EVENT_PUBLISHER = Symbol('DOMAIN_EVENT_PUBLISHER');

/**
 * Outbound port for publishing command-pipeline and business Domain Events asynchronously.
 */
export interface DomainEventPublisher {
  publish(event: DomainEvent): Promise<void>;
}
