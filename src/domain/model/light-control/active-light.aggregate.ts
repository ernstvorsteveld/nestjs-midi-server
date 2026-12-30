import { LightId } from '../shared/light-id.vo';
import { LightState } from '../shared/light-state.vo';
import { LightStateSynchronizationPhase } from '../shared/light-state-synchronization-phase.vo';
import { MappedLightStateObservation } from '../shared/mapped-light-state-observation.vo';
import { InvalidActiveLightError } from './errors';

function copyValidDate(value: Date, fieldName: string): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new InvalidActiveLightError(`${fieldName} must be a valid Date`);
  }
  return new Date(value.getTime());
}

function copyLastKnownLightStates(
  states?: ReadonlyMap<string, LightState>,
): Map<string, LightState> {
  const copy = new Map<string, LightState>();
  if (states !== undefined) {
    for (const [lightId, lightState] of states) {
      copy.set(lightId, lightState);
    }
  }
  return copy;
}

function copyLightToggleRevisions(
  revisions?: ReadonlyMap<string, number>,
): Map<string, number> {
  const copy = new Map<string, number>();
  if (revisions !== undefined) {
    for (const [lightId, revision] of revisions) {
      if (
        typeof revision !== 'number' ||
        !Number.isSafeInteger(revision) ||
        revision < 0
      ) {
        throw new InvalidActiveLightError(
          `lightToggleRevisions value for '${lightId}' must be a non-negative safe integer`,
        );
      }
      copy.set(lightId, revision);
    }
  }
  return copy;
}

/**
 * Aggregate Root tracking the single most recently turned-on Hue Light solely by typed LightId,
 * alongside last-known Light States and monotonic per-light toggle revisions across toggle and sync flows.
 */
export class ActiveLight {
  private _lightId: LightId | undefined;
  private _selectedAt: Date | undefined;
  private readonly _lastKnownLightStates: Map<string, LightState>;
  private readonly _lightToggleRevisions: Map<string, number>;

  private constructor(
    lightId: LightId | undefined,
    selectedAt: Date | undefined,
    lastKnownLightStates: Map<string, LightState>,
    lightToggleRevisions: Map<string, number>,
  ) {
    this._lightId = lightId;
    this._selectedAt = selectedAt;
    this._lastKnownLightStates = lastKnownLightStates;
    this._lightToggleRevisions = lightToggleRevisions;
  }

  public static none(): ActiveLight {
    return new ActiveLight(undefined, undefined, new Map(), new Map());
  }

  public static reconstitute(
    lightId: LightId | undefined,
    selectedAt: Date | undefined,
    lastKnownLightStates?: ReadonlyMap<string, LightState>,
    lightToggleRevisions?: ReadonlyMap<string, number>,
  ): ActiveLight {
    if ((lightId === undefined) !== (selectedAt === undefined)) {
      throw new InvalidActiveLightError(
        'ActiveLight lightId and selectedAt must either both be defined or both be undefined',
      );
    }
    const copiedStates = copyLastKnownLightStates(lastKnownLightStates);
    const copiedRevisions = copyLightToggleRevisions(lightToggleRevisions);
    if (lightId === undefined || selectedAt === undefined) {
      return new ActiveLight(
        undefined,
        undefined,
        copiedStates,
        copiedRevisions,
      );
    }
    return new ActiveLight(
      lightId,
      copyValidDate(selectedAt, 'selectedAt'),
      copiedStates,
      copiedRevisions,
    );
  }

  public get lightId(): LightId | undefined {
    return this._lightId;
  }

  public get selectedAt(): Date | undefined {
    return this._selectedAt !== undefined
      ? new Date(this._selectedAt.getTime())
      : undefined;
  }

  public get lastKnownLightStates(): ReadonlyMap<string, LightState> {
    return new Map(this._lastKnownLightStates);
  }

  public get lightToggleRevisions(): ReadonlyMap<string, number> {
    return new Map(this._lightToggleRevisions);
  }

  public hasSelection(): boolean {
    return this._lightId !== undefined;
  }

