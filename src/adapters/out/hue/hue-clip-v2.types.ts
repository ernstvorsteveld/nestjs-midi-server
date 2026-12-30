export interface HueBridgeHttpConfig {
  readonly baseUrl: string;
  readonly applicationKey: string;
  readonly timeoutMs?: number;
  readonly allowInsecureTls?: boolean;
}

export interface HueClipV2ErrorEntry {
  readonly description?: string;
}

export interface HueClipV2ResourceIdentifier {
  readonly rid?: string;
  readonly rtype?: string;
}

export interface HueClipV2LightOnState {
  readonly on: boolean;
}

export interface HueClipV2DimmingState {
  readonly brightness?: number;
  readonly min_dim_level?: number;
}

export interface HueClipV2LightResource {
  readonly id?: string;
  readonly owner?: HueClipV2ResourceIdentifier;
  readonly on?: HueClipV2LightOnState;
  readonly dimming?: HueClipV2DimmingState;
}

export interface HueClipV2GetLightResponse {
  readonly errors?: ReadonlyArray<HueClipV2ErrorEntry>;
  readonly data?: ReadonlyArray<HueClipV2LightResource>;
}

export interface HueClipV2GetLightsResponse {
  readonly errors?: ReadonlyArray<HueClipV2ErrorEntry>;
  readonly data?: ReadonlyArray<HueClipV2LightResource>;
}

export type HueClipV2ZigbeeConnectivityStatus =
  | 'connected'
  | 'disconnected'
  | 'connectivity_issue'
  | 'unidirectional_incoming';

export interface HueClipV2ZigbeeConnectivityResource {
  readonly id?: string;
  readonly owner?: HueClipV2ResourceIdentifier;
  readonly status?: HueClipV2ZigbeeConnectivityStatus;
}

export interface HueClipV2GetZigbeeConnectivityResponse {
  readonly errors?: ReadonlyArray<HueClipV2ErrorEntry>;
  readonly data?: ReadonlyArray<HueClipV2ZigbeeConnectivityResource>;
}

export interface HueClipV2UpdateLightRequest {
  readonly on: HueClipV2LightOnState;
}

export interface HueClipV2UpdateLightIntensityRequest {
  readonly dimming: {
    readonly brightness: number;
  };
}

export interface HueClipV2StartDimmingDeltaRequest {
  readonly dimming_delta: {
    readonly action: 'up' | 'down';
    readonly brightness_delta: number;
  };
  readonly dynamics: {
    readonly duration: number;
  };
}

export interface HueClipV2StopDimmingDeltaRequest {
  readonly dimming_delta: {
    readonly action: 'stop';
  };
}
