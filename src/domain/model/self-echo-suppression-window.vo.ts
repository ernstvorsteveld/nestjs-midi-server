import { InvalidSelfEchoSuppressionWindowError } from './errors';

/**
 * Immutable Value Object representing the non-negative integer duration in milliseconds
 * during which matching incoming Note On Messages are suppressed as self-generated echoes.
 */
export class SelfEchoSuppressionWindow {
  public static readonly MIN_MS = 0;
  public static readonly DEFAULT_MS = 250;
  public static readonly DEFAULT: SelfEchoSuppressionWindow =
    SelfEchoSuppressionWindow.create(SelfEchoSuppressionWindow.DEFAULT_MS);
  public static readonly DISABLED: SelfEchoSuppressionWindow =
    SelfEchoSuppressionWindow.create(SelfEchoSuppressionWindow.MIN_MS);

  public readonly milliseconds: number;

  private constructor(milliseconds: number) {
    this.milliseconds = milliseconds;
  }

  public static create(milliseconds: number): SelfEchoSuppressionWindow {
    if (
      typeof milliseconds !== 'number' ||
      !Number.isSafeInteger(milliseconds) ||
      milliseconds < SelfEchoSuppressionWindow.MIN_MS
    ) {
      throw new InvalidSelfEchoSuppressionWindowError(
        `Self-echo suppression window must be a non-negative safe integer in milliseconds`,
      );
    }
    const normalized = milliseconds === 0 ? 0 : milliseconds;
    return new SelfEchoSuppressionWindow(normalized);
  }

  public static reconstitute(milliseconds: number): SelfEchoSuppressionWindow {
    return SelfEchoSuppressionWindow.create(milliseconds);
  }

  public static defaultWindow(): SelfEchoSuppressionWindow {
    return SelfEchoSuppressionWindow.DEFAULT;
  }

  public static disabled(): SelfEchoSuppressionWindow {
    return SelfEchoSuppressionWindow.DISABLED;
  }

  public isEnabled(): boolean {
    return this.milliseconds > SelfEchoSuppressionWindow.MIN_MS;
  }

  public computeExpiration(sentAt: Date): Date {
    if (!(sentAt instanceof Date) || Number.isNaN(sentAt.getTime())) {
      throw new InvalidSelfEchoSuppressionWindowError(
        'Sent timestamp must be a valid Date',
      );
    }
    return new Date(sentAt.getTime() + this.milliseconds);
  }

  public equals(other: SelfEchoSuppressionWindow): boolean {
    return this.milliseconds === other.milliseconds;
  }

  public toString(): string {
    return `${this.milliseconds}ms`;
  }
}
