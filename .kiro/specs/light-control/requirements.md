# Requirements Document: Light Control

## Introduction

The Light Control capability enables toggling Philips Hue Lights between `ON` and `OFF`, performing direct Hold-to-Dim Light Intensity Ramps on mapped Dimmable Light MIDI buttons, and adjusting the Light Intensity of the Active Light—the most recently turned-on Hue Light—when it is a Dimmable Light, in response to hardware MIDI controller button presses and remote control commands. Within this capability, the system loads the Light Catalog (including dimming capability), Button Mappings, Intensity Button Mapping, Intensity Step, and Hold Threshold at startup, tracks the Active Light across completed Toggle Light Commands, Hold-to-Dim turn-on ramps, and external `OFF`-to-`ON` Observed Light State transitions during periodic Light State Synchronization, validates incoming triggers, accepts Toggle Light Commands and Adjust Light Intensity Commands through an asynchronous command lifecycle, manages direct Hold-to-Dim button interactions for mapped Dimmable Lights, and updates each target Hue Light's Light State or Light Intensity via the Hue Bridge.

## Requirements

### Requirement 1: Startup Configuration Loading

**User Story:** As a system operator, I want the system to load the Light Catalog and Button Mappings at startup, so that incoming MIDI and remote triggers can be resolved to their configured Hue Lights.

#### Acceptance Criteria

1.1. WHEN the system starts, the system shall load the Light Catalog containing each configured Hue Light's unique light identifier and light name.

1.2. WHEN the system starts, the system shall load the Button Mappings and associate each configured Button Identifier with its matching Hue Light in the Light Catalog by light name.

1.3. IF a configured Button Mapping references a light name that is not present in the Light Catalog, THEN the system shall treat that Button Identifier as unmapped without failing startup.

1.4. IF the Light Catalog configuration is missing or unreadable at startup, THEN the system shall start with an empty Light Catalog without failing startup.

1.5. IF the Button Mapping configuration is missing or unreadable at startup, THEN the system shall start with an empty set of Button Mappings without failing startup.

### Requirement 2: MIDI Controller Light Toggle

**User Story:** As a musician, I want pressing a mapped button on a connected MIDI controller to toggle the corresponding Hue Light while non-triggering and unmapped MIDI messages are ignored, so that I can control lighting reliably from my controller.

#### Acceptance Criteria

2.1. WHEN a connected MIDI controller emits a Note On Message with velocity greater than zero for a valid Button Identifier (an integer from 0 through 127 inclusive) that has an active Button Mapping not superseded by an Intensity Button Mapping and maps to a non-dimmable Hue Light, the system shall immediately accept a Toggle Light Command for that Button Identifier through the asynchronous command lifecycle without hold delay.

2.2. WHEN a connected MIDI controller emits a Note Off Message for a Button Identifier that does not have an active Hold-to-Dim press on a mapped Dimmable Light, the system shall ignore the message without accepting a command or changing any Hue Light.

2.3. WHEN a connected MIDI controller emits a Note On Message with velocity equal to zero for a Button Identifier that does not have an active Hold-to-Dim press on a mapped Dimmable Light, the system shall ignore the message without accepting a command or changing any Hue Light.

2.4. WHEN a connected MIDI controller emits an unsupported MIDI message type, the system shall ignore the message without accepting a command or changing any Hue Light.

2.5. IF a connected MIDI controller emits a Note On Message with velocity greater than zero for a valid Button Identifier that has neither an active Button Mapping nor an active Intensity Button Mapping, THEN the system shall ignore the message without accepting a command, changing any Hue Light, or interrupting subsequent input processing.

### Requirement 3: Remote Control Light Toggle

**User Story:** As a remote caller, I want to submit a Toggle Light Command for a mapped Button Identifier and receive immediate rejection for invalid or unmapped identifiers, so that I can control Hue Lights remotely with predictable validation.

#### Acceptance Criteria

3.1. WHEN a remote caller submits a Toggle Light Command for a valid Button Identifier (an integer from 0 through 127 inclusive) that has an active Button Mapping, the system shall accept the command asynchronously through the asynchronous command lifecycle.

3.2. IF a remote caller submits a Toggle Light Command with a missing, blank, non-integer, or out-of-range (outside 0 through 127 inclusive) Button Identifier, THEN the system shall reject the command as invalid without recording a command or changing any Hue Light.

