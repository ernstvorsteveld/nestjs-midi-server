import { ButtonMappingNotFoundError } from '../../../../src/domain/model/light-control/errors';
import { ButtonId } from '../../../../src/domain/model/shared/button-id.vo';
import { CommandStatus } from '../../../../src/domain/model/shared/command-status.vo';
import { InvalidButtonIdError } from '../../../../src/domain/model/shared/errors';
import type { PersistedToggleLightCommandRecord } from '../../../support/fixtures';
import type { HueStubFailureMode } from '../../../support/hue-bridge-http-stub';
import { waitForCondition } from '../../../support/polling';
import { LightControlTestHarness } from '../../../support/wiring';

describe('SubmitToggleLightCommandUseCase (Inbound Port)', () => {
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

  beforeEach(async () => {
    support = await LightControlTestHarness.create();
  });

  afterEach(async () => {
    if (support) {
      await support.dispose();
      support = undefined;
    }
  });

  it('accepts valid mapped Button Identifiers asynchronously with unique Command Identifiers, timestamps, and PENDING persistence before execution completes (EARS 3.1, 4.1)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, {
      light1InitialOn: true,
      light2InitialOn: false,
    });
    testSupport.hueBridgeStub.setGetLatencyMs(250);

    const firstAccepted =
      await testSupport.submitToggleLightCommandUseCase.execute({
        buttonId: ButtonId.create(0),
      });
    const secondAccepted =
      await testSupport.submitToggleLightCommandUseCase.execute({
        buttonId: ButtonId.create(127),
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
      await testSupport.findPersistedCommand(firstAccepted.commandId.value);
    const persistedSecondBeforeCompletion =
      await testSupport.findPersistedCommand(secondAccepted.commandId.value);

    expect(persistedFirstBeforeCompletion).toEqual({
      commandId: firstAccepted.commandId.value,
      buttonId: 0,
      createdAt: firstAccepted.timestamp.toISOString(),
      status: CommandStatus.PENDING,
    });
    expect(persistedFirstBeforeCompletion?.processedAt).toBeUndefined();
    expect(persistedFirstBeforeCompletion?.failedAt).toBeUndefined();
    expect(persistedFirstBeforeCompletion?.failureReason).toBeUndefined();

    expect(persistedSecondBeforeCompletion).toEqual({
      commandId: secondAccepted.commandId.value,
      buttonId: 127,
      createdAt: secondAccepted.timestamp.toISOString(),
      status: CommandStatus.PENDING,
    });

    await waitForPersistedStatus(
      testSupport,
      firstAccepted.commandId.value,
      CommandStatus.PROCESSED,
    );
    await waitForPersistedStatus(
      testSupport,
      secondAccepted.commandId.value,
      CommandStatus.PROCESSED,
    );
  });

  describe('when Button Identifier is invalid (EARS 3.2)', () => {
    it.each([-1, 128, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
      'rejects invalid ButtonId value %p with InvalidButtonIdError without recording a command or calling the Hue Bridge (EARS 3.2)',
      async (invalidButtonValue) => {
        const testSupport = requireSupport();
        await configureMappedLights(testSupport);

        let thrownError: unknown;
        try {
          const invalidButtonId = ButtonId.create(invalidButtonValue);
          await testSupport.submitToggleLightCommandUseCase.execute({
            buttonId: invalidButtonId,
          });
        } catch (error: unknown) {
          thrownError = error;
        }

        expect(thrownError).toBeInstanceOf(InvalidButtonIdError);
        expect((thrownError as InvalidButtonIdError).errorCode).toBe(
          'INVALID_BUTTON_IDENTIFIER',
        );
        expect(await testSupport.readCommandStore()).toEqual([]);
        expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      },
    );
  });

  describe('when Button Identifier has no active Button Mapping (EARS 3.3)', () => {
    it('rejects a valid unmapped ButtonId with ButtonMappingNotFoundError without recording a command or calling the Hue Bridge (EARS 3.3)', async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport);

      let thrownError: unknown;
      try {
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(99),
        });
      } catch (error: unknown) {
        thrownError = error;
      }

      expect(thrownError).toBeInstanceOf(ButtonMappingNotFoundError);
      expect((thrownError as ButtonMappingNotFoundError).errorCode).toBe(
        'BUTTON_MAPPING_NOT_FOUND',
      );
      expect(await testSupport.readCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
    });

    it('rejects a ButtonId whose configured light name is absent from the Light Catalog without recording a command or calling the Hue Bridge (EARS 3.3)', async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport);

      let thrownError: unknown;
      try {
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(40),
        });
      } catch (error: unknown) {
        thrownError = error;
      }

      expect(thrownError).toBeInstanceOf(ButtonMappingNotFoundError);
      expect((thrownError as ButtonMappingNotFoundError).errorCode).toBe(
        'BUTTON_MAPPING_NOT_FOUND',
      );
      expect(await testSupport.readCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
    });
  });

  it('queries Hue Bridge Light State and switches an ON light to OFF before persisting PROCESSED (EARS 4.2, 4.3)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, { light1InitialOn: true });

    const accepted = await testSupport.submitToggleLightCommandUseCase.execute({
      buttonId: ButtonId.create(64),
    });

    const processed = await waitForPersistedStatus(
      testSupport,
      accepted.commandId.value,
      CommandStatus.PROCESSED,
    );

    expect(processed.commandId).toBe(accepted.commandId.value);
    expect(processed.buttonId).toBe(64);
    expect(processed.createdAt).toBe(accepted.timestamp.toISOString());
    expect(processed.status).toBe(CommandStatus.PROCESSED);
    expect(processed.processedAt).toBeDefined();
    expect(Number.isNaN(Date.parse(processed.processedAt as string))).toBe(
      false,
    );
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

  it('queries Hue Bridge Light State and switches an OFF light to ON before persisting PROCESSED (EARS 4.2, 4.4)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, { light1InitialOn: false });

    const accepted = await testSupport.submitToggleLightCommandUseCase.execute({
      buttonId: ButtonId.create(64),
    });

    const processed = await waitForPersistedStatus(
      testSupport,
      accepted.commandId.value,
      CommandStatus.PROCESSED,
    );

    expect(processed.commandId).toBe(accepted.commandId.value);
    expect(processed.buttonId).toBe(64);
    expect(processed.status).toBe(CommandStatus.PROCESSED);
    expect(processed.processedAt).toBeDefined();
    expect(Number.isNaN(Date.parse(processed.processedAt as string))).toBe(
      false,
    );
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

  describe('idempotency by Command Identifier (EARS 4.5)', () => {
    it('does not re-execute Hue Bridge GET or PUT when CommandStoredEvent is re-dispatched for an already-PROCESSED command (EARS 4.5)', async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });

      const firstAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      const firstProcessed = await waitForPersistedStatus(
        testSupport,
        firstAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      await testSupport.redispatchCommandStoredEvent(firstAccepted.commandId);

      // Submit a sentinel command on a second light and wait for it to finish so the
      // event loop drains the re-dispatched CommandStoredEvent without any fixed sleep.
      const sentinelAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        sentinelAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const light1Calls =
        testSupport.hueBridgeStub.getCallsForLight('hue-light-1');
      expect(light1Calls.map((call) => call.method)).toEqual(['GET', 'PUT']);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );

      const persistedAfterRedispatch = await testSupport.findPersistedCommand(
        firstAccepted.commandId.value,
      );
      expect(persistedAfterRedispatch?.status).toBe(CommandStatus.PROCESSED);
      expect(persistedAfterRedispatch?.processedAt).toBe(
        firstProcessed.processedAt,
      );
    });

    it('executes only one GET and one PUT when duplicate concurrent CommandStoredEvents arrive while the first execution is in flight (EARS 4.5)', async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });
      testSupport.hueBridgeStub.setPutLatencyMs(250);

      const accepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });

      await waitForCondition(
        () =>
          testSupport.hueBridgeStub
            .getCallsForLight('hue-light-1')
            .some((call) => call.method === 'GET'),
        {
          description:
            'initial GET call to complete while PUT remains in flight',
        },
      );

      const inFlightRecord = await testSupport.findPersistedCommand(
        accepted.commandId.value,
      );
      expect(inFlightRecord?.status).toBe(CommandStatus.PENDING);

      await Promise.all([
        testSupport.redispatchCommandStoredEvent(accepted.commandId),
        testSupport.redispatchCommandStoredEvent(accepted.commandId),
      ]);

      await waitForPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      testSupport.hueBridgeStub.setPutLatencyMs(0);
      const sentinelAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        sentinelAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const light1Calls =
        testSupport.hueBridgeStub.getCallsForLight('hue-light-1');
      expect(light1Calls.map((call) => call.method)).toEqual(['GET', 'PUT']);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
    });
  });

  describe('when Hue Bridge GET Light State fails (EARS 4.7)', () => {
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
      'records FAILED with failureReason and failedAt on Hue Bridge GET $label without blocking a subsequent valid command (EARS 4.7)',
      async ({ mode }) => {
        const testSupport = requireSupport();
        await configureMappedLights(testSupport, { light1InitialOn: true });
        testSupport.hueBridgeStub.failNextGet('hue-light-1', mode);

        const failedAccepted =
          await testSupport.submitToggleLightCommandUseCase.execute({
            buttonId: ButtonId.create(64),
          });

        const failedRecord = await waitForPersistedStatus(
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
        expect((failedRecord.failureReason as string).trim().length).toBeGreaterThan(
          0,
        );
        expect(failedRecord.processedAt).toBeUndefined();
        expect(
          testSupport.hueBridgeStub
            .getCallsForLight('hue-light-1')
            .filter((call) => call.method === 'PUT'),
        ).toHaveLength(0);
        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
          true,
        );

        const subsequentAccepted =
          await testSupport.submitToggleLightCommandUseCase.execute({
            buttonId: ButtonId.create(64),
          });
        const subsequentProcessed = await waitForPersistedStatus(
          testSupport,
          subsequentAccepted.commandId.value,
          CommandStatus.PROCESSED,
        );

        expect(subsequentProcessed.status).toBe(CommandStatus.PROCESSED);
        expect(subsequentProcessed.processedAt).toBeDefined();
        expect(subsequentProcessed.failedAt).toBeUndefined();
        expect(subsequentProcessed.failureReason).toBeUndefined();
        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
          false,
        );
      },
    );
  });

  describe('when Hue Bridge PUT Light State fails (EARS 4.8)', () => {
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
      'records FAILED with failureReason and failedAt on Hue Bridge PUT $label without blocking a subsequent valid command (EARS 4.8)',
      async ({ mode }) => {
        const testSupport = requireSupport();
        await configureMappedLights(testSupport, { light1InitialOn: false });
        testSupport.hueBridgeStub.failNextPut('hue-light-1', mode);

        const failedAccepted =
          await testSupport.submitToggleLightCommandUseCase.execute({
            buttonId: ButtonId.create(64),
          });

        const failedRecord = await waitForPersistedStatus(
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
        expect((failedRecord.failureReason as string).trim().length).toBeGreaterThan(
          0,
        );
        expect(failedRecord.processedAt).toBeUndefined();
        expect(
          testSupport.hueBridgeStub
            .getCallsForLight('hue-light-1')
            .map((call) => call.method),
        ).toEqual(['GET', 'PUT']);
        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
          false,
        );

        const subsequentAccepted =
          await testSupport.submitToggleLightCommandUseCase.execute({
            buttonId: ButtonId.create(64),
          });
        const subsequentProcessed = await waitForPersistedStatus(
          testSupport,
          subsequentAccepted.commandId.value,
          CommandStatus.PROCESSED,
        );

        expect(subsequentProcessed.status).toBe(CommandStatus.PROCESSED);
        expect(subsequentProcessed.processedAt).toBeDefined();
        expect(subsequentProcessed.failedAt).toBeUndefined();
        expect(subsequentProcessed.failureReason).toBeUndefined();
        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
          true,
        );
      },
    );
  });

  describe('when Button Identifier is superseded by active Intensity Button Mapping (EARS 3.3, 5.6)', () => {
    it.each([36, 37])(
      'rejects default intensity button %p with ButtonMappingNotFoundError even when listed in device-mappings.json without recording a command or calling the Hue Bridge (EARS 3.3, 5.6)',
      async (supersededButtonId) => {
        const testSupport = requireSupport();
        await testSupport.writeLightCatalogFixture([
          { id: 'hue-light-1', name: 'Desk Lamp', isOn: false },
          { id: 'hue-light-2', name: 'Studio Ceiling', isOn: false },
        ]);
        await testSupport.writeButtonMappingsFixture([
          { commandId: 36, name: 'Desk Lamp' },
          { commandId: 37, name: 'Studio Ceiling' },
          { commandId: 64, name: 'Desk Lamp' },
        ]);
        testSupport.hueBridgeStub.setLight('hue-light-1', false, 'Desk Lamp');
        testSupport.hueBridgeStub.setLight(
          'hue-light-2',
          false,
          'Studio Ceiling',
        );
        await testSupport.loadLightControlConfigurationUseCase.execute();

        let thrownError: unknown;
        try {
          await testSupport.submitToggleLightCommandUseCase.execute({
            buttonId: ButtonId.create(supersededButtonId),
          });
        } catch (error: unknown) {
          thrownError = error;
        }

        expect(thrownError).toBeInstanceOf(ButtonMappingNotFoundError);
        expect((thrownError as ButtonMappingNotFoundError).errorCode).toBe(
          'BUTTON_MAPPING_NOT_FOUND',
        );
        expect(await testSupport.readCommandStore()).toEqual([]);
        expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      },
    );

    it('rejects custom intensity buttons (64 and 65) with ButtonMappingNotFoundError while allowing non-superseded button 36 to toggle (EARS 3.3, 5.6)', async () => {
      const testSupport = requireSupport();
      testSupport.setIntensityControlConfigOverrides({
        rawIncreaseButtonId: '64',
        rawDecreaseButtonId: '65',
      });
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp', isOn: false },
        { id: 'hue-light-2', name: 'Studio Ceiling', isOn: false },
      ]);
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 65, name: 'Studio Ceiling' },
        { commandId: 36, name: 'Desk Lamp' },
      ]);
      testSupport.hueBridgeStub.setLight('hue-light-1', false, 'Desk Lamp');
      testSupport.hueBridgeStub.setLight(
        'hue-light-2',
        false,
        'Studio Ceiling',
      );
      await testSupport.loadLightControlConfigurationUseCase.execute();

      for (const supersededButtonId of [64, 65]) {
        let thrownError: unknown;
        try {
          await testSupport.submitToggleLightCommandUseCase.execute({
            buttonId: ButtonId.create(supersededButtonId),
          });
        } catch (error: unknown) {
          thrownError = error;
        }

        expect(thrownError).toBeInstanceOf(ButtonMappingNotFoundError);
        expect((thrownError as ButtonMappingNotFoundError).errorCode).toBe(
          'BUTTON_MAPPING_NOT_FOUND',
        );
      }

      expect(await testSupport.readCommandStore()).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);

      const accepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(36),
        });
      await waitForPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );
    });
  });

  describe('Active Light tracking during Toggle Light Command execution (EARS 6.1, 6.2, 6.3, 4.8)', () => {
    it('starts with no Active Light selected before any Hue Light is switched OFF to ON (EARS 6.1)', async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: true,
      });

      const snapshot = await testSupport.getActiveLightSnapshot();

      expect(snapshot).toEqual({
        lightId: undefined,
        selectedAt: undefined,
      });
    });

    it('records the Hue Light as Active Light on successful OFF to ON toggle and replaces any previously tracked Active Light when a second light is switched OFF to ON (EARS 6.2)', async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: false,
      });

      expect(await testSupport.getActiveLightSnapshot()).toEqual({
        lightId: undefined,
        selectedAt: undefined,
      });

      const firstAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        firstAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const firstActive = await testSupport.getActiveLightSnapshot();
      expect(firstActive.lightId).toBe('hue-light-1');
      expect(firstActive.selectedAt).toBeInstanceOf(Date);
      expect(Number.isNaN((firstActive.selectedAt as Date).getTime())).toBe(
        false,
      );

      const secondAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        secondAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const secondActive = await testSupport.getActiveLightSnapshot();
      expect(secondActive.lightId).toBe('hue-light-2');
      expect(secondActive.selectedAt).toBeInstanceOf(Date);
      expect(Number.isNaN((secondActive.selectedAt as Date).getTime())).toBe(
        false,
      );
      expect(
        (secondActive.selectedAt as Date).getTime(),
      ).toBeGreaterThanOrEqual((firstActive.selectedAt as Date).getTime());
    });

    it('leaves the currently tracked Active Light unchanged when toggling the Active Light itself from ON to OFF (EARS 6.3)', async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: false,
      });

      const turnOnAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOnAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const selectedActive = await testSupport.getActiveLightSnapshot();
      expect(selectedActive.lightId).toBe('hue-light-1');
      expect(selectedActive.selectedAt).toBeInstanceOf(Date);

      const turnOffAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOffAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
      const activeAfterTurnOff = await testSupport.getActiveLightSnapshot();
      expect(activeAfterTurnOff.lightId).toBe('hue-light-1');
      expect(activeAfterTurnOff.selectedAt?.getTime()).toBe(
        selectedActive.selectedAt?.getTime(),
      );
    });

    it('leaves the currently tracked Active Light unchanged when toggling a different Hue Light from ON to OFF (EARS 6.3)', async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: true,
      });

      const turnOnLight1 =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOnLight1.commandId.value,
        CommandStatus.PROCESSED,
      );

      const selectedActive = await testSupport.getActiveLightSnapshot();
      expect(selectedActive.lightId).toBe('hue-light-1');
      expect(selectedActive.selectedAt).toBeInstanceOf(Date);

      const turnOffLight2 =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOffLight2.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(
        false,
      );
      const activeAfterTurnOff = await testSupport.getActiveLightSnapshot();
      expect(activeAfterTurnOff.lightId).toBe('hue-light-1');
      expect(activeAfterTurnOff.selectedAt?.getTime()).toBe(
        selectedActive.selectedAt?.getTime(),
      );
    });

    it('leaves Active Light unselected when toggling a Hue Light from ON to OFF while no Active Light is selected (EARS 6.1, 6.3)', async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });

      const turnOffAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOffAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
      expect(await testSupport.getActiveLightSnapshot()).toEqual({
        lightId: undefined,
        selectedAt: undefined,
      });
    });

    it('leaves Active Light unchanged when Hue Bridge PUT fails during OFF to ON toggle (EARS 4.8, 6.2)', async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: false,
      });

      // Case 1: No Active Light selected yet and PUT fails for hue-light-1 OFF -> ON
      testSupport.hueBridgeStub.failNextPut('hue-light-1', {
        kind: 'HTTP_STATUS',
        statusCode: 500,
      });
      const firstFailed =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        firstFailed.commandId.value,
        CommandStatus.FAILED,
      );

      expect(await testSupport.getActiveLightSnapshot()).toEqual({
        lightId: undefined,
        selectedAt: undefined,
      });

      // Succeed turning on hue-light-1 so it becomes the tracked Active Light
      const firstSucceeded =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        firstSucceeded.commandId.value,
        CommandStatus.PROCESSED,
      );
      const trackedActive = await testSupport.getActiveLightSnapshot();
      expect(trackedActive.lightId).toBe('hue-light-1');
      expect(trackedActive.selectedAt).toBeInstanceOf(Date);

      // Case 2: PUT fails for hue-light-2 OFF -> ON; tracked Active Light must remain hue-light-1
      testSupport.hueBridgeStub.failNextPut('hue-light-2', {
        kind: 'HTTP_STATUS',
        statusCode: 500,
      });
      const secondFailed =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        secondFailed.commandId.value,
        CommandStatus.FAILED,
      );

      const activeAfterSecondFailure =
        await testSupport.getActiveLightSnapshot();
      expect(activeAfterSecondFailure.lightId).toBe('hue-light-1');
      expect(activeAfterSecondFailure.selectedAt?.getTime()).toBe(
        trackedActive.selectedAt?.getTime(),
      );
    });
  });
});
