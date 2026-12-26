import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
} from '@nestjs/common';
import { LightStateSynchronizationPhase } from '../../../domain/model/shared/light-state-synchronization-phase.vo';
import {
  SYNCHRONIZE_MAPPED_LIGHT_STATES_USE_CASE,
  type SynchronizeMappedLightStatesUseCase,
} from '../../../ports/in/light-control/synchronize-mapped-light-states.use-case';
import {
  GET_PANEL_LED_CONFIGURATION_USE_CASE,
  type GetPanelLedConfigurationUseCase,
} from '../../../ports/in/midi-panel-feedback/get-panel-led-configuration.use-case';

/**
 * Driving lifecycle adapter running initial Light State Synchronization and scheduling
 * periodic synchronization intervals. Explicitly awaited by LightControlStartupAdapter
 * before pending command replay to avoid startup concurrency races.
 */
@Injectable()
export class LightStateSynchronizationSchedulerAdapter
  implements OnModuleDestroy
{
  private static readonly MAX_INTERVAL_MS = 2_147_483_647;

  private readonly logger = new Logger(
    LightStateSynchronizationSchedulerAdapter.name,
  );
  private intervalHandle: ReturnType<typeof setInterval> | undefined;
  private starting = false;
  private destroyed = false;

  public constructor(
    @Inject(SYNCHRONIZE_MAPPED_LIGHT_STATES_USE_CASE)
    private readonly synchronizeMappedLightStatesUseCase: SynchronizeMappedLightStatesUseCase,
    @Optional()
    @Inject(GET_PANEL_LED_CONFIGURATION_USE_CASE)
    private readonly getPanelLedConfigurationUseCase?: GetPanelLedConfigurationUseCase,
  ) {}

  public async start(): Promise<void> {
    if (this.destroyed || this.starting || this.intervalHandle !== undefined) {
      return;
    }

    if (this.getPanelLedConfigurationUseCase === undefined) {
      this.logger.log(
        'Panel LED Configuration use case is not registered; skipping Light State Synchronization scheduling.',
      );
      return;
    }

    this.starting = true;
    try {
      const configuration =
        await this.getPanelLedConfigurationUseCase.execute();
      if (this.destroyed) {
        return;
      }

      const syncInterval = configuration.lightStateSynchronizationInterval;
      if (!syncInterval.isEnabled()) {
        this.logger.log(
          'Light State Synchronization is disabled (interval=0s).',
        );
        return;
      }

      await this.runSync(LightStateSynchronizationPhase.INITIAL);
      if (this.destroyed) {
        return;
      }

      const rawIntervalMs = syncInterval.milliseconds;
      const intervalMs = Math.min(
        rawIntervalMs,
        LightStateSynchronizationSchedulerAdapter.MAX_INTERVAL_MS,
      );
      if (intervalMs < rawIntervalMs) {
        this.logger.warn(
          `Light State Synchronization interval (${rawIntervalMs}ms) exceeds maximum timer delay; clamping to ${intervalMs}ms.`,
        );
      }

      this.intervalHandle = setInterval(() => {
        void this.runSync(LightStateSynchronizationPhase.PERIODIC);
      }, intervalMs);

      this.logger.log(
        `Started periodic Light State Synchronization every ${syncInterval.seconds}s (${intervalMs}ms).`,
      );
    } finally {
      this.starting = false;
    }
  }

  public onModuleDestroy(): void {
    this.destroyed = true;
    if (this.intervalHandle !== undefined) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = undefined;
    }
  }

  private async runSync(
    phase: LightStateSynchronizationPhase,
  ): Promise<void> {
    if (this.destroyed) {
      return;
    }

    try {
      await this.synchronizeMappedLightStatesUseCase.execute({ phase });
    } catch (error: unknown) {
      const detail =
        error instanceof Error
          ? error.message
          : typeof error === 'string'
            ? error
            : 'Unknown error';
      this.logger.error(
        `Light State Synchronization (${phase}) failed: ${detail}`,
      );
    }
  }
}