3.3. IF a remote caller submits a Toggle Light Command for a valid Button Identifier (an integer from 0 through 127 inclusive) that has no active Button Mapping, THEN the system shall reject the command as not found without recording a command or changing any Hue Light.

### Requirement 4: Asynchronous Command Lifecycle and Light Toggling

**User Story:** As a system operator, I want every accepted Toggle Light Command to be recorded, executed asynchronously to flip the target Hue Light's Light State, processed idempotently, and handled fault-tolerantly, so that lighting control remains reliable across failures and restarts.

#### Acceptance Criteria

4.1. WHEN a Toggle Light Command is accepted, the system shall assign a unique Command Identifier and a timestamp and record the command with Command Status `PENDING` before asynchronous execution begins.

4.2. WHEN an accepted Toggle Light Command is executed asynchronously, the system shall query the mapped Hue Light's current Light State from the Hue Bridge.

4.3. WHEN the queried Light State of the mapped Hue Light is `ON` during Toggle Light Command execution, the system shall switch that Hue Light's Light State to `OFF` on the Hue Bridge and record the command's Command Status as `PROCESSED`.

4.4. WHEN the queried Light State of the mapped Hue Light is `OFF` during Toggle Light Command execution, the system shall switch that Hue Light's Light State to `ON` on the Hue Bridge and record the command's Command Status as `PROCESSED`.

4.5. The system shall process each accepted Toggle Light Command idempotently by Command Identifier so that no accepted command is executed more than once.

4.6. WHEN the system starts and one or more accepted Toggle Light Commands have Command Status `PENDING`, the system shall replay those pending commands for asynchronous execution.

4.7. IF querying the mapped Hue Light's current Light State from the Hue Bridge fails during asynchronous execution, THEN the system shall record the command's Command Status as `FAILED` without crashing or blocking subsequent commands.

4.8. IF updating the mapped Hue Light's Light State on the Hue Bridge fails during asynchronous execution, THEN the system shall record the command's Command Status as `FAILED` without crashing or blocking subsequent commands.

### Requirement 5: Intensity Control Configuration

**User Story:** As a system operator, I want the system to load each Hue Light's dimming capability, the Intensity Button Mapping, and the Intensity Step at startup with safe defaults, so that light intensity control works reliably out of the box and can be customized without risking startup failure.

#### Acceptance Criteria

5.1. WHEN the system starts, the system shall preserve each configured Hue Light's dimming capability in the Light Catalog, recording whether the Hue Light is a Dimmable Light and its optional Minimum Dim Level, defaulting to `1%` when a Dimmable Light has no configured Minimum Dim Level.

5.2. WHEN the system starts, the system shall load the Intensity Button Mapping associating two distinct valid Button Identifiers (integers from 0 through 127 inclusive)—a configurable Increase Intensity Button (defaulting to Button Identifier `36`) with Intensity Direction `INCREASE` and a configurable Decrease Intensity Button (defaulting to Button Identifier `37`) with Intensity Direction `DECREASE`.

5.3. WHEN the system starts, the system shall load the configurable Intensity Step as a positive percentage up to `100%` (defaulting to `10%` when omitted).

5.4. IF the Intensity Button Mapping configuration is missing, unreadable, or invalid (including non-integer Button Identifiers, Button Identifiers outside 0 through 127 inclusive, or identical Increase Intensity Button and Decrease Intensity Button identifiers) at startup, THEN the system shall fall back to the default Intensity Button Mapping (Button Identifier `36` for `INCREASE` and Button Identifier `37` for `DECREASE`) without failing startup.

5.5. IF the Intensity Step configuration is missing, unreadable, or invalid (less than or equal to `0%`, greater than `100%`, or non-numeric) at startup, THEN the system shall fall back to the default Intensity Step of `10%` without failing startup.

5.6. IF a Button Identifier assigned in the active Intensity Button Mapping also appears in a configured Button Mapping, THEN the system shall give precedence to the active Intensity Button Mapping and exclude that Button Identifier from the active Button Mappings so that the Increase Intensity Button and Decrease Intensity Button are never treated as light toggle buttons.

### Requirement 6: Active Light Tracking

**User Story:** As a user, I want the system to track the most recently turned-on Hue Light as the Active Light, so that subsequent intensity adjustments target that light automatically without requiring manual re-selection.

#### Acceptance Criteria

6.1. WHEN the system starts, the system shall have no Active Light selected until a Hue Light is switched from `OFF` to `ON`.

