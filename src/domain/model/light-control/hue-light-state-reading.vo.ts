import { LightState } from '../shared/light-state.vo';
import { InvalidLightReachabilityError } from './errors';
import { LightReachability } from './light-reachability.vo';

const VALID_LIGHT_REACHABILITIES: ReadonlySet<string> = new Set<string>(
  Object.values(LightReachability),
);

/**
 * Immutable Value Object pairing a Hue Light's reported LightState with its LightReachability.
 */
export class HueLightStateReading {
  public readonly reportedState: LightState;
  public readonly reachability: LightReachability;

  private constructor(
    reportedState: LightState,
    reachability: LightReachability,
  ) {
    this.reportedState = reportedState;
    this.reachability = reachability;
  }

  public static create(
    reportedState: LightState,
    reachability: LightReachability,
  ): HueLightStateReading {
    if (
      typeof reachability !== 'string' ||
      !VALID_LIGHT_REACHABILITIES.has(reachability)
    ) {
      throw new InvalidLightReachabilityError(
        `Invalid LightReachability value: ${String(reachability)}`,
      );
    }
    return new HueLightStateReading(reportedState, reachability);
  }

  public static reconstitute(
    reportedState: LightState,
    reachability: LightReachability,
  ): HueLightStateReading {
    return HueLightStateReading.create(reportedState, reachability);
  }

  public resolveObservedLightState(): LightState {
    switch (this.reachability) {
      case LightReachability.UNREACHABLE:
        return LightState.OFF;
      case LightReachability.REACHABLE:
      case LightReachability.UNKNOWN:
        return this.reportedState;
      default: {
        const exhaustiveCheck: never = this.reachability;
        throw new InvalidLightReachabilityError(
          `Invalid LightReachability value: ${String(exhaustiveCheck)}`,
        );
      }
    }
  }

  public equals(other: HueLightStateReading): boolean {
    return (
      this.reportedState.equals(other.reportedState) &&
      this.reachability === other.reachability
    );
  }
}
