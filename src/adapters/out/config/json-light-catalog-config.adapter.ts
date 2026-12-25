import { readFile } from 'node:fs/promises';
import { DimmingCapability } from '../../../domain/model/light-control/dimming-capability.vo';
import { HueLight } from '../../../domain/model/light-control/hue-light.entity';
import { LightName } from '../../../domain/model/light-control/light-name.vo';
import { MinimumDimLevel } from '../../../domain/model/light-control/minimum-dim-level.vo';
import { LightId } from '../../../domain/model/shared/light-id.vo';
import type { LightCatalogConfigurationPort } from '../../../ports/out/light-control/light-catalog-configuration.port';
import type { LoggerPort } from '../../../ports/out/shared/logger.port';

/**
 * Driven adapter reading configured Philips Hue Lights from a local CLIP v2 JSON file.
 */
export class JsonLightCatalogConfigAdapter
  implements LightCatalogConfigurationPort
{
  public constructor(
    private readonly filePath: string,
    private readonly logger: LoggerPort,
  ) {}

  public async loadLights(): Promise<ReadonlyArray<HueLight>> {
    let rawContent: string;
    try {
      rawContent = await readFile(this.filePath, 'utf-8');
    } catch (error: unknown) {
      this.logWarning('Failed to read Light Catalog configuration file', error);
      return [];
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawContent);
    } catch (error: unknown) {
      this.logWarning(
        'Failed to parse Light Catalog configuration JSON',
        error,
      );
      return [];
    }

    if (!this.isRecord(parsed) || !Array.isArray(parsed.data)) {
      this.logger.warn(
        `[JsonLightCatalogConfigAdapter] Light Catalog configuration at '${this.filePath}' is malformed: expected an object with a 'data' array`,
      );
      return [];
    }

    const lights: HueLight[] = [];
    const seenLightIds = new Set<string>();

    for (const entry of parsed.data) {
      const light = this.parseLightEntry(entry);
      if (!light) {
        continue;
      }
      if (seenLightIds.has(light.lightId.value)) {
        this.logger.warn(
          `[JsonLightCatalogConfigAdapter] Skipping duplicate Hue Light identifier '${light.lightId.value}' in '${this.filePath}'`,
        );
        continue;
      }
      seenLightIds.add(light.lightId.value);
      lights.push(light);
    }

    return lights;
  }

  private parseLightEntry(entry: unknown): HueLight | undefined {
    if (!this.isRecord(entry)) {
      this.logger.warn(
        `[JsonLightCatalogConfigAdapter] Skipping non-object entry in '${this.filePath}'`,
      );
      return undefined;
    }

    const rawId = entry.id;
    const rawMetadata = entry.metadata;
    const rawName = this.isRecord(rawMetadata) ? rawMetadata.name : undefined;

    if (typeof rawId !== 'string' || typeof rawName !== 'string') {
      this.logger.warn(
        `[JsonLightCatalogConfigAdapter] Skipping malformed light entry in '${this.filePath}'`,
      );
      return undefined;
    }

    try {
      const lightId = LightId.create(rawId);
      const lightName = LightName.create(rawName);
      const dimmingCapability = this.parseDimmingCapability(
        entry.dimming,
        lightId.value,
      );
      return HueLight.reconstitute(lightId, lightName, dimmingCapability);
    } catch (error: unknown) {
      this.logWarning('Skipping invalid light entry', error);
      return undefined;
    }
  }

  private parseDimmingCapability(
    rawDimming: unknown,
    lightId: string,
  ): DimmingCapability {
    if (!this.isRecord(rawDimming)) {
      return DimmingCapability.nonDimmable();
    }

    const rawMinDimLevel = rawDimming.min_dim_level;
    if (rawMinDimLevel === undefined || rawMinDimLevel === null) {
      return DimmingCapability.dimmable(MinimumDimLevel.DEFAULT);
    }

    if (typeof rawMinDimLevel !== 'number') {
      this.logger.warn(
        `[JsonLightCatalogConfigAdapter] Invalid min_dim_level for Hue Light '${lightId}' in '${this.filePath}'; falling back to default 1%`,
      );
      return DimmingCapability.dimmable(MinimumDimLevel.DEFAULT);
    }

    try {
      return DimmingCapability.dimmable(MinimumDimLevel.create(rawMinDimLevel));
    } catch (error: unknown) {
      this.logWarning(
        `Invalid min_dim_level for Hue Light '${lightId}'; falling back to default 1%`,
        error,
      );
      return DimmingCapability.dimmable(MinimumDimLevel.DEFAULT);
    }
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private logWarning(message: string, error: unknown): void {
    const detail = error instanceof Error ? error.message : String(error);
    this.logger.warn(
      `[JsonLightCatalogConfigAdapter] ${message} ('${this.filePath}'): ${detail}`,
    );
  }
}
