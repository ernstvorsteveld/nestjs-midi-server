import type { PanelLedConfiguration } from '../../../domain/model/midi-panel-feedback/panel-led-configuration.aggregate';

/**
 * Outbound Aggregate Root repository for persisting and retrieving the active PanelLedConfiguration.
 */
export interface PanelLedConfigurationRepository {
  save(configuration: PanelLedConfiguration): Promise<void>;
  get(): Promise<PanelLedConfiguration>;
}
