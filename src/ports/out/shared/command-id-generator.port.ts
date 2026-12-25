import { CommandId } from '../../../domain/model/shared/command-id.vo';

/**
 * Outbound port generating unique Command Identifiers for accepted commands.
 */
export interface CommandIdGeneratorPort {
  generate(): CommandId;
}
