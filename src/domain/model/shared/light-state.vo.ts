export type LightStateValue = 'ON' | 'OFF';

/**
 * Closed immutable Value Object representing the on/off Light State of a Hue Light.
 */
export class LightState {
  public static readonly ON: LightState = new LightState('ON');
  public static readonly OFF: LightState = new LightState('OFF');

  public readonly value: LightStateValue;

  private constructor(value: LightStateValue) {
    this.value = value;
  }

  public static fromBoolean(isOn: boolean): LightState {
    return isOn ? LightState.ON : LightState.OFF;
  }

  public static reconstitute(value: LightStateValue): LightState {
    switch (value) {
      case 'ON':
        return LightState.ON;
      case 'OFF':
        return LightState.OFF;
      default: {
        const exhaustiveCheck: never = value;
        throw new Error(`Invalid LightState value: ${String(exhaustiveCheck)}`);
      }
    }
  }

  public isOn(): boolean {
    return this.value === 'ON';
  }

  public toggle(): LightState {
    return this.isOn() ? LightState.OFF : LightState.ON;
  }

  public equals(other: LightState): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return this.value;
  }
}
