import { IndicatorVelocity } from '../../../domain/model/midi-panel-feedback/indicator-velocity.vo';
import { LightStateSynchronizationInterval } from '../../../domain/model/midi-panel-feedback/light-state-synchronization-interval.vo';
import { MidiOutputDeviceFilter } from '../../../domain/model/midi-panel-feedback/midi-output-device-filter.vo';
import { PanelLedConfiguration } from '../../../domain/model/midi-panel-feedback/panel-led-configuration.aggregate';
import { SelfEchoSuppressionWindow } from '../../../domain/model/midi-panel-feedback/self-echo-suppression-window.vo';
import type { PanelLedConfigurationRepository } from '../../../ports/out/midi-panel-feedback/panel-led-configuration.repository';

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
      LightStateSynchronizationInterval.reconstitute(
        configuration.lightStateSynchronizationInterval.seconds,
      ),
    );
  }
}
