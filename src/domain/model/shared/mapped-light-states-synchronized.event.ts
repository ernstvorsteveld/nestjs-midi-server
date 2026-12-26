import type { DomainEvent } from './domain-event';
import { LightStateSynchronizationPhase } from './light-state-synchronization-phase.vo';
import { MappedLightStateObservation } from './mapped-light-state-observation.vo';

function copyValidDate(value: Date): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new RangeError('occurredAt must be a valid Date');
  }
  return new Date(value.getTime());
}

/**
 * Past-tense shared integration Domain Event emitted after a Light State Synchronization cycle
 * observes one or more mapped Hue Lights, deterministically ordered by buttonId ascending.
 */
export class MappedLightStatesSynchronizedEvent implements DomainEvent {
  public readonly eventType = 'MAPPED_LIGHT_STATES_SYNCHRONIZED' as const;
  public readonly phase: LightStateSynchronizationPhase;
  private readonly _observations: ReadonlyArray<MappedLightStateObservation>;
  private readonly _occurredAt: Date;

  private constructor(
    phase: LightStateSynchronizationPhase,
    observations: ReadonlyArray<MappedLightStateObservation>,
    occurredAt: Date,
  ) {
    this.phase = phase;
    this._observations = observations;
    this._occurredAt = occurredAt;
  }

  public static create(
    phase: LightStateSynchronizationPhase,
    observations: ReadonlyArray<MappedLightStateObservation>,
    occurredAt: Date,
  ): MappedLightStatesSynchronizedEvent {
    const sortedObservations = Object.freeze(
      [...observations].sort(
        (left, right) => left.buttonId.value - right.buttonId.value,
      ),
    );
    return new MappedLightStatesSynchronizedEvent(
      phase,
      sortedObservations,
      copyValidDate(occurredAt),
    );
  }

  public get observations(): ReadonlyArray<MappedLightStateObservation> {
    return Object.freeze([...this._observations]);
  }

  public get occurredAt(): Date {
    return new Date(this._occurredAt.getTime());
  }
}
