import { NoActiveLightSelectedError } from '../../../../src/domain/model/light-control/errors';
import { IntensityDirection } from '../../../../src/domain/model/light-control/intensity-direction.vo';
import { ButtonId } from '../../../../src/domain/model/shared/button-id.vo';
import { CommandStatus } from '../../../../src/domain/model/shared/command-status.vo';
import { LightStateSynchronizationPhase } from '../../../../src/domain/model/shared/light-state-synchronization-phase.vo';
import type { MappedLightStateObservation } from '../../../../src/domain/model/shared/mapped-light-state-observation.vo';
import type { SynchronizeMappedLightStatesResult } from '../../../../src/ports/in/light-control/synchronize-mapped-light-states.use-case';
import type { HueStubFailureMode } from '../../../support/hue-bridge-http-stub';
import { waitForCondition } from '../../../support/polling';
import { LightControlTestHarness } from '../../../support/wiring';

type CompletedSyncResult = Extract<
  SynchronizeMappedLightStatesResult,
  { readonly outcome: 'COMPLETED' }
>;

interface ObservationSummary {
  readonly buttonId: number;
  readonly lightId: string;
  readonly lightState: 'ON' | 'OFF';
}

describe('SynchronizeMappedLightStatesUseCase (Inbound Port)', () => {
  let support: LightControlTestHarness | undefined;

  const requireSupport = (): LightControlTestHarness => {
    if (!support) {
      throw new Error('LightControlTestHarness was not initialized');
    }
    return support;
  };

  const expectCompleted = (
    result: SynchronizeMappedLightStatesResult,
  ): CompletedSyncResult => {
    expect(result.outcome).toBe('COMPLETED');
    if (result.outcome !== 'COMPLETED') {
      throw new Error(`Expected COMPLETED outcome, received ${result.outcome}`);
    }
    return result;
  };

  const summarizeObservations = (
    observations: ReadonlyArray<MappedLightStateObservation>,
  ): ReadonlyArray<ObservationSummary> =>
    observations.map((obs) => ({
      buttonId: obs.buttonId.value,
      lightId: obs.lightId.value,
      lightState: obs.lightState.value,
    }));

  const waitForToggleProcessed = async (
    testSupport: LightControlTestHarness,
    commandId: string,
  ): Promise<void> => {
    await waitForCondition(
      async () => {
        const record = await testSupport.findPersistedCommand(commandId);
        return record?.status === CommandStatus.PROCESSED ? record : undefined;
      },
      { description: `toggle command ${commandId} to reach PROCESSED` },
    );
  };

  const waitForIntensityProcessed = async (
    testSupport: LightControlTestHarness,
    commandId: string,
  ): Promise<void> => {
    await waitForCondition(
      async () => {
        const record =
          await testSupport.findPersistedIntensityCommand(commandId);
        return record?.status === CommandStatus.PROCESSED ? record : undefined;
      },
      { description: `intensity command ${commandId} to reach PROCESSED` },
    );
  };

  const waitForSynchronizedEventCount = async (
    testSupport: LightControlTestHarness,
    expectedCount: number,
  ): Promise<void> => {
    await waitForCondition(
      () =>
        testSupport.synchronizedEvents.length >= expectedCount
          ? true
          : undefined,
      {
        description: `${expectedCount} MappedLightStatesSynchronizedEvent(s) to be published`,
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

  it('establishes initial baseline Light States without selecting an Active Light and publishes ordered observations (EARS 6.5)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      {
        id: 'hue-light-1',
        name: 'Desk Lamp',
        isOn: true,
        dimming: { brightness: 80 },
      },
      {
        id: 'hue-light-2',
        name: 'Studio Ceiling',
        isOn: false,
        dimming: { brightness: 50 },
      },
      { id: 'hue-light-3', name: 'Smart Plug', isOn: true },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 66, name: 'Smart Plug' },
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
    ]);
    testSupport.hueBridgeStub.setDimmableLight('hue-light-1', true, 80, {
      name: 'Desk Lamp',
    });
    testSupport.hueBridgeStub.setDimmableLight('hue-light-2', false, 50, {
      name: 'Studio Ceiling',
    });
    testSupport.hueBridgeStub.setLight('hue-light-3', true, 'Smart Plug');
    await testSupport.loadLightControlConfigurationUseCase.execute();

    const result = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      }),
    );

    expect(result.phase).toBe(LightStateSynchronizationPhase.INITIAL);
    expect(result.activeLightId).toBeUndefined();
    expect(result.failedLightIds).toEqual([]);
    expect(summarizeObservations(result.synchronizedObservations)).toEqual([
      { buttonId: 64, lightId: 'hue-light-1', lightState: 'ON' },
      { buttonId: 65, lightId: 'hue-light-2', lightState: 'OFF' },
      { buttonId: 66, lightId: 'hue-light-3', lightState: 'ON' },
    ]);
    expect(await testSupport.getActiveLightSnapshot()).toEqual({
      lightId: undefined,
      selectedAt: undefined,
    });

    await expect(
      testSupport.submitAdjustLightIntensityCommandUseCase.execute({
        direction: IntensityDirection.INCREASE,
      }),
    ).rejects.toBeInstanceOf(NoActiveLightSelectedError);

    await waitForSynchronizedEventCount(testSupport, 1);
    const event = testSupport.synchronizedEvents[0];
    expect(event.eventType).toBe('MAPPED_LIGHT_STATES_SYNCHRONIZED');
    expect(event.phase).toBe(LightStateSynchronizationPhase.INITIAL);
    expect(event.occurredAt).toBeInstanceOf(Date);
    expect(summarizeObservations(event.observations)).toEqual([
      { buttonId: 64, lightId: 'hue-light-1', lightState: 'ON' },
      { buttonId: 65, lightId: 'hue-light-2', lightState: 'OFF' },
      { buttonId: 66, lightId: 'hue-light-3', lightState: 'ON' },
    ]);
  });

  it('promotes a mapped Hue Light to Active Light on periodic external OFF to ON transition after prior sync, replaces it on a later external OFF to ON, and enables intensity adjustments (EARS 6.4)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      {
        id: 'hue-light-1',
        name: 'Desk Lamp',
        isOn: false,
        dimming: { brightness: 50 },
      },
      {
        id: 'hue-light-2',
        name: 'Studio Ceiling',
        isOn: false,
        dimming: { brightness: 40 },
      },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
    ]);
    testSupport.hueBridgeStub.setDimmableLight('hue-light-1', false, 50, {
      name: 'Desk Lamp',
    });
    testSupport.hueBridgeStub.setDimmableLight('hue-light-2', false, 40, {
      name: 'Studio Ceiling',
    });
    await testSupport.loadLightControlConfigurationUseCase.execute();

    await testSupport.synchronizeMappedLightStatesUseCase.execute({
      phase: LightStateSynchronizationPhase.INITIAL,
    });
    expect((await testSupport.getActiveLightSnapshot()).lightId).toBeUndefined();

    testSupport.hueBridgeStub.setDimmableLight('hue-light-1', true, 50, {
      name: 'Desk Lamp',
    });
    const firstPeriodic = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );

    expect(firstPeriodic.activeLightId?.value).toBe('hue-light-1');
    expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
      'hue-light-1',
    );

    const adjusted =
      await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
        direction: IntensityDirection.INCREASE,
      });
    await waitForIntensityProcessed(testSupport, adjusted.commandId.value);
    expect(testSupport.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(
      60,
    );

    testSupport.hueBridgeStub.setDimmableLight('hue-light-2', true, 40, {
      name: 'Studio Ceiling',
    });
    const secondPeriodic = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );

    expect(secondPeriodic.activeLightId?.value).toBe('hue-light-2');
    expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
      'hue-light-2',
    );
  });

  it('promotes a mapped Hue Light on periodic external OFF to ON transition when its prior OFF state came from a completed Toggle Light Command (EARS 6.4)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      {
        id: 'hue-light-1',
        name: 'Desk Lamp',
        isOn: true,
        dimming: { brightness: 50 },
      },
      {
        id: 'hue-light-2',
        name: 'Studio Ceiling',
        isOn: false,
        dimming: { brightness: 40 },
      },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
    ]);
    testSupport.hueBridgeStub.setDimmableLight('hue-light-1', true, 50, {
      name: 'Desk Lamp',
    });
    testSupport.hueBridgeStub.setDimmableLight('hue-light-2', false, 40, {
      name: 'Studio Ceiling',
    });
    await testSupport.loadLightControlConfigurationUseCase.execute();

    const turnOnLight2 =
      await testSupport.submitToggleLightCommandUseCase.execute({
        buttonId: ButtonId.create(65),
      });
    await waitForToggleProcessed(testSupport, turnOnLight2.commandId.value);
    expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
      'hue-light-2',
    );

    const turnOffLight1 =
      await testSupport.submitToggleLightCommandUseCase.execute({
        buttonId: ButtonId.create(64),
      });
    await waitForToggleProcessed(testSupport, turnOffLight1.commandId.value);
    expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
      false,
    );
    expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
      'hue-light-2',
    );

    testSupport.hueBridgeStub.setDimmableLight('hue-light-1', true, 50, {
      name: 'Desk Lamp',
    });
    const periodicResult = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );

    expect(periodicResult.activeLightId?.value).toBe('hue-light-1');
    expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
      'hue-light-1',
    );
  });

  it('deterministically selects the transitioning Hue Light with the lowest active Button Identifier while ignoring mappings superseded by Intensity Button Mapping (EARS 6.4)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: false },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: false },
      { id: 'hue-light-3', name: 'Accent Strip', isOn: false },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 36, name: 'Desk Lamp' },
      { commandId: 70, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
      { commandId: 68, name: 'Accent Strip' },
    ]);
    testSupport.hueBridgeStub.setLight('hue-light-1', false, 'Desk Lamp');
    testSupport.hueBridgeStub.setLight('hue-light-2', false, 'Studio Ceiling');
    testSupport.hueBridgeStub.setLight('hue-light-3', false, 'Accent Strip');
    await testSupport.loadLightControlConfigurationUseCase.execute();

    await testSupport.synchronizeMappedLightStatesUseCase.execute({
      phase: LightStateSynchronizationPhase.INITIAL,
    });
    testSupport.clearSynchronizedEvents();

    testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
    testSupport.hueBridgeStub.setLight('hue-light-2', true, 'Studio Ceiling');
    testSupport.hueBridgeStub.setLight('hue-light-3', true, 'Accent Strip');

    const result = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );

    expect(result.activeLightId?.value).toBe('hue-light-2');
    expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
      'hue-light-2',
    );
    expect(summarizeObservations(result.synchronizedObservations)).toEqual([
      { buttonId: 65, lightId: 'hue-light-2', lightState: 'ON' },
      { buttonId: 68, lightId: 'hue-light-3', lightState: 'ON' },
      { buttonId: 70, lightId: 'hue-light-1', lightState: 'ON' },
    ]);

    await waitForSynchronizedEventCount(testSupport, 1);
    expect(
      testSupport.synchronizedEvents[0].observations.map(
        (o) => o.buttonId.value,
      ),
    ).toEqual([65, 68, 70]);
  });

  it('leaves tracked Active Light unchanged on unknown prior state, unchanged state, external ON to OFF, or failed query while still recording observed last-known states (EARS 6.5)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: false },
      { id: 'hue-light-3', name: 'Accent Strip', isOn: false },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
      { commandId: 66, name: 'Accent Strip' },
    ]);
    testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
    testSupport.hueBridgeStub.setLight('hue-light-2', false, 'Studio Ceiling');
    testSupport.hueBridgeStub.setLight('hue-light-3', false, 'Accent Strip');
    await testSupport.loadLightControlConfigurationUseCase.execute();

    // No prior last-known state + omitted hue-light-3 in bulk /light must NOT select an Active Light.
    testSupport.hueBridgeStub.omitLightFromBulkGet('hue-light-3');
    const firstPeriodic = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(firstPeriodic.activeLightId).toBeUndefined();
    expect(firstPeriodic.failedLightIds.map((id) => id.value)).toEqual([
      'hue-light-3',
    ]);

    // Restore bulk entries; external OFF -> ON promotes hue-light-2; hue-light-3 baseline becomes OFF without promoting.
    testSupport.hueBridgeStub.clearLights();
    testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
    testSupport.hueBridgeStub.setLight('hue-light-2', true, 'Studio Ceiling');
    testSupport.hueBridgeStub.setLight('hue-light-3', false, 'Accent Strip');
    const promoted = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(promoted.activeLightId?.value).toBe('hue-light-2');
    const selectedSnapshot = await testSupport.getActiveLightSnapshot();
    expect(selectedSnapshot.lightId).toBe('hue-light-2');

    // Unchanged states (ON->ON, ON->ON, OFF->OFF) leave Active Light and selectedAt unchanged.
    const unchanged = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(unchanged.activeLightId?.value).toBe('hue-light-2');
    expect(
      (await testSupport.getActiveLightSnapshot()).selectedAt?.getTime(),
    ).toBe(selectedSnapshot.selectedAt?.getTime());

    // External ON -> OFF on hue-light-1 & hue-light-2 + failed query on hue-light-3 preserve Active Light.
    testSupport.hueBridgeStub.setLight('hue-light-1', false, 'Desk Lamp');
    testSupport.hueBridgeStub.setLight('hue-light-2', false, 'Studio Ceiling');
    testSupport.hueBridgeStub.corruptLightInBulkGet('hue-light-3');
    const turnedOff = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(turnedOff.activeLightId?.value).toBe('hue-light-2');
    expect(
      (await testSupport.getActiveLightSnapshot()).selectedAt?.getTime(),
    ).toBe(selectedSnapshot.selectedAt?.getTime());

    // Proves hue-light-1's last-known state was updated to OFF during the ON -> OFF cycle.
    testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
    const repromoted = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(repromoted.activeLightId?.value).toBe('hue-light-1');
  });

  it('omits stale pre-toggle observations from Active Light, last-known state, and published events when a Toggle Light Command completes during an in-flight periodic sync GET (EARS 6.4, 6.5)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      {
        id: 'hue-light-1',
        name: 'Desk Lamp',
        isOn: false,
        dimming: { brightness: 70 },
      },
      {
        id: 'hue-light-2',
        name: 'Studio Ceiling',
        isOn: false,
        dimming: { brightness: 40 },
      },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
    ]);
    testSupport.hueBridgeStub.setDimmableLight('hue-light-1', false, 70, {
      name: 'Desk Lamp',
    });
    testSupport.hueBridgeStub.setDimmableLight('hue-light-2', false, 40, {
      name: 'Studio Ceiling',
    });
    await testSupport.loadLightControlConfigurationUseCase.execute();

    await testSupport.synchronizeMappedLightStatesUseCase.execute({
      phase: LightStateSynchronizationPhase.INITIAL,
    });
    await waitForSynchronizedEventCount(testSupport, 1);
    testSupport.clearSynchronizedEvents();

    // Externally turn hue-light-1 ON, then hold periodic sync's bulk GET after it captures ON.
    testSupport.hueBridgeStub.setDimmableLight('hue-light-1', true, 70, {
      name: 'Desk Lamp',
    });
    const syncGetGate = testSupport.hueBridgeStub.holdNextLightsBulkGet();
    const syncPromise =
      testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      });

    try {
      const raceOutcome = await Promise.race([
        syncGetGate.arrived.then(() => 'ARRIVED' as const),
        syncPromise,
      ]);
      expect(raceOutcome).toBe('ARRIVED');

      // Concurrent Toggle Light Command turns hue-light-1 ON -> OFF before sync's GET returns.
      const toggleAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForToggleProcessed(testSupport, toggleAccepted.commandId.value);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
    } finally {
      syncGetGate.release();
    }

    const syncResult = expectCompleted(await syncPromise);
    expect(syncResult.activeLightId).toBeUndefined();
    expect((await testSupport.getActiveLightSnapshot()).lightId).toBeUndefined();
    expect(summarizeObservations(syncResult.synchronizedObservations)).toEqual([
      { buttonId: 65, lightId: 'hue-light-2', lightState: 'OFF' },
    ]);

    await waitForSynchronizedEventCount(testSupport, 1);
    expect(
      summarizeObservations(testSupport.synchronizedEvents[0].observations),
    ).toEqual([{ buttonId: 65, lightId: 'hue-light-2', lightState: 'OFF' }]);

    // Proves last-known state for hue-light-1 stayed OFF (did not regress to stale ON).
    testSupport.hueBridgeStub.setDimmableLight('hue-light-1', true, 70, {
      name: 'Desk Lamp',
    });
    const followUp = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(followUp.activeLightId?.value).toBe('hue-light-1');
  });

  it('publishes no MappedLightStatesSynchronizedEvent when all observations in a cycle are stale due to a concurrent Toggle Light Command (EARS 6.4, 6.5)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: false },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
    ]);
    testSupport.hueBridgeStub.setLight('hue-light-1', false, 'Desk Lamp');
    await testSupport.loadLightControlConfigurationUseCase.execute();

    await testSupport.synchronizeMappedLightStatesUseCase.execute({
      phase: LightStateSynchronizationPhase.INITIAL,
    });
    await waitForSynchronizedEventCount(testSupport, 1);
    testSupport.clearSynchronizedEvents();

    testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
    const syncGetGate = testSupport.hueBridgeStub.holdNextLightsBulkGet();
    const syncPromise =
      testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      });

    try {
      const raceOutcome = await Promise.race([
        syncGetGate.arrived.then(() => 'ARRIVED' as const),
        syncPromise,
      ]);
      expect(raceOutcome).toBe('ARRIVED');

      const toggleAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForToggleProcessed(testSupport, toggleAccepted.commandId.value);
    } finally {
      syncGetGate.release();
    }

    const staleOnlyResult = expectCompleted(await syncPromise);
    expect(staleOnlyResult.synchronizedObservations).toEqual([]);
    expect(staleOnlyResult.activeLightId).toBeUndefined();

    // Sentinel clean sync drains the async bus without fixed sleeps to verify no stale event fired.
    await testSupport.synchronizeMappedLightStatesUseCase.execute({
      phase: LightStateSynchronizationPhase.PERIODIC,
    });
    await waitForSynchronizedEventCount(testSupport, 1);
    expect(testSupport.synchronizedEvents).toHaveLength(1);
    expect(
      summarizeObservations(testSupport.synchronizedEvents[0].observations),
    ).toEqual([{ buttonId: 64, lightId: 'hue-light-1', lightState: 'OFF' }]);
  });

  it('skips overlapping synchronization cycles with SKIPPED_IN_PROGRESS and zero duplicate Hue Bridge queries, then resumes normally after completion (EARS 6.4, 6.5)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: false },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
    ]);
    testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
    testSupport.hueBridgeStub.setLight('hue-light-2', false, 'Studio Ceiling');
    await testSupport.loadLightControlConfigurationUseCase.execute();

    const gate = testSupport.hueBridgeStub.holdNextLightsBulkGet();
    const firstSyncPromise =
      testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      });

    let overlappingResult: SynchronizeMappedLightStatesResult;
    try {
      const raceOutcome = await Promise.race([
        gate.arrived.then(() => 'ARRIVED' as const),
        firstSyncPromise,
      ]);
      expect(raceOutcome).toBe('ARRIVED');

      overlappingResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(
        testSupport.hueBridgeStub.getZigbeeConnectivityCalls(),
      ).toHaveLength(1);
      expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toHaveLength(0);
    } finally {
      gate.release();
    }

    expect(overlappingResult).toEqual({
      outcome: 'SKIPPED_IN_PROGRESS',
      phase: LightStateSynchronizationPhase.PERIODIC,
    });

    const firstResult = expectCompleted(await firstSyncPromise);
    expect(firstResult.synchronizedObservations).toHaveLength(2);
    expect(testSupport.hueBridgeStub.getZigbeeConnectivityCalls()).toHaveLength(
      1,
    );
    expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toHaveLength(1);
    expect(
      testSupport.hueBridgeStub.getCallsForLight('hue-light-1'),
    ).toHaveLength(0);
    expect(
      testSupport.hueBridgeStub.getCallsForLight('hue-light-2'),
    ).toHaveLength(0);

    const subsequentResult = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(subsequentResult.synchronizedObservations).toHaveLength(2);
  });

  it('short-circuits with zero Hue Bridge queries and zero published events when there are no active Button Mappings (EARS 6.5)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
    ]);
    await testSupport.writeButtonMappingsFixture([]);
    testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
    await testSupport.loadLightControlConfigurationUseCase.execute();

    const result = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      }),
    );

    expect(result.synchronizedObservations).toEqual([]);
    expect(result.failedLightIds).toEqual([]);
    expect(result.activeLightId).toBeUndefined();
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);

    // Load a real mapping and run a sentinel sync to drain the bus and prove zero empty-cycle events fired.
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
    ]);
    await testSupport.loadLightControlConfigurationUseCase.execute();
    await testSupport.synchronizeMappedLightStatesUseCase.execute({
      phase: LightStateSynchronizationPhase.PERIODIC,
    });
    await waitForSynchronizedEventCount(testSupport, 1);
    expect(testSupport.synchronizedEvents).toHaveLength(1);
    expect(testSupport.synchronizedEvents[0].phase).toBe(
      LightStateSynchronizationPhase.PERIODIC,
    );
  });

  it('isolates omitted and malformed per-light entries in bulk GET /clip/v2/resource/light from remaining mapped lights and published events without per-light fallback calls (EARS 4.7, 6.4, 6.5, 6.6)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
      { id: 'hue-light-2', name: 'Broken Light', isOn: true },
      { id: 'hue-light-3', name: 'Studio Ceiling', isOn: false },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 70, name: 'Desk Lamp' },
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Broken Light' },
      { commandId: 68, name: 'Studio Ceiling' },
    ]);
    testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
    testSupport.hueBridgeStub.setLight('hue-light-2', true, 'Broken Light');
    testSupport.hueBridgeStub.setLight('hue-light-3', false, 'Studio Ceiling');
    await testSupport.loadLightControlConfigurationUseCase.execute();

    testSupport.hueBridgeStub.omitLightFromBulkGet('hue-light-2');

    const partialResult = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      }),
    );

    expect(testSupport.hueBridgeStub.getZigbeeConnectivityCalls()).toHaveLength(
      1,
    );
    expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toHaveLength(1);
    expect(
      testSupport.hueBridgeStub
        .getRecordedCalls()
        .filter((call) => call.lightId !== undefined),
    ).toEqual([]);
    expect(partialResult.failedLightIds.map((id) => id.value)).toEqual([
      'hue-light-2',
    ]);
    expect(
      summarizeObservations(partialResult.synchronizedObservations),
    ).toEqual([
      { buttonId: 64, lightId: 'hue-light-1', lightState: 'ON' },
      { buttonId: 68, lightId: 'hue-light-3', lightState: 'OFF' },
      { buttonId: 70, lightId: 'hue-light-1', lightState: 'ON' },
    ]);

    await waitForSynchronizedEventCount(testSupport, 1);
    expect(
      summarizeObservations(testSupport.synchronizedEvents[0].observations),
    ).toEqual([
      { buttonId: 64, lightId: 'hue-light-1', lightState: 'ON' },
      { buttonId: 68, lightId: 'hue-light-3', lightState: 'OFF' },
      { buttonId: 70, lightId: 'hue-light-1', lightState: 'ON' },
    ]);

    // Corrupting hue-light-3 in bulk /light isolates both omitted hue-light-2 and malformed hue-light-3 while hue-light-1 still synchronizes.
    testSupport.clearSynchronizedEvents();
    testSupport.hueBridgeStub.corruptLightInBulkGet('hue-light-3');
    const corruptedResult = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(corruptedResult.failedLightIds.map((id) => id.value)).toEqual([
      'hue-light-2',
      'hue-light-3',
    ]);
    expect(
      summarizeObservations(corruptedResult.synchronizedObservations),
    ).toEqual([
      { buttonId: 64, lightId: 'hue-light-1', lightState: 'ON' },
      { buttonId: 70, lightId: 'hue-light-1', lightState: 'ON' },
    ]);
    await waitForSynchronizedEventCount(testSupport, 1);
    expect(
      summarizeObservations(testSupport.synchronizedEvents[0].observations),
    ).toEqual([
      { buttonId: 64, lightId: 'hue-light-1', lightState: 'ON' },
      { buttonId: 70, lightId: 'hue-light-1', lightState: 'ON' },
    ]);
  });

  const bulkLightsFailureCases: ReadonlyArray<{
    readonly label: string;
    readonly failure: HueStubFailureMode;
  }> = [
    { label: 'HTTP 500 error', failure: { kind: 'HTTP_STATUS', statusCode: 500 } },
    { label: 'connection error', failure: { kind: 'CONNECTION_ERROR' } },
    { label: 'invalid JSON body', failure: { kind: 'MALFORMED_BODY', body: '{bad-json' } },
    {
      label: 'malformed JSON object ({ unexpected: true })',
      failure: { kind: 'MALFORMED_BODY', body: JSON.stringify({ unexpected: true }) },
    },
  ];

  it.each(bulkLightsFailureCases)(
    'fails all requested mapped lights without per-light fallback calls or published events when bulk GET /clip/v2/resource/light fails with $label (EARS 4.7, 6.5)',
    async ({ failure }) => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
        { id: 'hue-light-2', name: 'Studio Ceiling', isOn: false },
      ]);
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 65, name: 'Studio Ceiling' },
      ]);
      testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
      testSupport.hueBridgeStub.setLight('hue-light-2', false, 'Studio Ceiling');
      await testSupport.loadLightControlConfigurationUseCase.execute();

      testSupport.hueBridgeStub.failNextLightsBulkGet(failure);
      const failed = expectCompleted(
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        }),
      );
      expect(failed.synchronizedObservations).toEqual([]);
      expect(failed.failedLightIds.map((id) => id.value)).toEqual([
        'hue-light-1',
        'hue-light-2',
      ]);
      expect(failed.activeLightId).toBeUndefined();
      expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toHaveLength(1);
      expect(
        testSupport.hueBridgeStub
          .getRecordedCalls()
          .filter((call) => call.lightId !== undefined),
      ).toEqual([]);

      // Sentinel sync drains the bus to confirm no event fired for the failed cycle.
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      });
      await waitForSynchronizedEventCount(testSupport, 1);
      expect(testSupport.synchronizedEvents).toHaveLength(1);
      expect(testSupport.synchronizedEvents[0].observations).toHaveLength(2);
    },
  );

  it('issues exactly 2 bulk GET calls (/zigbee_connectivity + /light) and 0 per-light GET calls per sync cycle, and zero bulk calls on empty mappings, toggle, or intensity commands (EARS 4.2, 6.5, 6.6)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      {
        id: 'hue-light-1',
        name: 'Desk Lamp',
        isOn: false,
        dimming: { brightness: 50 },
      },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: true },
    ]);
    await testSupport.writeButtonMappingsFixture([]);
    testSupport.hueBridgeStub.setDimmableLight('hue-light-1', false, 50, {
      name: 'Desk Lamp',
    });
    testSupport.hueBridgeStub.setLight('hue-light-2', true, 'Studio Ceiling');
    await testSupport.loadLightControlConfigurationUseCase.execute();

    // Empty mappings -> zero /zigbee_connectivity calls
    await testSupport.synchronizeMappedLightStatesUseCase.execute({
      phase: LightStateSynchronizationPhase.INITIAL,
    });
    expect(testSupport.hueBridgeStub.getZigbeeConnectivityCalls()).toEqual([]);

    // Active mappings (including duplicate button mapping) -> single bulk /zigbee_connectivity call per cycle
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
      { commandId: 66, name: 'Desk Lamp' },
    ]);
    await testSupport.loadLightControlConfigurationUseCase.execute();

    const syncResult = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      }),
    );
    expect(syncResult.failedLightIds).toEqual([]);
    const connectivityCalls =
      testSupport.hueBridgeStub.getZigbeeConnectivityCalls();
    expect(connectivityCalls).toHaveLength(1);
    expect(connectivityCalls[0]).toMatchObject({
      method: 'GET',
      path: '/clip/v2/resource/zigbee_connectivity',
      lightId: undefined,
      applicationKey: testSupport.hueApplicationKey,
      statusCode: 200,
    });
    const bulkLightCalls = testSupport.hueBridgeStub.getLightsBulkCalls();
    expect(bulkLightCalls).toHaveLength(1);
    expect(bulkLightCalls[0]).toMatchObject({
      method: 'GET',
      path: '/clip/v2/resource/light',
      lightId: undefined,
      applicationKey: testSupport.hueApplicationKey,
      statusCode: 200,
    });
    expect(testSupport.hueBridgeStub.getRecordedCalls()).toHaveLength(2);
    expect(testSupport.hueBridgeStub.getCallsForLight('hue-light-1')).toEqual(
      [],
    );
    expect(testSupport.hueBridgeStub.getCallsForLight('hue-light-2')).toEqual(
      [],
    );

    // Toggle command -> zero bulk calls
    testSupport.hueBridgeStub.clearRecordedCalls();
    const toggled = await testSupport.submitToggleLightCommandUseCase.execute({
      buttonId: ButtonId.create(64),
    });
    await waitForToggleProcessed(testSupport, toggled.commandId.value);
    expect(testSupport.hueBridgeStub.getZigbeeConnectivityCalls()).toEqual([]);
    expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toEqual([]);

    // Intensity adjustment command -> zero bulk calls
    testSupport.hueBridgeStub.clearRecordedCalls();
    const adjusted =
      await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
        direction: IntensityDirection.INCREASE,
      });
    await waitForIntensityProcessed(testSupport, adjusted.commandId.value);
    expect(testSupport.hueBridgeStub.getZigbeeConnectivityCalls()).toEqual([]);
    expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toEqual([]);
  });

  it('resolves unreachable statuses (connectivity_issue, disconnected, unidirectional_incoming) with on: true to Observed Light State OFF while connected lights reflect reported on.on (EARS 6.6)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Lamp Issue', isOn: true },
      { id: 'hue-light-2', name: 'Lamp Disconnected', isOn: true },
      { id: 'hue-light-3', name: 'Lamp Unidirectional', isOn: true },
      { id: 'hue-light-4', name: 'Lamp Connected On', isOn: true },
      { id: 'hue-light-5', name: 'Lamp Connected Off', isOn: false },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Lamp Issue' },
      { commandId: 65, name: 'Lamp Disconnected' },
      { commandId: 66, name: 'Lamp Unidirectional' },
      { commandId: 67, name: 'Lamp Connected On' },
      { commandId: 68, name: 'Lamp Connected Off' },
    ]);
    testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Lamp Issue');
    testSupport.hueBridgeStub.setLight(
      'hue-light-2',
      true,
      'Lamp Disconnected',
    );
    testSupport.hueBridgeStub.setLight(
      'hue-light-3',
      true,
      'Lamp Unidirectional',
    );
    testSupport.hueBridgeStub.setLight(
      'hue-light-4',
      true,
      'Lamp Connected On',
    );
    testSupport.hueBridgeStub.setLight(
      'hue-light-5',
      false,
      'Lamp Connected Off',
    );
    testSupport.hueBridgeStub.setLightReachability(
      'hue-light-1',
      'connectivity_issue',
    );
    testSupport.hueBridgeStub.setLightReachability(
      'hue-light-2',
      'disconnected',
    );
    testSupport.hueBridgeStub.setLightReachability(
      'hue-light-3',
      'unidirectional_incoming',
    );
    await testSupport.loadLightControlConfigurationUseCase.execute();
    testSupport.clearRecordedWarnings();

    const result = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      }),
    );

    const expectedObservations: ReadonlyArray<ObservationSummary> = [
      { buttonId: 64, lightId: 'hue-light-1', lightState: 'OFF' },
      { buttonId: 65, lightId: 'hue-light-2', lightState: 'OFF' },
      { buttonId: 66, lightId: 'hue-light-3', lightState: 'OFF' },
      { buttonId: 67, lightId: 'hue-light-4', lightState: 'ON' },
      { buttonId: 68, lightId: 'hue-light-5', lightState: 'OFF' },
    ];
    expect(result.activeLightId).toBeUndefined();
    expect(result.failedLightIds).toEqual([]);
    expect(summarizeObservations(result.synchronizedObservations)).toEqual(
      expectedObservations,
    );
    expect(testSupport.hueBridgeStub.getZigbeeConnectivityCalls()).toHaveLength(
      1,
    );
    expect(testSupport.recordedWarnings).toEqual([]);

    await waitForSynchronizedEventCount(testSupport, 1);
    expect(
      summarizeObservations(testSupport.synchronizedEvents[0].observations),
    ).toEqual(expectedObservations);
  });

  it('treats becoming unreachable from ON as ON to OFF without changing Active Light, promotes reconnecting lights on PERIODIC with lowest active ButtonId tie-breaking, and keeps INITIAL baseline-only (EARS 6.4, 6.5, 6.6)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: true },
      { id: 'hue-light-3', name: 'Accent Lamp', isOn: false },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 68, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
      { commandId: 64, name: 'Accent Lamp' },
    ]);
    testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
    testSupport.hueBridgeStub.setLight('hue-light-2', true, 'Studio Ceiling');
    testSupport.hueBridgeStub.setLight('hue-light-3', false, 'Accent Lamp');
    await testSupport.loadLightControlConfigurationUseCase.execute();

    // INITIAL with connected + on: true establishes baseline only (no Active Light selected).
    const initial = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      }),
    );
    expect(initial.activeLightId).toBeUndefined();
    expect(summarizeObservations(initial.synchronizedObservations)).toEqual([
      { buttonId: 64, lightId: 'hue-light-3', lightState: 'OFF' },
      { buttonId: 65, lightId: 'hue-light-2', lightState: 'ON' },
      { buttonId: 68, lightId: 'hue-light-1', lightState: 'ON' },
    ]);

    // Select hue-light-3 as Active Light via OFF -> ON toggle.
    const turnedOn = await testSupport.submitToggleLightCommandUseCase.execute({
      buttonId: ButtonId.create(64),
    });
    await waitForToggleProcessed(testSupport, turnedOn.commandId.value);
    const selectedSnapshot = await testSupport.getActiveLightSnapshot();
    expect(selectedSnapshot.lightId).toBe('hue-light-3');

    // Becoming unreachable from last known ON is treated as ON -> OFF without changing Active Light.
    testSupport.hueBridgeStub.setLightReachability(
      'hue-light-1',
      'disconnected',
    );
    testSupport.hueBridgeStub.setLightReachability(
      'hue-light-2',
      'connectivity_issue',
    );
    const unreachableSync = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(
      summarizeObservations(unreachableSync.synchronizedObservations),
    ).toEqual([
      { buttonId: 64, lightId: 'hue-light-3', lightState: 'ON' },
      { buttonId: 65, lightId: 'hue-light-2', lightState: 'OFF' },
      { buttonId: 68, lightId: 'hue-light-1', lightState: 'OFF' },
    ]);
    expect(unreachableSync.activeLightId?.value).toBe('hue-light-3');
    expect(
      (await testSupport.getActiveLightSnapshot()).selectedAt?.getTime(),
    ).toBe(selectedSnapshot.selectedAt?.getTime());

    // Reconnecting as connected + on: true on PERIODIC triggers OFF -> ON promotion with lowest ButtonId (65 < 68).
    testSupport.hueBridgeStub.setLightReachability('hue-light-1', 'connected');
    testSupport.hueBridgeStub.setLightReachability('hue-light-2', 'connected');
    const reconnectedPeriodic = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(
      summarizeObservations(reconnectedPeriodic.synchronizedObservations),
    ).toEqual([
      { buttonId: 64, lightId: 'hue-light-3', lightState: 'ON' },
      { buttonId: 65, lightId: 'hue-light-2', lightState: 'ON' },
      { buttonId: 68, lightId: 'hue-light-1', lightState: 'ON' },
    ]);
    expect(reconnectedPeriodic.activeLightId?.value).toBe('hue-light-2');
    expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
      'hue-light-2',
    );

    // Reconnecting on INITIAL establishes baseline only without changing Active Light.
    testSupport.hueBridgeStub.setLightReachability(
      'hue-light-1',
      'disconnected',
    );
    await testSupport.synchronizeMappedLightStatesUseCase.execute({
      phase: LightStateSynchronizationPhase.PERIODIC,
    });
    testSupport.hueBridgeStub.setLightReachability('hue-light-1', 'connected');
    const reconnectedInitial = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      }),
    );
    expect(reconnectedInitial.activeLightId?.value).toBe('hue-light-2');
    expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
      'hue-light-2',
    );
  });

  const bulkConnectivityFailureCases: ReadonlyArray<{
    readonly label: string;
    readonly failure: HueStubFailureMode;
  }> = [
    {
      label: 'HTTP 500 error',
      failure: { kind: 'HTTP_STATUS', statusCode: 500 },
    },
    {
      label: 'network socket close',
      failure: { kind: 'CONNECTION_ERROR' },
    },
    {
      label: 'malformed JSON payload ({ unexpected: true })',
      failure: {
        kind: 'MALFORMED_BODY',
        body: JSON.stringify({ unexpected: true }),
      },
    },
  ];

  it.each(bulkConnectivityFailureCases)(
    'logs exactly one warning per cycle and falls back to reported on.on while isolating omitted per-light bulk entries when bulk /zigbee_connectivity fails with $label (EARS 4.7, 6.5, 6.6)',
    async ({ failure }) => {
      const testSupport = requireSupport();
      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
        { id: 'hue-light-2', name: 'Studio Ceiling', isOn: false },
        { id: 'hue-light-3', name: 'Broken Light', isOn: true },
      ]);
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 65, name: 'Studio Ceiling' },
        { commandId: 66, name: 'Broken Light' },
      ]);
      testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
      testSupport.hueBridgeStub.setLight(
        'hue-light-2',
        false,
        'Studio Ceiling',
      );
      testSupport.hueBridgeStub.setLight('hue-light-3', true, 'Broken Light');
      await testSupport.loadLightControlConfigurationUseCase.execute();

      testSupport.clearRecordedWarnings();
      testSupport.hueBridgeStub.failNextZigbeeConnectivityGet(failure);
      testSupport.hueBridgeStub.omitLightFromBulkGet('hue-light-3');

      const result = expectCompleted(
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        }),
      );

      expect(
        testSupport.hueBridgeStub.getZigbeeConnectivityCalls(),
      ).toHaveLength(1);
      expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toHaveLength(1);
      expect(
        testSupport.hueBridgeStub.getCallsForLight('hue-light-3'),
      ).toHaveLength(0);
      expect(testSupport.recordedWarnings).toHaveLength(1);
      expect(result.failedLightIds.map((id) => id.value)).toEqual([
        'hue-light-3',
      ]);
      expect(summarizeObservations(result.synchronizedObservations)).toEqual([
        { buttonId: 64, lightId: 'hue-light-1', lightState: 'ON' },
        { buttonId: 65, lightId: 'hue-light-2', lightState: 'OFF' },
      ]);

      await waitForSynchronizedEventCount(testSupport, 1);
      expect(
        summarizeObservations(testSupport.synchronizedEvents[0].observations),
      ).toEqual([
        { buttonId: 64, lightId: 'hue-light-1', lightState: 'ON' },
        { buttonId: 65, lightId: 'hue-light-2', lightState: 'OFF' },
      ]);
    },
  );

  it('logs a per-light warning and falls back to reported on.on when reachability is omitted (MISSING_CONNECTIVITY_RECORD or MISSING_OWNER) while applying UNREACHABLE to OFF for remaining lights (EARS 6.5, 6.6)', async () => {
    const testSupport = requireSupport();
    await testSupport.writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Missing Record Lamp', isOn: true },
      { id: 'hue-light-2', name: 'Missing Owner Lamp', isOn: true },
      { id: 'hue-light-3', name: 'Disconnected Lamp', isOn: true },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Missing Record Lamp' },
      { commandId: 65, name: 'Missing Owner Lamp' },
      { commandId: 66, name: 'Disconnected Lamp' },
    ]);
    testSupport.hueBridgeStub.setLight(
      'hue-light-1',
      true,
      'Missing Record Lamp',
    );
    testSupport.hueBridgeStub.setLight(
      'hue-light-2',
      true,
      'Missing Owner Lamp',
    );
    testSupport.hueBridgeStub.setLight(
      'hue-light-3',
      true,
      'Disconnected Lamp',
    );
    testSupport.hueBridgeStub.omitLightReachability(
      'hue-light-1',
      'MISSING_CONNECTIVITY_RECORD',
    );
    testSupport.hueBridgeStub.omitLightReachability(
      'hue-light-2',
      'MISSING_OWNER',
    );
    testSupport.hueBridgeStub.setLightReachability(
      'hue-light-3',
      'disconnected',
    );
    await testSupport.loadLightControlConfigurationUseCase.execute();
    testSupport.clearRecordedWarnings();

    const firstResult = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      }),
    );

    expect(testSupport.hueBridgeStub.getZigbeeConnectivityCalls()).toHaveLength(
      1,
    );
    expect(firstResult.failedLightIds).toEqual([]);
    expect(summarizeObservations(firstResult.synchronizedObservations)).toEqual(
      [
        { buttonId: 64, lightId: 'hue-light-1', lightState: 'ON' },
        { buttonId: 65, lightId: 'hue-light-2', lightState: 'ON' },
        { buttonId: 66, lightId: 'hue-light-3', lightState: 'OFF' },
      ],
    );
    expect(testSupport.recordedWarnings).toHaveLength(2);
    expect(
      testSupport.recordedWarnings.some((w) => w.includes('hue-light-1')),
    ).toBe(true);
    expect(
      testSupport.recordedWarnings.some((w) => w.includes('hue-light-2')),
    ).toBe(true);
    expect(
      testSupport.recordedWarnings.some((w) => w.includes('hue-light-3')),
    ).toBe(false);

    // Confirm fallback also reflects reported on.on === false when reachability is omitted.
    testSupport.hueBridgeStub.setLight(
      'hue-light-1',
      false,
      'Missing Record Lamp',
    );
    testSupport.clearRecordedWarnings();
    const secondResult = expectCompleted(
      await testSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.PERIODIC,
      }),
    );
    expect(
      summarizeObservations(secondResult.synchronizedObservations),
    ).toEqual([
      { buttonId: 64, lightId: 'hue-light-1', lightState: 'OFF' },
      { buttonId: 65, lightId: 'hue-light-2', lightState: 'ON' },
      { buttonId: 66, lightId: 'hue-light-3', lightState: 'OFF' },
    ]);
    expect(testSupport.recordedWarnings).toHaveLength(2);
  });

  it('enforces timeoutMs cleanly without hanging when Hue Bridge bulk sync exceeds timeout and recovers afterward (EARS 4.7, 6.5)', async () => {
    const timedHarness = await LightControlTestHarness.create({
      timeoutMs: 120,
    });
    try {
      await timedHarness.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
        { id: 'hue-light-2', name: 'Studio Ceiling', isOn: false },
      ]);
      await timedHarness.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 65, name: 'Studio Ceiling' },
      ]);
      timedHarness.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
      timedHarness.hueBridgeStub.setLight('hue-light-2', false, 'Studio Ceiling');
      await timedHarness.loadLightControlConfigurationUseCase.execute();

      timedHarness.hueBridgeStub.setGetLatencyMs(400);
      const timedOut = expectCompleted(
        await timedHarness.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        }),
      );
      expect(timedOut.synchronizedObservations).toEqual([]);
      expect(timedOut.failedLightIds.map((id) => id.value)).toEqual([
        'hue-light-1',
        'hue-light-2',
      ]);

      timedHarness.hueBridgeStub.setGetLatencyMs(0);
      const recovered = expectCompleted(
        await timedHarness.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        }),
      );
      expect(recovered.failedLightIds).toEqual([]);
      expect(timedHarness.hueBridgeStub.getLightsBulkCalls()).toHaveLength(1);
    } finally {
      await timedHarness.dispose();
    }
  });

  it('succeeds against self-signed HTTPS when allowInsecureTls is true and rejects cleanly when allowInsecureTls is false (EARS 4.2, 4.7, 6.5)', async () => {
    const insecureHarness = await LightControlTestHarness.create({
      useSelfSignedHttps: true,
      allowInsecureTls: true,
    });
    try {
      await insecureHarness.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
      ]);
      await insecureHarness.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
      ]);
      insecureHarness.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
      await insecureHarness.loadLightControlConfigurationUseCase.execute();

      const synced = expectCompleted(
        await insecureHarness.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        }),
      );
      expect(synced.failedLightIds).toEqual([]);
      expect(summarizeObservations(synced.synchronizedObservations)).toEqual([
        { buttonId: 64, lightId: 'hue-light-1', lightState: 'ON' },
      ]);
      expect(insecureHarness.hueBridgeStub.getLightsBulkCalls()).toHaveLength(1);

      const toggled =
        await insecureHarness.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForToggleProcessed(insecureHarness, toggled.commandId.value);
      expect(
        insecureHarness.hueBridgeStub.getLightOnState('hue-light-1'),
      ).toBe(false);
    } finally {
      await insecureHarness.dispose();
    }

    const strictHarness = await LightControlTestHarness.create({
      useSelfSignedHttps: true,
      allowInsecureTls: false,
    });
    try {
      await strictHarness.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
      ]);
      await strictHarness.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
      ]);
      strictHarness.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
      await strictHarness.loadLightControlConfigurationUseCase.execute();

      const rejected = expectCompleted(
        await strictHarness.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        }),
      );
      expect(rejected.synchronizedObservations).toEqual([]);
      expect(rejected.failedLightIds.map((id) => id.value)).toEqual([
        'hue-light-1',
      ]);
      expect(strictHarness.hueBridgeStub.getLightsBulkCalls()).toEqual([]);
    } finally {
      await strictHarness.dispose();
    }
  });
});
