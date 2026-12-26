import type { GetPanelLedConfigurationUseCase } from '../../ports/in/midi-panel-feedback/get-panel-led-configuration.use-case';
import type { LoadedPanelLedConfiguration } from '../../ports/in/midi-panel-feedback/load-panel-led-configuration.use-case';
import type { PanelLedConfigurationRepository } from '../../ports/out/midi-panel-feedback/panel-led-configuration.repository';

/**
 * Application query service returning the persisted Panel LED Configuration snapshot.
 */
export class GetPanelLedConfigurationService
  implements GetPanelLedConfigurationUseCase
{
  public constructor(
    private readonly panelLedConfigurationRepository: PanelLedConfigurationRepository,
  ) {}

  public async execute(): Promise<LoadedPanelLedConfiguration> {
    const configuration = await this.panelLedConfigurationRepository.get();
    return {
      ledOnVelocity: configuration.ledOnVelocity,
      ledOffVelocity: configuration.ledOffVelocity,
      targetOutputDeviceFilter: configuration.targetOutputDeviceFilter,
      selfEchoSuppressionWindow: configuration.selfEchoSuppressionWindow,
      lightStateSynchronizationInterval:
        configuration.lightStateSynchronizationInterval,
    };
  }
}
