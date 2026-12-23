import { CommandId } from '../../domain/model/command-id.vo';

export const COMMAND_ID_GENERATOR_PORT = Symbol('COMMAND_ID_GENERATOR_PORT');

/**
 * Outbound port generating unique Command Identifiers for accepted Toggle Light Commands.
 */
export interface CommandIdGeneratorPort {
  generate(): CommandId;
}
