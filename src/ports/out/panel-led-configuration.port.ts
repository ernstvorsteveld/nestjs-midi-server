import type { IndicatorVelocity } from '../../domain/model/indicator-velocity.vo';
import type { MidiOutputDeviceFilter } from '../../domain/model/midi-output-device-filter.vo';
import type { SelfEchoSuppressionWindow } from '../../domain/model/self-echo-suppression-window.vo';

export const PANEL_LED_CONFIGURATION_PORT = Symbol(
  'PANEL_LED_CONFIGURATION_PORT',
);

export interface PanelLedConfigurationSettings {
  readonly ledOnVelocity: IndicatorVelocity;
  readonly ledOffVelocity: IndicatorVelocity;
  readonly targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined;
  readonly selfEchoSuppressionWindow: SelfEchoSuppressionWindow;
}

/**
 * Outbound port for loading configured LED On Velocity, LED Off Velocity, optional
 * Target MIDI Output Device name filter, and Self-Echo Suppression Window at startup.
 */
export interface PanelLedConfigurationPort {
  loadPanelLedConfiguration(): Promise<PanelLedConfigurationSettings>;
}
