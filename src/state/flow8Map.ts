import { LEVEL_TARGET, type Flow8Command } from "../bluetooth/protocol";
import type { ChannelNumericField, MixerBus, MixerChannel } from "./mixerTypes";

export function channelNumberCommand(
  channel: MixerChannel,
  field: ChannelNumericField,
  value: number,
): Flow8Command {
  const { strip } = channel;
  switch (field) {
    case "fader":
      return { type: "level", strip, target: LEVEL_TARGET.main, value };
    case "fxSend":
      return { type: "level", strip, target: LEVEL_TARGET.fx1, value };
    case "monitorSend":
      return { type: "level", strip, target: LEVEL_TARGET.mon1, value };
    case "fx2Send":
      return { type: "level", strip, target: LEVEL_TARGET.fx2, value };
    case "monitor2Send":
      return { type: "level", strip, target: LEVEL_TARGET.mon2, value };
    case "pan":
      return { type: "pan", strip, value };
    case "gain":
      return { type: "gain", strip, value };
    case "dualMonoLeftGain":
    case "dualMonoRightGain":
      return { type: "gain", strip, value };
    case "lowCut":
      return { type: "lowCut", strip, frequency: value, on: true };
    case "compressor":
      return { type: "compressor", strip, value };
  }
}

export function channelToggleCommand(
  channel: MixerChannel,
  field: "muted" | "solo" | "phantomPower",
  on: boolean,
): Flow8Command {
  if (field === "muted") return { type: "mute", strip: channel.strip, on };
  if (field === "phantomPower") return { type: "phantomPower", strip: channel.strip, on };
  return { type: "solo", strip: channel.strip, on };
}

export const busLevelCommand = (bus: MixerBus, value: number): Flow8Command => ({
  type: "level",
  strip: bus.strip,
  target: bus.strip,
  value,
});

export const busMuteCommand = (bus: MixerBus, on: boolean): Flow8Command => ({
  type: "mute",
  strip: bus.strip,
  on,
});

export const busBalanceCommand = (bus: MixerBus, value: number): Flow8Command => ({
  type: "pan",
  strip: bus.strip,
  value,
});

export const busLimiterCommand = (bus: MixerBus, value: number): Flow8Command => ({
  type: "limiter",
  strip: bus.strip,
  value,
});

export const busFxPresetCommand = (bus: MixerBus, preset: number): Flow8Command => ({
  type: "fxPreset",
  strip: bus.strip,
  preset,
});

export const busFxParametersCommand = (bus: MixerBus): Flow8Command => ({
  type: "fxParameters",
  strip: bus.strip,
  param1: bus.fxParam1,
  param2: bus.fxParam2,
  param3: bus.fxParam3,
  routeFlags: bus.fxRouteFlags,
});

export const fxTempoCommand = (bpm: number): Flow8Command => ({
  type: "fxTempo",
  bpm,
});
