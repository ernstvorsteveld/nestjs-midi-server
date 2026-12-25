import {
  type MidiInput,
  NoteOffMessage,
  NoteOnMessage,
  UnsupportedMidiMessage,
} from '../../../domain/model/light-control/midi-input.vo';
import { ButtonId } from '../../../domain/model/shared/button-id.vo';
import { MidiVelocity } from '../../../domain/model/shared/midi-velocity.vo';

const NOTE_OFF_STATUS_HIGH_NIBBLE = 0x80;
const NOTE_ON_STATUS_HIGH_NIBBLE = 0x90;
const MIN_STATUS_BYTE = 0x80;
const MAX_STATUS_BYTE = 0xff;
const MIN_DATA_BYTE = 0;
const MAX_DATA_BYTE = 127;

/**
 * Anti-corruption layer translating raw MIDI byte tuples into immutable domain MidiInput Value Objects.
 */
export class MidiMessageDecoder {
  public decode(rawBytes: readonly number[]): MidiInput {
    if (!Array.isArray(rawBytes) || rawBytes.length !== 3) {
      return UnsupportedMidiMessage.create();
    }

    const [status, data1, data2] = rawBytes;
    if (
      !this.isValidStatusByte(status) ||
      !this.isValidDataByte(data1) ||
      !this.isValidDataByte(data2)
    ) {
      return UnsupportedMidiMessage.create();
    }

    const commandNibble = status & 0xf0;
    if (commandNibble === NOTE_ON_STATUS_HIGH_NIBBLE) {
      return NoteOnMessage.create(
        ButtonId.create(data1),
        MidiVelocity.create(data2),
      );
    }

    if (commandNibble === NOTE_OFF_STATUS_HIGH_NIBBLE) {
      return NoteOffMessage.create(
        ButtonId.create(data1),
        MidiVelocity.create(data2),
      );
    }

    return UnsupportedMidiMessage.create();
  }

  private isValidStatusByte(value: number): boolean {
    return (
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= MIN_STATUS_BYTE &&
      value <= MAX_STATUS_BYTE
    );
  }

  private isValidDataByte(value: number): boolean {
    return (
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= MIN_DATA_BYTE &&
      value <= MAX_DATA_BYTE
    );
  }
}
