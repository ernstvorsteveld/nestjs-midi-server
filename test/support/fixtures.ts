import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IntensityDirectionValue } from '../../src/domain/model/light-control/intensity-direction.vo';
import type { CommandStatus } from '../../src/domain/model/shared/command-status.vo';

export interface LightCatalogFixtureDimmingEntry {
  readonly brightness?: number;
  readonly min_dim_level?: unknown;
}

export interface LightCatalogFixtureEntry {
  readonly id: string;
  readonly name: string;
  readonly isOn?: boolean;
  readonly dimming?: LightCatalogFixtureDimmingEntry | unknown;
}

export interface ButtonMappingFixtureEntry {
  readonly commandId: number | string;
  readonly name: string;
  readonly deviceId?: string;
}

export interface PersistedToggleLightCommandRecord {
  readonly commandId: string;
  readonly buttonId: number;
  readonly createdAt: string;
  readonly status: CommandStatus;
  readonly processedAt?: string;
  readonly failedAt?: string;
  readonly failureReason?: string;
}

export interface PersistedAdjustLightIntensityCommandRecord {
  readonly commandId: string;
  readonly lightId: string;
  readonly direction: IntensityDirectionValue;
  readonly createdAt: string;
  readonly status: CommandStatus;
  readonly processedAt?: string;
  readonly failedAt?: string;
  readonly failureReason?: string;
}

export interface TempLightControlWorkspaceOptions {
  readonly prefix?: string;
}

/**
 * Per-test isolated temporary workspace (`fs.mkdtemp`) managing Light Control
 * JSON configuration fixtures (`device-info.json`, `device-mappings.json`) and
 * persisted command-store files (`toggle-light-commands.json`, `adjust-light-intensity-commands.json`).
 */
export class TempLightControlWorkspace {
  public readonly tempDir: string;
  public readonly lightCatalogFilePath: string;
  public readonly buttonMappingsFilePath: string;
  public readonly commandStoreFilePath: string;
  public readonly intensityCommandStoreFilePath: string;

  private constructor(tempDir: string) {
    this.tempDir = tempDir;
    this.lightCatalogFilePath = join(tempDir, 'device-info.json');
    this.buttonMappingsFilePath = join(tempDir, 'device-mappings.json');
    this.commandStoreFilePath = join(tempDir, 'toggle-light-commands.json');
    this.intensityCommandStoreFilePath = join(
      tempDir,
      'adjust-light-intensity-commands.json',
    );
  }

  public static async create(
    options: TempLightControlWorkspaceOptions = {},
  ): Promise<TempLightControlWorkspace> {
    const prefix = options.prefix ?? 'light-control-test-';
    const tempDir = await mkdtemp(join(tmpdir(), prefix));
    return new TempLightControlWorkspace(tempDir);
  }

  public async dispose(): Promise<void> {
    await rm(this.tempDir, { recursive: true, force: true });
  }

  public async writeLightCatalogFixture(
    lights: ReadonlyArray<LightCatalogFixtureEntry>,
  ): Promise<void> {
    const payload = {
      errors: [],
      data: lights.map((light) => {
        const entry: Record<string, unknown> = {
          id: light.id,
          metadata: {
            name: light.name,
          },
          on: {
            on: light.isOn ?? false,
          },
          type: 'light',
        };
        if (light.dimming !== undefined) {
          entry.dimming = light.dimming;
        }
        return entry;
      }),
    };
    await this.replaceFileContent(
      this.lightCatalogFilePath,
      JSON.stringify(payload, null, 2),
    );
  }

  public async writeRawLightCatalogFile(content: string): Promise<void> {
    await this.replaceFileContent(this.lightCatalogFilePath, content);
  }

  public async makeLightCatalogUnreadable(): Promise<void> {
    await this.replacePathWithDirectory(this.lightCatalogFilePath);
  }

  public async removeLightCatalogFile(): Promise<void> {
    await rm(this.lightCatalogFilePath, { recursive: true, force: true });
  }

  public async writeButtonMappingsFixture(
    mappings: ReadonlyArray<ButtonMappingFixtureEntry>,
  ): Promise<void> {
    const payload = mappings.map((mapping) => ({
      commandId: String(mapping.commandId),
      deviceId: mapping.deviceId ?? '',
      name: mapping.name,
    }));
    await this.replaceFileContent(
      this.buttonMappingsFilePath,
      JSON.stringify(payload, null, 2),
    );
  }

  public async writeRawButtonMappingsFile(content: string): Promise<void> {
    await this.replaceFileContent(this.buttonMappingsFilePath, content);
  }

  public async makeButtonMappingsUnreadable(): Promise<void> {
    await this.replacePathWithDirectory(this.buttonMappingsFilePath);
  }

  public async removeButtonMappingsFile(): Promise<void> {
    await rm(this.buttonMappingsFilePath, { recursive: true, force: true });
  }

  public async seedCommandStore(
    records: ReadonlyArray<PersistedToggleLightCommandRecord>,
  ): Promise<void> {
    await this.replaceFileContent(
      this.commandStoreFilePath,
      JSON.stringify(records, null, 2),
    );
  }

  public async readCommandStore(): Promise<
    ReadonlyArray<PersistedToggleLightCommandRecord>
  > {
    return this.readJsonRecordArray<PersistedToggleLightCommandRecord>(
      this.commandStoreFilePath,
    );
  }

  public async findPersistedCommand(
    commandId: string,
  ): Promise<PersistedToggleLightCommandRecord | undefined> {
    const records = await this.readCommandStore();
    return records.find((record) => record.commandId === commandId);
  }

  public async seedIntensityCommandStore(
    records: ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>,
  ): Promise<void> {
    await this.replaceFileContent(
      this.intensityCommandStoreFilePath,
      JSON.stringify(records, null, 2),
    );
  }

  public async readIntensityCommandStore(): Promise<
    ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>
  > {
    return this.readJsonRecordArray<PersistedAdjustLightIntensityCommandRecord>(
      this.intensityCommandStoreFilePath,
    );
  }

  public async findPersistedIntensityCommand(
    commandId: string,
  ): Promise<PersistedAdjustLightIntensityCommandRecord | undefined> {
    const records = await this.readIntensityCommandStore();
    return records.find((record) => record.commandId === commandId);
  }

  private async readJsonRecordArray<T>(
    filePath: string,
  ): Promise<ReadonlyArray<T>> {
    try {
      const raw = await readFile(filePath, 'utf-8');
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error(
          `Expected JSON array in ${filePath}, received ${typeof parsed}`,
        );
      }
      return parsed as ReadonlyArray<T>;
    } catch (error: unknown) {
      if (this.isNodeErrorWithCode(error, 'ENOENT')) {
        return [];
      }
      throw error;
    }
  }

  private async replaceFileContent(
    filePath: string,
    content: string,
  ): Promise<void> {
    await rm(filePath, { recursive: true, force: true });
    await writeFile(filePath, content, 'utf-8');
  }

  private async replacePathWithDirectory(targetPath: string): Promise<void> {
    await rm(targetPath, { recursive: true, force: true });
    await mkdir(targetPath);
  }

  private isNodeErrorWithCode(error: unknown, code: string): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { readonly code?: unknown }).code === code
    );
  }
}
