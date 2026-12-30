import { LightControlTestHarness } from '../../../support/wiring';

describe('LoadLightControlConfigurationUseCase (Inbound Port)', () => {
  let support: LightControlTestHarness | undefined;

  const requireSupport = (): LightControlTestHarness => {
    if (!support) {
      throw new Error('LightControlTestHarness was not initialized');
    }
    return support;
  };

  beforeEach(async () => {
    support = await LightControlTestHarness.create();
  });

  afterEach(async () => {
    if (support) {
      await support.dispose();
      support = undefined;
    }
  });

  it('loads the Light Catalog with each configured Hue Light identifier and name (EARS 1.1)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: false },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: true },
    ]);
    await testSupport.writeButtonMappingsFixture([]);

    const configuration =
      await testSupport.loadLightControlConfigurationUseCase.execute();

    expect(
      configuration.lights.map((light) => ({
        lightId: light.lightId.value,
        lightName: light.name.value,
      })),
    ).toEqual([
      { lightId: 'hue-light-1', lightName: 'Desk Lamp' },
      { lightId: 'hue-light-2', lightName: 'Studio Ceiling' },
    ]);
    expect(configuration.mappings).toEqual([]);
  });

  it('loads Button Mappings and associates each Button Identifier with its matching Hue Light by light name (EARS 1.2)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp' },
      { id: 'hue-light-2', name: 'Studio Ceiling' },
      { id: 'hue-light-3', name: 'Unmapped Backlight' },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 0, name: 'Desk Lamp', deviceId: '' },
      { commandId: 127, name: 'Studio Ceiling', deviceId: '' },
    ]);

    const configuration =
      await testSupport.loadLightControlConfigurationUseCase.execute();

    expect(
      configuration.lights.map((light) => ({
        lightId: light.lightId.value,
        lightName: light.name.value,
      })),
    ).toEqual([
      { lightId: 'hue-light-1', lightName: 'Desk Lamp' },
      { lightId: 'hue-light-2', lightName: 'Studio Ceiling' },
      { lightId: 'hue-light-3', lightName: 'Unmapped Backlight' },
    ]);
    expect(
      configuration.mappings.map((mapping) => ({
        buttonId: mapping.buttonId.value,
        lightId: mapping.lightId.value,
        lightName: mapping.lightName.value,
      })),
    ).toEqual([
      { buttonId: 0, lightId: 'hue-light-1', lightName: 'Desk Lamp' },
      { buttonId: 127, lightId: 'hue-light-2', lightName: 'Studio Ceiling' },
    ]);
  });

  it('treats a Button Mapping referencing a light name absent from the Light Catalog as unmapped without failing startup (EARS 1.3)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp' },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Unknown Kitchen Light' },
    ]);

    const configuration =
      await testSupport.loadLightControlConfigurationUseCase.execute();

    expect(
      configuration.lights.map((light) => ({
        lightId: light.lightId.value,
        lightName: light.name.value,
      })),
    ).toEqual([{ lightId: 'hue-light-1', lightName: 'Desk Lamp' }]);
    expect(
      configuration.mappings.map((mapping) => ({
        buttonId: mapping.buttonId.value,
        lightId: mapping.lightId.value,
        lightName: mapping.lightName.value,
      })),
    ).toEqual([
      { buttonId: 64, lightId: 'hue-light-1', lightName: 'Desk Lamp' },
    ]);
  });

  describe('when Light Catalog configuration is missing, unreadable, or malformed (EARS 1.4)', () => {
    it('starts with an empty Light Catalog and empty mappings when device-info.json is missing (EARS 1.4)', async () => {
      const testSupport = requireSupport();
      await testSupport.removeLightCatalogFile();
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
      ]);

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(configuration.lights).toEqual([]);
      expect(configuration.mappings).toEqual([]);
    });

    it('starts with an empty Light Catalog and empty mappings when device-info.json is unreadable (EARS 1.4)', async () => {
      const testSupport = requireSupport();
      await testSupport.makeLightCatalogUnreadable();
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
      ]);

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(configuration.lights).toEqual([]);
      expect(configuration.mappings).toEqual([]);
    });

    it('starts with an empty Light Catalog and empty mappings when device-info.json contains invalid JSON (EARS 1.4)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeRawLightCatalogFile('{ invalid json');
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
      ]);

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(configuration.lights).toEqual([]);
      expect(configuration.mappings).toEqual([]);
    });

    it('starts with an empty Light Catalog and empty mappings when device-info.json is malformed (EARS 1.4)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeRawLightCatalogFile(
        JSON.stringify({ unexpectedField: 'not-a-clip-v2-catalog' }),
      );
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
      ]);

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(configuration.lights).toEqual([]);
      expect(configuration.mappings).toEqual([]);
    });
  });

  describe('when Button Mapping configuration is missing, unreadable, or invalid (EARS 1.5)', () => {
    it('starts with empty Button Mappings while still loading the Light Catalog when device-mappings.json is missing (EARS 1.5)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp' },
      ]);
      await testSupport.removeButtonMappingsFile();

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(
        configuration.lights.map((light) => ({
          lightId: light.lightId.value,
          lightName: light.name.value,
        })),
      ).toEqual([{ lightId: 'hue-light-1', lightName: 'Desk Lamp' }]);
      expect(configuration.mappings).toEqual([]);
    });

    it('starts with empty Button Mappings while still loading the Light Catalog when device-mappings.json is unreadable (EARS 1.5)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp' },
      ]);
      await testSupport.makeButtonMappingsUnreadable();

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(
        configuration.lights.map((light) => ({
          lightId: light.lightId.value,
          lightName: light.name.value,
        })),
      ).toEqual([{ lightId: 'hue-light-1', lightName: 'Desk Lamp' }]);
      expect(configuration.mappings).toEqual([]);
    });

    it('starts with empty Button Mappings while still loading the Light Catalog when device-mappings.json contains invalid JSON (EARS 1.5)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp' },
      ]);
      await testSupport.writeRawButtonMappingsFile('[invalid json');

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(
        configuration.lights.map((light) => ({
          lightId: light.lightId.value,
          lightName: light.name.value,
        })),
      ).toEqual([{ lightId: 'hue-light-1', lightName: 'Desk Lamp' }]);
      expect(configuration.mappings).toEqual([]);
    });

    it('starts with empty Button Mappings while still loading the Light Catalog when device-mappings.json is malformed (EARS 1.5)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp' },
      ]);
      await testSupport.writeRawButtonMappingsFile(
        JSON.stringify({ unexpectedField: 'not-an-array' }),
      );

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(
        configuration.lights.map((light) => ({
          lightId: light.lightId.value,
          lightName: light.name.value,
        })),
      ).toEqual([{ lightId: 'hue-light-1', lightName: 'Desk Lamp' }]);
      expect(configuration.mappings).toEqual([]);
    });
  });

  describe('dimming capability loading (EARS 5.1)', () => {
    it('preserves each Hue Light dimming capability, explicit Minimum Dim Level, default 1% when omitted, safe 1% fallback when malformed/out-of-range, and non-dimmable markers without failing startup (EARS 5.1)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        {
          id: 'hue-dimmable-explicit',
          name: 'Desk Lamp',
          dimming: { brightness: 75, min_dim_level: 5.0 },
        },
        {
          id: 'hue-dimmable-fractional',
          name: 'Reading Lamp',
          dimming: { brightness: 40, min_dim_level: 0.2 },
        },
        {
          id: 'hue-dimmable-default-omitted',
          name: 'Hallway Light',
          dimming: { brightness: 80 },
        },
        {
          id: 'hue-dimmable-default-null',
          name: 'Entryway Light',
          dimming: { brightness: 50, min_dim_level: null },
        },
        {
          id: 'hue-dimmable-zero-min',
          name: 'Malformed Zero Min',
          dimming: { brightness: 50, min_dim_level: 0 },
        },
        {
          id: 'hue-dimmable-negative-min',
          name: 'Malformed Negative Min',
          dimming: { brightness: 50, min_dim_level: -2 },
        },
        {
          id: 'hue-dimmable-over-max-min',
          name: 'Malformed Over Max Min',
          dimming: { brightness: 50, min_dim_level: 105 },
        },
        {
          id: 'hue-dimmable-string-min',
          name: 'Malformed String Min',
          dimming: { brightness: 50, min_dim_level: 'bad' },
        },
        {
          id: 'hue-non-dimmable-absent',
          name: 'Smart Plug',
        },
        {
          id: 'hue-non-dimmable-array',
          name: 'Array Dimming Light',
          dimming: [],
        },
      ]);
      await testSupport.writeButtonMappingsFixture([]);

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(
        configuration.lights.map((light) => ({
          lightId: light.lightId.value,
          isDimmable: light.dimmingCapability.isDimmable,
          minimumDimLevel: light.dimmingCapability.minimumDimLevel?.value,
        })),
      ).toEqual([
        {
          lightId: 'hue-dimmable-explicit',
          isDimmable: true,
          minimumDimLevel: 5,
        },
        {
          lightId: 'hue-dimmable-fractional',
          isDimmable: true,
          minimumDimLevel: 0.2,
        },
        {
          lightId: 'hue-dimmable-default-omitted',
          isDimmable: true,
          minimumDimLevel: 1,
        },
        {
          lightId: 'hue-dimmable-default-null',
          isDimmable: true,
          minimumDimLevel: 1,
        },
        {
          lightId: 'hue-dimmable-zero-min',
          isDimmable: true,
          minimumDimLevel: 1,
        },
        {
          lightId: 'hue-dimmable-negative-min',
          isDimmable: true,
          minimumDimLevel: 1,
        },
        {
          lightId: 'hue-dimmable-over-max-min',
          isDimmable: true,
          minimumDimLevel: 1,
        },
        {
          lightId: 'hue-dimmable-string-min',
          isDimmable: true,
          minimumDimLevel: 1,
        },
        {
          lightId: 'hue-non-dimmable-absent',
          isDimmable: false,
          minimumDimLevel: undefined,
        },
        {
          lightId: 'hue-non-dimmable-array',
          isDimmable: false,
          minimumDimLevel: undefined,
        },
      ]);
    });
  });

  describe('intensity button mapping configuration (EARS 5.2, 5.4)', () => {
    it('loads default Intensity Button Mapping (36 for INCREASE, 37 for DECREASE) when omitted (EARS 5.2)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp' },
      ]);
      await testSupport.writeButtonMappingsFixture([]);

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(
        configuration.intensityButtonMapping.increaseButtonId.value,
      ).toBe(36);
      expect(
        configuration.intensityButtonMapping.decreaseButtonId.value,
      ).toBe(37);
    });

    it.each([
      {
        label: 'custom mid-range distinct buttons (68 / 69)',
        rawIncreaseButtonId: '68',
        rawDecreaseButtonId: '69',
        expectedIncrease: 68,
        expectedDecrease: 69,
      },
      {
        label: 'boundary distinct buttons (0 / 127)',
        rawIncreaseButtonId: '0',
        rawDecreaseButtonId: '127',
        expectedIncrease: 0,
        expectedDecrease: 127,
      },
      {
        label: 'trimmed integer strings (" 72 " / " 73 ")',
        rawIncreaseButtonId: ' 72 ',
        rawDecreaseButtonId: ' 73 ',
        expectedIncrease: 72,
        expectedDecrease: 73,
      },
    ])(
      'loads custom distinct Intensity Button Mapping for $label (EARS 5.2)',
      async ({
        rawIncreaseButtonId,
        rawDecreaseButtonId,
        expectedIncrease,
        expectedDecrease,
      }) => {
        const testSupport = requireSupport();
        testSupport.setIntensityControlConfigOverrides({
          rawIncreaseButtonId,
          rawDecreaseButtonId,
        });
        await testSupport.writeLightCatalogFixture([
          { id: 'hue-light-1', name: 'Desk Lamp' },
        ]);
        await testSupport.writeButtonMappingsFixture([]);

        const configuration =
          await testSupport.loadLightControlConfigurationUseCase.execute();

        expect(
          configuration.intensityButtonMapping.increaseButtonId.value,
        ).toBe(expectedIncrease);
        expect(
          configuration.intensityButtonMapping.decreaseButtonId.value,
        ).toBe(expectedDecrease);
      },
    );

    it.each([
      {
        label: 'unreadable intensity config',
        overrides: { unreadable: true },
      },
      {
        label: 'blank increase and decrease values',
        overrides: { rawIncreaseButtonId: '   ', rawDecreaseButtonId: '   ' },
      },
      {
        label: 'non-integer decimal button identifier (36.5)',
        overrides: { rawIncreaseButtonId: '36.5', rawDecreaseButtonId: '69' },
      },
      {
        label: 'non-numeric button identifier ("abc")',
        overrides: { rawIncreaseButtonId: '68', rawDecreaseButtonId: 'abc' },
      },
      {
        label: 'negative out-of-range button identifier (-1)',
        overrides: { rawIncreaseButtonId: '-1', rawDecreaseButtonId: '69' },
      },
      {
        label: 'above-127 out-of-range button identifier (128)',
        overrides: { rawIncreaseButtonId: '68', rawDecreaseButtonId: '128' },
      },
      {
        label: 'partially configured valid increase with blank decrease',
        overrides: { rawIncreaseButtonId: '68', rawDecreaseButtonId: '   ' },
      },
      {
        label: 'partially configured invalid increase with valid decrease',
        overrides: { rawIncreaseButtonId: 'bad', rawDecreaseButtonId: '69' },
      },
      {
        label: 'identical increase and decrease button identifiers (40 / 40)',
        overrides: { rawIncreaseButtonId: '40', rawDecreaseButtonId: '40' },
      },
      {
        label: 'custom increase matching omitted default decrease (37)',
        overrides: { rawIncreaseButtonId: '37' },
      },
    ])(
      'falls back to default Intensity Button Mapping (36 / 37) without failing startup on $label (EARS 5.4)',
      async ({ overrides }) => {
        const testSupport = requireSupport();
        testSupport.setIntensityControlConfigOverrides(overrides);
        await testSupport.writeLightCatalogFixture([
          { id: 'hue-light-1', name: 'Desk Lamp' },
        ]);
        await testSupport.writeButtonMappingsFixture([
          { commandId: 64, name: 'Desk Lamp' },
        ]);

        const configuration =
          await testSupport.loadLightControlConfigurationUseCase.execute();

        expect(
          configuration.intensityButtonMapping.increaseButtonId.value,
        ).toBe(36);
        expect(
          configuration.intensityButtonMapping.decreaseButtonId.value,
        ).toBe(37);
        expect(
          configuration.mappings.map((mapping) => mapping.buttonId.value),
        ).toEqual([64]);
      },
    );
  });

  describe('intensity step configuration (EARS 5.3, 5.5)', () => {
    it('loads default Intensity Step of 10% when omitted (EARS 5.3)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp' },
      ]);
      await testSupport.writeButtonMappingsFixture([]);

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(configuration.intensityStep.value).toBe(10);
    });

    it.each([
      { rawIntensityStep: '15', expectedStep: 15 },
      { rawIntensityStep: '100', expectedStep: 100 },
      { rawIntensityStep: '2.5', expectedStep: 2.5 },
      { rawIntensityStep: ' 12.5 ', expectedStep: 12.5 },
    ])(
      'loads custom positive Intensity Step $rawIntensityStep up to 100% (EARS 5.3)',
      async ({ rawIntensityStep, expectedStep }) => {
        const testSupport = requireSupport();
        testSupport.setIntensityControlConfigOverrides({ rawIntensityStep });
        await testSupport.writeLightCatalogFixture([
          { id: 'hue-light-1', name: 'Desk Lamp' },
        ]);
        await testSupport.writeButtonMappingsFixture([]);

        const configuration =
          await testSupport.loadLightControlConfigurationUseCase.execute();

        expect(configuration.intensityStep.value).toBe(expectedStep);
      },
    );

    it.each([
      { label: 'unreadable config', overrides: { unreadable: true } },
      { label: 'blank string ("   ")', overrides: { rawIntensityStep: '   ' } },
      { label: 'zero (0)', overrides: { rawIntensityStep: '0' } },
      { label: 'negative (-5)', overrides: { rawIntensityStep: '-5' } },
      { label: 'greater than 100 (100.1)', overrides: { rawIntensityStep: '100.1' } },
      { label: 'non-numeric ("fast")', overrides: { rawIntensityStep: 'fast' } },
      { label: 'non-finite ("Infinity")', overrides: { rawIntensityStep: 'Infinity' } },
    ])(
      'falls back to default Intensity Step of 10% without failing startup on $label (EARS 5.5)',
      async ({ overrides }) => {
        const testSupport = requireSupport();
        testSupport.setIntensityControlConfigOverrides(overrides);
        await testSupport.writeLightCatalogFixture([
          { id: 'hue-light-1', name: 'Desk Lamp' },
        ]);
        await testSupport.writeButtonMappingsFixture([
          { commandId: 64, name: 'Desk Lamp' },
        ]);

        const configuration =
          await testSupport.loadLightControlConfigurationUseCase.execute();

        expect(configuration.intensityStep.value).toBe(10);
        expect(
          configuration.mappings.map((mapping) => mapping.buttonId.value),
        ).toEqual([64]);
      },
    );
  });

  describe('active Intensity Button Mapping precedence over colliding Button Mappings (EARS 5.6)', () => {
    it('excludes default intensity Button Identifiers (36 and 37) from active Button Mappings while retaining non-colliding mappings (EARS 5.6)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp' },
        { id: 'hue-light-2', name: 'Studio Ceiling' },
      ]);
      await testSupport.writeButtonMappingsFixture([
        { commandId: 36, name: 'Desk Lamp' },
        { commandId: 37, name: 'Studio Ceiling' },
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 65, name: 'Studio Ceiling' },
      ]);

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(
        configuration.intensityButtonMapping.increaseButtonId.value,
      ).toBe(36);
      expect(
        configuration.intensityButtonMapping.decreaseButtonId.value,
      ).toBe(37);
      expect(
        configuration.mappings.map((mapping) => ({
          buttonId: mapping.buttonId.value,
          lightId: mapping.lightId.value,
          lightName: mapping.lightName.value,
        })),
      ).toEqual([
        { buttonId: 64, lightId: 'hue-light-1', lightName: 'Desk Lamp' },
        { buttonId: 65, lightId: 'hue-light-2', lightName: 'Studio Ceiling' },
      ]);
    });

    it('excludes custom configured intensity Button Identifiers (64 and 65) from active Button Mappings while allowing 36 and 37 as normal toggle mappings (EARS 5.6)', async () => {
      const testSupport = requireSupport();
      testSupport.setIntensityControlConfigOverrides({
        rawIncreaseButtonId: '64',
        rawDecreaseButtonId: '65',
      });
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp' },
        { id: 'hue-light-2', name: 'Studio Ceiling' },
      ]);
      await testSupport.writeButtonMappingsFixture([
        { commandId: 36, name: 'Desk Lamp' },
        { commandId: 37, name: 'Studio Ceiling' },
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 65, name: 'Studio Ceiling' },
        { commandId: 70, name: 'Desk Lamp' },
      ]);

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(
        configuration.intensityButtonMapping.increaseButtonId.value,
      ).toBe(64);
      expect(
        configuration.intensityButtonMapping.decreaseButtonId.value,
      ).toBe(65);
      expect(
        configuration.mappings.map((mapping) => ({
          buttonId: mapping.buttonId.value,
          lightId: mapping.lightId.value,
          lightName: mapping.lightName.value,
        })),
      ).toEqual([
        { buttonId: 36, lightId: 'hue-light-1', lightName: 'Desk Lamp' },
        { buttonId: 37, lightId: 'hue-light-2', lightName: 'Studio Ceiling' },
        { buttonId: 70, lightId: 'hue-light-1', lightName: 'Desk Lamp' },
      ]);
    });
  });

  describe('hold threshold configuration (EARS 10.1, 10.2)', () => {
    it('loads default Hold Threshold of 400 ms without warnings when omitted (EARS 10.1)', async () => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp' },
      ]);
      await testSupport.writeButtonMappingsFixture([]);
      testSupport.clearRecordedWarnings();

      const configuration =
        await testSupport.loadLightControlConfigurationUseCase.execute();

      expect(configuration.holdThreshold.milliseconds).toBe(400);
      expect(testSupport.recordedWarnings).toEqual([]);
    });

    it.each([
      { rawHoldThresholdMs: '250', expectedMs: 250 },
      { rawHoldThresholdMs: ' 600 ', expectedMs: 600 },
      { rawHoldThresholdMs: '1', expectedMs: 1 },
      { rawHoldThresholdMs: '2147483647', expectedMs: 2_147_483_647 },
    ])(
      'loads custom positive integer Hold Threshold "$rawHoldThresholdMs" without warnings (EARS 10.1)',
      async ({ rawHoldThresholdMs, expectedMs }) => {
        const testSupport = requireSupport();
        testSupport.setIntensityControlConfigOverrides({ rawHoldThresholdMs });
        await testSupport.writeLightCatalogFixture([
          { id: 'hue-light-1', name: 'Desk Lamp' },
        ]);
        await testSupport.writeButtonMappingsFixture([]);
        testSupport.clearRecordedWarnings();

        const configuration =
          await testSupport.loadLightControlConfigurationUseCase.execute();

        expect(configuration.holdThreshold.milliseconds).toBe(expectedMs);
        expect(testSupport.recordedWarnings).toEqual([]);
      },
    );

    it.each([
      {
        label: 'unreadable readHoldThresholdMs throw',
        holdOverride: {
          readHoldThresholdMs: (): string | undefined => {
            throw new Error('HOLD_THRESHOLD_MS is unreadable');
          },
        },
      },
      { label: 'blank ("   ")', holdOverride: { rawHoldThresholdMs: '   ' } },
      { label: 'decimal ("400.5")', holdOverride: { rawHoldThresholdMs: '400.5' } },
      { label: 'non-numeric ("abc")', holdOverride: { rawHoldThresholdMs: 'abc' } },
      { label: 'hex ("0x10")', holdOverride: { rawHoldThresholdMs: '0x10' } },
      { label: 'zero ("0")', holdOverride: { rawHoldThresholdMs: '0' } },
      { label: 'negative ("-50")', holdOverride: { rawHoldThresholdMs: '-50' } },
      {
        label: 'above 32-bit timer bound ("2147483648")',
        holdOverride: { rawHoldThresholdMs: '2147483648' },
      },
    ])(
      'falls back independently to 400 ms and logs a warning without failing startup or overriding valid intensity settings on $label (EARS 10.2)',
      async ({ holdOverride }) => {
        const testSupport = requireSupport();
        testSupport.setIntensityControlConfigOverrides({
          rawIncreaseButtonId: '68',
          rawDecreaseButtonId: '69',
          rawIntensityStep: '15',
          ...holdOverride,
        });
        await testSupport.writeLightCatalogFixture([
          { id: 'hue-light-1', name: 'Desk Lamp' },
        ]);
        await testSupport.writeButtonMappingsFixture([
          { commandId: 64, name: 'Desk Lamp' },
        ]);
        testSupport.clearRecordedWarnings();

        const configuration =
          await testSupport.loadLightControlConfigurationUseCase.execute();

        expect(configuration.holdThreshold.milliseconds).toBe(400);
        expect(
          configuration.intensityButtonMapping.increaseButtonId.value,
        ).toBe(68);
        expect(
          configuration.intensityButtonMapping.decreaseButtonId.value,
        ).toBe(69);
        expect(configuration.intensityStep.value).toBe(15);
        expect(
          configuration.mappings.map((mapping) => mapping.buttonId.value),
        ).toEqual([64]);
        expect(testSupport.recordedWarnings.length).toBe(1);
        expect(testSupport.recordedWarnings[0]).toMatch(/hold[_ ]threshold/i);
      },
    );
  });
});
