import type { ClockPort } from '../../../ports/out/shared/clock.port';

/**
 * Driven system adapter providing current wall-clock timestamps.
 */
export class SystemClockAdapter implements ClockPort {
  public now(): Date {
    return new Date();
  }
}
