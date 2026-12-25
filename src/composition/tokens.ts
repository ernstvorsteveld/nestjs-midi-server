/**
 * Actively bound internal DI Symbol tokens for NestJS composition modules.
 * Inbound use-case DI Symbol tokens remain exported exclusively from src/ports/in/.
 */
export const CLOCK_PORT = Symbol('CLOCK_PORT');
export const COMMAND_ID_GENERATOR_PORT = Symbol('COMMAND_ID_GENERATOR_PORT');
export const LOGGER_PORT = Symbol('LOGGER_PORT');
export const IN_PROCESS_ASYNC_EVENT_BUS = Symbol('IN_PROCESS_ASYNC_EVENT_BUS');
export const DOMAIN_EVENT_PUBLISHER = Symbol('DOMAIN_EVENT_PUBLISHER');
export const MIDI_ECHO_SUPPRESSION_PORT = Symbol('MIDI_ECHO_SUPPRESSION_PORT');
export const LIGHT_CONTROL_GRAPH = Symbol('LIGHT_CONTROL_GRAPH');
export const MIDI_PANEL_FEEDBACK_GRAPH = Symbol('MIDI_PANEL_FEEDBACK_GRAPH');
