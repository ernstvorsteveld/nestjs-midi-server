import { CommandStatus } from '../../../../src/domain/model/shared/command-status.vo';
import type { PersistedToggleLightCommandRecord } from '../../../support/fixtures';
import type { HueStubFailureMode } from '../../../support/hue-bridge-http-stub';
import { waitForCondition } from '../../../support/polling';
import { LightControlTestHarness } from '../../../support/wiring';

describe('ReplayPendingToggleLightCommandsUseCase (Inbound Port)', () => {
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
      readonly light3InitialOn?: boolean;
    } = {},
  ): Promise<void> => {
    const light1InitialOn = options.light1InitialOn ?? true;
    const light2InitialOn = options.light2InitialOn ?? false;
    const light3InitialOn = options.light3InitialOn ?? true;

    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: light1InitialOn },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: light2InitialOn },
      { id: 'hue-light-3', name: 'Wall Sconce', isOn: light3InitialOn },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 10, name: 'Desk Lamp' },
      { commandId: 20, name: 'Studio Ceiling' },
      { commandId: 30, name: 'Wall Sconce' },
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
    testSupport.hueBridgeStub.setLight(
      'hue-light-3',
      light3InitialOn,
      'Wall Sconce',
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

  it('replays persisted PENDING commands in deterministic order (createdAt ASC, commandId ASC), querying Hue Bridge and toggling ON -> OFF and OFF -> ON to PROCESSED (EARS 4.2, 4.3, 4.4, 4.6)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, {
      light1InitialOn: true,
      light2InitialOn: false,
      light3InitialOn: true,
    });

    await testSupport.seedCommandStore([
      {
        commandId: 'cmd-c',
        buttonId: 30,
        createdAt: '2026-01-01T10:00:02.000Z',
        status: CommandStatus.PENDING,
      },
      {
        commandId: 'cmd-b',
        buttonId: 20,
        createdAt: '2026-01-01T10:00:01.000Z',
        status: CommandStatus.PENDING,
      },
      {
        commandId: 'cmd-a',
        buttonId: 10,
        createdAt: '2026-01-01T10:00:01.000Z',
        status: CommandStatus.PENDING,
      },
    ]);

    const replayResult =
      await testSupport.replayPendingToggleLightCommandsUseCase.execute();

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
    expect(processedA.buttonId).toBe(10);
    expect(processedA.createdAt).toBe('2026-01-01T10:00:01.000Z');
    expect(processedA.status).toBe(CommandStatus.PROCESSED);
    expectValidIsoTimestamp(processedA.processedAt);
    expect(processedA.failedAt).toBeUndefined();
    expect(processedA.failureReason).toBeUndefined();

    expect(processedB.commandId).toBe('cmd-b');
    expect(processedB.buttonId).toBe(20);
    expect(processedB.createdAt).toBe('2026-01-01T10:00:01.000Z');
    expect(processedB.status).toBe(CommandStatus.PROCESSED);
    expectValidIsoTimestamp(processedB.processedAt);
    expect(processedB.failedAt).toBeUndefined();
    expect(processedB.failureReason).toBeUndefined();

    expect(processedC.commandId).toBe('cmd-c');
    expect(processedC.buttonId).toBe(30);
    expect(processedC.createdAt).toBe('2026-01-01T10:00:02.000Z');
    expect(processedC.status).toBe(CommandStatus.PROCESSED);
    expectValidIsoTimestamp(processedC.processedAt);
    expect(processedC.failedAt).toBeUndefined();
    expect(processedC.failureReason).toBeUndefined();

    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
      false,
    );
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(true);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-3')).toBe(
      false,
    );

    const light1Calls =
      testSupport.hueBridgeStub.getCallsForLight('hue-light-1');
    expect(light1Calls).toHaveLength(2);
    expect(light1Calls[0]).toMatchObject({
      method: 'GET',
      path: '/clip/v2/resource/light/hue-light-1',
      applicationKey: testSupport.hueApplicationKey,
      statusCode: 200,
    });
    expect(light1Calls[1]).toMatchObject({
      method: 'PUT',
      path: '/clip/v2/resource/light/hue-light-1',
      applicationKey: testSupport.hueApplicationKey,
      requestBody: { on: { on: false } },
      statusCode: 200,
    });

    const light2Calls =
      testSupport.hueBridgeStub.getCallsForLight('hue-light-2');
    expect(light2Calls).toHaveLength(2);
    expect(light2Calls[0]).toMatchObject({
      method: 'GET',
      path: '/clip/v2/resource/light/hue-light-2',
      applicationKey: testSupport.hueApplicationKey,
      statusCode: 200,
    });
    expect(light2Calls[1]).toMatchObject({
      method: 'PUT',
      path: '/clip/v2/resource/light/hue-light-2',
      applicationKey: testSupport.hueApplicationKey,
      requestBody: { on: { on: true } },
      statusCode: 200,
    });

    const light3Calls =
      testSupport.hueBridgeStub.getCallsForLight('hue-light-3');
    expect(light3Calls).toHaveLength(2);
    expect(light3Calls[0]).toMatchObject({
      method: 'GET',
      path: '/clip/v2/resource/light/hue-light-3',
      applicationKey: testSupport.hueApplicationKey,
      statusCode: 200,
    });
    expect(light3Calls[1]).toMatchObject({
      method: 'PUT',
      path: '/clip/v2/resource/light/hue-light-3',
      applicationKey: testSupport.hueApplicationKey,
      requestBody: { on: { on: false } },
      statusCode: 200,
    });
  });

  it(
    'replays more than 100 persisted PENDING commands across multiple pages in deterministic order without losing commands to pagination offset shifts (EARS 4.6)',
    async () => {
      const testSupport = requireSupport();
      await configureMappedLights(testSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });

      const totalCommands = 105;
      const expectedSortedRecords: PersistedToggleLightCommandRecord[] =
        Array.from({ length: totalCommands }, (_, index) => ({
          commandId: `pending-cmd-${String(index).padStart(3, '0')}`,
          buttonId: index % 2 === 0 ? 10 : 20,
          createdAt: new Date(
            Date.UTC(2026, 0, 1, 12, 0, Math.floor(index / 2)),
          ).toISOString(),
          status: CommandStatus.PENDING,
        }));

      await testSupport.seedCommandStore([...expectedSortedRecords].reverse());

      const replayResult =
        await testSupport.replayPendingToggleLightCommandsUseCase.execute();

      expect(replayResult.replayedCommandIds).toHaveLength(totalCommands);
      expect(replayResult.replayedCommandIds.map((id) => id.value)).toEqual(
        expectedSortedRecords.map((record) => record.commandId),
      );

      const persistedRecords = await waitForCondition(
        async () => {
          const records = await testSupport.readCommandStore();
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
          description: `all ${totalCommands} replayed pending commands to reach PROCESSED`,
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

  it('skips already PROCESSED and FAILED commands without calling the Hue Bridge and returns only replayed PENDING command IDs (EARS 4.5, 4.6)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, {
      light1InitialOn: true,
      light2InitialOn: false,
      light3InitialOn: false,
    });

    const alreadyProcessed: PersistedToggleLightCommandRecord = {
      commandId: 'cmd-already-processed',
      buttonId: 10,
      createdAt: '2026-01-01T09:00:00.000Z',
      status: CommandStatus.PROCESSED,
      processedAt: '2026-01-01T09:00:01.000Z',
    };
    const alreadyFailed: PersistedToggleLightCommandRecord = {
      commandId: 'cmd-already-failed',
      buttonId: 20,
      createdAt: '2026-01-01T09:01:00.000Z',
      status: CommandStatus.FAILED,
      failedAt: '2026-01-01T09:01:01.000Z',
      failureReason: 'Prior Hue Bridge timeout',
    };
    const pendingCommand: PersistedToggleLightCommandRecord = {
      commandId: 'cmd-pending-only',
      buttonId: 30,
      createdAt: '2026-01-01T09:02:00.000Z',
      status: CommandStatus.PENDING,
    };

    await testSupport.seedCommandStore([
      alreadyProcessed,
      alreadyFailed,
      pendingCommand,
    ]);

    const firstReplayResult =
      await testSupport.replayPendingToggleLightCommandsUseCase.execute();

    expect(firstReplayResult.replayedCommandIds.map((id) => id.value)).toEqual([
      'cmd-pending-only',
    ]);

    const processedPending = await waitForPersistedStatus(
      testSupport,
      'cmd-pending-only',
      CommandStatus.PROCESSED,
    );
    expectValidIsoTimestamp(processedPending.processedAt);

    expect(
      testSupport.hueBridgeStub.getCallsForLight('hue-light-1'),
    ).toHaveLength(0);
    expect(
      testSupport.hueBridgeStub.getCallsForLight('hue-light-2'),
    ).toHaveLength(0);
    expect(
      testSupport.hueBridgeStub
        .getCallsForLight('hue-light-3')
        .map((call) => call.method),
    ).toEqual(['GET', 'PUT']);

    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(
      false,
    );
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-3')).toBe(true);

    expect(
      await testSupport.findPersistedCommand('cmd-already-processed'),
    ).toEqual(alreadyProcessed);
    expect(
      await testSupport.findPersistedCommand('cmd-already-failed'),
    ).toEqual(alreadyFailed);

    const secondReplayResult =
      await testSupport.replayPendingToggleLightCommandsUseCase.execute();
    expect(secondReplayResult.replayedCommandIds).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toHaveLength(2);
  });

  it('returns an empty replayedCommandIds list without calling the Hue Bridge when no command store file exists (EARS 4.6)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport);

    const replayResult =
      await testSupport.replayPendingToggleLightCommandsUseCase.execute();

    expect(replayResult.replayedCommandIds).toEqual([]);
    expect(await testSupport.readCommandStore()).toEqual([]);
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
  });

  it('transitions persisted PENDING commands whose Button Identifier is no longer mapped to FAILED without calling the Hue Bridge or blocking remaining PENDING commands (EARS 4.6)', async () => {
    const testSupport = requireSupport();
    await configureMappedLights(testSupport, { light1InitialOn: true });

    await testSupport.seedCommandStore([
      {
        commandId: 'cmd-unmapped-button',
        buttonId: 99,
        createdAt: '2026-01-01T11:00:00.000Z',
        status: CommandStatus.PENDING,
      },
      {
        commandId: 'cmd-unmapped-missing-light',
        buttonId: 40,
        createdAt: '2026-01-01T11:00:01.000Z',
        status: CommandStatus.PENDING,
      },
      {
        commandId: 'cmd-mapped-valid',
        buttonId: 10,
        createdAt: '2026-01-01T11:00:02.000Z',
        status: CommandStatus.PENDING,
      },
    ]);

    const replayResult =
      await testSupport.replayPendingToggleLightCommandsUseCase.execute();

    expect(replayResult.replayedCommandIds.map((id) => id.value)).toEqual([
      'cmd-unmapped-button',
      'cmd-unmapped-missing-light',
      'cmd-mapped-valid',
    ]);

    const [failedUnmappedButton, failedMissingLight, processedValid] =
      await Promise.all([
        waitForPersistedStatus(
          testSupport,
          'cmd-unmapped-button',
          CommandStatus.FAILED,
        ),
        waitForPersistedStatus(
          testSupport,
          'cmd-unmapped-missing-light',
          CommandStatus.FAILED,
        ),
        waitForPersistedStatus(
          testSupport,
          'cmd-mapped-valid',
          CommandStatus.PROCESSED,
        ),
      ]);

    for (const failedRecord of [failedUnmappedButton, failedMissingLight]) {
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

    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
      false,
    );
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toHaveLength(2);
    expect(
      testSupport.hueBridgeStub
        .getCallsForLight('hue-light-1')
        .map((call) => call.method),
    ).toEqual(['GET', 'PUT']);
  });

  describe('when Hue Bridge GET Light State fails during replay (EARS 4.7)', () => {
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
      'transitions the affected PENDING command to FAILED on Hue Bridge GET $label while remaining PENDING commands still succeed (EARS 4.7)',
      async ({ mode }) => {
        const testSupport = requireSupport();
        await configureMappedLights(testSupport, {
          light1InitialOn: true,
          light2InitialOn: false,
        });
        testSupport.hueBridgeStub.setGetFailure('hue-light-1', mode);

        await testSupport.seedCommandStore([
          {
            commandId: 'cmd-replay-get-fail',
            buttonId: 10,
            createdAt: '2026-01-01T13:00:00.000Z',
            status: CommandStatus.PENDING,
          },
          {
            commandId: 'cmd-replay-healthy',
            buttonId: 20,
            createdAt: '2026-01-01T13:00:01.000Z',
            status: CommandStatus.PENDING,
          },
        ]);

        const replayResult =
          await testSupport.replayPendingToggleLightCommandsUseCase.execute();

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
            .getCallsForLight('hue-light-1')
            .filter((call) => call.method === 'PUT'),
        ).toHaveLength(0);
        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
          true,
        );

        expect(processedRecord.status).toBe(CommandStatus.PROCESSED);
        expectValidIsoTimestamp(processedRecord.processedAt);
        expect(processedRecord.failedAt).toBeUndefined();
        expect(processedRecord.failureReason).toBeUndefined();
        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(
          true,
        );
      },
    );
  });

  describe('when Hue Bridge PUT Light State fails during replay (EARS 4.8)', () => {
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
      'transitions the affected PENDING command to FAILED on Hue Bridge PUT $label while remaining PENDING commands still succeed (EARS 4.8)',
      async ({ mode }) => {
        const testSupport = requireSupport();
        await configureMappedLights(testSupport, {
          light1InitialOn: true,
          light2InitialOn: false,
        });
        testSupport.hueBridgeStub.setPutFailure('hue-light-1', mode);

        await testSupport.seedCommandStore([
          {
            commandId: 'cmd-replay-put-fail',
            buttonId: 10,
            createdAt: '2026-01-01T14:00:00.000Z',
            status: CommandStatus.PENDING,
          },
          {
            commandId: 'cmd-replay-healthy',
            buttonId: 20,
            createdAt: '2026-01-01T14:00:01.000Z',
            status: CommandStatus.PENDING,
          },
        ]);

        const replayResult =
          await testSupport.replayPendingToggleLightCommandsUseCase.execute();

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
            .getCallsForLight('hue-light-1')
            .map((call) => call.method),
        ).toEqual(['GET', 'PUT']);
        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
          true,
        );

        expect(processedRecord.status).toBe(CommandStatus.PROCESSED);
        expectValidIsoTimestamp(processedRecord.processedAt);
        expect(processedRecord.failedAt).toBeUndefined();
        expect(processedRecord.failureReason).toBeUndefined();
        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(
          true,
        );
      },
    );
  });
});
