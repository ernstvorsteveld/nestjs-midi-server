import { ButtonMappingDefinition } from '../../model/light-control/button-mapping-definition.vo';
import { ButtonMapping } from '../../model/light-control/button-mapping.vo';
import { HueLight } from '../../model/light-control/hue-light.entity';
import { IntensityButtonMapping } from '../../model/light-control/intensity-button-mapping.vo';

/**
 * Pure stateless Domain Service resolving startup Button Mapping definitions against loaded Hue Lights by light name
 * while excluding any Button Identifiers reserved by the active IntensityButtonMapping.
 */
export class ButtonMappingResolver {
  public resolve(
    lights: ReadonlyArray<HueLight>,
    definitions: ReadonlyArray<ButtonMappingDefinition>,
    intensityButtonMapping: IntensityButtonMapping = IntensityButtonMapping.defaultMapping(),
  ): ReadonlyArray<ButtonMapping> {
    const lightsByName = new Map<string, HueLight>();
    for (const light of lights) {
      if (!lightsByName.has(light.name.value)) {
        lightsByName.set(light.name.value, light);
      }
    }

    const resolvedMappings: ButtonMapping[] = [];
    const seenButtonIds = new Set<number>();

    for (const definition of definitions) {
      if (intensityButtonMapping.containsButtonId(definition.buttonId)) {
        continue;
      }
      const matchedLight = lightsByName.get(definition.targetLightName.value);
      if (!matchedLight) {
        continue;
      }
      if (seenButtonIds.has(definition.buttonId.value)) {
        continue;
      }
      seenButtonIds.add(definition.buttonId.value);
      resolvedMappings.push(
        ButtonMapping.create(
          definition.buttonId,
          matchedLight.lightId,
          matchedLight.name,
        ),
      );
    }

    return resolvedMappings;
  }
}
