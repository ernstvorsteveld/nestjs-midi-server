import type { NoteOnIndicatorSignal } from '../../../domain/model/midi-panel-feedback/note-on-indicator-signal.vo';
import type { ButtonId } from '../../../domain/model/shared/button-id.vo';
import type { MidiVelocity } from '../../../domain/model/shared/midi-velocity.vo';
import type { MidiSelfEchoRegistry } from '../../../ports/out/midi-panel-feedback/midi-self-echo-registry.port';

/**
 * Pure TypeScript in-memory registry tracking recently delivered positive-velocity
 * Note On Indicator Signals until their Self-Echo Suppression Window expires.
 */
export class InMemoryMidiSelfEchoRegistry implements MidiSelfEchoRegistry {
  private readonly activeEchoes = new Map<string, number>();

  public recordOutboundSignal(
    signal: NoteOnIndicatorSignal,
    expiresAt: Date,
  ): Promise<void> {
    if (signal.velocity.value <= 0) {
      return Promise.resolve();
    }
    if (!(expiresAt instanceof Date) || Number.isNaN(expiresAt.getTime())) {
      return Promise.resolve();
    }

    const key = this.toKey(signal.buttonId.value, signal.velocity.value);
    const expiresAtMs = expiresAt.getTime();
    const existing = this.activeEchoes.get(key);
    this.activeEchoes.set(
      key,
      existing !== undefined ? Math.max(existing, expiresAtMs) : expiresAtMs,
    );
    return Promise.resolve();
  }

  public isSuppressedEcho(
    buttonId: ButtonId,
    velocity: MidiVelocity,
    observedAt: Date,
  ): Promise<boolean> {
    if (!(observedAt instanceof Date) || Number.isNaN(observedAt.getTime())) {
      return Promise.resolve(false);
    }

    const observedAtMs = observedAt.getTime();
    for (const [key, entryExpiresAtMs] of this.activeEchoes.entries()) {
      if (entryExpiresAtMs < observedAtMs) {
        this.activeEchoes.delete(key);
      }
    }

    const expiresAtMs = this.activeEchoes.get(
      this.toKey(buttonId.value, velocity.value),
    );
    return Promise.resolve(
      expiresAtMs !== undefined && observedAtMs <= expiresAtMs,
    );
  }

  private toKey(buttonIdValue: number, velocityValue: number): string {
    return `${buttonIdValue}:${velocityValue}`;
  }
}
