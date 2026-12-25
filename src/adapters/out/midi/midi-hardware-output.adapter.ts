import * as midi from 'midi';
import { MidiOutputDeviceFilter } from '../../../domain/model/midi-panel-feedback/midi-output-device-filter.vo';
import type { NoteOnIndicatorSignal } from '../../../domain/model/midi-panel-feedback/note-on-indicator-signal.vo';
import type { MidiOutputPort } from '../../../ports/out/midi-panel-feedback/midi-output.port';
import type { LoggerPort } from '../../../ports/out/shared/logger.port';

const NOTE_ON_CHANNEL_1_STATUS = 0x90;

const RECOGNIZED_LOOPBACK_PORT_PATTERNS: ReadonlyArray<string> = [
  'iac driver',
  'midi through',
  'loopmidi',
  'loopbe',
  'virtual midi',
];

export interface MidiHardwareOutputAdapterOptions {
  readonly midiOutputEnabled: boolean;
  readonly targetOutputDeviceFilter?: MidiOutputDeviceFilter;
  readonly portNamePrefix?: string;
}

interface DiscoveredMidiOutputPort {
  readonly portIndex: number;
  readonly portName: string;
}

interface ConnectedMidiOutputPort {
  readonly portIndex: number;
  readonly portName: string;
  readonly output: midi.Output;
}

/**
 * Pure TypeScript outbound adapter delivering MIDI Note On Indicator Signals across all
 * connected hardware/virtual MIDI Output Devices with per-device fault isolation.
 */
export class MidiHardwareOutputAdapter implements MidiOutputPort {
  private readonly midiOutputEnabled: boolean;
  private targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined;
  private connectedPorts: ConnectedMidiOutputPort[] = [];

  public constructor(
    options: MidiHardwareOutputAdapterOptions,
    private readonly logger: LoggerPort,
  ) {
    this.midiOutputEnabled = options.midiOutputEnabled;
    if (options.targetOutputDeviceFilter !== undefined) {
      this.targetOutputDeviceFilter = options.targetOutputDeviceFilter;
    } else {
      const trimmedPrefix = options.portNamePrefix?.trim();
      this.targetOutputDeviceFilter =
        trimmedPrefix !== undefined && trimmedPrefix.length > 0
          ? MidiOutputDeviceFilter.create(trimmedPrefix)
          : undefined;
    }
  }

  public connectTargetDevices(
    targetOutputDeviceFilter: MidiOutputDeviceFilter | undefined,
  ): Promise<void> {
    this.targetOutputDeviceFilter = targetOutputDeviceFilter;
    this.initializePorts();
    return Promise.resolve();
  }

  public hasConnectedTargetDevices(): boolean {
    return this.connectedPorts.length > 0;
  }

  public initializePorts(): void {
    this.closePorts();

    if (!this.midiOutputEnabled) {
      this.logger.info(
        '[MidiHardwareOutputAdapter] MIDI hardware output is disabled; skipping MIDI output port initialization.',
      );
      return;
    }

    let discoveredPorts: ReadonlyArray<DiscoveredMidiOutputPort>;
    try {
      discoveredPorts = this.enumerateOutputPorts();
    } catch (error: unknown) {
      this.logger.error(
        `[MidiHardwareOutputAdapter] Failed to enumerate MIDI output ports: ${this.formatError(error)}`,
      );
      return;
    }

    const filter = this.targetOutputDeviceFilter;
    const matchingPorts =
      filter !== undefined
        ? discoveredPorts.filter((port) =>
            filter.matchesDeviceName(port.portName),
          )
        : discoveredPorts.filter((port) => {
            if (this.isRecognizedLoopbackDevice(port.portName)) {
              this.logger.info(
                `[MidiHardwareOutputAdapter] Excluding recognized MIDI loopback device: ${port.portName}`,
              );
              return false;
            }
            return true;
          });

    if (matchingPorts.length === 0) {
      this.logger.warn(
        '[MidiHardwareOutputAdapter] No connected MIDI output devices found.',
      );
      return;
    }

    for (const port of matchingPorts) {
      let output: midi.Output | undefined;
      try {
        output = new midi.Output();
        output.openPort(port.portIndex);
        this.connectedPorts.push({
          portIndex: port.portIndex,
          portName: port.portName,
          output,
        });
        this.logger.info(
          `[MidiHardwareOutputAdapter] MIDI output port ${port.portIndex} connected: ${port.portName}`,
        );
      } catch (error: unknown) {
        if (output !== undefined) {
          try {
            output.closePort();
          } catch {
            // Ignore cleanup error on failed port initialization.
          }
        }
        this.logger.error(
          `[MidiHardwareOutputAdapter] Failed to open MIDI output port ${port.portIndex} (${port.portName}): ${this.formatError(error)}`,
        );
      }
    }
  }

