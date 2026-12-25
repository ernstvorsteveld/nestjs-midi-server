import {
  NoteOffMessage,
  NoteOnMessage,
  UnsupportedMidiMessage,
} from '../../../../src/domain/model/light-control/midi-input.vo';
import { ButtonId } from '../../../../src/domain/model/shared/button-id.vo';
import { CommandKind } from '../../../../src/domain/model/shared/command-kind.vo';
import { CommandStatus } from '../../../../src/domain/model/shared/command-status.vo';
import { MidiVelocity } from '../../../../src/domain/model/shared/midi-velocity.vo';
import type {
  ButtonMappingFixtureEntry,
  PersistedAdjustLightIntensityCommandRecord,
  PersistedToggleLightCommandRecord,
} from '../../../support/fixtures';
import { waitForCondition } from '../../../support/polling';
import { LightControlTestHarness } from '../../../support/wiring';

describe('ReceiveMidiInputUseCase (Inbound Port)', () => {
  let support: LightControlTestHarness | undefined;

  const requireSupport = (): LightControlTestHarness => {
    if (!support) {
      throw new Error('LightControlTestHarness was not initialized');
    }
    return support;
  };

  const configureMappedLights = async (
    testSupport: LightControlTestHarness,
    options: {
      readonly light1InitialOn?: boolean;
      readonly light2InitialOn?: boolean;
    } = {},
  ): Promise<void> => {
    const light1InitialOn = options.light1InitialOn ?? true;
    const light2InitialOn = options.light2InitialOn ?? false;

    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: light1InitialOn },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: light2InitialOn },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 0, name: 'Desk Lamp' },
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
  };

  const waitForPersistedStatus = async (
    testSupport: LightControlTestHarness,
    commandId: string,
    expectedStatus: CommandStatus,
  ): Promise<PersistedToggleLightCommandRecord> => {
    return waitForCondition(
      async () => {
        const record = await testSupport.findPersistedCommand(commandId);
        if (record !== undefined && record.status === expectedStatus) {
          return record;
        }
        return undefined;
      },
      {
        description: `command ${commandId} to reach status ${expectedStatus}`,
      },
    );
  };

  const waitForIntensityPersistedStatus = async (
    testSupport: LightControlTestHarness,
    commandId: string,
    expectedStatus: CommandStatus,
  ): Promise<PersistedAdjustLightIntensityCommandRecord> => {
    return waitForCondition(
      async () => {
        const record =
          await testSupport.findPersistedIntensityCommand(commandId);
        if (record !== undefined && record.status === expectedStatus) {
          return record;
        }
        return undefined;
      },
      {
        description: `intensity command ${commandId} to reach status ${expectedStatus}`,
      },
    );
  };

  const expectValidIsoTimestamp = (value: string | undefined): void => {
    expect(typeof value).toBe('string');
    if (typeof value === 'string') {
      expect(Number.isNaN(Date.parse(value))).toBe(false);
    }
  };

  const configureIntensityLights = async (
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
      readonly extraMappings?: ReadonlyArray<ButtonMappingFixtureEntry>;
    } = {},
  ): Promise<void> => {
    const dimmable1InitialOn = options.dimmable1InitialOn ?? false;
    const dimmable1Brightness = options.dimmable1Brightness ?? 40;
    const dimmable1MinDimLevel = options.dimmable1MinDimLevel ?? 5;
    const dimmable2InitialOn = options.dimmable2InitialOn ?? false;
    const dimmable2Brightness = options.dimmable2Brightness ?? 60;
    const plugInitialOn = options.plugInitialOn ?? false;

    if (
      options.rawIncreaseButtonId !== undefined ||
      options.rawDecreaseButtonId !== undefined ||
      options.rawIntensityStep !== undefined
    ) {
      testSupport.setIntensityControlConfigOverrides({
        rawIncreaseButtonId: options.rawIncreaseButtonId,
        rawDecreaseButtonId: options.rawDecreaseButtonId,
        rawIntensityStep: options.rawIntensityStep,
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
  };

  const toggleButtonViaMidiAndWaitProcessed = async (
    testSupport: LightControlTestHarness,
    buttonValue: number,
  ): Promise<PersistedToggleLightCommandRecord> => {
    const result = await testSupport.receiveMidiInputUseCase.execute(
      NoteOnMessage.create(ButtonId.create(buttonValue), MidiVelocity.create(100)),
    );
    expect(result.outcome).toBe('ACCEPTED');
    if (result.outcome !== 'ACCEPTED') {
      throw new Error(
        `Expected toggle Note On for button ${buttonValue} to be ACCEPTED`,
      );
    }
    expect(result.commandKind).toBe(CommandKind.TOGGLE_LIGHT);
    return waitForPersistedStatus(
      testSupport,
      result.commandId.value,
      CommandStatus.PROCESSED,
    );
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

  it('accepts triggering Note On Messages (velocity > 0) for mapped Button Identifiers with unique Command Identifiers, timestamps, and PENDING persistence before execution completes (EARS 2.1, 4.1)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, {
      light1InitialOn: true,
      light2InitialOn: false,
    });
    testSupport.hueBridgeStub.setGetLatencyMs(250);

    const firstResult = await testSupport.receiveMidiInputUseCase.execute(
      NoteOnMessage.create(ButtonId.create(0), MidiVelocity.create(1)),
    );
    const secondResult = await testSupport.receiveMidiInputUseCase.execute(
      NoteOnMessage.create(ButtonId.create(127), MidiVelocity.create(127)),
    );

    expect(firstResult.outcome).toBe('ACCEPTED');
    expect(secondResult.outcome).toBe('ACCEPTED');
    if (
      firstResult.outcome !== 'ACCEPTED' ||
      secondResult.outcome !== 'ACCEPTED'
    ) {
      throw new Error('Expected both triggering Note On Messages to be ACCEPTED');
    }

    expect(firstResult.commandId.value.trim().length).toBeGreaterThan(0);
    expect(secondResult.commandId.value.trim().length).toBeGreaterThan(0);
    expect(firstResult.commandId.value).not.toBe(secondResult.commandId.value);
    expect(firstResult.timestamp).toBeInstanceOf(Date);
    expect(Number.isNaN(firstResult.timestamp.getTime())).toBe(false);
    expect(secondResult.timestamp).toBeInstanceOf(Date);
    expect(Number.isNaN(secondResult.timestamp.getTime())).toBe(false);

    const persistedFirstBeforeCompletion =
      await testSupport.findPersistedCommand(firstResult.commandId.value);
    const persistedSecondBeforeCompletion =
      await testSupport.findPersistedCommand(secondResult.commandId.value);

    expect(persistedFirstBeforeCompletion).toEqual({
      commandId: firstResult.commandId.value,
      buttonId: 0,
      createdAt: firstResult.timestamp.toISOString(),
      status: CommandStatus.PENDING,
    });
    expect(persistedFirstBeforeCompletion?.processedAt).toBeUndefined();
    expect(persistedFirstBeforeCompletion?.failedAt).toBeUndefined();
    expect(persistedFirstBeforeCompletion?.failureReason).toBeUndefined();

    expect(persistedSecondBeforeCompletion).toEqual({
      commandId: secondResult.commandId.value,
      buttonId: 127,
      createdAt: secondResult.timestamp.toISOString(),
      status: CommandStatus.PENDING,
    });

    await waitForPersistedStatus(
      testSupport,
      firstResult.commandId.value,
      CommandStatus.PROCESSED,
    );
    await waitForPersistedStatus(
      testSupport,
      secondResult.commandId.value,
      CommandStatus.PROCESSED,
    );
  });

  it('queries Hue Bridge Light State and switches an ON Hue Light to OFF before persisting PROCESSED when a mapped triggering Note On Message is received (EARS 2.1, 4.2, 4.3)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, { light1InitialOn: true });

    const result = await testSupport.receiveMidiInputUseCase.execute(
      NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
    );

    expect(result.outcome).toBe('ACCEPTED');
    if (result.outcome !== 'ACCEPTED') {
      throw new Error('Expected triggering Note On Message to be ACCEPTED');
    }

    const processed = await waitForPersistedStatus(
      testSupport,
      result.commandId.value,
      CommandStatus.PROCESSED,
    );

    expect(processed.commandId).toBe(result.commandId.value);
    expect(processed.buttonId).toBe(64);
    expect(processed.createdAt).toBe(result.timestamp.toISOString());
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

  it('queries Hue Bridge Light State and switches an OFF Hue Light to ON before persisting PROCESSED when a mapped triggering Note On Message is received (EARS 2.1, 4.2, 4.4)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, { light1InitialOn: false });

    const result = await testSupport.receiveMidiInputUseCase.execute(
      NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(64)),
    );

    expect(result.outcome).toBe('ACCEPTED');
    if (result.outcome !== 'ACCEPTED') {
      throw new Error('Expected triggering Note On Message to be ACCEPTED');
    }

    const processed = await waitForPersistedStatus(
      testSupport,
      result.commandId.value,
      CommandStatus.PROCESSED,
    );

    expect(processed.commandId).toBe(result.commandId.value);
    expect(processed.buttonId).toBe(64);
    expect(processed.createdAt).toBe(result.timestamp.toISOString());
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

  it('ignores Note Off Messages without storing any command or calling the Hue Bridge (EARS 2.2)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, { light1InitialOn: true });

    const nonZeroVelocityResult =
      await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(64)),
      );
    const zeroVelocityResult =
      await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );

    expect(nonZeroVelocityResult).toEqual({
      outcome: 'IGNORED_NON_TRIGGERING',
    });
    expect(zeroVelocityResult).toEqual({
      outcome: 'IGNORED_NON_TRIGGERING',
    });
    expect(await testSupport.readCommandStore()).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
  });

  it('ignores Note On Messages with velocity equal to zero without storing any command or calling the Hue Bridge (EARS 2.3)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, { light1InitialOn: true });

    const result = await testSupport.receiveMidiInputUseCase.execute(
      NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
    );

    expect(result).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });
    expect(await testSupport.readCommandStore()).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
  });

  it('ignores UnsupportedMidiMessage without storing any command or calling the Hue Bridge (EARS 2.4)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, { light1InitialOn: true });

    const result = await testSupport.receiveMidiInputUseCase.execute(
      UnsupportedMidiMessage.create(),
    );

    expect(result).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });
    expect(await testSupport.readCommandStore()).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
  });

  it('ignores triggering Note On Messages for unmapped valid Button Identifiers without storing a command, calling the Hue Bridge, or interrupting a subsequent mapped Note On Message (EARS 2.5)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, { light1InitialOn: true });

    const unmappedResult = await testSupport.receiveMidiInputUseCase.execute(
      NoteOnMessage.create(ButtonId.create(99), MidiVelocity.create(100)),
    );
    const missingCatalogLightResult =
      await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(40), MidiVelocity.create(100)),
      );

    expect(unmappedResult.outcome).toBe('IGNORED_UNMAPPED');
    if (unmappedResult.outcome !== 'IGNORED_UNMAPPED') {
      throw new Error('Expected unmapped Note On Message to be IGNORED_UNMAPPED');
    }
    expect(unmappedResult.buttonId.value).toBe(99);

    expect(missingCatalogLightResult.outcome).toBe('IGNORED_UNMAPPED');
    if (missingCatalogLightResult.outcome !== 'IGNORED_UNMAPPED') {
      throw new Error(
        'Expected Note On Message for unresolved light name to be IGNORED_UNMAPPED',
      );
    }
    expect(missingCatalogLightResult.buttonId.value).toBe(40);

    expect(await testSupport.readCommandStore()).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);

    const subsequentAccepted =
      await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(100)),
      );

    expect(subsequentAccepted.outcome).toBe('ACCEPTED');
    if (subsequentAccepted.outcome !== 'ACCEPTED') {
      throw new Error('Expected subsequent mapped Note On Message to be ACCEPTED');
    }

    const processed = await waitForPersistedStatus(
      testSupport,
      subsequentAccepted.commandId.value,
      CommandStatus.PROCESSED,
    );

    expect(processed.buttonId).toBe(64);
    expect(processed.status).toBe(CommandStatus.PROCESSED);
    expect(await testSupport.readCommandStore()).toHaveLength(1);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
      false,
    );
  });

  describe('MIDI Light Intensity Adjustment (EARS 2.1, 2.5, 5.6, 7.1-7.5, 9.1-9.5)', () => {
    it('accepts triggering Note On (velocity > 0) for the default Increase Intensity Button (36) when a dimmable Active Light is selected, persists PENDING AdjustLightIntensityCommand, and asynchronously increases brightness to PROCESSED (EARS 7.1, 9.1, 9.2, 9.4)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable1MinDimLevel: 5,
      });

      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();
      testSupport.hueBridgeStub.setGetLatencyMs(200);

      const result = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
      );

      expect(result.outcome).toBe('ACCEPTED');
      if (result.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected Increase Intensity Button Note On to be ACCEPTED',
        );
      }

      expect(result.commandKind).toBe(CommandKind.ADJUST_LIGHT_INTENSITY);
      expect(result.commandId.value.trim().length).toBeGreaterThan(0);
      expect(result.timestamp).toBeInstanceOf(Date);
      expect(Number.isNaN(result.timestamp.getTime())).toBe(false);

      const persistedPending =
        await testSupport.findPersistedIntensityCommand(result.commandId.value);
      expect(persistedPending).toEqual({
        commandId: result.commandId.value,
        lightId: 'hue-dimmable-1',
        direction: 'INCREASE',
        createdAt: result.timestamp.toISOString(),
        status: CommandStatus.PENDING,
      });
      expect(persistedPending?.processedAt).toBeUndefined();
      expect(persistedPending?.failedAt).toBeUndefined();
      expect(persistedPending?.failureReason).toBeUndefined();

      const processed = await waitForIntensityPersistedStatus(
        testSupport,
        result.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(processed.commandId).toBe(result.commandId.value);
      expect(processed.lightId).toBe('hue-dimmable-1');
      expect(processed.direction).toBe('INCREASE');
      expect(processed.createdAt).toBe(result.timestamp.toISOString());
      expect(processed.status).toBe(CommandStatus.PROCESSED);
      expectValidIsoTimestamp(processed.processedAt);
      expect(processed.failedAt).toBeUndefined();
      expect(processed.failureReason).toBeUndefined();

      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );

      const calls =
        testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1');
      expect(calls).toHaveLength(2);
      expect(calls[0]).toMatchObject({
        method: 'GET',
        path: '/clip/v2/resource/light/hue-dimmable-1',
        applicationKey: testSupport.hueApplicationKey,
        statusCode: 200,
      });
      expect(calls[1]).toMatchObject({
        method: 'PUT',
        path: '/clip/v2/resource/light/hue-dimmable-1',
        applicationKey: testSupport.hueApplicationKey,
        requestBody: { dimming: { brightness: 50 } },
        statusCode: 200,
      });
    });

    it('accepts triggering Note On (velocity > 0) for custom configured Increase (68) and Decrease (69) Intensity Buttons and treats former defaults (36/37) without mappings as IGNORED_UNMAPPED (EARS 2.5, 7.1, 7.2, 9.1-9.5)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable1MinDimLevel: 5,
        rawIncreaseButtonId: '68',
        rawDecreaseButtonId: '69',
        rawIntensityStep: '15',
      });

      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const increaseResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(68), MidiVelocity.create(90)),
      );
      expect(increaseResult.outcome).toBe('ACCEPTED');
      if (increaseResult.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected custom Increase Intensity Button Note On to be ACCEPTED',
        );
      }
      expect(increaseResult.commandKind).toBe(
        CommandKind.ADJUST_LIGHT_INTENSITY,
      );

      const processedIncrease = await waitForIntensityPersistedStatus(
        testSupport,
        increaseResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(processedIncrease.direction).toBe('INCREASE');
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(55);

      const decreaseResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(69), MidiVelocity.create(80)),
      );
      expect(decreaseResult.outcome).toBe('ACCEPTED');
      if (decreaseResult.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected custom Decrease Intensity Button Note On to be ACCEPTED',
        );
      }
      expect(decreaseResult.commandKind).toBe(
        CommandKind.ADJUST_LIGHT_INTENSITY,
      );

      const processedDecrease = await waitForIntensityPersistedStatus(
        testSupport,
        decreaseResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(processedDecrease.direction).toBe('DECREASE');
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(40);

      testSupport.hueBridgeStub.clearRecordedCalls();
      const formerDefaultIncrease =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
        );
      const formerDefaultDecrease =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(37), MidiVelocity.create(100)),
        );

      expect(formerDefaultIncrease.outcome).toBe('IGNORED_UNMAPPED');
      if (formerDefaultIncrease.outcome !== 'IGNORED_UNMAPPED') {
        throw new Error('Expected unmapped former default 36 to be IGNORED_UNMAPPED');
      }
      expect(formerDefaultIncrease.buttonId.value).toBe(36);

      expect(formerDefaultDecrease.outcome).toBe('IGNORED_UNMAPPED');
      if (formerDefaultDecrease.outcome !== 'IGNORED_UNMAPPED') {
        throw new Error('Expected unmapped former default 37 to be IGNORED_UNMAPPED');
      }
      expect(formerDefaultDecrease.buttonId.value).toBe(37);

      expect(await testSupport.readIntensityCommandStore()).toHaveLength(2);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
    });

    it('accepts triggering Note On (velocity > 0) for the default Decrease Intensity Button (37), clamps brightness at Minimum Dim Level keeping ON, and ignores adjustment when the Active Light is OFF (EARS 7.2, 9.1-9.3, 9.5)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 12,
        dimmable1MinDimLevel: 5,
      });

      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const decreaseResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(37), MidiVelocity.create(100)),
      );

      expect(decreaseResult.outcome).toBe('ACCEPTED');
      if (decreaseResult.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected Decrease Intensity Button Note On to be ACCEPTED',
        );
      }
      expect(decreaseResult.commandKind).toBe(
        CommandKind.ADJUST_LIGHT_INTENSITY,
      );

      const processedDecrease = await waitForIntensityPersistedStatus(
        testSupport,
        decreaseResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(processedDecrease.lightId).toBe('hue-dimmable-1');
      expect(processedDecrease.direction).toBe('DECREASE');
      expectValidIsoTimestamp(processedDecrease.processedAt);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(5);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );

      const calls =
        testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1');
      expect(calls).toHaveLength(2);
      expect(calls[1]).toMatchObject({
        method: 'PUT',
        path: '/clip/v2/resource/light/hue-dimmable-1',
        requestBody: { dimming: { brightness: 5 } },
        statusCode: 200,
      });

      // Turn Active Light OFF (Active Light remains hue-dimmable-1 per EARS 6.3)
      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        false,
      );
      testSupport.hueBridgeStub.clearRecordedCalls();

      const whileOffResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(37), MidiVelocity.create(100)),
      );
      expect(whileOffResult.outcome).toBe('ACCEPTED');
      if (whileOffResult.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected Decrease Intensity Button Note On while Active Light is OFF to be ACCEPTED',
        );
      }
      expect(whileOffResult.commandKind).toBe(
        CommandKind.ADJUST_LIGHT_INTENSITY,
      );

      const processedWhileOff = await waitForIntensityPersistedStatus(
        testSupport,
        whileOffResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expectValidIsoTimestamp(processedWhileOff.processedAt);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        false,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(5);
      expect(
        testSupport.hueBridgeStub
          .getCallsForLight('hue-dimmable-1')
          .map((call) => call.method),
      ).toEqual(['GET']);
    });

    it('gives precedence to active Intensity Button Mapping over colliding Button Mappings (default 36/37 and custom 68/69) and NEVER triggers a light toggle (EARS 2.1, 5.6)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable2InitialOn: false,
        dimmable2Brightness: 60,
        extraMappings: [
          { commandId: 36, name: 'Desk Lamp' },
          { commandId: 37, name: 'Studio Ceiling' },
        ],
      });

      // Before any Active Light is selected, pressing colliding 36 ignores as NO_ACTIVE_LIGHT and NEVER toggles Desk Lamp
      const noActiveResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
      );
      expect(noActiveResult.outcome).toBe('IGNORED_NO_ACTIVE_LIGHT');
      if (noActiveResult.outcome !== 'IGNORED_NO_ACTIVE_LIGHT') {
        throw new Error('Expected colliding button 36 without Active Light to return IGNORED_NO_ACTIVE_LIGHT');
      }
      expect(noActiveResult.buttonId.value).toBe(36);
      expect(noActiveResult.direction.value).toBe('INCREASE');
      expect(await testSupport.readCommandStore()).toEqual([]);
      expect(await testSupport.readIntensityCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        false,
      );

      // Turn Desk Lamp ON via non-colliding toggle button 64
      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      // Pressing colliding 36 adjusts Desk Lamp intensity and NEVER toggles Desk Lamp OFF
      const increaseResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
      );
      expect(increaseResult.outcome).toBe('ACCEPTED');
      if (increaseResult.outcome !== 'ACCEPTED') {
        throw new Error('Expected colliding button 36 with Active Light to be ACCEPTED');
      }
      expect(increaseResult.commandKind).toBe(
        CommandKind.ADJUST_LIGHT_INTENSITY,
      );

      await waitForIntensityPersistedStatus(
        testSupport,
        increaseResult.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(await testSupport.readCommandStore()).toHaveLength(1);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);

      // Pressing colliding 37 decreases Active Light (Desk Lamp) and NEVER toggles Studio Ceiling
      const decreaseResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(37), MidiVelocity.create(100)),
      );
      expect(decreaseResult.outcome).toBe('ACCEPTED');
      if (decreaseResult.outcome !== 'ACCEPTED') {
        throw new Error('Expected colliding button 37 with Active Light to be ACCEPTED');
      }
      expect(decreaseResult.commandKind).toBe(
        CommandKind.ADJUST_LIGHT_INTENSITY,
      );

      await waitForIntensityPersistedStatus(
        testSupport,
        decreaseResult.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(await testSupport.readCommandStore()).toHaveLength(1);
      expect(
        testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-2'),
      ).toEqual([]);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-2')).toBe(
        false,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(40);

      // Reconfigure with custom colliding intensity buttons 68/69
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: true,
        dimmable1Brightness: 40,
        dimmable2InitialOn: false,
        dimmable2Brightness: 60,
        rawIncreaseButtonId: '68',
        rawDecreaseButtonId: '69',
        extraMappings: [
          { commandId: 68, name: 'Desk Lamp' },
          { commandId: 69, name: 'Studio Ceiling' },
        ],
      });
      testSupport.hueBridgeStub.clearRecordedCalls();

      const customCollideResult =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(68), MidiVelocity.create(100)),
        );
      expect(customCollideResult.outcome).toBe('ACCEPTED');
      if (customCollideResult.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected custom colliding button 68 with Active Light to be ACCEPTED',
        );
      }
      expect(customCollideResult.commandKind).toBe(
        CommandKind.ADJUST_LIGHT_INTENSITY,
      );

      await waitForIntensityPersistedStatus(
        testSupport,
        customCollideResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(await testSupport.readCommandStore()).toHaveLength(1);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
    });

    it('ignores Increase and Decrease Intensity Button Note On when no Active Light is selected without recording any command, calling Hue Bridge, or interrupting subsequent MIDI input (EARS 7.3)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
      });

      const increaseIgnored = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
      );
      const decreaseIgnored = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(37), MidiVelocity.create(100)),
      );

      expect(increaseIgnored.outcome).toBe('IGNORED_NO_ACTIVE_LIGHT');
      if (increaseIgnored.outcome !== 'IGNORED_NO_ACTIVE_LIGHT') {
        throw new Error('Expected IGNORED_NO_ACTIVE_LIGHT for button 36');
      }
      expect(increaseIgnored.buttonId.value).toBe(36);
      expect(increaseIgnored.direction.value).toBe('INCREASE');

      expect(decreaseIgnored.outcome).toBe('IGNORED_NO_ACTIVE_LIGHT');
      if (decreaseIgnored.outcome !== 'IGNORED_NO_ACTIVE_LIGHT') {
        throw new Error('Expected IGNORED_NO_ACTIVE_LIGHT for button 37');
      }
      expect(decreaseIgnored.buttonId.value).toBe(37);
      expect(decreaseIgnored.direction.value).toBe('DECREASE');

      expect(await testSupport.readCommandStore()).toEqual([]);
      expect(await testSupport.readIntensityCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);

      // Subsequent valid toggle and intensity input continue uninterrupted
      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);

      const subsequentIntensity =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
        );
      expect(subsequentIntensity.outcome).toBe('ACCEPTED');
      if (subsequentIntensity.outcome !== 'ACCEPTED') {
        throw new Error('Expected subsequent intensity input to be ACCEPTED');
      }
      expect(subsequentIntensity.commandKind).toBe(
        CommandKind.ADJUST_LIGHT_INTENSITY,
      );

      await waitForIntensityPersistedStatus(
        testSupport,
        subsequentIntensity.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
    });

    it('ignores Increase and Decrease Intensity Button Note On when the Active Light is non-dimmable without recording any command, calling Hue Bridge, or interrupting subsequent MIDI input (EARS 7.4)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        plugInitialOn: false,
      });

      // Turn non-dimmable Coffee Machine Plug ON so it becomes the Active Light
      await toggleButtonViaMidiAndWaitProcessed(testSupport, 66);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const increaseIgnored = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
      );
      const decreaseIgnored = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(37), MidiVelocity.create(100)),
      );

      expect(increaseIgnored.outcome).toBe('IGNORED_NON_DIMMABLE_ACTIVE_LIGHT');
      if (increaseIgnored.outcome !== 'IGNORED_NON_DIMMABLE_ACTIVE_LIGHT') {
        throw new Error(
          'Expected IGNORED_NON_DIMMABLE_ACTIVE_LIGHT for button 36',
        );
      }
      expect(increaseIgnored.buttonId.value).toBe(36);
      expect(increaseIgnored.direction.value).toBe('INCREASE');
      expect(increaseIgnored.activeLightId.value).toBe('hue-plug-1');

      expect(decreaseIgnored.outcome).toBe('IGNORED_NON_DIMMABLE_ACTIVE_LIGHT');
      if (decreaseIgnored.outcome !== 'IGNORED_NON_DIMMABLE_ACTIVE_LIGHT') {
        throw new Error(
          'Expected IGNORED_NON_DIMMABLE_ACTIVE_LIGHT for button 37',
        );
      }
      expect(decreaseIgnored.buttonId.value).toBe(37);
      expect(decreaseIgnored.direction.value).toBe('DECREASE');
      expect(decreaseIgnored.activeLightId.value).toBe('hue-plug-1');

      expect(await testSupport.readIntensityCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      expect(await testSupport.readCommandStore()).toHaveLength(1);

      // Subsequent toggle to dimmable light and intensity press continue uninterrupted
      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);

      const subsequentIntensity =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
        );
      expect(subsequentIntensity.outcome).toBe('ACCEPTED');
      if (subsequentIntensity.outcome !== 'ACCEPTED') {
        throw new Error('Expected subsequent intensity input to be ACCEPTED');
      }
      expect(subsequentIntensity.commandKind).toBe(
        CommandKind.ADJUST_LIGHT_INTENSITY,
      );

      await waitForIntensityPersistedStatus(
        testSupport,
        subsequentIntensity.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
    });

    it('ignores Note Off, Note On with velocity 0, and UnsupportedMidiMessage on Increase and Decrease Intensity Buttons without recording a command or calling Hue Bridge (EARS 7.5)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
      });

      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const results = await Promise.all([
        testSupport.receiveMidiInputUseCase.execute(
          NoteOffMessage.create(ButtonId.create(36), MidiVelocity.create(64)),
        ),
        testSupport.receiveMidiInputUseCase.execute(
          NoteOffMessage.create(ButtonId.create(37), MidiVelocity.create(0)),
        ),
        testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(0)),
        ),
        testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(37), MidiVelocity.create(0)),
        ),
        testSupport.receiveMidiInputUseCase.execute(
          UnsupportedMidiMessage.create(),
        ),
      ]);

      for (const result of results) {
        expect(result).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });
      }
      expect(await testSupport.readIntensityCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(40);
    });
  });
});
