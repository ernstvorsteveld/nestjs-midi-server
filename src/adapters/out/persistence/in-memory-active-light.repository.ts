import { ActiveLight } from '../../../domain/model/light-control/active-light.aggregate';
import type { ActiveLightRepository } from '../../../ports/out/light-control/active-light.repository';

/**
 * Per-instance in-memory Aggregate Root repository for tracking the currently selected ActiveLight
 * with serialized atomic read-modify-write updates.
 */
export class InMemoryActiveLightRepository implements ActiveLightRepository {
  private activeLight: ActiveLight = ActiveLight.none();
  private mutationQueue: Promise<void> = Promise.resolve();

  public save(activeLight: ActiveLight): Promise<void> {
    const snapshot = this.clone(activeLight);
    const run = (): void => {
      this.activeLight = snapshot;
    };
    const next = this.mutationQueue.then(run, run);
    this.mutationQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  public get(): Promise<ActiveLight> {
    return this.mutationQueue.then(() => this.clone(this.activeLight));
  }

  public update<T>(mutator: (activeLight: ActiveLight) => T): Promise<T> {
    const run = (): T => {
      const workingCopy = this.clone(this.activeLight);
      const result = mutator(workingCopy);
      this.activeLight = this.clone(workingCopy);
      return result;
    };
    const next = this.mutationQueue.then(run, run);
    this.mutationQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private clone(activeLight: ActiveLight): ActiveLight {
    return ActiveLight.reconstitute(
      activeLight.lightId,
      activeLight.selectedAt,
      activeLight.lastKnownLightStates,
      activeLight.lightToggleRevisions,
    );
  }
}
