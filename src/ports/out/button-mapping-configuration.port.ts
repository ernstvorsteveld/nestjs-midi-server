import { ButtonMappingDefinition } from '../../domain/model/button-mapping-definition.vo';

export const BUTTON_MAPPING_CONFIGURATION_PORT = Symbol(
  'BUTTON_MAPPING_CONFIGURATION_PORT',
);

/**
 * Outbound port for reading unresolved Button Mapping definitions from startup configuration.
 */
export interface ButtonMappingConfigurationPort {
  loadMappingDefinitions(): Promise<ReadonlyArray<ButtonMappingDefinition>>;
}
