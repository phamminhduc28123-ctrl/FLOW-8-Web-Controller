# Flow 8 Web Controller - First Build Plan

## Goal

Build the first version of a Chrome-only web app for controlling a Behringer Flow 8 digital mixer over Bluetooth.

The app is intended for live performance. The first build should focus on a clear mixer-style layout, Web Bluetooth connection, BLE service/characteristic discovery, raw protocol debugging, and placeholders for full mixer controls and per-channel spectrum analyzers.

The visual design does not need to be polished yet. Functionality, structure, and protocol discovery are the priority.

## Core Constraints

- Target browser: Google Chrome.
- Bluetooth connection should use the Web Bluetooth API.
- Target device: Behringer Flow 8 digital mixer.
- The app should eventually include all functions from the official Flow 8 mobile app.
- The first build should not assume the Flow 8 BLE protocol is known.
- The app must include a Bluetooth debug/protocol panel for discovering the mixer protocol.
- The per-channel spectrum analyzer should be included in the layout as a placeholder first.
- Do not use the device microphone for the spectrum analyzer.
- Do not use USB audio interface functionality.
- Do not implement fake mixer control behavior as if it were real.
- Do not target Safari, Firefox, or iOS browsers for the first version.

## Important Technical Note About Spectrum Analysis

The requested spectrum analyzer is for each channel input of the mixer, not for the device microphone.

Because the browser will not receive per-channel audio unless the mixer exposes that data over Bluetooth, the first version should only reserve UI space for per-channel spectrum analyzers.

A real per-channel spectrum analyzer is only possible if one of these is true:

- The Flow 8 sends per-channel spectrum data over Bluetooth.
- The Flow 8 sends enough per-channel audio or metering data over Bluetooth to calculate or approximate spectrum.
- The official app receives internal mixer analysis data through the BLE protocol.

If the Flow 8 only sends control data and simple level meters, the web app can show per-channel level meters, but not true per-channel frequency spectrum without another audio source.

## Recommended Stack

- Vite
- React
- TypeScript
- Web Bluetooth API
- Plain CSS for the first build

Avoid adding a large UI framework in the first build. Mixer controls are specialized, and the prototype should stay simple and inspectable.

## First Build Scope

The first build should include:

1. Static Flow 8-style mixer control surface.
2. Top connection bar with Bluetooth controls.
3. Horizontal channel-strip layout.
4. Placeholder controls for all major mixer functions.
5. Selected channel detail panel.
6. Master section.
7. Scene/snapshot placeholder section.
8. Bluetooth diagnostic panel.
9. Web Bluetooth client module.
10. Protocol placeholder module.
11. Basic mixer state model.
12. Dark, touch-friendly live-performance styling.

The first build should not include:

- Real mixer command implementation before protocol discovery.
- Fake BLE payloads.
- Device microphone spectrum analysis.
- USB audio handling.
- Production-level styling.
- Full scene save/load behavior.
- Automatic sync behavior unless the BLE protocol has been discovered.

## Suggested File Structure

```text
src/
  main.tsx
  App.tsx
  styles.css
  bluetooth/
    flow8Client.ts
    protocol.ts
    types.ts
  state/
    mixerTypes.ts
    initialMixerState.ts
  components/
    TopBar.tsx
    MixerSurface.tsx
    ChannelStrip.tsx
    SelectedChannelPanel.tsx
    MasterSection.tsx
    BluetoothDebugPanel.tsx
    SpectrumPlaceholder.tsx
    Meter.tsx
    Fader.tsx
```

## Main Layout

```text
+---------------------------------------------------------------------+
| FLOW 8 WEB CONTROLLER                                                |
| [Connect Flow 8] [Disconnect] [Status] [Sync] [Fullscreen] [Debug]   |
+---------------------------------------------------------------------+

+---------------------------------------------------------------------+
| GLOBAL SECTION                                                       |
| Main Out Meter     Monitor Out Meter     FX Return     Scenes        |
+---------------------------------------------------------------------+

+---------------------------------------------------------------------+
| CHANNEL STRIPS                                                       |
|                                                                     |
| [CH 1] [CH 2] [CH 3/4] [CH 5/6] [BT/USB] [FX Return] [Main] [Mon]    |
|                                                                     |
| Each channel strip:                                                  |
| - Channel label                                                      |
| - Spectrum placeholder                                               |
| - Level meter placeholder                                            |
| - Mute                                                              |
| - Solo/PFL placeholder                                               |
| - Gain                                                              |
| - Pan                                                               |
| - FX send                                                           |
| - Monitor send                                                      |
| - Main fader                                                        |
+---------------------------------------------------------------------+

+---------------------------------------------------------------------+
| SELECTED CHANNEL DETAIL                                              |
| Input | EQ | Compressor | Sends | Routing                            |
+---------------------------------------------------------------------+

+---------------------------------------------------------------------+
| MASTER SECTION                                                       |
| Main Master | Monitor Out | FX Return                                |
+---------------------------------------------------------------------+

+---------------------------------------------------------------------+
| BLUETOOTH DEBUG / PROTOCOL PANEL                                     |
| Services | Characteristics | Notifications | Raw Commands | Logs     |
+---------------------------------------------------------------------+
```

