import { HueLight } from '../../domain/model/hue-light.entity';

export const LIGHT_CATALOG_CONFIGURATION_PORT = Symbol(
  'LIGHT_CATALOG_CONFIGURATION_PORT',
);

/**
 * Outbound port for reading configured Hue Lights from startup configuration.
 */
export interface LightCatalogConfigurationPort {
  loadLights(): Promise<ReadonlyArray<HueLight>>;
}
