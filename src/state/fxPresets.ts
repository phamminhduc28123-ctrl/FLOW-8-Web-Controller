export type FxBusId = "fx1" | "fx2";

export type FxLayout =
  | "reverb-source"
  | "reverb-tone"
  | "reverb-low-end"
  | "reverb-pre-delay"
  | "reverb-size"
  | "delay-tone"
  | "echo-intensity"
  | "echo-width"
  | "flanger"
  | "chorus";

export type FxPresetDefinition = {
  name: string;
  mainSetting: string;
  variantSetting: string;
  variantValues: [string, string];
  layout: FxLayout;
  tempoEnabled: boolean;
  category: "reverb" | "delay" | "echo" | "modulation";
  parameter1Label: string;
  parameter2Label: string;
  parameter2Values: [string, string];
  parameter3Label: string;
};

const categoryForLayout = (layout: FxLayout): FxPresetDefinition["category"] => {
  if (layout.startsWith("delay")) return "delay";
  if (layout.startsWith("echo")) return "echo";
  if (layout === "flanger" || layout === "chorus") return "modulation";
  return "reverb";
};

const preset = (
  name: string,
  mainSetting: string,
  variantSetting: string,
  variantValues: [string, string],
  layout: FxLayout,
  tempoEnabled = false,
): FxPresetDefinition => ({
  name,
  mainSetting,
  variantSetting,
  variantValues,
  layout,
  tempoEnabled,
  category: categoryForLayout(layout),
  parameter1Label: mainSetting,
  parameter2Label: variantSetting,
  parameter2Values: variantValues,
  parameter3Label: "Advanced",
});

export const FX_PRESETS: Record<FxBusId, FxPresetDefinition[]> = {
  fx1: [
    preset("AMBIENCE", "DECAY", "SOURCE", ["INSTRUMENT", "VOCAL"], "reverb-source"),
    preset("PERC-REV1", "DECAY", "TONE", ["DULL", "BRIGHT"], "reverb-tone"),
    preset("PERC-REV2", "DECAY", "TONE", ["DULL", "BRIGHT"], "reverb-tone"),
    preset("GUIT-REV1", "DECAY", "LOW END", ["LESS BASS", "MORE BASS"], "reverb-low-end"),
    preset("GUIT-REV2", "DECAY", "LOW END", ["LESS BASS", "MORE BASS"], "reverb-low-end"),
    preset("CHAMBER", "DECAY", "PRE-DELAY", ["PRE-D OFF", "PRE-D ON"], "reverb-pre-delay"),
    preset("ROOM", "DECAY", "SOURCE", ["INSTRUMENT", "VOCAL"], "reverb-source"),
    preset("CONCERT", "DECAY", "SOURCE", ["INSTRUMENT", "VOCAL"], "reverb-source"),
    preset("CHURCH", "DECAY", "SOURCE", ["INSTRUMENT", "VOCAL"], "reverb-source"),
    preset("CATHEDRAL", "DECAY", "SIZE", ["SMALL", "LARGE"], "reverb-size"),
    preset("TEMPLE", "DECAY", "PRE-DELAY", ["PRE-D OFF", "PRE-D ON"], "reverb-pre-delay"),
    preset("STADIUM", "DECAY", "PRE-DELAY", ["PRE-D OFF", "PRE-D ON"], "reverb-pre-delay"),
    preset("FLANGER", "MOD SPEED", "IMAGE", ["MONO", "STEREO"], "flanger"),
    preset("SOFT CHOR", "DENSITY", "TREMOLO", ["TREM OFF", "TREM ON"], "chorus"),
    preset("WARM CHOR", "DENSITY", "TREMOLO", ["TREM OFF", "TREM ON"], "chorus"),
    preset("DEEP CHOR", "DENSITY", "TREMOLO", ["TREM OFF", "TREM ON"], "chorus"),
  ],
  fx2: [
    preset("DELAY 1/1", "FEEDBACK", "TONE", ["DULL", "BRIGHT"], "delay-tone", true),
    preset("DELAY 1/2", "FEEDBACK", "TONE", ["DULL", "BRIGHT"], "delay-tone", true),
    preset("DELAY 1/3", "FEEDBACK", "TONE", ["DULL", "BRIGHT"], "delay-tone", true),
    preset("DELAY 2/1", "FEEDBACK", "TONE", ["DULL", "BRIGHT"], "delay-tone", true),
    preset("ECHO 1/1", "FILTER", "INTENSITY", ["SOFT", "STRONG"], "echo-intensity", true),
    preset("ECHO 1/2", "FILTER", "INTENSITY", ["SOFT", "STRONG"], "echo-intensity", true),
    preset("ECHO 1/3", "FILTER", "INTENSITY", ["SOFT", "STRONG"], "echo-intensity", true),
    preset("ECHO 2/1", "FILTER", "INTENSITY", ["SOFT", "STRONG"], "echo-intensity", true),
    preset("WIDE ECHO", "FILTER", "WIDTH", ["WIDE", "NARROW"], "echo-width", true),
    preset("PING PONG", "FILTER", "WIDTH", ["WIDE", "NARROW"], "echo-width", true),
    preset("PING P 1/3", "FILTER", "WIDTH", ["WIDE", "NARROW"], "echo-width", true),
    preset("PING P R>L", "FILTER", "WIDTH", ["WIDE", "NARROW"], "echo-width", true),
    preset("FLANGER", "MOD SPEED", "IMAGE", ["MONO", "STEREO"], "flanger"),
    preset("SOFT CHOR", "DENSITY", "TREMOLO", ["TREM OFF", "TREM ON"], "chorus"),
    preset("WARM CHOR", "DENSITY", "TREMOLO", ["TREM OFF", "TREM ON"], "chorus"),
    preset("DEEP CHOR", "DENSITY", "TREMOLO", ["TREM OFF", "TREM ON"], "chorus"),
  ],
};

export const fxPresetDefinition = (busId: string, presetIndex: number): FxPresetDefinition | null => {
  if (busId !== "fx1" && busId !== "fx2") return null;
  return FX_PRESETS[busId][Math.max(0, Math.min(FX_PRESETS[busId].length - 1, presetIndex))];
};

export const fxNice = (text: string): string =>
  text.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_match, prefix: string, letter: string) => prefix + letter.toUpperCase());
