import { ButtonId } from '../../../domain/model/shared/button-id.vo';
import { CommandId } from '../../../domain/model/shared/command-id.vo';

export const SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE = Symbol(
  'SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE',
);

export interface SubmitToggleLightCommandRequest {
  readonly buttonId: ButtonId;
}

export interface AcceptedToggleLightCommand {
  readonly commandId: CommandId;
  readonly timestamp: Date;
}

/**
 * Inbound port for remotely submitting a Toggle Light Command for a mapped Button Identifier.
 * Throws ButtonMappingNotFoundError when the Button Identifier has no active Button Mapping.
 */
export interface SubmitToggleLightCommandUseCase {
  execute(
    request: SubmitToggleLightCommandRequest,
  ): Promise<AcceptedToggleLightCommand>;
}
