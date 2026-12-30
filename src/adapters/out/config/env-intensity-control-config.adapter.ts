import { HoldThreshold } from '../../../domain/model/light-control/hold-threshold.vo';
import { IntensityButtonMapping } from '../../../domain/model/light-control/intensity-button-mapping.vo';
import { IntensityStep } from '../../../domain/model/light-control/intensity-step.vo';
import { ButtonId } from '../../../domain/model/shared/button-id.vo';
import type {
  IntensityControlConfigurationPort,
  LoadedIntensityControlConfiguration,
} from '../../../ports/out/light-control/intensity-control-configuration.port';
import type { LoggerPort } from '../../../ports/out/shared/logger.port';

const BASE_10_INTEGER_PATTERN = /^-?\d+$/;

export interface EnvIntensityControlRawConfig {
  readonly rawIncreaseButtonId?: string;
  readonly rawDecreaseButtonId?: string;
  readonly rawIntensityStep?: string;
  readonly rawHoldThresholdMs?: string;
  readonly readHoldThresholdMs?: () => string | undefined;
}

export type EnvIntensityControlConfigSource =
  | EnvIntensityControlRawConfig
  | (() => EnvIntensityControlRawConfig);

/**
 * Driven adapter parsing Intensity Button Mapping, Intensity Step, and Hold Threshold from injected raw
 * configuration strings with safe independent fallbacks to defaults (36/37, 10%, and 400 ms) without failing startup.
 */
export class EnvIntensityControlConfigAdapter
  implements IntensityControlConfigurationPort
{
  private readonly readRawConfig: () => EnvIntensityControlRawConfig;

  public constructor(
    configSource: EnvIntensityControlConfigSource,
    private readonly logger: LoggerPort,
  ) {
    this.readRawConfig =
      typeof configSource === 'function' ? configSource : () => configSource;
  }

  public loadIntensityControlConfiguration(): Promise<LoadedIntensityControlConfiguration> {
    let rawConfig: EnvIntensityControlRawConfig;
    try {
      rawConfig = this.readRawConfig();
    } catch (error: unknown) {
      this.logWarning(
        'Failed to read intensity control configuration; falling back to defaults (36/37, 10%, 400 ms)',
        error,
      );
      return Promise.resolve({
        intensityButtonMapping: IntensityButtonMapping.defaultMapping(),
        intensityStep: IntensityStep.DEFAULT,
        holdThreshold: HoldThreshold.DEFAULT,
      });
    }

    const intensityButtonMapping =
      this.resolveIntensityButtonMapping(rawConfig);
    const intensityStep = this.resolveIntensityStep(rawConfig.rawIntensityStep);
    const holdThreshold = this.resolveHoldThreshold(rawConfig);

    return Promise.resolve({
      intensityButtonMapping,
      intensityStep,
      holdThreshold,
    });
  }

  private resolveIntensityButtonMapping(
    rawConfig: EnvIntensityControlRawConfig,
  ): IntensityButtonMapping {
    try {
      const increaseButtonId = this.parseButtonId(
        rawConfig.rawIncreaseButtonId,
        IntensityButtonMapping.DEFAULT_INCREASE_BUTTON_ID,
        'INTENSITY_INCREASE_BUTTON_ID',
      );
      const decreaseButtonId = this.parseButtonId(
        rawConfig.rawDecreaseButtonId,
        IntensityButtonMapping.DEFAULT_DECREASE_BUTTON_ID,
        'INTENSITY_DECREASE_BUTTON_ID',
      );
      return IntensityButtonMapping.create(increaseButtonId, decreaseButtonId);
    } catch (error: unknown) {
      this.logWarning(
        'Invalid Intensity Button Mapping configuration; falling back to default (36/37)',
        error,
      );
      return IntensityButtonMapping.defaultMapping();
    }
  }

  private parseButtonId(
    rawValue: string | undefined,
    defaultButtonId: ButtonId,
    fieldName: string,
  ): ButtonId {
    if (rawValue === undefined) {
      return defaultButtonId;
    }
    if (typeof rawValue !== 'string') {
      throw new Error(`${fieldName} must be a string`);
    }
    const trimmed = rawValue.trim();
    if (trimmed.length === 0 || !BASE_10_INTEGER_PATTERN.test(trimmed)) {
      throw new Error(
        `${fieldName} must be a base-10 integer between 0 and 127 inclusive`,
      );
    }
    return ButtonId.create(Number(trimmed));
  }

  private resolveIntensityStep(rawStep: string | undefined): IntensityStep {
    if (rawStep === undefined) {
      return IntensityStep.DEFAULT;
    }
    try {
      if (typeof rawStep !== 'string') {
        throw new Error('INTENSITY_STEP must be a string');
      }
      const trimmed = rawStep.trim();
      if (trimmed.length === 0) {
        throw new Error('INTENSITY_STEP must not be blank');
      }
      return IntensityStep.create(Number(trimmed));
    } catch (error: unknown) {
      this.logWarning(
        'Invalid Intensity Step configuration; falling back to default (10%)',
        error,
      );
      return IntensityStep.DEFAULT;
    }
  }

  private resolveHoldThreshold(
    rawConfig: EnvIntensityControlRawConfig,
  ): HoldThreshold {
    try {
      const rawValue = rawConfig.readHoldThresholdMs
        ? rawConfig.readHoldThresholdMs()
        : rawConfig.rawHoldThresholdMs;
      if (rawValue === undefined) {
        return HoldThreshold.DEFAULT;
      }
      if (typeof rawValue !== 'string') {
        throw new Error('HOLD_THRESHOLD_MS must be a string');
      }
      const trimmed = rawValue.trim();
      if (trimmed.length === 0 || !BASE_10_INTEGER_PATTERN.test(trimmed)) {
        throw new Error(
          `HOLD_THRESHOLD_MS must be a base-10 integer between ${HoldThreshold.MIN_MS} and ${HoldThreshold.MAX_MS} inclusive`,
        );
      }
      return HoldThreshold.create(Number(trimmed));
    } catch (error: unknown) {
      this.logWarning(
        `Invalid or unreadable HOLD_THRESHOLD_MS configuration; falling back to default (${HoldThreshold.DEFAULT_MS} ms)`,
        error,
      );
      return HoldThreshold.DEFAULT;
    }
  }

  private logWarning(message: string, error: unknown): void {
    const detail = error instanceof Error ? error.message : String(error);
    this.logger.warn(`[EnvIntensityControlConfigAdapter] ${message}: ${detail}`);
  }
}
