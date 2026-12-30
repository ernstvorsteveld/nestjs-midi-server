import { DomainError } from '../shared/errors';

export class ButtonMappingNotFoundError extends DomainError {
  public constructor(message: string) {
    super('BUTTON_MAPPING_NOT_FOUND', message);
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

export class InvalidLightReachabilityError extends DomainError {
  public constructor(message: string) {
    super('INVALID_LIGHT_REACHABILITY', message);
  }
}

export class InvalidHoldThresholdError extends DomainError {
  public constructor(message: string) {
    super('INVALID_HOLD_THRESHOLD', message);
  }
}

export class InvalidLightIntensityRampPlanError extends DomainError {
  public constructor(message: string) {
    super('INVALID_LIGHT_INTENSITY_RAMP_PLAN', message);
  }
}
