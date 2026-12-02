/** Strip/bus addresses used on the wire. */
export const STRIP = {
  ch1: 0x00,
  ch2: 0x01,
  ch3: 0x02,
  ch4: 0x03,
  ch56: 0x04,
  ch78: 0x05,
  usbBt: 0x06,
  mon1: 0x0a,
  mon2: 0x0b,
  fx1: 0x0c,
  fx2: 0x0d,
  main: 0x0f,
} as const;

/** Level targets (second address byte of a type 06 frame) for sends and main faders. */
export const LEVEL_TARGET = { mon1: 0x0a, mon2: 0x0b, fx1: 0x0c, fx2: 0x0d, main: 0x0f } as const;

/** Normalised values: level/gain 0..1, pan -1..1. */
export type Flow8Command =
  | { type: "level"; strip: number; target: number; value: number }
  | { type: "pan"; strip: number; value: number }
  | { type: "limiter"; strip: number; value: number }
  | { type: "gain"; strip: number; value: number }
  | { type: "lowCut"; strip: number; frequency: number; on: boolean }
  | { type: "compressor"; strip: number; value: number }
  | { type: "eq"; strip: number; band: number; frequency: number; qCode: number; gain: number }
  | { type: "busEq"; strip: number; band: number; frequency: number; qCode: number; gain: number }
  | { type: "fxPreset"; strip: number; preset: number }
  | { type: "fxParameters"; strip: number; param1: number; param2: 0 | 1; param3: number; routeFlags: number }
  | { type: "fxTempo"; bpm: number }
  | { type: "mute"; strip: number; on: boolean }
  | { type: "phantomPower"; strip: number; on: boolean }
  | { type: "solo"; strip: number; on: boolean };

// MIDI 0-127 -> BLE level byte, measured on a real unit (calib.json of lachyn/flow8-remote).
const LEVEL_TABLE = [
  0, 10, 11, 11, 11, 12, 12, 12, 13, 13, 13, 14, 14, 14, 15, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
  29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57,
  58, 59, 60, 61, 62, 63, 64, 66, 68, 70, 72, 74, 76, 78, 80, 82, 84, 86, 88, 90, 92, 94, 96, 98, 100, 102, 104, 106,
  108, 110, 112, 114, 116, 118, 120, 122, 124, 126, 130, 134, 138, 142, 146, 150, 154, 158, 162, 166, 170, 174, 178,
  182, 186, 190, 194, 198, 202, 206, 210, 214, 218, 222, 226, 230, 234, 238, 242, 246, 250, 255,
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const clampByteRange = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v)));

export const levelToBle = (value: number): number => LEVEL_TABLE[Math.round(clamp01(value) * 127)];
export const panToBle = (value: number): number => Math.round(clamp01((value + 1) / 2) * 254);
export const limiterToBle = (value: number): number => 255 - Math.round(clamp01(value) * 255);
export const gainToBle = (value: number): number => 0x50 + Math.round(clamp01(value) * 0xa0);
export const lowCutToBle = (frequency: number): number => Math.min(600, Math.max(20, Math.round(frequency)));
export const compressorToBle = (value: number): number => Math.round(clamp01(value) * 255);
export const eqGainToBle = (gain: number): number => Math.round(Math.max(-15, Math.min(15, gain)) * 127 / 15 + 127);
export const eqGainFromBle = (value: number): number => (value - 127) * 15 / 127;

export const levelFromBle = (x: number): number => {
  let best = 0;
  for (let i = 1; i < LEVEL_TABLE.length; i++) {
    if (Math.abs(LEVEL_TABLE[i] - x) < Math.abs(LEVEL_TABLE[best] - x)) best = i;
  }
  return best / 127;
};
export const panFromBle = (x: number): number => clamp01(x / 254) * 2 - 1;
export const limiterFromBle = (value: number): number => 1 - clamp01(value / 255);
export const gainFromBle = (x: number): number => clamp01((x - 0x50) / 0xa0);
export const lowCutFromBle = (value: number): number => Math.min(600, Math.max(20, Math.round(value)));
export const compressorFromBle = (value: number): number => clamp01(value / 255);