6.2. WHEN a Toggle Light Command succeeds in switching a Hue Light's Light State from `OFF` to `ON` on the Hue Bridge, the system shall record that Hue Light as the Active Light, replacing any previously tracked Active Light.

6.3. WHEN a Toggle Light Command switches a Hue Light's Light State from `ON` to `OFF` on the Hue Bridge, the system shall leave the currently tracked Active Light unchanged without clearing it or promoting another Hue Light.

6.4. WHEN a periodic Light State Synchronization cycle (after initial startup synchronization) observes a mapped Hue Light whose last known Light State—tracked across prior Light State Synchronization observations, completed Toggle Light Commands, and Hold-to-Dim operations that switch an `OFF` Dimmable Light to `ON`—was `OFF` now having an Observed Light State of `ON`, the system shall update that Hue Light's last known Light State to `ON` and record it as the Active Light, replacing any previously tracked Active Light; if multiple mapped Hue Lights transition from `OFF` to `ON` within the same cycle, the system shall deterministically select the transitioning Hue Light associated with the lowest active Button Identifier as the Active Light.

6.5. WHEN initial startup Light State Synchronization runs for a mapped Hue Light, or a periodic Light State Synchronization cycle observes a mapped Hue Light that has no prior last known Light State, observes no Observed Light State change (`ON` to `ON` or `OFF` to `OFF`), observes an external Observed Light State transition from `ON` to `OFF`, or fails to query a mapped Hue Light's Light State, the system shall not change the currently tracked Active Light on account of that Hue Light (preserving no Active Light at startup when none has been selected), while updating a mapped Hue Light's last known Light State whenever an Observed Light State is successfully determined during Light State Synchronization, changed by a completed Toggle Light Command, or switched to `ON` by a Hold-to-Dim operation.

6.6. WHEN Light State Synchronization determines a mapped Hue Light's Observed Light State incorporating Light Reachability, the system shall treat becoming unreachable from a last known Light State of `ON` as an `ON`-to-`OFF` transition—updating that Hue Light's last known Light State to `OFF` without changing the currently tracked Active Light—and shall treat subsequently reconnecting as reachable and `ON` from a last known Light State of `OFF` during a periodic Light State Synchronization cycle as an `OFF`-to-`ON` transition—updating that Hue Light's last known Light State to `ON` and promoting it to the Active Light subject to the deterministic lowest active Button Identifier tie-breaking rule in `6.4` and the initial startup baseline rule in `6.5`.

### Requirement 7: MIDI Controller Light Intensity Adjustment

**User Story:** As a musician, I want pressing the configured intensity buttons on a connected MIDI controller to increase or decrease the Active Light's Light Intensity while safely ignoring inapplicable triggers, so that I can control brightness smoothly from my controller.

#### Acceptance Criteria

7.1. WHEN a connected MIDI controller emits a Note On Message with velocity greater than zero for the configured Increase Intensity Button while an Active Light is selected and is a Dimmable Light, the system shall accept an Adjust Light Intensity Command for that Active Light with Intensity Direction `INCREASE` through the asynchronous command lifecycle.

7.2. WHEN a connected MIDI controller emits a Note On Message with velocity greater than zero for the configured Decrease Intensity Button while an Active Light is selected and is a Dimmable Light, the system shall accept an Adjust Light Intensity Command for that Active Light with Intensity Direction `DECREASE` through the asynchronous command lifecycle.

7.3. IF a connected MIDI controller emits a Note On Message with velocity greater than zero for the configured Increase Intensity Button or Decrease Intensity Button when no Active Light is currently selected, THEN the system shall ignore the message without accepting a command, changing any Hue Light, or interrupting subsequent input processing.

7.4. IF a connected MIDI controller emits a Note On Message with velocity greater than zero for the configured Increase Intensity Button or Decrease Intensity Button when the Active Light is not a Dimmable Light, THEN the system shall ignore the message without accepting a command, changing any Hue Light, or interrupting subsequent input processing.

7.5. WHEN a connected MIDI controller emits a Note Off Message, a Note On Message with velocity equal to zero, or an unsupported MIDI message type for the Increase Intensity Button or Decrease Intensity Button, the system shall ignore the message without accepting a command or changing any Hue Light.

### Requirement 8: Remote Control Light Intensity Adjustment

