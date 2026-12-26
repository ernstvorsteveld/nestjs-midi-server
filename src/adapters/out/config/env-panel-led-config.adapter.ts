import { IndicatorVelocity } from '../../../domain/model/midi-panel-feedback/indicator-velocity.vo';
import { LightStateSynchronizationInterval } from '../../../domain/model/midi-panel-feedback/light-state-synchronization-interval.vo';
import { MidiOutputDeviceFilter } from '../../../domain/model/midi-panel-feedback/midi-output-device-filter.vo';
import { SelfEchoSuppressionWindow } from '../../../domain/model/midi-panel-feedback/self-echo-suppression-window.vo';
import type {
  PanelLedConfigurationPort,
  PanelLedConfigurationSettings,
} from '../../../ports/out/midi-panel-feedback/panel-led-configuration.port';
import type { LoggerPort } from '../../../ports/out/shared/logger.port';

const BASE_10_INTEGER_PATTERN = /^-?\d+$/;

export interface EnvPanelLedConfigSource {
  readonly readLedOnVelocity?: () => string | undefined;
  readonly readLedOffVelocity?: () => string | undefined;
  readonly readTargetOutputDeviceFilter?: () => string | undefined;
  readonly readSelfEchoSuppressionMs?: () => string | undefined;
  readonly readLightStateSyncIntervalSeconds?: () => string | undefined;
}

/**
 * Driven adapter parsing LED On Velocity, LED Off Velocity, optional Target MIDI Output Device
 * name filter, Self-Echo Suppression Window, and Light State Synchronization Interval from
 * independent configuration readers with safe fallback defaults (127 / 0 / undefined / 250 ms / 10 s)
 * without failing startup.
 */
export class EnvPanelLedConfigAdapter implements PanelLedConfigurationPort {
  public constructor(
    private readonly configSource: EnvPanelLedConfigSource,
    private readonly logger: LoggerPort,
  ) {}

  public loadPanelLedConfiguration(): Promise<PanelLedConfigurationSettings> {
    const ledOnVelocity = this.resolveVelocity(
      this.configSource.readLedOnVelocity,
      IndicatorVelocity.DEFAULT_ON,
      'MIDI_PANEL_LED_ON_VELOCITY',
    );
    const ledOffVelocity = this.resolveVelocity(
      this.configSource.readLedOffVelocity,
      IndicatorVelocity.DEFAULT_OFF,
      'MIDI_PANEL_LED_OFF_VELOCITY',
    );
    const targetOutputDeviceFilter = this.resolveTargetOutputDeviceFilter(
      this.configSource.readTargetOutputDeviceFilter,
      'MIDI_PANEL_OUTPUT_DEVICE_FILTER',
    );
    const selfEchoSuppressionWindow = this.resolveSelfEchoSuppressionWindow(
      this.configSource.readSelfEchoSuppressionMs,
      'MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS',
    );
    const lightStateSynchronizationInterval =
      this.resolveLightStateSynchronizationInterval(
        this.configSource.readLightStateSyncIntervalSeconds,
        'MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS',
      );

    return Promise.resolve({
      ledOnVelocity,
      ledOffVelocity,
      targetOutputDeviceFilter,
      selfEchoSuppressionWindow,
      lightStateSynchronizationInterval,
    });
  }

  private resolveVelocity(
    readRawValue: (() => string | undefined) | undefined,
    defaultVelocity: IndicatorVelocity,
    fieldName: string,
  ): IndicatorVelocity {
    if (readRawValue === undefined) {
      return defaultVelocity;
    }

    let rawValue: string | undefined;
    try {
      rawValue = readRawValue();
    } catch (error: unknown) {
      this.logWarning(
        `Failed to read ${fieldName}; falling back to default (${defaultVelocity.value})`,
        error,
      );
      return defaultVelocity;
    }

    if (rawValue === undefined) {
      return defaultVelocity;
    }

    try {
      if (typeof rawValue !== 'string') {
        throw new Error(`${fieldName} must be a string`);
      }
      const trimmed = rawValue.trim();
      if (trimmed.length === 0 || !BASE_10_INTEGER_PATTERN.test(trimmed)) {
        throw new Error(
          `${fieldName} must be a base-10 integer between ${IndicatorVelocity.MIN_VALUE} and ${IndicatorVelocity.MAX_VALUE} inclusive`,
        );
      }
      return IndicatorVelocity.create(Number(trimmed));
    } catch (error: unknown) {
      this.logWarning(
        `Invalid ${fieldName} configuration; falling back to default (${defaultVelocity.value})`,
        error,
      );
      return defaultVelocity;
    }
  }

