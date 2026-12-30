import { MidiInput } from '../../model/light-control/midi-input.vo';
import { ButtonId } from '../../model/shared/button-id.vo';
import { MidiVelocity } from '../../model/shared/midi-velocity.vo';

export type MidiButtonAction =
  | {
      readonly kind: 'PRESS';
      readonly buttonId: ButtonId;
      readonly velocity: MidiVelocity;
    }
  | {
      readonly kind: 'RELEASE';
      readonly buttonId: ButtonId;
    }
  | {
      readonly kind: 'IGNORED';
    };

/**
 * Pure stateless Domain Service evaluating whether a decoded MIDI Input triggers a light toggle.
 */
export class MidiInputTriggerPolicy {
  public classifyInput(input: MidiInput): MidiButtonAction {
    switch (input.kind) {
      case 'NOTE_ON':
        return input.velocity.isTriggering()
          ? {
              kind: 'PRESS',
              buttonId: input.buttonId,
              velocity: input.velocity,
            }
          : {
              kind: 'RELEASE',
              buttonId: input.buttonId,
            };
      case 'NOTE_OFF':
        return {
          kind: 'RELEASE',
          buttonId: input.buttonId,
        };
      case 'UNSUPPORTED':
        return { kind: 'IGNORED' };
      default: {
        const exhaustiveCheck: never = input;
        return exhaustiveCheck;
      }
    }
  }

  public resolveTriggeringButtonId(input: MidiInput): ButtonId | undefined {
    const action = this.classifyInput(input);
    return action.kind === 'PRESS' ? action.buttonId : undefined;
  }
}
