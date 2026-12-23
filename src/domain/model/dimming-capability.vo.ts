import { MinimumDimLevel } from './minimum-dim-level.vo';

/**
 * Immutable Value Object describing a Hue Light's dimming capability and optional Minimum Dim Level.
 */
export class DimmingCapability {
  private static readonly NON_DIMMABLE = new DimmingCapability(
    false,
    undefined,
  );

  public readonly isDimmable: boolean;
  public readonly minimumDimLevel: MinimumDimLevel | undefined;

  private constructor(
    isDimmable: boolean,
    minimumDimLevel: MinimumDimLevel | undefined,
  ) {
    this.isDimmable = isDimmable;
    this.minimumDimLevel = minimumDimLevel;
  }

  public static dimmable(
    minimumDimLevel: MinimumDimLevel = MinimumDimLevel.DEFAULT,
  ): DimmingCapability {
    return new DimmingCapability(true, minimumDimLevel);
  }

  public static nonDimmable(): DimmingCapability {
    return DimmingCapability.NON_DIMMABLE;
  }

  public equals(other: DimmingCapability): boolean {
    if (this.isDimmable !== other.isDimmable) {
      return false;
    }
    if (
      this.minimumDimLevel === undefined &&
      other.minimumDimLevel === undefined
    ) {
      return true;
    }
    if (
      this.minimumDimLevel === undefined ||
      other.minimumDimLevel === undefined
    ) {
      return false;
    }
    return this.minimumDimLevel.equals(other.minimumDimLevel);
  }
}
