import { IndicatorVelocity } from '../../../domain/model/indicator-velocity.vo';
import { MidiOutputDeviceFilter } from '../../../domain/model/midi-output-device-filter.vo';
import { PanelLedConfiguration } from '../../../domain/model/panel-led-configuration.aggregate';
import { SelfEchoSuppressionWindow } from '../../../domain/model/self-echo-suppression-window.vo';
import type { PanelLedConfigurationRepository } from '../../../ports/out/panel-led-configuration.repository';

/**
 * Per-instance in-memory Aggregate Root repository for the active PanelLedConfiguration.
 */
export class InMemoryPanelLedConfigurationRepository
  implements PanelLedConfigurationRepository
{
  private configuration: PanelLedConfiguration =
    PanelLedConfiguration.defaultConfiguration();

  public save(configuration: PanelLedConfiguration): Promise<void> {
    this.configuration = this.reconstitute(configuration);
    return Promise.resolve();
  }

  public get(): Promise<PanelLedConfiguration> {
    return Promise.resolve(this.reconstitute(this.configuration));
  }

  private reconstitute(
    configuration: PanelLedConfiguration,
  ): PanelLedConfiguration {
    return PanelLedConfiguration.reconstitute(
      IndicatorVelocity.reconstitute(configuration.ledOnVelocity.value),
      IndicatorVelocity.reconstitute(configuration.ledOffVelocity.value),
      configuration.targetOutputDeviceFilter !== undefined
        ? MidiOutputDeviceFilter.reconstitute(
            configuration.targetOutputDeviceFilter.value,
          )
        : undefined,
      SelfEchoSuppressionWindow.reconstitute(
        configuration.selfEchoSuppressionWindow.milliseconds,
      ),
    );
  }
}
