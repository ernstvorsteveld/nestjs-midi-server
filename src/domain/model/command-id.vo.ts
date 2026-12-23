import { InvalidCommandIdError } from './errors';

/**
 * Immutable Value Object representing a unique Command Identifier.
 */
export class CommandId {
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  public static create(value: string): CommandId {
    if (typeof value !== 'string') {
      throw new InvalidCommandIdError('Command identifier must be a string');
    }
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw new InvalidCommandIdError('Command identifier must not be blank');
    }
    return new CommandId(trimmed);
  }

  public static reconstitute(value: string): CommandId {
    return CommandId.create(value);
  }

  public equals(other: CommandId): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return this.value;
  }
}
