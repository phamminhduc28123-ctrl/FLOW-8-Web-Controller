export type BluetoothConnectionStatus =
  | "unsupported"
  | "disconnected"
  | "requesting"
  | "connecting"
  | "cancelling"
  | "handshaking"
  | "pairing-required"
  | "connected"
  | "no-services"
  | "unexpected"
  | "error";

export const STATUS_LABELS: Record<BluetoothConnectionStatus, string> = {
  unsupported: "Unsupported browser",
  disconnected: "Disconnected",
  requesting: "Requesting device",
  connecting: "Connecting",
  cancelling: "Cancelling connection",
  handshaking: "Handshaking",
  "pairing-required": "Pairing required",
  connected: "Connected",
  "no-services": "Connected, no services",
  unexpected: "Disconnected unexpectedly",
  error: "Error",
};

export type CharacteristicProperties = {
  read: boolean;
  write: boolean;
  writeWithoutResponse: boolean;
  notify: boolean;
  indicate: boolean;
};

export type DiscoveredCharacteristic = {
  serviceUuid: string;
  characteristicUuid: string;
  properties: CharacteristicProperties;
  descriptors?: string[];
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
