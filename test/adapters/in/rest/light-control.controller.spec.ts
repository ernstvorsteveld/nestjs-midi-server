import { mkdir } from 'node:fs/promises';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import type { App } from 'supertest/types';
import type { components } from '../../../../generated/openapi/midi-server-api';

type CommandAcceptedResponsePayload =
  components['schemas']['CommandAcceptedResponsePayload'];
type ErrorResponsePayload = components['schemas']['ErrorResponsePayload'];
import { AppModule } from '../../../../src/app.module';
import { LightControlModule } from '../../../../src/composition/light-control.module';
import { MIDI_ECHO_SUPPRESSION_PORT } from '../../../../src/composition/tokens';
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
  type ButtonMappingFixtureEntry,
  type LightCatalogFixtureEntry,
  type PersistedAdjustLightIntensityCommandRecord,
  type PersistedToggleLightCommandRecord,
  TempLightControlWorkspace,
} from '../../../support/fixtures';
import { HueBridgeHttpStub } from '../../../support/hue-bridge-http-stub';
import { waitForCondition } from '../../../support/polling';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_8601_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

const MANAGED_ENV_KEYS = [
  'MIDI_ENABLED',
  'MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS',
  'LIGHT_CATALOG_FILE_PATH',
  'BUTTON_MAPPINGS_FILE_PATH',
  'COMMAND_STORE_FILE_PATH',
  'INTENSITY_COMMAND_STORE_FILE_PATH',
  'INTENSITY_INCREASE_BUTTON_ID',
  'INTENSITY_DECREASE_BUTTON_ID',
  'INTENSITY_STEP',
  'HUE_BRIDGE_HOST',
  'HUE_APPLICATION_KEY',
  'HUE_BRIDGE_ALLOW_INSECURE_TLS',
  'HUE_BRIDGE_TIMEOUT_MS',
] as const;

type ManagedEnvKey = (typeof MANAGED_ENV_KEYS)[number];

interface BootApplicationOptions {
  readonly intensityIncreaseButtonId?: string;
  readonly intensityDecreaseButtonId?: string;
  readonly intensityStep?: string;
  readonly midiPanelLightStateSyncIntervalSeconds?: string;
  readonly hueBridgeHost?: string;
  readonly hueBridgeAllowInsecureTls?: string;
  readonly hueBridgeTimeoutMs?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertValidIsoTimestamp(value: unknown): string {
  expect(typeof value).toBe('string');
  const text = value as string;
  expect(text).toMatch(ISO_8601_TIMESTAMP_PATTERN);
  expect(Number.isNaN(Date.parse(text))).toBe(false);
  return text;
}

function assertCommandAcceptedResponsePayload(
  body: unknown,
): CommandAcceptedResponsePayload {
  expect(isRecord(body)).toBe(true);
  const record = body as Record<string, unknown>;
  expect(Object.keys(record).sort()).toEqual(['commandId', 'timestamp']);

  expect(typeof record.commandId).toBe('string');
  const commandId = record.commandId as string;
  expect(commandId).toMatch(UUID_PATTERN);

  const timestamp = assertValidIsoTimestamp(record.timestamp);

  return { commandId, timestamp };
}

function assertErrorResponsePayload(
  body: unknown,
  expectedErrorCode: string,
): ErrorResponsePayload {
  expect(isRecord(body)).toBe(true);
  const record = body as Record<string, unknown>;
  expect(Object.keys(record)).toEqual(['errors']);
  expect(Array.isArray(record.errors)).toBe(true);

  const errors = record.errors as ReadonlyArray<unknown>;
  expect(errors.length).toBeGreaterThanOrEqual(1);

  const validatedDetails = errors.map((entry) => {
    expect(isRecord(entry)).toBe(true);
    const detail = entry as Record<string, unknown>;
    expect(typeof detail.errorCode).toBe('string');
    expect((detail.errorCode as string).trim().length).toBeGreaterThan(0);
    const timestamp = assertValidIsoTimestamp(detail.timestamp);
    expect(typeof detail.errorDescription).toBe('string');
    expect((detail.errorDescription as string).trim().length).toBeGreaterThan(
      0,
    );
    return {
      errorCode: detail.errorCode as string,
      timestamp,
      errorDescription: detail.errorDescription as string,
    };
  });

  expect(validatedDetails[0].errorCode).toBe(expectedErrorCode);
  return { errors: validatedDetails };
}

describe('LightControlRestController (HTTP REST & Startup Lifecycle)', () => {
  const hueApplicationKey = 'rest-test-hue-application-key';

  let savedEnv: Partial<Record<ManagedEnvKey, string | undefined>> = {};
  let workspace: TempLightControlWorkspace | undefined;
  let hueBridgeStub: HueBridgeHttpStub | undefined;
  let app: INestApplication<App> | undefined;

  const requirePaths = (): {
    readonly workspace: TempLightControlWorkspace;
    readonly tempDir: string;
    readonly lightCatalogFilePath: string;
    readonly buttonMappingsFilePath: string;
    readonly commandStoreFilePath: string;
    readonly intensityCommandStoreFilePath: string;
    readonly hueBridgeStub: HueBridgeHttpStub;
  } => {
    if (workspace === undefined || hueBridgeStub === undefined) {
      throw new Error('Test environment was not initialized');
    }
    return {
      workspace,
      tempDir: workspace.tempDir,
      lightCatalogFilePath: workspace.lightCatalogFilePath,
      buttonMappingsFilePath: workspace.buttonMappingsFilePath,
      commandStoreFilePath: workspace.commandStoreFilePath,
      intensityCommandStoreFilePath: workspace.intensityCommandStoreFilePath,
      hueBridgeStub,
    };
  };

  const writeLightCatalogFixture = (
    lights: ReadonlyArray<LightCatalogFixtureEntry>,
  ): Promise<void> => requirePaths().workspace.writeLightCatalogFixture(lights);

  const writeButtonMappingsFixture = (
    mappings: ReadonlyArray<ButtonMappingFixtureEntry>,
  ): Promise<void> =>
    requirePaths().workspace.writeButtonMappingsFixture(mappings);

  const seedCommandStore = (
    records: ReadonlyArray<PersistedToggleLightCommandRecord>,
  ): Promise<void> => requirePaths().workspace.seedCommandStore(records);

  const readCommandStore = (): Promise<
    ReadonlyArray<PersistedToggleLightCommandRecord>
  > => requirePaths().workspace.readCommandStore();

  const findPersistedCommand = (
    commandId: string,
  ): Promise<PersistedToggleLightCommandRecord | undefined> =>
    requirePaths().workspace.findPersistedCommand(commandId);

  const seedIntensityCommandStore = (
    records: ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>,
  ): Promise<void> =>
    requirePaths().workspace.seedIntensityCommandStore(records);

  const readIntensityCommandStore = (): Promise<
    ReadonlyArray<PersistedAdjustLightIntensityCommandRecord>
  > => requirePaths().workspace.readIntensityCommandStore();

  const findPersistedIntensityCommand = (
    commandId: string,
  ): Promise<PersistedAdjustLightIntensityCommandRecord | undefined> =>
    requirePaths().workspace.findPersistedIntensityCommand(commandId);

  const bootApplication = async (
    options: BootApplicationOptions = {},
  ): Promise<INestApplication<App>> => {
    const env = requirePaths();
    process.env.MIDI_ENABLED = 'false';
    process.env.MIDI_PANEL_LIGHT_STATE_SYNC_INTERVAL_SECONDS =
      options.midiPanelLightStateSyncIntervalSeconds ?? '0';
    process.env.LIGHT_CATALOG_FILE_PATH = env.lightCatalogFilePath;
    process.env.BUTTON_MAPPINGS_FILE_PATH = env.buttonMappingsFilePath;
    process.env.COMMAND_STORE_FILE_PATH = env.commandStoreFilePath;
    process.env.INTENSITY_COMMAND_STORE_FILE_PATH =
      env.intensityCommandStoreFilePath;
    process.env.HUE_BRIDGE_HOST =
      options.hueBridgeHost ?? env.hueBridgeStub.baseUrl;
    process.env.HUE_APPLICATION_KEY = env.hueBridgeStub.expectedApplicationKey;

    if (options.hueBridgeAllowInsecureTls !== undefined) {
      process.env.HUE_BRIDGE_ALLOW_INSECURE_TLS =
        options.hueBridgeAllowInsecureTls;
    } else {
      delete process.env.HUE_BRIDGE_ALLOW_INSECURE_TLS;
    }

    if (options.hueBridgeTimeoutMs !== undefined) {
      process.env.HUE_BRIDGE_TIMEOUT_MS = options.hueBridgeTimeoutMs;
    } else {
      delete process.env.HUE_BRIDGE_TIMEOUT_MS;
    }

    if (options.intensityIncreaseButtonId !== undefined) {
      process.env.INTENSITY_INCREASE_BUTTON_ID =
        options.intensityIncreaseButtonId;
    } else {
      delete process.env.INTENSITY_INCREASE_BUTTON_ID;
    }

    if (options.intensityDecreaseButtonId !== undefined) {
      process.env.INTENSITY_DECREASE_BUTTON_ID =
        options.intensityDecreaseButtonId;
    } else {
      delete process.env.INTENSITY_DECREASE_BUTTON_ID;
    }

    if (options.intensityStep !== undefined) {
      process.env.INTENSITY_STEP = options.intensityStep;
    } else {
      delete process.env.INTENSITY_STEP;
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const nestApp: INestApplication<App> = moduleRef.createNestApplication();
    app = nestApp;
    await nestApp.init();
    return nestApp;
  };

  const toggleLightAndWaitProcessed = async (
    nestApp: INestApplication<App>,
    buttonId: number,
  ): Promise<PersistedToggleLightCommandRecord> => {
    const response = await request(nestApp.getHttpServer())
      .post('/midi/flip')
      .send({ buttonId })
      .expect(202)
      .expect('Content-Type', /application\/json/);

    const accepted = assertCommandAcceptedResponsePayload(response.body);
    return waitForCondition(
      async () => {
        const persisted = await findPersistedCommand(accepted.commandId);
        return persisted?.status === CommandStatus.PROCESSED
          ? persisted
          : undefined;
      },
      {
        description: `toggle command ${accepted.commandId} for button ${buttonId} to reach PROCESSED`,
      },
    );
  };

  const configureIntensityCatalogAndMappings = async (
    options: {
      readonly light1InitialOn?: boolean;
      readonly light1Brightness?: number;
      readonly light1MinDimLevel?: number;
      readonly light2InitialOn?: boolean;
      readonly light2Brightness?: number;
      readonly plugInitialOn?: boolean;
    } = {},
  ): Promise<void> => {
    const env = requirePaths();
    const light1InitialOn = options.light1InitialOn ?? false;
    const light1Brightness = options.light1Brightness ?? 50;
    const light1MinDimLevel = options.light1MinDimLevel ?? 5;
    const light2InitialOn = options.light2InitialOn ?? false;
    const light2Brightness = options.light2Brightness ?? 80;
    const plugInitialOn = options.plugInitialOn ?? false;

    await writeLightCatalogFixture([
      {
        id: 'hue-light-1',
        name: 'Desk Lamp',
        isOn: light1InitialOn,
        dimming: {
          brightness: light1Brightness,
          min_dim_level: light1MinDimLevel,
        },
      },
      {
        id: 'hue-light-2',
        name: 'Studio Ceiling',
        isOn: light2InitialOn,
        dimming: {
          brightness: light2Brightness,
        },
      },
      {
        id: 'hue-plug-1',
        name: 'Stage Smart Plug',
        isOn: plugInitialOn,
      },
    ]);
    await writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 65, name: 'Studio Ceiling' },
      { commandId: 66, name: 'Stage Smart Plug' },
    ]);

    env.hueBridgeStub.setDimmableLight(
      'hue-light-1',
      light1InitialOn,
      light1Brightness,
      {
        name: 'Desk Lamp',
        minDimLevel: light1MinDimLevel,
      },
    );
    env.hueBridgeStub.setDimmableLight(
      'hue-light-2',
      light2InitialOn,
      light2Brightness,
      {
        name: 'Studio Ceiling',
      },
    );
    env.hueBridgeStub.setLight('hue-plug-1', plugInitialOn, 'Stage Smart Plug');
  };

