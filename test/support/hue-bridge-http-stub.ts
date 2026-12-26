import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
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

export interface HueBridgeHttpStubOptions {
  readonly expectedApplicationKey?: string;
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

const LIGHT_RESOURCE_PATH_PATTERN = /^\/clip\/v2\/resource\/light\/([^/]+)$/;
const ZIGBEE_CONNECTIVITY_RESOURCE_PATH =
  '/clip/v2/resource/zigbee_connectivity';

/**
 * Wire-level Philips Hue Bridge CLIP v2 HTTP stub bound to 127.0.0.1:0 using Node stdlib node:http.
 */
export class HueBridgeHttpStub {
  public readonly expectedApplicationKey: string;

  private server: Server | undefined;
  private boundBaseUrl: string | undefined;
  private readonly lights = new Map<string, StubLightRecord>();
  private readonly reachabilityOverrides = new Map<string, string>();
  private readonly omittedReachability = new Map<
    string,
    OmitLightReachabilityMode
  >();
  private readonly recordedCalls: RecordedHueBridgeCall[] = [];
  private readonly stickyGetFailures = new Map<string, HueStubFailureMode>();
  private readonly stickyPutFailures = new Map<string, HueStubFailureMode>();
  private readonly queuedGetFailures = new Map<string, HueStubFailureMode[]>();
  private readonly queuedPutFailures = new Map<string, HueStubFailureMode[]>();
  private stickyZigbeeConnectivityGetFailure: HueStubFailureMode | undefined;
  private readonly queuedZigbeeConnectivityGetFailures: HueStubFailureMode[] =
    [];
  private readonly queuedGetGates = new Map<string, QueuedGetGate[]>();
  private readonly activeTimers = new Set<NodeJS.Timeout>();
  private getLatencyMs = 0;
  private putLatencyMs = 0;

  public constructor(options: HueBridgeHttpStubOptions = {}) {
    this.expectedApplicationKey =
      options.expectedApplicationKey ?? 'test-hue-application-key';
  }

  public get baseUrl(): string {
    if (this.boundBaseUrl === undefined) {
      throw new Error('HueBridgeHttpStub has not been started yet');
    }
    return this.boundBaseUrl;
  }

  public async start(): Promise<void> {
    if (this.server !== undefined) {
      return;
    }

    const server = createServer((req, res) => {
      void this.handleRequest(req, res).catch(() => {
        if (!res.writableEnded && !res.destroyed) {
          res.destroy();
        }
      });
    });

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
    this.boundBaseUrl = `http://127.0.0.1:${addressInfo.port}`;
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

  public clearLights(): void {
    this.lights.clear();
    this.reachabilityOverrides.clear();
    this.omittedReachability.clear();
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

  public clearFailures(): void {
    this.stickyGetFailures.clear();
    this.stickyPutFailures.clear();
    this.queuedGetFailures.clear();
    this.queuedPutFailures.clear();
    this.stickyZigbeeConnectivityGetFailure = undefined;
    this.queuedZigbeeConnectivityGetFailures.length = 0;
  }

  public setGetLatencyMs(latencyMs: number): void {
    this.getLatencyMs = Math.max(0, latencyMs);
  }

  public setPutLatencyMs(latencyMs: number): void {
    this.putLatencyMs = Math.max(0, latencyMs);
  }

  public holdNextGet(lightId: string): HeldHueGetGate {
    let onArrived: () => void = () => undefined;
    const arrived = new Promise<void>((resolve) => {
      onArrived = resolve;
    });

    let release: () => void = () => undefined;
    const releasePromise = new Promise<void>((resolve) => {
      release = resolve;
    });

    const queue = this.queuedGetGates.get(lightId) ?? [];
    queue.push({ onArrived, releasePromise, release });
    this.queuedGetGates.set(lightId, queue);

    return { arrived, release };
  }

  public releaseAllGetGates(): void {
    for (const queue of this.queuedGetGates.values()) {
      for (const gate of queue) {
        gate.release();
      }
    }
    this.queuedGetGates.clear();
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

      const getGate = this.consumeGetGate(lightId);
      if (getGate !== undefined) {
        getGate.onArrived();
        await getGate.releasePromise;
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
              'Expected JSON body { on: { on: boolean } } or { dimming: { brightness: number } }',
          },
        ],
        data: [],
      });
      return;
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

    light.dimming.brightness = update.brightness;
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
    | undefined {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return undefined;
    }
    const record = body as Record<string, unknown>;
    const hasOn = 'on' in record;
    const hasDimming = 'dimming' in record;

    if (hasOn && !hasDimming) {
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

    if (hasDimming && !hasOn) {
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
