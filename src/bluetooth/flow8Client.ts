import { bytesToDecimal, dataViewToHex, hexToBytes } from "./hex";
import {
  FLOW8_COMMAND_CHARACTERISTIC,
  encodeFlow8Command,
  commandKey,
  MSG_HANDSHAKE_ACCEPTED,
  type Flow8Command,
  handshakeClientFrame,
  isValidFrame,
  meterRequestFrame,
  requestSnapshotNamesFrame,
  requestStateFrame,
  resetClientId,
} from "./protocol";
import {
  decodeInputState,
  decodeParameterFrame,
  decodeStateDump,
  type MixerUpdate,
  type MixerUpdateSource,
} from "../state/flow8Decode";
import type {
  BluetoothConnectionStatus,
  BluetoothLogEntry,
  DiscoveredCharacteristic,
} from "./types";

const BRIDGE_URL = "ws://127.0.0.1:8765";
const STATE_POLL_MS = 3_000;
const STATE_TRANSFER_TIMEOUT_MS = 10_000;

export type Flow8Snapshot = {
  status: BluetoothConnectionStatus;
  connectionError: string | null;
  deviceName: string | null;
  deviceId: string | null;
  meterFrameCount: number;
  lastMeterAt: number | null;
  lastMeterMax: number;
  characteristics: DiscoveredCharacteristic[];
  subscribed: string[];
  lastReads: Record<string, string>;
  logs: BluetoothLogEntry[];
};

const MAX_LOGS = 1000;

export const FLOW8_CONTROL_SERVICE = "14839ad4-8d7e-415c-9a42-167340cf2339";
export const BLE_MIDI_SERVICE = "03b80e5a-ede8-4b33-a751-6ce34ec4c700";
export const BLE_MIDI_CHARACTERISTIC = "7772e5db-3868-4112-a1a9-f2669d106bf3";

// Non-standard services must be listed up front or Chrome will hide them.
// Users can extend this list from the debug panel once discovery reveals more UUIDs.
export const DEFAULT_OPTIONAL_SERVICES = [
  FLOW8_CONTROL_SERVICE,
  BLE_MIDI_SERVICE,
  "generic_access",
  "generic_attribute",
  "device_information",
  "battery_service",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ae00-0000-1000-8000-00805f9b34fb",
];

function formatProperties(c: DiscoveredCharacteristic): string {
  return (
    Object.entries(c.properties)
      .filter(([, on]) => on)
      .map(([name]) => name)
      .join(", ") || "none"
  );
}

export function normalizeServiceUuid(input: string): string | number {
  const value = input.trim().toLowerCase();
  if (/^(0x)?[0-9a-f]{4}$/.test(value) || /^(0x)?[0-9a-f]{8}$/.test(value)) {
    return parseInt(value.replace(/^0x/, ""), 16);
  }
  return value;
}

export function charKey(serviceUuid: string, characteristicUuid: string): string {
  return `${serviceUuid}|${characteristicUuid}`;
}