  private resolveTargetOutputDeviceFilter(
    readRawValue: (() => string | undefined) | undefined,
    fieldName: string,
  ): MidiOutputDeviceFilter | undefined {
    if (readRawValue === undefined) {
      return undefined;
    }

    let rawValue: string | undefined;
    try {
      rawValue = readRawValue();
    } catch (error: unknown) {
      this.logWarning(
        `Failed to read ${fieldName}; falling back to default (no filter; excluding loopback devices)`,
        error,
      );
      return undefined;
    }

    if (rawValue === undefined) {
      return undefined;
    }

    try {
      if (typeof rawValue !== 'string') {
        throw new Error(`${fieldName} must be a string`);
      }
      const trimmed = rawValue.trim();
      if (trimmed.length === 0) {
        return undefined;
      }
      return MidiOutputDeviceFilter.create(trimmed);
    } catch (error: unknown) {
      this.logWarning(
        `Invalid ${fieldName} configuration; falling back to default (no filter; excluding loopback devices)`,
        error,
      );
      return undefined;
    }
  }

  private resolveSelfEchoSuppressionWindow(
    readRawValue: (() => string | undefined) | undefined,
    fieldName: string,
  ): SelfEchoSuppressionWindow {
    const defaultWindow = SelfEchoSuppressionWindow.defaultWindow();
    if (readRawValue === undefined) {
      return defaultWindow;
    }

    let rawValue: string | undefined;
    try {
      rawValue = readRawValue();
    } catch (error: unknown) {
      this.logWarning(
        `Failed to read ${fieldName}; falling back to default (${defaultWindow.milliseconds}ms)`,
        error,
      );
      return defaultWindow;
    }

    if (rawValue === undefined) {
      return defaultWindow;
    }

    try {
      if (typeof rawValue !== 'string') {
        throw new Error(`${fieldName} must be a string`);
      }
      const trimmed = rawValue.trim();
      if (trimmed.length === 0 || !BASE_10_INTEGER_PATTERN.test(trimmed)) {
        throw new Error(
          `${fieldName} must be a non-negative base-10 integer in milliseconds`,
        );
      }
      const parsed = Number(trimmed);
      if (parsed === 0) {
        return SelfEchoSuppressionWindow.disabled();
      }
      return SelfEchoSuppressionWindow.create(parsed);
    } catch (error: unknown) {
      this.logWarning(
        `Invalid ${fieldName} configuration; falling back to default (${defaultWindow.milliseconds}ms)`,
        error,
      );
      return defaultWindow;
    }
  }

  private resolveLightStateSynchronizationInterval(
    readRawValue: (() => string | undefined) | undefined,
    fieldName: string,
  ): LightStateSynchronizationInterval {
    const defaultInterval = LightStateSynchronizationInterval.defaultInterval();
    if (readRawValue === undefined) {
      return defaultInterval;
    }

    let rawValue: string | undefined;
    try {
      rawValue = readRawValue();
    } catch (error: unknown) {
      this.logWarning(
        `Failed to read ${fieldName}; falling back to default (${defaultInterval.seconds}s)`,
        error,
      );
      return defaultInterval;
    }

    if (rawValue === undefined) {
      return defaultInterval;
    }

    try {
      if (typeof rawValue !== 'string') {
        throw new Error(`${fieldName} must be a string`);
      }
      const trimmed = rawValue.trim();
      if (trimmed.length === 0 || !BASE_10_INTEGER_PATTERN.test(trimmed)) {
        throw new Error(
          `${fieldName} must be a non-negative base-10 integer in seconds`,
        );
      }
      const parsed = Number(trimmed);
      if (parsed === 0) {
        return LightStateSynchronizationInterval.disabled();
      }
      return LightStateSynchronizationInterval.create(parsed);
    } catch (error: unknown) {
      this.logWarning(
        `Invalid ${fieldName} configuration; falling back to default (${defaultInterval.seconds}s)`,
        error,
      );
      return defaultInterval;
    }
  }

  private logWarning(message: string, error: unknown): void {
    const detail = error instanceof Error ? error.message : String(error);
    this.logger.warn(`[EnvPanelLedConfigAdapter] ${message}: ${detail}`);
  }
}
