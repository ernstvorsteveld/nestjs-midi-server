/**
 * Outbound port supplying current timestamps without coupling domain or application to wall-clock globals.
 */
export interface ClockPort {
  now(): Date;
}
