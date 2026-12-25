import { ButtonMappingDefinition } from '../../../domain/model/light-control/button-mapping-definition.vo';

/**
 * Outbound port for reading unresolved Button Mapping definitions from startup configuration.
 */
export interface ButtonMappingConfigurationPort {
  loadMappingDefinitions(): Promise<ReadonlyArray<ButtonMappingDefinition>>;
}