**User Story:** As a remote caller, I want to submit an Adjust Light Intensity Command to increase or decrease the Active Light's Light Intensity and receive immediate rejection when the request is invalid or no dimmable Active Light is available, so that I can adjust brightness remotely with predictable validation.

#### Acceptance Criteria

8.1. WHEN a remote caller submits an Adjust Light Intensity Command with a valid Intensity Direction (`INCREASE` or `DECREASE`) while an Active Light is selected and is a Dimmable Light, the system shall accept the command for that Active Light asynchronously through the asynchronous command lifecycle.

8.2. IF a remote caller submits an Adjust Light Intensity Command with a missing, blank, or unsupported Intensity Direction, THEN the system shall reject the command as invalid without recording a command or changing any Hue Light.

8.3. IF a remote caller submits a valid Adjust Light Intensity Command when no Active Light is currently selected, THEN the system shall reject the command as conflicted without recording a command or changing any Hue Light.

8.4. IF a remote caller submits a valid Adjust Light Intensity Command when the currently selected Active Light is not a Dimmable Light, THEN the system shall reject the command as conflicted without recording a command or changing any Hue Light.

### Requirement 9: Asynchronous Light Intensity Adjustment Lifecycle

**User Story:** As a system operator, I want every accepted Adjust Light Intensity Command to be recorded, executed asynchronously with safe intensity clamping and `OFF`-light protection, processed idempotently, and handled fault-tolerantly, so that light intensity control remains reliable across failures and restarts.

#### Acceptance Criteria

9.1. WHEN an Adjust Light Intensity Command is accepted, the system shall assign a unique Command Identifier and a timestamp and record the command targeting the current Active Light with Command Status `PENDING` before asynchronous execution begins.

9.2. WHEN an accepted Adjust Light Intensity Command is executed asynchronously, the system shall query the target Hue Light's current Light State, current Light Intensity, dimming capability, and Minimum Dim Level from the Hue Bridge.

9.3. WHEN the target Hue Light is a Dimmable Light and its queried Light State is `OFF` during Adjust Light Intensity Command execution, the system shall ignore the intensity adjustment without updating the Hue Light's Light Intensity or switching its Light State to `ON`, and shall record the command's Command Status as `PROCESSED`.

9.4. WHEN the target Hue Light is a Dimmable Light, its queried Light State is `ON`, and the command's Intensity Direction is `INCREASE`, the system shall calculate the new Light Intensity as the current Light Intensity plus the configured Intensity Step clamped to the inclusive range from the Hue Light's Minimum Dim Level (or `1%` when no Minimum Dim Level is specified) through `100%`, update the Hue Light's Light Intensity on the Hue Bridge, and record the command's Command Status as `PROCESSED`.

9.5. WHEN the target Hue Light is a Dimmable Light, its queried Light State is `ON`, and the command's Intensity Direction is `DECREASE`, the system shall calculate the new Light Intensity as the current Light Intensity minus the configured Intensity Step clamped to at least the Hue Light's Minimum Dim Level (or `1%` when no Minimum Dim Level is specified), keeping the Hue Light's Light State `ON`, update the Hue Light's Light Intensity on the Hue Bridge, and record the command's Command Status as `PROCESSED`.

9.6. IF the target Hue Light is reported as not a Dimmable Light during asynchronous Adjust Light Intensity Command execution, THEN the system shall record the command's Command Status as `FAILED` without updating the Hue Light's Light Intensity, crashing, or blocking subsequent commands.

9.7. The system shall process each accepted Adjust Light Intensity Command idempotently by Command Identifier so that no accepted command is executed more than once.

9.8. WHEN the system starts and one or more accepted Adjust Light Intensity Commands have Command Status `PENDING`, the system shall replay those pending commands for asynchronous execution.

9.9. IF querying the target Hue Light's current Light State and Light Intensity from the Hue Bridge fails during asynchronous execution, THEN the system shall record the command's Command Status as `FAILED` without crashing or blocking subsequent commands.

9.10. IF updating the target Hue Light's Light Intensity on the Hue Bridge fails during asynchronous execution, THEN the system shall record the command's Command Status as `FAILED` without crashing or blocking subsequent commands.

### Requirement 10: Direct Hold-to-Dim Light Intensity Control

**User Story:** As a musician, I want a short press on a mapped Dimmable Light's MIDI button to toggle the light and a press-and-hold on that same button to smoothly ramp its Light Intensity up or down until release, so that I can toggle and dim any mapped Dimmable Light directly from its own button while keeping dedicated intensity buttons and remote control intact.

