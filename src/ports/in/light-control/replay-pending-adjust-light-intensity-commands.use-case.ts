import { CommandId } from '../../../domain/model/shared/command-id.vo';

export const REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE = Symbol(
  'REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE',
);

export interface PendingIntensityCommandsReplayResult {
  readonly replayedCommandIds: ReadonlyArray<CommandId>;
}

/**
 * Inbound port for replaying persisted PENDING Adjust Light Intensity Commands at startup.
 */
export interface ReplayPendingAdjustLightIntensityCommandsUseCase {
  execute(): Promise<PendingIntensityCommandsReplayResult>;
}
