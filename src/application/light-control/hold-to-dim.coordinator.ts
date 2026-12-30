import { HoldThreshold } from '../../domain/model/light-control/hold-threshold.vo';
import { IntensityDirection } from '../../domain/model/light-control/intensity-direction.vo';
import { ButtonId } from '../../domain/model/shared/button-id.vo';
import { HoldToDimLightTurnedOnEvent } from '../../domain/model/shared/hold-to-dim-light-turned-on.event';
import { LightId } from '../../domain/model/shared/light-id.vo';
import { LightState } from '../../domain/model/shared/light-state.vo';
import type { ActiveLightRepository } from '../../ports/out/light-control/active-light.repository';
import type { HoldTimerPort } from '../../ports/out/light-control/hold-timer.port';
import type { HueBridgePort } from '../../ports/out/light-control/hue-bridge.port';
import type { LightCatalogRepository } from '../../ports/out/light-control/light-catalog.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';
import type { LoggerPort } from '../../ports/out/shared/logger.port';
import { extractErrorMessage } from '../shared/idempotent-command-runner';

export type HoldPressResult =
  | 'HOLD_PRESS_STARTED'
  | 'IGNORED_DUPLICATE_PRESS';

export type HoldReleaseResult =
  | { readonly kind: 'NONE' }
  | { readonly kind: 'SHORT_PRESS_TOGGLE' }
  | {
      readonly kind: 'RAMP_STOPPED';
      readonly buttonId: ButtonId;
      readonly lightId: LightId;
    }
  | {
      readonly kind: 'RAMP_STOP_FAILED';
      readonly buttonId: ButtonId;
      readonly lightId: LightId;
    };

type StartingRampEntry = {
  readonly phase: 'STARTING_RAMP';
  readonly pressSessionId: number;
  readonly buttonId: ButtonId;
  readonly lightId: LightId;
  releaseRequested: boolean;
};

type ButtonHoldEntry =
  | {
      readonly phase: 'PRESS_PENDING';
      readonly pressSessionId: number;
      readonly buttonId: ButtonId;
      readonly lightId: LightId;
    }
  | StartingRampEntry
  | {
      readonly phase: 'RAMPING';
      readonly pressSessionId: number;
      readonly buttonId: ButtonId;
      readonly lightId: LightId;
    };

/**
 * Pure TypeScript application coordinator managing per-button Hold-to-Dim press/timer lifecycles
 * and per-light dimming ramp direction and session ownership.
 */
export class HoldToDimCoordinator {
  private nextPressSessionId = 1;
  private destroyed = false;
  private readonly activeButtonStates = new Map<number, ButtonHoldEntry>();
  private readonly lastRampDirectionByLightId = new Map<
    string,
    IntensityDirection
  >();
  private readonly activeRampSessionByLightId = new Map<string, number>();

  public constructor(
    private readonly lightCatalogRepository: LightCatalogRepository,
    private readonly activeLightRepository: ActiveLightRepository,
    private readonly hueBridgePort: HueBridgePort,
    private readonly holdTimerPort: HoldTimerPort,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
    private readonly logger: LoggerPort,
  ) {}

  public handleDimmablePress(
    buttonId: ButtonId,
    lightId: LightId,
    holdThreshold: HoldThreshold,
  ): HoldPressResult {
    if (this.destroyed || this.activeButtonStates.has(buttonId.value)) {
      return 'IGNORED_DUPLICATE_PRESS';
    }

    const pressSessionId = this.nextPressSessionId++;
    this.activeButtonStates.set(buttonId.value, {
      phase: 'PRESS_PENDING',
      pressSessionId,
      buttonId,
      lightId,
    });
    this.holdTimerPort.schedule(buttonId, holdThreshold, () => {
      void this.onHoldThresholdElapsed(buttonId, pressSessionId);
    });
    return 'HOLD_PRESS_STARTED';
  }

  public async handleRelease(buttonId: ButtonId): Promise<HoldReleaseResult> {
    const entry = this.activeButtonStates.get(buttonId.value);
    if (!entry) {
      return { kind: 'NONE' };
    }

    switch (entry.phase) {
      case 'PRESS_PENDING':
        this.holdTimerPort.cancel(buttonId);
        this.activeButtonStates.delete(buttonId.value);
        return { kind: 'SHORT_PRESS_TOGGLE' };
      case 'STARTING_RAMP':
        if (entry.releaseRequested) {
          return { kind: 'NONE' };
        }
        entry.releaseRequested = true;
        return {
          kind: 'RAMP_STOPPED',
          buttonId: entry.buttonId,
          lightId: entry.lightId,
        };
      case 'RAMPING':
        this.activeButtonStates.delete(buttonId.value);
        try {
          await this.stopRampOwnedBySession(
            entry.lightId,
            entry.pressSessionId,
          );
          return {
            kind: 'RAMP_STOPPED',
            buttonId: entry.buttonId,
            lightId: entry.lightId,
          };
        } catch (error: unknown) {
          this.logger.error(
            `[HoldToDimCoordinator] Failed to stop ramp for buttonId=${entry.buttonId.value}, lightId=${entry.lightId.value}: ${extractErrorMessage(error)}`,
          );
          return {
            kind: 'RAMP_STOP_FAILED',
            buttonId: entry.buttonId,
            lightId: entry.lightId,
          };
        }
      default: {
        const exhaustiveCheck: never = entry;
        return exhaustiveCheck;
      }
    }
  }

  public reset(): void {
    this.destroyed = true;
    this.holdTimerPort.clearAll();
    this.activeButtonStates.clear();
    this.lastRampDirectionByLightId.clear();
    this.activeRampSessionByLightId.clear();
  }

