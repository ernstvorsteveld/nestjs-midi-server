import { HueLight } from '../../../domain/model/light-control/hue-light.entity';

/**
 * Outbound port for reading configured Hue Lights from startup configuration.
 */
export interface LightCatalogConfigurationPort {
  loadLights(): Promise<ReadonlyArray<HueLight>>;
}
