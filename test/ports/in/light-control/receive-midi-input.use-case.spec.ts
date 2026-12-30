import {
  NoteOffMessage,
  NoteOnMessage,
  UnsupportedMidiMessage,
} from '../../../../src/domain/model/light-control/midi-input.vo';
import { ButtonId } from '../../../../src/domain/model/shared/button-id.vo';
import { CommandKind } from '../../../../src/domain/model/shared/command-kind.vo';
import { CommandStatus } from '../../../../src/domain/model/shared/command-status.vo';
import { LightStateSynchronizationPhase } from '../../../../src/domain/model/shared/light-state-synchronization-phase.vo';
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
      readonly rawHoldThresholdMs?: string;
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
  };

  const toggleButtonViaMidiAndWaitProcessed = async (
    testSupport: LightControlTestHarness,
    buttonValue: number,
    isDimmable = true,
  ): Promise<PersistedToggleLightCommandRecord> => {
    const buttonId = ButtonId.create(buttonValue);
    const pressResult = await testSupport.receiveMidiInputUseCase.execute(
      NoteOnMessage.create(buttonId, MidiVelocity.create(100)),
    );
    const result = isDimmable
      ? await (async () => {
          expect(pressResult.outcome).toBe('HOLD_PRESS_STARTED');
          return testSupport.receiveMidiInputUseCase.execute(
            NoteOffMessage.create(buttonId, MidiVelocity.create(0)),
          );
        })()
      : pressResult;
    expect(result.outcome).toBe('ACCEPTED');
    if (result.outcome !== 'ACCEPTED') {
      throw new Error(
        `Expected toggle for button ${buttonValue} to be ACCEPTED`,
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
      await toggleButtonViaMidiAndWaitProcessed(testSupport, 66, false);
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

  describe('direct Hold-to-Dim light intensity control (EARS 2.1-2.3, 6.4-6.5, 10.3-10.11)', () => {
    const rampStartBaselineByLightId = new Map<string, number>();

    beforeEach(() => {
      rampStartBaselineByLightId.clear();
    });

    const countRampStartLogs = (
      testSupport: LightControlTestHarness,
      lightId: string,
    ): number =>
      testSupport.recordedInfos.filter(
        (message) =>
          message.includes(
            '[HoldToDimCoordinator] Started Light Intensity Ramp:',
          ) &&
          (message.includes(`lightId=${lightId},`) ||
            message.includes(`lightId=${lightId} `) ||
            message.endsWith(`lightId=${lightId}`)),
      ).length;

    const waitForActiveRamp = (
      testSupport: LightControlTestHarness,
      lightId: string,
      expectedAction?: 'up' | 'down',
    ) => {
      const baseline = rampStartBaselineByLightId.get(lightId) ?? 0;
      return waitForCondition(
        () => {
          const ramp = testSupport.hueBridgeStub.getActiveRamp(lightId);
          return ramp !== undefined &&
            (expectedAction === undefined || ramp.action === expectedAction) &&
            countRampStartLogs(testSupport, lightId) > baseline
            ? ramp
            : undefined;
        },
        { description: `active ramp on ${lightId}` },
      );
    };

    const expectHoldStart = async (
      testSupport: LightControlTestHarness,
      buttonValue: number,
      lightId: string,
    ): Promise<void> => {
      rampStartBaselineByLightId.set(
        lightId,
        countRampStartLogs(testSupport, lightId),
      );
      const res = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(buttonValue), MidiVelocity.create(100)),
      );
      expect(res.outcome).toBe('HOLD_PRESS_STARTED');
      if (res.outcome !== 'HOLD_PRESS_STARTED') {
        throw new Error(`Expected HOLD_PRESS_STARTED for button ${buttonValue}`);
      }
      expect(res.buttonId.value).toBe(buttonValue);
      expect(res.lightId.value).toBe(lightId);
    };

    const expectRampStop = async (
      testSupport: LightControlTestHarness,
      buttonValue: number,
      lightId: string,
      viaZeroVelocityNoteOn = false,
    ): Promise<void> => {
      const msg = viaZeroVelocityNoteOn
        ? NoteOnMessage.create(ButtonId.create(buttonValue), MidiVelocity.create(0))
        : NoteOffMessage.create(ButtonId.create(buttonValue), MidiVelocity.create(0));
      const res = await testSupport.receiveMidiInputUseCase.execute(msg);
      expect(res.outcome).toBe('HOLD_RAMP_STOPPED');
      if (res.outcome !== 'HOLD_RAMP_STOPPED') {
        throw new Error(`Expected HOLD_RAMP_STOPPED for button ${buttonValue}`);
      }
      expect(res.buttonId.value).toBe(buttonValue);
      expect(res.lightId.value).toBe(lightId);
    };

    it('accepts toggle on dimmable short-press release via NoteOff and NoteOn(0), toggles non-dimmable immediately, and ignores unpressed releases (EARS 2.1, 2.2, 2.3, 10.3)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: false,
        plugInitialOn: false,
        rawHoldThresholdMs: '5000',
      });

      expect(
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(64)),
        ),
      ).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });
      expect(
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
        ),
      ).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });
      expect(await testSupport.readCommandStore()).toEqual([]);

      await toggleButtonViaMidiAndWaitProcessed(testSupport, 66, false);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-plug-1')).toBe(true);
      expect(
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOffMessage.create(ButtonId.create(66), MidiVelocity.create(0)),
        ),
      ).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });

      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      expect(await testSupport.readCommandStore()).toHaveLength(1);
      expect(testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1')).toEqual([]);
      const noteOffToggle = await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );
      expect(noteOffToggle.outcome).toBe('ACCEPTED');
      if (noteOffToggle.outcome !== 'ACCEPTED') {
        throw new Error('Expected NoteOff short-press release to be ACCEPTED');
      }
      expect(noteOffToggle.commandKind).toBe(CommandKind.TOGGLE_LIGHT);
      await waitForPersistedStatus(testSupport, noteOffToggle.commandId.value, CommandStatus.PROCESSED);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(true);

      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      const noteOnZeroToggle = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );
      expect(noteOnZeroToggle.outcome).toBe('ACCEPTED');
      if (noteOnZeroToggle.outcome !== 'ACCEPTED') {
        throw new Error('Expected NoteOn(0) short-press release to be ACCEPTED');
      }
      expect(noteOnZeroToggle.commandKind).toBe(CommandKind.TOGGLE_LIGHT);
      await waitForPersistedStatus(testSupport, noteOnZeroToggle.commandId.value, CommandStatus.PROCESSED);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(false);
    });

    it('starts dimming_delta ramp after HoldThreshold on ON dimmable light and stops via NoteOff and NoteOn(0) without toggling (EARS 10.4, 10.7)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: true,
        dimmable1Brightness: 40,
        dimmable1MinDimLevel: 5,
        rawHoldThresholdMs: '30',
      });

      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      const rampUp = await waitForActiveRamp(testSupport, 'hue-dimmable-1', 'up');
      expect(rampUp).toEqual({ action: 'up', brightnessDelta: 60, durationMs: 1800 });

      const calls1 = testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1');
      expect(calls1.map((c) => c.method)).toEqual(['GET', 'PUT']);
      expect(calls1[1]?.requestBody).toEqual({
        dimming_delta: { action: 'up', brightness_delta: 60 },
        dynamics: { duration: 1800 },
      });
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(true);
      expect(await testSupport.readCommandStore()).toEqual([]);

      await expectRampStop(testSupport, 64, 'hue-dimmable-1', false);
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1')).toBeUndefined();
      expect(testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1')[2]?.requestBody).toEqual({
        dimming_delta: { action: 'stop' },
      });
      expect(await testSupport.readCommandStore()).toEqual([]);

      testSupport.hueBridgeStub.clearRecordedCalls();
      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      const rampDown = await waitForActiveRamp(testSupport, 'hue-dimmable-1', 'down');
      expect(rampDown).toEqual({ action: 'down', brightnessDelta: 35, durationMs: 1050 });
      await expectRampStop(testSupport, 64, 'hue-dimmable-1', true);
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1')).toBeUndefined();
      expect(testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1')[2]?.requestBody).toEqual({
        dimming_delta: { action: 'stop' },
      });
      expect(await testSupport.readCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(true);
    });

    it('turns OFF dimmable light ON preserving intensity, updates ActiveLight and lastKnownLightStates, emits HoldToDimLightTurnedOnEvent, and starts ramp (EARS 6.4, 6.5, 10.5)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 42,
        dimmable1MinDimLevel: 5,
        dimmable2InitialOn: false,
        plugInitialOn: false,
        rawHoldThresholdMs: '30',
      });

      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      });
      await toggleButtonViaMidiAndWaitProcessed(testSupport, 65);
      expect((await testSupport.getActiveLightSnapshot()).lightId).toBe('hue-dimmable-2');

      testSupport.hueBridgeStub.clearRecordedCalls();
      testSupport.clearHoldToDimTurnedOnEvents();

      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      const ramp = await waitForActiveRamp(testSupport, 'hue-dimmable-1', 'up');
      expect(ramp).toEqual({ action: 'up', brightnessDelta: 58, durationMs: 1740 });

      const calls = testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1');
      expect(calls.map((c) => c.method)).toEqual(['GET', 'PUT', 'PUT']);
      expect(calls[1]?.requestBody).toEqual({ on: { on: true } });
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(true);
      expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1')).toBe(42);
      expect((await testSupport.getActiveLightSnapshot()).lightId).toBe('hue-dimmable-1');

      const events = await waitForCondition(
        () => (testSupport.holdToDimTurnedOnEvents.length > 0 ? testSupport.holdToDimTurnedOnEvents : undefined),
        { description: 'HoldToDimLightTurnedOnEvent emission' },
      );
      expect(events).toHaveLength(1);
      expect(events[0]?.eventType).toBe('HOLD_TO_DIM_LIGHT_TURNED_ON');
      expect(events[0]?.buttonId.value).toBe(64);
      expect(events[0]?.lightId.value).toBe('hue-dimmable-1');
      expect(events[0]?.occurredAt).toBeInstanceOf(Date);
      await expectRampStop(testSupport, 64, 'hue-dimmable-1');

      await toggleButtonViaMidiAndWaitProcessed(testSupport, 66, false);
      expect((await testSupport.getActiveLightSnapshot()).lightId).toBe('hue-plug-1');
      const syncResult = await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      });
      expect(syncResult.outcome).toBe('COMPLETED');
      expect((await testSupport.getActiveLightSnapshot()).lightId).toBe('hue-plug-1');
    });

    it('alternates INCREASE/DECREASE per light, auto-reverses at 100% and custom/default minDimLevel, and clamps delta without switching OFF (EARS 10.6)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: true,
        dimmable1Brightness: 50,
        dimmable1MinDimLevel: 10,
        dimmable2InitialOn: true,
        dimmable2Brightness: 100,
        rawHoldThresholdMs: '30',
      });

      const holdAndReadRamp = async (button: number, lightId: string) => {
        await expectHoldStart(testSupport, button, lightId);
        const ramp = await waitForActiveRamp(testSupport, lightId);
        await expectRampStop(testSupport, button, lightId);
        return ramp;
      };

      expect((await holdAndReadRamp(64, 'hue-dimmable-1'))).toMatchObject({ action: 'up', brightnessDelta: 50 });
      expect((await holdAndReadRamp(64, 'hue-dimmable-1'))).toMatchObject({ action: 'down', brightnessDelta: 40 });
      expect((await holdAndReadRamp(64, 'hue-dimmable-1'))).toMatchObject({ action: 'up', brightnessDelta: 50 });

      testSupport.hueBridgeStub.setDimmableLight('hue-dimmable-1', true, 8, {
        name: 'Desk Lamp',
        minDimLevel: 10,
      });
      expect((await holdAndReadRamp(64, 'hue-dimmable-1'))).toMatchObject({ action: 'up', brightnessDelta: 92 });

      expect((await holdAndReadRamp(65, 'hue-dimmable-2'))).toMatchObject({ action: 'down', brightnessDelta: 99 });
      testSupport.hueBridgeStub.setDimmableLight('hue-dimmable-2', true, 50, { name: 'Studio Ceiling' });
      expect((await holdAndReadRamp(65, 'hue-dimmable-2'))).toMatchObject({ action: 'up', brightnessDelta: 50 });
      testSupport.hueBridgeStub.setDimmableLight('hue-dimmable-2', true, 1, { name: 'Studio Ceiling' });
      expect((await holdAndReadRamp(65, 'hue-dimmable-2'))).toMatchObject({ action: 'up', brightnessDelta: 99 });

      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(true);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-2')).toBe(true);
      expect(await testSupport.readCommandStore()).toEqual([]);
    });

    it('handles STARTING_RAMP release races during GET and start-ramp PUT and ignores duplicate release (EARS 10.7)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: true,
        dimmable1Brightness: 40,
        dimmable1MinDimLevel: 5,
        rawHoldThresholdMs: '60',
      });

      const getGate = testSupport.hueBridgeStub.holdNextGet('hue-dimmable-1');
      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      await getGate.arrived;
      await expectRampStop(testSupport, 64, 'hue-dimmable-1', false);
      expect(
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
        ),
      ).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });
      getGate.release();

      await waitForCondition(
        async () => {
          const res = await testSupport.receiveMidiInputUseCase.execute(
            NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(100)),
          );
          return res.outcome === 'HOLD_PRESS_STARTED' ? res : undefined;
        },
        { description: 'button 64 to clear after cancelled GET' },
      );
      expect(
        testSupport.hueBridgeStub
          .getCallsForLight('hue-dimmable-1')
          .filter((c) => c.method === 'PUT'),
      ).toEqual([]);
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1')).toBeUndefined();
      const shortRel = await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );
      expect(shortRel.outcome).toBe('ACCEPTED');
      if (shortRel.outcome !== 'ACCEPTED') {
        throw new Error('Expected short-press ACCEPTED after GET race cancel');
      }
      await waitForPersistedStatus(testSupport, shortRel.commandId.value, CommandStatus.PROCESSED);

      testSupport.hueBridgeStub.setDimmableLight('hue-dimmable-1', true, 40, {
        name: 'Desk Lamp',
        minDimLevel: 5,
      });
      testSupport.hueBridgeStub.clearRecordedCalls();
      const putGate = testSupport.hueBridgeStub.holdNextPut('hue-dimmable-1');
      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      await putGate.arrived;
      await expectRampStop(testSupport, 64, 'hue-dimmable-1', false);
      expect(
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
        ),
      ).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });
      putGate.release();

      const putCalls = await waitForCondition(
        () => {
          const puts = testSupport.hueBridgeStub
            .getCallsForLight('hue-dimmable-1')
            .filter((c) => c.method === 'PUT');
          return puts.length >= 2 &&
            testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1') === undefined
            ? puts
            : undefined;
        },
        { description: 'immediate stop PUT after held start-ramp PUT completes' },
      );
      expect(putCalls[0]?.requestBody).toMatchObject({ dimming_delta: { action: 'up' } });
      expect(putCalls[1]?.requestBody).toEqual({ dimming_delta: { action: 'stop' } });
      expect(await testSupport.readCommandStore()).toHaveLength(1);
    });

    it('ignores duplicate NoteOn(vel>0) across PRESS_PENDING, STARTING_RAMP, and RAMPING without restarting or duplicating (EARS 10.8)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: true,
        dimmable1Brightness: 40,
        rawHoldThresholdMs: '60',
      });

      const expectDuplicateIgnored = async (): Promise<void> => {
        const dup = await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(110)),
        );
        expect(dup.outcome).toBe('IGNORED_DUPLICATE_PRESS');
        if (dup.outcome !== 'IGNORED_DUPLICATE_PRESS') {
          throw new Error('Expected IGNORED_DUPLICATE_PRESS');
        }
        expect(dup.buttonId.value).toBe(64);
      };

      const getGate = testSupport.hueBridgeStub.holdNextGet('hue-dimmable-1');
      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      await expectDuplicateIgnored();
      await getGate.arrived;
      await expectDuplicateIgnored();
      getGate.release();

      await waitForActiveRamp(testSupport, 'hue-dimmable-1', 'up');
      await expectDuplicateIgnored();
      expect(
        testSupport.hueBridgeStub
          .getCallsForLight('hue-dimmable-1')
          .filter((c) => c.method === 'PUT'),
      ).toHaveLength(1);
      await expectRampStop(testSupport, 64, 'hue-dimmable-1');
      expect(await testSupport.readCommandStore()).toEqual([]);
    });

    it('tracks independent concurrent holds across lights, same-light button session ownership, and concurrent intensity/remote commands (EARS 10.9)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable1MinDimLevel: 5,
        dimmable2InitialOn: true,
        dimmable2Brightness: 60,
        plugInitialOn: false,
        rawHoldThresholdMs: '30',
        extraMappings: [{ commandId: 70, name: 'Desk Lamp' }],
      });

      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      await expectHoldStart(testSupport, 65, 'hue-dimmable-2');
      await waitForActiveRamp(testSupport, 'hue-dimmable-1', 'up');
      await waitForActiveRamp(testSupport, 'hue-dimmable-2', 'up');

      const intensityRes = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
      );
      expect(intensityRes.outcome).toBe('ACCEPTED');
      if (intensityRes.outcome !== 'ACCEPTED') {
        throw new Error('Expected intensity button ACCEPTED during concurrent holds');
      }
      await waitForIntensityPersistedStatus(testSupport, intensityRes.commandId.value, CommandStatus.PROCESSED);
      expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1')).toBe(50);

      const remoteToggle = await testSupport.submitToggleLightCommandUseCase.execute({
        buttonId: ButtonId.create(66),
      });
      await waitForPersistedStatus(testSupport, remoteToggle.commandId.value, CommandStatus.PROCESSED);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-plug-1')).toBe(true);
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1')?.action).toBe('up');
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-2')?.action).toBe('up');

      await expectRampStop(testSupport, 64, 'hue-dimmable-1');
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1')).toBeUndefined();
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-2')?.action).toBe('up');
      await expectRampStop(testSupport, 65, 'hue-dimmable-2');
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-2')).toBeUndefined();

      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      await waitForActiveRamp(testSupport, 'hue-dimmable-1', 'down');
      await expectHoldStart(testSupport, 70, 'hue-dimmable-1');
      await waitForActiveRamp(testSupport, 'hue-dimmable-1', 'up');
      testSupport.hueBridgeStub.clearRecordedCalls();

      await expectRampStop(testSupport, 64, 'hue-dimmable-1');
      expect(testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1')).toEqual([]);
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1')?.action).toBe('up');

      await expectRampStop(testSupport, 70, 'hue-dimmable-1');
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1')).toBeUndefined();
      expect(testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1')[0]?.requestBody).toEqual({
        dimming_delta: { action: 'stop' },
      });
    });

    it('logs warning, starts no ramp, and clears press state without toggling on release when Hue reports non-dimmable at HoldThreshold (EARS 10.10)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: true,
        plugInitialOn: false,
        rawHoldThresholdMs: '30',
      });
      testSupport.hueBridgeStub.setLight('hue-dimmable-1', true, 'Desk Lamp');
      testSupport.clearRecordedWarnings();

      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      await waitForCondition(
        () => testSupport.recordedWarnings.find((w) => w.includes('hue-dimmable-1')),
        { description: 'non-dimmable hold warning' },
      );

      expect(
        testSupport.hueBridgeStub
          .getCallsForLight('hue-dimmable-1')
          .filter((c) => c.method === 'PUT'),
      ).toEqual([]);
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1')).toBeUndefined();
      expect(
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
        ),
      ).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });
      expect(await testSupport.readCommandStore()).toEqual([]);

      await toggleButtonViaMidiAndWaitProcessed(testSupport, 66, false);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-plug-1')).toBe(true);
    });

    it('isolates Hue GET, turn-ON PUT, start-ramp PUT, and stop-ramp PUT failures cleanly without stuck press state (EARS 10.11)', async () => {
      const testSupport = requireSupport();
      await configureIntensityLights(testSupport, {
        dimmable1InitialOn: true,
        dimmable1Brightness: 40,
        dimmable1MinDimLevel: 5,
        rawHoldThresholdMs: '60',
      });

      const recoverShortPress = async (expectedOn: boolean): Promise<void> => {
        await waitForCondition(
          async () => {
            const res = await testSupport.receiveMidiInputUseCase.execute(
              NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(100)),
            );
            return res.outcome === 'HOLD_PRESS_STARTED' ? res : undefined;
          },
          { description: 'button 64 press state reset after failure' },
        );
        const rel = await testSupport.receiveMidiInputUseCase.execute(
          NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
        );
        expect(rel.outcome).toBe('ACCEPTED');
        if (rel.outcome !== 'ACCEPTED') {
          throw new Error('Expected recovery short-press toggle ACCEPTED');
        }
        await waitForPersistedStatus(testSupport, rel.commandId.value, CommandStatus.PROCESSED);
        expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(expectedOn);
      };

      testSupport.hueBridgeStub.failNextGet('hue-dimmable-1', { kind: 'HTTP_STATUS', statusCode: 500 });
      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      await waitForCondition(
        () => testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1').find((c) => c.statusCode === 500),
        { description: 'Hue GET 500 failure' },
      );
      await recoverShortPress(false);

      testSupport.hueBridgeStub.clearRecordedCalls();
      testSupport.clearHoldToDimTurnedOnEvents();
      testSupport.hueBridgeStub.failNextPut('hue-dimmable-1', { kind: 'HTTP_STATUS', statusCode: 500 });
      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      await waitForCondition(
        () => testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1').find((c) => c.method === 'PUT' && c.statusCode === 500),
        { description: 'Hue turn-ON PUT 500 failure' },
      );
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1')).toBeUndefined();
      expect(testSupport.holdToDimTurnedOnEvents).toEqual([]);
      await recoverShortPress(true);

      testSupport.hueBridgeStub.clearRecordedCalls();
      testSupport.hueBridgeStub.failNextPut('hue-dimmable-1', { kind: 'HTTP_STATUS', statusCode: 500 });
      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      await waitForCondition(
        () => testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1').find((c) => c.method === 'PUT' && c.statusCode === 500),
        { description: 'Hue start-ramp PUT 500 failure' },
      );
      expect(testSupport.hueBridgeStub.getActiveRamp('hue-dimmable-1')).toBeUndefined();
      await recoverShortPress(false);
      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);

      await expectHoldStart(testSupport, 64, 'hue-dimmable-1');
      await waitForActiveRamp(testSupport, 'hue-dimmable-1');
      testSupport.hueBridgeStub.failNextPut('hue-dimmable-1', { kind: 'HTTP_STATUS', statusCode: 500 });
      const stopFail = await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );
      expect(stopFail.outcome).toBe('HOLD_RAMP_STOP_FAILED');
      if (stopFail.outcome !== 'HOLD_RAMP_STOP_FAILED') {
        throw new Error('Expected HOLD_RAMP_STOP_FAILED');
      }
      expect(stopFail.buttonId.value).toBe(64);
      expect(stopFail.lightId.value).toBe('hue-dimmable-1');

      const intensityRes = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
      );
      expect(intensityRes.outcome).toBe('ACCEPTED');
      if (intensityRes.outcome !== 'ACCEPTED') {
        throw new Error('Expected intensity button ACCEPTED after stop failure');
      }
      await waitForIntensityPersistedStatus(testSupport, intensityRes.commandId.value, CommandStatus.PROCESSED);
      expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1')).toBe(50);

      await toggleButtonViaMidiAndWaitProcessed(testSupport, 64);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(false);
    });
  });
});
