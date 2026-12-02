export type ChannelType = "mono" | "stereo" | "source";

export type EqBand = {
  frequency: number;
  gain: number;
  qCode: number;
  /** Frequency and Q have been reported by the mixer, rather than assumed. */
  confirmed: boolean;
  dirty: boolean;
};

export type MixerChannel = {
  id: string;
  name: string;
  color: string;
  headerImage: string | null;
  type: ChannelType;
  /** Hardware strip address on the BLE wire. */
  strip: number;
  muted: boolean;
  solo: boolean;
  phantomPower: boolean;
  gain: number;
  dualMono: boolean;
  dualMonoLeftGain: number;
  dualMonoRightGain: number;
  lowCutOn: boolean;
  lowCut: number;
  compressor: number;
  pan: number;
  fader: number;
  fxSend: number;
  monitorSend: number;
  monitor2Send: number;
  fx2Send: number;
  meterLevel: number;
  eq: EqBand[];
};

export type MixerBus = {
  id: string;
  name: string;
  /** Hardware bus address; a bus' level target equals its own address. */
  strip: number;
  balance: number;
  fader: number;
  limiter: number;
  muted: boolean;
  /** Only the FX buses have a mute command. */
  hasMute: boolean;
  fxPreset: number;
  fxParam1: number;
  fxParam2: 0 | 1;
  fxParam3: number;
  fxRouteFlags: number;
  eq: EqBand[];
};

export type MixerState = {
  selectedChannelId: string | null;
  channels: MixerChannel[];
  buses: MixerBus[];
  fxTempoBpm: number;
};

export type ChannelNumericField =
  | "gain"
  | "dualMonoLeftGain"
  | "dualMonoRightGain"
  | "lowCut"
  | "compressor"
  | "pan"
  | "fader"
  | "fxSend"
  | "monitorSend"
  | "fx2Send"
  | "monitor2Send";

export type ChannelControlLayer = "fader" | "gain" | "fxSend" | "fx2Send" | "monitorSend" | "monitor2Send";
