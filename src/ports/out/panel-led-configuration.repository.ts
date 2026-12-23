import { PanelLedConfiguration } from '../../domain/model/panel-led-configuration.aggregate';

export const PANEL_LED_CONFIGURATION_REPOSITORY = Symbol(
  'PANEL_LED_CONFIGURATION_REPOSITORY',
);

/**
 * Outbound Aggregate Root repository for persisting and retrieving the active PanelLedConfiguration.
 */
export interface PanelLedConfigurationRepository {
  save(configuration: PanelLedConfiguration): Promise<void>;
  get(): Promise<PanelLedConfiguration>;
}