## Suggested Channel Set For First Layout

Use this initial channel set unless testing shows a better mapping:

```text
CH 1
CH 2
CH 3/4
CH 5/6
BT/USB
FX Return
Main
Monitor
```

This can later be changed to separate source channels if the protocol exposes them separately:

```text
CH 1
CH 2
CH 3
CH 4
CH 5
CH 6
Bluetooth
USB
FX Return
Main
Monitor
```

## Mixer State Model

Create a basic state model for local UI state and future BLE sync.

Example channel type:

```ts
export type MixerChannel = {
  id: string;
  name: string;
  type: "mono" | "stereo" | "source" | "fx" | "main" | "monitor";
  muted: boolean;
  solo: boolean;
  gain: number;
  pan: number;
  fader: number;
  fxSend: number;
  monitorSend: number;
  meterLevel: number;
};
```

Example app state:

```ts
export type MixerState = {
  selectedChannelId: string | null;
  channels: MixerChannel[];
  mainFader: number;
  monitorFader: number;
  fxReturnFader: number;
};
```

## Top Bar Requirements

The top bar should include:

- Connect Flow 8 button.
- Disconnect button.
- Connection status.
- Sync Mixer button placeholder.
- Fullscreen button.
- Debug panel toggle.

Connection status values:

```text
Unsupported browser
Disconnected
Requesting device
Connecting
Connected
Disconnected unexpectedly
Error
```

## Channel Strip Requirements

Each channel strip should include:

- Channel name.
- Spectrum analyzer placeholder.
- Level meter placeholder.
- Mute button.
- Solo/PFL button placeholder.
- Gain control.
- Pan control.
- FX send control.
- Monitor send control.
- Main fader.

For the first build, controls can update local UI state only. The UI should clearly indicate that these controls are local-only until BLE command mapping is implemented.

Suggested warning text:

```text
Local only: BLE command not mapped
```

## Selected Channel Panel Requirements

The selected channel panel should open or update when a channel is selected.

Sections:

- Input
- EQ
- Compressor
- Sends
- Routing

Initial controls can be placeholders.

Potential future controls:

- Input gain
- Phantom power if supported
- Low cut
- Hi-Z if supported
- EQ low gain/frequency
- EQ mid gain/frequency/Q
- EQ high gain/frequency
- Compressor threshold
- Compressor ratio
- Compressor attack
- Compressor release
- Compressor makeup gain
- FX send
- Monitor send
- Channel link
- Channel name

## Master Section Requirements

Include:

- Main master fader.
- Monitor master fader.
- FX return fader.
- Main output meter placeholder.
- Monitor output meter placeholder.
- FX return meter placeholder.
- Master mute placeholders.

## Scene And Snapshot Section

For the first build, add placeholders for:

- Load scene.
- Save scene.
- Scene list.
- Current scene name.

Do not implement real scene behavior until the BLE protocol is known.

## Bluetooth Client Module

Create:

```text
src/bluetooth/flow8Client.ts
```

Responsibilities:

- Check Web Bluetooth availability.
- Request Bluetooth device.
- Connect to GATT server.
- Discover primary services.
- Discover characteristics.
- Store service UUID, characteristic UUID, and properties.
- Read characteristic values.
- Subscribe to notifications.
- Write raw hex payloads.
- Handle disconnect events.

Initial device request options can start broad:

```ts
navigator.bluetooth.requestDevice({
  acceptAllDevices: true,
  optionalServices: [],
});
```

However, Web Bluetooth may require known service UUIDs in `optionalServices` to access non-standard services after connection. If Chrome does not expose services, use the first discovery results to update the optional service list.

Later, device selection can be narrowed:

```ts
filters: [{ namePrefix: "FLOW" }]
```

or:

```ts
filters: [{ namePrefix: "FLOW 8" }]
```

## Bluetooth Types

Create:

```text
src/bluetooth/types.ts
```

Suggested types:

```ts
export type BluetoothConnectionStatus =
  | "unsupported"
  | "disconnected"
  | "requesting"
  | "connecting"
  | "connected"
  | "error";

export type DiscoveredCharacteristic = {
  serviceUuid: string;
  characteristicUuid: string;
  properties: {
    read: boolean;
    write: boolean;
    writeWithoutResponse: boolean;
    notify: boolean;
    indicate: boolean;
  };
};

export type BluetoothLogEntry = {
  id: string;
  timestamp: number;
  direction: "in" | "out" | "read" | "system" | "error";
  serviceUuid?: string;
  characteristicUuid?: string;
  hex?: string;
  text: string;
};
```

## Raw Hex Helpers

Implement helpers to convert:

- `DataView` to hex string.
- Hex string to `Uint8Array`.
- Bytes to decimal array if useful for debugging.

Example input:

```text
01 02 0A FF
```

Expected output:

```ts
Uint8Array([1, 2, 10, 255])
```

Raw writes should validate hex before sending.

## Protocol Placeholder Module

Create:

```text
src/bluetooth/protocol.ts
```

This file should intentionally avoid fake BLE payloads.

