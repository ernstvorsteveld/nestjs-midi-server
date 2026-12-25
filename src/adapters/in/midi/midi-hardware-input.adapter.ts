import {
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import * as midi from 'midi';
import type { ReceiveMidiInputUseCase } from '../../../ports/in/light-control/receive-midi-input.use-case';
import { MidiMessageDecoder } from './midi-message.decoder';

export interface MidiHardwareInputAdapterOptions {
  readonly midiEnabled: boolean;
}

/**
 * Driving adapter managing local hardware MIDI input ports and forwarding decoded MIDI messages
 * to ReceiveMidiInputUseCase with fault-isolated error handling.
 */
export class MidiHardwareInputAdapter
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(MidiHardwareInputAdapter.name);
  private readonly inputsMap = new Map<number, midi.Input>();
  private readonly options: MidiHardwareInputAdapterOptions;

  public constructor(
    private readonly midiMessageDecoder: MidiMessageDecoder,
    private readonly receiveMidiInputUseCase: ReceiveMidiInputUseCase,
    options: MidiHardwareInputAdapterOptions = { midiEnabled: true },
  ) {
    this.options = { midiEnabled: options.midiEnabled };
  }

  public onApplicationBootstrap(): void {
    if (!this.options.midiEnabled) {
      this.logger.log(
        'MIDI hardware input is disabled; skipping MIDI port initialization.',
      );
      return;
    }

    this.initializeAllMidiPorts();
  }

  public onModuleDestroy(): void {
    if (this.inputsMap.size === 0) {
      return;
    }

    this.logger.log('Closing all open MIDI input ports.');
    this.inputsMap.forEach((inputObject, portIndex) => {
      try {
        inputObject.closePort();
      } catch (error: unknown) {
        this.logger.error(
          `Failed to close MIDI port ${portIndex}: ${this.formatError(error)}`,
        );
      }
    });

    this.inputsMap.clear();
  }

  public async handleRawMidiMessage(
    rawBytes: readonly number[],
  ): Promise<void> {
    try {
      const midiInput = this.midiMessageDecoder.decode(rawBytes);
      await this.receiveMidiInputUseCase.execute(midiInput);
    } catch (error: unknown) {
      this.logger.error(
        `Failed to process MIDI message [${Array.isArray(rawBytes) ? rawBytes.join(', ') : String(rawBytes)}]: ${this.formatError(error)}`,
      );
    }
  }

  private initializeAllMidiPorts(): void {
    let portCount: number;
    try {
      portCount = this.getPortCount();
    } catch (error: unknown) {
      this.logger.error(
        `Failed to enumerate MIDI input ports: ${this.formatError(error)}`,
      );
      return;
    }

    if (portCount === 0) {
      this.logger.warn('No MIDI input devices found.');
      return;
    }

    for (let portIndex = 0; portIndex < portCount; portIndex += 1) {
      this.setupPort(portIndex);
    }
  }

  private getPortCount(): number {
    const probe = new midi.Input();
    try {
      return probe.getPortCount();
    } finally {
      probe.closePort();
    }
  }

  private setupPort(portIndex: number): void {
    let inputInstance: midi.Input | undefined;
    try {
      inputInstance = new midi.Input();
      const deviceName = inputInstance.getPortName(portIndex);

      inputInstance.on('message', (_deltaTime: number, message: midi.MidiMessage) => {
        void this.handleRawMidiMessage(message);
      });

      inputInstance.openPort(portIndex);
      this.inputsMap.set(portIndex, inputInstance);
      this.logger.log(`MIDI port ${portIndex} connected: ${deviceName}`);
    } catch (error: unknown) {
      if (inputInstance) {
        try {
          inputInstance.closePort();
        } catch {
          // Ignore close error during failed port initialization cleanup.
        }
      }
      this.logger.error(
        `Failed to open MIDI port ${portIndex}: ${this.formatError(error)}`,
      );
    }
  }

  private formatError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
