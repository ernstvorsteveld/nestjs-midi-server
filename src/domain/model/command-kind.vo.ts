/**
 * Closed enum distinguishing command-pipeline dispatches on CommandStoredEvent.
 */
export enum CommandKind {
  TOGGLE_LIGHT = 'TOGGLE_LIGHT',
  ADJUST_LIGHT_INTENSITY = 'ADJUST_LIGHT_INTENSITY',
}
