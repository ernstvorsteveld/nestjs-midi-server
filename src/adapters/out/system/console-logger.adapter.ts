import type { LoggerPort } from '../../../ports/out/shared/logger.port';

/**
 * Pure TypeScript console implementation of LoggerPort.
 */
export class ConsoleLoggerAdapter implements LoggerPort {
  public info(message: string): void {
    console.info(message);
  }

  public warn(message: string): void {
    console.warn(message);
  }

  public error(message: string): void {
    console.error(message);
  }
}
