# Requirements Document: MIDI Panel Feedback

## Introduction

The MIDI Panel Feedback capability automatically synchronizes physical Button Indicator Lights on connected Target MIDI Output Devices to reflect the Light State of mapped Hue Lights—immediately after a completed Toggle Light Command from the Light Control capability, immediately when a Hold-to-Dim Light Intensity Ramp switches an `OFF` Dimmable Light to `ON`, and through initial startup and periodic Light State Synchronization with the Hue Bridge when enabled. At startup, the system loads the Panel LED Configuration specifying the LED On Velocity, LED Off Velocity, optional Target MIDI Output Device name filter, Self-Echo Suppression Window, and Light State Synchronization Interval with safe fallback defaults. Whenever a Toggle Light Command succeeds in switching a Hue Light's Light State—whether triggered by MIDI Input or remote control—or a Hold-to-Dim Light Intensity Ramp switches an `OFF` Dimmable Light to `ON`, or when Light State Synchronization determines the Observed Light State (accounting for Light Reachability) of mapped Hue Lights, the system delivers corresponding Note On Indicator Signals for each active mapped Button Identifier across all connected Target MIDI Output Devices (excluding recognized MIDI Loopback Devices by default), suppresses self-generated MIDI echoes arriving within the Self-Echo Suppression Window, and isolates missing devices, Hue Bridge query failures, reachability lookup fallbacks, and output delivery errors so Hue Light control is never disrupted.

This capability does not expose remote control interfaces, visually differentiate the Active Light, or illuminate intensity buttons.

## Requirements

### Requirement 1: Panel LED Configuration at Startup

**User Story:** As a system operator, I want the system to load configurable LED On Velocity, LED Off Velocity, optional Target MIDI Output Device name filter, Self-Echo Suppression Window, and Light State Synchronization Interval settings at startup with safe defaults, so that MIDI button indicators stay synchronized with my controller hardware and Hue Lights without feedback loops or startup failures.

#### Acceptance Criteria

1.1. WHEN the system starts, the system shall load the Panel LED Configuration consisting of a configurable LED On Velocity (an integer Indicator Velocity from 0 through 127 inclusive, defaulting to `127` when omitted) and a configurable LED Off Velocity (an integer Indicator Velocity from 0 through 127 inclusive, defaulting to `0` when omitted).

1.2. IF the LED On Velocity configuration is missing, unreadable, blank, non-integer, or outside the inclusive range 0 through 127 at startup, THEN the system shall fall back to the default LED On Velocity of `127` without failing startup and without overriding a valid LED Off Velocity.

1.3. IF the LED Off Velocity configuration is missing, unreadable, blank, non-integer, or outside the inclusive range 0 through 127 at startup, THEN the system shall fall back to the default LED Off Velocity of `0` without failing startup and without overriding a valid LED On Velocity.

1.4. WHEN the system starts, the system shall load an optional Target MIDI Output Device name filter so that when a non-blank filter is configured, only connected MIDI Output Devices matching that filter are selected as Target MIDI Output Devices, and when the filter is missing, unreadable, or blank, all connected MIDI Output Devices except recognized MIDI Loopback Devices are selected as Target MIDI Output Devices without failing startup and without overriding other valid Panel LED Configuration settings.

1.5. WHEN the system starts, the system shall load an optional Self-Echo Suppression Window duration as a non-negative integer in milliseconds (defaulting to `250 ms` when omitted, where `0 ms` disables self-echo suppression).

1.6. IF the Self-Echo Suppression Window configuration is missing, unreadable, blank, non-integer, or negative at startup, THEN the system shall fall back to the default Self-Echo Suppression Window of `250 ms` without failing startup and without overriding other valid Panel LED Configuration settings.

1.7. WHEN the system starts, the system shall load an optional Light State Synchronization Interval as a non-negative integer in seconds (defaulting to `10 seconds` when omitted, where `0 seconds` disables both initial startup and periodic Light State Synchronization).

1.8. IF the Light State Synchronization Interval configuration is missing, unreadable, blank, non-integer, or negative at startup, THEN the system shall fall back to the default Light State Synchronization Interval of `10 seconds` without failing startup and without overriding other valid Panel LED Configuration settings.

