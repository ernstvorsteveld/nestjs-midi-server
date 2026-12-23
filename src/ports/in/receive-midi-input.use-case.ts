import { ButtonId } from '../../domain/model/button-id.vo';
import { CommandId } from '../../domain/model/command-id.vo';
import { CommandKind } from '../../domain/model/command-kind.vo';
import { IntensityDirection } from '../../domain/model/intensity-direction.vo';
import { LightId } from '../../domain/model/light-id.vo';
import { MidiInput } from '../../domain/model/midi-input.vo';

export const RECEIVE_MIDI_INPUT_USE_CASE = Symbol(
  'RECEIVE_MIDI_INPUT_USE_CASE',
);

export type MidiInputHandlingResult =
  | {
      readonly outcome: 'ACCEPTED';
      readonly commandKind: CommandKind;
      readonly commandId: CommandId;
      readonly timestamp: Date;
    }
  | {
      readonly outcome: 'IGNORED_NON_TRIGGERING';
    }
  | {
      readonly outcome: 'IGNORED_SELF_ECHO';
      readonly buttonId: ButtonId;
    }
  | {
      readonly outcome: 'IGNORED_UNMAPPED';
      readonly buttonId: ButtonId;
    }
  | {
      readonly outcome: 'IGNORED_NO_ACTIVE_LIGHT';
      readonly buttonId: ButtonId;
      readonly direction: IntensityDirection;
    }
  | {
      readonly outcome: 'IGNORED_NON_DIMMABLE_ACTIVE_LIGHT';
      readonly buttonId: ButtonId;
      readonly direction: IntensityDirection;
      readonly activeLightId: LightId;
    };

/**
 * Inbound port for handling decoded MIDI controller inputs and initiating Toggle Light or Adjust Light Intensity Commands.
 */
export interface ReceiveMidiInputUseCase {
  execute(input: MidiInput): Promise<MidiInputHandlingResult>;
}
