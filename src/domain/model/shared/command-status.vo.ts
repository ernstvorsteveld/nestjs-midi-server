/**
 * Closed lifecycle state of an accepted command.
 */
export enum CommandStatus {
  PENDING = 'PENDING',
  PROCESSED = 'PROCESSED',
  FAILED = 'FAILED',
}
