import { InvalidMidiOutputDeviceFilterError } from './errors';

/**
 * Immutable Value Object representing an explicit Target MIDI Output Device name filter.
 */
export class MidiOutputDeviceFilter {
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  public static create(rawValue: string): MidiOutputDeviceFilter {
    if (typeof rawValue !== 'string') {
      throw new InvalidMidiOutputDeviceFilterError(
        'Target MIDI Output Device filter must be a non-empty string',
      );
    }
    const trimmed = rawValue.trim();
    if (trimmed.length === 0) {
      throw new InvalidMidiOutputDeviceFilterError(
        'Target MIDI Output Device filter must be a non-empty string',
      );
    }
    return new MidiOutputDeviceFilter(trimmed);
  }

  public static reconstitute(rawValue: string): MidiOutputDeviceFilter {
    return MidiOutputDeviceFilter.create(rawValue);
  }

  public matchesDeviceName(deviceName: string): boolean {
    if (typeof deviceName !== 'string') {
      return false;
    }
    return deviceName.toLowerCase().includes(this.value.toLowerCase());
  }

  public equals(other: MidiOutputDeviceFilter): boolean {
    return this.value === other.value;
  }

  public toString(): string {
    return this.value;
  }
}
