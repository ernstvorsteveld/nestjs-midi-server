/**
 * Base class for all typed domain invariant and rule violations.
 */
export abstract class DomainError extends Error {
  public readonly errorCode: string;

  protected constructor(errorCode: string, message: string) {
    super(message);
    this.errorCode = errorCode;
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class InvalidButtonIdError extends DomainError {
  public constructor(message: string) {
    super('INVALID_BUTTON_IDENTIFIER', message);
  }
}

export class InvalidLightIdError extends DomainError {
  public constructor(message: string) {
    super('INVALID_LIGHT_ID', message);
  }
}

export class InvalidMidiVelocityError extends DomainError {
  public constructor(message: string) {
    super('INVALID_MIDI_VELOCITY', message);
  }
}

export class InvalidCommandIdError extends DomainError {
  public constructor(message: string) {
    super('INVALID_COMMAND_ID', message);
  }
}

export class InvalidFailureReasonError extends DomainError {
  public constructor(message: string) {
    super('INVALID_FAILURE_REASON', message);
  }
}

export class InvalidPageRequestError extends DomainError {
  public constructor(message: string) {
    super('INVALID_PAGE_REQUEST', message);
  }
}

export class InvalidCommandStateTransitionError extends DomainError {
  public constructor(message: string) {
    super('INVALID_COMMAND_STATE_TRANSITION', message);
  }
}
