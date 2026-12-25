import { CommandId } from '../../../domain/model/shared/command-id.vo';

export const REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE = Symbol(
  'REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE',
);

export interface PendingCommandsReplayResult {
  readonly replayedCommandIds: ReadonlyArray<CommandId>;
}

/**
 * Inbound port for replaying persisted PENDING Toggle Light Commands at startup.
 */
export interface ReplayPendingToggleLightCommandsUseCase {
  execute(): Promise<PendingCommandsReplayResult>;
}
