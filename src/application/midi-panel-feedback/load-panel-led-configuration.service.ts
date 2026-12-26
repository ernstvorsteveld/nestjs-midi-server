import { PanelLedConfiguration } from '../../domain/model/midi-panel-feedback/panel-led-configuration.aggregate';
import type {
  LoadedPanelLedConfiguration,
  LoadPanelLedConfigurationUseCase,
} from '../../ports/in/midi-panel-feedback/load-panel-led-configuration.use-case';
import type { MidiOutputPort } from '../../ports/out/midi-panel-feedback/midi-output.port';
import type { PanelLedConfigurationPort } from '../../ports/out/midi-panel-feedback/panel-led-configuration.port';
import type { PanelLedConfigurationRepository } from '../../ports/out/midi-panel-feedback/panel-led-configuration.repository';

/**
 * Application service orchestrating startup Panel LED Configuration loading
 * and Target MIDI Output Device selection.
 */
export class LoadPanelLedConfigurationService
  implements LoadPanelLedConfigurationUseCase
{
  public constructor(
    private readonly panelLedConfigurationPort: PanelLedConfigurationPort,
    private readonly panelLedConfigurationRepository: PanelLedConfigurationRepository,
    private readonly midiOutputPort: MidiOutputPort,
  ) {}

  public async execute(): Promise<LoadedPanelLedConfiguration> {
    const {
      ledOnVelocity,
      ledOffVelocity,
      targetOutputDeviceFilter,
      selfEchoSuppressionWindow,
      lightStateSynchronizationInterval,
    } = await this.panelLedConfigurationPort.loadPanelLedConfiguration();
    const configuration = PanelLedConfiguration.create(
      ledOnVelocity,
      ledOffVelocity,
      targetOutputDeviceFilter,
      selfEchoSuppressionWindow,
      lightStateSynchronizationInterval,
    );
    await this.panelLedConfigurationRepository.save(configuration);
    await this.midiOutputPort.connectTargetDevices(
      configuration.targetOutputDeviceFilter,
    );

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
