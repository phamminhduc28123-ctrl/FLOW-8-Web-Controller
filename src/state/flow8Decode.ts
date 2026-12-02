import { compressorFromBle, eqGainFromBle, gainFromBle, levelFromBle, LEVEL_TARGET, limiterFromBle, lowCutFromBle, panFromBle, STRIP } from "../bluetooth/protocol";
import type { ChannelNumericField, MixerState } from "./mixerTypes";

export type MixerUpdateSource = "live" | "dump";

/** A change reported by the mixer (echo of a write, a physical control move, or the full state dump). */
export type MixerUpdate =
  | { kind: "channelNumber"; strip: number; field: ChannelNumericField; value: number }
  | { kind: "channelToggle"; strip: number; field: "muted" | "solo" | "phantomPower"; on: boolean }
  | { kind: "channelLowCut"; strip: number; on: boolean; frequency: number }
  | { kind: "channelEq"; strip: number; band: number; gain: number; frequency?: number; qCode?: number }
  | { kind: "busEq"; strip: number; band: number; gain: number; frequency?: number; qCode?: number }
  | { kind: "busLevel"; strip: number; value: number }
  | { kind: "busNumber"; strip: number; field: "balance" | "limiter"; value: number }
  | { kind: "busFxPreset"; strip: number; preset: number }
  | { kind: "busFxParameters"; strip: number; param1: number; param2: 0 | 1; param3: number; routeFlags: number }
  | { kind: "fxTempo"; bpm: number }
  | { kind: "busMute"; strip: number; on: boolean };

const isChannelStrip = (strip: number) => strip <= STRIP.usbBt;
const isBus = (strip: number) =>
  strip === STRIP.main || strip === STRIP.mon1 || strip === STRIP.mon2 || strip === STRIP.fx1 || strip === STRIP.fx2;
const isFxBus = (strip: number) => strip === STRIP.fx1 || strip === STRIP.fx2;

function dualMonoGainsFromGainPan(gain: number, pan: number) {
  return pan < 0
    ? { dualMonoLeftGain: gain, dualMonoRightGain: gain * (1 + pan) }
    : { dualMonoLeftGain: gain * (1 - pan), dualMonoRightGain: gain };
}

