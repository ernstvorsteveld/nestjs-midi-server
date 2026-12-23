import { IntensityButtonMapping } from '../../domain/model/intensity-button-mapping.vo';
import { IntensityStep } from '../../domain/model/intensity-step.vo';

export const INTENSITY_CONTROL_CONFIGURATION_PORT = Symbol(
  'INTENSITY_CONTROL_CONFIGURATION_PORT',
);

export interface LoadedIntensityControlConfiguration {
  readonly intensityButtonMapping: IntensityButtonMapping;
  readonly intensityStep: IntensityStep;
}

/**
 * Outbound port for loading the Intensity Button Mapping and Intensity Step at startup.
 */
export interface IntensityControlConfigurationPort {
  loadIntensityControlConfiguration(): Promise<LoadedIntensityControlConfiguration>;
}
