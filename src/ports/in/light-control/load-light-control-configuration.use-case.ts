import { ButtonMapping } from '../../../domain/model/light-control/button-mapping.vo';
import { HoldThreshold } from '../../../domain/model/light-control/hold-threshold.vo';
import { HueLight } from '../../../domain/model/light-control/hue-light.entity';
import { IntensityButtonMapping } from '../../../domain/model/light-control/intensity-button-mapping.vo';
import { IntensityStep } from '../../../domain/model/light-control/intensity-step.vo';

export const LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE = Symbol(
  'LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE',
);

export interface LoadedLightControlConfiguration {
  readonly lights: ReadonlyArray<HueLight>;
  readonly mappings: ReadonlyArray<ButtonMapping>;
  readonly intensityButtonMapping: IntensityButtonMapping;
  readonly intensityStep: IntensityStep;
  readonly holdThreshold: HoldThreshold;
}

/**
 * Inbound port for loading the Light Catalog, resolving Button Mappings, and loading intensity control configuration at startup.
 */
export interface LoadLightControlConfigurationUseCase {
  execute(): Promise<LoadedLightControlConfiguration>;
}
