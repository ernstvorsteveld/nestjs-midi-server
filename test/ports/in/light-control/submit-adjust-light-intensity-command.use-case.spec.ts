import {
  InvalidIntensityDirectionError,
  LightNotDimmableError,
  NoActiveLightSelectedError,
} from '../../../../src/domain/model/light-control/errors';
import { IntensityDirection } from '../../../../src/domain/model/light-control/intensity-direction.vo';
import { ButtonId } from '../../../../src/domain/model/shared/button-id.vo';
import { CommandStatus } from '../../../../src/domain/model/shared/command-status.vo';
import type {
  PersistedAdjustLightIntensityCommandRecord,
  PersistedToggleLightCommandRecord,
} from '../../../support/fixtures';
import type { HueStubFailureMode } from '../../../support/hue-bridge-http-stub';
import { waitForCondition } from '../../../support/polling';
import { LightControlTestHarness } from '../../../support/wiring';

describe('SubmitAdjustLightIntensityCommandUseCase (Inbound Port)', () => {
  let support: LightControlTestHarness | undefined;

  const requireSupport = (): LightControlTestHarness => {
    if (!support) {
      throw new Error('LightControlTestHarness was not initialized');
    }
    return support;
  };

  const configureLights = async (
    testSupport: LightControlTestHarness,
    options: {
      readonly dimmable1InitialOn?: boolean;
      readonly dimmable1Brightness?: number;
      readonly dimmable1MinDimLevel?: number;
      readonly dimmable2InitialOn?: boolean;
      readonly dimmable2Brightness?: number;
      readonly dimmable2MinDimLevel?: number;
      readonly plugInitialOn?: boolean;
      readonly rawIntensityStep?: string;
    } = {},
  ): Promise<void> => {
    const dimmable1InitialOn = options.dimmable1InitialOn ?? false;
    const dimmable1Brightness = options.dimmable1Brightness ?? 40;
    const dimmable1MinDimLevel = options.dimmable1MinDimLevel ?? 5;
    const dimmable2InitialOn = options.dimmable2InitialOn ?? false;
    const dimmable2Brightness = options.dimmable2Brightness ?? 50;
    const dimmable2MinDimLevel = options.dimmable2MinDimLevel;
    const plugInitialOn = options.plugInitialOn ?? false;

    if (options.rawIntensityStep !== undefined) {
      testSupport.setIntensityControlConfigOverrides({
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
        dimming:
          dimmable2MinDimLevel === undefined
            ? { brightness: dimmable2Brightness }
            : {
                brightness: dimmable2Brightness,
                min_dim_level: dimmable2MinDimLevel,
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
        minDimLevel: dimmable2MinDimLevel,
      },
    );
    testSupport.hueBridgeStub.setLight(
      'hue-plug-1',
      plugInitialOn,
      'Coffee Machine Plug',
    );

    await testSupport.loadLightControlConfigurationUseCase.execute();
  };

  const waitForTogglePersistedStatus = async (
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
        description: `toggle command ${commandId} to reach status ${expectedStatus}`,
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

  const toggleButtonAndWaitProcessed = async (
    testSupport: LightControlTestHarness,
    buttonValue: number,
  ): Promise<PersistedToggleLightCommandRecord> => {
    const accepted = await testSupport.submitToggleLightCommandUseCase.execute({
      buttonId: ButtonId.create(buttonValue),
    });
    return waitForTogglePersistedStatus(
      testSupport,
      accepted.commandId.value,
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

  it('accepts INCREASE and DECREASE commands targeting the currently selected dimmable Active Light with unique Command Identifiers, timestamps, and PENDING persistence before execution completes (EARS 8.1, 9.1)', async () => {
    const testSupport = requireSupport();
    await configureLights(testSupport, {
      dimmable1InitialOn: false,
      dimmable1Brightness: 40,
    });
    await toggleButtonAndWaitProcessed(testSupport, 64);

    testSupport.hueBridgeStub.setGetLatencyMs(250);

    const firstAccepted =
      await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
        direction: IntensityDirection.fromString('INCREASE'),
      });
    const secondAccepted =
      await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
        direction: IntensityDirection.fromString('DECREASE'),
      });

    expect(firstAccepted.commandId.value.trim().length).toBeGreaterThan(0);
    expect(secondAccepted.commandId.value.trim().length).toBeGreaterThan(0);
    expect(firstAccepted.commandId.value).not.toBe(
      secondAccepted.commandId.value,
    );
    expect(firstAccepted.timestamp).toBeInstanceOf(Date);
    expect(Number.isNaN(firstAccepted.timestamp.getTime())).toBe(false);
    expect(secondAccepted.timestamp).toBeInstanceOf(Date);
    expect(Number.isNaN(secondAccepted.timestamp.getTime())).toBe(false);

    const persistedFirstBeforeCompletion =
      await testSupport.findPersistedIntensityCommand(
        firstAccepted.commandId.value,
      );
    const persistedSecondBeforeCompletion =
      await testSupport.findPersistedIntensityCommand(
        secondAccepted.commandId.value,
      );

    expect(persistedFirstBeforeCompletion).toEqual({
      commandId: firstAccepted.commandId.value,
      lightId: 'hue-dimmable-1',
      direction: 'INCREASE',
      createdAt: firstAccepted.timestamp.toISOString(),
      status: CommandStatus.PENDING,
    });
    expect(persistedFirstBeforeCompletion?.processedAt).toBeUndefined();
    expect(persistedFirstBeforeCompletion?.failedAt).toBeUndefined();
    expect(persistedFirstBeforeCompletion?.failureReason).toBeUndefined();

    expect(persistedSecondBeforeCompletion).toEqual({
      commandId: secondAccepted.commandId.value,
      lightId: 'hue-dimmable-1',
      direction: 'DECREASE',
      createdAt: secondAccepted.timestamp.toISOString(),
      status: CommandStatus.PENDING,
    });
    expect(persistedSecondBeforeCompletion?.processedAt).toBeUndefined();
    expect(persistedSecondBeforeCompletion?.failedAt).toBeUndefined();
    expect(persistedSecondBeforeCompletion?.failureReason).toBeUndefined();

    await waitForIntensityPersistedStatus(
      testSupport,
      firstAccepted.commandId.value,
      CommandStatus.PROCESSED,
    );
    await waitForIntensityPersistedStatus(
      testSupport,
      secondAccepted.commandId.value,
      CommandStatus.PROCESSED,
    );
  });

  describe('when Intensity Direction is invalid (EARS 8.2)', () => {
    it.each(['', '   ', 'UP', 'DOWN', 'increase', 'decrease', 'BRIGHTER'])(
      'rejects invalid IntensityDirection value %p with InvalidIntensityDirectionError without recording a command or calling the Hue Bridge (EARS 8.2)',
      async (invalidDirection) => {
        const testSupport = requireSupport();
        await configureLights(testSupport, { dimmable1InitialOn: false });
        await toggleButtonAndWaitProcessed(testSupport, 64);
        testSupport.hueBridgeStub.clearRecordedCalls();

        let thrownError: unknown;
        try {
          const direction = IntensityDirection.fromString(invalidDirection);
          await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
            direction,
          });
        } catch (error: unknown) {
          thrownError = error;
        }

        expect(thrownError).toBeInstanceOf(InvalidIntensityDirectionError);
        expect((thrownError as InvalidIntensityDirectionError).errorCode).toBe(
          'INVALID_INTENSITY_DIRECTION',
        );
        expect(await testSupport.readIntensityCommandStore()).toEqual([]);
        expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      },
    );
  });

  describe('when no Active Light is currently selected (EARS 6.1, 8.3)', () => {
    it.each([
      { label: 'INCREASE', direction: IntensityDirection.INCREASE },
      { label: 'DECREASE', direction: IntensityDirection.DECREASE },
    ])(
      'rejects valid direction $label with NoActiveLightSelectedError without recording a command or calling the Hue Bridge (EARS 6.1, 8.3)',
      async ({ direction }) => {
        const testSupport = requireSupport();
        await configureLights(testSupport, {
          dimmable1InitialOn: false,
          dimmable2InitialOn: true,
        });

        expect(await testSupport.getActiveLightSnapshot()).toEqual({
          lightId: undefined,
          selectedAt: undefined,
        });

        let thrownError: unknown;
        try {
          await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
            direction,
          });
        } catch (error: unknown) {
          thrownError = error;
        }

        expect(thrownError).toBeInstanceOf(NoActiveLightSelectedError);
        expect((thrownError as NoActiveLightSelectedError).errorCode).toBe(
          'NO_ACTIVE_LIGHT_SELECTED',
        );
        expect(await testSupport.readIntensityCommandStore()).toEqual([]);
        expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      },
    );
  });

  describe('when the currently selected Active Light is not a Dimmable Light (EARS 8.4)', () => {
    it.each([
      { label: 'INCREASE', direction: IntensityDirection.INCREASE },
      { label: 'DECREASE', direction: IntensityDirection.DECREASE },
    ])(
      'rejects valid direction $label with LightNotDimmableError without recording a command or calling the Hue Bridge (EARS 8.4)',
      async ({ direction }) => {
        const testSupport = requireSupport();
        await configureLights(testSupport, { plugInitialOn: false });
        await toggleButtonAndWaitProcessed(testSupport, 66);

        const activeSnapshot = await testSupport.getActiveLightSnapshot();
        expect(activeSnapshot.lightId).toBe('hue-plug-1');

        testSupport.hueBridgeStub.clearRecordedCalls();

        let thrownError: unknown;
        try {
          await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
            direction,
          });
        } catch (error: unknown) {
          thrownError = error;
        }

        expect(thrownError).toBeInstanceOf(LightNotDimmableError);
        expect((thrownError as LightNotDimmableError).errorCode).toBe(
          'LIGHT_NOT_DIMMABLE',
        );
        expect(await testSupport.readIntensityCommandStore()).toEqual([]);
        expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      },
    );
  });

  describe('Active Light selection drives target of intensity adjustments (EARS 6.2, 6.3)', () => {
    it('replaces the intensity target when turning ON light A then turning ON light B (EARS 6.2)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable2InitialOn: false,
        dimmable2Brightness: 30,
      });

      await toggleButtonAndWaitProcessed(testSupport, 64);
      const firstAdjustment =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      const firstProcessed = await waitForIntensityPersistedStatus(
        testSupport,
        firstAdjustment.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(firstProcessed.lightId).toBe('hue-dimmable-1');
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-2'),
      ).toBe(30);

      await toggleButtonAndWaitProcessed(testSupport, 65);
      const secondAdjustment =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      const secondProcessed = await waitForIntensityPersistedStatus(
        testSupport,
        secondAdjustment.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(secondProcessed.lightId).toBe('hue-dimmable-2');
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-2'),
      ).toBe(40);
    });

    it('keeps light B as the intensity target when turning light A OFF and when turning light B OFF (EARS 6.3, 9.3)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable2InitialOn: false,
        dimmable2Brightness: 30,
      });

      await toggleButtonAndWaitProcessed(testSupport, 64);
      await toggleButtonAndWaitProcessed(testSupport, 65);
      await toggleButtonAndWaitProcessed(testSupport, 64);

      expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
        'hue-dimmable-2',
      );
      testSupport.hueBridgeStub.clearRecordedCalls();

      const adjustAfterLightAOff =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      const processedAfterLightAOff = await waitForIntensityPersistedStatus(
        testSupport,
        adjustAfterLightAOff.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(processedAfterLightAOff.lightId).toBe('hue-dimmable-2');
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-2'),
      ).toBe(40);
      expect(
        testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1'),
      ).toEqual([]);

      await toggleButtonAndWaitProcessed(testSupport, 65);
      expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
        'hue-dimmable-2',
      );
      expect(
        testSupport.hueBridgeStub.getLightOnState('hue-dimmable-2'),
      ).toBe(false);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const adjustAfterLightBOff =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      const processedAfterLightBOff = await waitForIntensityPersistedStatus(
        testSupport,
        adjustAfterLightBOff.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(processedAfterLightBOff.lightId).toBe('hue-dimmable-2');
      expect(
        testSupport.hueBridgeStub
          .getCallsForLight('hue-dimmable-2')
          .map((call) => call.method),
      ).toEqual(['GET']);
      expect(
        testSupport.hueBridgeStub.getLightOnState('hue-dimmable-2'),
      ).toBe(false);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-2'),
      ).toBe(40);
    });
  });

  describe('when the target Dimmable Light is currently OFF (EARS 9.2, 9.3)', () => {
    it.each([
      { label: 'INCREASE', direction: IntensityDirection.INCREASE },
      { label: 'DECREASE', direction: IntensityDirection.DECREASE },
    ])(
      'queries Hue Bridge status and ignores $label without sending any PUT or turning the light ON, recording PROCESSED (EARS 9.2, 9.3)',
      async ({ direction }) => {
        const testSupport = requireSupport();
        await configureLights(testSupport, {
          dimmable1InitialOn: false,
          dimmable1Brightness: 45,
        });
        await toggleButtonAndWaitProcessed(testSupport, 64);
        await toggleButtonAndWaitProcessed(testSupport, 64);
        expect(
          testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1'),
        ).toBe(false);
        testSupport.hueBridgeStub.clearRecordedCalls();

        const accepted =
          await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
            direction,
          });
        const processed = await waitForIntensityPersistedStatus(
          testSupport,
          accepted.commandId.value,
          CommandStatus.PROCESSED,
        );

        expect(processed.commandId).toBe(accepted.commandId.value);
        expect(processed.lightId).toBe('hue-dimmable-1');
        expect(processed.direction).toBe(direction.value);
        expect(processed.createdAt).toBe(accepted.timestamp.toISOString());
        expect(processed.status).toBe(CommandStatus.PROCESSED);
        expect(processed.processedAt).toBeDefined();
        expect(Number.isNaN(Date.parse(processed.processedAt as string))).toBe(
          false,
        );
        expect(processed.failedAt).toBeUndefined();
        expect(processed.failureReason).toBeUndefined();

        const calls =
          testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1');
        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatchObject({
          method: 'GET',
          path: '/clip/v2/resource/light/hue-dimmable-1',
          applicationKey: testSupport.hueApplicationKey,
          statusCode: 200,
        });
        expect(
          testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1'),
        ).toBe(false);
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
        ).toBe(45);
      },
    );
  });

  describe('when the target Dimmable Light is ON and direction is INCREASE (EARS 9.2, 9.4)', () => {
    it('adds the default 10% Intensity Step, sends PUT { dimming: { brightness } } without toggling on, and records PROCESSED (EARS 9.2, 9.4)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
      });
      await toggleButtonAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const accepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      const processed = await waitForIntensityPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(processed.commandId).toBe(accepted.commandId.value);
      expect(processed.lightId).toBe('hue-dimmable-1');
      expect(processed.direction).toBe('INCREASE');
      expect(processed.status).toBe(CommandStatus.PROCESSED);
      expect(processed.processedAt).toBeDefined();
      expect(Number.isNaN(Date.parse(processed.processedAt as string))).toBe(
        false,
      );
      expect(processed.failedAt).toBeUndefined();
      expect(processed.failureReason).toBeUndefined();

      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);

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
        statusCode: 200,
      });
      expect(calls[1].requestBody).toEqual({ dimming: { brightness: 50 } });
    });

    it('adds a custom configured Intensity Step (15%) and sends PUT { dimming: { brightness } } (EARS 9.2, 9.4)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        rawIntensityStep: '15',
      });
      await toggleButtonAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const accepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(55);
      const putCall = testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-1')
        .find((call) => call.method === 'PUT');
      expect(putCall?.requestBody).toEqual({ dimming: { brightness: 55 } });
    });

    it('clamps INCREASE upper bound to 100% without exceeding maximum brightness (EARS 9.2, 9.4)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 95,
      });
      await toggleButtonAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const accepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(100);
      const putCall = testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-1')
        .find((call) => call.method === 'PUT');
      expect(putCall?.requestBody).toEqual({ dimming: { brightness: 100 } });
    });

    it('clamps INCREASE lower bound to the Hue Bridge Minimum Dim Level when current brightness plus step remains below min_dim_level (EARS 9.2, 9.4)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 0.1,
        dimmable1MinDimLevel: 5,
        rawIntensityStep: '2',
      });
      await toggleButtonAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const accepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(5);
      const putCall = testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-1')
        .find((call) => call.method === 'PUT');
      expect(putCall?.requestBody).toEqual({ dimming: { brightness: 5 } });
    });

    it('normalizes floating-point brightness addition to two decimal places (EARS 9.2, 9.4)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 10.1,
        dimmable1MinDimLevel: 1,
        rawIntensityStep: '0.2',
      });
      await toggleButtonAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const accepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(10.3);
      const putCall = testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-1')
        .find((call) => call.method === 'PUT');
      expect(putCall?.requestBody).toEqual({ dimming: { brightness: 10.3 } });
    });
  });

  describe('when the target Dimmable Light is ON and direction is DECREASE (EARS 9.2, 9.5)', () => {
    it('subtracts the configured Intensity Step, keeps the light ON, sends PUT { dimming: { brightness } }, and records PROCESSED (EARS 9.2, 9.5)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 50,
        rawIntensityStep: '15',
      });
      await toggleButtonAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const accepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.DECREASE,
        });
      const processed = await waitForIntensityPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(processed.commandId).toBe(accepted.commandId.value);
      expect(processed.lightId).toBe('hue-dimmable-1');
      expect(processed.direction).toBe('DECREASE');
      expect(processed.status).toBe(CommandStatus.PROCESSED);
      expect(processed.processedAt).toBeDefined();
      expect(Number.isNaN(Date.parse(processed.processedAt as string))).toBe(
        false,
      );
      expect(processed.failedAt).toBeUndefined();
      expect(processed.failureReason).toBeUndefined();

      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(35);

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
        statusCode: 200,
      });
      expect(calls[1].requestBody).toEqual({ dimming: { brightness: 35 } });
    });

    it('clamps DECREASE lower bound to the Hue Bridge Minimum Dim Level (5%) while keeping the light ON (EARS 9.2, 9.5)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 8,
        dimmable1MinDimLevel: 5,
      });
      await toggleButtonAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const accepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.DECREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
        true,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(5);
      const putCall = testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-1')
        .find((call) => call.method === 'PUT');
      expect(putCall?.requestBody).toEqual({ dimming: { brightness: 5 } });
    });

    it('clamps DECREASE lower bound to the default 1% when min_dim_level is omitted on the Hue Bridge while keeping the light ON (EARS 9.2, 9.5)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable2InitialOn: false,
        dimmable2Brightness: 5,
        dimmable2MinDimLevel: undefined,
      });
      await toggleButtonAndWaitProcessed(testSupport, 65);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const accepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.DECREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-2')).toBe(
        true,
      );
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-2'),
      ).toBe(1);
      const putCall = testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-2')
        .find((call) => call.method === 'PUT');
      expect(putCall?.requestBody).toEqual({ dimming: { brightness: 1 } });
    });
  });

  describe('when the Hue Bridge reports the target light as non-dimmable during async execution (EARS 9.6)', () => {
    it('records FAILED with failedAt and failureReason, sends zero PUT calls, and does not block subsequent commands (EARS 9.6)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
      });
      await toggleButtonAndWaitProcessed(testSupport, 64);

      // Simulate Hue Bridge reporting the light without dimming capability during async execution.
      testSupport.hueBridgeStub.setLight('hue-dimmable-1', true, 'Desk Lamp');
      testSupport.hueBridgeStub.clearRecordedCalls();

      const failedAccepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      const failedRecord = await waitForIntensityPersistedStatus(
        testSupport,
        failedAccepted.commandId.value,
        CommandStatus.FAILED,
      );

      expect(failedRecord.status).toBe(CommandStatus.FAILED);
      expect(failedRecord.failedAt).toBeDefined();
      expect(Number.isNaN(Date.parse(failedRecord.failedAt as string))).toBe(
        false,
      );
      expect(typeof failedRecord.failureReason).toBe('string');
      expect(
        (failedRecord.failureReason as string).trim().length,
      ).toBeGreaterThan(0);
      expect(failedRecord.processedAt).toBeUndefined();
      expect(
        testSupport.hueBridgeStub
          .getCallsForLight('hue-dimmable-1')
          .map((call) => call.method),
      ).toEqual(['GET']);

      // Restore dimmable metadata on Hue Bridge and confirm subsequent command succeeds.
      testSupport.hueBridgeStub.setDimmableLight('hue-dimmable-1', true, 40, {
        name: 'Desk Lamp',
        minDimLevel: 5,
      });
      const subsequentAccepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      const subsequentProcessed = await waitForIntensityPersistedStatus(
        testSupport,
        subsequentAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(subsequentProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(subsequentProcessed.processedAt).toBeDefined();
      expect(subsequentProcessed.failedAt).toBeUndefined();
      expect(subsequentProcessed.failureReason).toBeUndefined();
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
    });
  });

  describe('idempotency by Command Identifier (EARS 9.7)', () => {
    it('does not re-execute Hue Bridge GET or PUT when CommandStoredEvent is re-dispatched for an already-PROCESSED intensity command (EARS 9.7)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable2InitialOn: false,
        dimmable2Brightness: 30,
      });
      await toggleButtonAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();

      const firstAccepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      const firstProcessed = await waitForIntensityPersistedStatus(
        testSupport,
        firstAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      await testSupport.redispatchIntensityCommandStoredEvent(
        firstAccepted.commandId,
      );

      // Select light 2 and execute a sentinel intensity command to drain the async
      // event bus without any fixed sleep.
      await toggleButtonAndWaitProcessed(testSupport, 65);
      const sentinelAccepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        sentinelAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const light1Calls =
        testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1');
      expect(light1Calls.map((call) => call.method)).toEqual(['GET', 'PUT']);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);

      const persistedAfterRedispatch =
        await testSupport.findPersistedIntensityCommand(
          firstAccepted.commandId.value,
        );
      expect(persistedAfterRedispatch?.status).toBe(CommandStatus.PROCESSED);
      expect(persistedAfterRedispatch?.processedAt).toBe(
        firstProcessed.processedAt,
      );
    });

    it('executes only one GET and one PUT when duplicate concurrent CommandStoredEvents arrive while the first intensity execution is in flight (EARS 9.7)', async () => {
      const testSupport = requireSupport();
      await configureLights(testSupport, {
        dimmable1InitialOn: false,
        dimmable1Brightness: 40,
        dimmable2InitialOn: false,
        dimmable2Brightness: 30,
      });
      await toggleButtonAndWaitProcessed(testSupport, 64);
      testSupport.hueBridgeStub.clearRecordedCalls();
      testSupport.hueBridgeStub.setPutLatencyMs(250);

      const accepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });

      await waitForCondition(
        () =>
          testSupport.hueBridgeStub
            .getCallsForLight('hue-dimmable-1')
            .some((call) => call.method === 'GET'),
        {
          description:
            'initial intensity GET call to complete while PUT remains in flight',
        },
      );

      const inFlightRecord = await testSupport.findPersistedIntensityCommand(
        accepted.commandId.value,
      );
      expect(inFlightRecord?.status).toBe(CommandStatus.PENDING);

      await Promise.all([
        testSupport.redispatchIntensityCommandStoredEvent(accepted.commandId),
        testSupport.redispatchIntensityCommandStoredEvent(accepted.commandId),
      ]);

      await waitForIntensityPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      testSupport.hueBridgeStub.setPutLatencyMs(0);
      await toggleButtonAndWaitProcessed(testSupport, 65);
      const sentinelAccepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        sentinelAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const light1Calls =
        testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1');
      expect(light1Calls.map((call) => call.method)).toEqual(['GET', 'PUT']);
      expect(
        testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
      ).toBe(50);
    });
  });

  describe('when Hue Bridge GET Light Status fails (EARS 9.9)', () => {
    const getFailureCases: ReadonlyArray<{
      readonly label: string;
      readonly mode: HueStubFailureMode;
    }> = [
      {
        label: 'HTTP 500 error',
        mode: { kind: 'HTTP_STATUS', statusCode: 500 },
      },
      {
        label: 'connection error',
        mode: { kind: 'CONNECTION_ERROR' },
      },
      {
        label: 'malformed JSON response',
        mode: {
          kind: 'MALFORMED_BODY',
          body: '{malformed-json',
          statusCode: 200,
        },
      },
    ];

    it.each(getFailureCases)(
      'records FAILED with failureReason and failedAt on Hue Bridge GET $label without blocking a subsequent valid intensity command (EARS 9.9)',
      async ({ mode }) => {
        const testSupport = requireSupport();
        await configureLights(testSupport, {
          dimmable1InitialOn: false,
          dimmable1Brightness: 40,
        });
        await toggleButtonAndWaitProcessed(testSupport, 64);
        testSupport.hueBridgeStub.clearRecordedCalls();
        testSupport.hueBridgeStub.failNextGet('hue-dimmable-1', mode);

        const failedAccepted =
          await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
            direction: IntensityDirection.INCREASE,
          });
        const failedRecord = await waitForIntensityPersistedStatus(
          testSupport,
          failedAccepted.commandId.value,
          CommandStatus.FAILED,
        );

        expect(failedRecord.status).toBe(CommandStatus.FAILED);
        expect(failedRecord.failedAt).toBeDefined();
        expect(Number.isNaN(Date.parse(failedRecord.failedAt as string))).toBe(
          false,
        );
        expect(typeof failedRecord.failureReason).toBe('string');
        expect(
          (failedRecord.failureReason as string).trim().length,
        ).toBeGreaterThan(0);
        expect(failedRecord.processedAt).toBeUndefined();
        expect(
          testSupport.hueBridgeStub
            .getCallsForLight('hue-dimmable-1')
            .filter((call) => call.method === 'PUT'),
        ).toHaveLength(0);
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
        ).toBe(40);

        const subsequentAccepted =
          await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
            direction: IntensityDirection.INCREASE,
          });
        const subsequentProcessed = await waitForIntensityPersistedStatus(
          testSupport,
          subsequentAccepted.commandId.value,
          CommandStatus.PROCESSED,
        );

        expect(subsequentProcessed.status).toBe(CommandStatus.PROCESSED);
        expect(subsequentProcessed.processedAt).toBeDefined();
        expect(subsequentProcessed.failedAt).toBeUndefined();
        expect(subsequentProcessed.failureReason).toBeUndefined();
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
        ).toBe(50);
      },
    );

    const malformedDimmingCases: ReadonlyArray<{
      readonly label: string;
      readonly rawDimming: unknown;
    }> = [
      { label: 'string primitive dimming payload', rawDimming: 'invalid' },
      { label: 'array dimming payload', rawDimming: [50] },
      {
        label: 'non-numeric brightness field',
        rawDimming: { brightness: 'bright' },
      },
      {
        label: 'out-of-range brightness field',
        rawDimming: { brightness: 150 },
      },
      { label: 'missing brightness field', rawDimming: {} },
    ];

    it.each(malformedDimmingCases)(
      'records FAILED with failureReason and failedAt on Hue Bridge GET $label without blocking a subsequent valid intensity command (EARS 9.9)',
      async ({ rawDimming }) => {
        const testSupport = requireSupport();
        await configureLights(testSupport, {
          dimmable1InitialOn: false,
          dimmable1Brightness: 40,
        });
        await toggleButtonAndWaitProcessed(testSupport, 64);
        testSupport.hueBridgeStub.clearRecordedCalls();
        testSupport.hueBridgeStub.setRawDimmingOverride(
          'hue-dimmable-1',
          rawDimming,
        );

        const failedAccepted =
          await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
            direction: IntensityDirection.INCREASE,
          });
        const failedRecord = await waitForIntensityPersistedStatus(
          testSupport,
          failedAccepted.commandId.value,
          CommandStatus.FAILED,
        );

        expect(failedRecord.status).toBe(CommandStatus.FAILED);
        expect(failedRecord.failedAt).toBeDefined();
        expect(Number.isNaN(Date.parse(failedRecord.failedAt as string))).toBe(
          false,
        );
        expect(typeof failedRecord.failureReason).toBe('string');
        expect(
          (failedRecord.failureReason as string).trim().length,
        ).toBeGreaterThan(0);
        expect(failedRecord.processedAt).toBeUndefined();
        expect(
          testSupport.hueBridgeStub
            .getCallsForLight('hue-dimmable-1')
            .filter((call) => call.method === 'PUT'),
        ).toHaveLength(0);
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
        ).toBe(40);

        testSupport.hueBridgeStub.clearRawDimmingOverride('hue-dimmable-1');

        const subsequentAccepted =
          await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
            direction: IntensityDirection.INCREASE,
          });
        const subsequentProcessed = await waitForIntensityPersistedStatus(
          testSupport,
          subsequentAccepted.commandId.value,
          CommandStatus.PROCESSED,
        );

        expect(subsequentProcessed.status).toBe(CommandStatus.PROCESSED);
        expect(subsequentProcessed.processedAt).toBeDefined();
        expect(subsequentProcessed.failedAt).toBeUndefined();
        expect(subsequentProcessed.failureReason).toBeUndefined();
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
        ).toBe(50);
      },
    );
  });

  describe('when Hue Bridge PUT Light Intensity fails (EARS 9.10)', () => {
    const putFailureCases: ReadonlyArray<{
      readonly label: string;
      readonly mode: HueStubFailureMode;
    }> = [
      {
        label: 'HTTP 500 error',
        mode: { kind: 'HTTP_STATUS', statusCode: 500 },
      },
      {
        label: 'connection error',
        mode: { kind: 'CONNECTION_ERROR' },
      },
    ];

    it.each(putFailureCases)(
      'records FAILED with failureReason and failedAt on Hue Bridge PUT $label without blocking a subsequent valid intensity command (EARS 9.10)',
      async ({ mode }) => {
        const testSupport = requireSupport();
        await configureLights(testSupport, {
          dimmable1InitialOn: false,
          dimmable1Brightness: 40,
        });
        await toggleButtonAndWaitProcessed(testSupport, 64);
        testSupport.hueBridgeStub.clearRecordedCalls();
        testSupport.hueBridgeStub.failNextPut('hue-dimmable-1', mode);

        const failedAccepted =
          await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
            direction: IntensityDirection.INCREASE,
          });
        const failedRecord = await waitForIntensityPersistedStatus(
          testSupport,
          failedAccepted.commandId.value,
          CommandStatus.FAILED,
        );

        expect(failedRecord.status).toBe(CommandStatus.FAILED);
        expect(failedRecord.failedAt).toBeDefined();
        expect(Number.isNaN(Date.parse(failedRecord.failedAt as string))).toBe(
          false,
        );
        expect(typeof failedRecord.failureReason).toBe('string');
        expect(
          (failedRecord.failureReason as string).trim().length,
        ).toBeGreaterThan(0);
        expect(failedRecord.processedAt).toBeUndefined();
        expect(
          testSupport.hueBridgeStub
            .getCallsForLight('hue-dimmable-1')
            .map((call) => call.method),
        ).toEqual(['GET', 'PUT']);
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
        ).toBe(40);

        const subsequentAccepted =
          await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
            direction: IntensityDirection.INCREASE,
          });
        const subsequentProcessed = await waitForIntensityPersistedStatus(
          testSupport,
          subsequentAccepted.commandId.value,
          CommandStatus.PROCESSED,
        );

        expect(subsequentProcessed.status).toBe(CommandStatus.PROCESSED);
        expect(subsequentProcessed.processedAt).toBeDefined();
        expect(subsequentProcessed.failedAt).toBeUndefined();
        expect(subsequentProcessed.failureReason).toBeUndefined();
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
        ).toBe(50);
      },
    );
  });
});
