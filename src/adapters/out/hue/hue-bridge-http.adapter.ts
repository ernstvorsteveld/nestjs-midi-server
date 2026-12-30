import { Agent as HttpsAgent } from 'node:https';
import axios, { type AxiosInstance } from 'axios';
import { HueLightStateReading } from '../../../domain/model/light-control/hue-light-state-reading.vo';
import { HueLightStatus } from '../../../domain/model/light-control/hue-light-status.vo';
import { LightIntensityRampPlan } from '../../../domain/model/light-control/light-intensity-ramp-plan.vo';
import { LightIntensity } from '../../../domain/model/light-control/light-intensity.vo';
import { LightReachability } from '../../../domain/model/light-control/light-reachability.vo';
import { MinimumDimLevel } from '../../../domain/model/light-control/minimum-dim-level.vo';
import { LightId } from '../../../domain/model/shared/light-id.vo';
import { LightState } from '../../../domain/model/shared/light-state.vo';
import type {
  HueBridgePort,
  HueLightSyncQueryOutcome,
} from '../../../ports/out/light-control/hue-bridge.port';
import type { LoggerPort } from '../../../ports/out/shared/logger.port';
import type {
  HueBridgeHttpConfig,
  HueClipV2StartDimmingDeltaRequest,
  HueClipV2StopDimmingDeltaRequest,
  HueClipV2UpdateLightIntensityRequest,
  HueClipV2UpdateLightRequest,
} from './hue-clip-v2.types';

