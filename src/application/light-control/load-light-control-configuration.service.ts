import { LightCatalog } from '../../domain/model/light-control/light-catalog.aggregate';
import { ButtonMappingResolver } from '../../domain/services/light-control/button-mapping-resolver.service';
import type {
  LoadedLightControlConfiguration,
  LoadLightControlConfigurationUseCase,
} from '../../ports/in/light-control/load-light-control-configuration.use-case';
import type { ButtonMappingConfigurationPort } from '../../ports/out/light-control/button-mapping-configuration.port';
import type { IntensityControlConfigurationPort } from '../../ports/out/light-control/intensity-control-configuration.port';
import type { LightCatalogConfigurationPort } from '../../ports/out/light-control/light-catalog-configuration.port';
import type { LightCatalogRepository } from '../../ports/out/light-control/light-catalog.repository';

/**
 * Application service orchestrating startup Light Catalog, Button Mapping, and Intensity Control configuration loading.
 */
export class LoadLightControlConfigurationService
  implements LoadLightControlConfigurationUseCase
{
  public constructor(
    private readonly lightCatalogConfigPort: LightCatalogConfigurationPort,
    private readonly buttonMappingConfigPort: ButtonMappingConfigurationPort,
    private readonly intensityControlConfigPort: IntensityControlConfigurationPort,
    private readonly buttonMappingResolver: ButtonMappingResolver,
    private readonly lightCatalogRepository: LightCatalogRepository,
  ) {}

  public async execute(): Promise<LoadedLightControlConfiguration> {
    const lights = await this.lightCatalogConfigPort.loadLights();
    const mappingDefinitions =
      await this.buttonMappingConfigPort.loadMappingDefinitions();
    const { intensityButtonMapping, intensityStep, holdThreshold } =
      await this.intensityControlConfigPort.loadIntensityControlConfiguration();
    const resolvedMappings = this.buttonMappingResolver.resolve(
      lights,
      mappingDefinitions,
      intensityButtonMapping,
    );
    const catalog = LightCatalog.create(
      lights,
      resolvedMappings,
      intensityButtonMapping,
      intensityStep,
      holdThreshold,
    );
    await this.lightCatalogRepository.save(catalog);

    return {
      lights: catalog.lights,
      mappings: catalog.mappings,
      intensityButtonMapping: catalog.intensityButtonMapping,
      intensityStep: catalog.intensityStep,
      holdThreshold: catalog.holdThreshold,
    };
  }
}
