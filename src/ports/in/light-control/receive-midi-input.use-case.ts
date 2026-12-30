import { IntensityDirection } from '../../../domain/model/light-control/intensity-direction.vo';
import { MidiInput } from '../../../domain/model/light-control/midi-input.vo';
import { ButtonId } from '../../../domain/model/shared/button-id.vo';
import { CommandId } from '../../../domain/model/shared/command-id.vo';
import { CommandKind } from '../../../domain/model/shared/command-kind.vo';
import { LightId } from '../../../domain/model/shared/light-id.vo';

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
      readonly outcome: 'HOLD_PRESS_STARTED';
      readonly buttonId: ButtonId;
      readonly lightId: LightId;
    }
  | {
      readonly outcome: 'IGNORED_DUPLICATE_PRESS';
      readonly buttonId: ButtonId;
    }
  | {
      readonly outcome: 'HOLD_RAMP_STOPPED';
      readonly buttonId: ButtonId;
      readonly lightId: LightId;
    }
  | {
      readonly outcome: 'HOLD_RAMP_STOP_FAILED';
      readonly buttonId: ButtonId;
      readonly lightId: LightId;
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
