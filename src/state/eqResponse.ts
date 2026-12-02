import type { EqBand, MixerChannel } from "./mixerTypes";

export function eqQ(qCode: number): number {
  return qCode <= 1 ? 0.3 : qCode <= 101 ? 0.3 + (qCode - 1) / 10 : 11 + qCode - 102;
}

export function lowCutResponseDb(on: boolean, lowCutHz: number, frequency: number): number {
  if (!on) return 0;
  const cutoff = Math.min(600, Math.max(20, Math.round(lowCutHz)));
  const hz = Math.max(1e-6, frequency);
  const order = 2; // FLOW app/docs model low cut as a 12 dB/oct high-pass.
  return -10 * Math.log10(1 + Math.pow(cutoff / hz, 2 * order));
}

export function channelResponseDb(
  channel: Pick<MixerChannel, "eq" | "lowCut" | "lowCutOn">,
  frequency: number,
  sampleRate = 48000,
): number {
  return lowCutResponseDb(channel.lowCutOn, channel.lowCut, frequency) + eqResponseDb(channel.eq, frequency, sampleRate);
}

/** Approximate the mixer's four biquads. */
export function eqResponseDb(bands: EqBand[], frequency: number, sampleRate = 48000): number {
  frequency = Math.min(frequency, sampleRate / 2 - 1);
  const omega = 2 * Math.PI * frequency / sampleRate;
  const cos = Math.cos(omega);
  const cos2 = Math.cos(2 * omega);
  const sin = Math.sin(omega);
  const sin2 = Math.sin(2 * omega);
  return bands.reduce((sum, band, index) => {
    const w0 = 2 * Math.PI * Math.min(band.frequency, sampleRate / 2 - 1) / sampleRate;
    const c = Math.cos(w0);
    const s = Math.sin(w0);
    const a = Math.pow(10, band.gain / 40);
    let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
    if (band.qCode === 0 && (index === 0 || index === 3)) {
      const alpha = s / Math.SQRT2;
      const beta = 2 * Math.sqrt(a) * alpha;
      const sign = index === 0 ? 1 : -1;
      b0 = a * ((a + 1) - sign * (a - 1) * c + beta);
      b1 = sign * 2 * a * ((a - 1) - sign * (a + 1) * c);
      b2 = a * ((a + 1) - sign * (a - 1) * c - beta);
      a0 = (a + 1) + sign * (a - 1) * c + beta;
      a1 = -sign * 2 * ((a - 1) + sign * (a + 1) * c);
      a2 = (a + 1) + sign * (a - 1) * c - beta;
    } else {
      const alpha = s / (2 * eqQ(band.qCode));
      b0 = 1 + alpha * a;
      b1 = -2 * c;
      b2 = 1 - alpha * a;
      a0 = 1 + alpha / a;
      a1 = -2 * c;
      a2 = 1 - alpha / a;
    }
    const magnitudeSquared = (x0: number, x1: number, x2: number) =>
      (x0 + x1 * cos + x2 * cos2) ** 2 + (x1 * sin + x2 * sin2) ** 2;
    return sum + 10 * Math.log10(magnitudeSquared(b0, b1, b2) / magnitudeSquared(a0, a1, a2));
  }, 0);
}
