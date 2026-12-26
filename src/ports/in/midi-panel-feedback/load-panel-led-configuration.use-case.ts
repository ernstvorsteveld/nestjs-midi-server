import type { IndicatorVelocity } from '../../../domain/model/midi-panel-feedback/indicator-velocity.vo';
import type { LightStateSynchronizationInterval } from '../../../domain/model/midi-panel-feedback/light-state-synchronization-interval.vo';
import type { MidiOutputDeviceFilter } from '../../../domain/model/midi-panel-feedback/midi-output-device-filter.vo';
import type { SelfEchoSuppressionWindow } from '../../../domain/model/midi-panel-feedback/self-echo-suppression-window.vo';

export const LOAD_PANEL_LED_CONFIGURATION_USE_CASE = Symbol(
  'LOAD_PANEL_LED_CONFIGURATION_USE_CASE',
);

export interface LoadedPanelLedConfiguration {
  readonly ledOnVelocity: IndicatorVelocity;
  readonly ledOffVelocity: IndicatorVelocity;
  readonly targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined;
  readonly selfEchoSuppressionWindow: SelfEchoSuppressionWindow;
  readonly lightStateSynchronizationInterval: LightStateSynchronizationInterval;
}

/**
 * Inbound port for loading and persisting the Panel LED Configuration at startup.
 */
export interface LoadPanelLedConfigurationUseCase {
  execute(): Promise<LoadedPanelLedConfiguration>;
}
