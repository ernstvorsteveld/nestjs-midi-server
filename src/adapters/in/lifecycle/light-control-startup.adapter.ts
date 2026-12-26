import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnApplicationBootstrap,
  type OnModuleInit,
} from '@nestjs/common';
import {
  LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE,
  type LoadLightControlConfigurationUseCase,
} from '../../../ports/in/light-control/load-light-control-configuration.use-case';
import {
  REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE,
  type ReplayPendingAdjustLightIntensityCommandsUseCase,
} from '../../../ports/in/light-control/replay-pending-adjust-light-intensity-commands.use-case';
import {
  REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE,
  type ReplayPendingToggleLightCommandsUseCase,
} from '../../../ports/in/light-control/replay-pending-toggle-light-commands.use-case';
import { LightStateSynchronizationSchedulerAdapter } from './light-state-synchronization-scheduler.adapter';

/**
 * Driving lifecycle adapter loading Light Control configuration during NestJS module initialization,
 * starting initial/periodic Light State Synchronization, and sequentially replaying persisted PENDING
 * Toggle Light Commands and Adjust Light Intensity Commands once application bootstrap begins.
 */
@Injectable()
export class LightControlStartupAdapter
  implements OnModuleInit, OnApplicationBootstrap
{
  private readonly logger = new Logger(LightControlStartupAdapter.name);

  public constructor(
    @Inject(LOAD_LIGHT_CONTROL_CONFIGURATION_USE_CASE)
    private readonly loadLightControlConfigurationUseCase: LoadLightControlConfigurationUseCase,
    @Inject(REPLAY_PENDING_TOGGLE_LIGHT_COMMANDS_USE_CASE)
    private readonly replayPendingToggleLightCommandsUseCase: ReplayPendingToggleLightCommandsUseCase,
    @Inject(REPLAY_PENDING_ADJUST_LIGHT_INTENSITY_COMMANDS_USE_CASE)
    private readonly replayPendingAdjustLightIntensityCommandsUseCase: ReplayPendingAdjustLightIntensityCommandsUseCase,
    @Optional()
    private readonly lightStateSynchronizationSchedulerAdapter?: LightStateSynchronizationSchedulerAdapter,
  ) {}

  public async onModuleInit(): Promise<void> {
    const loaded = await this.loadLightControlConfigurationUseCase.execute();
    this.logger.log(
      `Loaded ${loaded.lights.length} Hue Light(s) and ${loaded.mappings.length} active Button Mapping(s).`,
    );
  }

  public async onApplicationBootstrap(): Promise<void> {
    if (this.lightStateSynchronizationSchedulerAdapter !== undefined) {
      try {
        await this.lightStateSynchronizationSchedulerAdapter.start();
      } catch (error: unknown) {
        const detail =
          error instanceof Error
            ? error.message
            : typeof error === 'string'
              ? error
              : 'Unknown error';
        this.logger.error(
          `Failed to start Light State Synchronization scheduler: ${detail}`,
        );
      }
    }

    const replayedToggle =
      await this.replayPendingToggleLightCommandsUseCase.execute();
    if (replayedToggle.replayedCommandIds.length > 0) {
      this.logger.log(
        `Replayed ${replayedToggle.replayedCommandIds.length} pending Toggle Light Command(s).`,
      );
    }

    const replayedIntensity =
      await this.replayPendingAdjustLightIntensityCommandsUseCase.execute();
    if (replayedIntensity.replayedCommandIds.length > 0) {
      this.logger.log(
        `Replayed ${replayedIntensity.replayedCommandIds.length} pending Adjust Light Intensity Command(s).`,
      );
    }
  }
}
