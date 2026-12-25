import { readFile } from 'node:fs/promises';
import { ButtonMappingDefinition } from '../../../domain/model/light-control/button-mapping-definition.vo';
import { LightName } from '../../../domain/model/light-control/light-name.vo';
import { ButtonId } from '../../../domain/model/shared/button-id.vo';
import type { ButtonMappingConfigurationPort } from '../../../ports/out/light-control/button-mapping-configuration.port';
import type { LoggerPort } from '../../../ports/out/shared/logger.port';

const NON_NEGATIVE_INTEGER_PATTERN = /^\d+$/;

/**
 * Driven adapter reading unresolved Button Mapping definitions from a local JSON file.
 */
export class JsonButtonMappingConfigAdapter
  implements ButtonMappingConfigurationPort
{
  public constructor(
    private readonly filePath: string,
    private readonly logger: LoggerPort,
  ) {}

  public async loadMappingDefinitions(): Promise<
    ReadonlyArray<ButtonMappingDefinition>
  > {
    let rawContent: string;
    try {
      rawContent = await readFile(this.filePath, 'utf-8');
    } catch (error: unknown) {
      this.logWarning(
        'Failed to read Button Mapping configuration file',
        error,
      );
      return [];
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawContent);
    } catch (error: unknown) {
      this.logWarning(
        'Failed to parse Button Mapping configuration JSON',
        error,
      );
      return [];
    }

    if (!Array.isArray(parsed)) {
      this.logger.warn(
        `[JsonButtonMappingConfigAdapter] Button Mapping configuration at '${this.filePath}' is malformed: expected a JSON array`,
      );
      return [];
    }

    const definitions: ButtonMappingDefinition[] = [];
    for (const entry of parsed) {
      const definition = this.parseMappingEntry(entry);
      if (definition) {
        definitions.push(definition);
      }
    }

    return definitions;
  }

  private parseMappingEntry(
    entry: unknown,
  ): ButtonMappingDefinition | undefined {
    if (!this.isRecord(entry)) {
      this.logger.warn(
        `[JsonButtonMappingConfigAdapter] Skipping non-object mapping entry in '${this.filePath}'`,
      );
      return undefined;
    }

    const parsedCommandId = this.parseCommandId(entry.commandId);
    const rawName = entry.name;
    if (parsedCommandId === undefined || typeof rawName !== 'string') {
      this.logger.warn(
        `[JsonButtonMappingConfigAdapter] Skipping malformed mapping entry in '${this.filePath}'`,
      );
      return undefined;
    }

    try {
      return ButtonMappingDefinition.create(
        ButtonId.create(parsedCommandId),
        LightName.create(rawName),
      );
    } catch (error: unknown) {
      this.logWarning('Skipping invalid mapping entry', error);
      return undefined;
    }
  }

  private parseCommandId(rawCommandId: unknown): number | undefined {
    if (typeof rawCommandId === 'number') {
      return rawCommandId;
    }
    if (typeof rawCommandId === 'string') {
      const trimmed = rawCommandId.trim();
      if (!NON_NEGATIVE_INTEGER_PATTERN.test(trimmed)) {
        return undefined;
      }
      return Number(trimmed);
    }
    return undefined;
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private logWarning(message: string, error: unknown): void {
    const detail = error instanceof Error ? error.message : String(error);
    this.logger.warn(
      `[JsonButtonMappingConfigAdapter] ${message} ('${this.filePath}'): ${detail}`,
    );
  }
}