### Requirement 2: Synchronizing Button Indicator Lights on Hue Light Toggle

**User Story:** As a musician, I want the mapped button's Button Indicator Light on my MIDI panel to turn on or off automatically whenever its Hue Light is toggled by MIDI Input or remote control, so that my panel accurately reflects the toggled Light State.

#### Acceptance Criteria

2.1. WHEN a Toggle Light Command from the Light Control capability succeeds in switching a Hue Light to Light State `ON` for a mapped Button Identifier—whether triggered by MIDI Input or remote control—or when a Hold-to-Dim Light Intensity Ramp from the Light Control capability switches an `OFF` Dimmable Light to Light State `ON` for a mapped Button Identifier, the system shall turn on the corresponding Button Indicator Light for that Button Identifier using the configured LED On Velocity across all connected Target MIDI Output Devices.

2.2. WHEN a Toggle Light Command from the Light Control capability succeeds in switching a Hue Light to Light State `OFF` for a mapped Button Identifier—whether triggered by MIDI Input or remote control—the system shall turn off the corresponding Button Indicator Light for that Button Identifier using the configured LED Off Velocity across all connected Target MIDI Output Devices.

2.3. IF a Toggle Light Command fails during execution (such as when querying or updating the Hue Bridge fails), THEN the system shall not emit any Note On Indicator Signal or alter any Button Indicator Light.

2.4. IF an incoming MIDI Input or remote Toggle Light Command is rejected or ignored without changing a Hue Light's Light State, THEN the system shall not emit any Note On Indicator Signal or alter any Button Indicator Light.

### Requirement 3: Target MIDI Output Delivery, Fault Isolation, and Feedback Loop Prevention

**User Story:** As a system operator, I want Button Indicator Light updates to be delivered only to connected Target MIDI Output Devices while isolating missing devices and delivery errors and suppressing self-generated MIDI echoes, so that MIDI Panel Feedback remains reliable and never causes unintended Hue Light toggles or disrupts Hue Light control.

#### Acceptance Criteria

3.1. WHEN a Button Indicator Light update is triggered for a target Button Identifier and Indicator Velocity, the system shall deliver a Note On Indicator Signal carrying that Button Identifier and Indicator Velocity to every connected Target MIDI Output Device, excluding recognized MIDI Loopback Devices when no Target MIDI Output Device name filter is configured.

3.2. WHEN the system starts with no connected Target MIDI Output Devices, the system shall start normally without failing or impairing Light Control operation.

3.3. IF no Target MIDI Output Devices are connected when a Button Indicator Light update is triggered, THEN the system shall safely ignore the update without failing, crashing, or affecting Hue Light control or the completed Toggle Light Command's Command Status.

3.4. IF delivering a Note On Indicator Signal to a connected Target MIDI Output Device fails, THEN the system shall isolate the failure so that delivery to any remaining connected Target MIDI Output Devices still proceeds, subsequent Button Indicator Light updates continue working, and Hue Light control and the completed Toggle Light Command's Command Status remain unaffected and unreverted.

3.5. The system shall process MIDI Panel Feedback idempotently by Command Identifier so that a completed Toggle Light Command triggers at most one Button Indicator Light update per connected Target MIDI Output Device and feedback processing never disrupts Toggle Light Command processing.

3.6. WHEN the system delivers a Note On Indicator Signal with Indicator Velocity greater than zero for a Button Identifier to one or more connected Target MIDI Output Devices, IF an incoming Note On Message with the same Button Identifier and matching velocity arrives via MIDI Input within the configured Self-Echo Suppression Window, THEN the system shall classify it as a self-generated echo and suppress it without accepting a Toggle Light Command or Adjust Light Intensity Command, without starting Hold-to-Dim press tracking or a Light Intensity Ramp, and without changing any Hue Light.

3.7. WHEN an incoming Note On Message arrives via MIDI Input for a different Button Identifier, with a velocity that does not match a recently delivered Note On Indicator Signal, after the configured Self-Echo Suppression Window has elapsed, or while the Self-Echo Suppression Window is `0 ms`, the system shall not suppress the message so that normal MIDI Input handling proceeds without delay or interference.

