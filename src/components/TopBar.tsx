import type { ReactNode } from "react";
import { STATUS_LABELS, type BluetoothConnectionStatus } from "../bluetooth/types";

type Props = {
  status: BluetoothConnectionStatus;
  connectionError: string | null;
  bluetoothSupported: boolean;
  deviceName: string | null;
  meterFrameCount: number;
  lastMeterAt: number | null;
  lastMeterMax: number;
  liveSync: boolean;
  theme: "dark" | "light";
  onConnect: () => void;
  onConnectBridge: () => void;
  onDisconnect: () => void;
  onRetryPairing: () => void;
  onThemeChange: (theme: "dark" | "light") => void;
  mixerControls?: ReactNode;
};

export function TopBar({ status, connectionError, bluetoothSupported, deviceName, meterFrameCount, lastMeterAt, lastMeterMax, liveSync, theme, onConnect, onConnectBridge, onDisconnect, onRetryPairing, onThemeChange, mixerControls }: Props) {
  const busy = status === "requesting" || status === "connecting" || status === "handshaking" || status === "cancelling";
  const connected = status === "connected";
  const connectedWithoutServices = status === "no-services";
  const needsPairing = status === "pairing-required";
  const canDisconnect = connected || connectedWithoutServices || needsPairing || busy;
  const connectLabel = connected ? "Connected" : busy ? STATUS_LABELS[status] : "Connect";
  const toggleConnection = () => {
    if (canDisconnect) {
      onDisconnect();
      return;
    }
    if (bluetoothSupported) onConnect();
    else onConnectBridge();
  };
  return (
    <header className="topbar">
      <div className="topbar-head">
        <div className="topbar-brand">
          <img src="/logo.png" alt="Flow 8 Controller" />
          <h1>WEB CONTROLLER</h1>
        </div>
        <div className="theme-menu" aria-label="Theme settings">
          <label className="theme-field">
            <span>Theme</span>
            <select value={theme} onChange={(event) => onThemeChange(event.target.value === "light" ? "light" : "dark")}>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>
        </div>
      </div>
      <div className="topbar-actions">
        <div className="topbar-actions-left">
          <button
            className={connected ? "connect-toggle connected" : "connect-toggle disconnected"}
            onClick={toggleConnection}
            disabled={status === "cancelling" || (!bluetoothSupported && busy)}
            title={connected && deviceName ? `Connected to ${deviceName}. Click to disconnect.` : "Connect to FLOW 8"}
          >
            {connectLabel}
          </button>
          {needsPairing && <button onClick={onRetryPairing}>Pair / retry</button>}
          {!connected && <span className={`status status-${status}`} role="status">{STATUS_LABELS[status]}</span>}
          {connected && (
            <span
              className={`status ${liveSync ? "status-connected" : "status-pairing-required"}`}
              title={liveSync ? "Mixer notifications are enabled; EQ values update when received" : "Chrome cannot receive mixer notifications here. Run npm run bridge in the project folder, then reconnect"}
            >
              {liveSync ? "Readback connected" : "Sync off: run npm run bridge"}
            </span>
          )}
          {connected && (
            <span
              className={`status ${meterFrameCount > 0 ? "status-connected" : "status-pairing-required"}`}
              title={lastMeterAt ? `Last meter frame ${Math.round((Date.now() - lastMeterAt) / 100) / 10}s ago, max byte ${lastMeterMax}` : "No meter frames received yet"}
            >
              {meterFrameCount > 0 ? `Meters ${lastMeterMax}` : "No meters"}
            </span>
          )}
        </div>
        <div className="topbar-actions-center">
          {mixerControls}
        </div>
      </div>
      {!connected && (connectionError || status === "unsupported" || connectedWithoutServices || needsPairing) && (
        <p className="warning" role={connectionError ? "alert" : undefined}>
          {connectionError ?? (status === "unsupported"
            ? "Web Bluetooth is not available. Use the BLE bridge or Google Chrome."
            : connectedWithoutServices
              ? "Bluetooth connected, but no usable mixer services were exposed. Check Optional services in Debug and reconnect."
            : needsPairing
              ? "The mixer rejected this app's client ID. On the mixer press MENU > PAIRING > PAIR APP and confirm, then click Pair / retry."
              : null)}
        </p>
      )}
    </header>
  );
}
