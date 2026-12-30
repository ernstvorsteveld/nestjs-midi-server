import { ButtonId } from '../shared/button-id.vo';
import { LightId } from '../shared/light-id.vo';
import { LightState } from '../shared/light-state.vo';
import { ButtonMapping } from './button-mapping.vo';
import { InvalidLightCatalogError, LightNotFoundError } from './errors';
import { HoldThreshold } from './hold-threshold.vo';
import { HueLight } from './hue-light.entity';
import { IntensityButtonMapping } from './intensity-button-mapping.vo';
import { IntensityDirection } from './intensity-direction.vo';
import { IntensityStep } from './intensity-step.vo';
import { LightIntensityRampPlan } from './light-intensity-ramp-plan.vo';
import { LightIntensity } from './light-intensity.vo';
import { MinimumDimLevel } from './minimum-dim-level.vo';

/**
 * Aggregate Root owning the configured HueLight child entities, resolved active ButtonMappings,
 * active IntensityButtonMapping, and configured IntensityStep.
 */
export class LightCatalog {
  private readonly _lights: ReadonlyArray<HueLight>;
  private readonly _lightsById: ReadonlyMap<string, HueLight>;
  private readonly _mappings: ReadonlyArray<ButtonMapping>;
  private readonly _mappingsByButtonId: ReadonlyMap<number, ButtonMapping>;
  private readonly _intensityButtonMapping: IntensityButtonMapping;
  private readonly _intensityStep: IntensityStep;
  private readonly _holdThreshold: HoldThreshold;

  private constructor(
    lights: ReadonlyArray<HueLight>,
    lightsById: ReadonlyMap<string, HueLight>,
    mappings: ReadonlyArray<ButtonMapping>,
    mappingsByButtonId: ReadonlyMap<number, ButtonMapping>,
    intensityButtonMapping: IntensityButtonMapping,
    intensityStep: IntensityStep,
    holdThreshold: HoldThreshold,
  ) {
    this._lights = lights;
    this._lightsById = lightsById;
    this._mappings = mappings;
    this._mappingsByButtonId = mappingsByButtonId;
    this._intensityButtonMapping = intensityButtonMapping;
    this._intensityStep = intensityStep;
    this._holdThreshold = holdThreshold;
  }

  public static create(
    lights: ReadonlyArray<HueLight>,
    mappings: ReadonlyArray<ButtonMapping>,
    intensityButtonMapping: IntensityButtonMapping = IntensityButtonMapping.defaultMapping(),
    intensityStep: IntensityStep = IntensityStep.DEFAULT,
    holdThreshold: HoldThreshold = HoldThreshold.DEFAULT,
  ): LightCatalog {
    const copiedLights = [...lights];
    const copiedMappings = [...mappings];

    const lightsById = new Map<string, HueLight>();
    for (const light of copiedLights) {
      if (lightsById.has(light.lightId.value)) {
        throw new InvalidLightCatalogError(
          `Duplicate Hue Light identifier in LightCatalog: ${light.lightId.value}`,
        );
      }
      lightsById.set(light.lightId.value, light);
    }

    const mappingsByButtonId = new Map<number, ButtonMapping>();
    for (const mapping of copiedMappings) {
      if (!lightsById.has(mapping.lightId.value)) {
        throw new LightNotFoundError(
          `ButtonMapping for button ${mapping.buttonId.value} references unknown Hue Light identifier: ${mapping.lightId.value}`,
        );
      }
      if (mappingsByButtonId.has(mapping.buttonId.value)) {
        throw new InvalidLightCatalogError(
          `Duplicate ButtonMapping for button identifier: ${mapping.buttonId.value}`,
        );
      }
      if (intensityButtonMapping.containsButtonId(mapping.buttonId)) {
        throw new InvalidLightCatalogError(
          `ButtonMapping for button ${mapping.buttonId.value} collides with active IntensityButtonMapping`,
        );
      }
      mappingsByButtonId.set(mapping.buttonId.value, mapping);
    }

    return new LightCatalog(
      copiedLights,
      lightsById,
      copiedMappings,
      mappingsByButtonId,
      intensityButtonMapping,
      intensityStep,
      holdThreshold,
    );
  }

  public static reconstitute(
    lights: ReadonlyArray<HueLight>,
    mappings: ReadonlyArray<ButtonMapping>,
    intensityButtonMapping: IntensityButtonMapping = IntensityButtonMapping.defaultMapping(),
    intensityStep: IntensityStep = IntensityStep.DEFAULT,
    holdThreshold: HoldThreshold = HoldThreshold.DEFAULT,
  ): LightCatalog {
    return LightCatalog.create(
      lights,
      mappings,
      intensityButtonMapping,
      intensityStep,
      holdThreshold,
    );
  }

  public static empty(): LightCatalog {
    return LightCatalog.create([], []);
  }

  public get lights(): ReadonlyArray<HueLight> {
    return [...this._lights];
  }

  public get mappings(): ReadonlyArray<ButtonMapping> {
    return [...this._mappings];
  }

  public get intensityButtonMapping(): IntensityButtonMapping {
    return this._intensityButtonMapping;
  }

  public get intensityStep(): IntensityStep {
    return this._intensityStep;
  }

  public get holdThreshold(): HoldThreshold {
    return this._holdThreshold;
  }

  public findMappingByButtonId(buttonId: ButtonId): ButtonMapping | undefined {
    return this._mappingsByButtonId.get(buttonId.value);
  }

  public findIntensityDirectionByButtonId(
    buttonId: ButtonId,
  ): IntensityDirection | undefined {
    return this._intensityButtonMapping.findDirectionByButtonId(buttonId);
  }

  public findLightById(lightId: LightId): HueLight | undefined {
    return this._lightsById.get(lightId.value);
  }

  public determineNextLightState(
    lightId: LightId,
    currentState: LightState,
  ): LightState {
    const light = this._lightsById.get(lightId.value);
    if (!light) {
      throw new LightNotFoundError(
        `Hue Light not found in LightCatalog: ${lightId.value}`,
      );
    }
    return light.determineNextLightState(currentState);
  }

  public calculateAdjustedIntensity(
    lightId: LightId,
    currentIntensity: LightIntensity,
    direction: IntensityDirection,
    effectiveMinimumDimLevel: MinimumDimLevel,
  ): LightIntensity {
    const light = this.findLightById(lightId);
    if (!light) {
      throw new LightNotFoundError(
        `Hue Light not found in LightCatalog: ${lightId.value}`,
      );
    }
    return light.calculateAdjustedIntensity(
      currentIntensity,
      direction,
      this._intensityStep,
      effectiveMinimumDimLevel,
    );
  }

  public planLightIntensityRamp(
    lightId: LightId,
    currentIntensity: LightIntensity,
    effectiveMinimumDimLevel: MinimumDimLevel,
    previousDirection: IntensityDirection | undefined,
  ): LightIntensityRampPlan {
    const light = this.findLightById(lightId);
    if (!light) {
      throw new LightNotFoundError(
        `Hue Light not found in LightCatalog: ${lightId.value}`,
      );
    }
    return light.planLightIntensityRamp(
      currentIntensity,
      effectiveMinimumDimLevel,
      previousDirection,
    );
  }
}
