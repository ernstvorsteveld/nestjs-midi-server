import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  LOAD_PANEL_LED_CONFIGURATION_USE_CASE,
  type LoadPanelLedConfigurationUseCase,
} from '../../../ports/in/midi-panel-feedback/load-panel-led-configuration.use-case';

/**
 * Driving lifecycle adapter loading Panel LED Configuration during NestJS module initialization.
 */
@Injectable()
export class MidiPanelFeedbackStartupAdapter implements OnModuleInit {
  private readonly logger = new Logger(MidiPanelFeedbackStartupAdapter.name);

  public constructor(
    @Inject(LOAD_PANEL_LED_CONFIGURATION_USE_CASE)
    private readonly loadPanelLedConfigurationUseCase: LoadPanelLedConfigurationUseCase,
  ) {}

  public async onModuleInit(): Promise<void> {
    const loaded = await this.loadPanelLedConfigurationUseCase.execute();
    const targetFilterLabel =
      loaded.targetOutputDeviceFilter?.value ??
      '<none (excluding loopback devices)>';
    this.logger.log(
      `Loaded Panel LED Configuration (ledOnVelocity=${loaded.ledOnVelocity.value}, ledOffVelocity=${loaded.ledOffVelocity.value}, targetOutputDeviceFilter=${targetFilterLabel}, selfEchoSuppressionWindow=${loaded.selfEchoSuppressionWindow.milliseconds}ms, lightStateSynchronizationInterval=${loaded.lightStateSynchronizationInterval.seconds}s).`,
    );
  }
}
