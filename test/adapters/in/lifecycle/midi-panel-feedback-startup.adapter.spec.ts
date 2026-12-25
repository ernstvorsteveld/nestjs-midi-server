import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import type { App } from 'supertest/types';
import type {
  CommandAcceptedResponsePayload,
  ErrorResponsePayload,
} from '../../../../generated/openapi/midi-server-api';
import { MidiHardwareInputAdapter } from '../../../../src/adapters/in/midi/midi-hardware-input.adapter';
import { AppModule } from '../../../../src/app.module';
import { NoteOnMessage } from '../../../../src/domain/model/light-control/midi-input.vo';
import { ButtonId } from '../../../../src/domain/model/shared/button-id.vo';
import { CommandKind } from '../../../../src/domain/model/shared/command-kind.vo';
import { CommandStatus } from '../../../../src/domain/model/shared/command-status.vo';
import { MidiVelocity } from '../../../../src/domain/model/shared/midi-velocity.vo';
import {
  RECEIVE_MIDI_INPUT_USE_CASE,
  type ReceiveMidiInputUseCase,
} from '../../../../src/ports/in/light-control/receive-midi-input.use-case';
import {
  LOAD_PANEL_LED_CONFIGURATION_USE_CASE,
  type LoadPanelLedConfigurationUseCase,
} from '../../../../src/ports/in/midi-panel-feedback/load-panel-led-configuration.use-case';
import type {
  ButtonMappingFixtureEntry,
  LightCatalogFixtureEntry,
  PersistedToggleLightCommandRecord,
} from '../../../support/fixtures';
import { waitForCondition } from '../../../support/polling';
import { HueBridgeHttpStub } from '../../../support/hue-bridge-http-stub';
import {
  acquireVirtualMidiSuiteLock,
  createUniqueMidiPortPrefix,
  MidiVirtualDeviceStub,
  type RawMidiMessage,
  releaseVirtualMidiSuiteLock,
  waitForPortUnregistered,
} from '../../../support/midi-virtual-device-stub';

const NOTE_ON_CHANNEL_1_STATUS = 0x90;
const MIDI_SIGNAL_POLL_TIMEOUT_MS = 2000;

const MANAGED_ENV_KEYS = [
  'MIDI_ENABLED',
  'MIDI_OUTPUT_ENABLED',
  'MIDI_OUTPUT_PORT_NAME_PREFIX',
  'MIDI_PANEL_OUTPUT_DEVICE_FILTER',
  'MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS',
  'MIDI_PANEL_LED_ON_VELOCITY',
  'MIDI_PANEL_LED_OFF_VELOCITY',
  'LIGHT_CATALOG_FILE_PATH',
  'BUTTON_MAPPINGS_FILE_PATH',
  'COMMAND_STORE_FILE_PATH',
  'INTENSITY_COMMAND_STORE_FILE_PATH',
  'HUE_BRIDGE_HOST',
  'HUE_APPLICATION_KEY',
] as const;

type ManagedEnvKey = (typeof MANAGED_ENV_KEYS)[number];

interface BootApplicationOptions {
  readonly midiOutputEnabled?: string;
  readonly midiOutputPortNamePrefix?: string;
  readonly midiPanelOutputDeviceFilter?: string;
  readonly midiPanelSelfEchoSuppressionMs?: string;
  readonly midiPanelLedOnVelocity?: string;
  readonly midiPanelLedOffVelocity?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNodeErrorWithCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { readonly code?: unknown }).code === code
  );
}

function assertCommandAcceptedResponsePayload(
  body: unknown,
): CommandAcceptedResponsePayload {
  expect(isRecord(body)).toBe(true);
  const record = body as Record<string, unknown>;
  expect(typeof record.commandId).toBe('string');
  expect(typeof record.timestamp).toBe('string');
  return {
    commandId: record.commandId as string,
    timestamp: record.timestamp as string,
  };
}

function assertErrorResponsePayload(
  body: unknown,
  expectedErrorCode: string,
): ErrorResponsePayload {
  expect(isRecord(body)).toBe(true);
  const record = body as Record<string, unknown>;
  expect(Array.isArray(record.errors)).toBe(true);
  const errors = record.errors as ReadonlyArray<Record<string, unknown>>;
  expect(errors.length).toBeGreaterThanOrEqual(1);
  expect(errors[0].errorCode).toBe(expectedErrorCode);
  return body as ErrorResponsePayload;
}

