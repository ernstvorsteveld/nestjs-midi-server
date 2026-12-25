import { CommandStatus } from '../../../../src/domain/model/shared/command-status.vo';
import type { PersistedAdjustLightIntensityCommandRecord } from '../../../support/fixtures';
import type { HueStubFailureMode } from '../../../support/hue-bridge-http-stub';
import { waitForCondition } from '../../../support/polling';
import { LightControlTestHarness } from '../../../support/wiring';

describe('ReplayPendingAdjustLightIntensityCommandsUseCase (Inbound Port)', () => {
  let support: LightControlTestHarness | undefined;

  const requireSupport = (): LightControlTestHarness => {
    if (!support) {
      throw new Error('LightControlTestHarness was not initialized');
    }
    return support;
  };

  const configureCatalogLights = async (
    testSupport: LightControlTestHarness,
    options: {
      readonly light1InitialOn?: boolean;
      readonly light1Brightness?: number;
      readonly light1MinDimLevel?: number;
      readonly light2InitialOn?: boolean;
      readonly light2Brightness?: number;
      readonly light2MinDimLevel?: number;
      readonly light3InitialOn?: boolean;
      readonly light3Brightness?: number;
      readonly light3MinDimLevel?: number;
      readonly plugInitialOn?: boolean;
      readonly rawIntensityStep?: string;
    } = {},
  ): Promise<void> => {
    const light1InitialOn = options.light1InitialOn ?? true;
    const light1Brightness = options.light1Brightness ?? 40;
    const light1MinDimLevel = options.light1MinDimLevel ?? 5;
    const light2InitialOn = options.light2InitialOn ?? true;
    const light2Brightness = options.light2Brightness ?? 50;
    const light2MinDimLevel = options.light2MinDimLevel ?? 5;
    const light3InitialOn = options.light3InitialOn ?? false;
    const light3Brightness = options.light3Brightness ?? 60;
    const light3MinDimLevel = options.light3MinDimLevel;
    const plugInitialOn = options.plugInitialOn ?? true;

    if (options.rawIntensityStep !== undefined) {
      testSupport.setIntensityControlConfigOverrides({
        rawIntensityStep: options.rawIntensityStep,
      });
    }

    await testSupport.writeLightCatalogFixture([
      {
        id: 'hue-dimmable-1',
        name: 'Desk Lamp',
        isOn: light1InitialOn,
        dimming: {
          brightness: light1Brightness,
          min_dim_level: light1MinDimLevel,
        },
      },
      {
        id: 'hue-dimmable-2',
        name: 'Studio Ceiling',
        isOn: light2InitialOn,
        dimming: {
          brightness: light2Brightness,
          min_dim_level: light2MinDimLevel,
        },
      },
      {
        id: 'hue-dimmable-3',
        name: 'Wall Sconce',
        isOn: light3InitialOn,
        dimming:
          light3MinDimLevel === undefined
            ? { brightness: light3Brightness }
            : {
                brightness: light3Brightness,
                min_dim_level: light3MinDimLevel,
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
      { commandId: 66, name: 'Wall Sconce' },
      { commandId: 67, name: 'Coffee Machine Plug' },
    ]);

    testSupport.hueBridgeStub.setDimmableLight(
      'hue-dimmable-1',
      light1InitialOn,
      light1Brightness,
      {
        name: 'Desk Lamp',
        minDimLevel: light1MinDimLevel,
      },
    );
    testSupport.hueBridgeStub.setDimmableLight(
      'hue-dimmable-2',
      light2InitialOn,
      light2Brightness,
      {
        name: 'Studio Ceiling',
        minDimLevel: light2MinDimLevel,
      },
    );
    testSupport.hueBridgeStub.setDimmableLight(
      'hue-dimmable-3',
      light3InitialOn,
      light3Brightness,
      {
        name: 'Wall Sconce',
        minDimLevel: light3MinDimLevel,
      },
    );
    testSupport.hueBridgeStub.setLight(
      'hue-plug-1',
      plugInitialOn,
      'Coffee Machine Plug',
    );

    await testSupport.loadLightControlConfigurationUseCase.execute();
  };

  const waitForPersistedStatus = async (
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

  beforeEach(async () => {
    support = await LightControlTestHarness.create();
  });

  afterEach(async () => {
    if (support) {
      await support.dispose();
      support = undefined;
    }
  });

  it('replays persisted PENDING intensity commands in deterministic order (createdAt ASC, commandId ASC with timestamp ties), querying Hue Bridge and updating INCREASE/DECREASE brightness or ignoring OFF lights to PROCESSED (EARS 9.2, 9.3, 9.4, 9.5, 9.8)', async () => {
    const testSupport = requireSupport();
    await configureCatalogLights(testSupport, {
      light1InitialOn: true,
      light1Brightness: 40,
      light1MinDimLevel: 5,
      light2InitialOn: true,
      light2Brightness: 12,
      light2MinDimLevel: 5,
      light3InitialOn: false,
      light3Brightness: 60,
    });

    await testSupport.seedIntensityCommandStore([
      {
        commandId: 'cmd-c',
        lightId: 'hue-dimmable-3',
        direction: 'INCREASE',
        createdAt: '2026-01-01T10:00:02.000Z',
        status: CommandStatus.PENDING,
      },
      {
        commandId: 'cmd-b',
        lightId: 'hue-dimmable-2',
        direction: 'DECREASE',
        createdAt: '2026-01-01T10:00:01.000Z',
        status: CommandStatus.PENDING,
      },
      {
        commandId: 'cmd-a',
        lightId: 'hue-dimmable-1',
        direction: 'INCREASE',
        createdAt: '2026-01-01T10:00:01.000Z',
        status: CommandStatus.PENDING,
      },
    ]);

    const replayResult =
      await testSupport.replayPendingAdjustLightIntensityCommandsUseCase.execute();

    expect(replayResult.replayedCommandIds.map((id) => id.value)).toEqual([
      'cmd-a',
      'cmd-b',
      'cmd-c',
    ]);

    const [processedA, processedB, processedC] = await Promise.all([
      waitForPersistedStatus(testSupport, 'cmd-a', CommandStatus.PROCESSED),
      waitForPersistedStatus(testSupport, 'cmd-b', CommandStatus.PROCESSED),
      waitForPersistedStatus(testSupport, 'cmd-c', CommandStatus.PROCESSED),
    ]);

    expect(processedA.commandId).toBe('cmd-a');
    expect(processedA.lightId).toBe('hue-dimmable-1');
    expect(processedA.direction).toBe('INCREASE');
    expect(processedA.createdAt).toBe('2026-01-01T10:00:01.000Z');
    expect(processedA.status).toBe(CommandStatus.PROCESSED);
    expectValidIsoTimestamp(processedA.processedAt);
    expect(processedA.failedAt).toBeUndefined();
    expect(processedA.failureReason).toBeUndefined();

    expect(processedB.commandId).toBe('cmd-b');
    expect(processedB.lightId).toBe('hue-dimmable-2');
    expect(processedB.direction).toBe('DECREASE');
    expect(processedB.createdAt).toBe('2026-01-01T10:00:01.000Z');
    expect(processedB.status).toBe(CommandStatus.PROCESSED);
    expectValidIsoTimestamp(processedB.processedAt);
    expect(processedB.failedAt).toBeUndefined();
    expect(processedB.failureReason).toBeUndefined();

    expect(processedC.commandId).toBe('cmd-c');
    expect(processedC.lightId).toBe('hue-dimmable-3');
    expect(processedC.direction).toBe('INCREASE');
    expect(processedC.createdAt).toBe('2026-01-01T10:00:02.000Z');
    expect(processedC.status).toBe(CommandStatus.PROCESSED);
    expectValidIsoTimestamp(processedC.processedAt);
    expect(processedC.failedAt).toBeUndefined();
    expect(processedC.failureReason).toBeUndefined();

    expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1')).toBe(
      50,
    );
    expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-1')).toBe(
      true,
    );
    expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-2')).toBe(
      5,
    );
    expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-2')).toBe(
      true,
    );
    expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-3')).toBe(
      60,
    );
    expect(testSupport.hueBridgeStub.getLightOnState('hue-dimmable-3')).toBe(
      false,
    );

    const light1Calls =
      testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1');
    expect(light1Calls).toHaveLength(2);
    expect(light1Calls[0]).toMatchObject({
      method: 'GET',
      path: '/clip/v2/resource/light/hue-dimmable-1',
      applicationKey: testSupport.hueApplicationKey,
      statusCode: 200,
    });
    expect(light1Calls[1]).toMatchObject({
      method: 'PUT',
      path: '/clip/v2/resource/light/hue-dimmable-1',
      applicationKey: testSupport.hueApplicationKey,
      requestBody: { dimming: { brightness: 50 } },
      statusCode: 200,
    });

    const light2Calls =
      testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-2');
    expect(light2Calls).toHaveLength(2);
    expect(light2Calls[0]).toMatchObject({
      method: 'GET',
      path: '/clip/v2/resource/light/hue-dimmable-2',
      applicationKey: testSupport.hueApplicationKey,
      statusCode: 200,
    });
    expect(light2Calls[1]).toMatchObject({
      method: 'PUT',
      path: '/clip/v2/resource/light/hue-dimmable-2',
      applicationKey: testSupport.hueApplicationKey,
      requestBody: { dimming: { brightness: 5 } },
      statusCode: 200,
    });

    const light3Calls =
      testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-3');
    expect(light3Calls).toHaveLength(1);
    expect(light3Calls[0]).toMatchObject({
      method: 'GET',
      path: '/clip/v2/resource/light/hue-dimmable-3',
      applicationKey: testSupport.hueApplicationKey,
      statusCode: 200,
    });
  });

  it(
    'replays more than 100 persisted PENDING intensity commands across multiple pages in deterministic order without losing commands to pagination offset shifts (EARS 9.8)',
    async () => {
      const testSupport = requireSupport();
      await configureCatalogLights(testSupport, {
        light1InitialOn: true,
        light1Brightness: 50,
        light2InitialOn: true,
        light2Brightness: 50,
      });

      const totalCommands = 105;
      const expectedSortedRecords: PersistedAdjustLightIntensityCommandRecord[] =
        Array.from({ length: totalCommands }, (_, index) => ({
          commandId: `pending-intensity-${String(index).padStart(3, '0')}`,
          lightId: index % 2 === 0 ? 'hue-dimmable-1' : 'hue-dimmable-2',
          direction: index % 2 === 0 ? 'INCREASE' : 'DECREASE',
          createdAt: new Date(
            Date.UTC(2026, 0, 1, 12, 0, Math.floor(index / 2)),
          ).toISOString(),
          status: CommandStatus.PENDING,
        }));

      await testSupport.seedIntensityCommandStore(
        [...expectedSortedRecords].reverse(),
      );

      const replayResult =
        await testSupport.replayPendingAdjustLightIntensityCommandsUseCase.execute();

      expect(replayResult.replayedCommandIds).toHaveLength(totalCommands);
      expect(replayResult.replayedCommandIds.map((id) => id.value)).toEqual(
        expectedSortedRecords.map((record) => record.commandId),
      );

      const persistedRecords = await waitForCondition(
        async () => {
          const records = await testSupport.readIntensityCommandStore();
          if (
            records.length === totalCommands &&
            records.every((record) => record.status === CommandStatus.PROCESSED)
          ) {
            return records;
          }
          return undefined;
        },
        {
          timeoutMs: 15000,
          description: `all ${totalCommands} replayed pending intensity commands to reach PROCESSED`,
        },
      );

      expect(persistedRecords).toHaveLength(totalCommands);
      for (const record of persistedRecords) {
        expect(record.status).toBe(CommandStatus.PROCESSED);
        expectValidIsoTimestamp(record.processedAt);
        expect(record.failedAt).toBeUndefined();
        expect(record.failureReason).toBeUndefined();
      }

      const recordedCalls = testSupport.hueBridgeStub.getRecordedCalls();
      expect(
        recordedCalls.filter((call) => call.method === 'GET'),
      ).toHaveLength(totalCommands);
      expect(
        recordedCalls.filter((call) => call.method === 'PUT'),
      ).toHaveLength(totalCommands);
    },
    20000,
  );

  it('skips already PROCESSED and FAILED intensity commands without calling the Hue Bridge and returns only replayed PENDING command IDs (EARS 9.7, 9.8)', async () => {
    const testSupport = requireSupport();
    await configureCatalogLights(testSupport, {
      light1InitialOn: true,
      light1Brightness: 40,
      light2InitialOn: true,
      light2Brightness: 50,
      light3InitialOn: true,
      light3Brightness: 60,
    });

    const alreadyProcessed: PersistedAdjustLightIntensityCommandRecord = {
      commandId: 'cmd-intensity-already-processed',
      lightId: 'hue-dimmable-1',
      direction: 'INCREASE',
      createdAt: '2026-01-01T09:00:00.000Z',
      status: CommandStatus.PROCESSED,
      processedAt: '2026-01-01T09:00:01.000Z',
    };
    const alreadyFailed: PersistedAdjustLightIntensityCommandRecord = {
      commandId: 'cmd-intensity-already-failed',
      lightId: 'hue-dimmable-2',
      direction: 'DECREASE',
      createdAt: '2026-01-01T09:01:00.000Z',
      status: CommandStatus.FAILED,
      failedAt: '2026-01-01T09:01:01.000Z',
      failureReason: 'Prior Hue Bridge timeout',
    };
    const pendingCommand: PersistedAdjustLightIntensityCommandRecord = {
      commandId: 'cmd-intensity-pending-only',
      lightId: 'hue-dimmable-3',
      direction: 'INCREASE',
      createdAt: '2026-01-01T09:02:00.000Z',
      status: CommandStatus.PENDING,
    };

    await testSupport.seedIntensityCommandStore([
      alreadyProcessed,
      alreadyFailed,
      pendingCommand,
    ]);

    const firstReplayResult =
      await testSupport.replayPendingAdjustLightIntensityCommandsUseCase.execute();

    expect(firstReplayResult.replayedCommandIds.map((id) => id.value)).toEqual([
      'cmd-intensity-pending-only',
    ]);

    const processedPending = await waitForPersistedStatus(
      testSupport,
      'cmd-intensity-pending-only',
      CommandStatus.PROCESSED,
    );
    expectValidIsoTimestamp(processedPending.processedAt);

    expect(
      testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-1'),
    ).toHaveLength(0);
    expect(
      testSupport.hueBridgeStub.getCallsForLight('hue-dimmable-2'),
    ).toHaveLength(0);
    expect(
      testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-3')
        .map((call) => call.method),
    ).toEqual(['GET', 'PUT']);

    expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1')).toBe(
      40,
    );
    expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-2')).toBe(
      50,
    );
    expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-3')).toBe(
      70,
    );

    expect(
      await testSupport.findPersistedIntensityCommand(
        'cmd-intensity-already-processed',
      ),
    ).toEqual(alreadyProcessed);
    expect(
      await testSupport.findPersistedIntensityCommand(
        'cmd-intensity-already-failed',
      ),
    ).toEqual(alreadyFailed);

    const secondReplayResult =
      await testSupport.replayPendingAdjustLightIntensityCommandsUseCase.execute();
    expect(secondReplayResult.replayedCommandIds).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toHaveLength(2);
  });

  it('returns an empty replayedCommandIds list without calling the Hue Bridge when the intensity command store is missing or empty (EARS 9.8)', async () => {
    const testSupport = requireSupport();
    await configureCatalogLights(testSupport);

    const missingStoreResult =
      await testSupport.replayPendingAdjustLightIntensityCommandsUseCase.execute();

    expect(missingStoreResult.replayedCommandIds).toEqual([]);
    expect(await testSupport.readIntensityCommandStore()).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);

    await testSupport.seedIntensityCommandStore([]);

    const emptyStoreResult =
      await testSupport.replayPendingAdjustLightIntensityCommandsUseCase.execute();

    expect(emptyStoreResult.replayedCommandIds).toEqual([]);
    expect(await testSupport.readIntensityCommandStore()).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
  });

  it('transitions persisted PENDING intensity commands targeting a light absent from LightCatalog or marked non-dimmable in LightCatalog to FAILED without calling the Hue Bridge or blocking remaining PENDING commands (EARS 9.8)', async () => {
    const testSupport = requireSupport();
    await configureCatalogLights(testSupport, {
      light1InitialOn: true,
      light1Brightness: 40,
      plugInitialOn: true,
    });

    await testSupport.seedIntensityCommandStore([
      {
        commandId: 'cmd-absent-light',
        lightId: 'hue-removed-999',
        direction: 'INCREASE',
        createdAt: '2026-01-01T11:00:00.000Z',
        status: CommandStatus.PENDING,
      },
      {
        commandId: 'cmd-catalog-non-dimmable',
        lightId: 'hue-plug-1',
        direction: 'DECREASE',
        createdAt: '2026-01-01T11:00:01.000Z',
        status: CommandStatus.PENDING,
      },
      {
        commandId: 'cmd-valid-dimmable',
        lightId: 'hue-dimmable-1',
        direction: 'INCREASE',
        createdAt: '2026-01-01T11:00:02.000Z',
        status: CommandStatus.PENDING,
      },
    ]);

    const replayResult =
      await testSupport.replayPendingAdjustLightIntensityCommandsUseCase.execute();

    expect(replayResult.replayedCommandIds.map((id) => id.value)).toEqual([
      'cmd-absent-light',
      'cmd-catalog-non-dimmable',
      'cmd-valid-dimmable',
    ]);

    const [failedAbsent, failedNonDimmable, processedValid] = await Promise.all(
      [
        waitForPersistedStatus(
          testSupport,
          'cmd-absent-light',
          CommandStatus.FAILED,
        ),
        waitForPersistedStatus(
          testSupport,
          'cmd-catalog-non-dimmable',
          CommandStatus.FAILED,
        ),
        waitForPersistedStatus(
          testSupport,
          'cmd-valid-dimmable',
          CommandStatus.PROCESSED,
        ),
      ],
    );

    for (const failedRecord of [failedAbsent, failedNonDimmable]) {
      expect(failedRecord.status).toBe(CommandStatus.FAILED);
      expectValidIsoTimestamp(failedRecord.failedAt);
      expect(typeof failedRecord.failureReason).toBe('string');
      if (typeof failedRecord.failureReason === 'string') {
        expect(failedRecord.failureReason.trim().length).toBeGreaterThan(0);
      }
      expect(failedRecord.processedAt).toBeUndefined();
    }

    expect(processedValid.status).toBe(CommandStatus.PROCESSED);
    expectValidIsoTimestamp(processedValid.processedAt);
    expect(processedValid.failedAt).toBeUndefined();
    expect(processedValid.failureReason).toBeUndefined();

    expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1')).toBe(
      50,
    );
    expect(
      testSupport.hueBridgeStub.getCallsForLight('hue-removed-999'),
    ).toEqual([]);
    expect(testSupport.hueBridgeStub.getCallsForLight('hue-plug-1')).toEqual(
      [],
    );
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toHaveLength(2);
    expect(
      testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-1')
        .map((call) => call.method),
    ).toEqual(['GET', 'PUT']);
  });

  it('transitions persisted PENDING intensity commands to FAILED when Hue Bridge reports the target light as non-dimmable (both ON and OFF) without calling PUT or blocking remaining PENDING commands (EARS 9.6, 9.8)', async () => {
    const testSupport = requireSupport();
    await configureCatalogLights(testSupport, {
      light1InitialOn: true,
      light1Brightness: 40,
      light2InitialOn: false,
      light2Brightness: 50,
      light3InitialOn: true,
      light3Brightness: 60,
    });

    // Hue Bridge now reports hue-dimmable-1 (ON) and hue-dimmable-2 (OFF) without dimming metadata
    testSupport.hueBridgeStub.setLight('hue-dimmable-1', true, 'Desk Lamp');
    testSupport.hueBridgeStub.setLight(
      'hue-dimmable-2',
      false,
      'Studio Ceiling',
    );

    await testSupport.seedIntensityCommandStore([
      {
        commandId: 'cmd-bridge-non-dimmable-on',
        lightId: 'hue-dimmable-1',
        direction: 'INCREASE',
        createdAt: '2026-01-01T12:30:00.000Z',
        status: CommandStatus.PENDING,
      },
      {
        commandId: 'cmd-bridge-non-dimmable-off',
        lightId: 'hue-dimmable-2',
        direction: 'DECREASE',
        createdAt: '2026-01-01T12:30:01.000Z',
        status: CommandStatus.PENDING,
      },
      {
        commandId: 'cmd-bridge-healthy',
        lightId: 'hue-dimmable-3',
        direction: 'INCREASE',
        createdAt: '2026-01-01T12:30:02.000Z',
        status: CommandStatus.PENDING,
      },
    ]);

    const replayResult =
      await testSupport.replayPendingAdjustLightIntensityCommandsUseCase.execute();

    expect(replayResult.replayedCommandIds.map((id) => id.value)).toEqual([
      'cmd-bridge-non-dimmable-on',
      'cmd-bridge-non-dimmable-off',
      'cmd-bridge-healthy',
    ]);

    const [failedOn, failedOff, processedHealthy] = await Promise.all([
      waitForPersistedStatus(
        testSupport,
        'cmd-bridge-non-dimmable-on',
        CommandStatus.FAILED,
      ),
      waitForPersistedStatus(
        testSupport,
        'cmd-bridge-non-dimmable-off',
        CommandStatus.FAILED,
      ),
      waitForPersistedStatus(
        testSupport,
        'cmd-bridge-healthy',
        CommandStatus.PROCESSED,
      ),
    ]);

    for (const failedRecord of [failedOn, failedOff]) {
      expect(failedRecord.status).toBe(CommandStatus.FAILED);
      expectValidIsoTimestamp(failedRecord.failedAt);
      expect(typeof failedRecord.failureReason).toBe('string');
      if (typeof failedRecord.failureReason === 'string') {
        expect(failedRecord.failureReason.trim().length).toBeGreaterThan(0);
      }
      expect(failedRecord.processedAt).toBeUndefined();
    }

    expect(
      testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-1')
        .map((call) => call.method),
    ).toEqual(['GET']);
    expect(
      testSupport.hueBridgeStub
        .getCallsForLight('hue-dimmable-2')
        .map((call) => call.method),
    ).toEqual(['GET']);

    expect(processedHealthy.status).toBe(CommandStatus.PROCESSED);
    expectValidIsoTimestamp(processedHealthy.processedAt);
    expect(testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-3')).toBe(
      70,
    );
  });

  describe('when Hue Bridge GET Light Status fails or returns malformed dimming during replay (EARS 9.9)', () => {
    const getFailureCases: ReadonlyArray<{
      readonly label: string;
      readonly configureFailure: (testSupport: LightControlTestHarness) => void;
    }> = [
      {
        label: 'HTTP 500 error',
        configureFailure: (testSupport) => {
          testSupport.hueBridgeStub.setGetFailure('hue-dimmable-1', {
            kind: 'HTTP_STATUS',
            statusCode: 500,
          });
        },
      },
      {
        label: 'connection error',
        configureFailure: (testSupport) => {
          testSupport.hueBridgeStub.setGetFailure('hue-dimmable-1', {
            kind: 'CONNECTION_ERROR',
          });
        },
      },
      {
        label: 'malformed JSON response',
        configureFailure: (testSupport) => {
          testSupport.hueBridgeStub.setGetFailure('hue-dimmable-1', {
            kind: 'MALFORMED_BODY',
            body: '{malformed-json',
            statusCode: 200,
          });
        },
      },
      {
        label: 'malformed dimming object (non-object dimming value)',
        configureFailure: (testSupport) => {
          testSupport.hueBridgeStub.setRawDimmingOverride(
            'hue-dimmable-1',
            'invalid-dimming',
          );
        },
      },
      {
        label: 'malformed dimming brightness (missing brightness field)',
        configureFailure: (testSupport) => {
          testSupport.hueBridgeStub.setRawDimmingOverride('hue-dimmable-1', {
            min_dim_level: 5,
          });
        },
      },
    ];

    it.each(getFailureCases)(
      'transitions the affected PENDING command to FAILED on Hue Bridge GET $label while remaining PENDING commands still succeed (EARS 9.9)',
      async ({ configureFailure }) => {
        const testSupport = requireSupport();
        await configureCatalogLights(testSupport, {
          light1InitialOn: true,
          light1Brightness: 40,
          light2InitialOn: true,
          light2Brightness: 50,
        });
        configureFailure(testSupport);

        await testSupport.seedIntensityCommandStore([
          {
            commandId: 'cmd-replay-get-fail',
            lightId: 'hue-dimmable-1',
            direction: 'INCREASE',
            createdAt: '2026-01-01T13:00:00.000Z',
            status: CommandStatus.PENDING,
          },
          {
            commandId: 'cmd-replay-healthy',
            lightId: 'hue-dimmable-2',
            direction: 'INCREASE',
            createdAt: '2026-01-01T13:00:01.000Z',
            status: CommandStatus.PENDING,
          },
        ]);

        const replayResult =
          await testSupport.replayPendingAdjustLightIntensityCommandsUseCase.execute();

        expect(replayResult.replayedCommandIds.map((id) => id.value)).toEqual([
          'cmd-replay-get-fail',
          'cmd-replay-healthy',
        ]);

        const [failedRecord, processedRecord] = await Promise.all([
          waitForPersistedStatus(
            testSupport,
            'cmd-replay-get-fail',
            CommandStatus.FAILED,
          ),
          waitForPersistedStatus(
            testSupport,
            'cmd-replay-healthy',
            CommandStatus.PROCESSED,
          ),
        ]);

        expect(failedRecord.status).toBe(CommandStatus.FAILED);
        expectValidIsoTimestamp(failedRecord.failedAt);
        expect(typeof failedRecord.failureReason).toBe('string');
        if (typeof failedRecord.failureReason === 'string') {
          expect(failedRecord.failureReason.trim().length).toBeGreaterThan(0);
        }
        expect(failedRecord.processedAt).toBeUndefined();
        expect(
          testSupport.hueBridgeStub
            .getCallsForLight('hue-dimmable-1')
            .filter((call) => call.method === 'PUT'),
        ).toHaveLength(0);
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
        ).toBe(40);

        expect(processedRecord.status).toBe(CommandStatus.PROCESSED);
        expectValidIsoTimestamp(processedRecord.processedAt);
        expect(processedRecord.failedAt).toBeUndefined();
        expect(processedRecord.failureReason).toBeUndefined();
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-2'),
        ).toBe(60);
      },
    );
  });

  describe('when Hue Bridge PUT Light Intensity fails during replay (EARS 9.10)', () => {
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
      'transitions the affected PENDING command to FAILED on Hue Bridge PUT $label while remaining PENDING commands still succeed (EARS 9.10)',
      async ({ mode }) => {
        const testSupport = requireSupport();
        await configureCatalogLights(testSupport, {
          light1InitialOn: true,
          light1Brightness: 40,
          light2InitialOn: true,
          light2Brightness: 50,
        });
        testSupport.hueBridgeStub.setPutFailure('hue-dimmable-1', mode);

        await testSupport.seedIntensityCommandStore([
          {
            commandId: 'cmd-replay-put-fail',
            lightId: 'hue-dimmable-1',
            direction: 'INCREASE',
            createdAt: '2026-01-01T14:00:00.000Z',
            status: CommandStatus.PENDING,
          },
          {
            commandId: 'cmd-replay-healthy',
            lightId: 'hue-dimmable-2',
            direction: 'DECREASE',
            createdAt: '2026-01-01T14:00:01.000Z',
            status: CommandStatus.PENDING,
          },
        ]);

        const replayResult =
          await testSupport.replayPendingAdjustLightIntensityCommandsUseCase.execute();

        expect(replayResult.replayedCommandIds.map((id) => id.value)).toEqual([
          'cmd-replay-put-fail',
          'cmd-replay-healthy',
        ]);

        const [failedRecord, processedRecord] = await Promise.all([
          waitForPersistedStatus(
            testSupport,
            'cmd-replay-put-fail',
            CommandStatus.FAILED,
          ),
          waitForPersistedStatus(
            testSupport,
            'cmd-replay-healthy',
            CommandStatus.PROCESSED,
          ),
        ]);

        expect(failedRecord.status).toBe(CommandStatus.FAILED);
        expectValidIsoTimestamp(failedRecord.failedAt);
        expect(typeof failedRecord.failureReason).toBe('string');
        if (typeof failedRecord.failureReason === 'string') {
          expect(failedRecord.failureReason.trim().length).toBeGreaterThan(0);
        }
        expect(failedRecord.processedAt).toBeUndefined();
        expect(
          testSupport.hueBridgeStub
            .getCallsForLight('hue-dimmable-1')
            .map((call) => call.method),
        ).toEqual(['GET', 'PUT']);
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-1'),
        ).toBe(40);

        expect(processedRecord.status).toBe(CommandStatus.PROCESSED);
        expectValidIsoTimestamp(processedRecord.processedAt);
        expect(processedRecord.failedAt).toBeUndefined();
        expect(processedRecord.failureReason).toBeUndefined();
        expect(
          testSupport.hueBridgeStub.getLightBrightness('hue-dimmable-2'),
        ).toBe(40);
      },
    );
  });
});
