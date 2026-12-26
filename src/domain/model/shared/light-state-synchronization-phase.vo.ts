/**
 * Closed enum distinguishing initial startup baseline synchronization from recurring periodic synchronization.
 */
export enum LightStateSynchronizationPhase {
  INITIAL = 'INITIAL',
  PERIODIC = 'PERIODIC',
}
