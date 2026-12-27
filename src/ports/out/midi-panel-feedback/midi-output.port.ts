import type { MidiOutputDeviceFilter } from '../../../domain/model/midi-panel-feedback/midi-output-device-filter.vo';
import type { NoteOnIndicatorSignal } from '../../../domain/model/midi-panel-feedback/note-on-indicator-signal.vo';

/**
 * Outbound port for selecting connected Target MIDI Output Devices and delivering
 * Note On Indicator Signals to them.
 */
export interface MidiOutputPort {
  connectTargetDevices(
    targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined,
  ): Promise<void>;
  hasConnectedTargetDevices(): boolean;
  sendNoteOnIndicator(signal: NoteOnIndicatorSignal): Promise<void>;
  sendNoteOnIndicators(
    signals: ReadonlyArray<NoteOnIndicatorSignal>,
  ): Promise<void>;
}
