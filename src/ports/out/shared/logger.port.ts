/**
 * Minimal structured logging outbound port replacing raw console.* calls in application and adapters/out.
 */
export interface LoggerPort {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}