Define future command names only:

```ts
export type Flow8Command =
  | { type: "setChannelMute"; channelId: string; muted: boolean }
  | { type: "setChannelFader"; channelId: string; value: number }
  | { type: "setPan"; channelId: string; value: number }
  | { type: "setGain"; channelId: string; value: number }
  | { type: "setFxSend"; channelId: string; value: number }
  | { type: "setMonitorSend"; channelId: string; value: number }
  | { type: "loadScene"; sceneId: string }
  | { type: "saveScene"; sceneId: string };

export function encodeFlow8Command(_command: Flow8Command): Uint8Array {
  throw new Error("Flow 8 BLE command encoding has not been discovered yet.");
}
```

## Bluetooth Debug Panel Requirements

The debug panel is essential for the first build.

It should be collapsible and include:

- Connected device name.
- Connected device ID if available.
- Discovered services.
- Characteristics grouped by service.
- Characteristic properties.
- Read button for readable characteristics.
- Subscribe button for notifiable or indicatable characteristics.
- Raw write input for writable characteristics.
- Raw notification log.
- Read result log.
- Outgoing command log.
- Error log.

Example log format:

```text
[12:41:08.120] IN service: xxxx characteristic: yyyy 01 7F 00 2A
```

## Spectrum Placeholder Requirements

Create:

```text
src/components/SpectrumPlaceholder.tsx
```

The placeholder should reserve space for per-channel spectrum display.

It should clearly communicate:

```text
Waiting for mixer spectrum/meter data
```

Do not request microphone permission.

Do not use `getUserMedia`.

Do not animate fake real-time spectrum bars.

Static placeholder bars are acceptable only if they are visually obvious as placeholders.

## Safety Rules For First Build

- Do not auto-connect without user action.
- Do not send raw BLE writes automatically.
- Do not send commands when selecting a channel.
- Require explicit user action for raw writes.
- Disable raw write unless a writable characteristic is selected.
- Show warnings when disconnected.
- Show local-only warnings for controls that are not mapped to BLE.
- Make debug panel collapsible.
- Do not claim mixer control works until a real command has been discovered and tested.

## Verification Checklist

After implementation, verify in Chrome:

1. App starts with `npm run dev`.
2. Chrome loads the app.
3. App detects whether `navigator.bluetooth` exists.
4. Connect button opens Chrome Bluetooth chooser.
5. Flow 8 appears in the chooser if discoverable.
6. App connects to the selected device.
7. App displays device name.
8. App discovers services.
9. App discovers characteristics.
10. Characteristic properties are displayed correctly.
11. Readable characteristics can be read.
12. Notifiable characteristics can be subscribed to.
13. Incoming notifications appear in the raw hex log.
14. Writable characteristics can receive manually entered hex payloads.
15. Disconnect updates UI state.
16. Static mixer layout works without Bluetooth.
17. Debug panel can be hidden.
18. No microphone permission is requested.

## First Milestone Definition

The first build is successful when:

```text
The app runs in Chrome, renders a Flow 8-style mixer control surface, connects to the mixer via Web Bluetooth, lists all accessible BLE services/characteristics, can read/subscribe/write raw data where supported, and provides placeholders for every major mixer control and per-channel spectrum area.
```

## Second Milestone: Protocol Discovery

After the first build, the next step is protocol discovery.

Tasks:

1. Connect to the Flow 8.
2. Export discovered services and characteristics.
3. Subscribe to all notifiable characteristics.
4. Move controls in the official app if possible and observe notifications.
5. Test safe reads.
6. Identify the characteristic used for command writes.
7. Find one simple command first, such as Channel 1 mute, Channel 1 fader, or Main fader.
8. Implement that one command in `protocol.ts`.
9. Wire the matching UI control to the command.
10. Repeat for the full Flow 8 function set.

## Main Risks

### Web Bluetooth Service Access

Chrome may require service UUIDs in `optionalServices`. If the required Flow 8 service UUIDs are unknown, BLE discovery may need multiple iterations.

### BLE Pairing Or Security

The Flow 8 may use pairing, authorization, or a session process that the official app handles internally. If so, additional reverse engineering will be needed.

### Unknown Command Protocol

Full mixer control depends on discovering the BLE command payloads. The first build should provide the tools for that discovery.

### Per-Channel Spectrum Data

Per-channel spectrum analysis depends on data exposed by the mixer. If the mixer does not transmit per-channel spectrum, audio, or sufficient meter data over Bluetooth, true per-channel spectrum cannot be implemented in the browser without another audio source.

### Official App Feature Parity

Full parity with the official Flow app requires mapping every control, notification, state message, scene command, and mixer setting.

## Recommended First Implementation Order

1. Bootstrap Vite React TypeScript project.
2. Add base app layout and styles.
3. Add mixer state model.
4. Build static channel strips.
5. Build selected channel panel.
6. Build master section.
7. Build spectrum placeholders.
8. Build Bluetooth client module.
9. Build Bluetooth debug panel.
10. Add raw read, subscribe, and write tools.
11. Add protocol placeholder module.
12. Test in Chrome with the Flow 8 powered on and discoverable.
