import { LightId } from '../shared/light-id.vo';
import { LightState } from '../shared/light-state.vo';
import { InvalidActiveLightError } from './errors';

function copyValidDate(value: Date, fieldName: string): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new InvalidActiveLightError(`${fieldName} must be a valid Date`);
  }
  return new Date(value.getTime());
}

/**
 * Aggregate Root tracking the single most recently turned-on Hue Light solely by typed LightId.
 */
export class ActiveLight {
  private _lightId: LightId | undefined;
  private _selectedAt: Date | undefined;

  private constructor(
    lightId: LightId | undefined,
    selectedAt: Date | undefined,
  ) {
    this._lightId = lightId;
    this._selectedAt = selectedAt;
  }

  public static none(): ActiveLight {
    return new ActiveLight(undefined, undefined);
  }

  public static reconstitute(
    lightId: LightId | undefined,
    selectedAt: Date | undefined,
  ): ActiveLight {
    if ((lightId === undefined) !== (selectedAt === undefined)) {
      throw new InvalidActiveLightError(
        'ActiveLight lightId and selectedAt must either both be defined or both be undefined',
      );
    }
    if (lightId === undefined || selectedAt === undefined) {
      return ActiveLight.none();
    }
    return new ActiveLight(lightId, copyValidDate(selectedAt, 'selectedAt'));
  }

  public get lightId(): LightId | undefined {
    return this._lightId;
  }

  public get selectedAt(): Date | undefined {
    return this._selectedAt !== undefined
      ? new Date(this._selectedAt.getTime())
      : undefined;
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
    if (!previousState.isOn() && newState.isOn()) {
      this._lightId = lightId;
      this._selectedAt = copiedOccurredAt;
    }
  }

  public equals(other: ActiveLight): boolean {
    if (this._lightId === undefined && other._lightId === undefined) {
      return true;
    }
    if (this._lightId === undefined || other._lightId === undefined) {
      return false;
    }
    return (
      this._lightId.equals(other._lightId) &&
      this._selectedAt?.getTime() === other._selectedAt?.getTime()
    );
  }
}
