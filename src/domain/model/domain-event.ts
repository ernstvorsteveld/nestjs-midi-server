import { AdjustLightIntensityCommandFailedEvent } from './adjust-light-intensity-command-failed.event';
import { CommandStoredEvent } from './command-stored.event';
import { LightIntensityAdjustedEvent } from './light-intensity-adjusted.event';
import { LightIntensityAdjustmentIgnoredEvent } from './light-intensity-adjustment-ignored.event';
import { LightToggledEvent } from './light-toggled.event';
import { ToggleLightCommandFailedEvent } from './toggle-light-command-failed.event';

/**
 * Discriminated union of all domain and command-pipeline events in the Light Control capability.
 */
export type DomainEvent =
  | CommandStoredEvent
  | LightToggledEvent
  | ToggleLightCommandFailedEvent
  | LightIntensityAdjustedEvent
  | LightIntensityAdjustmentIgnoredEvent
  | AdjustLightIntensityCommandFailedEvent;
