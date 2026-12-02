export function spectrumBandDb(
  data: Float32Array,
  lowHz: number,
  highHz: number,
  sampleRate: number,
  floorDb: number,
): number {
  const nyquist = sampleRate / 2;
  if (data.length === 0 || lowHz >= nyquist) return -Infinity;

  const lastBin = data.length - 1;
  const binOf = (hz: number) => Math.min(lastBin, Math.max(0, hz / nyquist * data.length));
  const atBin = (bin: number) => data[bin];
  const interpolate = (bin: number) => {
    const lower = Math.floor(bin);
    const upper = Math.min(lastBin, lower + 1);
    const fraction = bin - lower;
    const lowValue = atBin(lower);
    const highValue = atBin(upper);
    if (fraction === 0) return lowValue;
    if (lowValue === -Infinity && highValue === -Infinity) return -Infinity;
    return Math.max(floorDb, lowValue) * (1 - fraction) + Math.max(floorDb, highValue) * fraction;
  };
  const low = binOf(lowHz);
  const high = binOf(Math.min(highHz, nyquist));
  let peak = Math.max(interpolate(low), interpolate(high));
  for (let bin = Math.ceil(low); bin <= Math.floor(high); bin++) {
    peak = Math.max(peak, atBin(bin));
  }
  return peak;
}

export function spectrumDisplayDb(level: number, gain: number, eq: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, level + gain + eq));
}
