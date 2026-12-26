import { MidiPanelFeedbackTestHarness } from '../../../support/wiring';

describe('GetPanelLedConfigurationUseCase (Inbound Port)', () => {
  let support: MidiPanelFeedbackTestHarness | undefined;

  const requireSupport = (): MidiPanelFeedbackTestHarness => {
    if (!support) {
      throw new Error('MidiPanelFeedbackTestHarness was not initialized');
    }
    return support;
  };

  beforeEach(async () => {
    support = await MidiPanelFeedbackTestHarness.create();
  });

  afterEach(async () => {
    if (support) {
      await support.dispose();
      support = undefined;
    }
  });

  it('returns the default 5-field Panel LED Configuration snapshot before startup loading runs (EARS 1.7, 4.1)', async () => {
    const testSupport = requireSupport();

    const configuration =
      await testSupport.getPanelLedConfigurationUseCase.execute();

    expect(configuration.ledOnVelocity.value).toBe(127);
    expect(configuration.ledOffVelocity.value).toBe(0);
    expect(configuration.targetOutputDeviceFilter).toBeUndefined();
    expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(250);
    expect(configuration.lightStateSynchronizationInterval.seconds).toBe(10);
    expect(configuration.lightStateSynchronizationInterval.milliseconds).toBe(
      10_000,
    );
  });

  it('returns the persisted 5-field snapshot after startup loading with a custom positive synchronization interval without re-reading changed overrides (EARS 1.7, 4.1)', async () => {
    const testSupport = requireSupport();
    testSupport.setPanelLedConfigOverrides({
      readLedOnVelocity: () => '88',
      readLedOffVelocity: () => '12',
      readTargetOutputDeviceFilter: () => 'Launchpad Mini',
      readSelfEchoSuppressionMs: () => '400',
      readLightStateSyncIntervalSeconds: () => '15',
    });

    await testSupport.loadPanelLedConfigurationUseCase.execute();

    testSupport.setPanelLedConfigOverrides({
      readLedOnVelocity: () => '1',
      readLightStateSyncIntervalSeconds: () => '99',
    });

    const configuration =
      await testSupport.getPanelLedConfigurationUseCase.execute();

    expect(configuration.ledOnVelocity.value).toBe(88);
    expect(configuration.ledOffVelocity.value).toBe(12);
    expect(configuration.targetOutputDeviceFilter?.value).toBe(
      'Launchpad Mini',
    );
    expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(400);
    expect(configuration.lightStateSynchronizationInterval.seconds).toBe(15);
    expect(configuration.lightStateSynchronizationInterval.milliseconds).toBe(
      15_000,
    );
  });

  it('returns the persisted 5-field snapshot with Light State Synchronization disabled when configured as 0 seconds (EARS 1.7, 4.3)', async () => {
    const testSupport = requireSupport();
    testSupport.setPanelLedConfigOverrides({
      readLedOnVelocity: () => '100',
      readLedOffVelocity: () => '5',
      readTargetOutputDeviceFilter: () => 'APC Mini',
      readSelfEchoSuppressionMs: () => '150',
      readLightStateSyncIntervalSeconds: () => '0',
    });

    await testSupport.loadPanelLedConfigurationUseCase.execute();

    const configuration =
      await testSupport.getPanelLedConfigurationUseCase.execute();

    expect(configuration.ledOnVelocity.value).toBe(100);
    expect(configuration.ledOffVelocity.value).toBe(5);
    expect(configuration.targetOutputDeviceFilter?.value).toBe('APC Mini');
    expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(150);
    expect(configuration.lightStateSynchronizationInterval.seconds).toBe(0);
    expect(configuration.lightStateSynchronizationInterval.milliseconds).toBe(
      0,
    );
  });

  it('returns the persisted 5-field snapshot after invalid synchronization interval fallback while preserving the other 4 valid settings (EARS 1.8, 4.1)', async () => {
    const testSupport = requireSupport();
    testSupport.setPanelLedConfigOverrides({
      readLedOnVelocity: () => '92',
      readLedOffVelocity: () => '16',
      readTargetOutputDeviceFilter: () => 'Launchpad Pro',
      readSelfEchoSuppressionMs: () => '320',
      readLightStateSyncIntervalSeconds: () => '-5',
    });

    await testSupport.loadPanelLedConfigurationUseCase.execute();

    const configuration =
      await testSupport.getPanelLedConfigurationUseCase.execute();

    expect(configuration.ledOnVelocity.value).toBe(92);
    expect(configuration.ledOffVelocity.value).toBe(16);
    expect(configuration.targetOutputDeviceFilter?.value).toBe('Launchpad Pro');
    expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(320);
    expect(configuration.lightStateSynchronizationInterval.seconds).toBe(10);
    expect(configuration.lightStateSynchronizationInterval.milliseconds).toBe(
      10_000,
    );
  });
});