#### Acceptance Criteria

10.1. WHEN the system starts, the system shall load the configurable Hold Threshold as a positive integer duration in milliseconds, defaulting to `400 ms` when omitted.

10.2. IF the Hold Threshold configuration is missing, unreadable, blank, non-integer, or less than or equal to `0 ms` at startup, THEN the system shall fall back to the default Hold Threshold of `400 ms` without failing startup.

10.3. WHEN a connected MIDI controller emits a Note On Message with velocity greater than zero for a valid Button Identifier (an integer from 0 through 127 inclusive) that has an active Button Mapping (not superseded by an Intensity Button Mapping) to a Dimmable Light and subsequently emits a release (a Note Off Message or a Note On Message with velocity equal to zero) for that same Button Identifier before the configured Hold Threshold elapses, the system shall immediately accept a Toggle Light Command for that Button Identifier through the asynchronous command lifecycle upon release.

10.4. WHEN a mapped Dimmable Light's button remains pressed at or beyond the configured Hold Threshold without release, the system shall query that Hue Light's current Light State, current Light Intensity, dimming capability, and Minimum Dim Level from the Hue Bridge and, when the Hue Light is a Dimmable Light in Light State `ON`, start a smooth continuous Light Intensity Ramp for that Dimmable Light in its selected Intensity Direction without toggling the light `OFF`.

10.5. WHEN a mapped Dimmable Light's button remains pressed at or beyond the configured Hold Threshold without release while the queried Hue Light is a Dimmable Light in Light State `OFF`, the system shall switch that Dimmable Light's Light State to `ON` on the Hue Bridge at its previous Light Intensity, record that Dimmable Light as the Active Light (replacing any previously tracked Active Light) and update its last known Light State to `ON`, and start a smooth continuous Light Intensity Ramp from that intensity in its selected Intensity Direction.

10.6. WHEN starting a Light Intensity Ramp for a Dimmable Light, the system shall select the Intensity Direction (`INCREASE` or `DECREASE`) independently per Dimmable Light by alternating across consecutive holds (defaulting to `INCREASE` on the first hold), automatically reversing to `DECREASE` whenever the light's current Light Intensity is already at `100%` and automatically reversing to `INCREASE` whenever the light's current Light Intensity is already at or below its Minimum Dim Level (or `1%` when unspecified), while clamping the ramp within the inclusive range from the light's Minimum Dim Level (or `1%` when unspecified) through `100%` without switching the light `OFF`.

10.7. WHEN a connected MIDI controller emits a Note Off Message or a Note On Message with velocity equal to zero for a Button Identifier after the configured Hold Threshold has elapsed (while a Light Intensity Ramp is starting or active), the system shall stop the Light Intensity Ramp on the Hue Bridge without accepting a Toggle Light Command or switching the Hue Light `OFF`.

10.8. IF a connected MIDI controller emits another Note On Message with velocity greater than zero for a Button Identifier that already has an active Hold-to-Dim press or Light Intensity Ramp, THEN the system shall ignore the duplicate press without restarting the Hold Threshold, starting a duplicate Light Intensity Ramp, or accepting a Toggle Light Command.

10.9. WHILE one mapped Dimmable Light button has an active Hold-to-Dim press or Light Intensity Ramp, the system shall track press state and Hold Threshold independently per mapped Button Identifier and shall track Intensity Direction alternation and Light Intensity Ramps independently per Dimmable Light, so that concurrent interactions on different mapped lights, dedicated intensity buttons, and remote commands do not interfere with one another.

10.10. IF a Hue Light configured as a Dimmable Light is reported as not a Dimmable Light by the Hue Bridge when a hold reaches the Hold Threshold, THEN the system shall clear the button's active press state without starting a Light Intensity Ramp or accepting a Toggle Light Command on subsequent release, and shall handle the condition safely without crashing or blocking subsequent MIDI Input or commands.

10.11. IF querying the Hue Bridge, switching an `OFF` Dimmable Light to `ON`, starting a Light Intensity Ramp, or stopping a Light Intensity Ramp fails during Hold-to-Dim operation, THEN the system shall isolate the failure and clear the button's active ramp state cleanly without crashing, leaving a stuck press state, or blocking subsequent MIDI Input, Toggle Light Commands, or Adjust Light Intensity Commands.