const DEFAULT_TIMEOUT_MS = 5000;
const FULL_RAMP_DURATION_MS = 3000;
const MIN_RAMP_DURATION_MS = 100;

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
      httpsAgent: new HttpsAgent({
        rejectUnauthorized: !(config.allowInsecureTls ?? true),
      }),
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

  public async startLightIntensityRamp(
    lightId: LightId,
    plan: LightIntensityRampPlan,
  ): Promise<void> {
    if (plan.brightnessDelta <= 0) {
      return;
    }

    let action: 'up' | 'down';
    switch (plan.direction.value) {
      case 'INCREASE':
        action = 'up';
        break;
      case 'DECREASE':
        action = 'down';
        break;
      default: {
        const exhaustiveCheck: never = plan.direction.value;
        throw new Error(
          `Unsupported intensity direction: ${String(exhaustiveCheck)}`,
        );
      }
    }

    const duration = Math.max(
      MIN_RAMP_DURATION_MS,
      Math.round((plan.brightnessDelta / 100) * FULL_RAMP_DURATION_MS),
    );
    const path = `/clip/v2/resource/light/${encodeURIComponent(lightId.value)}`;
    const payload: HueClipV2StartDimmingDeltaRequest = {
      dimming_delta: {
        action,
        brightness_delta: plan.brightnessDelta,
      },
      dynamics: {
        duration,
      },
    };
    const response = await this.httpClient.put<unknown>(path, payload);

    if (response.status < 200 || response.status >= 300) {
      throw new Error(
        `Unexpected Hue Bridge PUT status ${response.status} for light '${lightId.value}'`,
      );
    }
  }

  public async stopLightIntensityRamp(lightId: LightId): Promise<void> {
    const path = `/clip/v2/resource/light/${encodeURIComponent(lightId.value)}`;
    const payload: HueClipV2StopDimmingDeltaRequest = {
      dimming_delta: {
        action: 'stop',
      },
    };
    const response = await this.httpClient.put<unknown>(path, payload);

    if (response.status < 200 || response.status >= 300) {
      throw new Error(
        `Unexpected Hue Bridge PUT status ${response.status} for light '${lightId.value}'`,
      );
    }
  }

  public async queryLightStatesWithReachability(
    lightIds: ReadonlyArray<LightId>,
  ): Promise<ReadonlyArray<HueLightSyncQueryOutcome>> {
    if (lightIds.length === 0) {
      return [];
    }

    const connectivityByOwnerId = await this.fetchZigbeeConnectivityByOwnerId();
    const bulkLightsResult = await this.fetchBulkLightResourcesById();
    if (!bulkLightsResult.ok) {
      return lightIds.map((lightId) => ({
        outcome: 'FAILED',
        lightId,
        errorMessage: bulkLightsResult.errorMessage,
      }));
    }

    const outcomes: HueLightSyncQueryOutcome[] = [];
    for (const lightId of lightIds) {
      const resource = bulkLightsResult.resourcesById.get(lightId.value);
      if (resource === undefined) {
        const errorMessage = `Hue Light '${lightId.value}' was omitted from Hue Bridge bulk GET '/clip/v2/resource/light' response`;
        this.logger.error(`[HueBridgeHttpAdapter] ${errorMessage}`);
        outcomes.push({
          outcome: 'FAILED',
          lightId,
          errorMessage,
        });
        continue;
      }

      try {
        const rawOn = resource.on;
        if (!this.isRecord(rawOn) || typeof rawOn.on !== 'boolean') {
          throw new Error(
            `Malformed Hue Bridge CLIP v2 bulk response for light '${lightId.value}': expected boolean 'on.on'`,
          );
        }

        const reportedState = LightState.fromBoolean(rawOn.on);
        const reachability = this.resolveLightReachability(
          resource,
          lightId,
          connectivityByOwnerId,
        );
        outcomes.push({
          outcome: 'SUCCESS',
          lightId,
          reading: HueLightStateReading.create(reportedState, reachability),
        });
      } catch (error: unknown) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        this.logger.error(
          `[HueBridgeHttpAdapter] Invalid Hue Bridge bulk light entry for light '${lightId.value}': ${errorMessage}`,
        );
        outcomes.push({
          outcome: 'FAILED',
          lightId,
          errorMessage,
        });
      }
    }

    return outcomes;
  }

  private async fetchBulkLightResourcesById(): Promise<
    | {
        readonly ok: true;
        readonly resourcesById: ReadonlyMap<string, Record<string, unknown>>;
      }
    | { readonly ok: false; readonly errorMessage: string }
  > {
    const path = '/clip/v2/resource/light';
    try {
      const response = await this.httpClient.get<unknown>(path);
      if (response.status !== 200) {
        throw new Error(
          `Unexpected Hue Bridge GET status ${response.status} for '${path}'`,
        );
      }

      const payload = response.data;
      if (!this.isRecord(payload)) {
        throw new Error(
          `Malformed Hue Bridge CLIP v2 response for '${path}': expected JSON object`,
        );
      }

      const data = payload.data;
      if (!Array.isArray(data)) {
        throw new Error(
          `Malformed Hue Bridge CLIP v2 response for '${path}': expected 'data' array`,
        );
      }

      const resourcesById = new Map<string, Record<string, unknown>>();
      for (const entry of data) {
        if (!this.isRecord(entry) || typeof entry.id !== 'string') {
          continue;
        }
        const trimmedId = entry.id.trim();
        if (trimmedId.length === 0) {
          continue;
        }
        resourcesById.set(trimmedId, entry);
      }

      return { ok: true, resourcesById };
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      this.logger.error(
        `[HueBridgeHttpAdapter] Failed to query Hue Bridge bulk lights '${path}': ${errorMessage}`,
      );
      return { ok: false, errorMessage };
    }
  }

  private async fetchZigbeeConnectivityByOwnerId(): Promise<
    ReadonlyMap<string, LightReachability> | undefined
  > {
    const path = '/clip/v2/resource/zigbee_connectivity';
    try {
      const response = await this.httpClient.get<unknown>(path);
      if (response.status !== 200) {
        throw new Error(
          `Unexpected Hue Bridge GET status ${response.status} for '${path}'`,
        );
      }

      const payload = response.data;
      if (!this.isRecord(payload)) {
        throw new Error(
          `Malformed Hue Bridge CLIP v2 response for '${path}': expected JSON object`,
        );
      }

      const data = payload.data;
      if (!Array.isArray(data)) {
        throw new Error(
          `Malformed Hue Bridge CLIP v2 response for '${path}': expected 'data' array`,
        );
      }

      const connectivityByOwnerId = new Map<string, LightReachability>();
      for (const entry of data) {
        if (!this.isRecord(entry)) {
          continue;
        }
        const ownerRid = this.extractOwnerRid(entry);
        if (ownerRid === undefined || typeof entry.status !== 'string') {
          continue;
        }
        const trimmedStatus = entry.status.trim();
        if (trimmedStatus.length === 0) {
          continue;
        }
        const reachability =
          trimmedStatus === 'connected'
            ? LightReachability.REACHABLE
            : LightReachability.UNREACHABLE;
        connectivityByOwnerId.set(ownerRid, reachability);
      }

      return connectivityByOwnerId;
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `[HueBridgeHttpAdapter] Failed to query Hue Bridge Zigbee connectivity (${detail}); falling back to reported light states for this sync cycle`,
      );
      return undefined;
    }
  }

  private resolveLightReachability(
    firstResource: Record<string, unknown>,
    lightId: LightId,
    connectivityByOwnerId: ReadonlyMap<string, LightReachability> | undefined,
  ): LightReachability {
    if (connectivityByOwnerId === undefined) {
      return LightReachability.UNKNOWN;
    }

    const ownerRid = this.extractOwnerRid(firstResource);
    if (ownerRid === undefined) {
      this.logger.warn(
        `[HueBridgeHttpAdapter] Missing owner.rid for Hue Light '${lightId.value}'; falling back to reported light state`,
      );
      return LightReachability.UNKNOWN;
    }

    const mappedReachability = connectivityByOwnerId.get(ownerRid);
    if (mappedReachability === undefined) {
      this.logger.warn(
        `[HueBridgeHttpAdapter] Missing Zigbee connectivity entry for Hue Light '${lightId.value}' (owner '${ownerRid}'); falling back to reported light state`,
      );
      return LightReachability.UNKNOWN;
    }

    return mappedReachability;
  }

  private extractOwnerRid(resource: Record<string, unknown>): string | undefined {
    const rawOwner = resource.owner;
    if (!this.isRecord(rawOwner) || typeof rawOwner.rid !== 'string') {
      return undefined;
    }
    const trimmedRid = rawOwner.rid.trim();
    return trimmedRid.length > 0 ? trimmedRid : undefined;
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
