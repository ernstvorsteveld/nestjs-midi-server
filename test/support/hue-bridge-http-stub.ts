import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from 'node:http';
import {
  createServer as createHttpsServer,
  type Server as HttpsServer,
} from 'node:https';
import type { AddressInfo } from 'node:net';

export type HueStubFailureMode =
  | {
      readonly kind: 'HTTP_STATUS';
      readonly statusCode: number;
      readonly body?: unknown;
    }
  | {
      readonly kind: 'CONNECTION_ERROR';
    }
  | {
      readonly kind: 'MALFORMED_BODY';
      readonly body: string;
      readonly statusCode?: number;
    };

export interface RecordedHueBridgeCall {
  readonly method: string;
  readonly path: string;
  readonly lightId: string | undefined;
  readonly applicationKey: string | undefined;
  readonly requestBody: unknown;
  readonly statusCode: number | undefined;
  readonly connectionError: boolean;
  readonly timestamp: Date;
}

export type HueStubProtocol = 'http' | 'https';

export interface HueBridgeHttpStubOptions {
  readonly expectedApplicationKey?: string;
  readonly protocol?: HueStubProtocol;
}

export interface StubLightDimmingConfig {
  readonly brightness: number;
  readonly minDimLevel?: number;
}

export interface SetStubLightOptions {
  readonly name?: string;
  readonly dimming?: StubLightDimmingConfig | null;
  readonly rawDimmingOverride?: unknown;
}

export type OmitLightReachabilityMode =
  | 'MISSING_CONNECTIVITY_RECORD'
  | 'MISSING_OWNER';

export interface StubActiveLightRamp {
  readonly action: 'up' | 'down';
  readonly brightnessDelta: number;
  readonly durationMs?: number;
}

export interface HeldHueGetGate {
  readonly arrived: Promise<void>;
  release(): void;
}

interface QueuedGetGate {
  readonly onArrived: () => void;
  readonly releasePromise: Promise<void>;
  readonly release: () => void;
}

interface MutableStubLightDimming {
  brightness: number;
  readonly minDimLevel: number | undefined;
}

interface StubLightRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  isOn: boolean;
  dimming: MutableStubLightDimming | undefined;
  hasRawDimmingOverride: boolean;
  rawDimmingOverride: unknown;
}

const LIGHTS_BULK_RESOURCE_PATH = '/clip/v2/resource/light';
const LIGHT_RESOURCE_PATH_PATTERN = /^\/clip\/v2\/resource\/light\/([^/]+)$/;
const ZIGBEE_CONNECTIVITY_RESOURCE_PATH =
  '/clip/v2/resource/zigbee_connectivity';

interface SelfSignedTlsCredentials {
  readonly key: string;
  readonly cert: string;
}

let cachedSelfSignedTlsCredentials: SelfSignedTlsCredentials | undefined;

function derTag(tag: number, content: Buffer): Buffer {
  const len = content.length;
  let lenBuf: Buffer;
  if (len < 0x80) {
    lenBuf = Buffer.from([len]);
  } else {
    const lenBytes: number[] = [];
    let rem = len;
    while (rem > 0) {
      lenBytes.unshift(rem & 0xff);
      rem >>>= 8;
    }
    lenBuf = Buffer.from([0x80 | lenBytes.length, ...lenBytes]);
  }
  return Buffer.concat([Buffer.from([tag]), lenBuf, content]);
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map(Number);
  const bytes: number[] = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i += 1) {
    let value = parts[i];
    if (value === 0) {
      bytes.push(0);
      continue;
    }
    const stack: number[] = [];
    while (value > 0) {
      stack.push(value & 0x7f);
      value >>>= 7;
    }
    for (let j = stack.length - 1; j >= 0; j -= 1) {
      bytes.push(j === 0 ? stack[j] : stack[j] | 0x80);
    }
  }
  return derTag(0x06, Buffer.from(bytes));
}

