# Requirements Document: MIDI Panel Feedback

## Introduction

The MIDI Panel Feedback capability automatically synchronizes physical Button Indicator Lights on connected Target MIDI Output Devices whenever a Hue Light is toggled `ON` or `OFF` by a completed Toggle Light Command from the Light Control capability. At startup, the system loads the Panel LED Configuration specifying the LED On Velocity, LED Off Velocity, optional Target MIDI Output Device name filter, and Self-Echo Suppression Window with safe fallback defaults. Whenever a Toggle Light Command succeeds in switching a Hue Light's Light State—whether triggered by MIDI Input or remote control—the system delivers a corresponding Note On Indicator Signal for the mapped Button Identifier across all connected Target MIDI Output Devices (excluding recognized MIDI Loopback Devices by default), suppresses self-generated MIDI echoes arriving within the Self-Echo Suppression Window, and isolates missing devices and output delivery errors so Hue Light control is never disrupted.

This capability reacts solely to completed Toggle Light Commands from the Light Control capability. It does not synchronize Button Indicator Lights with the Hue Bridge at startup, expose remote control interfaces, visually differentiate the Active Light, or illuminate intensity buttons.

## Requirements

### Requirement 1: Panel LED Configuration at Startup

**User Story:** As a system operator, I want the system to load configurable LED On Velocity, LED Off Velocity, optional Target MIDI Output Device name filter, and Self-Echo Suppression Window settings at startup with safe defaults, so that MIDI button indicators match my controller hardware without feedback loops or startup failures.

#### Acceptance Criteria

1.1. WHEN the system starts, the system shall load the Panel LED Configuration consisting of a configurable LED On Velocity (an integer Indicator Velocity from 0 through 127 inclusive, defaulting to `127` when omitted) and a configurable LED Off Velocity (an integer Indicator Velocity from 0 through 127 inclusive, defaulting to `0` when omitted).

1.2. IF the LED On Velocity configuration is missing, unreadable, blank, non-integer, or outside the inclusive range 0 through 127 at startup, THEN the system shall fall back to the default LED On Velocity of `127` without failing startup and without overriding a valid LED Off Velocity.

1.3. IF the LED Off Velocity configuration is missing, unreadable, blank, non-integer, or outside the inclusive range 0 through 127 at startup, THEN the system shall fall back to the default LED Off Velocity of `0` without failing startup and without overriding a valid LED On Velocity.

1.4. WHEN the system starts, the system shall load an optional Target MIDI Output Device name filter so that when a non-blank filter is configured, only connected MIDI Output Devices matching that filter are selected as Target MIDI Output Devices, and when the filter is missing, unreadable, or blank, all connected MIDI Output Devices except recognized MIDI Loopback Devices are selected as Target MIDI Output Devices without failing startup and without overriding other valid Panel LED Configuration settings.

1.5. WHEN the system starts, the system shall load an optional Self-Echo Suppression Window duration as a non-negative integer in milliseconds (defaulting to `250 ms` when omitted, where `0 ms` disables self-echo suppression).

1.6. IF the Self-Echo Suppression Window configuration is missing, unreadable, blank, non-integer, or negative at startup, THEN the system shall fall back to the default Self-Echo Suppression Window of `250 ms` without failing startup and without overriding other valid Panel LED Configuration settings.

### Requirement 2: Synchronizing Button Indicator Lights on Hue Light Toggle

**User Story:** As a musician, I want the mapped button's Button Indicator Light on my MIDI panel to turn on or off automatically whenever its Hue Light is toggled by MIDI Input or remote control, so that my panel accurately reflects the toggled Light State.

#### Acceptance Criteria

2.1. WHEN a Toggle Light Command from the Light Control capability succeeds in switching a Hue Light to Light State `ON` for a mapped Button Identifier—whether triggered by MIDI Input or remote control—the system shall turn on the corresponding Button Indicator Light for that Button Identifier using the configured LED On Velocity across all connected Target MIDI Output Devices.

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

3.6. WHEN the system delivers a Note On Indicator Signal with Indicator Velocity greater than zero for a Button Identifier to one or more connected Target MIDI Output Devices, IF an incoming Note On Message with the same Button Identifier and matching velocity arrives via MIDI Input within the configured Self-Echo Suppression Window, THEN the system shall classify it as a self-generated echo and suppress it without accepting a Toggle Light Command or Adjust Light Intensity Command and without changing any Hue Light.

3.7. WHEN an incoming Note On Message arrives via MIDI Input for a different Button Identifier, with a velocity that does not match a recently delivered Note On Indicator Signal, after the configured Self-Echo Suppression Window has elapsed, or while the Self-Echo Suppression Window is `0 ms`, the system shall not suppress the message so that normal MIDI Input handling proceeds without delay or interference.