/** Decodes a live parameter frame: `[type] [01] [strip] [data…] [sum]`. */
export function decodeParameterFrame(d: Uint8Array): MixerUpdate[] {
  if (d.length < 5) return [];
  const type = d[0];
  const strip = d[2];
  switch (type) {
    case 0x03:
      if (d.length !== 9 || !isBus(strip) || d[3] > 8 || d[7] > 254 || ((d[4] << 8) | d[5]) < 20 || ((d[4] << 8) | d[5]) > 20000) return [];
      return [{ kind: "busEq", strip, band: d[3], frequency: (d[4] << 8) | d[5], qCode: d[6], gain: eqGainFromBle(d[7]) }];
    case 0x09:
      if (d.length !== 9 || !isChannelStrip(strip) || d[3] > 3 || d[7] > 254 || ((d[4] << 8) | d[5]) < 20 || ((d[4] << 8) | d[5]) > 20000) return [];
      return [{ kind: "channelEq", strip, band: d[3], frequency: (d[4] << 8) | d[5], qCode: d[6], gain: eqGainFromBle(d[7]) }];
    case 0x06: {
      const target = d[3];
      const value = levelFromBle(d[4]);
      if (isChannelStrip(strip)) {
        if (target === LEVEL_TARGET.main) return [{ kind: "channelNumber", strip, field: "fader", value }];
        if (target === LEVEL_TARGET.mon1) return [{ kind: "channelNumber", strip, field: "monitorSend", value }];
        if (target === LEVEL_TARGET.fx1) return [{ kind: "channelNumber", strip, field: "fxSend", value }];
        if (target === LEVEL_TARGET.mon2) return [{ kind: "channelNumber", strip, field: "monitor2Send", value }];
        if (target === LEVEL_TARGET.fx2) return [{ kind: "channelNumber", strip, field: "fx2Send", value }];
        return [];
      }
      return isBus(strip) && target === strip ? [{ kind: "busLevel", strip, value }] : [];
    }
    case 0x00:
      if (isChannelStrip(strip)) return [{ kind: "channelNumber", strip, field: "pan", value: panFromBle(d[3]) }];
      return isBus(strip) ? [{ kind: "busNumber", strip, field: "balance", value: panFromBle(d[3]) }] : [];
    case 0x02:
      return isChannelStrip(strip) ? [{ kind: "channelNumber", strip, field: "gain", value: gainFromBle(d[3]) }] : [];
    case 0x04:
      return d.length === 7 && strip < STRIP.usbBt && d[3] <= 1
        ? [{ kind: "channelLowCut", strip, on: d[3] !== 0, frequency: lowCutFromBle((d[4] << 8) | d[5]) }]
        : [];
    case 0x13:
      return d.length === 5 && isChannelStrip(strip)
        ? [{ kind: "channelNumber", strip, field: "compressor", value: compressorFromBle(d[3]) }]
        : [];
    case 0x14:
      return d.length === 5 && isBus(strip) ? [{ kind: "busNumber", strip, field: "limiter", value: limiterFromBle(d[3]) }] : [];
    case 0x15:
      return d.length === 5 && (strip === STRIP.ch1 || strip === STRIP.ch2)
        ? [{ kind: "channelToggle", strip, field: "phantomPower", on: d[3] !== 0 }]
        : [];
    case 0x11:
      return d.length === 8 && isFxBus(strip) && d[3] <= 100 && d[4] <= 1 && d[5] <= 100
        ? [{ kind: "busFxParameters", strip, param1: d[3], param2: d[4] as 0 | 1, param3: d[5], routeFlags: d[6] & 0x07 }]
        : [];
    case 0x31:
      return d.length === 5 && isFxBus(strip) && d[3] <= 15 ? [{ kind: "busFxPreset", strip, preset: d[3] }] : [];
    case 0x40: {
      const bpm = (d[2] << 8) | d[3];
      return d.length === 5 && bpm >= 20 && bpm <= 300 ? [{ kind: "fxTempo", bpm }] : [];
    }
    case 0x01:
      return isChannelStrip(strip) ? [{ kind: "channelToggle", strip, field: "solo", on: d[3] !== 0 }] : [];
    case 0x08:
      if (isChannelStrip(strip)) return [{ kind: "channelToggle", strip, field: "muted", on: d[3] !== 0 }];
      return strip === STRIP.fx1 || strip === STRIP.fx2 ? [{ kind: "busMute", strip, on: d[3] !== 0 }] : [];
    default:
      return [];
  }
}

// The input records contain variable-length labels. The other offsets were measured with four label bytes.
const STRIP_RECORD = 0x1b;
const REFERENCE_INPUT_END = 0xc1;
const LEVEL_BASE = 0xc6;
const MON1_SEND_BASE = 0xfa;
const FX1_SEND_BASE = 0x165;
const MON2_SEND_BASE = 0x12e;
const FX2_SEND_BASE = 0x176;
const BUS_LEVEL = { [STRIP.main]: 0xc3, [STRIP.mon1]: 0xf7, [STRIP.mon2]: 0x12b } as const;
const FX_BUS_LEVEL = { [STRIP.fx1]: 0x15f, [STRIP.fx2]: 0x170 } as const;
const MIN_DUMP_LENGTH = 0x17d;
const OUTPUT_RECORD = 0x34;
const FX_RECORD = 0x11;
const FX_TEMPO_OFFSET = 0x182;

/** Decode the mixer input record shared by full-state and channel-state messages. */
export function decodeInputState(d: Uint8Array): MixerUpdate[] {
  if (d.length < STRIP_RECORD || d[0] > STRIP.usbBt || d[26] > 20 || d.length !== STRIP_RECORD + d[26]) return [];
  const strip = d[0];
  const out: MixerUpdate[] = [
    { kind: "channelToggle", strip, field: "muted", on: (d[1] & 0x01) !== 0 },
    { kind: "channelNumber", strip, field: "pan", value: panFromBle(d[6]) },
  ];
  if (strip === STRIP.ch1 || strip === STRIP.ch2) out.push({ kind: "channelToggle", strip, field: "phantomPower", on: (d[1] & 0x08) !== 0 });
  if (strip < 6) out.push({ kind: "channelNumber", strip, field: "gain", value: gainFromBle(d[2]) });
  if (strip < 6) out.push({ kind: "channelNumber", strip, field: "lowCut", value: lowCutFromBle((d[4] << 8) | d[5]) });
  for (let band = 0; band < 4; band++) {
    const frequency = (d[11 + band * 2] << 8) | d[12 + band * 2];
    if (d[7 + band] <= 254 && frequency >= 20 && frequency <= 20000) {
      out.push({ kind: "channelEq", strip, band, gain: eqGainFromBle(d[7 + band]), frequency, qCode: d[19 + band] });
    }
  }
  return out;
}

