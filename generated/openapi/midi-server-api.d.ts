/**
 * AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY.
 * Source: src/api/midi-server-api.yaml
 * Generator: scripts/generate-openapi-types.mjs
 */

export interface ToggleLightRequestPayload {
  readonly buttonId: number;
}

export interface AdjustLightIntensityRequestPayload {
  readonly direction: 'INCREASE' | 'DECREASE';
}

export interface CommandAcceptedResponsePayload {
  readonly commandId: string;
  readonly timestamp: string;
}

export interface ErrorDetail {
  readonly errorCode: string;
  readonly timestamp: string;
  readonly errorDescription: string;
}

export interface ErrorResponsePayload {
  readonly errors: ReadonlyArray<ErrorDetail>;
}

export interface LightControlApiContract {
  submitToggleLightCommand(
    payload: unknown,
  ): Promise<CommandAcceptedResponsePayload>;
  submitAdjustLightIntensityCommand(
    payload: unknown,
  ): Promise<CommandAcceptedResponsePayload>;
}