### Requirement 4: Initial and Periodic Light State Synchronization

**User Story:** As a musician, I want the system to synchronize Button Indicator Lights with the Hue Bridge at startup and periodically thereafter when enabled, so that my MIDI panel stays aligned with external light and power changes and recovers automatically after controller resets without disrupting lighting control.

#### Acceptance Criteria

4.1. WHEN the system starts with a Light State Synchronization Interval greater than `0 seconds`, the system shall run an initial Light State Synchronization cycle after startup configuration loading completes and repeat Light State Synchronization periodically at the configured Light State Synchronization Interval.

4.2. WHEN a Light State Synchronization cycle runs, the system shall query the Hue Bridge for the current Light State and Light Reachability to determine the Observed Light State of each Hue Light referenced by an active Button Mapping (present in the Light Catalog and not superseded by the active Intensity Button Mapping) and deliver a Note On Indicator Signal for every active mapped Button Identifier—using the configured LED On Velocity for Observed Light State `ON` and the configured LED Off Velocity for Observed Light State `OFF`—across all connected Target MIDI Output Devices on every cycle even when the Observed Light State has not changed, subject to the configured Self-Echo Suppression Window and leaving intensity buttons unlit.

4.3. WHILE the configured Light State Synchronization Interval is `0 seconds`, the system shall disable both initial startup and periodic Light State Synchronization so that the system performs no synchronization queries against the Hue Bridge and updates Button Indicator Lights solely in response to completed Toggle Light Commands and Hold-to-Dim operations that switch an `OFF` Dimmable Light to `ON`.

4.4. IF the Light State Synchronization Interval elapses while a Light State Synchronization cycle is already in progress, THEN the system shall skip or defer the overlapping trigger so that no two Light State Synchronization cycles execute concurrently.

4.5. IF no active Button Mappings exist when a Light State Synchronization cycle runs, THEN the system shall complete the cycle safely without querying the Hue Bridge, emitting any Note On Indicator Signal, failing startup, or preventing future synchronization cycles.

4.6. IF no Target MIDI Output Devices are connected when a Light State Synchronization cycle runs, THEN the system shall safely omit Note On Indicator Signal delivery without failing startup, failing the synchronization cycle, impairing Hue Bridge Light State observation, or disrupting Light Control operation or future synchronization cycles.

4.7. IF querying the Hue Bridge for one or more mapped Hue Lights fails during a Light State Synchronization cycle, THEN the system shall isolate each failure so that no Note On Indicator Signal is emitted for any Hue Light whose query failed, querying and indicator synchronization for the remaining mapped Hue Lights in the cycle still proceed, startup does not fail, future synchronization cycles continue running, and Toggle Light Command and Adjust Light Intensity Command processing remain unaffected.

4.8. IF delivering a Note On Indicator Signal to a connected Target MIDI Output Device fails during a Light State Synchronization cycle, THEN the system shall isolate the failure so that delivery to remaining connected Target MIDI Output Devices and remaining mapped Button Identifiers in the cycle still proceeds, future synchronization cycles continue running, and Toggle Light Command and Adjust Light Intensity Command processing remain unaffected.

4.9. WHEN a Light State Synchronization cycle retrieves Light Reachability for a mapped Hue Light from the Hue Bridge, the system shall determine its Observed Light State as `OFF` whenever the Hue Light is reported as unreachable (even if its recorded on/off Light State is `ON`), delivering a Note On Indicator Signal with the configured LED Off Velocity, and as `ON` only when the Hue Light is reported as both reachable and `ON`, delivering a Note On Indicator Signal with the configured LED On Velocity (and `OFF` with the configured LED Off Velocity when reachable and `OFF`).

4.10. IF Light Reachability information cannot be retrieved from the Hue Bridge or is absent for a mapped Hue Light during a Light State Synchronization cycle, THEN the system shall record a warning and fall back to that Hue Light's reported on/off Light State as its Observed Light State without failing startup, failing the synchronization cycle, impairing per-light Light State query failure isolation, or disrupting future synchronization cycles or Light Control operation.
