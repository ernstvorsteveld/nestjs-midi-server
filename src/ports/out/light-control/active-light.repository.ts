import { ActiveLight } from '../../../domain/model/light-control/active-light.aggregate';

/**
 * Outbound Aggregate Root repository for tracking the currently selected ActiveLight.
 */
export interface ActiveLightRepository {
  save(activeLight: ActiveLight): Promise<void>;
  get(): Promise<ActiveLight>;
  update<T>(mutator: (activeLight: ActiveLight) => T): Promise<T>;
}
