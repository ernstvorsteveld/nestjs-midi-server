import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as midi from 'midi';
import {
  waitForCondition,
  type WaitForConditionOptions,
} from '../ports/in/inbound-port-test-support';

export type RawMidiMessage = readonly [number, number, number];

const VIRTUAL_MIDI_SUITE_LOCK_DIR = join(
  tmpdir(),
  'nestjs-midi-server-virtual-midi-suite.lock',
);
const VIRTUAL_MIDI_SUITE_LOCK_OWNER_FILE = join(
  VIRTUAL_MIDI_SUITE_LOCK_DIR,
  'owner.json',
);
const VIRTUAL_MIDI_SUITE_LOCK_TIMEOUT_MS = 60_000;
const VIRTUAL_MIDI_SUITE_LOCK_POLL_INTERVAL_MS = 25;
const VIRTUAL_MIDI_SUITE_LOCK_STALE_MS = 60_000;

interface VirtualMidiSuiteLockOwner {
  readonly pid: number;
  readonly acquiredAt: number;
}

function isNodeErrorWithCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { readonly code?: unknown }).code === code
  );
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error: unknown) {
    if (isNodeErrorWithCode(error, 'ESRCH')) {
      return false;
    }
    return true;
  }
}

async function readVirtualMidiSuiteLockOwner(): Promise<
  VirtualMidiSuiteLockOwner | undefined
> {
  try {
    const raw = await readFile(VIRTUAL_MIDI_SUITE_LOCK_OWNER_FILE, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      typeof (parsed as { readonly pid?: unknown }).pid === 'number' &&
      typeof (parsed as { readonly acquiredAt?: unknown }).acquiredAt ===
        'number'
    ) {
      return {
        pid: (parsed as { readonly pid: number }).pid,
        acquiredAt: (parsed as { readonly acquiredAt: number }).acquiredAt,
      };
    }
    return undefined;
  } catch (error: unknown) {
    if (
      isNodeErrorWithCode(error, 'ENOENT') ||
      error instanceof SyntaxError
    ) {
      return undefined;
    }
    throw error;
  }
}

async function reclaimStaleVirtualMidiSuiteLockIfNeeded(): Promise<void> {
  let lockMtimeMs: number;
  try {
    const lockStats = await stat(VIRTUAL_MIDI_SUITE_LOCK_DIR);
    lockMtimeMs = lockStats.mtimeMs;
  } catch (error: unknown) {
    if (isNodeErrorWithCode(error, 'ENOENT')) {
      return;
    }
    throw error;
  }

  const isExpiredByMtime =
    Date.now() - lockMtimeMs > VIRTUAL_MIDI_SUITE_LOCK_STALE_MS;
  const owner = await readVirtualMidiSuiteLockOwner();
  const isOwnerDead = owner !== undefined && !isProcessAlive(owner.pid);

  if (isOwnerDead || isExpiredByMtime) {
    await rm(VIRTUAL_MIDI_SUITE_LOCK_DIR, { recursive: true, force: true });
  }
}

/**
 * Acquires a cross-worker lock directory in os.tmpdir() so parallel Jest workers
 * executing virtual CoreMIDI suites do not overlap and bleed unfiltered virtual ports.
 */
export async function acquireVirtualMidiSuiteLock(): Promise<void> {
  await waitForCondition(
    async () => {
      try {
        await mkdir(VIRTUAL_MIDI_SUITE_LOCK_DIR);
      } catch (error: unknown) {
        if (isNodeErrorWithCode(error, 'EEXIST')) {
          await reclaimStaleVirtualMidiSuiteLockIfNeeded();
          return false;
        }
        throw error;
      }

      const owner: VirtualMidiSuiteLockOwner = {
        pid: process.pid,
        acquiredAt: Date.now(),
      };
      try {
        await writeFile(
          VIRTUAL_MIDI_SUITE_LOCK_OWNER_FILE,
          JSON.stringify(owner),
          'utf-8',
        );
      } catch (error: unknown) {
        await rm(VIRTUAL_MIDI_SUITE_LOCK_DIR, { recursive: true, force: true });
        throw error;
      }

      return true;
    },
    {
      timeoutMs: VIRTUAL_MIDI_SUITE_LOCK_TIMEOUT_MS,
      intervalMs: VIRTUAL_MIDI_SUITE_LOCK_POLL_INTERVAL_MS,
      description: `virtual MIDI suite lock '${VIRTUAL_MIDI_SUITE_LOCK_DIR}' to be acquired`,
    },
  );
}

/**
 * Releases the cross-worker virtual MIDI suite lock directory when owned by this worker.
 */
export async function releaseVirtualMidiSuiteLock(): Promise<void> {
  const owner = await readVirtualMidiSuiteLockOwner();
  if (owner !== undefined && owner.pid === process.pid) {
    await rm(VIRTUAL_MIDI_SUITE_LOCK_DIR, { recursive: true, force: true });
  }
}

/**
 * Generates a unique per-test MIDI output port name prefix so virtual MIDI devices
 * stay isolated from host hardware MIDI controllers and other test suites.
 */
export function createUniqueMidiPortPrefix(
  base = 'midi-panel-feedback',
): string {
  return `${base}-${randomUUID()}`;
}