export function decodeStateDump(d: Uint8Array): MixerUpdate[] {
  const offsets: number[] = [];
  let end = 0;
  for (let s = 0; s < 7; s++) {
    if (end + STRIP_RECORD > d.length || d[end] !== s || d[end + 26] > 20) return [];
    offsets.push(end);
    end += STRIP_RECORD + d[end + 26];
  }
  const shift = end - REFERENCE_INPUT_END;
  if (d.length < MIN_DUMP_LENGTH + shift) return [];
  const out: MixerUpdate[] = [];
  for (let s = 0; s < 7; s++) {
    const o = offsets[s];
    // Solo is deliberately not read from the dump: its bit is unverified, and live solo frames cover real changes.
    out.push(...decodeInputState(d.slice(o, o + STRIP_RECORD + d[o + 26])));
    out.push({ kind: "channelNumber", strip: s, field: "fader", value: levelFromBle(d[LEVEL_BASE + shift + s]) });
    out.push({ kind: "channelNumber", strip: s, field: "monitorSend", value: levelFromBle(d[MON1_SEND_BASE + shift + s]) });
    out.push({ kind: "channelNumber", strip: s, field: "fxSend", value: levelFromBle(d[FX1_SEND_BASE + shift + s]) });
    out.push({ kind: "channelNumber", strip: s, field: "monitor2Send", value: levelFromBle(d[MON2_SEND_BASE + shift + s]) });
    out.push({ kind: "channelNumber", strip: s, field: "fx2Send", value: levelFromBle(d[FX2_SEND_BASE + shift + s]) });
  }
  for (const [strip, offset] of Object.entries(BUS_LEVEL)) {
    out.push({ kind: "busLevel", strip: Number(strip), value: levelFromBle(d[offset + shift]) });
  }
  for (let i = 0; i < 3; i++) {
    const offset = end + i * OUTPUT_RECORD;
    const strip = d[offset];
    if (!isBus(strip) || offset + OUTPUT_RECORD > d.length) continue;
    out.push({ kind: "busNumber", strip, field: "balance", value: panFromBle(d[offset + 3]) });
    out.push({ kind: "busNumber", strip, field: "limiter", value: limiterFromBle(d[offset + 4]) });
    for (let band = 0; band < 9; band++) {
      const frequency = (d[offset + 21 + band * 2] << 8) | d[offset + 22 + band * 2];
      if (d[offset + 12 + band] <= 254 && frequency >= 20 && frequency <= 20000) {
        out.push({ kind: "busEq", strip, band, gain: eqGainFromBle(d[offset + 12 + band]), frequency, qCode: d[offset + 39 + band] });
      }
    }
  }
  for (let i = 0; i < 2; i++) {
    const offset = end + 3 * OUTPUT_RECORD + i * FX_RECORD;
    const strip = d[offset];
    if (!isFxBus(strip) || offset + FX_RECORD > d.length) continue;
    out.push({ kind: "busLevel", strip, value: levelFromBle(d[offset + 2]) });
    out.push({ kind: "busNumber", strip, field: "balance", value: panFromBle(d[offset + 3]) });
    if (d[offset + 4] <= 100 && d[offset + 5] <= 1 && d[offset + 6] <= 100) {
      out.push({
        kind: "busFxParameters",
        strip,
        param1: d[offset + 4],
        param2: d[offset + 5] as 0 | 1,
        param3: d[offset + 6],
        routeFlags: d[offset + 1] & 0x07,
      });
    }
    if (d[offset + 7] <= 15) {
      out.push({ kind: "busFxPreset", strip, preset: d[offset + 7] });
    }
  }
  for (const [strip, offset] of Object.entries(FX_BUS_LEVEL)) {
    const fxStrip = Number(strip);
    if (!out.some((u) => u.kind === "busLevel" && u.strip === fxStrip)) {
      out.push({ kind: "busLevel", strip: fxStrip, value: levelFromBle(d[offset + shift]) });
    }
  }
  const tempo = (d[FX_TEMPO_OFFSET + shift] << 8) | d[FX_TEMPO_OFFSET + shift + 1];
  if (tempo >= 20 && tempo <= 300) out.push({ kind: "fxTempo", bpm: tempo });
  return out;
}

