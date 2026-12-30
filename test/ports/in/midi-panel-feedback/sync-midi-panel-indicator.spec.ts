import { ButtonMappingNotFoundError } from '../../../../src/domain/model/light-control/errors';
import { IntensityDirection } from '../../../../src/domain/model/light-control/intensity-direction.vo';
import {
  NoteOffMessage,
  NoteOnMessage,
  UnsupportedMidiMessage,
} from '../../../../src/domain/model/light-control/midi-input.vo';
import { ButtonId } from '../../../../src/domain/model/shared/button-id.vo';
import { CommandId } from '../../../../src/domain/model/shared/command-id.vo';
import { CommandKind } from '../../../../src/domain/model/shared/command-kind.vo';
import { CommandStatus } from '../../../../src/domain/model/shared/command-status.vo';
import { LightId } from '../../../../src/domain/model/shared/light-id.vo';
import { LightState } from '../../../../src/domain/model/shared/light-state.vo';
import { LightStateSynchronizationPhase } from '../../../../src/domain/model/shared/light-state-synchronization-phase.vo';
import { MidiVelocity } from '../../../../src/domain/model/shared/midi-velocity.vo';
import {
  acquireVirtualMidiSuiteLock,
  createUniqueMidiPortPrefix,
  MidiVirtualDeviceStub,
  type RawMidiMessage,
  releaseVirtualMidiSuiteLock,
  waitForPortUnregistered,
} from '../../../support/midi-virtual-device-stub';
import type {
  PersistedAdjustLightIntensityCommandRecord,
  PersistedToggleLightCommandRecord,
} from '../../../support/fixtures';
import {
  MidiPanelFeedbackTestHarness,
  type MidiPanelFeedbackTestHarnessOptions,
} from '../../../support/wiring';
import { waitForCondition } from '../../../support/polling';

const NOTE_ON_CHANNEL_1_STATUS = 0x90;
const MIDI_SIGNAL_POLL_TIMEOUT_MS = 2000;

