import { ActiveLight } from '../../../domain/model/light-control/active-light.aggregate';
import type { ActiveLightRepository } from '../../../ports/out/light-control/active-light.repository';

/**
 * Per-instance in-memory Aggregate Root repository for tracking the currently selected ActiveLight.
 */
export class InMemoryActiveLightRepository implements ActiveLightRepository {
  private activeLight: ActiveLight = ActiveLight.none();

  public save(activeLight: ActiveLight): Promise<void> {
    this.activeLight = ActiveLight.reconstitute(
      activeLight.lightId,
      activeLight.selectedAt,
    );
    return Promise.resolve();
  }

  public get(): Promise<ActiveLight> {
    return Promise.resolve(
      ActiveLight.reconstitute(
        this.activeLight.lightId,
        this.activeLight.selectedAt,
      ),
    );
  }
}
