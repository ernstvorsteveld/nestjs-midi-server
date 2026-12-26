import {
  MidiPanelFeedbackTestHarness,
  type PanelLedConfigOverrides,
} from '../../../support/wiring';

describe('LoadPanelLedConfigurationUseCase (Inbound Port)', () => {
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

  describe('valid and default Panel LED Configuration loading (EARS 1.1)', () => {
    it('loads default LED On Velocity (127) and LED Off Velocity (0) when both configuration values are omitted (EARS 1.1)', async () => {
      const testSupport = requireSupport();

      const configuration =
        await testSupport.loadPanelLedConfigurationUseCase.execute();

      expect(configuration.ledOnVelocity.value).toBe(127);
      expect(configuration.ledOffVelocity.value).toBe(0);
    });

    it.each([
      {
        label: 'custom mid-range integer values (64 / 12)',
        rawLedOnVelocity: '64',
        rawLedOffVelocity: '12',
        expectedOn: 64,
        expectedOff: 12,
      },
      {
        label: 'trimmed integer strings (" 42 " / " 7 ")',
        rawLedOnVelocity: ' 42 ',
        rawLedOffVelocity: ' 7 ',
        expectedOn: 42,
        expectedOff: 7,
      },
      {
        label: 'standard boundary values (127 / 0)',
        rawLedOnVelocity: '127',
        rawLedOffVelocity: '0',
        expectedOn: 127,
        expectedOff: 0,
      },
      {
        label: 'inverted polarity boundary values (0 / 127)',
        rawLedOnVelocity: '0',
        rawLedOffVelocity: '127',
        expectedOn: 0,
        expectedOff: 127,
      },
      {
        label: 'identical mid-range values (50 / 50)',
        rawLedOnVelocity: '50',
        rawLedOffVelocity: '50',
        expectedOn: 50,
        expectedOff: 50,
      },
    ])(
      'loads valid configured LED On Velocity and LED Off Velocity for $label (EARS 1.1)',
      async ({
        rawLedOnVelocity,
        rawLedOffVelocity,
        expectedOn,
        expectedOff,
      }) => {
        const testSupport = requireSupport();
        testSupport.setPanelLedConfigOverrides({
          readLedOnVelocity: () => rawLedOnVelocity,
          readLedOffVelocity: () => rawLedOffVelocity,
        });

        const configuration =
          await testSupport.loadPanelLedConfigurationUseCase.execute();

        expect(configuration.ledOnVelocity.value).toBe(expectedOn);
        expect(configuration.ledOffVelocity.value).toBe(expectedOff);
      },
    );
  });

  describe('LED On Velocity independent fallback (EARS 1.2)', () => {
    it.each<{
      readonly label: string;
      readonly overrides: PanelLedConfigOverrides;
    }>([
      {
        label: 'omitted LED On Velocity reader',
        overrides: {
          readLedOffVelocity: () => '15',
        },
      },
      {
        label: 'missing LED On Velocity (undefined)',
        overrides: {
          readLedOnVelocity: () => undefined,
          readLedOffVelocity: () => '15',
        },
      },
      {
        label: 'unreadable LED On Velocity (throwing reader)',
        overrides: {
          readLedOnVelocity: () => {
            throw new Error('LED On Velocity configuration is unreadable');
          },
          readLedOffVelocity: () => '15',
        },
      },
      {
        label: 'empty string ("")',
        overrides: {
          readLedOnVelocity: () => '',
          readLedOffVelocity: () => '15',
        },
      },
      {
        label: 'whitespace-only string ("   ")',
        overrides: {
          readLedOnVelocity: () => '   ',
          readLedOffVelocity: () => '15',
        },
      },
      {
        label: 'decimal non-integer ("64.5")',
        overrides: {
          readLedOnVelocity: () => '64.5',
          readLedOffVelocity: () => '15',
        },
      },
      {
        label: 'non-numeric string ("abc")',
        overrides: {
          readLedOnVelocity: () => 'abc',
          readLedOffVelocity: () => '15',
        },
      },
      {
        label: 'hexadecimal string ("0x7f")',
        overrides: {
          readLedOnVelocity: () => '0x7f',
          readLedOffVelocity: () => '15',
        },
      },
      {
        label: 'scientific notation string ("12e1")',
        overrides: {
          readLedOnVelocity: () => '12e1',
          readLedOffVelocity: () => '15',
        },
      },
      {
        label: 'negative out-of-range integer ("-1")',
        overrides: {
          readLedOnVelocity: () => '-1',
          readLedOffVelocity: () => '15',
        },
      },
      {
        label: 'above-127 out-of-range integer ("128")',
        overrides: {
          readLedOnVelocity: () => '128',
          readLedOffVelocity: () => '15',
        },
      },
    ])(
      'falls back to default LED On Velocity of 127 without failing startup or overriding valid LED Off Velocity (15) on $label (EARS 1.2)',
      async ({ overrides }) => {
        const testSupport = requireSupport();
        testSupport.setPanelLedConfigOverrides(overrides);

        const configuration =
          await testSupport.loadPanelLedConfigurationUseCase.execute();

        expect(configuration.ledOnVelocity.value).toBe(127);
        expect(configuration.ledOffVelocity.value).toBe(15);
      },
    );
  });

  describe('LED Off Velocity independent fallback (EARS 1.3)', () => {
    it.each<{
      readonly label: string;
      readonly overrides: PanelLedConfigOverrides;
    }>([
      {
        label: 'omitted LED Off Velocity reader',
        overrides: {
          readLedOnVelocity: () => '90',
        },
      },
      {
        label: 'missing LED Off Velocity (undefined)',
        overrides: {
          readLedOnVelocity: () => '90',
          readLedOffVelocity: () => undefined,
        },
      },
      {
        label: 'unreadable LED Off Velocity (throwing reader)',
        overrides: {
          readLedOnVelocity: () => '90',
          readLedOffVelocity: () => {
            throw new Error('LED Off Velocity configuration is unreadable');
          },
        },
      },
      {
        label: 'empty string ("")',
        overrides: {
          readLedOnVelocity: () => '90',
          readLedOffVelocity: () => '',
        },
      },
      {
        label: 'whitespace-only string ("   ")',
        overrides: {
          readLedOnVelocity: () => '90',
          readLedOffVelocity: () => '   ',
        },
      },
      {
        label: 'decimal non-integer ("1.5")',
        overrides: {
          readLedOnVelocity: () => '90',
          readLedOffVelocity: () => '1.5',
        },
      },
      {
        label: 'non-numeric string ("off")',
        overrides: {
          readLedOnVelocity: () => '90',
          readLedOffVelocity: () => 'off',
        },
      },
      {
        label: 'hexadecimal string ("0x01")',
        overrides: {
          readLedOnVelocity: () => '90',
          readLedOffVelocity: () => '0x01',
        },
      },
      {
        label: 'scientific notation string ("1e2")',
        overrides: {
          readLedOnVelocity: () => '90',
          readLedOffVelocity: () => '1e2',
        },
      },
      {
        label: 'negative out-of-range integer ("-5")',
        overrides: {
          readLedOnVelocity: () => '90',
          readLedOffVelocity: () => '-5',
        },
      },
      {
        label: 'above-127 out-of-range integer ("200")',
        overrides: {
          readLedOnVelocity: () => '90',
          readLedOffVelocity: () => '200',
        },
      },
    ])(
      'falls back to default LED Off Velocity of 0 without failing startup or overriding valid LED On Velocity (90) on $label (EARS 1.3)',
      async ({ overrides }) => {
        const testSupport = requireSupport();
        testSupport.setPanelLedConfigOverrides(overrides);

        const configuration =
          await testSupport.loadPanelLedConfigurationUseCase.execute();

        expect(configuration.ledOnVelocity.value).toBe(90);
        expect(configuration.ledOffVelocity.value).toBe(0);
      },
    );

    it('falls back both velocities to their respective defaults (127 / 0) without failing startup when both are unreadable or invalid (EARS 1.2, 1.3)', async () => {
      const testSupport = requireSupport();
      testSupport.setPanelLedConfigOverrides({
        readLedOnVelocity: () => {
          throw new Error('LED On Velocity configuration is unreadable');
        },
        readLedOffVelocity: () => '999',
      });

      const configuration =
        await testSupport.loadPanelLedConfigurationUseCase.execute();

      expect(configuration.ledOnVelocity.value).toBe(127);
      expect(configuration.ledOffVelocity.value).toBe(0);
    });
  });

  describe('Target MIDI Output Device name filter loading and fallback (EARS 1.4)', () => {
    it.each([
      {
        label: 'exact device name ("Launchpad Mini MK3")',
        rawFilter: 'Launchpad Mini MK3',
        expectedFilter: 'Launchpad Mini MK3',
      },
      {
        label: 'mid-string substring ("LPMiniMK3 MIDI")',
        rawFilter: 'LPMiniMK3 MIDI',
        expectedFilter: 'LPMiniMK3 MIDI',
      },
      {
        label: 'whitespace-padded filter ("  Launchpad Mini MK3  ")',
        rawFilter: '  Launchpad Mini MK3  ',
        expectedFilter: 'Launchpad Mini MK3',
      },
    ])(
      'loads trimmed Target MIDI Output Device filter for $label while preserving other valid settings (EARS 1.4)',
      async ({ rawFilter, expectedFilter }) => {
        const testSupport = requireSupport();
        testSupport.setPanelLedConfigOverrides({
          readLedOnVelocity: () => '88',
          readLedOffVelocity: () => '12',
          readTargetOutputDeviceFilter: () => rawFilter,
          readSelfEchoSuppressionMs: () => '400',
        });

        const configuration =
          await testSupport.loadPanelLedConfigurationUseCase.execute();

        expect(configuration.targetOutputDeviceFilter?.value).toBe(
          expectedFilter,
        );
        expect(configuration.ledOnVelocity.value).toBe(88);
        expect(configuration.ledOffVelocity.value).toBe(12);
        expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(400);
      },
    );

    it.each<{
      readonly label: string;
      readonly overrides: PanelLedConfigOverrides;
    }>([
      {
        label: 'omitted filter reader',
        overrides: {
          readLedOnVelocity: () => '88',
          readLedOffVelocity: () => '12',
          readSelfEchoSuppressionMs: () => '400',
        },
      },
      {
        label: 'missing filter (undefined)',
        overrides: {
          readLedOnVelocity: () => '88',
          readLedOffVelocity: () => '12',
          readTargetOutputDeviceFilter: () => undefined,
          readSelfEchoSuppressionMs: () => '400',
        },
      },
      {
        label: 'unreadable filter (throwing reader)',
        overrides: {
          readLedOnVelocity: () => '88',
          readLedOffVelocity: () => '12',
          readTargetOutputDeviceFilter: () => {
            throw new Error(
              'Target MIDI Output Device filter configuration is unreadable',
            );
          },
          readSelfEchoSuppressionMs: () => '400',
        },
      },
      {
        label: 'empty string ("")',
        overrides: {
          readLedOnVelocity: () => '88',
          readLedOffVelocity: () => '12',
          readTargetOutputDeviceFilter: () => '',
          readSelfEchoSuppressionMs: () => '400',
        },
      },
      {
        label: 'whitespace-only string ("   ")',
        overrides: {
          readLedOnVelocity: () => '88',
          readLedOffVelocity: () => '12',
          readTargetOutputDeviceFilter: () => '   ',
          readSelfEchoSuppressionMs: () => '400',
        },
      },
    ])(
      'resolves Target MIDI Output Device filter to undefined without failing startup or overriding valid settings on $label (EARS 1.4)',
      async ({ overrides }) => {
        const testSupport = requireSupport();
        testSupport.setPanelLedConfigOverrides(overrides);

        const configuration =
          await testSupport.loadPanelLedConfigurationUseCase.execute();

        expect(configuration.targetOutputDeviceFilter).toBeUndefined();
        expect(configuration.ledOnVelocity.value).toBe(88);
        expect(configuration.ledOffVelocity.value).toBe(12);
        expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(400);
      },
    );
  });

  describe('Self-Echo Suppression Window loading (EARS 1.5)', () => {
    it('defaults Self-Echo Suppression Window to 250 ms when omitted (EARS 1.5)', async () => {
      const testSupport = requireSupport();

      const configuration =
        await testSupport.loadPanelLedConfigurationUseCase.execute();

      expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(250);
    });

    it.each([
      {
        label: 'custom positive integer ("500")',
        rawWindowMs: '500',
        expectedMs: 500,
      },
      {
        label: 'trimmed positive integer (" 120 ")',
        rawWindowMs: ' 120 ',
        expectedMs: 120,
      },
      {
        label: 'zero disabling self-echo suppression ("0")',
        rawWindowMs: '0',
        expectedMs: 0,
      },
      {
        label: 'trimmed zero disabling self-echo suppression (" 0 ")',
        rawWindowMs: ' 0 ',
        expectedMs: 0,
      },
    ])(
      'loads configured Self-Echo Suppression Window for $label (EARS 1.5)',
      async ({ rawWindowMs, expectedMs }) => {
        const testSupport = requireSupport();
        testSupport.setPanelLedConfigOverrides({
          readSelfEchoSuppressionMs: () => rawWindowMs,
        });

        const configuration =
          await testSupport.loadPanelLedConfigurationUseCase.execute();

        expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(
          expectedMs,
        );
      },
    );
  });

  describe('Self-Echo Suppression Window independent fallback (EARS 1.6)', () => {
    it.each<{
      readonly label: string;
      readonly overrides: PanelLedConfigOverrides;
    }>([
      {
        label: 'omitted Self-Echo Suppression Window reader',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
        },
      },
      {
        label: 'missing Self-Echo Suppression Window (undefined)',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => undefined,
        },
      },
      {
        label: 'unreadable Self-Echo Suppression Window (throwing reader)',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => {
            throw new Error(
              'Self-Echo Suppression Window configuration is unreadable',
            );
          },
        },
      },
      {
        label: 'empty string ("")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '',
        },
      },
      {
        label: 'whitespace-only string ("   ")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '   ',
        },
      },
      {
        label: 'decimal non-integer ("250.5")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '250.5',
        },
      },
      {
        label: 'non-numeric string ("abc")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => 'abc',
        },
      },
      {
        label: 'hexadecimal string ("0xfa")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '0xfa',
        },
      },
      {
        label: 'scientific notation string ("2e2")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '2e2',
        },
      },
      {
        label: 'negative integer ("-1")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '-1',
        },
      },
      {
        label: 'negative integer ("-250")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '-250',
        },
      },
    ])(
      'falls back to default Self-Echo Suppression Window of 250 ms without failing startup or overriding valid velocities and filter on $label (EARS 1.6)',
      async ({ overrides }) => {
        const testSupport = requireSupport();
        testSupport.setPanelLedConfigOverrides(overrides);

        const configuration =
          await testSupport.loadPanelLedConfigurationUseCase.execute();

        expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(250);
        expect(configuration.ledOnVelocity.value).toBe(96);
        expect(configuration.ledOffVelocity.value).toBe(18);
        expect(configuration.targetOutputDeviceFilter?.value).toBe(
          'Launchpad Mini',
        );
      },
    );

    it('falls back Target MIDI Output Device filter and Self-Echo Suppression Window independently while preserving valid velocities (EARS 1.4, 1.6)', async () => {
      const testSupport = requireSupport();
      testSupport.setPanelLedConfigOverrides({
        readLedOnVelocity: () => '77',
        readLedOffVelocity: () => '11',
        readTargetOutputDeviceFilter: () => {
          throw new Error('Target MIDI Output Device filter is unreadable');
        },
        readSelfEchoSuppressionMs: () => '-50',
      });

      const configuration =
        await testSupport.loadPanelLedConfigurationUseCase.execute();

      expect(configuration.ledOnVelocity.value).toBe(77);
      expect(configuration.ledOffVelocity.value).toBe(11);
      expect(configuration.targetOutputDeviceFilter).toBeUndefined();
      expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(250);
    });
  });

  describe('Light State Synchronization Interval loading (EARS 1.7)', () => {
    it('defaults Light State Synchronization Interval to 10 seconds when omitted (EARS 1.7)', async () => {
      const testSupport = requireSupport();

      const configuration =
        await testSupport.loadPanelLedConfigurationUseCase.execute();

      expect(configuration.lightStateSynchronizationInterval.seconds).toBe(10);
      expect(configuration.lightStateSynchronizationInterval.milliseconds).toBe(
        10_000,
      );
    });

    it.each([
      {
        label: 'custom positive integer ("5")',
        rawIntervalSeconds: '5',
        expectedSeconds: 5,
        expectedMilliseconds: 5_000,
      },
      {
        label: 'trimmed positive integer (" 30 ")',
        rawIntervalSeconds: ' 30 ',
        expectedSeconds: 30,
        expectedMilliseconds: 30_000,
      },
      {
        label: 'zero disabling Light State Synchronization ("0")',
        rawIntervalSeconds: '0',
        expectedSeconds: 0,
        expectedMilliseconds: 0,
      },
      {
        label: 'trimmed zero disabling Light State Synchronization (" 0 ")',
        rawIntervalSeconds: ' 0 ',
        expectedSeconds: 0,
        expectedMilliseconds: 0,
      },
    ])(
      'loads configured Light State Synchronization Interval for $label (EARS 1.7)',
      async ({ rawIntervalSeconds, expectedSeconds, expectedMilliseconds }) => {
        const testSupport = requireSupport();
        testSupport.setPanelLedConfigOverrides({
          readLightStateSyncIntervalSeconds: () => rawIntervalSeconds,
        });

        const configuration =
          await testSupport.loadPanelLedConfigurationUseCase.execute();

        expect(configuration.lightStateSynchronizationInterval.seconds).toBe(
          expectedSeconds,
        );
        expect(
          configuration.lightStateSynchronizationInterval.milliseconds,
        ).toBe(expectedMilliseconds);
      },
    );
  });

  describe('Light State Synchronization Interval independent fallback (EARS 1.8)', () => {
    it.each<{
      readonly label: string;
      readonly overrides: PanelLedConfigOverrides;
    }>([
      {
        label: 'omitted Light State Synchronization Interval reader',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
        },
      },
      {
        label: 'missing Light State Synchronization Interval (undefined)',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () => undefined,
        },
      },
      {
        label:
          'unreadable Light State Synchronization Interval (throwing reader)',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () => {
            throw new Error(
              'Light State Synchronization Interval configuration is unreadable',
            );
          },
        },
      },
      {
        label: 'empty string ("")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () => '',
        },
      },
      {
        label: 'whitespace-only string ("   ")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () => '   ',
        },
      },
      {
        label: 'decimal non-integer ("10.5")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () => '10.5',
        },
      },
      {
        label: 'non-numeric string ("abc")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () => 'abc',
        },
      },
      {
        label: 'hexadecimal string ("0x0a")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () => '0x0a',
        },
      },
      {
        label: 'scientific notation string ("1e1")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () => '1e1',
        },
      },
      {
        label: 'negative integer ("-1")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () => '-1',
        },
      },
      {
        label: 'seconds * 1000 overflow (Number.MAX_SAFE_INTEGER)',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () =>
            String(Number.MAX_SAFE_INTEGER),
        },
      },
      {
        label: 'unsafe integer overflow ("99999999999999999999")',
        overrides: {
          readLedOnVelocity: () => '96',
          readLedOffVelocity: () => '18',
          readTargetOutputDeviceFilter: () => 'Launchpad Mini',
          readSelfEchoSuppressionMs: () => '400',
          readLightStateSyncIntervalSeconds: () => '99999999999999999999',
        },
      },
    ])(
      'falls back to default Light State Synchronization Interval of 10 seconds without failing startup or overriding the other 4 valid settings on $label (EARS 1.8)',
      async ({ overrides }) => {
        const testSupport = requireSupport();
        testSupport.setPanelLedConfigOverrides(overrides);

        const configuration =
          await testSupport.loadPanelLedConfigurationUseCase.execute();

        expect(configuration.lightStateSynchronizationInterval.seconds).toBe(
          10,
        );
        expect(
          configuration.lightStateSynchronizationInterval.milliseconds,
        ).toBe(10_000);
        expect(configuration.ledOnVelocity.value).toBe(96);
        expect(configuration.ledOffVelocity.value).toBe(18);
        expect(configuration.targetOutputDeviceFilter?.value).toBe(
          'Launchpad Mini',
        );
        expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(400);
      },
    );

    it('preserves a valid Light State Synchronization Interval when other configuration settings fall back independently (EARS 1.2, 1.6, 1.7)', async () => {
      const testSupport = requireSupport();
      testSupport.setPanelLedConfigOverrides({
        readLedOnVelocity: () => '999',
        readLedOffVelocity: () => '14',
        readTargetOutputDeviceFilter: () => 'Launchpad Mini',
        readSelfEchoSuppressionMs: () => '-10',
        readLightStateSyncIntervalSeconds: () => '25',
      });

      const configuration =
        await testSupport.loadPanelLedConfigurationUseCase.execute();

      expect(configuration.ledOnVelocity.value).toBe(127);
      expect(configuration.ledOffVelocity.value).toBe(14);
      expect(configuration.targetOutputDeviceFilter?.value).toBe(
        'Launchpad Mini',
      );
      expect(configuration.selfEchoSuppressionWindow.milliseconds).toBe(250);
      expect(configuration.lightStateSynchronizationInterval.seconds).toBe(25);
      expect(configuration.lightStateSynchronizationInterval.milliseconds).toBe(
        25_000,
      );
    });
  });
});
