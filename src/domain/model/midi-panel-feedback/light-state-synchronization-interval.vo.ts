import { InvalidLightStateSynchronizationIntervalError } from './errors';

/**
 * Immutable Value Object representing the non-negative integer interval in seconds
 * between Light State Synchronization cycles (0 seconds disables synchronization).
 */
export class LightStateSynchronizationInterval {
  public static readonly MIN_SECONDS = 0;
  public static readonly DEFAULT_SECONDS = 10;
  public static readonly MAX_SAFE_SECONDS = Math.floor(
    Number.MAX_SAFE_INTEGER / 1000,
  );
  public static readonly DEFAULT: LightStateSynchronizationInterval =
    LightStateSynchronizationInterval.create(
      LightStateSynchronizationInterval.DEFAULT_SECONDS,
    );
  public static readonly DISABLED: LightStateSynchronizationInterval =
    LightStateSynchronizationInterval.create(
      LightStateSynchronizationInterval.MIN_SECONDS,
    );

  public readonly seconds: number;

  private constructor(seconds: number) {
    this.seconds = seconds;
  }

  public static create(seconds: number): LightStateSynchronizationInterval {
    if (
      typeof seconds !== 'number' ||
      !Number.isSafeInteger(seconds) ||
      seconds < LightStateSynchronizationInterval.MIN_SECONDS ||
      seconds > LightStateSynchronizationInterval.MAX_SAFE_SECONDS ||
      !Number.isSafeInteger(seconds * 1000)
    ) {
      throw new InvalidLightStateSynchronizationIntervalError(
        `Light state synchronization interval must be a non-negative safe integer in seconds not exceeding ${LightStateSynchronizationInterval.MAX_SAFE_SECONDS}`,
      );
    }
    const normalized = seconds === 0 ? 0 : seconds;
    return new LightStateSynchronizationInterval(normalized);
  }

  public static reconstitute(
    seconds: number,
  ): LightStateSynchronizationInterval {
    return LightStateSynchronizationInterval.create(seconds);
  }

  public static defaultInterval(): LightStateSynchronizationInterval {
    return LightStateSynchronizationInterval.DEFAULT;
  }

  public static disabled(): LightStateSynchronizationInterval {
    return LightStateSynchronizationInterval.DISABLED;
  }

  public get milliseconds(): number {
    return this.seconds * 1000;
  }

  public isEnabled(): boolean {
    return this.seconds > LightStateSynchronizationInterval.MIN_SECONDS;
  }

  public equals(other: LightStateSynchronizationInterval): boolean {
    return this.seconds === other.seconds;
  }

  public toString(): string {
    return `${this.seconds}s`;
  }
}
