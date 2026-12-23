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

export class ButtonMappingNotFoundError extends DomainError {
  public constructor(message: string) {
    super('BUTTON_MAPPING_NOT_FOUND', message);
  }
}

export class InvalidLightIdError extends DomainError {
  public constructor(message: string) {
    super('INVALID_LIGHT_ID', message);
  }
}

export class InvalidLightNameError extends DomainError {
  public constructor(message: string) {
    super('INVALID_LIGHT_NAME', message);
  }
}

export class LightNotFoundError extends DomainError {
  public constructor(message: string) {
    super('LIGHT_NOT_FOUND', message);
  }
}

export class InvalidLightCatalogError extends DomainError {
  public constructor(message: string) {
    super('INVALID_LIGHT_CATALOG', message);
  }
}

export class InvalidCommandIdError extends DomainError {
  public constructor(message: string) {
    super('INVALID_COMMAND_ID', message);
  }
}

export class InvalidMidiVelocityError extends DomainError {
  public constructor(message: string) {
    super('INVALID_MIDI_VELOCITY', message);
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

export class InvalidLightIntensityError extends DomainError {
  public constructor(message: string) {
    super('INVALID_LIGHT_INTENSITY', message);
  }
}

export class InvalidMinimumDimLevelError extends DomainError {
  public constructor(message: string) {
    super('INVALID_MINIMUM_DIM_LEVEL', message);
  }
}

export class InvalidIntensityStepError extends DomainError {
  public constructor(message: string) {
    super('INVALID_INTENSITY_STEP', message);
  }
}

export class InvalidIntensityDirectionError extends DomainError {
  public constructor(message: string) {
    super('INVALID_INTENSITY_DIRECTION', message);
  }
}

export class InvalidIntensityButtonMappingError extends DomainError {
  public constructor(message: string) {
    super('INVALID_INTENSITY_BUTTON_MAPPING', message);
  }
}

export class InvalidActiveLightError extends DomainError {
  public constructor(message: string) {
    super('INVALID_ACTIVE_LIGHT', message);
  }
}

export class NoActiveLightSelectedError extends DomainError {
  public constructor(message: string) {
    super('NO_ACTIVE_LIGHT_SELECTED', message);
  }
}

export class LightNotDimmableError extends DomainError {
  public constructor(message: string) {
    super('LIGHT_NOT_DIMMABLE', message);
  }
}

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
