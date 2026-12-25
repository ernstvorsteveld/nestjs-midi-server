/**
 * Open structural base interface implemented by every command-pipeline and business Domain Event.
 */
export interface DomainEvent {
  readonly eventType: string;
  readonly occurredAt: Date;
}