  private async onHoldThresholdElapsed(
    buttonId: ButtonId,
    pressSessionId: number,
  ): Promise<void> {
    if (this.destroyed) {
      return;
    }

    const current = this.activeButtonStates.get(buttonId.value);
    if (
      !current ||
      current.phase !== 'PRESS_PENDING' ||
      current.pressSessionId !== pressSessionId
    ) {
      return;
    }

    const lightId = current.lightId;
    const startingEntry: StartingRampEntry = {
      phase: 'STARTING_RAMP',
      pressSessionId,
      buttonId,
      lightId,
      releaseRequested: false,
    };
    this.activeButtonStates.set(buttonId.value, startingEntry);

    try {
      const status = await this.hueBridgePort.getLightStatus(lightId);
      if (!this.isStartingSessionActive(buttonId, pressSessionId)) {
        return;
      }
      if (!status.dimming.dimmable) {
        this.logger.warn(
          `[HoldToDimCoordinator] Hue Bridge reported lightId=${lightId.value} (buttonId=${buttonId.value}) as non-dimmable at HoldThreshold; clearing press state`,
        );
        this.clearSession(buttonId, lightId, pressSessionId);
        return;
      }
      if (startingEntry.releaseRequested) {
        this.clearSession(buttonId, lightId, pressSessionId);
        return;
      }

      if (!status.lightState.isOn()) {
        await this.hueBridgePort.setLightState(lightId, LightState.ON);
        if (!this.isStartingSessionActive(buttonId, pressSessionId)) {
          return;
        }
        const turnedOnAt = this.clockPort.now();
        await this.activeLightRepository.update((activeLight) => {
          activeLight.recordHoldToDimTurnOn(lightId, turnedOnAt);
        });
        if (!this.isStartingSessionActive(buttonId, pressSessionId)) {
          return;
        }
        await this.domainEventPublisher.publish(
          HoldToDimLightTurnedOnEvent.create(buttonId, lightId, turnedOnAt),
        );
        if (!this.isStartingSessionActive(buttonId, pressSessionId)) {
          return;
        }
        if (startingEntry.releaseRequested) {
          this.clearSession(buttonId, lightId, pressSessionId);
          return;
        }
      }

      const catalog = await this.lightCatalogRepository.get();
      if (!this.isStartingSessionActive(buttonId, pressSessionId)) {
        return;
      }
      if (startingEntry.releaseRequested) {
        this.clearSession(buttonId, lightId, pressSessionId);
        return;
      }

      const plan = catalog.planLightIntensityRamp(
        lightId,
        status.dimming.lightIntensity,
        status.dimming.minimumDimLevel,
        this.lastRampDirectionByLightId.get(lightId.value),
      );
      await this.hueBridgePort.startLightIntensityRamp(lightId, plan);
      if (!this.isStartingSessionActive(buttonId, pressSessionId)) {
        return;
      }

      this.lastRampDirectionByLightId.set(lightId.value, plan.direction);
      this.activeRampSessionByLightId.set(lightId.value, pressSessionId);

      if (startingEntry.releaseRequested) {
        this.activeButtonStates.delete(buttonId.value);
        try {
          await this.stopRampOwnedBySession(lightId, pressSessionId);
        } catch (stopError: unknown) {
          this.logger.error(
            `[HoldToDimCoordinator] Failed to stop ramp after in-flight release for buttonId=${buttonId.value}, lightId=${lightId.value}: ${extractErrorMessage(stopError)}`,
          );
        }
        return;
      }

      this.activeButtonStates.set(buttonId.value, {
        phase: 'RAMPING',
        pressSessionId,
        buttonId,
        lightId,
      });
      this.logger.info(
        `[HoldToDimCoordinator] Started Light Intensity Ramp: buttonId=${buttonId.value}, lightId=${lightId.value}, direction=${plan.direction.value}, targetIntensity=${plan.targetIntensity.value}`,
      );
    } catch (error: unknown) {
      this.logger.error(
        `[HoldToDimCoordinator] Failed Hold-to-Dim execution for buttonId=${buttonId.value}, lightId=${lightId.value}: ${extractErrorMessage(error)}`,
      );
      this.clearSession(buttonId, lightId, pressSessionId);
    }
  }

  private isStartingSessionActive(
    buttonId: ButtonId,
    pressSessionId: number,
  ): boolean {
    if (this.destroyed) {
      return false;
    }
    const entry = this.activeButtonStates.get(buttonId.value);
    return (
      entry !== undefined &&
      entry.phase === 'STARTING_RAMP' &&
      entry.pressSessionId === pressSessionId
    );
  }

  private clearSession(
    buttonId: ButtonId,
    lightId: LightId,
    pressSessionId: number,
  ): void {
    const entry = this.activeButtonStates.get(buttonId.value);
    if (entry !== undefined && entry.pressSessionId === pressSessionId) {
      this.activeButtonStates.delete(buttonId.value);
    }
    if (this.activeRampSessionByLightId.get(lightId.value) === pressSessionId) {
      this.activeRampSessionByLightId.delete(lightId.value);
    }
  }

  private async stopRampOwnedBySession(
    lightId: LightId,
    pressSessionId: number,
  ): Promise<void> {
    if (this.activeRampSessionByLightId.get(lightId.value) !== pressSessionId) {
      return;
    }
    this.activeRampSessionByLightId.delete(lightId.value);
    await this.hueBridgePort.stopLightIntensityRamp(lightId);
  }
}
