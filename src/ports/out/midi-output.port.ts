import type { MidiOutputDeviceFilter } from '../../domain/model/midi-output-device-filter.vo';
import type { NoteOnIndicatorSignal } from '../../domain/model/note-on-indicator-signal.vo';

export const MIDI_OUTPUT_PORT = Symbol('MIDI_OUTPUT_PORT');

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
}