export function encodeFlow8Command(command: Flow8Command): Uint8Array {
  switch (command.type) {
    case "level":
      return buildFrame(0x06, [command.strip, command.target, levelToBle(command.value)]);
    case "pan":
      return buildFrame(0x00, [command.strip, panToBle(command.value)]);
    case "limiter":
      return buildFrame(0x14, [command.strip, limiterToBle(command.value)]);
    case "gain":
      return buildFrame(0x02, [command.strip, gainToBle(command.value)]);
    case "lowCut": {
      const frequency = lowCutToBle(command.frequency);
      return buildFrame(0x04, [command.strip, command.on ? 1 : 0, frequency >> 8, frequency & 0xff]);
    }
    case "compressor":
      return buildFrame(0x13, [command.strip, compressorToBle(command.value)]);
    case "eq":
      return buildFrame(0x09, [
        command.strip, command.band, command.frequency >> 8, command.frequency & 0xff,
        command.qCode, eqGainToBle(command.gain),
      ]);
    case "busEq":
      return buildFrame(0x03, [
        command.strip, command.band, command.frequency >> 8, command.frequency & 0xff,
        command.qCode, eqGainToBle(command.gain),
      ]);
    case "fxPreset":
      return buildFrame(0x31, [command.strip, clampByteRange(command.preset, 15)]);
    case "fxParameters":
      return buildFrame(0x11, [
        command.strip,
        clampByteRange(command.param1, 100),
        command.param2,
        clampByteRange(command.param3, 100),
        command.routeFlags & 0x07,
      ]);
    case "fxTempo": {
      const bpm = clampByteRange(command.bpm, 300);
      return buildFrame(0x40, [bpm >> 8, bpm & 0xff]);
    }
    case "mute":
      return buildFrame(0x08, [command.strip, command.on ? 1 : 0]);
    case "phantomPower":
      return buildFrame(0x15, [command.strip, command.on ? 1 : 0]);
    case "solo":
      return buildFrame(0x01, [command.strip, command.on ? 1 : 0]);
  }
}

/** Commands with the same key supersede each other, so fast slider moves can be coalesced. */
export function commandKey(command: Flow8Command): string {
  if (command.type === "eq") return `eq:${command.strip}:${command.band}`;
  if (command.type === "busEq") return `busEq:${command.strip}:${command.band}`;
  if (command.type === "fxPreset") return `fxPreset:${command.strip}`;
  if (command.type === "fxParameters") return `fxParameters:${command.strip}`;
  if (command.type === "fxTempo") return "fxTempo";
  return command.type === "level"
    ? `level:${command.strip}:${command.target}`
    : `${command.type}:${command.strip}`;
}

export const FLOW8_COMMAND_CHARACTERISTIC = "0034594a-a8e7-4b1a-a6b1-cd5243059a57";

export const MSG_HANDSHAKE_CLIENT = 0x39;
export const MSG_HANDSHAKE_ACCEPTED = 0x36;
export const MSG_REQUEST_STATE = 0x37;
export const MSG_SNAPSHOT_NAMES = 0x07;
export const MSG_METER_REQUEST = 0x21;

export const METER_REQUEST_TARGETS = [0x08, 0x40, 0x41, 0x42, 0x43, 0xc4, 0xc5, 0xc6, 0xcf] as const;

const CLIENT_ID_KEY = "flow8.clientId";
const CLIENT_ID_LENGTH = 16;

/** Frame layout: [type] [0x01] [data...] [sum of all preceding bytes mod 256]. */
export function buildFrame(type: number, data: number[] = []): Uint8Array {
  const body = [type, 0x01, ...data];
  const sum = body.reduce((a, b) => (a + b) & 0xff, 0);
  return Uint8Array.from([...body, sum]);
}

export function isValidFrame(bytes: Uint8Array): boolean {
  if (bytes.length < 3) return false;
  let sum = 0;
  for (let i = 0; i < bytes.length - 1; i++) sum = (sum + bytes[i]) & 0xff;
  return sum === bytes[bytes.length - 1];
}

/**
 * The 16-byte client ID is generated once and persisted. The mixer pairs with it
 * (MENU > PAIRING > PAIR APP) and rejects writes from unknown IDs.
 */
export function getClientId(): Uint8Array {
  const saved = localStorage.getItem(CLIENT_ID_KEY);
  if (saved && /^[0-9a-f]{32}$/.test(saved)) {
    return Uint8Array.from(saved.match(/../g) as string[], (h) => parseInt(h, 16));
  }
  const id = crypto.getRandomValues(new Uint8Array(CLIENT_ID_LENGTH));
  localStorage.setItem(CLIENT_ID_KEY, Array.from(id, (b) => b.toString(16).padStart(2, "0")).join(""));
  return id;
}

export function resetClientId(): void {
  localStorage.removeItem(CLIENT_ID_KEY);
}

export const handshakeClientFrame = (): Uint8Array =>
  buildFrame(MSG_HANDSHAKE_CLIENT, Array.from(getClientId()));

export const requestStateFrame = (): Uint8Array => buildFrame(MSG_REQUEST_STATE);

export const requestSnapshotNamesFrame = (): Uint8Array => buildFrame(MSG_SNAPSHOT_NAMES);

export const meterRequestFrame = (): Uint8Array =>
  buildFrame(MSG_METER_REQUEST, [...METER_REQUEST_TARGETS, 0, 0, 0, 0, 0, 0, 0]);