  public sendNoteOnIndicator(signal: NoteOnIndicatorSignal): Promise<void> {
    if (this.connectedPorts.length === 0) {
      return Promise.resolve();
    }

    const message: midi.MidiMessage = [
      NOTE_ON_CHANNEL_1_STATUS,
      signal.buttonId.value,
      signal.velocity.value,
    ];

    let activePortNames: ReadonlySet<string> | undefined;
    try {
      activePortNames = new Set(
        this.enumerateOutputPorts().map((port) => port.portName),
      );
    } catch (error: unknown) {
      this.logger.warn(
        `[MidiHardwareOutputAdapter] Failed to probe active MIDI output ports prior to send: ${this.formatError(error)}`,
      );
    }

    const portsSnapshot = [...this.connectedPorts];
    const stalePorts = new Set<ConnectedMidiOutputPort>();

    for (const entry of portsSnapshot) {
      try {
        if (
          activePortNames !== undefined &&
          !activePortNames.has(entry.portName)
        ) {
          stalePorts.add(entry);
          try {
            entry.output.closePort();
          } catch {
            // Ignore native close errors while pruning disconnected MIDI output port.
          }
          throw new Error(
            `MIDI output port '${entry.portName}' (index ${entry.portIndex}) is no longer connected`,
          );
        }

        entry.output.sendMessage(message);
      } catch (error: unknown) {
        this.logger.error(
          `[MidiHardwareOutputAdapter] Failed to deliver Note On indicator [${message.join(', ')}] to MIDI output port '${entry.portName}' (index ${entry.portIndex}): ${this.formatError(error)}`,
        );
      }
    }

    if (stalePorts.size > 0) {
      this.connectedPorts = this.connectedPorts.filter(
        (entry) => !stalePorts.has(entry),
      );
    }

    return Promise.resolve();
  }

  public closePorts(): void {
    if (this.connectedPorts.length === 0) {
      return;
    }

    const portsToClose = this.connectedPorts;
    this.connectedPorts = [];

    for (const entry of portsToClose) {
      try {
        entry.output.closePort();
      } catch (error: unknown) {
        this.logger.error(
          `[MidiHardwareOutputAdapter] Failed to close MIDI output port '${entry.portName}' (index ${entry.portIndex}): ${this.formatError(error)}`,
        );
      }
    }
  }

  private enumerateOutputPorts(): ReadonlyArray<DiscoveredMidiOutputPort> {
    const probe = new midi.Output();
    try {
      const count = probe.getPortCount();
      const ports: DiscoveredMidiOutputPort[] = [];
      for (let portIndex = 0; portIndex < count; portIndex += 1) {
        ports.push({
          portIndex,
          portName: probe.getPortName(portIndex),
        });
      }
      return ports;
    } finally {
      try {
        probe.closePort();
      } catch {
        // Ignore cleanup error on temporary enumeration probe.
      }
    }
  }

  private isRecognizedLoopbackDevice(portName: string): boolean {
    const normalized = portName.toLowerCase();
    return RECOGNIZED_LOOPBACK_PORT_PATTERNS.some((pattern) =>
      normalized.includes(pattern),
    );
  }

  private formatError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
