import { randomUUID } from 'node:crypto';
import { CommandId } from '../../../domain/model/shared/command-id.vo';
import type { CommandIdGeneratorPort } from '../../../ports/out/shared/command-id-generator.port';

/**
 * Driven system adapter generating unique UUID Command Identifiers.
 */
export class UuidCommandIdGeneratorAdapter implements CommandIdGeneratorPort {
  public generate(): CommandId {
    return CommandId.create(randomUUID());
  }
}
