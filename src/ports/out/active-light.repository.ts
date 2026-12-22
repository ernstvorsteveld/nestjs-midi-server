import { ActiveLight } from '../../domain/model/active-light.aggregate';

export const ACTIVE_LIGHT_REPOSITORY = Symbol('ACTIVE_LIGHT_REPOSITORY');

/**
 * Outbound Aggregate Root repository for tracking the currently selected ActiveLight.
 */
export interface ActiveLightRepository {
  save(activeLight: ActiveLight): Promise<void>;
  get(): Promise<ActiveLight>;
}
