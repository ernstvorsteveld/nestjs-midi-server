import type { LoadedPanelLedConfiguration } from './load-panel-led-configuration.use-case';

export const GET_PANEL_LED_CONFIGURATION_USE_CASE = Symbol(
  'GET_PANEL_LED_CONFIGURATION_USE_CASE',
);

/**
 * Inbound query port returning the currently persisted Panel LED Configuration snapshot.
 */
export interface GetPanelLedConfigurationUseCase {
  execute(): Promise<LoadedPanelLedConfiguration>;
}
