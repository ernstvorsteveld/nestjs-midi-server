import { HueLightStatus } from '../../domain/model/hue-light-status.vo';
import { LightId } from '../../domain/model/light-id.vo';
import { LightIntensity } from '../../domain/model/light-intensity.vo';
import { LightState } from '../../domain/model/light-state.vo';

export const HUE_BRIDGE_PORT = Symbol('HUE_BRIDGE_PORT');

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
}
