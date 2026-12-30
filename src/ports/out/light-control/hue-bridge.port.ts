import { HueLightStateReading } from '../../../domain/model/light-control/hue-light-state-reading.vo';
import { HueLightStatus } from '../../../domain/model/light-control/hue-light-status.vo';
import { LightIntensityRampPlan } from '../../../domain/model/light-control/light-intensity-ramp-plan.vo';
import { LightIntensity } from '../../../domain/model/light-control/light-intensity.vo';
import { LightId } from '../../../domain/model/shared/light-id.vo';
import { LightState } from '../../../domain/model/shared/light-state.vo';

export type HueLightSyncQueryOutcome =
  | {
      readonly outcome: 'SUCCESS';
      readonly lightId: LightId;
      readonly reading: HueLightStateReading;
    }
  | {
      readonly outcome: 'FAILED';
      readonly lightId: LightId;
      readonly errorMessage: string;
    };

/**
 * Outbound port for querying and updating Hue Light state and intensity on the external Philips Hue Bridge.
 */
export interface HueBridgePort {
  getLightState(lightId: LightId): Promise<LightState>;
  setLightState(lightId: LightId, targetState: LightState): Promise<void>;
  getLightStatus(lightId: LightId): Promise<HueLightStatus>;
  setLightIntensity(
    lightId: LightId,
    targetIntensity: LightIntensity,
  ): Promise<void>;
  queryLightStatesWithReachability(
    lightIds: ReadonlyArray<LightId>,
  ): Promise<ReadonlyArray<HueLightSyncQueryOutcome>>;
  startLightIntensityRamp(
    lightId: LightId,
    plan: LightIntensityRampPlan,
  ): Promise<void>;
  stopLightIntensityRamp(lightId: LightId): Promise<void>;
}
