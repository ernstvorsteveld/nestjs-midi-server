import { MidiInput } from '../../model/light-control/midi-input.vo';
import { ButtonId } from '../../model/shared/button-id.vo';

/**
 * Pure stateless Domain Service evaluating whether a decoded MIDI Input triggers a light toggle.
 */
export class MidiInputTriggerPolicy {
  public resolveTriggeringButtonId(input: MidiInput): ButtonId | undefined {
    switch (input.kind) {
      case 'NOTE_ON':
        return input.velocity.isTriggering() ? input.buttonId : undefined;
      case 'NOTE_OFF':
        return undefined;
      case 'UNSUPPORTED':
        return undefined;
      default: {
        const exhaustiveCheck: never = input;
        return exhaustiveCheck;
      }
    }
  }
}