  public recordLightToggled(
    lightId: LightId,
    previousState: LightState,
    newState: LightState,
    occurredAt: Date,
  ): void {
    const copiedOccurredAt = copyValidDate(occurredAt, 'occurredAt');
    const key = lightId.value;
    this._lightToggleRevisions.set(
      key,
      (this._lightToggleRevisions.get(key) ?? 0) + 1,
    );
    this._lastKnownLightStates.set(key, newState);
    if (!previousState.isOn() && newState.isOn()) {
      this._lightId = lightId;
      this._selectedAt = copiedOccurredAt;
    }
  }

  public recordHoldToDimTurnOn(lightId: LightId, occurredAt: Date): void {
    const copiedOccurredAt = copyValidDate(occurredAt, 'occurredAt');
    const key = lightId.value;
    this._lightToggleRevisions.set(
      key,
      (this._lightToggleRevisions.get(key) ?? 0) + 1,
    );
    this._lastKnownLightStates.set(key, LightState.ON);
    this._lightId = lightId;
    this._selectedAt = copiedOccurredAt;
  }

  public recordSynchronizedLightStates(
    observations: ReadonlyArray<MappedLightStateObservation>,
    phase: LightStateSynchronizationPhase,
    occurredAt: Date,
    preQueryToggleRevisions?: ReadonlyMap<string, number>,
  ): ReadonlyArray<MappedLightStateObservation> {
    const copiedOccurredAt = copyValidDate(occurredAt, 'occurredAt');
    const acceptedObservations: MappedLightStateObservation[] = [];

    for (const observation of observations) {
      if (preQueryToggleRevisions !== undefined) {
        const key = observation.lightId.value;
        const currentRevision = this._lightToggleRevisions.get(key) ?? 0;
        const snapshotRevision = preQueryToggleRevisions.get(key) ?? 0;
        if (currentRevision !== snapshotRevision) {
          continue;
        }
      }
      acceptedObservations.push(observation);
    }

    const previousStates = new Map(this._lastKnownLightStates);
    for (const observation of acceptedObservations) {
      this._lastKnownLightStates.set(
        observation.lightId.value,
        observation.lightState,
      );
    }

    switch (phase) {
      case LightStateSynchronizationPhase.INITIAL:
        break;
      case LightStateSynchronizationPhase.PERIODIC: {
        let bestCandidate: MappedLightStateObservation | undefined;
        for (const observation of acceptedObservations) {
          const previousState = previousStates.get(observation.lightId.value);
          if (
            previousState !== undefined &&
            !previousState.isOn() &&
            observation.lightState.isOn()
          ) {
            if (
              bestCandidate === undefined ||
              observation.buttonId.value < bestCandidate.buttonId.value
            ) {
              bestCandidate = observation;
            }
          }
        }
        if (bestCandidate !== undefined) {
          this._lightId = bestCandidate.lightId;
          this._selectedAt = copiedOccurredAt;
        }
        break;
      }
      default: {
        const exhaustiveCheck: never = phase;
        throw new InvalidActiveLightError(
          `Unsupported LightStateSynchronizationPhase: ${String(exhaustiveCheck)}`,
        );
      }
    }

    return Object.freeze([...acceptedObservations]);
  }

  public equals(other: ActiveLight): boolean {
    if ((this._lightId === undefined) !== (other._lightId === undefined)) {
      return false;
    }
    if (this._lightId !== undefined && other._lightId !== undefined) {
      if (
        !this._lightId.equals(other._lightId) ||
        this._selectedAt?.getTime() !== other._selectedAt?.getTime()
      ) {
        return false;
      }
    }
    if (this._lastKnownLightStates.size !== other._lastKnownLightStates.size) {
      return false;
    }
    for (const [key, state] of this._lastKnownLightStates) {
      const otherState = other._lastKnownLightStates.get(key);
      if (otherState === undefined || !state.equals(otherState)) {
        return false;
      }
    }
    if (this._lightToggleRevisions.size !== other._lightToggleRevisions.size) {
      return false;
    }
    for (const [key, revision] of this._lightToggleRevisions) {
      if (other._lightToggleRevisions.get(key) !== revision) {
        return false;
      }
    }
    return true;
  }
}