  const configureStandardCatalogAndMappings = async (
    options: {
      readonly light1InitialOn?: boolean;
      readonly light2InitialOn?: boolean;
    } = {},
  ): Promise<void> => {
    const env = requirePaths();
    const light1InitialOn = options.light1InitialOn ?? true;
    const light2InitialOn = options.light2InitialOn ?? false;

    await writeLightCatalogFixture([
      { id: 'hue-light-1', name: 'Desk Lamp', isOn: light1InitialOn },
      { id: 'hue-light-2', name: 'Studio Ceiling', isOn: light2InitialOn },
    ]);
    await writeButtonMappingsFixture([
      { commandId: 64, name: 'Desk Lamp' },
      { commandId: 0, name: 'Studio Ceiling' },
    ]);

    env.hueBridgeStub.setLight('hue-light-1', light1InitialOn, 'Desk Lamp');
    env.hueBridgeStub.setLight(
      'hue-light-2',
      light2InitialOn,
      'Studio Ceiling',
    );
  };

  beforeEach(async () => {
    savedEnv = {};
    for (const key of MANAGED_ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }

    workspace = await TempLightControlWorkspace.create({
      prefix: 'light-control-rest-test-',
    });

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
      if (hueBridgeStub !== undefined) {
        await hueBridgeStub.stop();
        hueBridgeStub = undefined;
      }
      if (workspace !== undefined) {
        await workspace.dispose();
        workspace = undefined;
      }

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

  describe('POST /midi/flip — 202 Accepted & Asynchronous Light Toggling', () => {
    it('returns 202 Accepted with CommandAcceptedResponsePayload and asynchronously toggles a mapped ON Hue Light to OFF (EARS 3.1, 4.1, 4.2, 4.3)', async () => {
      await configureStandardCatalogAndMappings({ light1InitialOn: true });
      const nestApp = await bootApplication();
      const env = requirePaths();

      const response = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 64 })
        .expect(202)
        .expect('Content-Type', /application\/json/);

      const accepted = assertCommandAcceptedResponsePayload(response.body);

      const processed = await waitForCondition(
        async () => {
          const persisted = await findPersistedCommand(accepted.commandId);
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `command ${accepted.commandId} to transition to PROCESSED`,
        },
      );

      expect(processed.commandId).toBe(accepted.commandId);
      expect(processed.buttonId).toBe(64);
      expect(processed.createdAt).toBe(accepted.timestamp);
      expect(processed.status).toBe(CommandStatus.PROCESSED);
      assertValidIsoTimestamp(processed.processedAt);
      expect(processed.failedAt).toBeUndefined();
      expect(processed.failureReason).toBeUndefined();

      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);
      const calls = env.hueBridgeStub.getCallsForLight('hue-light-1');
      expect(calls).toHaveLength(2);
      expect(calls[0]).toMatchObject({
        method: 'GET',
        path: '/clip/v2/resource/light/hue-light-1',
        applicationKey: hueApplicationKey,
        statusCode: 200,
      });
      expect(calls[1]).toMatchObject({
        method: 'PUT',
        path: '/clip/v2/resource/light/hue-light-1',
        applicationKey: hueApplicationKey,
        requestBody: { on: { on: false } },
        statusCode: 200,
      });
    });

    it('returns 202 Accepted with CommandAcceptedResponsePayload and asynchronously toggles a mapped OFF Hue Light to ON (EARS 3.1, 4.1, 4.2, 4.4)', async () => {
      await configureStandardCatalogAndMappings({ light2InitialOn: false });
      const nestApp = await bootApplication();
      const env = requirePaths();

      const response = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 0 })
        .expect(202)
        .expect('Content-Type', /application\/json/);

      const accepted = assertCommandAcceptedResponsePayload(response.body);

      const processed = await waitForCondition(
        async () => {
          const persisted = await findPersistedCommand(accepted.commandId);
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `command ${accepted.commandId} to transition to PROCESSED`,
        },
      );

      expect(processed.commandId).toBe(accepted.commandId);
      expect(processed.buttonId).toBe(0);
      expect(processed.createdAt).toBe(accepted.timestamp);
      expect(processed.status).toBe(CommandStatus.PROCESSED);
      assertValidIsoTimestamp(processed.processedAt);
      expect(processed.failedAt).toBeUndefined();
      expect(processed.failureReason).toBeUndefined();

      expect(env.hueBridgeStub.getLightOnState('hue-light-2')).toBe(true);
      const calls = env.hueBridgeStub.getCallsForLight('hue-light-2');
      expect(calls).toHaveLength(2);
      expect(calls[0]).toMatchObject({
        method: 'GET',
        path: '/clip/v2/resource/light/hue-light-2',
        applicationKey: hueApplicationKey,
        statusCode: 200,
      });
      expect(calls[1]).toMatchObject({
        method: 'PUT',
        path: '/clip/v2/resource/light/hue-light-2',
        applicationKey: hueApplicationKey,
        requestBody: { on: { on: true } },
        statusCode: 200,
      });
    });
  });

  describe('POST /midi/flip — 400 Bad Request Validation (EARS 3.2)', () => {
    const invalidPayloadCases: ReadonlyArray<{
      readonly label: string;
      readonly payload: Record<string, unknown> | ReadonlyArray<unknown>;
      readonly expectedErrorCode: string;
    }> = [
      {
        label: 'missing buttonId',
        payload: {},
        expectedErrorCode: 'INVALID_BUTTON_IDENTIFIER',
      },
      {
        label: 'blank string buttonId ("")',
        payload: { buttonId: '' },
        expectedErrorCode: 'INVALID_BUTTON_IDENTIFIER',
      },
      {
        label: 'stringified number buttonId ("64")',
        payload: { buttonId: '64' },
        expectedErrorCode: 'INVALID_BUTTON_IDENTIFIER',
      },
      {
        label: 'non-integer buttonId (12.5)',
        payload: { buttonId: 12.5 },
        expectedErrorCode: 'INVALID_BUTTON_IDENTIFIER',
      },
      {
        label: 'negative out-of-range buttonId (-1)',
        payload: { buttonId: -1 },
        expectedErrorCode: 'INVALID_BUTTON_IDENTIFIER',
      },
      {
        label: 'above-max out-of-range buttonId (128)',
        payload: { buttonId: 128 },
        expectedErrorCode: 'INVALID_BUTTON_IDENTIFIER',
      },
      {
        label: 'non-object JSON body ([])',
        payload: [],
        expectedErrorCode: 'INVALID_REQUEST_PAYLOAD',
      },
      {
        label: 'unknown extra property per additionalProperties: false',
        payload: { buttonId: 64, extra: 'nope' },
        expectedErrorCode: 'INVALID_REQUEST_PAYLOAD',
      },
    ];

    it.each(invalidPayloadCases)(
      'returns 400 Bad Request with ErrorResponsePayload for $label without storing a command or calling the Hue Bridge (EARS 3.2)',
      async ({ payload, expectedErrorCode }) => {
        await configureStandardCatalogAndMappings({ light1InitialOn: true });
        const nestApp = await bootApplication();
        const env = requirePaths();

        const response = await request(nestApp.getHttpServer())
          .post('/midi/flip')
          .send(payload)
          .expect(400)
          .expect('Content-Type', /application\/json/);

        assertErrorResponsePayload(response.body, expectedErrorCode);

        expect(await readCommandStore()).toEqual([]);
        expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);
        expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
      },
    );

    it('returns 400 Bad Request with ErrorResponsePayload for malformed JSON syntax without storing a command or calling the Hue Bridge (EARS 3.2)', async () => {
      await configureStandardCatalogAndMappings({ light1InitialOn: true });
      const nestApp = await bootApplication();
      const env = requirePaths();

      const response = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .set('Content-Type', 'application/json')
        .send('{"buttonId": 64')
        .expect(400)
        .expect('Content-Type', /application\/json/);

      assertErrorResponsePayload(response.body, 'INVALID_REQUEST_PAYLOAD');

      expect(await readCommandStore()).toEqual([]);
      expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
    });
  });

  describe('POST /midi/flip — 404 Not Found (EARS 3.3, 5.2, 5.6)', () => {
    it('returns 404 Not Found with ErrorResponsePayload (BUTTON_MAPPING_NOT_FOUND) for a valid unmapped buttonId without storing a command or calling the Hue Bridge (EARS 3.3)', async () => {
      await configureStandardCatalogAndMappings({ light1InitialOn: true });
      const nestApp = await bootApplication();
      const env = requirePaths();

      const response = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 99 })
        .expect(404)
        .expect('Content-Type', /application\/json/);

      assertErrorResponsePayload(response.body, 'BUTTON_MAPPING_NOT_FOUND');

      expect(await readCommandStore()).toEqual([]);
      expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
    });

    it('returns 404 Not Found (BUTTON_MAPPING_NOT_FOUND) for default Intensity Button Identifiers 36 and 37 even when configured in device-mappings.json (EARS 3.3, 5.2, 5.6)', async () => {
      const env = requirePaths();
      await writeLightCatalogFixture([
        {
          id: 'hue-light-1',
          name: 'Desk Lamp',
          isOn: false,
          dimming: { brightness: 50, min_dim_level: 5 },
        },
        {
          id: 'hue-light-2',
          name: 'Studio Ceiling',
          isOn: false,
          dimming: { brightness: 70 },
        },
      ]);
      await writeButtonMappingsFixture([
        { commandId: 36, name: 'Desk Lamp' },
        { commandId: 37, name: 'Studio Ceiling' },
        { commandId: 64, name: 'Desk Lamp' },
      ]);
      env.hueBridgeStub.setDimmableLight('hue-light-1', false, 50, {
        name: 'Desk Lamp',
        minDimLevel: 5,
      });
      env.hueBridgeStub.setDimmableLight('hue-light-2', false, 70, {
        name: 'Studio Ceiling',
      });

      const nestApp = await bootApplication();

      const increaseCollision = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 36 })
        .expect(404)
        .expect('Content-Type', /application\/json/);
      assertErrorResponsePayload(
        increaseCollision.body,
        'BUTTON_MAPPING_NOT_FOUND',
      );

      const decreaseCollision = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 37 })
        .expect(404)
        .expect('Content-Type', /application\/json/);
      assertErrorResponsePayload(
        decreaseCollision.body,
        'BUTTON_MAPPING_NOT_FOUND',
      );

      expect(await readCommandStore()).toEqual([]);
      expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);
    });

    it('returns 404 Not Found (BUTTON_MAPPING_NOT_FOUND) for a custom INTENSITY_INCREASE_BUTTON_ID colliding with device-mappings.json while allowing default 36 when not active (EARS 3.3, 5.2, 5.6)', async () => {
      const env = requirePaths();
      await writeLightCatalogFixture([
        {
          id: 'hue-light-1',
          name: 'Desk Lamp',
          isOn: false,
          dimming: { brightness: 50, min_dim_level: 5 },
        },
        {
          id: 'hue-light-2',
          name: 'Studio Ceiling',
          isOn: false,
          dimming: { brightness: 70 },
        },
      ]);
      await writeButtonMappingsFixture([
        { commandId: 40, name: 'Desk Lamp' },
        { commandId: 36, name: 'Studio Ceiling' },
      ]);
      env.hueBridgeStub.setDimmableLight('hue-light-1', false, 50, {
        name: 'Desk Lamp',
        minDimLevel: 5,
      });
      env.hueBridgeStub.setDimmableLight('hue-light-2', false, 70, {
        name: 'Studio Ceiling',
      });

      const nestApp = await bootApplication({
        intensityIncreaseButtonId: '40',
        intensityDecreaseButtonId: '41',
      });

      const supersededResponse = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 40 })
        .expect(404)
        .expect('Content-Type', /application\/json/);
      assertErrorResponsePayload(
        supersededResponse.body,
        'BUTTON_MAPPING_NOT_FOUND',
      );

      expect(await readCommandStore()).toEqual([]);
      expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);

      await toggleLightAndWaitProcessed(nestApp, 36);
      expect(env.hueBridgeStub.getLightOnState('hue-light-2')).toBe(true);
    });
  });

  describe('POST /midi/flip — 500 Internal Server Error', () => {
    it('returns 500 Internal Server Error with ErrorResponsePayload (INTERNAL_SERVER_ERROR) when command persistence unexpectedly fails', async () => {
      await configureStandardCatalogAndMappings({ light1InitialOn: true });
      const nestApp = await bootApplication();
      const env = requirePaths();

      // Replace the command store file path with an existing directory after startup so
      // JsonFileToggleLightCommandRepository.save(...) fails with EISDIR (zero mocking).
      await mkdir(env.commandStoreFilePath);

      const response = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 64 })
        .expect(500)
        .expect('Content-Type', /application\/json/);

      assertErrorResponsePayload(response.body, 'INTERNAL_SERVER_ERROR');

      expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
    });
  });

  describe('OnModuleInit Startup Lifecycle (EARS 1.1, 1.2, 4.6)', () => {
    it('loads Light Catalog and Button Mappings and replays persisted PENDING commands to PROCESSED on startup (EARS 1.1, 1.2, 4.6)', async () => {
      await configureStandardCatalogAndMappings({ light1InitialOn: true });
      const pendingCommandId = '11111111-1111-4111-8111-111111111111';
      const pendingCreatedAt = '2026-01-15T10:00:00.000Z';

      await seedCommandStore([
        {
          commandId: pendingCommandId,
          buttonId: 64,
          createdAt: pendingCreatedAt,
          status: CommandStatus.PENDING,
        },
      ]);

      await bootApplication();
      const env = requirePaths();

      const processed = await waitForCondition(
        async () => {
          const persisted = await findPersistedCommand(pendingCommandId);
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `startup-replayed command ${pendingCommandId} to reach PROCESSED`,
        },
      );

      expect(processed.commandId).toBe(pendingCommandId);
      expect(processed.buttonId).toBe(64);
      expect(processed.createdAt).toBe(pendingCreatedAt);
      expect(processed.status).toBe(CommandStatus.PROCESSED);
      assertValidIsoTimestamp(processed.processedAt);
      expect(processed.failedAt).toBeUndefined();
      expect(processed.failureReason).toBeUndefined();

      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);
      const calls = env.hueBridgeStub.getCallsForLight('hue-light-1');
      expect(calls).toHaveLength(2);
      expect(calls[0]).toMatchObject({
        method: 'GET',
        path: '/clip/v2/resource/light/hue-light-1',
        applicationKey: hueApplicationKey,
        statusCode: 200,
      });
      expect(calls[1]).toMatchObject({
        method: 'PUT',
        path: '/clip/v2/resource/light/hue-light-1',
        applicationKey: hueApplicationKey,
        requestBody: { on: { on: false } },
        statusCode: 200,
      });
    });

    it('loads startup intensity config (INTENSITY_STEP, INTENSITY_INCREASE_BUTTON_ID, INTENSITY_DECREASE_BUTTON_ID) and replays persisted PENDING Adjust Light Intensity Commands to PROCESSED on startup (EARS 5.1, 5.2, 5.3, 9.8)', async () => {
      await configureIntensityCatalogAndMappings({
        light1InitialOn: true,
        light1Brightness: 40,
        light1MinDimLevel: 5,
      });
      const pendingCommandId = '22222222-2222-4222-8222-222222222222';
      const pendingCreatedAt = '2026-01-15T10:05:00.000Z';

      await seedIntensityCommandStore([
        {
          commandId: pendingCommandId,
          lightId: 'hue-light-1',
          direction: 'INCREASE',
          createdAt: pendingCreatedAt,
          status: CommandStatus.PENDING,
        },
      ]);

      await bootApplication({
        intensityIncreaseButtonId: '40',
        intensityDecreaseButtonId: '41',
        intensityStep: '15',
      });
      const env = requirePaths();

      const processed = await waitForCondition(
        async () => {
          const persisted =
            await findPersistedIntensityCommand(pendingCommandId);
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `startup-replayed intensity command ${pendingCommandId} to reach PROCESSED`,
        },
      );

      expect(processed.commandId).toBe(pendingCommandId);
      expect(processed.lightId).toBe('hue-light-1');
      expect(processed.direction).toBe('INCREASE');
      expect(processed.createdAt).toBe(pendingCreatedAt);
      expect(processed.status).toBe(CommandStatus.PROCESSED);
      assertValidIsoTimestamp(processed.processedAt);
      expect(processed.failedAt).toBeUndefined();
      expect(processed.failureReason).toBeUndefined();

      expect(env.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(55);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
      const calls = env.hueBridgeStub.getCallsForLight('hue-light-1');
      expect(calls).toHaveLength(2);
      expect(calls[0]).toMatchObject({
        method: 'GET',
        path: '/clip/v2/resource/light/hue-light-1',
        applicationKey: hueApplicationKey,
        statusCode: 200,
      });
      expect(calls[1]).toMatchObject({
        method: 'PUT',
        path: '/clip/v2/resource/light/hue-light-1',
        applicationKey: hueApplicationKey,
        requestBody: { dimming: { brightness: 55 } },
        statusCode: 200,
      });
    });

    it('falls back to default Intensity Button Mapping (36/37) and Intensity Step (10%) on invalid startup env values without failing startup while replaying PENDING intensity commands (EARS 5.4, 5.5, 5.6, 9.8)', async () => {
      const env = requirePaths();
      await writeLightCatalogFixture([
        {
          id: 'hue-light-1',
          name: 'Desk Lamp',
          isOn: true,
          dimming: { brightness: 50, min_dim_level: 5 },
        },
      ]);
      await writeButtonMappingsFixture([{ commandId: 36, name: 'Desk Lamp' }]);
      env.hueBridgeStub.setDimmableLight('hue-light-1', true, 50, {
        name: 'Desk Lamp',
        minDimLevel: 5,
      });

      const pendingCommandId = '33333333-3333-4333-8333-333333333333';
      await seedIntensityCommandStore([
        {
          commandId: pendingCommandId,
          lightId: 'hue-light-1',
          direction: 'DECREASE',
          createdAt: '2026-01-15T10:06:00.000Z',
          status: CommandStatus.PENDING,
        },
      ]);

      const nestApp = await bootApplication({
        intensityIncreaseButtonId: '40',
        intensityDecreaseButtonId: '40',
        intensityStep: '0',
      });

      const processed = await waitForCondition(
        async () => {
          const persisted =
            await findPersistedIntensityCommand(pendingCommandId);
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `startup-replayed intensity command ${pendingCommandId} with fallback step to reach PROCESSED`,
        },
      );

      expect(processed.status).toBe(CommandStatus.PROCESSED);
      expect(env.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(40);

      const response = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 36 })
        .expect(404)
        .expect('Content-Type', /application\/json/);
      assertErrorResponsePayload(response.body, 'BUTTON_MAPPING_NOT_FOUND');
    });

    it('executes INITIAL Light State Synchronization strictly before replaying persisted PENDING ToggleLightCommands so replayed toggle ActiveLight and Hue state are never clobbered (EARS 1.7, 4.1, 4.6, 6.2, 6.5)', async () => {
      const env = requirePaths();
      await writeLightCatalogFixture([
        {
          id: 'hue-light-1',
          name: 'Desk Lamp',
          isOn: false,
          dimming: { brightness: 50, min_dim_level: 5 },
        },
        {
          id: 'hue-light-2',
          name: 'Studio Ceiling',
          isOn: true,
          dimming: { brightness: 80 },
        },
      ]);
      await writeButtonMappingsFixture([
        { commandId: 64, name: 'Desk Lamp' },
        { commandId: 65, name: 'Studio Ceiling' },
      ]);
      env.hueBridgeStub.setDimmableLight('hue-light-1', false, 50, {
        name: 'Desk Lamp',
        minDimLevel: 5,
      });
      env.hueBridgeStub.setDimmableLight('hue-light-2', true, 80, {
        name: 'Studio Ceiling',
      });

      const pendingCommandId = '44444444-4444-4444-8444-444444444444';
      const pendingCreatedAt = '2026-01-15T10:10:00.000Z';
      await seedCommandStore([
        {
          commandId: pendingCommandId,
          buttonId: 64,
          createdAt: pendingCreatedAt,
          status: CommandStatus.PENDING,
        },
      ]);

      const nestApp = await bootApplication({
        midiPanelLightStateSyncIntervalSeconds: '10',
      });

      const processedToggle = await waitForCondition(
        async () => {
          const persisted = await findPersistedCommand(pendingCommandId);
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `startup-replayed toggle command ${pendingCommandId} to reach PROCESSED after INITIAL sync`,
        },
      );

      expect(processedToggle.commandId).toBe(pendingCommandId);
      expect(processedToggle.buttonId).toBe(64);
      expect(processedToggle.createdAt).toBe(pendingCreatedAt);
      expect(processedToggle.status).toBe(CommandStatus.PROCESSED);
      assertValidIsoTimestamp(processedToggle.processedAt);
      expect(processedToggle.failedAt).toBeUndefined();
      expect(processedToggle.failureReason).toBeUndefined();

      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
      expect(env.hueBridgeStub.getLightOnState('hue-light-2')).toBe(true);

      const startupCalls = env.hueBridgeStub.getRecordedCalls();
      expect(startupCalls).toHaveLength(4);
      expect(startupCalls[0]).toMatchObject({
        method: 'GET',
        path: '/clip/v2/resource/zigbee_connectivity',
        lightId: undefined,
        applicationKey: hueApplicationKey,
        statusCode: 200,
      });
      expect(startupCalls[1]).toMatchObject({
        method: 'GET',
        path: '/clip/v2/resource/light',
        lightId: undefined,
        applicationKey: hueApplicationKey,
        statusCode: 200,
      });
      expect(startupCalls[2]).toMatchObject({
        method: 'GET',
        lightId: 'hue-light-1',
        path: '/clip/v2/resource/light/hue-light-1',
        applicationKey: hueApplicationKey,
        statusCode: 200,
      });
      expect(startupCalls[3]).toMatchObject({
        method: 'PUT',
        lightId: 'hue-light-1',
        path: '/clip/v2/resource/light/hue-light-1',
        applicationKey: hueApplicationKey,
        requestBody: { on: { on: true } },
        statusCode: 200,
      });

      const intensityResponse = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .send({ direction: 'INCREASE' })
        .expect(202)
        .expect('Content-Type', /application\/json/);

      const intensityAccepted = assertCommandAcceptedResponsePayload(
        intensityResponse.body,
      );

      const processedIntensity = await waitForCondition(
        async () => {
          const persisted = await findPersistedIntensityCommand(
            intensityAccepted.commandId,
          );
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `post-replay INCREASE command ${intensityAccepted.commandId} for hue-light-1 to reach PROCESSED`,
        },
      );

      expect(processedIntensity.lightId).toBe('hue-light-1');
      expect(processedIntensity.direction).toBe('INCREASE');
      expect(processedIntensity.status).toBe(CommandStatus.PROCESSED);
      expect(env.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(60);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
    });

    it.each(['abc', '0'])(
      'falls back safely when HUE_BRIDGE_TIMEOUT_MS is invalid (%s) without failing startup and still processes POST /midi/flip (EARS 3.1, 4.2, 4.3)',
      async (rawTimeout) => {
        await configureStandardCatalogAndMappings({ light1InitialOn: true });
        const nestApp = await bootApplication({
          hueBridgeTimeoutMs: rawTimeout,
        });
        await toggleLightAndWaitProcessed(nestApp, 64);
        expect(requirePaths().hueBridgeStub.getLightOnState('hue-light-1')).toBe(
          false,
        );
      },
    );

    it('wires valid HUE_BRIDGE_TIMEOUT_MS and HUE_BRIDGE_ALLOW_INSECURE_TLS in real AppModule (EARS 4.2, 4.7)', async () => {
      await configureStandardCatalogAndMappings({ light1InitialOn: true });
      const env = requirePaths();
      env.hueBridgeStub.setGetLatencyMs(400);
      const timedApp = await bootApplication({ hueBridgeTimeoutMs: '120' });

      const timedRes = await request(timedApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 64 })
        .expect(202);
      const timedAccepted = assertCommandAcceptedResponsePayload(timedRes.body);
      const timedFailed = await waitForCondition(
        async () => {
          const persisted = await findPersistedCommand(timedAccepted.commandId);
          return persisted?.status === CommandStatus.FAILED
            ? persisted
            : undefined;
        },
        { description: `timed-out toggle ${timedAccepted.commandId} to reach FAILED` },
      );
      expect(timedFailed.status).toBe(CommandStatus.FAILED);
      await timedApp.close();
      app = undefined;

      const httpsStub = new HueBridgeHttpStub({
        expectedApplicationKey: hueApplicationKey,
        protocol: 'https',
      });
      await httpsStub.start();
      try {
        httpsStub.setLight('hue-light-1', true, 'Desk Lamp');
        const insecureApp = await bootApplication({
          hueBridgeHost: httpsStub.baseUrl,
          hueBridgeAllowInsecureTls: 'true',
        });
        await toggleLightAndWaitProcessed(insecureApp, 64);
        expect(httpsStub.getLightOnState('hue-light-1')).toBe(false);
        await insecureApp.close();
        app = undefined;

        const strictApp = await bootApplication({
          hueBridgeHost: httpsStub.baseUrl,
          hueBridgeAllowInsecureTls: 'false',
        });
        const strictRes = await request(strictApp.getHttpServer())
          .post('/midi/flip')
          .send({ buttonId: 64 })
          .expect(202);
        const strictAccepted = assertCommandAcceptedResponsePayload(
          strictRes.body,
        );
        const strictFailed = await waitForCondition(
          async () => {
            const persisted = await findPersistedCommand(
              strictAccepted.commandId,
            );
            return persisted?.status === CommandStatus.FAILED
              ? persisted
              : undefined;
          },
          { description: `TLS-rejected toggle ${strictAccepted.commandId} to reach FAILED` },
        );
        expect(strictFailed.status).toBe(CommandStatus.FAILED);
        expect(httpsStub.getLightOnState('hue-light-1')).toBe(false);
      } finally {
        await httpsStub.stop();
      }
    });
  });

  describe('POST /midi/intensity — 202 Accepted & Asynchronous Intensity Adjustment (EARS 6.1–6.3, 8.1, 9.1–9.5)', () => {
    it('selects Active Light on POST /midi/flip (OFF -> ON), accepts INCREASE and DECREASE with 202 Accepted, tracks Active Light replacement and ON -> OFF preservation, and updates brightness asynchronously (EARS 6.1, 6.2, 6.3, 8.1, 9.1, 9.2, 9.4, 9.5)', async () => {
      await configureIntensityCatalogAndMappings({
        light1InitialOn: false,
        light1Brightness: 50,
        light1MinDimLevel: 5,
        light2InitialOn: false,
        light2Brightness: 80,
      });
      const nestApp = await bootApplication();
      const env = requirePaths();

      // Select Desk Lamp (hue-light-1) as Active Light via OFF -> ON toggle
      await toggleLightAndWaitProcessed(nestApp, 64);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
      env.hueBridgeStub.clearRecordedCalls();

      // INCREASE Desk Lamp brightness from 50 -> 60 using default 10% step
      const increaseResponse = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .send({ direction: 'INCREASE' })
        .expect(202)
        .expect('Content-Type', /application\/json/);

      const increaseAccepted = assertCommandAcceptedResponsePayload(
        increaseResponse.body,
      );

      const increaseProcessed = await waitForCondition(
        async () => {
          const persisted = await findPersistedIntensityCommand(
            increaseAccepted.commandId,
          );
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `INCREASE command ${increaseAccepted.commandId} to transition to PROCESSED`,
        },
      );

      expect(increaseProcessed.commandId).toBe(increaseAccepted.commandId);
      expect(increaseProcessed.lightId).toBe('hue-light-1');
      expect(increaseProcessed.direction).toBe('INCREASE');
      expect(increaseProcessed.createdAt).toBe(increaseAccepted.timestamp);
      expect(increaseProcessed.status).toBe(CommandStatus.PROCESSED);
      assertValidIsoTimestamp(increaseProcessed.processedAt);
      expect(increaseProcessed.failedAt).toBeUndefined();
      expect(increaseProcessed.failureReason).toBeUndefined();

      expect(env.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(60);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
      const increaseCalls = env.hueBridgeStub.getCallsForLight('hue-light-1');
      expect(increaseCalls).toHaveLength(2);
      expect(increaseCalls[0]).toMatchObject({
        method: 'GET',
        path: '/clip/v2/resource/light/hue-light-1',
        applicationKey: hueApplicationKey,
        statusCode: 200,
      });
      expect(increaseCalls[1]).toMatchObject({
        method: 'PUT',
        path: '/clip/v2/resource/light/hue-light-1',
        applicationKey: hueApplicationKey,
        requestBody: { dimming: { brightness: 60 } },
        statusCode: 200,
      });

      // DECREASE Desk Lamp brightness from 60 -> 50
      const decreaseResponse = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .send({ direction: 'DECREASE' })
        .expect(202)
        .expect('Content-Type', /application\/json/);

      const decreaseAccepted = assertCommandAcceptedResponsePayload(
        decreaseResponse.body,
      );

      const decreaseProcessed = await waitForCondition(
        async () => {
          const persisted = await findPersistedIntensityCommand(
            decreaseAccepted.commandId,
          );
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `DECREASE command ${decreaseAccepted.commandId} to transition to PROCESSED`,
        },
      );

      expect(decreaseProcessed.lightId).toBe('hue-light-1');
      expect(decreaseProcessed.direction).toBe('DECREASE');
      expect(env.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(50);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);

      // Turn Studio Ceiling (hue-light-2) ON (replaces Active Light per EARS 6.2),
      // then turn Desk Lamp OFF (leaves Active Light as hue-light-2 per EARS 6.3)
      await toggleLightAndWaitProcessed(nestApp, 65);
      await toggleLightAndWaitProcessed(nestApp, 64);

      const secondLightResponse = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .send({ direction: 'INCREASE' })
        .expect(202)
        .expect('Content-Type', /application\/json/);

      const secondLightAccepted = assertCommandAcceptedResponsePayload(
        secondLightResponse.body,
      );

      const secondLightProcessed = await waitForCondition(
        async () => {
          const persisted = await findPersistedIntensityCommand(
            secondLightAccepted.commandId,
          );
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `INCREASE command ${secondLightAccepted.commandId} for hue-light-2 to transition to PROCESSED`,
        },
      );

      expect(secondLightProcessed.lightId).toBe('hue-light-2');
      expect(env.hueBridgeStub.getLightBrightness('hue-light-2')).toBe(90);
      expect(env.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(50);
    });

    it('applies custom INTENSITY_STEP and clamps brightness to 100% on INCREASE and Minimum Dim Level on DECREASE while keeping light ON (EARS 5.3, 8.1, 9.4, 9.5)', async () => {
      await configureIntensityCatalogAndMappings({
        light1InitialOn: false,
        light1Brightness: 85,
        light1MinDimLevel: 5,
        light2InitialOn: false,
        light2Brightness: 12,
      });
      const nestApp = await bootApplication({ intensityStep: '25' });
      const env = requirePaths();

      await toggleLightAndWaitProcessed(nestApp, 64);

      const upResponse = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .send({ direction: 'INCREASE' })
        .expect(202)
        .expect('Content-Type', /application\/json/);
      const upAccepted = assertCommandAcceptedResponsePayload(upResponse.body);

      await waitForCondition(
        async () => {
          const persisted = await findPersistedIntensityCommand(
            upAccepted.commandId,
          );
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `clamped INCREASE command ${upAccepted.commandId} to reach PROCESSED`,
        },
      );
      expect(env.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(100);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);

      // Select Studio Ceiling (no min_dim_level -> default 1%) and DECREASE from 12 by 25 -> clamped to 1%
      await toggleLightAndWaitProcessed(nestApp, 65);

      const downResponse = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .send({ direction: 'DECREASE' })
        .expect(202)
        .expect('Content-Type', /application\/json/);
      const downAccepted = assertCommandAcceptedResponsePayload(
        downResponse.body,
      );

      await waitForCondition(
        async () => {
          const persisted = await findPersistedIntensityCommand(
            downAccepted.commandId,
          );
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `clamped DECREASE command ${downAccepted.commandId} to reach PROCESSED`,
        },
      );
      expect(env.hueBridgeStub.getLightBrightness('hue-light-2')).toBe(1);
      expect(env.hueBridgeStub.getLightOnState('hue-light-2')).toBe(true);
    });

    it('records PROCESSED without updating brightness or turning ON when the dimmable Active Light is currently OFF (EARS 6.3, 8.1, 9.2, 9.3)', async () => {
      await configureIntensityCatalogAndMappings({
        light1InitialOn: false,
        light1Brightness: 50,
        light1MinDimLevel: 5,
      });
      const nestApp = await bootApplication();
      const env = requirePaths();

      // Turn ON to select as Active Light, then turn OFF (Active Light remains hue-light-1 per EARS 6.3)
      await toggleLightAndWaitProcessed(nestApp, 64);
      await toggleLightAndWaitProcessed(nestApp, 64);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);
      env.hueBridgeStub.clearRecordedCalls();

      const response = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .send({ direction: 'INCREASE' })
        .expect(202)
        .expect('Content-Type', /application\/json/);
      const accepted = assertCommandAcceptedResponsePayload(response.body);

      const processed = await waitForCondition(
        async () => {
          const persisted = await findPersistedIntensityCommand(
            accepted.commandId,
          );
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `OFF-light intensity command ${accepted.commandId} to reach PROCESSED`,
        },
      );

      expect(processed.status).toBe(CommandStatus.PROCESSED);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);
      expect(env.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(50);

      const calls = env.hueBridgeStub.getCallsForLight('hue-light-1');
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        method: 'GET',
        path: '/clip/v2/resource/light/hue-light-1',
        statusCode: 200,
      });
    });
  });

  describe('POST /midi/intensity — 400 Bad Request Validation (EARS 8.2)', () => {
    const invalidIntensityPayloadCases: ReadonlyArray<{
      readonly label: string;
      readonly payload: Record<string, unknown> | ReadonlyArray<unknown>;
      readonly expectedErrorCode: string;
    }> = [
      {
        label: 'missing direction',
        payload: {},
        expectedErrorCode: 'INVALID_INTENSITY_DIRECTION',
      },
      {
        label: 'blank string direction ("")',
        payload: { direction: '' },
        expectedErrorCode: 'INVALID_INTENSITY_DIRECTION',
      },
      {
        label: 'whitespace-only direction ("   ")',
        payload: { direction: '   ' },
        expectedErrorCode: 'INVALID_INTENSITY_DIRECTION',
      },
      {
        label: 'numeric direction (123)',
        payload: { direction: 123 },
        expectedErrorCode: 'INVALID_INTENSITY_DIRECTION',
      },
      {
        label: 'null direction',
        payload: { direction: null },
        expectedErrorCode: 'INVALID_INTENSITY_DIRECTION',
      },
      {
        label: 'boolean direction (true)',
        payload: { direction: true },
        expectedErrorCode: 'INVALID_INTENSITY_DIRECTION',
      },
      {
        label: 'unsupported direction ("UP")',
        payload: { direction: 'UP' },
        expectedErrorCode: 'INVALID_INTENSITY_DIRECTION',
      },
      {
        label: 'lowercase direction ("increase")',
        payload: { direction: 'increase' },
        expectedErrorCode: 'INVALID_INTENSITY_DIRECTION',
      },
      {
        label: 'non-object JSON body ([])',
        payload: [],
        expectedErrorCode: 'INVALID_REQUEST_PAYLOAD',
      },
      {
        label: 'unknown extra property per additionalProperties: false',
        payload: { direction: 'INCREASE', extra: 'nope' },
        expectedErrorCode: 'INVALID_REQUEST_PAYLOAD',
      },
    ];

    it.each(invalidIntensityPayloadCases)(
      'returns 400 Bad Request with ErrorResponsePayload for $label without storing a command or calling the Hue Bridge (EARS 8.2)',
      async ({ payload, expectedErrorCode }) => {
        await configureIntensityCatalogAndMappings({ light1InitialOn: false });
        const nestApp = await bootApplication();
        const env = requirePaths();

        const response = await request(nestApp.getHttpServer())
          .post('/midi/intensity')
          .send(payload)
          .expect(400)
          .expect('Content-Type', /application\/json/);

        assertErrorResponsePayload(response.body, expectedErrorCode);

        expect(await readIntensityCommandStore()).toEqual([]);
        expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);
      },
    );

    it('returns 400 Bad Request with ErrorResponsePayload for malformed JSON syntax without storing a command or calling the Hue Bridge (EARS 8.2)', async () => {
      await configureIntensityCatalogAndMappings({ light1InitialOn: false });
      const nestApp = await bootApplication();
      const env = requirePaths();

      const response = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .set('Content-Type', 'application/json')
        .send('{"direction": "INCREASE"')
        .expect(400)
        .expect('Content-Type', /application\/json/);

      assertErrorResponsePayload(response.body, 'INVALID_REQUEST_PAYLOAD');

      expect(await readIntensityCommandStore()).toEqual([]);
      expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);
    });
  });

  describe('POST /midi/intensity — 409 Conflict (EARS 8.3, 8.4)', () => {
    it('returns 409 Conflict with ErrorResponsePayload (NO_ACTIVE_LIGHT_SELECTED) when no Hue Light has been turned ON yet without storing a command or calling the Hue Bridge (EARS 6.1, 8.3)', async () => {
      await configureIntensityCatalogAndMappings({ light1InitialOn: false });
      const nestApp = await bootApplication();
      const env = requirePaths();

      const response = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .send({ direction: 'INCREASE' })
        .expect(409)
        .expect('Content-Type', /application\/json/);

      assertErrorResponsePayload(response.body, 'NO_ACTIVE_LIGHT_SELECTED');

      expect(await readIntensityCommandStore()).toEqual([]);
      expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);
    });

    it('returns 409 Conflict with ErrorResponsePayload (LIGHT_NOT_DIMMABLE) when the currently selected Active Light is a non-dimmable smart plug without storing a command or calling the Hue Bridge (EARS 5.1, 8.4)', async () => {
      await configureIntensityCatalogAndMappings({ plugInitialOn: false });
      const nestApp = await bootApplication();
      const env = requirePaths();

      // Turn on the non-dimmable smart plug (hue-plug-1) so it becomes the Active Light
      await toggleLightAndWaitProcessed(nestApp, 66);
      expect(env.hueBridgeStub.getLightOnState('hue-plug-1')).toBe(true);
      env.hueBridgeStub.clearRecordedCalls();

      const response = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .send({ direction: 'DECREASE' })
        .expect(409)
        .expect('Content-Type', /application\/json/);

      assertErrorResponsePayload(response.body, 'LIGHT_NOT_DIMMABLE');

      expect(await readIntensityCommandStore()).toEqual([]);
      expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);
    });
  });

  describe('POST /midi/intensity — 500 Internal Server Error', () => {
    it('returns 500 Internal Server Error with ErrorResponsePayload (INTERNAL_SERVER_ERROR) when intensity command persistence unexpectedly fails', async () => {
      await configureIntensityCatalogAndMappings({
        light1InitialOn: false,
        light1Brightness: 50,
        light1MinDimLevel: 5,
      });
      const nestApp = await bootApplication();
      const env = requirePaths();

      // Select dimmable Desk Lamp as Active Light first
      await toggleLightAndWaitProcessed(nestApp, 64);
      env.hueBridgeStub.clearRecordedCalls();

      // Replace the intensity command store file path with an existing directory after startup
      // so JsonFileAdjustLightIntensityCommandRepository.save(...) fails with EISDIR (zero mocking).
      await mkdir(env.intensityCommandStoreFilePath);

      const response = await request(nestApp.getHttpServer())
        .post('/midi/intensity')
        .send({ direction: 'INCREASE' })
        .expect(500)
        .expect('Content-Type', /application\/json/);

      assertErrorResponsePayload(response.body, 'INTERNAL_SERVER_ERROR');

      expect(env.hueBridgeStub.getRecordedCalls()).toEqual([]);
      expect(env.hueBridgeStub.getLightBrightness('hue-light-1')).toBe(50);
    });
  });

  describe('Standalone LightControlModule.register() DI Composition', () => {
    it('boots standalone LightControlModule.register() alongside ConfigModule.forRoot({ isGlobal: true }) with optional MIDI_ECHO_SUPPRESSION_PORT resolving to undefined and POST /midi/flip + RECEIVE_MIDI_INPUT_USE_CASE working end-to-end (EARS 1.1, 1.2, 2.1, 3.1, 4.1–4.4)', async () => {
      await configureStandardCatalogAndMappings({ light1InitialOn: true });
      const env = requirePaths();

      process.env.MIDI_ENABLED = 'false';
      process.env.LIGHT_CATALOG_FILE_PATH = env.lightCatalogFilePath;
      process.env.BUTTON_MAPPINGS_FILE_PATH = env.buttonMappingsFilePath;
      process.env.COMMAND_STORE_FILE_PATH = env.commandStoreFilePath;
      process.env.INTENSITY_COMMAND_STORE_FILE_PATH =
        env.intensityCommandStoreFilePath;
      process.env.HUE_BRIDGE_HOST = env.hueBridgeStub.baseUrl;
      process.env.HUE_APPLICATION_KEY =
        env.hueBridgeStub.expectedApplicationKey;
      delete process.env.INTENSITY_INCREASE_BUTTON_ID;
      delete process.env.INTENSITY_DECREASE_BUTTON_ID;
      delete process.env.INTENSITY_STEP;

      const OPTIONAL_ECHO_SUPPRESSION_PROBE = Symbol(
        'OPTIONAL_ECHO_SUPPRESSION_PROBE',
      );

      const moduleRef = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({ isGlobal: true }),
          LightControlModule.register(),
        ],
        providers: [
          {
            provide: OPTIONAL_ECHO_SUPPRESSION_PROBE,
            inject: [{ token: MIDI_ECHO_SUPPRESSION_PORT, optional: true }],
            useFactory: (
              echoSuppressionPort?: unknown,
            ): { readonly resolvedPort: unknown } => ({
              resolvedPort: echoSuppressionPort,
            }),
          },
        ],
      }).compile();

      const nestApp: INestApplication<App> = moduleRef.createNestApplication();
      await nestApp.init();
      app = nestApp;

      // Without sibling capability modules, MIDI_ECHO_SUPPRESSION_PORT is unbound
      // and optional DI injection resolves cleanly to undefined.
      expect(() =>
        moduleRef.get<unknown>(MIDI_ECHO_SUPPRESSION_PORT, { strict: false }),
      ).toThrow();
      const probe = moduleRef.get<{ readonly resolvedPort: unknown }>(
        OPTIONAL_ECHO_SUPPRESSION_PROBE,
      );
      expect(probe.resolvedPort).toBeUndefined();

      // Verify POST /midi/flip works end-to-end (ON -> OFF)
      const httpResponse = await request(nestApp.getHttpServer())
        .post('/midi/flip')
        .send({ buttonId: 64 })
        .expect(202)
        .expect('Content-Type', /application\/json/);

      const accepted = assertCommandAcceptedResponsePayload(httpResponse.body);
      const processedHttpCommand = await waitForCondition(
        async () => {
          const persisted = await findPersistedCommand(accepted.commandId);
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `standalone HTTP toggle command ${accepted.commandId} to reach PROCESSED`,
        },
      );
      expect(processedHttpCommand.status).toBe(CommandStatus.PROCESSED);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(false);

      // Verify RECEIVE_MIDI_INPUT_USE_CASE works end-to-end without echo suppression port (OFF -> ON)
      const receiveMidiInputUseCase = moduleRef.get<ReceiveMidiInputUseCase>(
        RECEIVE_MIDI_INPUT_USE_CASE,
      );
      const midiResult = await receiveMidiInputUseCase.execute(
        NoteOnMessage.create(ButtonId.create(64), MidiVelocity.create(127)),
      );
      expect(midiResult.outcome).toBe('ACCEPTED');
      if (midiResult.outcome !== 'ACCEPTED') {
        throw new Error(`Expected ACCEPTED outcome, got ${midiResult.outcome}`);
      }
      expect(midiResult.commandKind).toBe(CommandKind.TOGGLE_LIGHT);

      const processedMidiCommand = await waitForCondition(
        async () => {
          const persisted = await findPersistedCommand(
            midiResult.commandId.value,
          );
          return persisted?.status === CommandStatus.PROCESSED
            ? persisted
            : undefined;
        },
        {
          description: `standalone MIDI toggle command ${midiResult.commandId.value} to reach PROCESSED`,
        },
      );
      expect(processedMidiCommand.status).toBe(CommandStatus.PROCESSED);
      expect(env.hueBridgeStub.getLightOnState('hue-light-1')).toBe(true);
    });
  });
});
