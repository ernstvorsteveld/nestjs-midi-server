import { IndicatorVelocity } from './indicator-velocity.vo';
import { LightState } from '../shared/light-state.vo';
import type { MidiOutputDeviceFilter } from './midi-output-device-filter.vo';
import { SelfEchoSuppressionWindow } from './self-echo-suppression-window.vo';

/**
 * Aggregate Root owning the startup Panel LED Configuration (LED On Velocity, LED Off Velocity,
 * optional Target MIDI Output Device name filter, and Self-Echo Suppression Window)
 * and resolving the Indicator Velocity for a Hue Light's Light State.
 */
export class PanelLedConfiguration {
  private readonly _ledOnVelocity: IndicatorVelocity;
  private readonly _ledOffVelocity: IndicatorVelocity;
  private readonly _targetOutputDeviceFilter:
    | MidiOutputDeviceFilter
    | undefined;
  private readonly _selfEchoSuppressionWindow: SelfEchoSuppressionWindow;

  private constructor(
    ledOnVelocity: IndicatorVelocity,
    ledOffVelocity: IndicatorVelocity,
    targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined,
    selfEchoSuppressionWindow: SelfEchoSuppressionWindow,
  ) {
    this._ledOnVelocity = ledOnVelocity;
    this._ledOffVelocity = ledOffVelocity;
    this._targetOutputDeviceFilter = targetOutputDeviceFilter;
    this._selfEchoSuppressionWindow = selfEchoSuppressionWindow;
  }

  public static create(
    ledOnVelocity: IndicatorVelocity,
    ledOffVelocity: IndicatorVelocity,
    targetOutputDeviceFilter?: MidiOutputDeviceFilter,
    selfEchoSuppressionWindow: SelfEchoSuppressionWindow = SelfEchoSuppressionWindow.defaultWindow(),
  ): PanelLedConfiguration {
    return new PanelLedConfiguration(
      ledOnVelocity,
      ledOffVelocity,
      targetOutputDeviceFilter,
      selfEchoSuppressionWindow,
    );
  }

  public static reconstitute(
    ledOnVelocity: IndicatorVelocity,
    ledOffVelocity: IndicatorVelocity,
    targetOutputDeviceFilter?: MidiOutputDeviceFilter,
    selfEchoSuppressionWindow: SelfEchoSuppressionWindow = SelfEchoSuppressionWindow.defaultWindow(),
  ): PanelLedConfiguration {
    return new PanelLedConfiguration(
      ledOnVelocity,
      ledOffVelocity,
      targetOutputDeviceFilter,
      selfEchoSuppressionWindow,
    );
  }

  public static defaultConfiguration(): PanelLedConfiguration {
    return PanelLedConfiguration.create(
      IndicatorVelocity.DEFAULT_ON,
      IndicatorVelocity.DEFAULT_OFF,
      undefined,
      SelfEchoSuppressionWindow.defaultWindow(),
    );
  }

  public get ledOnVelocity(): IndicatorVelocity {
    return this._ledOnVelocity;
  }

  public get ledOffVelocity(): IndicatorVelocity {
    return this._ledOffVelocity;
  }

  public get targetOutputDeviceFilter(): MidiOutputDeviceFilter | undefined {
    return this._targetOutputDeviceFilter;
  }

  public get selfEchoSuppressionWindow(): SelfEchoSuppressionWindow {
    return this._selfEchoSuppressionWindow;
  }

  public resolveVelocityForLightState(
    lightState: LightState,
  ): IndicatorVelocity {
    switch (lightState.value) {
      case 'ON':
        return this._ledOnVelocity;
      case 'OFF':
        return this._ledOffVelocity;
      default: {
        const exhaustiveCheck: never = lightState.value;
        throw new Error(
          `Unsupported LightState value: ${String(exhaustiveCheck)}`,
        );
      }
    }
  }

  public equals(other: PanelLedConfiguration): boolean {
    const filtersEqual =
      this._targetOutputDeviceFilter === undefined
        ? other._targetOutputDeviceFilter === undefined
        : other._targetOutputDeviceFilter !== undefined &&
          this._targetOutputDeviceFilter.equals(
            other._targetOutputDeviceFilter,
          );

    return (
      this._ledOnVelocity.equals(other._ledOnVelocity) &&
      this._ledOffVelocity.equals(other._ledOffVelocity) &&
      filtersEqual &&
      this._selfEchoSuppressionWindow.equals(other._selfEchoSuppressionWindow)
    );
  }
}
