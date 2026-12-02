import { STRIP } from "../bluetooth/protocol";

// Raw meter bytes were measured on a real unit: noise floor ~6-10, loud signal ~120-140.
const METER_FULL_SCALE = 150;

// 0xbf is a constant filler the mixer reports for buses without a meter (FX returns).
export const meterLevel = (raw = 0): number => (raw >= 0xbf ? 0 : Math.min(1, raw / METER_FULL_SCALE));

/** Meter replies are ordered like the request targets, not by strip address. */
export function normalizeMeterPayload(payload: Uint8Array): Uint8Array {
  const meters = new Uint8Array(16);
  meters[STRIP.ch1] = payload[1] ?? 0;
  meters[STRIP.ch2] = payload[2] ?? 0;
  meters[STRIP.ch3] = payload[3] ?? 0;
  meters[STRIP.ch4] = payload[4] ?? 0;
  meters[STRIP.ch56] = payload[5] ?? 0;
  meters[STRIP.ch78] = payload[6] ?? 0;
  meters[STRIP.usbBt] = payload[7] ?? 0;
  meters[8] = payload[0] ?? 0;
  meters[9] = payload[8] ?? payload[0] ?? 0;
  return meters;
}

/** Main is reported as a stereo pair at 8/9; the monitor buses use their strip addresses. */
export const busMeterByte = (strip: number, meters: Uint8Array): number =>
  strip === STRIP.main ? Math.max(meters[8] ?? 0, meters[9] ?? 0) : meters[strip] ?? 0;
