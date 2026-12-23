export interface HueBridgeHttpConfig {
  readonly baseUrl: string;
  readonly applicationKey: string;
  readonly timeoutMs?: number;
}

export interface HueClipV2ErrorEntry {
  readonly description?: string;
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
  readonly on?: HueClipV2LightOnState;
  readonly dimming?: HueClipV2DimmingState;
}

export interface HueClipV2GetLightResponse {
  readonly errors?: ReadonlyArray<HueClipV2ErrorEntry>;
  readonly data?: ReadonlyArray<HueClipV2LightResource>;
}

export interface HueClipV2UpdateLightRequest {
  readonly on: HueClipV2LightOnState;
}

export interface HueClipV2UpdateLightIntensityRequest {
  readonly dimming: {
    readonly brightness: number;
  };
}
