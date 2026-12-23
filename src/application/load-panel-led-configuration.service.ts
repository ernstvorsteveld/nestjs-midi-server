import { PanelLedConfiguration } from '../domain/model/panel-led-configuration.aggregate';
import type {
  LoadedPanelLedConfiguration,
  LoadPanelLedConfigurationUseCase,
} from '../ports/in/load-panel-led-configuration.use-case';
import type { MidiOutputPort } from '../ports/out/midi-output.port';
import type { PanelLedConfigurationPort } from '../ports/out/panel-led-configuration.port';
import type { PanelLedConfigurationRepository } from '../ports/out/panel-led-configuration.repository';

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
    } = await this.panelLedConfigurationPort.loadPanelLedConfiguration();
    const configuration = PanelLedConfiguration.create(
      ledOnVelocity,
      ledOffVelocity,
      targetOutputDeviceFilter,
      selfEchoSuppressionWindow,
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
    };
  }
}
