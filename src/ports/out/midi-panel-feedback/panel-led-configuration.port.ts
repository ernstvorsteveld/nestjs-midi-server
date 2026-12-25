import type { IndicatorVelocity } from '../../../domain/model/midi-panel-feedback/indicator-velocity.vo';
import type { MidiOutputDeviceFilter } from '../../../domain/model/midi-panel-feedback/midi-output-device-filter.vo';
import type { SelfEchoSuppressionWindow } from '../../../domain/model/midi-panel-feedback/self-echo-suppression-window.vo';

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
