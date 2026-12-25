import { IntensityDirection } from '../../../domain/model/light-control/intensity-direction.vo';
import { CommandId } from '../../../domain/model/shared/command-id.vo';

export const SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE = Symbol(
  'SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE',
);

export interface SubmitAdjustLightIntensityCommandRequest {
  readonly direction: IntensityDirection;
}

export interface AcceptedAdjustLightIntensityCommand {
  readonly commandId: CommandId;
  readonly timestamp: Date;
}

/**
 * Inbound port for remotely submitting an Adjust Light Intensity Command for the currently selected Active Light.
 * Throws NoActiveLightSelectedError when no Active Light is selected, or LightNotDimmableError when the Active Light is not dimmable.
 */
export interface SubmitAdjustLightIntensityCommandUseCase {
  execute(
    request: SubmitAdjustLightIntensityCommandRequest,
  ): Promise<AcceptedAdjustLightIntensityCommand>;
}
