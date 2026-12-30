import { HoldThreshold } from '../../../domain/model/light-control/hold-threshold.vo';
import { IntensityButtonMapping } from '../../../domain/model/light-control/intensity-button-mapping.vo';
import { IntensityStep } from '../../../domain/model/light-control/intensity-step.vo';

export interface LoadedIntensityControlConfiguration {
  readonly intensityButtonMapping: IntensityButtonMapping;
  readonly intensityStep: IntensityStep;
  readonly holdThreshold: HoldThreshold;
}

/**
 * Outbound port for loading the Intensity Button Mapping and Intensity Step at startup.
 */
export interface IntensityControlConfigurationPort {
  loadIntensityControlConfiguration(): Promise<LoadedIntensityControlConfiguration>;
}