export function isBluetoothSupported(): boolean {
  return typeof navigator !== "undefined" && "bluetooth" in navigator;
}

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export class Flow8Client {
  private server: BluetoothRemoteGATTServer | null = null;
  private bridge: WebSocket | null = null;
  private pendingBridge: WebSocket | null = null;
  private gattConnecting = false;
  private connectionAttempt = 0;
  private bridgeLinked = false;
  private bridgeAcks = new Map<number, { resolve: () => void; reject: (e: Error) => void; timer: number }>();
  private bridgeWriteId = 0;
  private chars = new Map<string, BluetoothRemoteGATTCharacteristic>();
  private listeners = new Set<() => void>();
  private meterHandlers = new Set<(raw: Uint8Array) => void>();
  private mixerUpdateHandlers = new Set<(updates: MixerUpdate[], source: MixerUpdateSource) => void>();
  private stateTransfers = new Map<string, { parts: Map<number, Uint8Array>; count: number; started: number }>();
  private statePoll: number | null = null;
  private stateLogged = false;
  private meterRefresh: number | null = null;
  private handshakeWaiter: ((accepted: boolean) => void) | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private pendingCommands = new Map<string, Flow8Command>();
  private flushing = false;
  private writeKeepalive: number | null = null;
  private connectedAt: number | null = null;
  private userDisconnect = false;
  private logCounter = 0;
  private snapshot: Flow8Snapshot = {
    status: isBluetoothSupported() ? "disconnected" : "unsupported",
    connectionError: null,
    deviceName: null,
    deviceId: null,
    meterFrameCount: 0,
    lastMeterAt: null,
    lastMeterMax: 0,
    characteristics: [],
    subscribed: [],
    lastReads: {},
    logs: [],
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): Flow8Snapshot => this.snapshot;

  /** Receives mixer-to-app updates decoded from notifications (echoes, physical controls, full state). */
  onMixerUpdates(handler: (updates: MixerUpdate[], source: MixerUpdateSource) => void): () => void {
    this.mixerUpdateHandlers.add(handler);
    return () => this.mixerUpdateHandlers.delete(handler);
  }

  /** Receives raw level-meter bytes (frame 0x22 payload: one byte per strip address, main L/R at 8-9). */
  onMeters(handler: (raw: Uint8Array) => void): () => void {
    this.meterHandlers.add(handler);
    return () => this.meterHandlers.delete(handler);
  }

  /** Full and per-input state can arrive as fragmented notifications. */
  private dispatchMixerMessage(bytes: Uint8Array) {
    if (bytes.length < 5) return;
    let updates: MixerUpdate[] = [];
    let source: MixerUpdateSource = "live";
    if (bytes[0] === 0x38 || bytes[0] === 0x17) {
      source = "dump";
      if (!isValidFrame(bytes) || bytes[1] === 0 || bytes[1] >= 34) return;
      let payload: Uint8Array;
      if (bytes[1] === 1) {
        payload = bytes.slice(2, -1);
      } else {
        if (bytes.length < 6 || bytes[3] >= bytes[1]) return;
        const now = Date.now();
        for (const [key, transfer] of this.stateTransfers) {
          if (now - transfer.started > STATE_TRANSFER_TIMEOUT_MS) this.stateTransfers.delete(key);
        }
        const key = `${bytes[0]}:${bytes[2]}`;
        let transfer = this.stateTransfers.get(key);
        if (!transfer || transfer.count !== bytes[1]) {
          transfer = { parts: new Map(), count: bytes[1], started: now };
          this.stateTransfers.set(key, transfer);
        }
        const part = bytes.slice(4, -1);
        const previous = transfer.parts.get(bytes[3]);
        if (previous && (previous.length !== part.length || previous.some((value, i) => value !== part[i]))) {
          this.stateTransfers.delete(key);
          this.log("error", "Conflicting mixer state fragments; waiting for the next update.");
          return;
        }
        transfer.parts.set(bytes[3], part);
        const size = [...transfer.parts.values()].reduce((total, item) => total + item.length, 0);
        if (size > 499) {
          this.stateTransfers.delete(key);
          this.log("error", "Mixer state transfer exceeds the protocol size limit.");
          return;
        }
        if (transfer.parts.size !== transfer.count) return;
        payload = new Uint8Array(size);
        let offset = 0;
        for (let i = 0; i < transfer.count; i++) {
          const item = transfer.parts.get(i);
          if (!item) return;
          payload.set(item, offset);
          offset += item.length;
        }
        this.stateTransfers.delete(key);
      }
      if (bytes[0] === 0x38) {
        updates = decodeStateDump(payload);
        if (updates.length === 0) {
          this.log("error", `Could not decode the mixer's state (${payload.length} bytes). EQ sync is unavailable.`);
        } else if (!this.stateLogged) {
          this.stateLogged = true;
          this.log("system", `Received the mixer's full state (${payload.length} bytes); keeping the app in sync.`);
        }
      } else {
        updates = decodeInputState(payload);
        if (updates.length === 0) this.log("error", "Could not decode the mixer's channel state.");
      }
    } else if (isValidFrame(bytes)) {
      updates = decodeParameterFrame(bytes);
    }
    if (updates.length > 0) this.mixerUpdateHandlers.forEach((h) => h(updates, source));
  }

  private isLinked(): boolean {
    return this.bridgeLinked || Boolean(this.server?.connected);
  }

  private update(patch: Partial<Flow8Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  private log(
    direction: BluetoothLogEntry["direction"],
    text: string,
    extra: Partial<BluetoothLogEntry> = {},
  ) {
    const entry: BluetoothLogEntry = {
      id: String(++this.logCounter),
      timestamp: Date.now(),
      direction,
      text,
      ...extra,
    };
    this.update({ logs: [...this.snapshot.logs, entry].slice(-MAX_LOGS) });
  }

  clearLogs() {
    this.update({ logs: [] });
  }

  private clearWriteKeepalive() {
    if (this.writeKeepalive === null) return;
    window.clearInterval(this.writeKeepalive);
    this.writeKeepalive = null;
  }

  private clearMeterRefresh() {
    if (this.statePoll !== null) {
      window.clearInterval(this.statePoll);
      this.statePoll = null;
    }
    if (this.meterRefresh === null) return;
    window.clearInterval(this.meterRefresh);
    this.meterRefresh = null;
  }

  private openBridge(): Promise<WebSocket | null> {
    return new Promise((resolve) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(BRIDGE_URL);
      } catch {
        resolve(null);
        return;
      }
      this.pendingBridge = ws;
      ws.binaryType = "arraybuffer";
      const finish = (connected: boolean) => {
        window.clearTimeout(timer);
        ws.onopen = ws.onerror = ws.onclose = null;
        if (this.pendingBridge === ws) this.pendingBridge = null;
        if (!connected && ws.readyState !== WebSocket.CLOSED) ws.close();
        resolve(connected ? ws : null);
      };
      const timer = window.setTimeout(() => {
        finish(false);
      }, 1_500);
      ws.onopen = () => finish(true);
      ws.onerror = () => finish(false);
      ws.onclose = () => finish(false);
    });
  }

  private beginConnection(): number | null {
    if (this.isLinked() || this.pendingBridge || this.gattConnecting || ["requesting", "connecting", "handshaking", "cancelling"].includes(this.snapshot.status)) return null;
    this.userDisconnect = false;
    const attempt = ++this.connectionAttempt;
    this.update({
      status: "requesting",
      connectionError: null,
      deviceName: null,
      deviceId: null,
      meterFrameCount: 0,
      lastMeterAt: null,
      lastMeterMax: 0,
      characteristics: [],
      subscribed: [],
    });
    return attempt;
  }

  async connectViaBridge(): Promise<void> {
    const attempt = this.beginConnection();
    if (attempt === null) return;
    const ws = await this.openBridge();
    if (attempt !== this.connectionAttempt) {
      ws?.close();
      return;
    }
    if (!ws) {
      const connectionError = "BLE bridge unavailable. Start it with npm run bridge, then retry, or use the browser picker.";
      this.update({ status: "error", connectionError });
      this.log("error", connectionError);
      return;
    }
    this.log("system", "Using the local BLE bridge for mixer notifications.");
    this.bridge = ws;
    ws.onmessage = (event) => {
      if (this.bridge !== ws) return;
      if (typeof event.data === "string") void this.handleBridgeStatus(ws, event.data);
      else this.handleIncoming(new Uint8Array(event.data as ArrayBuffer));
    };
    ws.onclose = () => {
      if (this.bridge === ws) this.handleDisconnected();
    };
  }

  private async handleBridgeStatus(ws: WebSocket, raw: string) {
    let msg: { type: string; state?: string; name?: string; id?: string; message?: string; ack?: number };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.type === "ack" && msg.ack !== undefined) {
      const pending = this.bridgeAcks.get(msg.ack);
      if (!pending) return;
      this.bridgeAcks.delete(msg.ack);
      window.clearTimeout(pending.timer);
      if (msg.message) pending.reject(new Error(msg.message));
      else pending.resolve();
      return;
    }
    if (msg.type !== "status") return;
    switch (msg.state) {
      case "scanning":
        this.update({ status: "requesting" });
        this.log("system", "Bridge: scanning for the FLOW 8…");
        break;
      case "connecting":
        this.update({ status: "connecting", deviceName: msg.name ?? "FLOW 8" });
        this.log("system", `Bridge: connecting to ${msg.name ?? "FLOW 8"}…`);
        break;
      case "ready": {
        const target: DiscoveredCharacteristic = {
          serviceUuid: FLOW8_CONTROL_SERVICE,
          characteristicUuid: FLOW8_COMMAND_CHARACTERISTIC,
          properties: { read: false, write: true, writeWithoutResponse: false, notify: true, indicate: false },
        };
        this.bridgeLinked = true;
        this.connectedAt = Date.now();
        this.update({
          deviceName: msg.name ?? "FLOW 8",
          deviceId: msg.id ?? null,
          characteristics: [target],
          subscribed: [charKey(target.serviceUuid, target.characteristicUuid)],
        });
        this.log("system", "Bridge: connected and subscribed to mixer notifications.");
        await this.startSession();
        break;
      }
      case "error":
        if (this.bridge === ws) this.bridge = null;
        this.update({ status: "error", connectionError: msg.message ?? "Bridge error." });
        this.log("error", msg.message ?? "Bridge error.");
        ws.close();
        this.finishDisconnect(true);
        break;
      default:
        break;
    }
  }

  async connect(optionalServices: string[]): Promise<void> {
    if (!isBluetoothSupported()) {
      this.update({ status: "unsupported", connectionError: "Web Bluetooth is unavailable in this browser. Use the BLE bridge option instead." });
      return;
    }
    const attempt = this.beginConnection();
    if (attempt === null) return;
    try {
      this.log("system", "Requesting Bluetooth device…");
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: "FLOW 8" }, { services: [FLOW8_CONTROL_SERVICE] }],
        optionalServices: optionalServices.map(normalizeServiceUuid) as BluetoothServiceUUID[],
      });
      if (attempt !== this.connectionAttempt) return;
      device.addEventListener("gattserverdisconnected", () => {
        if (attempt === this.connectionAttempt) this.handleDisconnected();
      });
      this.update({
        status: "connecting",
        deviceName: device.name ?? "(unnamed)",
        deviceId: device.id,
        characteristics: [],
        subscribed: [],
      });
      this.log("system", `Connecting to ${device.name ?? device.id}…`);
      this.gattConnecting = true;
      let server: BluetoothRemoteGATTServer | null;
      try {
        server = (await device.gatt?.connect()) ?? null;
      } finally {
        this.gattConnecting = false;
      }
      if (attempt !== this.connectionAttempt) {
        if (server?.connected && this.server !== server) server.disconnect();
        if (this.snapshot.status === "cancelling") this.update({ status: "disconnected" });
        return;
      }
      this.server = server;
      if (!server) throw new Error("Device has no GATT server.");
      this.connectedAt = Date.now();
      this.log("system", "Connected. Discovering services…");
      const foundCount = await this.discover();
      if (attempt !== this.connectionAttempt) return;
      if (foundCount > 0) {
        await this.readAllReadable();
        if (attempt !== this.connectionAttempt) return;
        await this.startSession();
      } else {
        this.update({ status: "no-services" });
      }
    } catch (err) {
      if (attempt !== this.connectionAttempt) {
        if (this.snapshot.status === "cancelling") this.update({ status: "disconnected" });
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      const cancelled = err instanceof DOMException && err.name === "NotFoundError";
      this.update({ status: cancelled ? "disconnected" : "error", connectionError: cancelled ? null : message });
      this.log(cancelled ? "system" : "error", message);
    }
  }

  async discover(): Promise<number> {
    if (!this.server?.connected) {
      this.log("error", "Not connected.");
      return 0;
    }
    const attempt = this.connectionAttempt;
    try {
      const services = await this.server.getPrimaryServices();
      if (attempt !== this.connectionAttempt) return 0;
      this.log("system", `Found ${services.length} accessible service(s).`);
      this.chars.clear();
      const found: DiscoveredCharacteristic[] = [];
      for (const service of services) {
        let characteristics: BluetoothRemoteGATTCharacteristic[] = [];
        try {
          characteristics = await service.getCharacteristics();
          if (attempt !== this.connectionAttempt) return 0;
        } catch (err) {
          if (attempt !== this.connectionAttempt) return 0;
          this.log("error", `Characteristics of ${service.uuid}: ${String(err)}`, {
            serviceUuid: service.uuid,
          });
        }
        for (const c of characteristics) {
          let descriptors: BluetoothRemoteGATTDescriptor[] = [];
          try {
            descriptors = await c.getDescriptors();
            if (attempt !== this.connectionAttempt) return 0;
          } catch (err) {
            if (attempt !== this.connectionAttempt) return 0;
            this.log("error", `Descriptors of ${c.uuid}: ${String(err)}`, {
              serviceUuid: service.uuid,
              characteristicUuid: c.uuid,
            });
          }
          const discovered: DiscoveredCharacteristic = {
            serviceUuid: service.uuid,
            characteristicUuid: c.uuid,
            descriptors: descriptors.map((d) => d.uuid),
            properties: {
              read: c.properties.read,
              write: c.properties.write,
              writeWithoutResponse: c.properties.writeWithoutResponse,
              notify: c.properties.notify,
              indicate: c.properties.indicate,
            },
          };
          this.chars.set(charKey(service.uuid, c.uuid), c);
          found.push(discovered);
          this.log(
            "system",
            `Characteristic ${c.uuid} (${formatProperties(discovered)}), descriptors: ${discovered.descriptors?.join(", ") || "none"}`,
            { serviceUuid: service.uuid, characteristicUuid: c.uuid },
          );
        }
      }
      this.update({
        characteristics: found,
        subscribed: [],
        ...(found.length === 0 ? { status: "no-services" as const } : {}),
      });
      this.log("system", `Discovered ${found.length} characteristic(s).`);
      if (services.length === 0) {
        this.log(
          "system",
          `Bluetooth is connected, but Chrome exposed no services. Make sure ${FLOW8_CONTROL_SERVICE} and BLE MIDI service ${BLE_MIDI_SERVICE} are in Optional services, then reconnect.`,
        );
      }
      if (found.length === 0 && services.length > 0) {
        this.log(
          "system",
          `Services were found, but no characteristics were exposed. If the mixer uses BLE MIDI, confirm characteristic ${BLE_MIDI_CHARACTERISTIC} appears after reconnecting.`,
        );
      }
      return found.length;
    } catch (err) {
      if (attempt !== this.connectionAttempt) return 0;
      const message = err instanceof Error ? err.message : String(err);
      this.log("error", `Discovery failed: ${message}`);
      if (/no services/i.test(message)) {
        this.log(
          "system",
          `Chrome connected to the device, but no allowed GATT services were exposed. Confirm ${FLOW8_CONTROL_SERVICE} and BLE MIDI service ${BLE_MIDI_SERVICE} are listed in Optional services and reconnect.`,
        );
      }
      this.update({ characteristics: [], subscribed: [], status: "no-services" });
      return 0;
    }
  }

  private findCommandChar(): DiscoveredCharacteristic | undefined {
    const chars = this.snapshot.characteristics;
    return (
      chars.find((c) => c.characteristicUuid === FLOW8_COMMAND_CHARACTERISTIC) ??
      chars.find((c) => c.properties.write || c.properties.writeWithoutResponse)
    );
  }

  /**
   * FLOW Mix session: client handshake (pairs on first use while the mixer is in
   * PAIR APP mode), full state request, snapshot names, then metering.
   */
  async startSession(): Promise<boolean> {
    const attempt = this.connectionAttempt;
    const current = () => attempt === this.connectionAttempt && this.isLinked();
    const target = this.findCommandChar();
    if (!this.isLinked() || !target) {
      this.log("error", "Cannot start session: not connected or no writable characteristic.");
      return false;
    }
    const { serviceUuid, characteristicUuid } = target;
    const key = charKey(serviceUuid, characteristicUuid);
    this.clearMeterRefresh();
    this.update({ status: "handshaking" });

    // The mixer may reject notification subscription until the client is paired, so this is retried below.
    if (target.properties.notify && !this.snapshot.subscribed.includes(key)) {
      await this.subscribeNotifications(serviceUuid, characteristicUuid);
    }
    if (!current()) return false;
    const listening = this.snapshot.subscribed.includes(key);

    const reply = listening
      ? new Promise<boolean>((resolve) => {
          const finish = (accepted: boolean) => {
            window.clearTimeout(timer);
            if (this.handshakeWaiter !== finish) return;
            this.handshakeWaiter = null;
            resolve(accepted);
          };
          const timer = window.setTimeout(() => finish(false), 2_000);
          this.handshakeWaiter = finish;
        })
      : Promise.resolve(false);

    this.log("system", "Sending client handshake (paired client ID)…");
    try {
      await this.sendFrame(target, handshakeClientFrame());
    } catch (err) {
      this.handshakeWaiter?.(false);
      if (!current()) return false;
      this.update({ status: "pairing-required" });
      this.log(
        "error",
        `Handshake rejected: ${err instanceof Error ? err.message : String(err)}. On the mixer open MENU > PAIRING > PAIR APP and confirm, then press "Pair / retry".`,
      );
      return false;
    }
    if (!current()) return false;

    if (target.properties.notify && !this.snapshot.subscribed.includes(key)) {
      await this.subscribeNotifications(serviceUuid, characteristicUuid);
    }
    if (!current()) return false;
    if (listening) {
      const accepted = await reply;
      if (!current()) return false;
      if (accepted) this.log("system", "Mixer accepted the client ID (paired).");
      else this.log("system", "No handshake reply received; continuing anyway.");
    }

    try {
      await this.sendFrame(target, requestStateFrame());
      await delay(150);
      if (!current()) return false;
      await this.sendFrame(target, requestSnapshotNamesFrame());
      await delay(150);
      if (!current()) return false;
      await this.sendFrame(target, meterRequestFrame());
    } catch (err) {
      if (current()) {
        this.log("error", `Session setup failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (!current()) return false;
      return false;
    }

    this.update({ status: "connected" });
    this.meterRefresh = window.setInterval(() => {
      if (!this.isLinked()) {
        this.clearMeterRefresh();
        return;
      }
      void this.sendFrame(target, meterRequestFrame(), true).catch(() => undefined);
    }, 2_000);
    // Safety net next to the mixer's own change notifications: re-read the full state regularly.
    this.statePoll = window.setInterval(() => {
      if (!this.isLinked() || this.flushing || this.pendingCommands.size > 0) return;
      void this.sendFrame(target, requestStateFrame(), true).catch(() => undefined);
    }, STATE_POLL_MS);
    return true;
  }

  /** Asks the mixer for its full state; the reply updates the UI through onMixerUpdates. */
  async requestState(): Promise<void> {
    const target = this.findCommandChar();
    if (this.snapshot.status !== "connected" || !target) return;
    try {
      await this.sendFrame(target, requestStateFrame());
    } catch (err) {
      this.log("error", `State request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Forgets the stored client ID so the next handshake pairs as a new client (requires PAIR APP on the mixer). */
  resetPairing() {
    resetClientId();
    this.log("system", "Client ID reset. Put the mixer in MENU > PAIRING > PAIR APP, then pair again.");
  }

  async read(serviceUuid: string, characteristicUuid: string): Promise<void> {
    const c = this.chars.get(charKey(serviceUuid, characteristicUuid));
    if (!c) return;
    const attempt = this.connectionAttempt;
    try {
      const value = await c.readValue();
      if (attempt !== this.connectionAttempt) return;
      const hex = dataViewToHex(value);
      this.update({ lastReads: { ...this.snapshot.lastReads, [charKey(serviceUuid, characteristicUuid)]: hex } });
      this.log("read", `READ (${value.byteLength} bytes)`, {
        serviceUuid,
        characteristicUuid,
        hex,
      });
    } catch (err) {
      if (attempt !== this.connectionAttempt) return;
      this.log("error", `Read failed: ${err instanceof Error ? err.message : String(err)}`, {
        serviceUuid,
        characteristicUuid,
      });
    }
  }

  async readAllReadable(): Promise<void> {
    for (const c of this.snapshot.characteristics) {
      if (c.properties.read) await this.read(c.serviceUuid, c.characteristicUuid);
    }
  }

  async writeSequence(serviceUuid: string, characteristicUuid: string, hexLines: string): Promise<void> {
    const payloads = hexLines
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
    for (const payload of payloads) {
      await this.writeHex(serviceUuid, characteristicUuid, payload);
      await new Promise((resolve) => window.setTimeout(resolve, 150));
    }
  }

  startWriteKeepalive(serviceUuid: string, characteristicUuid: string, hex: string, intervalMs = 5_000) {
    this.clearWriteKeepalive();
    const payload = hex.trim();
    if (!payload) return;
    this.log("system", `Started write keepalive every ${intervalMs}ms.`, {
      serviceUuid,
      characteristicUuid,
      hex: payload,
    });
    this.writeKeepalive = window.setInterval(() => {
      if (!this.server?.connected) {
        this.clearWriteKeepalive();
        return;
      }
      void this.writeHex(serviceUuid, characteristicUuid, payload);
    }, intervalMs);
  }

  stopWriteKeepalive() {
    this.clearWriteKeepalive();
    this.log("system", "Stopped write keepalive.");
  }

  async subscribeNotifications(serviceUuid: string, characteristicUuid: string): Promise<void> {
    const key = charKey(serviceUuid, characteristicUuid);
    const c = this.chars.get(key);
    if (!c || this.snapshot.subscribed.includes(key)) return;
    const attempt = this.connectionAttempt;
    try {
      c.addEventListener("characteristicvaluechanged", this.handleNotification);
      await c.startNotifications();
      if (attempt !== this.connectionAttempt) {
        c.removeEventListener("characteristicvaluechanged", this.handleNotification);
        return;
      }
      this.update({ subscribed: [...this.snapshot.subscribed, key] });
      this.log("system", "Subscribed to notifications.", { serviceUuid, characteristicUuid });
    } catch (err) {
      c.removeEventListener("characteristicvaluechanged", this.handleNotification);
      if (attempt !== this.connectionAttempt) return;
      this.log("error", `Subscribe failed: ${err instanceof Error ? err.message : String(err)}`, {
        serviceUuid,
        characteristicUuid,
      });
    }
  }

  async unsubscribeNotifications(serviceUuid: string, characteristicUuid: string): Promise<void> {
    const key = charKey(serviceUuid, characteristicUuid);
    const c = this.chars.get(key);
    if (!c) return;
    try {
      await c.stopNotifications();
    } catch (err) {
      this.log("error", `Unsubscribe failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    c.removeEventListener("characteristicvaluechanged", this.handleNotification);
    this.update({ subscribed: this.snapshot.subscribed.filter((k) => k !== key) });
    this.log("system", "Unsubscribed.", { serviceUuid, characteristicUuid });
  }

  async subscribeAllNotifications(): Promise<void> {
    for (const c of this.snapshot.characteristics) {
      if (c.properties.notify || c.properties.indicate) {
        await this.subscribeNotifications(c.serviceUuid, c.characteristicUuid);
      }
    }
  }

  /**
   * Queues a mixer command. Web Bluetooth allows one GATT write at a time, so pending commands
   * for the same control are coalesced and only the latest value is sent while a write is in flight.
   */
  async sendCommand(command: Flow8Command): Promise<void> {
    if (this.snapshot.status !== "connected") {
      this.log("error", `Command not sent (${command.type}): not connected to the mixer yet.`);
      return;
    }
    this.pendingCommands.set(commandKey(command), command);
    if (this.flushing) return;
    this.flushing = true;
    try {
      while (this.pendingCommands.size > 0 && this.isLinked()) {
        const [key, next] = this.pendingCommands.entries().next().value as [string, Flow8Command];
        this.pendingCommands.delete(key);
        const target = this.findCommandChar();
        if (!target) break;
        try {
          await this.sendFrame(target, encodeFlow8Command(next));
        } catch (err) {
          this.log("error", `Command not sent (${next.type}): ${err instanceof Error ? err.message : String(err)}`, {
            serviceUuid: target.serviceUuid,
            characteristicUuid: target.characteristicUuid,
          });
        }
      }
    } finally {
      this.pendingCommands.clear();
      this.flushing = false;
    }
  }

  /** EQ edits need a visible delivery result rather than the coalescing queue's fire-and-forget semantics. */
  async sendEqCommand(command: Extract<Flow8Command, { type: "eq" | "busEq" }>): Promise<void> {
    if (this.snapshot.status !== "connected" || !this.isLinked()) throw new Error("Mixer is not connected.");
    const target = this.findCommandChar();
    if (!target) throw new Error("Mixer command characteristic is unavailable.");
    await this.sendFrame(target, encodeFlow8Command(command));
  }

  /** Writes a raw hex payload. Must only be called from an explicit user action. */
  async writeHex(serviceUuid: string, characteristicUuid: string, hex: string): Promise<void> {
    try {
      await this.sendFrame({ serviceUuid, characteristicUuid }, hexToBytes(hex));
    } catch (err) {
      this.log("error", `Write failed: ${err instanceof Error ? err.message : String(err)}`, {
        serviceUuid,
        characteristicUuid,
      });
    }
  }

  /** Writes bytes to a discovered characteristic; rejects if the write fails. Writes are serialised. */
  private sendFrame(
    target: Pick<DiscoveredCharacteristic, "serviceUuid" | "characteristicUuid">,
    bytes: Uint8Array,
    quiet = false,
  ): Promise<void> {
    const attempt = this.connectionAttempt;
    const run = this.writeChain.then(() => {
      if (attempt !== this.connectionAttempt) throw new Error("Connection changed before write.");
      return this.writeNow(target, bytes, quiet);
    });
    this.writeChain = run.catch(() => undefined);
    return run;
  }

  /** Sends [id, ...frame] and resolves when the bridge reports the GATT write result. */
  private writeViaBridge(ws: WebSocket, bytes: Uint8Array): Promise<void> {
    const id = (this.bridgeWriteId = (this.bridgeWriteId + 1) & 0xff);
    const message = new Uint8Array(bytes.length + 1);
    message[0] = id;
    message.set(bytes, 1);
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.bridgeAcks.delete(id);
        reject(new Error("The bridge did not confirm the write."));
      }, 5_000);
      this.bridgeAcks.set(id, { resolve, reject, timer });
      ws.send(message);
    });
  }

  private async writeNow(
    target: Pick<DiscoveredCharacteristic, "serviceUuid" | "characteristicUuid">,
    bytes: Uint8Array,
    quiet: boolean,
  ): Promise<void> {
    const { serviceUuid, characteristicUuid } = target;
    if (this.bridgeLinked && this.bridge?.readyState === WebSocket.OPEN) {
      await this.writeViaBridge(this.bridge, bytes);
    } else {
      const c = this.chars.get(charKey(serviceUuid, characteristicUuid));
      if (!c) throw new Error("Characteristic not available.");
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      if (!c.properties.write && c.properties.writeWithoutResponse) {
        await c.writeValueWithoutResponse(buffer);
      } else {
        await c.writeValueWithResponse(buffer);
      }
    }
    if (quiet) return;
    this.log("out", `WRITE (${bytes.length} bytes) [${bytesToDecimal(bytes).join(", ")}]`, {
      serviceUuid,
      characteristicUuid,
      hex: Array.from(bytes, (b) => b.toString(16).padStart(2, "0").toUpperCase()).join(" "),
    });
  }

  disconnect() {
    this.userDisconnect = true;
    const bridge = this.bridge ?? this.pendingBridge;
    const server = this.server;
    const cancellingGatt = this.gattConnecting && !server;
    this.pendingBridge = null;
    this.connectionAttempt++;
    this.finishDisconnect(false);
    bridge?.close();
    if (server?.connected) server.disconnect();
    if (cancellingGatt) this.update({ status: "cancelling" });
  }

  private handleNotification = (event: Event) => {
    const c = event.target as BluetoothRemoteGATTCharacteristic;
    const value = c.value;
    if (!value) return;
    this.handleIncoming(new Uint8Array(value.buffer, value.byteOffset, value.byteLength), c.service.uuid, c.uuid);
  };

  private handleIncoming(
    bytes: Uint8Array,
    serviceUuid = FLOW8_CONTROL_SERVICE,
    characteristicUuid = FLOW8_COMMAND_CHARACTERISTIC,
  ) {
    if (bytes[0] === MSG_HANDSHAKE_ACCEPTED && isValidFrame(bytes)) this.handshakeWaiter?.(true);
    // Metering frames (0x22) arrive frequently; logging them would flood the log.
    if (bytes[0] === 0x22 || bytes.length === 16) {
      const payload = bytes[0] === 0x22
        ? isValidFrame(bytes) && bytes.length >= 12 ? bytes.slice(2, -1) : null
        : bytes;
      if (payload) {
        this.update({
          meterFrameCount: this.snapshot.meterFrameCount + 1,
          lastMeterAt: Date.now(),
          lastMeterMax: payload.reduce((max, value) => Math.max(max, value), 0),
        });
        this.meterHandlers.forEach((h) => h(payload));
      }
      return;
    }
    this.dispatchMixerMessage(bytes);
    // Full-state parts are re-read continuously and summarised once in dispatchMixerMessage.
    if (bytes[0] === 0x38) return;
    this.log("in", `NOTIFY (${bytes.length} bytes)`, {
      serviceUuid,
      characteristicUuid,
      hex: Array.from(bytes, (b) => b.toString(16).padStart(2, "0").toUpperCase()).join(" "),
    });
  }

  private handleDisconnected = () => {
    this.connectionAttempt++;
    this.finishDisconnect(false);
  };

  private finishDisconnect(keepStatus: boolean) {
    const unexpected = !this.userDisconnect;
    this.bridge = null;
    this.bridgeLinked = false;
    for (const pending of this.bridgeAcks.values()) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error("Disconnected."));
    }
    this.bridgeAcks.clear();
    const lifetime = this.connectedAt === null ? null : Date.now() - this.connectedAt;
    this.clearWriteKeepalive();
    this.clearMeterRefresh();
    this.handshakeWaiter?.(false);
    this.stateTransfers.clear();
    this.stateLogged = false;
    this.chars.clear();
    this.server = null;
    this.connectedAt = null;
    this.update({
      ...(keepStatus ? {} : { status: unexpected ? "unexpected" : "disconnected" }),
      subscribed: [],
    });
    this.log(
      unexpected ? "error" : "system",
      `${unexpected ? "Disconnected unexpectedly" : "Disconnected"}${lifetime === null ? "" : ` after ${Math.round(lifetime / 1000)}s`}.`,
    );
  }
}
