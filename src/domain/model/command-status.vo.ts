/**
 * Closed lifecycle state of an accepted Toggle Light Command.
 */
export enum CommandStatus {
  PENDING = 'PENDING',
  PROCESSED = 'PROCESSED',
  FAILED = 'FAILED',
}
