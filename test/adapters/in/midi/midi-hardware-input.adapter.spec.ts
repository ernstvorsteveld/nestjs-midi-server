import { MidiHardwareInputAdapter } from '../../../../src/adapters/in/midi/midi-hardware-input.adapter';
import { MidiMessageDecoder } from '../../../../src/adapters/in/midi/midi-message.decoder';
import { CommandStatus } from '../../../../src/domain/model/shared/command-status.vo';
import type {
  ButtonMappingFixtureEntry,
  PersistedAdjustLightIntensityCommandRecord,
  PersistedToggleLightCommandRecord,
} from '../../../support/fixtures';
import { waitForCondition } from '../../../support/polling';
import { LightControlTestHarness } from '../../../support/wiring';

describe('MidiHardwareInputAdapter (Driving MIDI Adapter)', () => {
  let support: LightControlTestHarness | undefined;
  let adapter: MidiHardwareInputAdapter | undefined;

  const requireSupport = (): LightControlTestHarness => {
    if (!support) {
      throw new Error('LightControlTestHarness was not initialized');
    }
    return support;
  };

  const configureMappedLightsAndAdapter = async (
    testSupport: LightControlTestHarness,
    options: {
      readonly light1InitialOn?: boolean;
      readonly light2InitialOn?: boolean;
    } = {},
  ): Promise<MidiHardwareInputAdapter> => {
    const light1InitialOn = options.light1InitialOn ?? true;
    const light2InitialOn = options.light2InitialOn ?? false;

    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: light1InitialOn },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: light2InitialOn },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 127, name: 'Studio Ceiling' },
      { commandId: 40, name: 'Missing Light Name' },
    ]);

    testSupport.hueBridgeStub.setLight(
      'hue-light-1',
      light1InitialOn,
      'Desk Lamp',
    );
    testSupport.hueBridgeStub.setLight(
      'hue-light-2',
      light2InitialOn,
      'Studio Ceiling',
    );

    await testSupport.loadLightControlConfigurationUseCase.execute();

    const decoder = new MidiMessageDecoder();
    const createdAdapter = new MidiHardwareInputAdapter(
      decoder,
      testSupport.receiveMidiInputUseCase,
      { midiEnabled: false },
    );
    await createdAdapter.onApplicationBootstrap();
    adapter = createdAdapter;
    return createdAdapter;
  };

  const waitForSingleProcessedCommand = async (
    testSupport: LightControlTestHarness,
  ): Promise<PersistedToggleLightCommandRecord> => {
    return waitForCondition(
      async () => {
        const records = await testSupport.readCommandStore();
        if (
          records.length === 1 &&
          records[0].status === CommandStatus.PROCESSED
        ) {
          return records[0];
        }
        return undefined;
      },
      {
        description: 'single persisted Toggle Light Command to reach PROCESSED',
      },
    );
  };

  const waitForProcessedToggleCount = async (
    testSupport: LightControlTestHarness,
    expectedCount: number,
  ): Promise<ReadonlyArray<PersistedToggleLightCommandRecord>> => {
    return waitForCondition(
      async () => {
        const records = await testSupport.readCommandStore();
        if (
          records.length === expectedCount &&
          records.every((record) => record.status === CommandStatus.PROCESSED)
        ) {
          return records;
        }
        return undefined;
      },
      {
        timeoutMs: 2500,
        description: `${expectedCount} persisted Toggle Light Command(s) to reach PROCESSED`,
      },
    );
  };

  const waitForProcessedIntensityCount = async (
    testSupport: LightControlTestHarness,
    expectedCount: number,
  ): Promise<ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>> => {
    return waitForCondition(
      async () => {
        const records = await testSupport.readIntensityCommandStore();
        if (
          records.length === expectedCount &&
          records.every((record) => record.status === CommandStatus.PROCESSED)
        ) {
          return records;
        }
        return undefined;
      },
      {
        timeoutMs: 2500,
        description: `${expectedCount} persisted Adjust Light Intensity Command(s) to reach PROCESSED`,
      },
    );
  };

  const configureIntensityLightsAndAdapter = async (
    testSupport: LightControlTestHarness,
    options: {
      readonly dimmable1InitialOn?: boolean;
      readonly dimmable1Brightness?: number;
      readonly dimmable1MinDimLevel?: number;
      readonly dimmable2InitialOn?: boolean;
      readonly dimmable2Brightness?: number;
      readonly plugInitialOn?: boolean;
      readonly rawIncreaseButtonId?: string;
      readonly rawDecreaseButtonId?: string;
      readonly rawIntensityStep?: string;
      readonly rawHoldThresholdMs?: string;
      readonly extraMappings?: ReadonlyArray<ButtonMappingFixtureEntry>;
    } = {},
  ): Promise<MidiHardwareInputAdapter> => {
    const dimmable1InitialOn = options.dimmable1InitialOn ?? false;
    const dimmable1Brightness = options.dimmable1Brightness ?? 40;
    const dimmable1MinDimLevel = options.dimmable1MinDimLevel ?? 5;
    const dimmable2InitialOn = options.dimmable2InitialOn ?? false;
    const dimmable2Brightness = options.dimmable2Brightness ?? 60;
    const plugInitialOn = options.plugInitialOn ?? false;

    if (
      options.rawIncreaseButtonId !== undefined ||
      options.rawDecreaseButtonId !== undefined ||
      options.rawIntensityStep !== undefined ||
      options.rawHoldThresholdMs !== undefined
    ) {
      testSupport.setIntensityControlConfigOverrides({
        rawIncreaseButtonId: options.rawIncreaseButtonId,
        rawDecreaseButtonId: options.rawDecreaseButtonId,
        rawIntensityStep: options.rawIntensityStep,
        rawHoldThresholdMs: options.rawHoldThresholdMs,
      });
    }

    await testSupport.writeLightCatalogFixture([
      {
        id: 'hue-dimmable-1',
        name: 'Desk Lamp',
        isOn: dimmable1InitialOn,
        dimming: {
          brightness: dimmable1Brightness,
          min_dim_level: dimmable1MinDimLevel,
        },
      },
      {
        id: 'hue-dimmable-2',
        name: 'Studio Ceiling',
        isOn: dimmable2InitialOn,
        dimming: {
          brightness: dimmable2Brightness,
        },
      },
      {
        id: 'hue-plug-1',
        name: 'Coffee Machine Plug',
        isOn: plugInitialOn,
      },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
      { commandId: 66, name: 'Coffee Machine Plug' },
      ...(options.extraMappings ?? []),
    ]);

    testSupport.hueBridgeStub.setDimmableLight(
      'hue-dimmable-1',
      dimmable1InitialOn,
      dimmable1Brightness,
      {
        name: 'Desk Lamp',
        minDimLevel: dimmable1MinDimLevel,
      },
    );
    testSupport.hueBridgeStub.setDimmableLight(
      'hue-dimmable-2',
      dimmable2InitialOn,
      dimmable2Brightness,
      {
        name: 'Studio Ceiling',
      },
    );
    testSupport.hueBridgeStub.setLight(
      'hue-plug-1',
      plugInitialOn,
      'Coffee Machine Plug',
    );

    await testSupport.loadLightControlConfigurationUseCase.execute();

    const decoder = new MidiMessageDecoder();
    const createdAdapter = new MidiHardwareInputAdapter(
      decoder,
      testSupport.receiveMidiInputUseCase,
      { midiEnabled: false },
    );
    await createdAdapter.onApplicationBootstrap();
    adapter = createdAdapter;
    return createdAdapter;
  };

  beforeEach(async () => {
    support = await LightControlTestHarness.create();
  });

  afterEach(async () => {
    if (adapter) {
      await adapter.onModuleDestroy();
      adapter = undefined;
    }
    if (support) {
      await support.dispose();
      support = undefined;
    }
  });

  it('decodes raw Note On bytes [0x90, 64, 127] and asynchronously toggles a mapped ON Hue Light to OFF via the real command pipeline (EARS 2.1, 4.1, 4.2, 4.3)', async () => {
    const testSupport = requireSupport();
    const midiAdapter = await configureMappedLightsAndAdapter(testSupport, {
      light1InitialOn: true,
    });

    await midiAdapter.handleRawMidiMessage([0x90, 64, 127]);

    const processed = await waitForSingleProcessedCommand(testSupport);

    expect(processed.commandId.trim().length).toBeGreaterThan(0);
    expect(processed.buttonId).toBe(64);
    expect(Number.isNaN(Date.parse(processed.createdAt))).toBe(false);
    expect(processed.status).toBe(CommandStatus.PROCESSED);
    expect(typeof processed.processedAt).toBe('string');
    if (typeof processed.processedAt === 'string') {
      expect(Number.isNaN(Date.parse(processed.processedAt))).toBe(false);
    }
    expect(processed.failedAt).toBeUndefined();
    expect(processed.failureReason).toBeUndefined();

    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
      false,
    );
    const calls = testSupport.hueBridgeStub.getCallsForLight('hue-light-1');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      method: 'GET',
      path: '/clip/v2/resource/light/hue-light-1',
      applicationKey: testSupport.hueApplicationKey,
      statusCode: 200,
    });
    expect(calls[1]).toMatchObject({
      method: 'PUT',
      path: '/clip/v2/resource/light/hue-light-1',
      applicationKey: testSupport.hueApplicationKey,
      requestBody: { on: { on: false } },
      statusCode: 200,
    });
  });

  it('decodes raw Note On bytes on a non-zero MIDI channel [0x93, 64, 64] and asynchronously toggles a mapped OFF Hue Light to ON via the real command pipeline (EARS 2.1, 4.1, 4.2, 4.4)', async () => {
    const testSupport = requireSupport();
    const midiAdapter = await configureMappedLightsAndAdapter(testSupport, {
      light1InitialOn: false,
    });

    await midiAdapter.handleRawMidiMessage([0x93, 64, 64]);

    const processed = await waitForSingleProcessedCommand(testSupport);

    expect(processed.commandId.trim().length).toBeGreaterThan(0);
    expect(processed.buttonId).toBe(64);
    expect(processed.status).toBe(CommandStatus.PROCESSED);
    expect(typeof processed.processedAt).toBe('string');
    if (typeof processed.processedAt === 'string') {
      expect(Number.isNaN(Date.parse(processed.processedAt))).toBe(false);
    }
    expect(processed.failedAt).toBeUndefined();
    expect(processed.failureReason).toBeUndefined();

    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
    const calls = testSupport.hueBridgeStub.getCallsForLight('hue-light-1');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      method: 'GET',
      path: '/clip/v2/resource/light/hue-light-1',
      applicationKey: testSupport.hueApplicationKey,
      statusCode: 200,
    });
    expect(calls[1]).toMatchObject({
      method: 'PUT',
      path: '/clip/v2/resource/light/hue-light-1',
      applicationKey: testSupport.hueApplicationKey,
      requestBody: { on: { on: true } },
      statusCode: 200,
    });
  });

  it('ignores raw Note Off bytes ([0x80, 64, 64] and [0x85, 64, 0]) without persisting any command or calling the Hue Bridge (EARS 2.2)', async () => {
    const testSupport = requireSupport();
    const midiAdapter = await configureMappedLightsAndAdapter(testSupport, {
      light1InitialOn: true,
    });

    await midiAdapter.handleRawMidiMessage([0x80, 64, 64]);
    await midiAdapter.handleRawMidiMessage([0x85, 64, 0]);

    expect(await testSupport.readCommandStore()).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
  });

  it('ignores raw Note On bytes with velocity 0 ([0x90, 64, 0] and [0x92, 64, 0]) without persisting any command or calling the Hue Bridge (EARS 2.3)', async () => {
    const testSupport = requireSupport();
    const midiAdapter = await configureMappedLightsAndAdapter(testSupport, {
      light1InitialOn: true,
    });

    await midiAdapter.handleRawMidiMessage([0x90, 64, 0]);
    await midiAdapter.handleRawMidiMessage([0x92, 64, 0]);

    expect(await testSupport.readCommandStore()).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
  });

  describe('when raw MIDI bytes represent unsupported or malformed messages (EARS 2.4)', () => {
    const unsupportedOrMalformedCases: ReadonlyArray<{
      readonly label: string;
      readonly rawBytes: ReadonlyArray<number>;
    }> = [
      { label: 'Control Change bytes', rawBytes: [0xb0, 7, 100] },
      { label: 'Program Change / unknown status bytes', rawBytes: [0xc0, 1] },
      { label: 'empty byte tuple', rawBytes: [] },
      { label: 'truncated Note On tuple', rawBytes: [0x90, 64] },
      { label: 'out-of-range note byte (> 127)', rawBytes: [0x90, 200, 100] },
      {
        label: 'out-of-range velocity byte (> 127)',
        rawBytes: [0x90, 64, 200],
      },
      { label: 'negative data byte', rawBytes: [0x90, -1, 100] },
    ];

    it.each(unsupportedOrMalformedCases)(
      'ignores $label ($rawBytes) without persisting any command or calling the Hue Bridge (EARS 2.4)',
      async ({ rawBytes }) => {
        const testSupport = requireSupport();
        const midiAdapter = await configureMappedLightsAndAdapter(testSupport, {
          light1InitialOn: true,
        });

        await midiAdapter.handleRawMidiMessage(rawBytes);

        expect(await testSupport.readCommandStore()).toEqual([]);
        expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
          true,
        );
      },
    );
  });

  it('ignores raw triggering Note On bytes for an unmapped button ([0x90, 99, 100]) without persisting a command, calling the Hue Bridge, or interrupting a subsequent mapped button press ([0x90, 64, 100]) (EARS 2.5)', async () => {
    const testSupport = requireSupport();
    const midiAdapter = await configureMappedLightsAndAdapter(testSupport, {
      light1InitialOn: true,
    });

    await midiAdapter.handleRawMidiMessage([0x90, 99, 100]);
    await midiAdapter.handleRawMidiMessage([0x90, 40, 100]);

    expect(await testSupport.readCommandStore()).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);

    await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);

    const processed = await waitForSingleProcessedCommand(testSupport);

    expect(processed.buttonId).toBe(64);
    expect(processed.status).toBe(CommandStatus.PROCESSED);
    expect(await testSupport.readCommandStore()).toHaveLength(1);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
      false,
    );
  });

  describe('Raw MIDI Light Intensity Adjustment (EARS 2.1, 5.6, 7.1-7.5, 9.1-9.5)', () => {
    it('decodes raw Note On bytes [0x90, 36, 100] (brighter) and [0x90, 37, 100] (darker) after turning a dimmable light ON via [0x90, 64, 100] (EARS 7.1, 7.2, 9.1-9.5)', async () => {
      const testSupport = requireSupport();
      const midiAdapter = await configureIntensityLightsAndAdapter(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable1MinDimLevel: 5,
      });

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      await midiAdapter.handleRawMidiMessage([0x80, 64, 0]);
      await waitForProcessedToggleCount(testSupport, 1);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      testSupport.hueBridgeStub.clearRecordedCalls();

      await midiAdapter.handleRawMidiMessage([0x90, 36, 100]);
      const afterIncrease = await waitForProcessedIntensityCount(
        testSupport,
        1,
      );
      expect(afterIncrease[0].lightId).toBe('hue-dimmable-1');
      expect(afterIncrease[0].direction).toBe('INCREASE');
      expect(afterIncrease[0].status).toBe(CommandStatus.PROCESSED);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );

      await midiAdapter.handleRawMidiMessage([0x90, 37, 100]);
      const afterDecrease = await waitForProcessedIntensityCount(
        testSupport,
        2,
      );
      expect(afterDecrease[1].lightId).toBe('hue-dimmable-1');
      expect(afterDecrease[1].direction).toBe('DECREASE');
      expect(afterDecrease[1].status).toBe(CommandStatus.PROCESSED);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(40);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );

      const calls =
        testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1');
      expect(calls.map((call) => call.method)).toEqual([
        'GET',
        'PUT',
        'GET',
        'PUT',
      ]);
      expect(calls[1].requestBody).toEqual({ dimming: { brightness: 50 } });
      expect(calls[3].requestBody).toEqual({ dimming: { brightness: 40 } });
    });

    it('decodes raw Note On bytes for custom configured intensity buttons [0x90, 68, 100] and [0x92, 69, 80] with custom step (EARS 7.1, 7.2, 9.1-9.5)', async () => {
      const testSupport = requireSupport();
      const midiAdapter = await configureIntensityLightsAndAdapter(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable1MinDimLevel: 5,
        rawIncreaseButtonId: '68',
        rawDecreaseButtonId: '69',
        rawIntensityStep: '15',
      });

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      await midiAdapter.handleRawMidiMessage([0x80, 64, 0]);
      await waitForProcessedToggleCount(testSupport, 1);
      testSupport.hueBridgeStub.clearRecordedCalls();

      await midiAdapter.handleRawMidiMessage([0x90, 68, 100]);
      await waitForProcessedIntensityCount(testSupport, 1);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(55);

      await midiAdapter.handleRawMidiMessage([0x92, 69, 80]);
      await waitForProcessedIntensityCount(testSupport, 2);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(40);
    });

    it('ignores [0x90, 36, 100] when no Active Light is selected and continues processing subsequent toggle + intensity presses uninterrupted (EARS 7.3)', async () => {
      const testSupport = requireSupport();
      const midiAdapter = await configureIntensityLightsAndAdapter(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
      });

      await midiAdapter.handleRawMidiMessage([0x90, 36, 100]);
      await midiAdapter.handleRawMidiMessage([0x90, 37, 100]);

      expect(await testSupport.readCommandStore()).toEqual([]);
      expect(await testSupport.readIntensityCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      await midiAdapter.handleRawMidiMessage([0x80, 64, 0]);
      await waitForProcessedToggleCount(testSupport, 1);

      await midiAdapter.handleRawMidiMessage([0x90, 36, 100]);
      await waitForProcessedIntensityCount(testSupport, 1);

      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
    });

    it('ignores [0x90, 36, 100] when the Active Light is non-dimmable and continues processing subsequent toggle + intensity presses uninterrupted (EARS 7.4)', async () => {
      const testSupport = requireSupport();
      const midiAdapter = await configureIntensityLightsAndAdapter(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        plugInitialOn: false,
      });

      await midiAdapter.handleRawMidiMessage([0x90, 66, 100]);
      await waitForProcessedToggleCount(testSupport, 1);
      testSupport.hueBridgeStub.clearRecordedCalls();

      await midiAdapter.handleRawMidiMessage([0x90, 36, 100]);
      await midiAdapter.handleRawMidiMessage([0x90, 37, 100]);

      expect(await testSupport.readIntensityCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      await midiAdapter.handleRawMidiMessage([0x80, 64, 0]);
      await waitForProcessedToggleCount(testSupport, 2);

      await midiAdapter.handleRawMidiMessage([0x90, 36, 100]);
      await waitForProcessedIntensityCount(testSupport, 1);

      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
    });

    it('ignores Note Off ([0x80, 36, 64]), Note On velocity 0 ([0x90, 37, 0]), and Control Change ([0xb0, 36, 127]) on intensity buttons without recording a command or calling Hue Bridge (EARS 7.5)', async () => {
      const testSupport = requireSupport();
      const midiAdapter = await configureIntensityLightsAndAdapter(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
      });

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      await midiAdapter.handleRawMidiMessage([0x80, 64, 0]);
      await waitForProcessedToggleCount(testSupport, 1);
      testSupport.hueBridgeStub.clearRecordedCalls();

      await midiAdapter.handleRawMidiMessage([0x80, 36, 64]);
      await midiAdapter.handleRawMidiMessage([0x80, 37, 0]);
      await midiAdapter.handleRawMidiMessage([0x90, 36, 0]);
      await midiAdapter.handleRawMidiMessage([0x90, 37, 0]);
      await midiAdapter.handleRawMidiMessage([0xb0, 36, 127]);
      await midiAdapter.handleRawMidiMessage([0xb0, 37, 127]);

      expect(await testSupport.readIntensityCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(40);
    });

    it('gives precedence to active Intensity Button Mapping when button 36 collides with a configured Button Mapping and never toggles the light (EARS 2.1, 5.6)', async () => {
      const testSupport = requireSupport();
      const midiAdapter = await configureIntensityLightsAndAdapter(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        extraMappings: [{ commandId: 36, name: 'Desk Lamp' }],
      });

      // Without an Active Light, pressing colliding button 36 does NOT toggle Desk Lamp
      await midiAdapter.handleRawMidiMessage([0x90, 36, 100]);
      expect(await testSupport.readCommandStore()).toEqual([]);
      expect(await testSupport.readIntensityCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        false,
      );

      // Turn Desk Lamp ON via 64, then press colliding 36 -> increases brightness instead of toggling OFF
      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      await midiAdapter.handleRawMidiMessage([0x80, 64, 0]);
      await waitForProcessedToggleCount(testSupport, 1);

      await midiAdapter.handleRawMidiMessage([0x90, 36, 100]);
      const processedIntensity = await waitForProcessedIntensityCount(
        testSupport,
        1,
      );
      expect(processedIntensity[0].direction).toBe('INCREASE');
      expect(await testSupport.readCommandStore()).toHaveLength(1);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
    });
  });

  describe('Raw MIDI Direct Hold-to-Dim Control (EARS 10.3-10.8)', () => {
    it('toggles a dimmable light on short-press + release ([0x90, 64, 100] then [0x80, 64, 0] or [0x90, 64, 0]) before HoldThreshold without toggling on press alone (EARS 10.3)', async () => {
      const testSupport = requireSupport();
      const midiAdapter = await configureIntensityLightsAndAdapter(testSupport, {
        dimmable1InitialOn: false,
        rawHoldThresholdMs: '500',
      });

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      expect(await testSupport.readCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);

      await midiAdapter.handleRawMidiMessage([0x80, 64, 0]);
      await waitForProcessedToggleCount(testSupport, 1);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      expect(
        testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1'),
      ).toBeUndefined();

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      await midiAdapter.handleRawMidiMessage([0x90, 64, 0]);
      await waitForProcessedToggleCount(testSupport, 2);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        false,
      );
    });

    it('starts dimming_delta ramp past HoldThreshold (turning OFF dimmable light ON first), stops on [0x80, 64, 0], alternates direction, and stops on [0x90, 64, 0] (EARS 10.4-10.7)', async () => {
      const testSupport = requireSupport();
      const midiAdapter = await configureIntensityLightsAndAdapter(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable1MinDimLevel: 5,
        rawHoldThresholdMs: '30',
      });

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      const firstRamp = await waitForCondition(
        () => testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1'),
        { description: 'first raw MIDI hold ramp to become active' },
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      expect(firstRamp).toMatchObject({ action: 'up', brightnessDelta: 60 });
      expect(await testSupport.readCommandStore()).toEqual([]);

      await midiAdapter.handleRawMidiMessage([0x80, 64, 0]);
      expect(
        testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1'),
      ).toBeUndefined();
      const putsAfterFirstStop = testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-1')
        .filter((call) => call.method === 'PUT');
      expect(
        putsAfterFirstStop[putsAfterFirstStop.length - 1].requestBody,
      ).toEqual({ dimming_delta: { action: 'stop' } });
      expect(await testSupport.readCommandStore()).toEqual([]);

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      const secondRamp = await waitForCondition(
        () => testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1'),
        { description: 'second raw MIDI hold ramp to become active' },
      );
      expect(secondRamp).toMatchObject({ action: 'down', brightnessDelta: 35 });

      await midiAdapter.handleRawMidiMessage([0x90, 64, 0]);
      expect(
        testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1'),
      ).toBeUndefined();
      const putsAfterSecondStop = testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-1')
        .filter((call) => call.method === 'PUT');
      expect(
        putsAfterSecondStop[putsAfterSecondStop.length - 1].requestBody,
      ).toEqual({ dimming_delta: { action: 'stop' } });
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      expect(await testSupport.readCommandStore()).toEqual([]);
    });

    it('ignores duplicate [0x90, 64, 100] presses while pressed before HoldThreshold and while actively ramping (EARS 10.8)', async () => {
      const testSupport = requireSupport();
      const midiAdapter = await configureIntensityLightsAndAdapter(testSupport, {
        dimmable1InitialOn: true,
        dimmable1Brightness: 40,
        dimmable1MinDimLevel: 5,
        rawHoldThresholdMs: '30',
      });

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);

      const activeRamp = await waitForCondition(
        () => testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1'),
        { description: 'raw MIDI hold ramp to start after duplicate press' },
      );
      expect(activeRamp).toMatchObject({ action: 'up', brightnessDelta: 60 });

      await midiAdapter.handleRawMidiMessage([0x90, 64, 100]);
      await midiAdapter.handleRawMidiMessage([0x80, 64, 0]);

      expect(
        testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1'),
      ).toBeUndefined();
      const deltaPutCalls = testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-1')
        .filter(
          (call) =>
            call.method === 'PUT' &&
            typeof call.requestBody === 'object' &&
            call.requestBody !== null &&
            'dimming_delta' in call.requestBody,
        );
      expect(deltaPutCalls).toHaveLength(2);
      expect(deltaPutCalls[0].requestBody).toMatchObject({
        dimming_delta: { action: 'up', brightness_delta: 60 },
      });
      expect(deltaPutCalls[1].requestBody).toEqual({
        dimming_delta: { action: 'stop' },
      });
      expect(await testSupport.readCommandStore()).toEqual([]);
    });
  });
});
