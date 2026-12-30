import { HoldThreshold } from '../../../domain/model/light-control/hold-threshold.vo';
import { ButtonId } from '../../../domain/model/shared/button-id.vo';
import type { HoldTimerPort } from '../../../ports/out/light-control/hold-timer.port';

/**
 * Pure TypeScript Node timer implementation of HoldTimerPort.
 */
export class NodeHoldTimerAdapter implements HoldTimerPort {
  private readonly timersByButtonId = new Map<
    number,
    ReturnType<typeof setTimeout>
  >();

  public schedule(
    buttonId: ButtonId,
    holdThreshold: HoldThreshold,
    onElapsed: () => void,
  ): void {
    this.cancel(buttonId);
    const key = buttonId.value;
    const handle = setTimeout(() => {
      if (this.timersByButtonId.get(key) === handle) {
        this.timersByButtonId.delete(key);
      }
      onElapsed();
    }, holdThreshold.milliseconds);
    this.timersByButtonId.set(key, handle);
  }

  public cancel(buttonId: ButtonId): void {
    const key = buttonId.value;
    const existing = this.timersByButtonId.get(key);
    if (existing !== undefined) {
      clearTimeout(existing);
      this.timersByButtonId.delete(key);
    }
  }

  public clearAll(): void {
    for (const handle of this.timersByButtonId.values()) {
      clearTimeout(handle);
    }
    this.timersByButtonId.clear();
  }
}
