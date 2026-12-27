export const DEFAULT_LIGHT_CATALOG_FILE_PATH = '.device_info/device-info.json';
export const DEFAULT_BUTTON_MAPPINGS_FILE_PATH =
  '.device_info/device-mappings.json';
export const DEFAULT_COMMAND_STORE_FILE_PATH =
  '.device_info/toggle-light-commands.json';
export const DEFAULT_INTENSITY_COMMAND_STORE_FILE_PATH =
  '.device_info/adjust-light-intensity-commands.json';

export interface EnvValueReader {
  get<T = string>(propertyPath: string): T | undefined;
}

export function resolveEnvString(
  configService: EnvValueReader,
  key: string,
  defaultValue: string,
): string {
  const value = configService.get<string>(key);
  if (value === undefined) {
    return defaultValue;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : defaultValue;
}

export function resolveOptionalEnvString(
  configService: EnvValueReader,
  key: string,
): string | undefined {
  const value = configService.get<string>(key);
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeHueBridgeBaseUrl(rawHost: string | undefined): string {
  if (rawHost === undefined) {
    return '';
  }
  const trimmed = rawHost.trim().replace(/\/+$/, '');
  if (trimmed.length === 0) {
    return '';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function resolveBooleanEnvFlag(
  configService: EnvValueReader,
  key: string,
  defaultValue = true,
): boolean {
  const value = resolveOptionalEnvString(configService, key);
  if (value === undefined) {
    return defaultValue;
  }
  return value.toLowerCase() !== 'false';
}

export function resolvePositiveIntEnv(
  configService: EnvValueReader,
  key: string,
  defaultValue: number,
): number {
  const value = resolveOptionalEnvString(configService, key);
  if (value === undefined || !/^\d+$/.test(value)) {
    return defaultValue;
  }
  const parsed = Number.parseInt(value, 10);
  return parsed > 0 && Number.isSafeInteger(parsed) ? parsed : defaultValue;
}

export function resolveMidiOutputEnabled(
  configService: EnvValueReader,
): boolean {
  return resolveBooleanEnvFlag(
    configService,
    'MIDI_OUTPUT_ENABLED',
    resolveBooleanEnvFlag(configService, 'MIDI_ENABLED', true),
  );
}
