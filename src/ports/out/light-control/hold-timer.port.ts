import { HoldThreshold } from '../../../domain/model/light-control/hold-threshold.vo';
import { ButtonId } from '../../../domain/model/shared/button-id.vo';

/**
 * Outbound port for scheduling and cancelling per-button Hold-to-Dim timers.
 */
export interface HoldTimerPort {
  schedule(
    buttonId: ButtonId,
    holdThreshold: HoldThreshold,
    onElapsed: () => void,
  ): void;
  cancel(buttonId: ButtonId): void;
  clearAll(): void;
}