export function applyMixerUpdates(
  state: MixerState,
  updates: MixerUpdate[],
  /** Returns true for controls the app just changed, so echoes of older values don't fight the change. */
  isBusy: (kind: "channel" | "bus", strip: number, field: string) => boolean,
  /** While a mix-solo is active the mixer's channel mutes are app-controlled, so reported mutes are not user intent. */
  muteLocked = false,
): MixerState {
  let channels = state.channels;
  let buses = state.buses;
  let fxTempoBpm = state.fxTempoBpm;
  for (const u of updates) {
    if (u.kind === "channelEq") {
      if (isBusy("channel", u.strip, `eq:${u.band}`)) continue;
      channels = channels.map((c) => {
        if (c.strip !== u.strip || c.eq[u.band].dirty) return c;
        const eq = c.eq.map((band, index) => index === u.band
          ? { ...band, gain: u.gain, ...(u.frequency !== undefined && u.qCode !== undefined
            ? { frequency: u.frequency, qCode: u.qCode, confirmed: true } : {}) }
          : band);
        return { ...c, eq };
      });
    } else if (u.kind === "busEq") {
      if (isBusy("bus", u.strip, `eq:${u.band}`)) continue;
      buses = buses.map((b) => {
        if (b.strip !== u.strip || b.eq[u.band]?.dirty) return b;
        const eq = b.eq.map((band, index) => index === u.band
          ? { ...band, gain: u.gain, ...(u.frequency !== undefined && u.qCode !== undefined
            ? { frequency: u.frequency, qCode: u.qCode, confirmed: true } : {}) }
          : band);
        return { ...b, eq };
      });
    } else if (u.kind === "channelLowCut") {
      if (isBusy("channel", u.strip, "lowCut")) continue;
      channels = channels.map((c) => (
        c.strip === u.strip && (c.lowCutOn !== u.on || c.lowCut !== u.frequency)
          ? { ...c, lowCutOn: u.on, lowCut: u.frequency }
          : c
      ));
    } else if (u.kind === "channelNumber" || u.kind === "channelToggle") {
      const field = u.field;
      if (isBusy("channel", u.strip, field)) continue;
      if (u.kind === "channelToggle" && u.field === "muted" && muteLocked) continue;
      const value = u.kind === "channelNumber" ? u.value : u.on;
      channels = channels.map((c) => {
        if (c.strip !== u.strip || c[field] === value) return c;
        if (c.dualMono && (field === "gain" || field === "pan")) {
          const gain = field === "gain" ? value as number : c.gain;
          const pan = field === "pan" ? value as number : c.pan;
          return { ...c, [field]: value, ...dualMonoGainsFromGainPan(gain, pan) };
        }
        return { ...c, [field]: value };
      });
    } else if (u.kind === "busLevel") {
      if (isBusy("bus", u.strip, "fader")) continue;
      buses = buses.map((b) => (b.strip === u.strip && b.fader !== u.value ? { ...b, fader: u.value } : b));
    } else if (u.kind === "busNumber") {
      if (isBusy("bus", u.strip, u.field)) continue;
      buses = buses.map((b) => (b.strip === u.strip && b[u.field] !== u.value ? { ...b, [u.field]: u.value } : b));
    } else if (u.kind === "busFxPreset") {
      if (isBusy("bus", u.strip, "fxPreset")) continue;
      buses = buses.map((b) => (b.strip === u.strip && b.fxPreset !== u.preset ? { ...b, fxPreset: u.preset } : b));
    } else if (u.kind === "busFxParameters") {
      if (isBusy("bus", u.strip, "fxParameters")) continue;
      buses = buses.map((b) => {
        if (b.strip !== u.strip) return b;
        if (b.fxParam1 === u.param1 && b.fxParam2 === u.param2 && b.fxParam3 === u.param3 && b.fxRouteFlags === u.routeFlags) return b;
        return { ...b, fxParam1: u.param1, fxParam2: u.param2, fxParam3: u.param3, fxRouteFlags: u.routeFlags };
      });
    } else if (u.kind === "fxTempo") {
      if (isBusy("bus", STRIP.fx2, "fxTempo")) continue;
      fxTempoBpm = u.bpm;
    } else {
      buses = buses.map((b) => (b.strip === u.strip && b.hasMute && b.muted !== u.on ? { ...b, muted: u.on } : b));
    }
  }
  return channels === state.channels && buses === state.buses && fxTempoBpm === state.fxTempoBpm ? state : { ...state, channels, buses, fxTempoBpm };
}