describe('MIDI Panel Feedback (Inbound Ports)', () => {
  beforeAll(async () => {
    await acquireVirtualMidiSuiteLock();
  }, 60_000);

  afterAll(async () => {
    await releaseVirtualMidiSuiteLock();
  });

  let support: MidiPanelFeedbackTestHarness | undefined;
  const activeVirtualDevices: MidiVirtualDeviceStub[] = [];

  const createVirtualDevice = async (
    portNamePrefix: string,
    deviceLabel: string,
  ): Promise<MidiVirtualDeviceStub> => {
    const device = await MidiVirtualDeviceStub.createWithPrefix(
      portNamePrefix,
      deviceLabel,
    );
    activeVirtualDevices.push(device);
    return device;
  };

  const createNamedVirtualDevice = async (
    portName: string,
  ): Promise<MidiVirtualDeviceStub> => {
    const device = await MidiVirtualDeviceStub.create(portName);
    activeVirtualDevices.push(device);
    return device;
  };

  const createSupport = async (
    options: MidiPanelFeedbackTestHarnessOptions,
  ): Promise<MidiPanelFeedbackTestHarness> => {
    const created = await MidiPanelFeedbackTestHarness.create(options);
    support = created;
    return created;
  };

  const configureMappedLights = async (
    testSupport: MidiPanelFeedbackTestHarness,
    options: {
      readonly light1InitialOn?: boolean;
      readonly light2InitialOn?: boolean;
    } = {},
  ): Promise<void> => {
    const light1InitialOn = options.light1InitialOn ?? false;
    const light2InitialOn = options.light2InitialOn ?? false;

    await testSupport.writeLightCatalogFixture([
      {
        id: 'hue-light-1',
        name: 'Desk Lamp',
        isOn: light1InitialOn,
        dimming: {
          brightness: 50,
          min_dim_level: 5,
        },
      },
      {
        id: 'hue-light-2',
        name: 'Studio Ceiling',
        isOn: light2InitialOn,
        dimming: {
          brightness: 60,
          min_dim_level: 5,
        },
      },
    ]);
    await testSupport.writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 127, name: 'Studio Ceiling' },
      { commandId: 40, name: 'Missing Light Name' },
    ]);

    testSupport.hueBridgeStub.setDimmableLight(
      'hue-light-1',
      light1InitialOn,
      50,
      {
        name: 'Desk Lamp',
        minDimLevel: 5,
      },
    );
    testSupport.hueBridgeStub.setDimmableLight(
      'hue-light-2',
      light2InitialOn,
      60,
      {
        name: 'Studio Ceiling',
        minDimLevel: 5,
      },
    );

    await testSupport.loadLightControlConfigurationUseCase.execute();
    await testSupport.loadPanelLedConfigurationUseCase.execute();
  };

  const shortPressDimmableButton = async (
    testSupport: MidiPanelFeedbackTestHarness,
    buttonValue: number,
    velocityValue: number,
  ): Promise<{
    readonly outcome: 'ACCEPTED';
    readonly commandKind: CommandKind;
    readonly commandId: CommandId;
    readonly timestamp: Date;
  }> => {
    const pressResult = await testSupport.receiveMidiInputUseCase.execute(
      NoteOnMessage.create(
        ButtonId.create(buttonValue),
        MidiVelocity.create(velocityValue),
      ),
    );
    expect(pressResult.outcome).toBe('HOLD_PRESS_STARTED');
    const releaseResult = await testSupport.receiveMidiInputUseCase.execute(
      NoteOffMessage.create(
        ButtonId.create(buttonValue),
        MidiVelocity.create(0),
      ),
    );
    expect(releaseResult.outcome).toBe('ACCEPTED');
    if (releaseResult.outcome !== 'ACCEPTED') {
      throw new Error(
        `Expected short-press Note Off release on button ${buttonValue} to be ACCEPTED`,
      );
    }
    return releaseResult;
  };

  const waitForPersistedStatus = async (
    testSupport: MidiPanelFeedbackTestHarness,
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
        timeoutMs: 3000,
        description: `toggle command ${commandId} to reach status ${expectedStatus}`,
      },
    );
  };

  const waitForIntensityPersistedStatus = async (
    testSupport: MidiPanelFeedbackTestHarness,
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
        timeoutMs: 3000,
        description: `intensity command ${commandId} to reach status ${expectedStatus}`,
      },
    );
  };

  const waitForMessageCount = async (
    device: MidiVirtualDeviceStub,
    expectedCount: number,
  ): Promise<ReadonlyArray<RawMidiMessage>> => {
    return waitForCondition(
      () => {
        const messages = device.receivedMessages;
        return messages.length >= expectedCount ? messages : undefined;
      },
      {
        timeoutMs: MIDI_SIGNAL_POLL_TIMEOUT_MS,
        intervalMs: 10,
        description: `virtual MIDI device '${device.portName}' to receive at least ${expectedCount} message(s)`,
      },
    );
  };

  const waitForExactSignal = async (
    device: MidiVirtualDeviceStub,
    expectedSignal: RawMidiMessage,
  ): Promise<ReadonlyArray<RawMidiMessage>> => {
    return waitForCondition(
      () => {
        const messages = device.receivedMessages;
        const matched = messages.some(
          (message) =>
            message[0] === expectedSignal[0] &&
            message[1] === expectedSignal[1] &&
            message[2] === expectedSignal[2],
        );
        return matched ? messages : undefined;
      },
      {
        timeoutMs: MIDI_SIGNAL_POLL_TIMEOUT_MS,
        intervalMs: 10,
        description: `virtual MIDI device '${device.portName}' to receive signal [${expectedSignal.join(', ')}]`,
      },
    );
  };

  afterEach(async () => {
    if (support) {
      await support.dispose();
      support = undefined;
    }

    const devicesToCleanup = activeVirtualDevices.splice(0);
    for (const device of devicesToCleanup) {
      device.close();
      await waitForPortUnregistered(device.portName);
    }
  });

  describe('synchronizing Button Indicator Lights ON when Hue Light switches OFF -> ON (EARS 2.1)', () => {
    it('delivers default Note On Indicator Signal [0x90, buttonId, 127] when remote SubmitToggleLightCommandUseCase switches a light OFF -> ON (EARS 2.1)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });
      testSupport.initializeMidiOutputPorts();

      const accepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );
      const messages = await waitForMessageCount(virtualDevice, 1);
      expect(messages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 64, 127]]);
    });

    it('delivers custom configured LED On Velocity [0x90, buttonId, customOn] when remote SubmitToggleLightCommandUseCase switches a light OFF -> ON (EARS 2.1)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
        readLedOnVelocity: () => '88',
        readLedOffVelocity: () => '14',
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });
      testSupport.initializeMidiOutputPorts();

      const accepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );
      const messages = await waitForMessageCount(virtualDevice, 1);
      expect(messages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 64, 88]]);
    });

    it.each([
      {
        label: 'default LED On Velocity (127)',
        rawLedOnVelocity: undefined,
        rawLedOffVelocity: undefined,
        expectedVelocity: 127,
      },
      {
        label: 'custom LED On Velocity (95)',
        rawLedOnVelocity: '95',
        rawLedOffVelocity: '10',
        expectedVelocity: 95,
      },
    ])(
      'delivers Note On Indicator Signal with $label when MIDI ReceiveMidiInputUseCase switches a light OFF -> ON (EARS 2.1)',
      async ({ rawLedOnVelocity, rawLedOffVelocity, expectedVelocity }) => {
        const portNamePrefix = createUniqueMidiPortPrefix();
        const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
        const testSupport = await createSupport({
          midiOutputEnabled: true,
          midiOutputPortNamePrefix: portNamePrefix,
          readLedOnVelocity:
            rawLedOnVelocity !== undefined ? () => rawLedOnVelocity : undefined,
          readLedOffVelocity:
            rawLedOffVelocity !== undefined
              ? () => rawLedOffVelocity
              : undefined,
        });

        await configureMappedLights(testSupport, { light1InitialOn: false });
        testSupport.initializeMidiOutputPorts();

        const result = await shortPressDimmableButton(testSupport, 64, 100);
        expect(result.commandKind).toBe(CommandKind.TOGGLE_LIGHT);

        await waitForPersistedStatus(
          testSupport,
          result.commandId.value,
          CommandStatus.PROCESSED,
        );

        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
          true,
        );
        const messages = await waitForMessageCount(virtualDevice, 1);
        expect(messages).toEqual([
          [NOTE_ON_CHANNEL_1_STATUS, 64, expectedVelocity],
        ]);
      },
    );
  });

  describe('synchronizing Button Indicator Lights OFF when Hue Light switches ON -> OFF (EARS 2.2)', () => {
    it('delivers default Note On Indicator Signal [0x90, buttonId, 0] when remote SubmitToggleLightCommandUseCase switches a light ON -> OFF (EARS 2.2)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
      });

      await configureMappedLights(testSupport, { light1InitialOn: true });
      testSupport.initializeMidiOutputPorts();

      const accepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
      const messages = await waitForMessageCount(virtualDevice, 1);
      expect(messages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 64, 0]]);
    });

    it('delivers custom configured LED Off Velocity [0x90, buttonId, customOff] when remote SubmitToggleLightCommandUseCase switches a light ON -> OFF (EARS 2.2)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
        readLedOnVelocity: () => '110',
        readLedOffVelocity: () => '22',
      });

      await configureMappedLights(testSupport, { light1InitialOn: true });
      testSupport.initializeMidiOutputPorts();

      const accepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
      const messages = await waitForMessageCount(virtualDevice, 1);
      expect(messages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 64, 22]]);
    });

    it.each([
      {
        label: 'default LED Off Velocity (0)',
        rawLedOnVelocity: undefined,
        rawLedOffVelocity: undefined,
        expectedVelocity: 0,
      },
      {
        label: 'custom LED Off Velocity (18)',
        rawLedOnVelocity: '100',
        rawLedOffVelocity: '18',
        expectedVelocity: 18,
      },
    ])(
      'delivers Note On Indicator Signal with $label when MIDI ReceiveMidiInputUseCase switches a light ON -> OFF (EARS 2.2)',
      async ({ rawLedOnVelocity, rawLedOffVelocity, expectedVelocity }) => {
        const portNamePrefix = createUniqueMidiPortPrefix();
        const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
        const testSupport = await createSupport({
          midiOutputEnabled: true,
          midiOutputPortNamePrefix: portNamePrefix,
          readLedOnVelocity:
            rawLedOnVelocity !== undefined ? () => rawLedOnVelocity : undefined,
          readLedOffVelocity:
            rawLedOffVelocity !== undefined
              ? () => rawLedOffVelocity
              : undefined,
        });

        await configureMappedLights(testSupport, { light1InitialOn: true });
        testSupport.initializeMidiOutputPorts();

        const result = await shortPressDimmableButton(testSupport, 64, 80);
        expect(result.commandKind).toBe(CommandKind.TOGGLE_LIGHT);

        await waitForPersistedStatus(
          testSupport,
          result.commandId.value,
          CommandStatus.PROCESSED,
        );

        expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
          false,
        );
        const messages = await waitForMessageCount(virtualDevice, 1);
        expect(messages).toEqual([
          [NOTE_ON_CHANNEL_1_STATUS, 64, expectedVelocity],
        ]);
      },
    );
  });

  describe('suppressing Note On Indicator Signals on failed Toggle Light Commands (EARS 2.3)', () => {
    it('emits zero Note On Indicator Signals when Hue Bridge GET fails and ToggleLightCommand transitions to FAILED (EARS 2.3)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: false,
      });
      testSupport.initializeMidiOutputPorts();
      testSupport.hueBridgeStub.failNextGet('hue-light-1', {
        kind: 'HTTP_STATUS',
        statusCode: 500,
      });

      const failedAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        failedAccepted.commandId.value,
        CommandStatus.FAILED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );

      // Sentinel toggle on a second mapped light acts as an async fence without fixed sleeps.
      const sentinelAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        sentinelAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const messages = await waitForExactSignal(virtualDevice, [
        NOTE_ON_CHANNEL_1_STATUS,
        127,
        127,
      ]);
      expect(messages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 127, 127]]);
    });

    it('emits zero Note On Indicator Signals when Hue Bridge PUT fails and ToggleLightCommand transitions to FAILED (EARS 2.3)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });
      testSupport.initializeMidiOutputPorts();
      testSupport.hueBridgeStub.failNextPut('hue-light-1', {
        kind: 'HTTP_STATUS',
        statusCode: 500,
      });

      const failedResult = await shortPressDimmableButton(testSupport, 64, 100);

      await waitForPersistedStatus(
        testSupport,
        failedResult.commandId.value,
        CommandStatus.FAILED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );

      // Sentinel toggle on a second mapped light acts as an async fence without fixed sleeps.
      const sentinelAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        sentinelAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const messages = await waitForExactSignal(virtualDevice, [
        NOTE_ON_CHANNEL_1_STATUS,
        127,
        127,
      ]);
      expect(messages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 127, 127]]);
    });
  });

  describe('suppressing Note On Indicator Signals on ignored MIDI inputs and rejected remote commands (EARS 2.4)', () => {
    it('emits zero Note On Indicator Signals for ignored MIDI inputs (Note Off, Note On velocity 0, unsupported MIDI message, unmapped buttons, and intensity button 36) (EARS 2.4)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: false,
      });
      testSupport.initializeMidiOutputPorts();

      const noteOffResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(64)),
      );
      expect(noteOffResult).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });

      const zeroVelocityResult =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
        );
      expect(zeroVelocityResult).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });

      const unsupportedResult =
        await testSupport.receiveMidiInputUseCase.execute(
          UnsupportedMidiMessage.create(),
        );
      expect(unsupportedResult).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });

      const unmappedResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(99), MidiVelocity.create(100)),
      );
      expect(unmappedResult.outcome).toBe('IGNORED_UNMAPPED');

      const unresolvedMappingResult =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(40), MidiVelocity.create(100)),
        );
      expect(unresolvedMappingResult.outcome).toBe('IGNORED_UNMAPPED');

      const intensityIgnoredResult =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
        );
      expect(intensityIgnoredResult.outcome).toBe('IGNORED_NO_ACTIVE_LIGHT');

      // Sentinel toggle on button 127 proves none of the ignored inputs above emitted any signal.
      const firstSentinel =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        firstSentinel.commandId.value,
        CommandStatus.PROCESSED,
      );

      const messagesAfterIgnoredInputs = await waitForExactSignal(
        virtualDevice,
        [NOTE_ON_CHANNEL_1_STATUS, 127, 127],
      );
      expect(messagesAfterIgnoredInputs).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 127, 127],
      ]);

      // Intensity button 36 executing an intensity adjustment on the Active Light also emits zero indicator signals.
      virtualDevice.clearMessages();
      const intensityAcceptedResult =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(100)),
        );
      expect(intensityAcceptedResult.outcome).toBe('ACCEPTED');
      if (intensityAcceptedResult.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected intensity button 36 Note On Message to be ACCEPTED',
        );
      }
      expect(intensityAcceptedResult.commandKind).toBe(
        CommandKind.ADJUST_LIGHT_INTENSITY,
      );
      await waitForIntensityPersistedStatus(
        testSupport,
        intensityAcceptedResult.commandId.value,
        CommandStatus.PROCESSED,
      );

      const secondSentinel =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        secondSentinel.commandId.value,
        CommandStatus.PROCESSED,
      );

      const messagesAfterIntensityAdjust = await waitForExactSignal(
        virtualDevice,
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
      );
      expect(messagesAfterIntensityAdjust).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
      ]);
    });

    it('emits zero Note On Indicator Signals when remote SubmitToggleLightCommandUseCase rejects with ButtonMappingNotFoundError (EARS 2.4)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: false,
      });
      testSupport.initializeMidiOutputPorts();

      for (const rejectedButtonValue of [99, 40, 36]) {
        let thrownError: unknown;
        try {
          await testSupport.submitToggleLightCommandUseCase.execute({
            buttonId: ButtonId.create(rejectedButtonValue),
          });
        } catch (error: unknown) {
          thrownError = error;
        }
        expect(thrownError).toBeInstanceOf(ButtonMappingNotFoundError);
      }

      // Sentinel toggle on button 127 acts as an async fence without fixed sleeps.
      const sentinelAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        sentinelAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const messages = await waitForExactSignal(virtualDevice, [
        NOTE_ON_CHANNEL_1_STATUS,
        127,
        127,
      ]);
      expect(messages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 127, 127]]);
    });
  });

  describe('multi-device simultaneous delivery (EARS 3.1)', () => {
    it('delivers [0x90, buttonId, velocity] simultaneously to every connected virtual MIDI Output Device across ON and OFF toggles (EARS 3.1)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'device-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'device-b');
      const deviceC = await createVirtualDevice(portNamePrefix, 'device-c');

      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
        readLedOnVelocity: () => '105',
        readLedOffVelocity: () => '12',
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });
      testSupport.initializeMidiOutputPorts();

      const turnOnAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOnAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      await Promise.all([
        waitForMessageCount(deviceA, 1),
        waitForMessageCount(deviceB, 1),
        waitForMessageCount(deviceC, 1),
      ]);

      expect(deviceA.receivedMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 105],
      ]);
      expect(deviceB.receivedMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 105],
      ]);
      expect(deviceC.receivedMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 105],
      ]);

      const turnOffResult = await shortPressDimmableButton(
        testSupport,
        64,
        100,
      );
      await waitForPersistedStatus(
        testSupport,
        turnOffResult.commandId.value,
        CommandStatus.PROCESSED,
      );

      await Promise.all([
        waitForMessageCount(deviceA, 2),
        waitForMessageCount(deviceB, 2),
        waitForMessageCount(deviceC, 2),
      ]);

      const expectedSequence: ReadonlyArray<RawMidiMessage> = [
        [NOTE_ON_CHANNEL_1_STATUS, 64, 105],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 12],
      ];
      expect(deviceA.receivedMessages).toEqual(expectedSequence);
      expect(deviceB.receivedMessages).toEqual(expectedSequence);
      expect(deviceC.receivedMessages).toEqual(expectedSequence);
    });
  });

  describe('graceful operation with zero connected MIDI Output Devices (EARS 3.2, 3.3)', () => {
    it('starts cleanly without throwing when zero matching MIDI Output Devices are connected and still updates Hue Bridge state and PROCESSED status on toggles (EARS 3.2, 3.3)', async () => {
      const unmatchedPortNamePrefix = createUniqueMidiPortPrefix(
        'midi-panel-feedback-unmatched',
      );
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: unmatchedPortNamePrefix,
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });
      expect(() => testSupport.initializeMidiOutputPorts()).not.toThrow();

      const turnOnAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      const turnOnProcessed = await waitForPersistedStatus(
        testSupport,
        turnOnAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(turnOnProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(turnOnProcessed.failedAt).toBeUndefined();
      expect(turnOnProcessed.failureReason).toBeUndefined();
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );

      const turnOffResult = await shortPressDimmableButton(testSupport, 64, 90);
      const turnOffProcessed = await waitForPersistedStatus(
        testSupport,
        turnOffResult.commandId.value,
        CommandStatus.PROCESSED,
      );

      expect(turnOffProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(turnOffProcessed.failedAt).toBeUndefined();
      expect(turnOffProcessed.failureReason).toBeUndefined();
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
    });
  });

  describe('per-device delivery fault isolation (EARS 3.4)', () => {
    it('isolates disconnected device A failure so device B still receives updates, subsequent toggles keep delivering to device B, and Hue Bridge state and PROCESSED command status remain unaffected and unreverted (EARS 3.4)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'device-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'device-b');

      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
        readLedOnVelocity: () => '100',
        readLedOffVelocity: () => '5',
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });
      testSupport.initializeMidiOutputPorts();

      // Disconnect virtual device A before toggling and wait deterministically for OS port removal.
      deviceA.close();
      await waitForPortUnregistered(deviceA.portName);

      const firstAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      const firstProcessed = await waitForPersistedStatus(
        testSupport,
        firstAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const messagesAfterFirstToggle = await waitForMessageCount(deviceB, 1);
      expect(messagesAfterFirstToggle).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 100],
      ]);
      expect(deviceA.receivedMessages).toEqual([]);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );
      expect(firstProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(firstProcessed.failedAt).toBeUndefined();
      expect(firstProcessed.failureReason).toBeUndefined();

      // Subsequent toggle must continue delivering to remaining connected device B.
      const secondResult = await shortPressDimmableButton(testSupport, 64, 90);
      const secondProcessed = await waitForPersistedStatus(
        testSupport,
        secondResult.commandId.value,
        CommandStatus.PROCESSED,
      );

      const messagesAfterSecondToggle = await waitForMessageCount(deviceB, 2);
      expect(messagesAfterSecondToggle).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 100],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 5],
      ]);
      expect(deviceA.receivedMessages).toEqual([]);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
      expect(secondProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(secondProcessed.failedAt).toBeUndefined();
      expect(secondProcessed.failureReason).toBeUndefined();
    });
  });

  describe('idempotency by Command Identifier (EARS 3.5)', () => {
    it('delivers at most one Note On Indicator Signal per connected virtual device when a duplicate LightToggledEvent is re-dispatched after completion and never disrupts subsequent ToggleLightCommand processing (EARS 3.5)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'device-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'device-b');

      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: false,
      });
      testSupport.initializeMidiOutputPorts();

      const accepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        accepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      await Promise.all([
        waitForMessageCount(deviceA, 1),
        waitForMessageCount(deviceB, 1),
      ]);

      // Re-dispatch duplicate LightToggledEvents for the already-completed CommandId.
      await testSupport.redispatchLightToggledEvent({
        commandId: accepted.commandId,
        buttonId: ButtonId.create(64),
        lightId: LightId.create('hue-light-1'),
        previousState: LightState.OFF,
        newState: LightState.ON,
      });
      await testSupport.redispatchLightToggledEvent({
        commandId: accepted.commandId,
        buttonId: ButtonId.create(64),
        lightId: LightId.create('hue-light-1'),
        previousState: LightState.OFF,
        newState: LightState.ON,
      });

      // Sentinel toggle on a second mapped light drains the async event bus and proves
      // ToggleLightCommand processing remains unaffected.
      const sentinelAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      const sentinelProcessed = await waitForPersistedStatus(
        testSupport,
        sentinelAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(sentinelProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(
        true,
      );

      await Promise.all([
        waitForExactSignal(deviceA, [NOTE_ON_CHANNEL_1_STATUS, 127, 127]),
        waitForExactSignal(deviceB, [NOTE_ON_CHANNEL_1_STATUS, 127, 127]),
      ]);

      const expectedSequence: ReadonlyArray<RawMidiMessage> = [
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 127],
      ];
      expect(deviceA.receivedMessages).toEqual(expectedSequence);
      expect(deviceB.receivedMessages).toEqual(expectedSequence);
    });

    it('delivers at most one Note On Indicator Signal per connected virtual device when concurrent LightToggledEvents arrive for the same CommandId and never disrupts subsequent ToggleLightCommand processing (EARS 3.5)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'device-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'device-b');

      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: false,
      });
      testSupport.initializeMidiOutputPorts();

      const sharedCommandId = CommandId.create('cmd-concurrent-panel-feedback');
      const duplicateEventInput = {
        commandId: sharedCommandId,
        buttonId: ButtonId.create(64),
        lightId: LightId.create('hue-light-1'),
        previousState: LightState.OFF,
        newState: LightState.ON,
      };

      await Promise.all([
        testSupport.redispatchLightToggledEvent(duplicateEventInput),
        testSupport.redispatchLightToggledEvent(duplicateEventInput),
        testSupport.redispatchLightToggledEvent(duplicateEventInput),
      ]);

      await Promise.all([
        waitForMessageCount(deviceA, 1),
        waitForMessageCount(deviceB, 1),
      ]);

      // Sentinel toggle on a second mapped light drains any remaining concurrent dispatches
      // and proves subsequent ToggleLightCommand processing succeeds cleanly.
      const sentinelAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      const sentinelProcessed = await waitForPersistedStatus(
        testSupport,
        sentinelAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(sentinelProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(
        true,
      );

      await Promise.all([
        waitForExactSignal(deviceA, [NOTE_ON_CHANNEL_1_STATUS, 127, 127]),
        waitForExactSignal(deviceB, [NOTE_ON_CHANNEL_1_STATUS, 127, 127]),
      ]);

      const expectedSequence: ReadonlyArray<RawMidiMessage> = [
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 127],
      ];
      expect(deviceA.receivedMessages).toEqual(expectedSequence);
      expect(deviceB.receivedMessages).toEqual(expectedSequence);
    });
  });

  describe('Target MIDI Output Device filtering and default OS loopback exclusion (EARS 1.4, 2.1, 2.2, 3.1)', () => {
    it('selects only matching connected non-loopback Target MIDI Output Devices using a case-insensitive mid-string substring filter across ON and OFF toggles (EARS 1.4, 2.1, 2.2, 3.1)', async () => {
      const prefix = createUniqueMidiPortPrefix();
      const deviceA = await createNamedVirtualDevice(
        `Launchpad ${prefix}-LP-MIDI Port`,
      );
      const deviceB = await createNamedVirtualDevice(
        `Launchpad ${prefix}-LP-DAW Port`,
      );

      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => `${prefix.toUpperCase()}-lp-midi`,
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });

      const turnOnAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOnAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const turnOffAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOffAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const deviceAMessages = await waitForMessageCount(deviceA, 2);
      expect(deviceAMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
      expect(deviceB.receivedMessages).toEqual([]);
    });

    it('delivers Note On Indicator Signals to a loopback-named virtual MIDI Output Device when explicitly targeted by readTargetOutputDeviceFilter (EARS 1.4, 2.1, 2.2, 3.1)', async () => {
      const prefix = createUniqueMidiPortPrefix();
      const loopbackDevice = await createNamedVirtualDevice(
        `IAC Driver ${prefix}`,
      );
      const otherDevice = await createNamedVirtualDevice(`${prefix}-panel`);

      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => `iac driver ${prefix}`,
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });

      const turnOnAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOnAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const turnOffAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOffAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const loopbackMessages = await waitForMessageCount(loopbackDevice, 2);
      expect(loopbackMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
      expect(otherDevice.receivedMessages).toEqual([]);
    });

    it.each([
      {
        label: 'omitted (undefined)',
        readTargetOutputDeviceFilter: undefined,
      },
      {
        label: 'blank whitespace ("   ")',
        readTargetOutputDeviceFilter: () => '   ',
      },
    ])(
      'delivers to non-loopback virtual devices and excludes recognized OS MIDI Loopback Devices when readTargetOutputDeviceFilter is $label (EARS 1.4, 2.1, 3.1)',
      async ({ readTargetOutputDeviceFilter }) => {
        const prefix = createUniqueMidiPortPrefix();
        const nonLoopbackDevice = await createNamedVirtualDevice(
          `${prefix}-panel`,
        );
        const iacLoopbackDevice = await createNamedVirtualDevice(
          `IAC Driver ${prefix}`,
        );
        const midiThroughLoopbackDevice = await createNamedVirtualDevice(
          `Midi Through ${prefix}`,
        );

        const testSupport = await createSupport({
          midiOutputEnabled: true,
          readTargetOutputDeviceFilter,
        });

        await configureMappedLights(testSupport, {
          light1InitialOn: false,
          light2InitialOn: false,
        });

        const primaryAccepted =
          await testSupport.submitToggleLightCommandUseCase.execute({
            buttonId: ButtonId.create(64),
          });
        await waitForPersistedStatus(
          testSupport,
          primaryAccepted.commandId.value,
          CommandStatus.PROCESSED,
        );

        // Sentinel toggle on a second mapped light drains the async feedback pipeline
        // on the non-loopback device without fixed sleeps.
        const sentinelAccepted =
          await testSupport.submitToggleLightCommandUseCase.execute({
            buttonId: ButtonId.create(127),
          });
        await waitForPersistedStatus(
          testSupport,
          sentinelAccepted.commandId.value,
          CommandStatus.PROCESSED,
        );

        const nonLoopbackMessages = await waitForExactSignal(
          nonLoopbackDevice,
          [NOTE_ON_CHANNEL_1_STATUS, 127, 127],
        );
        expect(nonLoopbackMessages).toEqual([
          [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
          [NOTE_ON_CHANNEL_1_STATUS, 127, 127],
        ]);
        expect(iacLoopbackDevice.receivedMessages).toEqual([]);
        expect(midiThroughLoopbackDevice.receivedMessages).toEqual([]);
      },
    );
  });

  describe('self-echo suppression within the Self-Echo Suppression Window (EARS 3.6)', () => {
    it('suppresses single and multiple rapid echoed Note On Messages matching buttonId and ledOnVelocity within the Self-Echo Suppression Window without creating ToggleLightCommands or calling the Hue Bridge (EARS 3.6)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });

      const turnOnAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOnAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const deliveredMessages = await waitForMessageCount(virtualDevice, 1);
      expect(deliveredMessages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 64, 127]]);

      const commandsBeforeEchoes = await testSupport.readCommandStore();
      const hueCallsBeforeEchoes =
        testSupport.hueBridgeStub.getRecordedCalls().length;

      for (let echoIndex = 0; echoIndex < 4; echoIndex += 1) {
        const echoResult = await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
        );
        expect(echoResult).toEqual({
          outcome: 'IGNORED_SELF_ECHO',
          buttonId: ButtonId.create(64),
        });
      }

      const commandsAfterEchoes = await testSupport.readCommandStore();
      expect(commandsAfterEchoes).toHaveLength(commandsBeforeEchoes.length);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toHaveLength(
        hueCallsBeforeEchoes,
      );
    });

    it('suppresses echoed Note On Messages matching a positive custom ledOffVelocity on ON -> OFF toggles within the Self-Echo Suppression Window (EARS 3.6)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
        readLedOnVelocity: () => '120',
        readLedOffVelocity: () => '15',
        readSelfEchoSuppressionMs: () => '500',
      });

      await configureMappedLights(testSupport, { light1InitialOn: true });

      const turnOffAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOffAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );

      const deliveredMessages = await waitForMessageCount(virtualDevice, 1);
      expect(deliveredMessages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 64, 15]]);

      const commandsBeforeEchoes = await testSupport.readCommandStore();
      const hueCallsBeforeEchoes =
        testSupport.hueBridgeStub.getRecordedCalls().length;

      for (let echoIndex = 0; echoIndex < 2; echoIndex += 1) {
        const echoResult = await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(15)),
        );
        expect(echoResult).toEqual({
          outcome: 'IGNORED_SELF_ECHO',
          buttonId: ButtonId.create(64),
        });
      }

      const commandsAfterEchoes = await testSupport.readCommandStore();
      expect(commandsAfterEchoes).toHaveLength(commandsBeforeEchoes.length);
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toHaveLength(
        hueCallsBeforeEchoes,
      );
    });

    it('suppresses a matching self-echo for an intensity-mapped button prior to intensity-button routing without creating AdjustLightIntensityCommands (EARS 3.6)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
        readSelfEchoSuppressionMs: () => '500',
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });

      // Select dimmable hue-light-1 as the Active Light before testing intensity button 36.
      const selectActiveLightAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        selectActiveLightAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      await waitForMessageCount(virtualDevice, 1);
      expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
        'hue-light-1',
      );

      await testSupport.redispatchLightToggledEvent({
        commandId: CommandId.create('cmd-intensity-button-indicator-echo'),
        buttonId: ButtonId.create(36),
        lightId: LightId.create('hue-light-1'),
        previousState: LightState.OFF,
        newState: LightState.ON,
      });
      await waitForExactSignal(virtualDevice, [
        NOTE_ON_CHANNEL_1_STATUS,
        36,
        127,
      ]);

      const intensityCommandsBeforeEcho =
        await testSupport.readIntensityCommandStore();
      const toggleCommandsBeforeEcho = await testSupport.readCommandStore();
      const hueCallsBeforeEcho =
        testSupport.hueBridgeStub.getRecordedCalls().length;

      const echoResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(36), MidiVelocity.create(127)),
      );
      expect(echoResult).toEqual({
        outcome: 'IGNORED_SELF_ECHO',
        buttonId: ButtonId.create(36),
      });

      expect(await testSupport.readIntensityCommandStore()).toHaveLength(
        intensityCommandsBeforeEcho.length,
      );
      expect(await testSupport.readCommandStore()).toHaveLength(
        toggleCommandsBeforeEcho.length,
      );
      expect(testSupport.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(
        50,
      );
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toHaveLength(
        hueCallsBeforeEcho,
      );
    });
  });

  describe('self-echo non-suppression boundaries (EARS 3.3, 3.6, 3.7)', () => {
    it('does not suppress an immediate incoming Note On Message for a different ButtonId (65) with the same velocity (127) (EARS 3.7)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
        readSelfEchoSuppressionMs: () => '500',
      });

      await testSupport.writeLightCatalogFixture([
        {
          id: 'hue-light-1',
          name: 'Desk Lamp',
          isOn: false,
        },
        {
          id: 'hue-light-2',
          name: 'Studio Ceiling',
          isOn: false,
        },
      ]);
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 65, name: 'Studio Ceiling' },
      ]);
      testSupport.hueBridgeStub.setLight('hue-light-1', false, 'Desk Lamp');
      testSupport.hueBridgeStub.setLight(
        'hue-light-2',
        false,
        'Studio Ceiling',
      );
      await testSupport.loadLightControlConfigurationUseCase.execute();
      await testSupport.loadPanelLedConfigurationUseCase.execute();

      const turnOnLight1Accepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOnLight1Accepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      await waitForMessageCount(virtualDevice, 1);

      const differentButtonResult =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(65), MidiVelocity.create(127)),
        );
      expect(differentButtonResult.outcome).toBe('ACCEPTED');
      if (differentButtonResult.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected Note On Message for different ButtonId 65 to be ACCEPTED',
        );
      }
      expect(differentButtonResult.commandKind).toBe(CommandKind.TOGGLE_LIGHT);

      const button64EchoResult =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
        );
      expect(button64EchoResult).toEqual({
        outcome: 'IGNORED_SELF_ECHO',
        buttonId: ButtonId.create(64),
      });

      await waitForPersistedStatus(
        testSupport,
        differentButtonResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(
        true,
      );
      await waitForExactSignal(virtualDevice, [
        NOTE_ON_CHANNEL_1_STATUS,
        65,
        127,
      ]);
    });

    it('does not suppress an immediate incoming Note On Message for the same ButtonId (64) with a different velocity (90 vs ledOnVelocity 127) (EARS 3.7)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
        readSelfEchoSuppressionMs: () => '500',
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });

      const turnOnAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOnAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      await waitForMessageCount(virtualDevice, 1);

      const matchingEchoResult =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
        );
      expect(matchingEchoResult).toEqual({
        outcome: 'IGNORED_SELF_ECHO',
        buttonId: ButtonId.create(64),
      });

      const differentVelocityResult = await shortPressDimmableButton(
        testSupport,
        64,
        90,
      );
      expect(differentVelocityResult.commandKind).toBe(
        CommandKind.TOGGLE_LIGHT,
      );

      await waitForPersistedStatus(
        testSupport,
        differentVelocityResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
      const messages = await waitForMessageCount(virtualDevice, 2);
      expect(messages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
    });

    it('accepts a matching Note On Message after the configured short Self-Echo Suppression Window elapses (EARS 3.6, 3.7)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
        readSelfEchoSuppressionMs: () => '80',
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });

      const turnOnAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOnAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      await waitForMessageCount(virtualDevice, 1);

      const immediateEchoResult =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
        );
      expect(immediateEchoResult).toEqual({
        outcome: 'IGNORED_SELF_ECHO',
        buttonId: ButtonId.create(64),
      });

      await waitForCondition(
        async () => {
          const result = await testSupport.receiveMidiInputUseCase.execute(
            NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
          );
          return result.outcome === 'HOLD_PRESS_STARTED' ? result : undefined;
        },
        {
          timeoutMs: 2000,
          intervalMs: 10,
          description:
            'matching Note On Message (64, 127) to return HOLD_PRESS_STARTED after Self-Echo Suppression Window elapses',
        },
      );
      const acceptedAfterWindow =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
        );
      expect(acceptedAfterWindow.outcome).toBe('ACCEPTED');
      if (acceptedAfterWindow.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected Note Off release after suppression window to be ACCEPTED',
        );
      }
      expect(acceptedAfterWindow.commandKind).toBe(CommandKind.TOGGLE_LIGHT);

      await waitForPersistedStatus(
        testSupport,
        acceptedAfterWindow.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
      const messages = await waitForMessageCount(virtualDevice, 2);
      expect(messages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
    });

    it('disables self-echo suppression when Self-Echo Suppression Window is configured to 0 ms (EARS 3.7)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
        readSelfEchoSuppressionMs: () => '0',
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });

      const turnOnAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        turnOnAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      await waitForMessageCount(virtualDevice, 1);

      const immediateResult = await shortPressDimmableButton(
        testSupport,
        64,
        127,
      );
      expect(immediateResult.commandKind).toBe(CommandKind.TOGGLE_LIGHT);

      await waitForPersistedStatus(
        testSupport,
        immediateResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
      const messages = await waitForMessageCount(virtualDevice, 2);
      expect(messages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
    });

    it('never records a self-echo entry when zero Target MIDI Output Devices are connected so an immediate matching Note On Message is ACCEPTED (EARS 3.3, 3.6, 3.7)', async () => {
      const unmatchedFilter = createUniqueMidiPortPrefix(
        'midi-panel-feedback-unmatched',
      );
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => unmatchedFilter,
        readSelfEchoSuppressionMs: () => '500',
      });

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
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );

      // Sentinel toggle on a second mapped light ensures button 64's LightToggledEvent
      // has completed async feedback handling well inside the 500 ms window.
      const sentinelAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        sentinelAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(
        true,
      );

      const immediateResult = await shortPressDimmableButton(
        testSupport,
        64,
        127,
      );
      expect(immediateResult.commandKind).toBe(CommandKind.TOGGLE_LIGHT);

      await waitForPersistedStatus(
        testSupport,
        immediateResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
    });
  });

  describe('Light State Synchronization MIDI panel indicator refresh (EARS 3.6, 3.7, 4.2, 4.5, 4.6, 4.7, 4.8)', () => {
    it('repeats configured LED On/Off Velocity Note On Indicator Signals across all connected Target MIDI Output Devices on INITIAL and PERIODIC cycles even when unchanged while leaving intensity buttons unlit (EARS 4.2)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'device-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'device-b');

      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
        readLedOnVelocity: () => '96',
        readLedOffVelocity: () => '12',
      });

      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
        { id: 'hue-light-2', name: 'Studio Ceiling', isOn: false },
        { id: 'hue-light-3', name: 'Accent Strip', isOn: true },
      ]);
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 127, name: 'Studio Ceiling' },
        { commandId: 36, name: 'Accent Strip' },
        { commandId: 37, name: 'Accent Strip' },
        { commandId: 40, name: 'Missing Light Name' },
      ]);
      testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
      testSupport.hueBridgeStub.setLight(
        'hue-light-2',
        false,
        'Studio Ceiling',
      );
      testSupport.hueBridgeStub.setLight('hue-light-3', true, 'Accent Strip');

      await testSupport.loadLightControlConfigurationUseCase.execute();
      await testSupport.loadPanelLedConfigurationUseCase.execute();

      const initialResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        });
      expect(initialResult.outcome).toBe('COMPLETED');
      if (initialResult.outcome !== 'COMPLETED') {
        throw new Error('Expected INITIAL sync to complete');
      }
      expect(initialResult.failedLightIds).toEqual([]);
      expect(initialResult.activeLightId).toBeUndefined();

      await Promise.all([
        waitForMessageCount(deviceA, 2),
        waitForMessageCount(deviceB, 2),
      ]);
      const expectedSingleCycle: ReadonlyArray<RawMidiMessage> = [
        [NOTE_ON_CHANNEL_1_STATUS, 64, 96],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 12],
      ];
      expect(deviceA.receivedMessages).toEqual(expectedSingleCycle);
      expect(deviceB.receivedMessages).toEqual(expectedSingleCycle);

      const periodicResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(periodicResult.outcome).toBe('COMPLETED');

      await Promise.all([
        waitForMessageCount(deviceA, 4),
        waitForMessageCount(deviceB, 4),
      ]);
      const expectedTwoCycles: ReadonlyArray<RawMidiMessage> = [
        ...expectedSingleCycle,
        ...expectedSingleCycle,
      ];
      expect(deviceA.receivedMessages).toEqual(expectedTwoCycles);
      expect(deviceB.receivedMessages).toEqual(expectedTwoCycles);
      expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toHaveLength(2);
      expect(testSupport.hueBridgeStub.getCallsForLight('hue-light-3')).toEqual(
        [],
      );
    });

    it('suppresses matching [buttonId, ledOnVelocity] MIDI input during sync Self-Echo Suppression Window while allowing non-matching velocity and zero-velocity inputs (EARS 3.6, 3.7, 4.2)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
        readLedOnVelocity: () => '90',
        readLedOffVelocity: () => '0',
        readSelfEchoSuppressionMs: () => '500',
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });

      const syncResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        });
      expect(syncResult.outcome).toBe('COMPLETED');

      const syncMessages = await waitForMessageCount(virtualDevice, 2);
      expect(syncMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 90],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 0],
      ]);

      const hueCallsBeforeEcho =
        testSupport.hueBridgeStub.getRecordedCalls().length;
      const commandsBeforeEcho = (await testSupport.readCommandStore()).length;

      const echoResult = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(90)),
      );
      expect(echoResult).toEqual({
        outcome: 'IGNORED_SELF_ECHO',
        buttonId: ButtonId.create(64),
      });
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toHaveLength(
        hueCallsBeforeEcho,
      );
      expect(await testSupport.readCommandStore()).toHaveLength(
        commandsBeforeEcho,
      );

      const zeroVelocityResult =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
        );
      expect(zeroVelocityResult).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });

      const differentVelocityResult = await shortPressDimmableButton(
        testSupport,
        64,
        127,
      );
      expect(differentVelocityResult.commandKind).toBe(
        CommandKind.TOGGLE_LIGHT,
      );

      await waitForPersistedStatus(
        testSupport,
        differentVelocityResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
    });

    it('accepts matching sync MIDI input once the short Self-Echo Suppression Window expires and immediately when the window is 0 ms (EARS 3.6, 3.7, 4.2)', async () => {
      const shortWindowPrefix = createUniqueMidiPortPrefix();
      const shortWindowDevice = await createVirtualDevice(
        shortWindowPrefix,
        'short',
      );
      const shortWindowSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => shortWindowPrefix,
        readLedOnVelocity: () => '90',
        readSelfEchoSuppressionMs: () => '80',
      });

      await configureMappedLights(shortWindowSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });

      await shortWindowSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      });
      await waitForExactSignal(shortWindowDevice, [
        NOTE_ON_CHANNEL_1_STATUS,
        64,
        90,
      ]);

      const immediateEcho =
        await shortWindowSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(90)),
        );
      expect(immediateEcho).toEqual({
        outcome: 'IGNORED_SELF_ECHO',
        buttonId: ButtonId.create(64),
      });

      await waitForCondition(
        async () => {
          const result =
            await shortWindowSupport.receiveMidiInputUseCase.execute(
              NoteOnMessage.create(
                ButtonId.create(64),
                MidiVelocity.create(90),
              ),
            );
          return result.outcome === 'HOLD_PRESS_STARTED' ? result : undefined;
        },
        {
          timeoutMs: 2000,
          intervalMs: 10,
          description:
            'matching sync Note On (64, 90) to return HOLD_PRESS_STARTED after suppression window expires',
        },
      );
      const acceptedAfterWindow =
        await shortWindowSupport.receiveMidiInputUseCase.execute(
          NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
        );
      expect(acceptedAfterWindow.outcome).toBe('ACCEPTED');
      if (acceptedAfterWindow.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected Note Off release after sync suppression window to be ACCEPTED',
        );
      }
      expect(acceptedAfterWindow.commandKind).toBe(CommandKind.TOGGLE_LIGHT);
      await waitForPersistedStatus(
        shortWindowSupport,
        acceptedAfterWindow.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(
        shortWindowSupport.hueBridgeStub.getLightOnState('hue-light-1'),
      ).toBe(false);

      await shortWindowSupport.dispose();
      support = undefined;

      const disabledWindowPrefix = createUniqueMidiPortPrefix();
      const disabledWindowDevice = await createVirtualDevice(
        disabledWindowPrefix,
        'disabled',
      );
      const disabledWindowSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => disabledWindowPrefix,
        readLedOnVelocity: () => '90',
        readSelfEchoSuppressionMs: () => '0',
      });

      await configureMappedLights(disabledWindowSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });

      await disabledWindowSupport.synchronizeMappedLightStatesUseCase.execute({
        phase: LightStateSynchronizationPhase.INITIAL,
      });
      await waitForExactSignal(disabledWindowDevice, [
        NOTE_ON_CHANNEL_1_STATUS,
        64,
        90,
      ]);

      const immediateAccepted = await shortPressDimmableButton(
        disabledWindowSupport,
        64,
        90,
      );
      expect(immediateAccepted.commandKind).toBe(CommandKind.TOGGLE_LIGHT);
      await waitForPersistedStatus(
        disabledWindowSupport,
        immediateAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(
        disabledWindowSupport.hueBridgeStub.getLightOnState('hue-light-1'),
      ).toBe(false);
    });

    it('performs zero Hue Bridge queries and delivers zero MIDI Indicator Signals when active Button Mappings are empty while allowing future cycles (EARS 4.5)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
      });

      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
      ]);
      await testSupport.writeButtonMappingsFixture([]);
      testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');

      await testSupport.loadLightControlConfigurationUseCase.execute();
      await testSupport.loadPanelLedConfigurationUseCase.execute();

      const emptyResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        });
      expect(emptyResult.outcome).toBe('COMPLETED');
      if (emptyResult.outcome !== 'COMPLETED') {
        throw new Error('Expected empty-mapping sync to complete');
      }
      expect(emptyResult.synchronizedObservations).toEqual([]);
      expect(emptyResult.failedLightIds).toEqual([]);
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);
      expect(virtualDevice.receivedMessages).toEqual([]);

      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
      ]);
      await testSupport.loadLightControlConfigurationUseCase.execute();

      const nextResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(nextResult.outcome).toBe('COMPLETED');
      const messages = await waitForMessageCount(virtualDevice, 1);
      expect(messages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 64, 127]]);
    });

    it('still queries Hue Bridge, updates ActiveLight on external OFF -> ON during PERIODIC, sends zero MIDI signals, and records zero self-echo entries when zero Target MIDI Output Devices are connected (EARS 4.6)', async () => {
      const unmatchedFilter = createUniqueMidiPortPrefix(
        'midi-panel-feedback-sync-unmatched',
      );
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => unmatchedFilter,
        readLedOnVelocity: () => '90',
        readSelfEchoSuppressionMs: () => '500',
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: false,
      });

      const initialResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        });
      expect(initialResult.outcome).toBe('COMPLETED');
      if (initialResult.outcome !== 'COMPLETED') {
        throw new Error('Expected INITIAL sync to complete');
      }
      expect(initialResult.activeLightId).toBeUndefined();
      expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toHaveLength(1);
      expect(
        testSupport.hueBridgeStub
          .getRecordedCalls()
          .filter((call) => call.method === 'GET' && call.lightId !== undefined),
      ).toHaveLength(0);

      testSupport.hueBridgeStub.setDimmableLight('hue-light-1', true, 50, {
        name: 'Desk Lamp',
        minDimLevel: 5,
      });

      const periodicResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(periodicResult.outcome).toBe('COMPLETED');
      if (periodicResult.outcome !== 'COMPLETED') {
        throw new Error('Expected PERIODIC sync to complete');
      }
      expect(periodicResult.activeLightId?.value).toBe('hue-light-1');
      expect((await testSupport.getActiveLightSnapshot()).lightId).toBe(
        'hue-light-1',
      );

      // Verifies ActiveLight selection and drains the event bus well inside the 500 ms window.
      const intensityAccepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        intensityAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(
        60,
      );

      const immediateInput = await shortPressDimmableButton(
        testSupport,
        64,
        90,
      );
      expect(immediateInput.commandKind).toBe(CommandKind.TOGGLE_LIGHT);
      await waitForPersistedStatus(
        testSupport,
        immediateInput.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
    });

    it('isolates per-light bulk Hue Bridge failures during sync, delivers indicators for healthy mapped lights, and leaves subsequent toggle and intensity commands unaffected (EARS 4.7)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
        readLedOnVelocity: () => '110',
        readLedOffVelocity: () => '15',
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });
      testSupport.hueBridgeStub.omitLightFromBulkGet('hue-light-1');

      const syncResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        });
      expect(syncResult.outcome).toBe('COMPLETED');
      if (syncResult.outcome !== 'COMPLETED') {
        throw new Error('Expected sync with partial Hue failure to complete');
      }
      expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toHaveLength(1);
      expect(syncResult.failedLightIds.map((id) => id.value)).toEqual([
        'hue-light-1',
      ]);
      expect(
        syncResult.synchronizedObservations.map(
          (observation) => observation.buttonId.value,
        ),
      ).toEqual([127]);

      const syncMessages = await waitForMessageCount(virtualDevice, 1);
      expect(syncMessages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 127, 15]]);

      const toggleAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        toggleAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      const messagesAfterToggle = await waitForMessageCount(virtualDevice, 2);
      expect(messagesAfterToggle).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 127, 15],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 110],
      ]);

      const intensityAccepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        intensityAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightBrightness('hue-light-2')).toBe(
        70,
      );

      const recoveredToggle =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(64),
        });
      await waitForPersistedStatus(
        testSupport,
        recoveredToggle.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
    });

    it('isolates disconnected MIDI Output Device failures during sync, delivers indicators to remaining connected devices, and leaves subsequent toggle and intensity commands unaffected (EARS 4.8)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'device-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'device-b');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => portNamePrefix,
        readLedOnVelocity: () => '100',
        readLedOffVelocity: () => '10',
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });

      deviceA.close();
      await waitForPortUnregistered(deviceA.portName);

      const initialResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        });
      expect(initialResult.outcome).toBe('COMPLETED');

      const messagesAfterInitial = await waitForMessageCount(deviceB, 2);
      expect(messagesAfterInitial).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 100],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 10],
      ]);
      expect(deviceA.receivedMessages).toEqual([]);

      const periodicResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(periodicResult.outcome).toBe('COMPLETED');

      const messagesAfterPeriodic = await waitForMessageCount(deviceB, 4);
      expect(messagesAfterPeriodic).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 100],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 10],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 100],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 10],
      ]);
      expect(deviceA.receivedMessages).toEqual([]);

      const toggleAccepted =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        toggleAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(
        true,
      );

      const messagesAfterToggle = await waitForMessageCount(deviceB, 5);
      expect(messagesAfterToggle[4]).toEqual([
        NOTE_ON_CHANNEL_1_STATUS,
        127,
        100,
      ]);
      expect(deviceA.receivedMessages).toEqual([]);

      const intensityAccepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        intensityAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightBrightness('hue-light-2')).toBe(
        70,
      );
    });
  });

  describe('Light Reachability & Observed Light State during sync (EARS 4.2, 4.6, 4.9, 4.10)', () => {
    it('delivers ledOffVelocity for unreachable lights with on: true (connectivity_issue, disconnected, unidirectional_incoming), ledOnVelocity for reachable + on: true, and ledOffVelocity for reachable + on: false (EARS 4.2, 4.9)', async () => {
      const prefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(prefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => prefix,
        readLedOnVelocity: () => '96',
        readLedOffVelocity: () => '12',
      });

      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Light 1', isOn: true },
        { id: 'hue-light-2', name: 'Light 2', isOn: true },
        { id: 'hue-light-3', name: 'Light 3', isOn: true },
        { id: 'hue-light-4', name: 'Light 4', isOn: true },
      ]);
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Light 1' },
        { commandId: 65, name: 'Light 2' },
        { commandId: 66, name: 'Light 3' },
        { commandId: 127, name: 'Light 4' },
      ]);
      testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Light 1');
      testSupport.hueBridgeStub.setLight('hue-light-2', true, 'Light 2');
      testSupport.hueBridgeStub.setLight('hue-light-3', true, 'Light 3');
      testSupport.hueBridgeStub.setLight('hue-light-4', true, 'Light 4');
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
      testSupport.hueBridgeStub.setLightReachability(
        'hue-light-4',
        'connected',
      );

      await testSupport.loadLightControlConfigurationUseCase.execute();
      await testSupport.loadPanelLedConfigurationUseCase.execute();

      const initialResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        });
      expect(initialResult.outcome).toBe('COMPLETED');
      expect(await waitForMessageCount(virtualDevice, 4)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 12],
        [NOTE_ON_CHANNEL_1_STATUS, 65, 12],
        [NOTE_ON_CHANNEL_1_STATUS, 66, 12],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 96],
      ]);

      virtualDevice.clearMessages();
      testSupport.hueBridgeStub.setLightReachability(
        'hue-light-1',
        'connected',
      );
      testSupport.hueBridgeStub.setLight('hue-light-4', false, 'Light 4');
      testSupport.hueBridgeStub.setLightReachability(
        'hue-light-4',
        'connected',
      );

      const periodicResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(periodicResult.outcome).toBe('COMPLETED');
      expect(await waitForMessageCount(virtualDevice, 4)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 96],
        [NOTE_ON_CHANNEL_1_STATUS, 65, 12],
        [NOTE_ON_CHANNEL_1_STATUS, 66, 12],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 12],
      ]);
      expect(
        testSupport.hueBridgeStub.getZigbeeConnectivityCalls(),
      ).toHaveLength(2);
    });

    it('logs one warning per cycle and falls back to reported on.on on bulk /zigbee_connectivity HTTP 500 while isolating per-light bulk light failures, and logs per-light warnings on absent reachability (EARS 4.7, 4.10)', async () => {
      const prefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(prefix, 'main');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => prefix,
        readLedOnVelocity: () => '96',
        readLedOffVelocity: () => '12',
      });

      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
        { id: 'hue-light-2', name: 'Studio Ceiling', isOn: false },
        { id: 'hue-light-3', name: 'Accent Strip', isOn: true },
      ]);
      await testSupport.writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 65, name: 'Studio Ceiling' },
        { commandId: 127, name: 'Accent Strip' },
      ]);
      testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
      testSupport.hueBridgeStub.setLight(
        'hue-light-2',
        false,
        'Studio Ceiling',
      );
      testSupport.hueBridgeStub.setLight('hue-light-3', true, 'Accent Strip');

      await testSupport.loadLightControlConfigurationUseCase.execute();
      await testSupport.loadPanelLedConfigurationUseCase.execute();

      testSupport.hueBridgeStub.failNextZigbeeConnectivityGet({
        kind: 'HTTP_STATUS',
        statusCode: 500,
      });
      testSupport.hueBridgeStub.corruptLightInBulkGet('hue-light-3');
      testSupport.clearRecordedWarnings();

      const bulkFailResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        });
      expect(bulkFailResult.outcome).toBe('COMPLETED');
      if (bulkFailResult.outcome !== 'COMPLETED') {
        throw new Error('Expected sync with bulk reachability failure to complete');
      }
      expect(bulkFailResult.failedLightIds.map((id) => id.value)).toEqual([
        'hue-light-3',
      ]);
      expect(
        testSupport.hueBridgeStub.getZigbeeConnectivityCalls(),
      ).toHaveLength(1);
      expect(testSupport.hueBridgeStub.getLightsBulkCalls()).toHaveLength(1);
      expect(testSupport.recordedWarnings).toHaveLength(1);
      expect(await waitForMessageCount(virtualDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 96],
        [NOTE_ON_CHANNEL_1_STATUS, 65, 12],
      ]);

      virtualDevice.clearMessages();
      testSupport.hueBridgeStub.clearLights();
      testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
      testSupport.hueBridgeStub.setLight(
        'hue-light-2',
        false,
        'Studio Ceiling',
      );
      testSupport.hueBridgeStub.setLight('hue-light-3', true, 'Accent Strip');
      testSupport.hueBridgeStub.omitLightReachability(
        'hue-light-1',
        'MISSING_CONNECTIVITY_RECORD',
      );
      testSupport.hueBridgeStub.omitLightReachability(
        'hue-light-3',
        'MISSING_OWNER',
      );
      testSupport.clearRecordedWarnings();

      const absentResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(absentResult.outcome).toBe('COMPLETED');
      if (absentResult.outcome !== 'COMPLETED') {
        throw new Error('Expected sync with absent reachability to complete');
      }
      expect(absentResult.failedLightIds).toEqual([]);
      expect(testSupport.recordedWarnings).toHaveLength(2);
      expect(
        testSupport.recordedWarnings.some((w) => w.includes('hue-light-1')),
      ).toBe(true);
      expect(
        testSupport.recordedWarnings.some((w) => w.includes('hue-light-3')),
      ).toBe(true);
      expect(await waitForMessageCount(virtualDevice, 3)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 96],
        [NOTE_ON_CHANNEL_1_STATUS, 65, 12],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 96],
      ]);
    });

    it('omits MIDI delivery and self-echo while still tracking unreachable (ON -> OFF) then reconnected (OFF -> ON) Active Light promotion when zero Target MIDI Output Devices are connected (EARS 4.6, 4.9, 6.6)', async () => {
      const unmatchedFilter = createUniqueMidiPortPrefix(
        'reachability-unmatched',
      );
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => unmatchedFilter,
        readLedOnVelocity: () => '90',
        readSelfEchoSuppressionMs: () => '500',
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: true,
        light2InitialOn: false,
      });

      const initialResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        });
      expect(initialResult.outcome).toBe('COMPLETED');
      if (initialResult.outcome !== 'COMPLETED') {
        throw new Error('Expected INITIAL sync to complete');
      }
      expect(initialResult.activeLightId).toBeUndefined();

      testSupport.hueBridgeStub.setLightReachability(
        'hue-light-1',
        'disconnected',
      );
      const unreachableResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(unreachableResult.outcome).toBe('COMPLETED');
      if (unreachableResult.outcome !== 'COMPLETED') {
        throw new Error('Expected unreachable PERIODIC sync to complete');
      }
      expect(unreachableResult.activeLightId).toBeUndefined();

      testSupport.hueBridgeStub.setLightReachability(
        'hue-light-1',
        'connected',
      );
      const reconnectedResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(reconnectedResult.outcome).toBe('COMPLETED');
      if (reconnectedResult.outcome !== 'COMPLETED') {
        throw new Error('Expected reconnected PERIODIC sync to complete');
      }
      expect(reconnectedResult.activeLightId?.value).toBe('hue-light-1');

      const intensityAccepted =
        await testSupport.submitAdjustLightIntensityCommandUseCase.execute({
          direction: IntensityDirection.INCREASE,
        });
      await waitForIntensityPersistedStatus(
        testSupport,
        intensityAccepted.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(
        60,
      );

      const immediateInput = await shortPressDimmableButton(
        testSupport,
        64,
        90,
      );
      await waitForPersistedStatus(
        testSupport,
        immediateInput.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
    });
  });

  describe('Multi-button batch MIDI output delivery, disconnect pruning, and port teardown/re-init (EARS 3.1, 3.2, 3.4, 3.6, 4.2, 4.8)', () => {
    it('delivers 3-button batch sync in ascending ButtonId order across 2 devices with self-echo suppression, prunes a disconnected device across repeated cycles and toggles, and survives closeMidiOutputPorts() + re-initialization (EARS 3.1, 3.2, 3.4, 3.6, 4.2, 4.8)', async () => {
      const prefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(prefix, 'batch-a');
      const deviceB = await createVirtualDevice(prefix, 'batch-b');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        readTargetOutputDeviceFilter: () => prefix,
        readLedOnVelocity: () => '98',
        readLedOffVelocity: () => '14',
        readSelfEchoSuppressionMs: () => '2000',
      });

      await testSupport.writeLightCatalogFixture([
        { id: 'hue-light-1', name: 'Desk Lamp', isOn: true },
        { id: 'hue-light-2', name: 'Floor Lamp', isOn: false },
        { id: 'hue-light-3', name: 'Studio Ceiling', isOn: true },
      ]);
      await testSupport.writeButtonMappingsFixture([
        { commandId: 127, name: 'Studio Ceiling' },
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 65, name: 'Floor Lamp' },
      ]);
      testSupport.hueBridgeStub.setLight('hue-light-1', true, 'Desk Lamp');
      testSupport.hueBridgeStub.setLight('hue-light-2', false, 'Floor Lamp');
      testSupport.hueBridgeStub.setLight('hue-light-3', true, 'Studio Ceiling');

      await testSupport.loadLightControlConfigurationUseCase.execute();
      await testSupport.loadPanelLedConfigurationUseCase.execute();

      const expectedInitialBatch: ReadonlyArray<RawMidiMessage> = [
        [NOTE_ON_CHANNEL_1_STATUS, 64, 98],
        [NOTE_ON_CHANNEL_1_STATUS, 65, 14],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 98],
      ];

      const initialResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.INITIAL,
        });
      expect(initialResult.outcome).toBe('COMPLETED');
      const [initialA, initialB] = await Promise.all([
        waitForMessageCount(deviceA, 3),
        waitForMessageCount(deviceB, 3),
      ]);
      expect(initialA).toEqual(expectedInitialBatch);
      expect(initialB).toEqual(expectedInitialBatch);

      for (const [buttonValue, velocityValue] of [
        [64, 98],
        [65, 14],
        [127, 98],
      ] as const) {
        const echoResult = await testSupport.receiveMidiInputUseCase.execute(
          NoteOnMessage.create(
            ButtonId.create(buttonValue),
            MidiVelocity.create(velocityValue),
          ),
        );
        expect(echoResult.outcome).toBe('IGNORED_SELF_ECHO');
        if (echoResult.outcome === 'IGNORED_SELF_ECHO') {
          expect(echoResult.buttonId.value).toBe(buttonValue);
        }
      }

      deviceA.close();
      await waitForPortUnregistered(deviceA.portName);
      const countAAfterClose = deviceA.receivedMessages.length;

      for (let cycle = 0; cycle < 2; cycle += 1) {
        deviceB.clearMessages();
        const periodicResult =
          await testSupport.synchronizeMappedLightStatesUseCase.execute({
            phase: LightStateSynchronizationPhase.PERIODIC,
          });
        expect(periodicResult.outcome).toBe('COMPLETED');
        expect(await waitForMessageCount(deviceB, 3)).toEqual(
          expectedInitialBatch,
        );
        expect(deviceA.receivedMessages.length).toBe(countAAfterClose);
      }

      deviceB.clearMessages();
      const toggled =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(65),
        });
      await waitForPersistedStatus(
        testSupport,
        toggled.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-2')).toBe(
        true,
      );
      expect(await waitForMessageCount(deviceB, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 65, 98],
      ]);

      deviceB.clearMessages();
      testSupport.closeMidiOutputPorts();
      const closedSyncResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(closedSyncResult.outcome).toBe('COMPLETED');

      await testSupport.loadPanelLedConfigurationUseCase.execute();
      const reinitSyncResult =
        await testSupport.synchronizeMappedLightStatesUseCase.execute({
          phase: LightStateSynchronizationPhase.PERIODIC,
        });
      expect(reinitSyncResult.outcome).toBe('COMPLETED');
      expect(await waitForMessageCount(deviceB, 3)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 98],
        [NOTE_ON_CHANNEL_1_STATUS, 65, 98],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 98],
      ]);
    });
  });

  describe('Direct Hold-to-Dim turn-on indicator synchronization & self-echo suppression (EARS 2.1, 3.1, 3.3, 3.4, 3.6, 3.7, 4.3)', () => {
    const countRampStartLogs = (
      testSupport: MidiPanelFeedbackTestHarness,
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

    const waitForRampStarted = (
      testSupport: MidiPanelFeedbackTestHarness,
      lightId: string,
      baseline: number,
      description: string,
    ) =>
      waitForCondition(
        () => {
          const ramp = testSupport.hueBridgeStub.getActiveRamp(lightId);
          return ramp !== undefined &&
            countRampStartLogs(testSupport, lightId) > baseline
            ? ramp
            : undefined;
        },
        {
          timeoutMs: 2000,
          intervalMs: 10,
          description,
        },
      );

    const waitForRampStopped = async (
      testSupport: MidiPanelFeedbackTestHarness,
      lightId: string,
    ): Promise<void> => {
      await waitForCondition(
        () => testSupport.hueBridgeStub.getActiveRamp(lightId) === undefined,
        {
          timeoutMs: 2000,
          intervalMs: 10,
          description: `Hold-to-Dim ramp to stop on ${lightId}`,
        },
      );
    };

    it('illuminates all connected Target MIDI Output Devices with configured ledOnVelocity on Hold-to-Dim OFF -> ON even with sync interval 0 s, and emits zero signals on already-ON Hold-to-Dim (EARS 2.1, 3.1, 4.3)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'hold-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'hold-b');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
        rawHoldThresholdMs: '30',
        readLedOnVelocity: () => '94',
        readLedOffVelocity: () => '15',
        readLightStateSyncIntervalSeconds: () => '0',
      });

      await configureMappedLights(testSupport, {
        light1InitialOn: false,
        light2InitialOn: false,
      });
      const loadedConfig =
        await testSupport.getPanelLedConfigurationUseCase.execute();
      expect(loadedConfig.lightStateSynchronizationInterval.seconds).toBe(0);

      const offBaseline = countRampStartLogs(testSupport, 'hue-light-1');
      const pressOff = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(100)),
      );
      expect(pressOff.outcome).toBe('HOLD_PRESS_STARTED');

      await waitForRampStarted(
        testSupport,
        'hue-light-1',
        offBaseline,
        'Hold-to-Dim ramp to start on OFF hue-light-1',
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );

      const [messagesA, messagesB] = await Promise.all([
        waitForMessageCount(deviceA, 1),
        waitForMessageCount(deviceB, 1),
      ]);
      expect(messagesA).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 64, 94]]);
      expect(messagesB).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 64, 94]]);

      const releaseOff = await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );
      expect(releaseOff.outcome).toBe('HOLD_RAMP_STOPPED');
      await waitForRampStopped(testSupport, 'hue-light-1');
      expect(
        testSupport.hueBridgeStub.getActiveRamp('hue-light-1'),
      ).toBeUndefined();

      deviceA.clearMessages();
      deviceB.clearMessages();

      const onBaseline = countRampStartLogs(testSupport, 'hue-light-1');
      const pressOn = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(100)),
      );
      expect(pressOn.outcome).toBe('HOLD_PRESS_STARTED');

      await waitForRampStarted(
        testSupport,
        'hue-light-1',
        onBaseline,
        'Hold-to-Dim ramp to start on already-ON hue-light-1',
      );
      const releaseOn = await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );
      expect(releaseOn.outcome).toBe('HOLD_RAMP_STOPPED');
      await waitForRampStopped(testSupport, 'hue-light-1');

      const sentinel =
        await testSupport.submitToggleLightCommandUseCase.execute({
          buttonId: ButtonId.create(127),
        });
      await waitForPersistedStatus(
        testSupport,
        sentinel.commandId.value,
        CommandStatus.PROCESSED,
      );

      const [afterOnA, afterOnB] = await Promise.all([
        waitForExactSignal(deviceA, [NOTE_ON_CHANNEL_1_STATUS, 127, 94]),
        waitForExactSignal(deviceB, [NOTE_ON_CHANNEL_1_STATUS, 127, 94]),
      ]);
      expect(afterOnA).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 127, 94]]);
      expect(afterOnB).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 127, 94]]);
    });

    it('safely ignores Hold-to-Dim turn-on indicator updates with zero connected Target MIDI Output Devices without recording self-echo or impairing Hue ramp (EARS 3.3)', async () => {
      const emptyPrefix = createUniqueMidiPortPrefix('hold-empty');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: emptyPrefix,
        rawHoldThresholdMs: '30',
        readLedOnVelocity: () => '99',
        readSelfEchoSuppressionMs: () => '2000',
        readLightStateSyncIntervalSeconds: () => '0',
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });

      const baseline = countRampStartLogs(testSupport, 'hue-light-1');
      const press = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(100)),
      );
      expect(press.outcome).toBe('HOLD_PRESS_STARTED');

      await waitForRampStarted(
        testSupport,
        'hue-light-1',
        baseline,
        'Hold-to-Dim ramp with zero connected MIDI outputs',
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );

      const release = await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );
      expect(release.outcome).toBe('HOLD_RAMP_STOPPED');
      await waitForRampStopped(testSupport, 'hue-light-1');

      const followUp = await shortPressDimmableButton(testSupport, 64, 99);
      await waitForPersistedStatus(
        testSupport,
        followUp.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
    });

    it('isolates disconnected MIDI Output Device during Hold-to-Dim turn-on so remaining device receives [0x90, 64, ledOnVelocity] and Hue ramp continues cleanly (EARS 3.4)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'hold-fault-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'hold-fault-b');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
        rawHoldThresholdMs: '30',
        readLedOnVelocity: () => '102',
        readLightStateSyncIntervalSeconds: () => '0',
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });
      deviceA.close();
      await waitForPortUnregistered(deviceA.portName);

      const baseline = countRampStartLogs(testSupport, 'hue-light-1');
      const press = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(100)),
      );
      expect(press.outcome).toBe('HOLD_PRESS_STARTED');

      await waitForRampStarted(
        testSupport,
        'hue-light-1',
        baseline,
        'Hold-to-Dim ramp after deviceA disconnect',
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        true,
      );
      expect(await waitForMessageCount(deviceB, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 102],
      ]);
      expect(deviceA.receivedMessages).toEqual([]);

      const release = await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );
      expect(release.outcome).toBe('HOLD_RAMP_STOPPED');
      await waitForRampStopped(testSupport, 'hue-light-1');
      expect(
        testSupport.hueBridgeStub.getActiveRamp('hue-light-1'),
      ).toBeUndefined();
    });

    it('suppresses matching positive-velocity self-echo after Hold-to-Dim turn-on without starting press tracking or a ramp, while non-matching velocity and 0 ms window proceed normally (EARS 3.6, 3.7)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'echo');
      const testSupport = await createSupport({
        midiOutputEnabled: true,
        midiOutputPortNamePrefix: portNamePrefix,
        rawHoldThresholdMs: '30',
        readLedOnVelocity: () => '108',
        readSelfEchoSuppressionMs: () => '2000',
        readLightStateSyncIntervalSeconds: () => '0',
      });

      await configureMappedLights(testSupport, { light1InitialOn: false });

      const echoBaseline = countRampStartLogs(testSupport, 'hue-light-1');
      const press = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(80)),
      );
      expect(press.outcome).toBe('HOLD_PRESS_STARTED');

      await waitForRampStarted(
        testSupport,
        'hue-light-1',
        echoBaseline,
        'Hold-to-Dim ramp to start before self-echo check',
      );
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 108],
      ]);

      const release = await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );
      expect(release.outcome).toBe('HOLD_RAMP_STOPPED');
      await waitForRampStopped(testSupport, 'hue-light-1');
      testSupport.hueBridgeStub.clearRecordedCalls();

      const echo = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(108)),
      );
      expect(echo.outcome).toBe('IGNORED_SELF_ECHO');
      if (echo.outcome === 'IGNORED_SELF_ECHO') {
        expect(echo.buttonId.value).toBe(64);
      }

      const postEchoRelease = await testSupport.receiveMidiInputUseCase.execute(
        NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
      );
      expect(postEchoRelease).toEqual({ outcome: 'IGNORED_NON_TRIGGERING' });
      expect(
        testSupport.hueBridgeStub.getActiveRamp('hue-light-1'),
      ).toBeUndefined();
      expect(testSupport.hueBridgeStub.getRecordedCalls()).toEqual([]);

      const nonMatching = await shortPressDimmableButton(testSupport, 64, 75);
      await waitForPersistedStatus(
        testSupport,
        nonMatching.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );

      testSupport.setPanelLedConfigOverrides({
        readLedOnVelocity: () => '112',
        readSelfEchoSuppressionMs: () => '0',
        readLightStateSyncIntervalSeconds: () => '0',
      });
      await testSupport.loadPanelLedConfigurationUseCase.execute();
      virtualDevice.clearMessages();

      const zeroWindowBaseline = countRampStartLogs(testSupport, 'hue-light-1');
      const pressZeroWindow = await testSupport.receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(80)),
      );
      expect(pressZeroWindow.outcome).toBe('HOLD_PRESS_STARTED');
      await waitForRampStarted(
        testSupport,
        'hue-light-1',
        zeroWindowBaseline,
        'Hold-to-Dim ramp under 0 ms suppression window',
      );
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 112],
      ]);

      const releaseZeroWindow =
        await testSupport.receiveMidiInputUseCase.execute(
          NoteOffMessage.create(ButtonId.create(64), MidiVelocity.create(0)),
        );
      expect(releaseZeroWindow.outcome).toBe('HOLD_RAMP_STOPPED');
      await waitForRampStopped(testSupport, 'hue-light-1');

      const unsuppressed = await shortPressDimmableButton(testSupport, 64, 112);
      await waitForPersistedStatus(
        testSupport,
        unsuppressed.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(testSupport.hueBridgeStub.getLightOnState('hue-light-1')).toBe(
        false,
      );
    });
  });
});