function derTime(date: Date): Buffer {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const year = date.getUTCFullYear();
  const tail = `${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return year >= 1950 && year < 2050
    ? derTag(0x17, Buffer.from(`${pad(year % 100)}${tail}`, 'ascii'))
    : derTag(
        0x18,
        Buffer.from(`${String(year).padStart(4, '0')}${tail}`, 'ascii'),
      );
}

function getSelfSignedLocalhostTlsCredentials(): SelfSignedTlsCredentials {
  if (cachedSelfSignedTlsCredentials !== undefined) {
    return cachedSelfSignedTlsCredentials;
  }
  const { publicKey, privateKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const keyPem = privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString();

  const serialBytes = randomBytes(8);
  serialBytes[0] = (serialBytes[0] & 0x7f) | 0x01;
  const sigAlg = derTag(0x30, derOid('1.2.840.10045.4.3.2'));
  const cnName = derTag(
    0x30,
    derTag(
      0x31,
      derTag(
        0x30,
        Buffer.concat([
          derOid('2.5.4.3'),
          derTag(0x0c, Buffer.from('127.0.0.1', 'utf-8')),
        ]),
      ),
    ),
  );
  const now = Date.now();
  const validity = derTag(
    0x30,
    Buffer.concat([
      derTime(new Date(now - 86_400_000)),
      derTime(new Date(now + 365 * 86_400_000)),
    ]),
  );
  const sanExt = derTag(
    0x30,
    Buffer.concat([
      derOid('2.5.29.17'),
      derTag(
        0x04,
        derTag(
          0x30,
          Buffer.concat([
            derTag(0x87, Buffer.from([127, 0, 0, 1])),
            derTag(0x82, Buffer.from('localhost', 'ascii')),
          ]),
        ),
      ),
    ]),
  );
  const tbs = derTag(
    0x30,
    Buffer.concat([
      derTag(0xa0, derTag(0x02, Buffer.from([2]))),
      derTag(0x02, serialBytes),
      sigAlg,
      cnName,
      validity,
      cnName,
      spkiDer,
      derTag(0xa3, derTag(0x30, sanExt)),
    ]),
  );
  const signature = sign('sha256', tbs, privateKey);
  const certDer = derTag(
    0x30,
    Buffer.concat([
      tbs,
      sigAlg,
      derTag(0x03, Buffer.concat([Buffer.from([0x00]), signature])),
    ]),
  );
  const pemBody = (certDer.toString('base64').match(/.{1,64}/g) ?? []).join(
    '\n',
  );
  cachedSelfSignedTlsCredentials = {
    key: keyPem,
    cert: `-----BEGIN CERTIFICATE-----\n${pemBody}\n-----END CERTIFICATE-----\n`,
  };
  return cachedSelfSignedTlsCredentials;
}

/**
 * Wire-level Philips Hue Bridge CLIP v2 HTTP/HTTPS stub bound to 127.0.0.1:0 using Node stdlib.
 */
export class HueBridgeHttpStub {
  public readonly expectedApplicationKey: string;

  private readonly protocol: HueStubProtocol;
  private server: HttpServer | HttpsServer | undefined;
  private boundBaseUrl: string | undefined;
  private readonly lights = new Map<string, StubLightRecord>();
  private readonly reachabilityOverrides = new Map<string, string>();
  private readonly omittedReachability = new Map<
    string,
    OmitLightReachabilityMode
  >();
  private readonly omittedBulkLights = new Set<string>();
  private readonly corruptedBulkLights = new Set<string>();
  private readonly recordedCalls: RecordedHueBridgeCall[] = [];
  private readonly stickyGetFailures = new Map<string, HueStubFailureMode>();
  private readonly stickyPutFailures = new Map<string, HueStubFailureMode>();
  private readonly queuedGetFailures = new Map<string, HueStubFailureMode[]>();
  private readonly queuedPutFailures = new Map<string, HueStubFailureMode[]>();
  private stickyZigbeeConnectivityGetFailure: HueStubFailureMode | undefined;
  private readonly queuedZigbeeConnectivityGetFailures: HueStubFailureMode[] =
    [];
  private stickyLightsBulkGetFailure: HueStubFailureMode | undefined;
  private readonly queuedLightsBulkGetFailures: HueStubFailureMode[] = [];
  private readonly activeRamps = new Map<string, StubActiveLightRamp>();
  private readonly queuedGetGates = new Map<string, QueuedGetGate[]>();
  private readonly queuedLightsBulkGetGates: QueuedGetGate[] = [];
  private readonly activeGetGates = new Set<QueuedGetGate>();
  private readonly queuedPutGates = new Map<string, QueuedGetGate[]>();
  private readonly activePutGates = new Set<QueuedGetGate>();
  private readonly activeTimers = new Set<NodeJS.Timeout>();
  private getLatencyMs = 0;
  private putLatencyMs = 0;

  public constructor(options: HueBridgeHttpStubOptions = {}) {
    this.expectedApplicationKey =
      options.expectedApplicationKey ?? 'test-hue-application-key';
    this.protocol = options.protocol ?? 'http';
  }

  public get baseUrl(): string {
    if (this.boundBaseUrl === undefined) {
      throw new Error('HueBridgeHttpStub has not been started yet');
    }
    return this.boundBaseUrl;
  }

  public async start(options?: {
    readonly protocol?: HueStubProtocol;
  }): Promise<void> {
    if (this.server !== undefined) {
      return;
    }

    const protocol = options?.protocol ?? this.protocol;
    const listener = (req: IncomingMessage, res: ServerResponse): void => {
      void this.handleRequest(req, res).catch(() => {
        if (!res.writableEnded && !res.destroyed) {
          res.destroy();
        }
      });
    };
    const server: HttpServer | HttpsServer =
      protocol === 'https'
        ? createHttpsServer(getSelfSignedLocalhostTlsCredentials(), listener)
        : createHttpServer(listener);

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });

    const address = server.address();
    if (address === null || typeof address === 'string') {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      throw new Error('Failed to bind HueBridgeHttpStub to a TCP port');
    }

    const addressInfo: AddressInfo = address;
    this.server = server;
    this.boundBaseUrl = `${protocol}://127.0.0.1:${addressInfo.port}`;
  }

  public async stop(): Promise<void> {
    this.releaseAllGetGates();
    for (const timer of this.activeTimers) {
      clearTimeout(timer);
    }
    this.activeTimers.clear();

    const server = this.server;
    this.server = undefined;
    this.boundBaseUrl = undefined;

    if (server === undefined) {
      return;
    }

    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error !== undefined && error !== null) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  }

  public setLight(
    lightId: string,
    isOn: boolean,
    nameOrOptions?: string | SetStubLightOptions,
  ): void {
    const existing = this.lights.get(lightId);
    if (
      nameOrOptions === undefined ||
      typeof nameOrOptions === 'string'
    ) {
      this.lights.set(lightId, {
        id: lightId,
        ownerId: `device-${lightId}`,
        name: nameOrOptions ?? existing?.name ?? `Light ${lightId}`,
        isOn,
        dimming: undefined,
        hasRawDimmingOverride: false,
        rawDimmingOverride: undefined,
      });
      return;
    }

    const dimmingConfig = nameOrOptions.dimming;
    const dimming: MutableStubLightDimming | undefined =
      dimmingConfig !== undefined && dimmingConfig !== null
        ? {
            brightness: dimmingConfig.brightness,
            minDimLevel: dimmingConfig.minDimLevel,
          }
        : undefined;

    this.lights.set(lightId, {
      id: lightId,
      ownerId: `device-${lightId}`,
      name: nameOrOptions.name ?? existing?.name ?? `Light ${lightId}`,
      isOn,
      dimming,
      hasRawDimmingOverride: 'rawDimmingOverride' in nameOrOptions,
      rawDimmingOverride: nameOrOptions.rawDimmingOverride,
    });
  }

  public setDimmableLight(
    lightId: string,
    isOn: boolean,
    brightness: number,
    options: {
      readonly name?: string;
      readonly minDimLevel?: number;
    } = {},
  ): void {
    this.setLight(lightId, isOn, {
      name: options.name,
      dimming: {
        brightness,
        minDimLevel: options.minDimLevel,
      },
    });
  }

  public setRawDimmingOverride(lightId: string, rawDimming: unknown): void {
    const light = this.lights.get(lightId);
    if (light === undefined) {
      throw new Error(
        `Cannot set raw dimming override for unknown light '${lightId}'`,
      );
    }
    light.hasRawDimmingOverride = true;
    light.rawDimmingOverride = rawDimming;
  }

  public clearRawDimmingOverride(lightId: string): void {
    const light = this.lights.get(lightId);
    if (light === undefined) {
      return;
    }
    light.hasRawDimmingOverride = false;
    light.rawDimmingOverride = undefined;
  }

  public getLightOnState(lightId: string): boolean | undefined {
    return this.lights.get(lightId)?.isOn;
  }

  public getLightBrightness(lightId: string): number | undefined {
    return this.lights.get(lightId)?.dimming?.brightness;
  }

  public getLightDimming(lightId: string): StubLightDimmingConfig | undefined {
    const dimming = this.lights.get(lightId)?.dimming;
    if (dimming === undefined) {
      return undefined;
    }
    if (dimming.minDimLevel === undefined) {
      return { brightness: dimming.brightness };
    }
    return {
      brightness: dimming.brightness,
      minDimLevel: dimming.minDimLevel,
    };
  }

  public getActiveRamp(lightId: string): StubActiveLightRamp | undefined {
    const ramp = this.activeRamps.get(lightId);
    return ramp === undefined ? undefined : { ...ramp };
  }

  public setLightReachability(lightId: string, status: string): void {
    this.omittedReachability.delete(lightId);
    this.reachabilityOverrides.set(lightId, status);
  }

  public omitLightReachability(
    lightId: string,
    mode: OmitLightReachabilityMode = 'MISSING_CONNECTIVITY_RECORD',
  ): void {
    this.reachabilityOverrides.delete(lightId);
    this.omittedReachability.set(lightId, mode);
  }

  public omitLightFromBulkGet(lightId: string): void {
    this.corruptedBulkLights.delete(lightId);
    this.omittedBulkLights.add(lightId);
  }

  public corruptLightInBulkGet(lightId: string): void {
    this.omittedBulkLights.delete(lightId);
    this.corruptedBulkLights.add(lightId);
  }

  public clearLights(): void {
    this.lights.clear();
    this.activeRamps.clear();
    this.reachabilityOverrides.clear();
    this.omittedReachability.clear();
    this.omittedBulkLights.clear();
    this.corruptedBulkLights.clear();
  }

  public setGetFailure(
    lightIdOrWildcard: string,
    mode: HueStubFailureMode | undefined,
  ): void {
    if (mode === undefined) {
      this.stickyGetFailures.delete(lightIdOrWildcard);
      return;
    }
    this.stickyGetFailures.set(lightIdOrWildcard, mode);
  }

  public setPutFailure(
    lightIdOrWildcard: string,
    mode: HueStubFailureMode | undefined,
  ): void {
    if (mode === undefined) {
      this.stickyPutFailures.delete(lightIdOrWildcard);
      return;
    }
    this.stickyPutFailures.set(lightIdOrWildcard, mode);
  }

  public failNextGet(
    lightIdOrWildcard: string,
    mode: HueStubFailureMode,
  ): void {
    const queue = this.queuedGetFailures.get(lightIdOrWildcard) ?? [];
    queue.push(mode);
    this.queuedGetFailures.set(lightIdOrWildcard, queue);
  }

  public failNextPut(
    lightIdOrWildcard: string,
    mode: HueStubFailureMode,
  ): void {
    const queue = this.queuedPutFailures.get(lightIdOrWildcard) ?? [];
    queue.push(mode);
    this.queuedPutFailures.set(lightIdOrWildcard, queue);
  }

  public failNextZigbeeConnectivityGet(failure: HueStubFailureMode): void {
    this.queuedZigbeeConnectivityGetFailures.push(failure);
  }

  public setZigbeeConnectivityGetFailure(
    failure: HueStubFailureMode | undefined,
  ): void {
    this.stickyZigbeeConnectivityGetFailure = failure;
  }

  public failNextLightsBulkGet(failure: HueStubFailureMode): void {
    this.queuedLightsBulkGetFailures.push(failure);
  }

  public setLightsBulkGetFailure(
    failure: HueStubFailureMode | undefined,
  ): void {
    this.stickyLightsBulkGetFailure = failure;
  }

  public clearFailures(): void {
    this.stickyGetFailures.clear();
    this.stickyPutFailures.clear();
    this.queuedGetFailures.clear();
    this.queuedPutFailures.clear();
    this.stickyZigbeeConnectivityGetFailure = undefined;
    this.queuedZigbeeConnectivityGetFailures.length = 0;
    this.stickyLightsBulkGetFailure = undefined;
    this.queuedLightsBulkGetFailures.length = 0;
  }

  public setGetLatencyMs(latencyMs: number): void {
    this.getLatencyMs = Math.max(0, latencyMs);
  }

  public setPutLatencyMs(latencyMs: number): void {
    this.putLatencyMs = Math.max(0, latencyMs);
  }

  public holdNextGet(lightId: string): HeldHueGetGate {
    const { gate, handle } = this.createHeldGate();
    const queue = this.queuedGetGates.get(lightId) ?? [];
    queue.push(gate);
    this.queuedGetGates.set(lightId, queue);
    return handle;
  }

  public holdNextPut(lightId: string): HeldHueGetGate {
    const { gate, handle } = this.createHeldGate();
    const queue = this.queuedPutGates.get(lightId) ?? [];
    queue.push(gate);
    this.queuedPutGates.set(lightId, queue);
    return handle;
  }

  public holdNextLightsBulkGet(): HeldHueGetGate {
    const { gate, handle } = this.createHeldGate();
    this.queuedLightsBulkGetGates.push(gate);
    return handle;
  }

  public releaseAllGetGates(): void {
    for (const queue of this.queuedGetGates.values()) {
      for (const gate of queue) {
        gate.release();
      }
    }
    this.queuedGetGates.clear();
    for (const gate of this.queuedLightsBulkGetGates) {
      gate.release();
    }
    this.queuedLightsBulkGetGates.length = 0;
    for (const gate of this.activeGetGates) {
      gate.release();
    }
    this.activeGetGates.clear();
    for (const queue of this.queuedPutGates.values()) {
      for (const gate of queue) {
        gate.release();
      }
    }
    this.queuedPutGates.clear();
    for (const gate of this.activePutGates) {
      gate.release();
    }
    this.activePutGates.clear();
  }

  public getRecordedCalls(): ReadonlyArray<RecordedHueBridgeCall> {
    return [...this.recordedCalls];
  }

  public getCallsForLight(
    lightId: string,
  ): ReadonlyArray<RecordedHueBridgeCall> {
    return this.recordedCalls.filter((call) => call.lightId === lightId);
  }

  public getZigbeeConnectivityCalls(): ReadonlyArray<RecordedHueBridgeCall> {
    return this.recordedCalls.filter(
      (call) => call.path === ZIGBEE_CONNECTIVITY_RESOURCE_PATH,
    );
  }

  public getLightsBulkCalls(): ReadonlyArray<RecordedHueBridgeCall> {
    return this.recordedCalls.filter(
      (call) => call.path === LIGHTS_BULK_RESOURCE_PATH,
    );
  }

  public clearRecordedCalls(): void {
    this.recordedCalls.length = 0;
  }

  public reset(): void {
    this.releaseAllGetGates();
    this.clearLights();
    this.clearFailures();
    this.clearRecordedCalls();
    this.getLatencyMs = 0;
    this.putLatencyMs = 0;
  }

  private async handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const method = (req.method ?? 'UNKNOWN').toUpperCase();
    const rawUrl = req.url ?? '/';
    const pathOnly = rawUrl.split('?')[0];
    const match = LIGHT_RESOURCE_PATH_PATTERN.exec(pathOnly);
    const lightId = match !== null ? decodeURIComponent(match[1]) : undefined;
    const rawHeader = req.headers['hue-application-key'];
    const applicationKey = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const requestBody = await this.readJsonBody(req);

    if (pathOnly === ZIGBEE_CONNECTIVITY_RESOURCE_PATH && method === 'GET') {
      await this.handleZigbeeConnectivityGet(
        req,
        res,
        pathOnly,
        applicationKey,
        requestBody,
      );
      return;
    }

    if (pathOnly === LIGHTS_BULK_RESOURCE_PATH && method === 'GET') {
      await this.handleLightsBulkGet(
        req,
        res,
        pathOnly,
        applicationKey,
        requestBody,
      );
      return;
    }

    if (lightId === undefined || (method !== 'GET' && method !== 'PUT')) {
      this.recordCall({
        method,
        path: pathOnly,
        lightId,
        applicationKey,
        requestBody,
        statusCode: 404,
        connectionError: false,
        timestamp: new Date(),
      });
      this.sendJson(res, 404, {
        errors: [{ description: `Unsupported endpoint ${method} ${pathOnly}` }],
        data: [],
      });
      return;
    }

    if (applicationKey !== this.expectedApplicationKey) {
      this.recordCall({
        method,
        path: pathOnly,
        lightId,
        applicationKey,
        requestBody,
        statusCode: 403,
        connectionError: false,
        timestamp: new Date(),
      });
      this.sendJson(res, 403, {
        errors: [{ description: 'Invalid or missing hue-application-key' }],
        data: [],
      });
      return;
    }

    const latencyMs = method === 'GET' ? this.getLatencyMs : this.putLatencyMs;
    if (latencyMs > 0) {
      const completed = await this.delay(latencyMs);
      if (
        !completed ||
        res.destroyed ||
        res.writableEnded ||
        (req.socket?.destroyed ?? false)
      ) {
        return;
      }
    }

    const failure = this.consumeFailure(method, lightId);
    if (failure !== undefined) {
      this.applyFailure(
        req,
        res,
        { method, path: pathOnly, lightId, applicationKey, requestBody },
        failure,
      );
      return;
    }

    if (method === 'GET') {
      const light = this.lights.get(lightId);
      if (light === undefined) {
        this.recordCall({
          method,
          path: pathOnly,
          lightId,
          applicationKey,
          requestBody,
          statusCode: 404,
          connectionError: false,
          timestamp: new Date(),
        });
        this.sendJson(res, 404, {
          errors: [{ description: `Light ${lightId} not found` }],
          data: [],
        });
        return;
      }

      const lightResource = this.buildLightResource(light);

      const getGate = this.consumeGetGate(lightId);
      if (getGate !== undefined) {
        await this.awaitGetGate(getGate);
        if (
          this.server === undefined ||
          res.destroyed ||
          res.writableEnded ||
          (req.socket?.destroyed ?? false)
        ) {
          return;
        }
      }

      this.recordCall({
        method,
        path: pathOnly,
        lightId,
        applicationKey,
        requestBody,
        statusCode: 200,
        connectionError: false,
        timestamp: new Date(),
      });
      this.sendJson(res, 200, {
        errors: [],
        data: [lightResource],
      });
      return;
    }

    const light = this.lights.get(lightId);
    if (light === undefined) {
      this.recordCall({
        method,
        path: pathOnly,
        lightId,
        applicationKey,
        requestBody,
        statusCode: 404,
        connectionError: false,
        timestamp: new Date(),
      });
      this.sendJson(res, 404, {
        errors: [{ description: `Light ${lightId} not found` }],
        data: [],
      });
      return;
    }

    const update = this.parsePutUpdate(requestBody);
    if (update === undefined) {
      this.recordCall({
        method,
        path: pathOnly,
        lightId,
        applicationKey,
        requestBody,
        statusCode: 400,
        connectionError: false,
        timestamp: new Date(),
      });
      this.sendJson(res, 400, {
        errors: [
          {
            description:
              'Expected JSON body { on: { on: boolean } }, { dimming: { brightness: number } }, or { dimming_delta: ... }',
          },
        ],
        data: [],
      });
      return;
    }

    const putGate = this.consumePutGate(lightId);
    if (putGate !== undefined) {
      await this.awaitPutGate(putGate);
      if (
        this.server === undefined ||
        res.destroyed ||
        res.writableEnded ||
        (req.socket?.destroyed ?? false)
      ) {
        return;
      }
    }

    if (update.kind === 'ON') {
      light.isOn = update.isOn;
      this.recordCall({
        method,
        path: pathOnly,
        lightId,
        applicationKey,
        requestBody,
        statusCode: 200,
        connectionError: false,
        timestamp: new Date(),
      });
      this.sendJson(res, 200, {
        errors: [],
        data: [{ rid: light.id, rtype: 'light' }],
      });
      return;
    }

    if (light.dimming === undefined) {
      this.recordCall({
        method,
        path: pathOnly,
        lightId,
        applicationKey,
        requestBody,
        statusCode: 400,
        connectionError: false,
        timestamp: new Date(),
      });
      this.sendJson(res, 400, {
        errors: [{ description: `Light ${lightId} does not support dimming` }],
        data: [],
      });
      return;
    }

    if (update.kind === 'DIMMING') {
      light.dimming.brightness = update.brightness;
    } else if (update.kind === 'DIMMING_DELTA_START') {
      this.activeRamps.set(
        lightId,
        update.durationMs !== undefined
          ? {
              action: update.action,
              brightnessDelta: update.brightnessDelta,
              durationMs: update.durationMs,
            }
          : {
              action: update.action,
              brightnessDelta: update.brightnessDelta,
            },
      );
    } else {
      this.activeRamps.delete(lightId);
    }

    this.recordCall({
      method,
      path: pathOnly,
      lightId,
      applicationKey,
      requestBody,
      statusCode: 200,
      connectionError: false,
      timestamp: new Date(),
    });
    this.sendJson(res, 200, {
      errors: [],
      data: [{ rid: light.id, rtype: 'light' }],
    });
  }

  private createHeldGate(): {
    readonly gate: QueuedGetGate;
    readonly handle: HeldHueGetGate;
  } {
    let onArrived: () => void = () => undefined;
    const arrived = new Promise<void>((resolve) => {
      onArrived = resolve;
    });

    let release: () => void = () => undefined;
    const releasePromise = new Promise<void>((resolve) => {
      release = resolve;
    });

    return {
      gate: { onArrived, releasePromise, release },
      handle: { arrived, release },
    };
  }

  private async awaitGetGate(gate: QueuedGetGate): Promise<void> {
    this.activeGetGates.add(gate);
    try {
      gate.onArrived();
      await gate.releasePromise;
    } finally {
      this.activeGetGates.delete(gate);
    }
  }

  private async awaitPutGate(gate: QueuedGetGate): Promise<void> {
    this.activePutGates.add(gate);
    try {
      gate.onArrived();
      await gate.releasePromise;
    } finally {
      this.activePutGates.delete(gate);
    }
  }

  private buildLightResource(light: StubLightRecord): Record<string, unknown> {
    const lightResource: Record<string, unknown> = {
      id: light.id,
      metadata: {
        name: light.name,
      },
      on: {
        on: light.isOn,
      },
      type: 'light',
    };

    if (this.omittedReachability.get(light.id) !== 'MISSING_OWNER') {
      lightResource.owner = {
        rid: light.ownerId,
        rtype: 'device',
      };
    }

    if (light.hasRawDimmingOverride) {
      lightResource.dimming = light.rawDimmingOverride;
    } else if (light.dimming !== undefined) {
      const dimmingPayload: Record<string, unknown> = {
        brightness: light.dimming.brightness,
      };
      if (light.dimming.minDimLevel !== undefined) {
        dimmingPayload.min_dim_level = light.dimming.minDimLevel;
      }
      lightResource.dimming = dimmingPayload;
    }

    return lightResource;
  }

  private consumeGetGate(lightId: string): QueuedGetGate | undefined {
    const queue = this.queuedGetGates.get(lightId);
    if (queue === undefined || queue.length === 0) {
      return undefined;
    }
    const nextGate = queue.shift();
    if (queue.length === 0) {
      this.queuedGetGates.delete(lightId);
    }
    return nextGate;
  }

  private consumePutGate(lightId: string): QueuedGetGate | undefined {
    const queue = this.queuedPutGates.get(lightId);
    if (queue === undefined || queue.length === 0) {
      return undefined;
    }
    const nextGate = queue.shift();
    if (queue.length === 0) {
      this.queuedPutGates.delete(lightId);
    }
    return nextGate;
  }

  private consumeLightsBulkGetGate(): QueuedGetGate | undefined {
    return this.queuedLightsBulkGetGates.shift();
  }

  private consumeLightsBulkFailure(): HueStubFailureMode | undefined {
    if (this.queuedLightsBulkGetFailures.length > 0) {
      return this.queuedLightsBulkGetFailures.shift();
    }
    return this.stickyLightsBulkGetFailure;
  }

  private async handleLightsBulkGet(
    req: IncomingMessage,
    res: ServerResponse,
    pathOnly: string,
    applicationKey: string | undefined,
    requestBody: unknown,
  ): Promise<void> {
    if (applicationKey !== this.expectedApplicationKey) {
      this.recordCall({
        method: 'GET',
        path: pathOnly,
        lightId: undefined,
        applicationKey,
        requestBody,
        statusCode: 403,
        connectionError: false,
        timestamp: new Date(),
      });
      this.sendJson(res, 403, {
        errors: [{ description: 'Invalid or missing hue-application-key' }],
        data: [],
      });
      return;
    }

    if (this.getLatencyMs > 0) {
      const completed = await this.delay(this.getLatencyMs);
      if (
        !completed ||
        res.destroyed ||
        res.writableEnded ||
        (req.socket?.destroyed ?? false)
      ) {
        return;
      }
    }

    const failure = this.consumeLightsBulkFailure();
    if (failure !== undefined) {
      this.applyFailure(
        req,
        res,
        {
          method: 'GET',
          path: pathOnly,
          lightId: undefined,
          applicationKey,
          requestBody,
        },
        failure,
      );
      return;
    }

    const data: Array<Record<string, unknown>> = [];
    for (const light of this.lights.values()) {
      if (this.omittedBulkLights.has(light.id)) {
        continue;
      }
      if (this.corruptedBulkLights.has(light.id)) {
        data.push({
          id: light.id,
          metadata: { name: light.name },
          on: { on: 'malformed' },
          type: 'light',
        });
        continue;
      }
      data.push(this.buildLightResource(light));
    }

    const getGate = this.consumeLightsBulkGetGate();
    if (getGate !== undefined) {
      await this.awaitGetGate(getGate);
      if (
        this.server === undefined ||
        res.destroyed ||
        res.writableEnded ||
        (req.socket?.destroyed ?? false)
      ) {
        return;
      }
    }

    this.recordCall({
      method: 'GET',
      path: pathOnly,
      lightId: undefined,
      applicationKey,
      requestBody,
      statusCode: 200,
      connectionError: false,
      timestamp: new Date(),
    });
    this.sendJson(res, 200, {
      errors: [],
      data,
    });
  }

  private consumeFailure(
    method: 'GET' | 'PUT',
    lightId: string,
  ): HueStubFailureMode | undefined {
    const queuedMap =
      method === 'GET' ? this.queuedGetFailures : this.queuedPutFailures;
    const stickyMap =
      method === 'GET' ? this.stickyGetFailures : this.stickyPutFailures;

    const specificQueue = queuedMap.get(lightId);
    if (specificQueue !== undefined && specificQueue.length > 0) {
      const nextFailure = specificQueue.shift();
      if (specificQueue.length === 0) {
        queuedMap.delete(lightId);
      }
      return nextFailure;
    }

    const wildcardQueue = queuedMap.get('*');
    if (wildcardQueue !== undefined && wildcardQueue.length > 0) {
      const nextFailure = wildcardQueue.shift();
      if (wildcardQueue.length === 0) {
        queuedMap.delete('*');
      }
      return nextFailure;
    }

    return stickyMap.get(lightId) ?? stickyMap.get('*');
  }

  private async handleZigbeeConnectivityGet(
    req: IncomingMessage,
    res: ServerResponse,
    pathOnly: string,
    applicationKey: string | undefined,
    requestBody: unknown,
  ): Promise<void> {
    if (applicationKey !== this.expectedApplicationKey) {
      this.recordCall({
        method: 'GET',
        path: pathOnly,
        lightId: undefined,
        applicationKey,
        requestBody,
        statusCode: 403,
        connectionError: false,
        timestamp: new Date(),
      });
      this.sendJson(res, 403, {
        errors: [{ description: 'Invalid or missing hue-application-key' }],
        data: [],
      });
      return;
    }

    if (this.getLatencyMs > 0) {
      const completed = await this.delay(this.getLatencyMs);
      if (
        !completed ||
        res.destroyed ||
        res.writableEnded ||
        (req.socket?.destroyed ?? false)
      ) {
        return;
      }
    }

    const failure = this.consumeZigbeeConnectivityFailure();
    if (failure !== undefined) {
      this.applyFailure(
        req,
        res,
        {
          method: 'GET',
          path: pathOnly,
          lightId: undefined,
          applicationKey,
          requestBody,
        },
        failure,
      );
      return;
    }

    const data: Array<Record<string, unknown>> = [];
    for (const light of this.lights.values()) {
      if (
        this.omittedReachability.get(light.id) === 'MISSING_CONNECTIVITY_RECORD'
      ) {
        continue;
      }
      data.push({
        id: `zigbee-${light.id}`,
        owner: {
          rid: light.ownerId,
          rtype: 'device',
        },
        status: this.reachabilityOverrides.get(light.id) ?? 'connected',
        type: 'zigbee_connectivity',
      });
    }

    this.recordCall({
      method: 'GET',
      path: pathOnly,
      lightId: undefined,
      applicationKey,
      requestBody,
      statusCode: 200,
      connectionError: false,
      timestamp: new Date(),
    });
    this.sendJson(res, 200, {
      errors: [],
      data,
    });
  }

  private consumeZigbeeConnectivityFailure(): HueStubFailureMode | undefined {
    if (this.queuedZigbeeConnectivityGetFailures.length > 0) {
      return this.queuedZigbeeConnectivityGetFailures.shift();
    }
    return this.stickyZigbeeConnectivityGetFailure;
  }

  private applyFailure(
    req: IncomingMessage,
    res: ServerResponse,
    callInfo: {
      readonly method: string;
      readonly path: string;
      readonly lightId: string | undefined;
      readonly applicationKey: string | undefined;
      readonly requestBody: unknown;
    },
    failure: HueStubFailureMode,
  ): void {
    switch (failure.kind) {
      case 'CONNECTION_ERROR': {
        this.recordCall({
          ...callInfo,
          statusCode: undefined,
          connectionError: true,
          timestamp: new Date(),
        });
        req.socket.destroy();
        return;
      }
      case 'HTTP_STATUS': {
        this.recordCall({
          ...callInfo,
          statusCode: failure.statusCode,
          connectionError: false,
          timestamp: new Date(),
        });
        this.sendJson(
          res,
          failure.statusCode,
          failure.body ?? {
            errors: [
              { description: `Simulated Hue Bridge error ${failure.statusCode}` },
            ],
            data: [],
          },
        );
        return;
      }
      case 'MALFORMED_BODY': {
        const statusCode = failure.statusCode ?? 200;
        this.recordCall({
          ...callInfo,
          statusCode,
          connectionError: false,
          timestamp: new Date(),
        });
        res.statusCode = statusCode;
        res.setHeader('Content-Type', 'application/json');
        res.end(failure.body);
        return;
      }
      default: {
        const exhaustiveCheck: never = failure;
        throw new Error(`Unhandled failure mode: ${String(exhaustiveCheck)}`);
      }
    }
  }

  private async readJsonBody(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    if (chunks.length === 0) {
      return undefined;
    }
    const rawText = Buffer.concat(chunks).toString('utf-8');
    if (rawText.trim().length === 0) {
      return undefined;
    }
    try {
      return JSON.parse(rawText) as unknown;
    } catch {
      return rawText;
    }
  }

  private parsePutUpdate(
    body: unknown,
  ):
    | { readonly kind: 'ON'; readonly isOn: boolean }
    | { readonly kind: 'DIMMING'; readonly brightness: number }
    | {
        readonly kind: 'DIMMING_DELTA_START';
        readonly action: 'up' | 'down';
        readonly brightnessDelta: number;
        readonly durationMs?: number;
      }
    | { readonly kind: 'DIMMING_DELTA_STOP' }
    | undefined {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return undefined;
    }
    const record = body as Record<string, unknown>;
    const hasOn = 'on' in record;
    const hasDimming = 'dimming' in record;
    const hasDimmingDelta = 'dimming_delta' in record;

    if (hasOn && !hasDimming && !hasDimmingDelta) {
      const onBlock = record.on;
      if (
        typeof onBlock === 'object' &&
        onBlock !== null &&
        !Array.isArray(onBlock) &&
        typeof (onBlock as { readonly on?: unknown }).on === 'boolean'
      ) {
        return {
          kind: 'ON',
          isOn: (onBlock as { readonly on: boolean }).on,
        };
      }
      return undefined;
    }

    if (hasDimming && !hasOn && !hasDimmingDelta) {
      const dimmingBlock = record.dimming;
      if (
        typeof dimmingBlock === 'object' &&
        dimmingBlock !== null &&
        !Array.isArray(dimmingBlock)
      ) {
        const brightness = (dimmingBlock as { readonly brightness?: unknown })
          .brightness;
        if (typeof brightness === 'number' && Number.isFinite(brightness)) {
          return {
            kind: 'DIMMING',
            brightness,
          };
        }
      }
      return undefined;
    }

    if (hasDimmingDelta && !hasOn && !hasDimming) {
      const deltaBlock = record.dimming_delta;
      if (
        typeof deltaBlock !== 'object' ||
        deltaBlock === null ||
        Array.isArray(deltaBlock)
      ) {
        return undefined;
      }
      const action = (deltaBlock as { readonly action?: unknown }).action;
      if (action === 'stop') {
        return { kind: 'DIMMING_DELTA_STOP' };
      }
      if (action !== 'up' && action !== 'down') {
        return undefined;
      }
      const brightnessDelta = (
        deltaBlock as { readonly brightness_delta?: unknown }
      ).brightness_delta;
      if (
        typeof brightnessDelta !== 'number' ||
        !Number.isFinite(brightnessDelta) ||
        brightnessDelta < 0
      ) {
        return undefined;
      }
      let durationMs: number | undefined;
      if ('dynamics' in record && record.dynamics !== undefined) {
        const dynamicsBlock = record.dynamics;
        if (
          typeof dynamicsBlock !== 'object' ||
          dynamicsBlock === null ||
          Array.isArray(dynamicsBlock)
        ) {
          return undefined;
        }
        const rawDuration = (dynamicsBlock as { readonly duration?: unknown })
          .duration;
        if (rawDuration !== undefined) {
          if (typeof rawDuration !== 'number' || !Number.isFinite(rawDuration)) {
            return undefined;
          }
          durationMs = rawDuration;
        }
      }
      return durationMs !== undefined
        ? {
            kind: 'DIMMING_DELTA_START',
            action,
            brightnessDelta,
            durationMs,
          }
        : {
            kind: 'DIMMING_DELTA_START',
            action,
            brightnessDelta,
          };
    }

    return undefined;
  }

  private sendJson(
    res: ServerResponse,
    statusCode: number,
    payload: unknown,
  ): void {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(payload));
  }

  private recordCall(call: RecordedHueBridgeCall): void {
    this.recordedCalls.push(call);
  }

  private delay(durationMs: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.activeTimers.delete(timer);
        resolve(this.server !== undefined);
      }, durationMs);
      this.activeTimers.add(timer);
    });
  }
}
