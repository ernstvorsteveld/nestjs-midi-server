import axios, { type AxiosInstance } from 'axios';
import { HueLightStatus } from '../../../domain/model/light-control/hue-light-status.vo';
import { LightIntensity } from '../../../domain/model/light-control/light-intensity.vo';
import { MinimumDimLevel } from '../../../domain/model/light-control/minimum-dim-level.vo';
import { LightId } from '../../../domain/model/shared/light-id.vo';
import { LightState } from '../../../domain/model/shared/light-state.vo';
import type { HueBridgePort } from '../../../ports/out/light-control/hue-bridge.port';
import type { LoggerPort } from '../../../ports/out/shared/logger.port';
import type {
  HueBridgeHttpConfig,
  HueClipV2UpdateLightIntensityRequest,
  HueClipV2UpdateLightRequest,
} from './hue-clip-v2.types';

const DEFAULT_TIMEOUT_MS = 5000;

/**
 * Driven HTTP adapter communicating with the Philips Hue Bridge CLIP v2 API via axios.
 */
export class HueBridgeHttpAdapter implements HueBridgePort {
  private readonly httpClient: AxiosInstance;

  public constructor(
    config: HueBridgeHttpConfig,
    private readonly logger: LoggerPort,
  ) {
    const normalizedBaseUrl = config.baseUrl.replace(/\/+$/, '');
    this.httpClient = axios.create({
      baseURL: normalizedBaseUrl,
      timeout: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      headers: {
        'hue-application-key': config.applicationKey,
      },
    });
  }

  public async getLightState(lightId: LightId): Promise<LightState> {
    const firstResource = await this.fetchFirstLightResource(lightId);
    const isOn = this.extractLightOnState(firstResource, lightId);
    return LightState.fromBoolean(isOn);
  }

  public async setLightState(
    lightId: LightId,
    targetState: LightState,
  ): Promise<void> {
    const path = `/clip/v2/resource/light/${encodeURIComponent(lightId.value)}`;
    const payload: HueClipV2UpdateLightRequest = {
      on: {
        on: targetState.isOn(),
      },
    };
    const response = await this.httpClient.put<unknown>(path, payload);

    if (response.status < 200 || response.status >= 300) {
      throw new Error(
        `Unexpected Hue Bridge PUT status ${response.status} for light '${lightId.value}'`,
      );
    }
  }

  public async getLightStatus(lightId: LightId): Promise<HueLightStatus> {
    const firstResource = await this.fetchFirstLightResource(lightId);
    const isOn = this.extractLightOnState(firstResource, lightId);
    const lightState = LightState.fromBoolean(isOn);

    const rawDimming = firstResource.dimming;
    if (rawDimming === undefined || rawDimming === null) {
      return HueLightStatus.nonDimmable(lightState);
    }

    if (!this.isRecord(rawDimming)) {
      throw new Error(
        `Malformed Hue Bridge CLIP v2 response for light '${lightId.value}': expected 'data[0].dimming' object`,
      );
    }

    const rawBrightness = rawDimming.brightness;
    if (typeof rawBrightness !== 'number') {
      throw new Error(
        `Malformed Hue Bridge CLIP v2 response for light '${lightId.value}': expected numeric 'data[0].dimming.brightness'`,
      );
    }
    const lightIntensity = LightIntensity.create(rawBrightness);

    const minimumDimLevel = this.extractMinimumDimLevel(
      rawDimming.min_dim_level,
      lightId,
    );
    return HueLightStatus.dimmable(lightState, lightIntensity, minimumDimLevel);
  }

  public async setLightIntensity(
    lightId: LightId,
    targetIntensity: LightIntensity,
  ): Promise<void> {
    const path = `/clip/v2/resource/light/${encodeURIComponent(lightId.value)}`;
    const payload: HueClipV2UpdateLightIntensityRequest = {
      dimming: {
        brightness: targetIntensity.value,
      },
    };
    const response = await this.httpClient.put<unknown>(path, payload);

    if (response.status < 200 || response.status >= 300) {
      throw new Error(
        `Unexpected Hue Bridge PUT status ${response.status} for light '${lightId.value}'`,
      );
    }
  }

  private async fetchFirstLightResource(
    lightId: LightId,
  ): Promise<Record<string, unknown>> {
    const path = `/clip/v2/resource/light/${encodeURIComponent(lightId.value)}`;
    const response = await this.httpClient.get<unknown>(path);

    if (response.status !== 200) {
      throw new Error(
        `Unexpected Hue Bridge GET status ${response.status} for light '${lightId.value}'`,
      );
    }

    const payload = response.data;
    if (!this.isRecord(payload)) {
      throw new Error(
        `Malformed Hue Bridge CLIP v2 response for light '${lightId.value}': expected JSON object`,
      );
    }

    const data = payload.data;
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error(
        `Malformed Hue Bridge CLIP v2 response for light '${lightId.value}': expected non-empty 'data' array`,
      );
    }

    const firstResource: unknown = data[0];
    if (!this.isRecord(firstResource)) {
      throw new Error(
        `Malformed Hue Bridge CLIP v2 response for light '${lightId.value}': expected 'data[0]' object`,
      );
    }

    return firstResource;
  }

  private extractLightOnState(
    firstResource: Record<string, unknown>,
    lightId: LightId,
  ): boolean {
    if (!this.isRecord(firstResource.on)) {
      throw new Error(
        `Malformed Hue Bridge CLIP v2 response for light '${lightId.value}': missing 'data[0].on' object`,
      );
    }

    const onValue = firstResource.on.on;
    if (typeof onValue !== 'boolean') {
      throw new Error(
        `Malformed Hue Bridge CLIP v2 response for light '${lightId.value}': expected boolean 'data[0].on.on'`,
      );
    }

    return onValue;
  }

  private extractMinimumDimLevel(
    rawMinDimLevel: unknown,
    lightId: LightId,
  ): MinimumDimLevel {
    if (rawMinDimLevel === undefined || rawMinDimLevel === null) {
      return MinimumDimLevel.DEFAULT;
    }

    if (typeof rawMinDimLevel !== 'number') {
      this.logger.warn(
        `[HueBridgeHttpAdapter] Invalid min_dim_level for Hue Light '${lightId.value}'; falling back to default 1%`,
      );
      return MinimumDimLevel.DEFAULT;
    }

    try {
      return MinimumDimLevel.create(rawMinDimLevel);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `[HueBridgeHttpAdapter] Invalid min_dim_level for Hue Light '${lightId.value}' (${detail}); falling back to default 1%`,
      );
      return MinimumDimLevel.DEFAULT;
    }
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
