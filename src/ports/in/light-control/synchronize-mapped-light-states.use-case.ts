import { LightId } from '../../../domain/model/shared/light-id.vo';
import { LightStateSynchronizationPhase } from '../../../domain/model/shared/light-state-synchronization-phase.vo';
import { MappedLightStateObservation } from '../../../domain/model/shared/mapped-light-state-observation.vo';

export const SYNCHRONIZE_MAPPED_LIGHT_STATES_USE_CASE = Symbol(
  'SYNCHRONIZE_MAPPED_LIGHT_STATES_USE_CASE',
);

export interface SynchronizeMappedLightStatesRequest {
  readonly phase: LightStateSynchronizationPhase;
}

export type SynchronizeMappedLightStatesResult =
  | {
      readonly outcome: 'COMPLETED';
      readonly phase: LightStateSynchronizationPhase;
      readonly synchronizedObservations: ReadonlyArray<MappedLightStateObservation>;
      readonly failedLightIds: ReadonlyArray<LightId>;
      readonly activeLightId: LightId | undefined;
    }
  | {
      readonly outcome: 'SKIPPED_IN_PROGRESS';
      readonly phase: LightStateSynchronizationPhase;
    };

/**
 * Inbound port for synchronizing current Hue Bridge Light States for all actively mapped Hue Lights,
 * updating Active Light tracking, and publishing MappedLightStatesSynchronizedEvent for non-stale observations.
 */
export interface SynchronizeMappedLightStatesUseCase {
  execute(
    request: SynchronizeMappedLightStatesRequest,
  ): Promise<SynchronizeMappedLightStatesResult>;
}
