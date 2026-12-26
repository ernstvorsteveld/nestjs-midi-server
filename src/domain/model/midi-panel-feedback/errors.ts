import { DomainError } from '../shared/errors';

export class InvalidIndicatorVelocityError extends DomainError {
  public constructor(message: string) {
    super('INVALID_INDICATOR_VELOCITY', message);
  }
}

export class InvalidMidiOutputDeviceFilterError extends DomainError {
  public constructor(message: string) {
    super('INVALID_MIDI_OUTPUT_DEVICE_FILTER', message);
  }
}

export class InvalidSelfEchoSuppressionWindowError extends DomainError {
  public constructor(message: string) {
    super('INVALID_SELF_ECHO_SUPPRESSION_WINDOW', message);
  }
}

export class InvalidLightStateSynchronizationIntervalError extends DomainError {
  public constructor(message: string) {
    super('INVALID_LIGHT_STATE_SYNCHRONIZATION_INTERVAL', message);
  }
}