describe('MIDI Panel Feedback (Real AppModule Lifecycle & HTTP Integration)', () => {
  beforeAll(async () => {
    await acquireVirtualMidiSuiteLock();
  }, 60_000);

  afterAll(async () => {
    await releaseVirtualMidiSuiteLock();
  });

  const hueApplicationKey = 'midi-panel-feedback-app-test-key';

  let savedEnv: Partial<Record<ManagedEnvKey, string | undefined>> = {};
  let tempDir: string | undefined;
  let lightCatalogFilePath: string | undefined;
  let buttonMappingsFilePath: string | undefined;
  let commandStoreFilePath: string | undefined;
  let intensityCommandStoreFilePath: string | undefined;
  let hueBridgeStub: HueBridgeHttpStub | undefined;
  let app: INestApplication<App> | undefined;
  const activeVirtualDevices: MidiVirtualDeviceStub[] = [];

  const requireTestEnv = (): {
    readonly tempDir: string;
    readonly lightCatalogFilePath: string;
    readonly buttonMappingsFilePath: string;
    readonly commandStoreFilePath: string;
    readonly intensityCommandStoreFilePath: string;
    readonly hueBridgeStub: HueBridgeHttpStub;
  } => {
    if (
      tempDir === undefined ||
      lightCatalogFilePath === undefined ||
      buttonMappingsFilePath === undefined ||
      commandStoreFilePath === undefined ||
      intensityCommandStoreFilePath === undefined ||
      hueBridgeStub === undefined
    ) {
      throw new Error('Test environment was not initialized');
    }
    return {
      tempDir,
      lightCatalogFilePath,
      buttonMappingsFilePath,
      commandStoreFilePath,
      intensityCommandStoreFilePath,
      hueBridgeStub,
    };
  };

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

  const writeLightCatalogFixture = async (
    lights: ReadonlyArray<LightCatalogFixtureEntry>,
  ): Promise<void> => {
    const env = requireTestEnv();
    const payload = {
      errors: [],
      data: lights.map((light) => ({
        id: light.id,
        metadata: {
          name: light.name,
        },
        on: {
          on: light.isOn ?? false,
        },
        type: 'light',
      })),
    };
    await writeFile(
      env.lightCatalogFilePath,
      JSON.stringify(payload, null, 2),
      'utf-8',
    );
  };

  const writeButtonMappingsFixture = async (
    mappings: ReadonlyArray<ButtonMappingFixtureEntry>,
  ): Promise<void> => {
    const env = requireTestEnv();
    const payload = mappings.map((mapping) => ({
      commandId: String(mapping.commandId),
      deviceId: mapping.deviceId ?? '',
      name: mapping.name,
    }));
    await writeFile(
      env.buttonMappingsFilePath,
      JSON.stringify(payload, null, 2),
      'utf-8',
    );
  };

  const configureStandardCatalogAndMappings = async (
    options: {
      readonly light1InitialOn?: boolean;
      readonly light2InitialOn?: boolean;
    } = {},
  ): Promise<void> => {
    const env = requireTestEnv();
    const light1InitialOn = options.light1InitialOn ?? false;
    const light2InitialOn = options.light2InitialOn ?? false;

    await writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: light1InitialOn },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: light2InitialOn },
    ]);
    await writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 127, name: 'Studio Ceiling' },
    ]);

    env.hueBridgeStub.setLight('hue-light-1', light1InitialOn, 'Desk Lamp');
    env.hueBridgeStub.setLight(
      'hue-light-2',
      light2InitialOn,
      'Studio Ceiling',
    );
  };

  const seedCommandStore = async (
    records: ReadonlyArray<PersistedToggleLightCommandRecord>,
  ): Promise<void> => {
    const env = requireTestEnv();
    await writeFile(
      env.commandStoreFilePath,
      JSON.stringify(records, null, 2),
      'utf-8',
    );
  };

  const readCommandStore = async (): Promise<
    ReadonlyArray<PersistedToggleLightCommandRecord>
  > => {
    const env = requireTestEnv();
    try {
      const raw = await readFile(env.commandStoreFilePath, 'utf-8');
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error(
          `Expected JSON array in ${env.commandStoreFilePath}, received ${typeof parsed}`,
        );
      }
      return parsed as ReadonlyArray<PersistedToggleLightCommandRecord>;
    } catch (error: unknown) {
      if (isNodeErrorWithCode(error, 'ENOENT')) {
        return [];
      }
      throw error;
    }
  };

  const findPersistedCommand = async (
    commandId: string,
  ): Promise<PersistedToggleLightCommandRecord | undefined> => {
    const records = await readCommandStore();
    return records.find((record) => record.commandId === commandId);
  };

  const waitForPersistedStatus = async (
    commandId: string,
    expectedStatus: CommandStatus,
  ): Promise<PersistedToggleLightCommandRecord> => {
    return waitForCondition(
      async () => {
        const persisted = await findPersistedCommand(commandId);
        return persisted?.status === expectedStatus ? persisted : undefined;
      },
      {
        timeoutMs: 3000,
        description: `command ${commandId} to reach status ${expectedStatus}`,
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

  const bootApplication = async (
    options: BootApplicationOptions = {},
  ): Promise<INestApplication<App>> => {
    const env = requireTestEnv();
    process.env.MIDI_ENABLED = 'false';
    process.env.MIDI_OUTPUT_ENABLED = options.midiOutputEnabled ?? 'true';
    process.env.LIGHT_CATALOG_FILE_PATH = env.lightCatalogFilePath;
    process.env.BUTTON_MAPPINGS_FILE_PATH = env.buttonMappingsFilePath;
    process.env.COMMAND_STORE_FILE_PATH = env.commandStoreFilePath;
    process.env.INTENSITY_COMMAND_STORE_FILE_PATH =
      env.intensityCommandStoreFilePath;
    process.env.HUE_BRIDGE_HOST = env.hueBridgeStub.baseUrl;
    process.env.HUE_APPLICATION_KEY = env.hueBridgeStub.expectedApplicationKey;

    if (options.midiOutputPortNamePrefix !== undefined) {
      process.env.MIDI_OUTPUT_PORT_NAME_PREFIX =
        options.midiOutputPortNamePrefix;
    } else {
      delete process.env.MIDI_OUTPUT_PORT_NAME_PREFIX;
    }

    if (options.midiPanelOutputDeviceFilter !== undefined) {
      process.env.MIDI_PANEL_OUTPUT_DEVICE_FILTER =
        options.midiPanelOutputDeviceFilter;
    } else {
      delete process.env.MIDI_PANEL_OUTPUT_DEVICE_FILTER;
    }

    if (options.midiPanelSelfEchoSuppressionMs !== undefined) {
      process.env.MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS =
        options.midiPanelSelfEchoSuppressionMs;
    } else {
      delete process.env.MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS;
    }

    if (options.midiPanelLedOnVelocity !== undefined) {
      process.env.MIDI_PANEL_LED_ON_VELOCITY = options.midiPanelLedOnVelocity;
    } else {
      delete process.env.MIDI_PANEL_LED_ON_VELOCITY;
    }

    if (options.midiPanelLedOffVelocity !== undefined) {
      process.env.MIDI_PANEL_LED_OFF_VELOCITY = options.midiPanelLedOffVelocity;
    } else {
      delete process.env.MIDI_PANEL_LED_OFF_VELOCITY;
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const nestApp: INestApplication<App> = moduleRef.createNestApplication();
    await nestApp.init();
    app = nestApp;
    return nestApp;
  };

  const postFlipAndWaitStatus = async (
    nestApp: INestApplication<App>,
    buttonId: number,
    expectedStatus: CommandStatus = CommandStatus.PROCESSED,
  ): Promise<PersistedToggleLightCommandRecord> => {
    const response = await request(nestApp.getHttpServer())
      .post('/midi/flip')
      .send({ buttonId })
      .expect(202)
      .expect('Content-Type', /application\/json/);

    const accepted = assertCommandAcceptedResponsePayload(response.body);
    return waitForPersistedStatus(accepted.commandId, expectedStatus);
  };

  beforeEach(async () => {
    savedEnv = {};
    for (const key of MANAGED_ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }

    tempDir = await mkdtemp(join(tmpdir(), 'midi-panel-feedback-app-test-'));
    lightCatalogFilePath = join(tempDir, 'device-info.json');
    buttonMappingsFilePath = join(tempDir, 'device-mappings.json');
    commandStoreFilePath = join(tempDir, 'toggle-light-commands.json');
    intensityCommandStoreFilePath = join(
      tempDir,
      'adjust-light-intensity-commands.json',
    );

    hueBridgeStub = new HueBridgeHttpStub({
      expectedApplicationKey: hueApplicationKey,
    });
    await hueBridgeStub.start();
  });

  afterEach(async () => {
    try {
      if (app !== undefined) {
        await app.close();
        app = undefined;
      }
    } finally {
      const devicesToCleanup = activeVirtualDevices.splice(0);
      for (const device of devicesToCleanup) {
        device.close();
        await waitForPortUnregistered(device.portName);
      }

      if (hueBridgeStub !== undefined) {
        await hueBridgeStub.stop();
        hueBridgeStub = undefined;
      }

      if (tempDir !== undefined) {
        await rm(tempDir, { recursive: true, force: true });
        tempDir = undefined;
      }

      lightCatalogFilePath = undefined;
      buttonMappingsFilePath = undefined;
      commandStoreFilePath = undefined;
      intensityCommandStoreFilePath = undefined;

      for (const key of MANAGED_ENV_KEYS) {
        const previousValue = savedEnv[key];
        if (previousValue === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = previousValue;
        }
      }
      savedEnv = {};
    }
  });

  describe('Startup Panel LED Configuration env loading & independent fallbacks (EARS 1.1, 1.2, 1.3)', () => {
    it('uses default velocities (127 ON / 0 OFF) when MIDI_PANEL_LED_ON_VELOCITY and MIDI_PANEL_LED_OFF_VELOCITY are omitted (EARS 1.1)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: portNamePrefix,
      });

      await postFlipAndWaitStatus(nestApp, 64);
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
      ]);

      await postFlipAndWaitStatus(nestApp, 64);
      expect(await waitForMessageCount(virtualDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
    });

    it('loads custom MIDI_PANEL_LED_ON_VELOCITY (77) and MIDI_PANEL_LED_OFF_VELOCITY (11) at startup (EARS 1.1)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: portNamePrefix,
        midiPanelLedOnVelocity: '77',
        midiPanelLedOffVelocity: '11',
      });

      await postFlipAndWaitStatus(nestApp, 64);
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 77],
      ]);

      await postFlipAndWaitStatus(nestApp, 64);
      expect(await waitForMessageCount(virtualDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 77],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 11],
      ]);
    });

    it('falls back to default LED On Velocity (127) when MIDI_PANEL_LED_ON_VELOCITY is invalid ("999") while preserving valid MIDI_PANEL_LED_OFF_VELOCITY (19) (EARS 1.2)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: portNamePrefix,
        midiPanelLedOnVelocity: '999',
        midiPanelLedOffVelocity: '19',
      });

      await postFlipAndWaitStatus(nestApp, 64);
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
      ]);

      await postFlipAndWaitStatus(nestApp, 64);
      expect(await waitForMessageCount(virtualDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 19],
      ]);
    });

    it('falls back to default LED Off Velocity (0) when MIDI_PANEL_LED_OFF_VELOCITY is invalid ("nope") while preserving valid MIDI_PANEL_LED_ON_VELOCITY (83) (EARS 1.3)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: portNamePrefix,
        midiPanelLedOnVelocity: '83',
        midiPanelLedOffVelocity: 'nope',
      });

      await postFlipAndWaitStatus(nestApp, 64);
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 83],
      ]);

      await postFlipAndWaitStatus(nestApp, 64);
      expect(await waitForMessageCount(virtualDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 83],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
    });
  });

  describe('Two-phase OnModuleInit -> OnApplicationBootstrap startup ordering (EARS 1.1, 2.1, 2.2, 3.1)', () => {
    it('loads LightCatalog, PanelLedConfiguration, and opens MIDI output ports in OnModuleInit strictly before replaying a pre-seeded PENDING ToggleLightCommand in OnApplicationBootstrap (EARS 1.1, 2.1, 2.2, 3.1)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'device-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'device-b');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const pendingCommandId = '44444444-4444-4444-8444-444444444444';
      await seedCommandStore([
        {
          commandId: pendingCommandId,
          buttonId: 64,
          createdAt: '2026-01-15T10:00:00.000Z',
          status: CommandStatus.PENDING,
        },
      ]);

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: portNamePrefix,
        midiPanelLedOnVelocity: '91',
        midiPanelLedOffVelocity: '7',
      });
      const env = requireTestEnv();

      const processed = await waitForPersistedStatus(
        pendingCommandId,
        CommandStatus.PROCESSED,
      );
      expect(processed.status).toBe(CommandStatus.PROCESSED);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);

      await Promise.all([
        waitForMessageCount(deviceA, 1),
        waitForMessageCount(deviceB, 1),
      ]);

      expect(deviceA.receivedMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 91],
      ]);
      expect(deviceB.receivedMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 91],
      ]);

      // Follow-up OFF toggle confirms configured LED Off Velocity (7) is active after bootstrap.
      await postFlipAndWaitStatus(nestApp, 64);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);

      await Promise.all([
        waitForMessageCount(deviceA, 2),
        waitForMessageCount(deviceB, 2),
      ]);

      const expectedSequence: ReadonlyArray<RawMidiMessage> = [
        [NOTE_ON_CHANNEL_1_STATUS, 64, 91],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 7],
      ];
      expect(deviceA.receivedMessages).toEqual(expectedSequence);
      expect(deviceB.receivedMessages).toEqual(expectedSequence);
    });
  });

  describe('HTTP POST /midi/flip multi-device broadcast and suppression on failures/rejections (EARS 2.1, 2.2, 2.3, 2.4, 3.1)', () => {
    it('broadcasts [0x90, 64, onVel] and [0x90, 64, offVel] across multiple connected virtual MIDI devices on HTTP POST /midi/flip toggles (EARS 2.1, 2.2, 3.1)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'device-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'device-b');
      const deviceC = await createVirtualDevice(portNamePrefix, 'device-c');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: portNamePrefix,
        midiPanelLedOnVelocity: '104',
        midiPanelLedOffVelocity: '6',
      });
      const env = requireTestEnv();

      await postFlipAndWaitStatus(nestApp, 64);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);

      await Promise.all([
        waitForMessageCount(deviceA, 1),
        waitForMessageCount(deviceB, 1),
        waitForMessageCount(deviceC, 1),
      ]);

      expect(deviceA.receivedMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 104],
      ]);
      expect(deviceB.receivedMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 104],
      ]);
      expect(deviceC.receivedMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 104],
      ]);

      await postFlipAndWaitStatus(nestApp, 64);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);

      await Promise.all([
        waitForMessageCount(deviceA, 2),
        waitForMessageCount(deviceB, 2),
        waitForMessageCount(deviceC, 2),
      ]);

      const expectedSequence: ReadonlyArray<RawMidiMessage> = [
        [NOTE_ON_CHANNEL_1_STATUS, 64, 104],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 6],
      ];
      expect(deviceA.receivedMessages).toEqual(expectedSequence);
      expect(deviceB.receivedMessages).toEqual(expectedSequence);
      expect(deviceC.receivedMessages).toEqual(expectedSequence);
    });

    it('emits zero Note On Indicator Signals when Hue Bridge PUT fails (500) during POST /midi/flip execution (EARS 2.3)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({
        light1InitialOn: false,
        light2InitialOn: false,
      });

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: portNamePrefix,
      });
      const env = requireTestEnv();

      env.hueBridgeStub.failNextPut('hue-light-1', {
        kind: 'HTTP_STATUS',
        statusCode: 500,
      });

      const failed = await postFlipAndWaitStatus(
        nestApp,
        64,
        CommandStatus.FAILED,
      );
      expect(failed.status).toBe(CommandStatus.FAILED);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);

      // Sentinel toggle on button 127 proves zero signals were emitted for the failed command.
      await postFlipAndWaitStatus(nestApp, 127, CommandStatus.PROCESSED);
      const messages = await waitForExactSignal(virtualDevice, [
        NOTE_ON_CHANNEL_1_STATUS,
        127,
        127,
      ]);
      expect(messages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 127, 127]]);
    });

    it('emits zero Note On Indicator Signals on rejected HTTP POST /midi/flip requests (400 invalid and 404 unmapped) (EARS 2.4)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({
        light1InitialOn: false,
        light2InitialOn: false,
      });

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: portNamePrefix,
      });

      const invalidResponse = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 128 })
        .expect(400)
        .expect('Content-Type', /application\/json/);
      assertErrorResponsePayload(
        invalidResponse.body,
        'INVALID_BUTTON_IDENTIFIER',
      );

      const unmappedResponse = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 99 })
        .expect(404)
        .expect('Content-Type', /application\/json/);
      assertErrorResponsePayload(
        unmappedResponse.body,
        'BUTTON_MAPPING_NOT_FOUND',
      );

      // Sentinel toggle on button 127 proves neither rejected HTTP request emitted any signal.
      await postFlipAndWaitStatus(nestApp, 127, CommandStatus.PROCESSED);
      const messages = await waitForExactSignal(virtualDevice, [
        NOTE_ON_CHANNEL_1_STATUS,
        127,
        127,
      ]);
      expect(messages).toEqual([[NOTE_ON_CHANNEL_1_STATUS, 127, 127]]);
    });
  });

  describe('Zero connected MIDI Output Devices, disconnect fault isolation, and clean shutdown (EARS 3.2, 3.3, 3.4)', () => {
    it('boots cleanly with MIDI_OUTPUT_ENABLED=true and 0 matching MIDI output devices while POST /midi/flip still updates Hue Bridge and persists PROCESSED (EARS 3.2, 3.3)', async () => {
      const unmatchedPortNamePrefix = createUniqueMidiPortPrefix(
        'midi-panel-feedback-app-unmatched',
      );
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiOutputEnabled: 'true',
        midiOutputPortNamePrefix: unmatchedPortNamePrefix,
      });
      const env = requireTestEnv();

      const firstProcessed = await postFlipAndWaitStatus(
        nestApp,
        64,
        CommandStatus.PROCESSED,
      );
      expect(firstProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(firstProcessed.failedAt).toBeUndefined();
      expect(firstProcessed.failureReason).toBeUndefined();
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);

      const secondProcessed = await postFlipAndWaitStatus(
        nestApp,
        64,
        CommandStatus.PROCESSED,
      );
      expect(secondProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(secondProcessed.failedAt).toBeUndefined();
      expect(secondProcessed.failureReason).toBeUndefined();
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);
    });

    it('isolates disconnected device A failure so device B still receives POST /midi/flip updates and subsequent toggles continue delivering while Hue Bridge and PROCESSED status stay intact (EARS 3.4)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const deviceA = await createVirtualDevice(portNamePrefix, 'device-a');
      const deviceB = await createVirtualDevice(portNamePrefix, 'device-b');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: portNamePrefix,
        midiPanelLedOnVelocity: '96',
        midiPanelLedOffVelocity: '14',
      });
      const env = requireTestEnv();

      // Disconnect virtual device A before HTTP toggle and wait deterministically for OS removal.
      deviceA.close();
      await waitForPortUnregistered(deviceA.portName);

      const firstProcessed = await postFlipAndWaitStatus(
        nestApp,
        64,
        CommandStatus.PROCESSED,
      );
      expect(firstProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(firstProcessed.failedAt).toBeUndefined();
      expect(firstProcessed.failureReason).toBeUndefined();
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);

      expect(await waitForMessageCount(deviceB, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 96],
      ]);
      expect(deviceA.receivedMessages).toEqual([]);

      // Subsequent POST /midi/flip continues delivering to remaining connected device B.
      const secondProcessed = await postFlipAndWaitStatus(
        nestApp,
        64,
        CommandStatus.PROCESSED,
      );
      expect(secondProcessed.status).toBe(CommandStatus.PROCESSED);
      expect(secondProcessed.failedAt).toBeUndefined();
      expect(secondProcessed.failureReason).toBeUndefined();
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);

      expect(await waitForMessageCount(deviceB, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 96],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 14],
      ]);
      expect(deviceA.receivedMessages).toEqual([]);
    });

    it('closes native MIDI output ports cleanly on app.close() (OnModuleDestroy) without error', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: portNamePrefix,
      });

      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
      ]);

      app = undefined;
      await expect(nestApp.close()).resolves.toBeUndefined();
    });
  });

  describe('Target MIDI Output Device filtering & default OS loopback exclusion (EARS 1.4, 3.1)', () => {
    it('applies MIDI_PANEL_OUTPUT_DEVICE_FILTER case-insensitive mid-string substring filtering and gives it precedence over MIDI_OUTPUT_PORT_NAME_PREFIX when both are set (EARS 1.4, 3.1)', async () => {
      const prefix = createUniqueMidiPortPrefix();
      const matchingDevice = await createNamedVirtualDevice(
        `Launchpad ${prefix}-LP-MIDI Port`,
      );
      const excludedDevice = await createNamedVirtualDevice(
        `Launchpad ${prefix}-LP-DAW Port`,
      );
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiPanelOutputDeviceFilter: `${prefix.toUpperCase()}-lp-midi`,
        midiOutputPortNamePrefix: `Launchpad ${prefix}-LP-DAW`,
      });

      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);
      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);

      expect(await waitForMessageCount(matchingDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
      expect(excludedDevice.receivedMessages).toEqual([]);

      const loadPanelLedConfigurationUseCase =
        nestApp.get<LoadPanelLedConfigurationUseCase>(
          LOAD_PANEL_LED_CONFIGURATION_USE_CASE,
        );
      const loadedConfig = await loadPanelLedConfigurationUseCase.execute();
      expect(loadedConfig.targetOutputDeviceFilter?.value).toBe(
        `${prefix.toUpperCase()}-lp-midi`,
      );
    });

    it('falls back backward-compatibly to MIDI_OUTPUT_PORT_NAME_PREFIX when MIDI_PANEL_OUTPUT_DEVICE_FILTER is omitted (EARS 1.4, 3.1)', async () => {
      const matchingPrefix = createUniqueMidiPortPrefix();
      const otherPrefix = createUniqueMidiPortPrefix();
      const matchingDevice = await createVirtualDevice(matchingPrefix, 'main');
      const otherDevice = await createVirtualDevice(otherPrefix, 'other');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiOutputPortNamePrefix: matchingPrefix,
      });

      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);
      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);

      expect(await waitForMessageCount(matchingDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
      expect(otherDevice.receivedMessages).toEqual([]);
    });

    it('excludes recognized OS MIDI Loopback Devices (IAC Driver) by default while delivering to non-loopback virtual ports when neither filter env var is set (EARS 1.4, 3.1)', async () => {
      const prefix = createUniqueMidiPortPrefix();
      const nonLoopbackDevice = await createNamedVirtualDevice(
        `${prefix}-panel`,
      );
      const iacLoopbackDevice = await createNamedVirtualDevice(
        `IAC Driver ${prefix}`,
      );
      await configureStandardCatalogAndMappings({
        light1InitialOn: false,
        light2InitialOn: false,
      });

      const nestApp = await bootApplication({});

      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);
      // Sentinel toggle on button 127 flushes async delivery without fixed sleeps.
      await postFlipAndWaitStatus(nestApp, 127, CommandStatus.PROCESSED);

      const nonLoopbackMessages = await waitForExactSignal(nonLoopbackDevice, [
        NOTE_ON_CHANNEL_1_STATUS,
        127,
        127,
      ]);
      expect(nonLoopbackMessages).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 127, 127],
      ]);
      expect(iacLoopbackDevice.receivedMessages).toEqual([]);
    });
  });

  describe('MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS env loading & independent invalid fallback (EARS 1.5, 1.6)', () => {
    it('loads a valid custom MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS ("80") alongside velocities and MIDI_PANEL_OUTPUT_DEVICE_FILTER at startup (EARS 1.5)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiPanelOutputDeviceFilter: portNamePrefix,
        midiPanelLedOnVelocity: '101',
        midiPanelLedOffVelocity: '9',
        midiPanelSelfEchoSuppressionMs: '80',
      });

      const loadPanelLedConfigurationUseCase =
        nestApp.get<LoadPanelLedConfigurationUseCase>(
          LOAD_PANEL_LED_CONFIGURATION_USE_CASE,
        );
      const loadedConfig = await loadPanelLedConfigurationUseCase.execute();

      expect(loadedConfig.ledOnVelocity.value).toBe(101);
      expect(loadedConfig.ledOffVelocity.value).toBe(9);
      expect(loadedConfig.targetOutputDeviceFilter?.value).toBe(portNamePrefix);
      expect(loadedConfig.selfEchoSuppressionWindow.milliseconds).toBe(80);
    });

    it('falls back to 250 ms when MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS is invalid ("-10") without failing startup and while preserving valid velocities and MIDI_PANEL_OUTPUT_DEVICE_FILTER (EARS 1.6)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiPanelOutputDeviceFilter: portNamePrefix,
        midiPanelLedOnVelocity: '108',
        midiPanelLedOffVelocity: '17',
        midiPanelSelfEchoSuppressionMs: '-10',
      });

      // Verify preserved velocities, filter, and active 250 ms fallback window from OnModuleInit startup.
      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 108],
      ]);

      const receiveMidiInputUseCase = nestApp.get<ReceiveMidiInputUseCase>(
        RECEIVE_MIDI_INPUT_USE_CASE,
      );
      const immediateEchoResult = await receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(108)),
      );
      expect(immediateEchoResult).toEqual({
        outcome: 'IGNORED_SELF_ECHO',
        buttonId: ButtonId.create(64),
      });

      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);
      expect(await waitForMessageCount(virtualDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 108],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 17],
      ]);

      const loadPanelLedConfigurationUseCase =
        nestApp.get<LoadPanelLedConfigurationUseCase>(
          LOAD_PANEL_LED_CONFIGURATION_USE_CASE,
        );
      const loadedConfig = await loadPanelLedConfigurationUseCase.execute();

      expect(loadedConfig.ledOnVelocity.value).toBe(108);
      expect(loadedConfig.ledOffVelocity.value).toBe(17);
      expect(loadedConfig.targetOutputDeviceFilter?.value).toBe(portNamePrefix);
      expect(loadedConfig.selfEchoSuppressionWindow.milliseconds).toBe(250);
    });
  });

  describe('Real AppModule end-to-end self-echo suppression (EARS 1.5, 3.6, 3.7)', () => {
    it('suppresses 4 rapid simulated hardware echoes [0x90, 64, 127] after POST /midi/flip while immediately accepting a different-velocity press [0x90, 64, 90] (EARS 3.6, 3.7)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiPanelOutputDeviceFilter: portNamePrefix,
        midiPanelSelfEchoSuppressionMs: '500',
      });
      const env = requireTestEnv();

      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
      ]);

      const commandsBeforeEchoes = (await readCommandStore()).length;
      const hueCallsBeforeEchoes =
        env.hueBridgeStub.getRecordedCalls().length;

      const midiHardwareInputAdapter = nestApp.get(MidiHardwareInputAdapter);
      const receiveMidiInputUseCase = nestApp.get<ReceiveMidiInputUseCase>(
        RECEIVE_MIDI_INPUT_USE_CASE,
      );

      for (let echoIndex = 0; echoIndex < 4; echoIndex += 1) {
        await midiHardwareInputAdapter.handleRawMidiMessage([
          NOTE_ON_CHANNEL_1_STATUS,
          64,
          127,
        ]);
      }

      const directEchoResult = await receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
      );
      expect(directEchoResult).toEqual({
        outcome: 'IGNORED_SELF_ECHO',
        buttonId: ButtonId.create(64),
      });

      expect(await readCommandStore()).toHaveLength(commandsBeforeEchoes);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
      expect(env.hueBridgeStub.getRecordedCalls()).toHaveLength(
        hueCallsBeforeEchoes,
      );

      // Different-velocity press [0x90, 64, 90] must proceed immediately without suppression.
      await midiHardwareInputAdapter.handleRawMidiMessage([
        NOTE_ON_CHANNEL_1_STATUS,
        64,
        90,
      ]);

      const secondCommand = await waitForCondition(
        async () => {
          const records = await readCommandStore();
          if (records.length <= commandsBeforeEchoes) {
            return undefined;
          }
          const latest = records[records.length - 1];
          return latest.status === CommandStatus.PROCESSED ? latest : undefined;
        },
        {
          timeoutMs: 3000,
          intervalMs: 10,
          description:
            'different-velocity MIDI input [0x90, 64, 90] to be accepted and processed',
        },
      );
      expect(secondCommand.buttonId).toBe(64);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);
      expect(await waitForMessageCount(virtualDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
    });

    it('suppresses matching [0x90, 64, 127] immediately under a short window (MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS="80") and accepts it once polled past expiration (EARS 1.5, 3.6, 3.7)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiPanelOutputDeviceFilter: portNamePrefix,
        midiPanelSelfEchoSuppressionMs: '80',
      });
      const env = requireTestEnv();

      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
      ]);

      const receiveMidiInputUseCase = nestApp.get<ReceiveMidiInputUseCase>(
        RECEIVE_MIDI_INPUT_USE_CASE,
      );

      const immediateEchoResult = await receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
      );
      expect(immediateEchoResult).toEqual({
        outcome: 'IGNORED_SELF_ECHO',
        buttonId: ButtonId.create(64),
      });

      const acceptedAfterWindow = await waitForCondition(
        async () => {
          const result = await receiveMidiInputUseCase.execute(
            NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
          );
          return result.outcome === 'ACCEPTED' ? result : undefined;
        },
        {
          timeoutMs: 2000,
          intervalMs: 10,
          description:
            'matching Note On Message [0x90, 64, 127] to be ACCEPTED once the 80 ms window expires',
        },
      );
      expect(acceptedAfterWindow.commandKind).toBe(CommandKind.TOGGLE_LIGHT);

      await waitForPersistedStatus(
        acceptedAfterWindow.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);
      expect(await waitForMessageCount(virtualDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
    });

    it('disables self-echo suppression when MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS="0" so an immediate [0x90, 64, 127] echo is ACCEPTED (EARS 1.5, 3.7)', async () => {
      const portNamePrefix = createUniqueMidiPortPrefix();
      const virtualDevice = await createVirtualDevice(portNamePrefix, 'main');
      await configureStandardCatalogAndMappings({ light1InitialOn: false });

      const nestApp = await bootApplication({
        midiPanelOutputDeviceFilter: portNamePrefix,
        midiPanelSelfEchoSuppressionMs: '0',
      });
      const env = requireTestEnv();

      await postFlipAndWaitStatus(nestApp, 64, CommandStatus.PROCESSED);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
      expect(await waitForMessageCount(virtualDevice, 1)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
      ]);

      const receiveMidiInputUseCase = nestApp.get<ReceiveMidiInputUseCase>(
        RECEIVE_MIDI_INPUT_USE_CASE,
      );

      const immediateResult = await receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
      );
      expect(immediateResult.outcome).toBe('ACCEPTED');
      if (immediateResult.outcome !== 'ACCEPTED') {
        throw new Error(
          'Expected immediate [0x90, 64, 127] Note On Message to be ACCEPTED when MIDI_PANEL_SELF_ECHO_SUPPRESSION_MS="0"',
        );
      }
      expect(immediateResult.commandKind).toBe(CommandKind.TOGGLE_LIGHT);

      await waitForPersistedStatus(
        immediateResult.commandId.value,
        CommandStatus.PROCESSED,
      );
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);
      expect(await waitForMessageCount(virtualDevice, 2)).toEqual([
        [NOTE_ON_CHANNEL_1_STATUS, 64, 127],
        [NOTE_ON_CHANNEL_1_STATUS, 64, 0],
      ]);
    });
  });
});
