import { STRIP } from "../bluetooth/protocol";
import type { ChannelType, MixerBus, MixerChannel, MixerState } from "./mixerTypes";

const CHANNEL_COLORS = ["#f2c230", "#69b34c", "#18a058", "#23b26d", "#1fb8b8", "#4f7cff", "#6f52cc"];

function channel(id: string, name: string, type: ChannelType, strip: number): MixerChannel {
  return {
    id,
    name,
    color: CHANNEL_COLORS[strip] ?? "#f2c230",
    headerImage: null,
    type,
    strip,
    muted: false,
    solo: false,
    phantomPower: false,
    gain: 0.5,
    dualMono: false,
    dualMonoLeftGain: 0.5,
    dualMonoRightGain: 0.5,
    lowCutOn: false,
    lowCut: 20,
    compressor: 0,
    pan: 0,
    fader: 0.75,
    fxSend: 0,
    monitorSend: 0,
    monitor2Send: 0,
    fx2Send: 0,
    meterLevel: 0,
    eq: [100, 500, 2000, 12000].map((frequency, index) => ({
      frequency,
      gain: 0,
      qCode: index === 0 || index === 3 ? 0 : 6,
      confirmed: false,
      dirty: false,
    })),
  };
}

function bus(id: string, name: string, strip: number, hasMute = false): MixerBus {
  return {
    id,
    name,
    strip,
    balance: 0,
    fader: 0.75,
    limiter: 0,
    muted: false,
    hasMute,
    fxPreset: 0,
    fxParam1: 50,
    fxParam2: 0,
    fxParam3: 0,
    fxRouteFlags: 1,
    eq: [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].map((frequency) => ({
      frequency,
      gain: 0,
      qCode: 8,
      confirmed: false,
      dirty: false,
    })),
  };
}

export const initialMixerState: MixerState = {
  selectedChannelId: "ch1",
  fxTempoBpm: 120,
  channels: [
    channel("ch1", "CH 1", "mono", STRIP.ch1),
    channel("ch2", "CH 2", "mono", STRIP.ch2),
    channel("ch3", "CH 3", "mono", STRIP.ch3),
    channel("ch4", "CH 4", "mono", STRIP.ch4),
    channel("ch56", "CH 5/6", "stereo", STRIP.ch56),
    channel("ch78", "CH 7/8", "stereo", STRIP.ch78),
    channel("btusb", "USB/BT", "source", STRIP.usbBt),
  ],
  buses: [
    bus("main", "Main", STRIP.main),
    bus("mon1", "Monitor 1", STRIP.mon1),
    bus("mon2", "Monitor 2", STRIP.mon2),
    bus("fx1", "FX 1", STRIP.fx1, true),
    bus("fx2", "FX 2", STRIP.fx2, true),
  ],
};