/**
 * Lists all currently registered OS MIDI output port names using a short-lived midi.Output probe.
 */
export function listMidiOutputPortNames(): ReadonlyArray<string> {
  const probe = new midi.Output();
  try {
    const count = probe.getPortCount();
    const names: string[] = [];
    for (let index = 0; index < count; index += 1) {
      names.push(probe.getPortName(index));
    }
    return names;
  } finally {
    try {
      probe.closePort();
    } catch {
      // Ignore cleanup error on temporary enumeration probe.
    }
  }
}

/**
 * Polls OS MIDI output port enumeration until the specified virtual port name appears.
 */
export async function waitForPortRegistered(
  portName: string,
  options: WaitForConditionOptions = {},
): Promise<void> {
  await waitForCondition(
    () => listMidiOutputPortNames().includes(portName),
    {
      timeoutMs: options.timeoutMs ?? 5000,
      intervalMs: options.intervalMs ?? 10,
      description:
        options.description ??
        `virtual MIDI output port '${portName}' to be registered`,
    },
  );
}

/**
 * Polls OS MIDI output port enumeration until the specified virtual port name disappears.
 */
export async function waitForPortUnregistered(
  portName: string,
  options: WaitForConditionOptions = {},
): Promise<void> {
  await waitForCondition(
    () => !listMidiOutputPortNames().includes(portName),
    {
      timeoutMs: options.timeoutMs ?? 5000,
      intervalMs: options.intervalMs ?? 10,
      description:
        options.description ??
        `virtual MIDI output port '${portName}' to be unregistered`,
    },
  );
}

/**
 * Real OS-level virtual MIDI receiver stub backed by node-midi (new midi.Input().openVirtualPort(...)).
 * Appears as a real MIDI Output Device destination to MidiHardwareOutputAdapter and records
 * raw 3-byte MIDI messages delivered over the real OS MIDI transport.
 */
export class MidiVirtualDeviceStub {
  /**
   * Retains closed midi.Input wrappers until libuv completes uv__finish_close
   * for their native uv_async_t handle, preventing V8 GC from freeing
   * NodeMidiInput while the handle is still in loop->closing_handles.
   */
  private static readonly closingInputs = new Set<midi.Input>();

  public readonly portName: string;

  private input: midi.Input | undefined;
  private readonly _receivedMessages: RawMidiMessage[] = [];
  private _closed = false;

  public constructor(portName: string) {
    if (portName.trim().length === 0) {
      throw new Error('MidiVirtualDeviceStub portName must not be blank');
    }
    this.portName = portName;

    const input = new midi.Input();
    try {
      input.on('message', (_deltaTime: number, message: midi.MidiMessage) => {
        if (message.length >= 3) {
          this._receivedMessages.push([message[0], message[1], message[2]]);
        }
      });
      input.openVirtualPort(portName);
      this.input = input;
    } catch (error: unknown) {
      MidiVirtualDeviceStub.closeInputSafely(input);
      throw error;
    }
  }

  public static async create(
    portName: string,
    options: WaitForConditionOptions = {},
  ): Promise<MidiVirtualDeviceStub> {
    const stub = new MidiVirtualDeviceStub(portName);
    try {
      await stub.waitForRegistered(options);
      return stub;
    } catch (error: unknown) {
      stub.close();
      throw error;
    }
  }

  public static async createWithPrefix(
    portNamePrefix: string,
    deviceLabel?: string,
    options: WaitForConditionOptions = {},
  ): Promise<MidiVirtualDeviceStub> {
    const suffix = deviceLabel ?? randomUUID();
    return MidiVirtualDeviceStub.create(`${portNamePrefix}-${suffix}`, options);
  }

  public static waitForPortRegistered(
    portName: string,
    options: WaitForConditionOptions = {},
  ): Promise<void> {
    return waitForPortRegistered(portName, options);
  }

  public static waitForPortUnregistered(
    portName: string,
    options: WaitForConditionOptions = {},
  ): Promise<void> {
    return waitForPortUnregistered(portName, options);
  }

  public get receivedMessages(): ReadonlyArray<RawMidiMessage> {
    return [...this._receivedMessages];
  }

  public get isClosed(): boolean {
    return this._closed;
  }

  public clearMessages(): void {
    this._receivedMessages.length = 0;
  }

  public close(): void {
    if (this._closed) {
      return;
    }
    this._closed = true;

    const input = this.input;
    this.input = undefined;
    if (input === undefined) {
      return;
    }

    MidiVirtualDeviceStub.closeInputSafely(input);
  }

  private static closeInputSafely(input: midi.Input): void {
    MidiVirtualDeviceStub.closingInputs.add(input);
    try {
      input.removeAllListeners('message');
      input.closePort();
    } catch {
      // Ignore native close errors during teardown.
    } finally {
      setImmediate(() => {
        setImmediate(() => {
          MidiVirtualDeviceStub.closingInputs.delete(input);
        });
      });
    }
  }

  public waitForRegistered(
    options: WaitForConditionOptions = {},
  ): Promise<void> {
    return waitForPortRegistered(this.portName, options);
  }

  public waitForUnregistered(
    options: WaitForConditionOptions = {},
  ): Promise<void> {
    return waitForPortUnregistered(this.portName, options);
  }
}
