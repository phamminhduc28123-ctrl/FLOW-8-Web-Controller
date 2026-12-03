import { type CSSProperties, type PointerEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DEFAULT_OPTIONAL_SERVICES, Flow8Client, isBluetoothSupported } from "./bluetooth/flow8Client";
import type { Flow8Command } from "./bluetooth/protocol";
import { BluetoothDebugPanel } from "./components/BluetoothDebugPanel";
import { MasterSection } from "./components/MasterSection";
import { MixerSurface } from "./components/MixerSurface";
import { SpectrumAnalyzer } from "./components/SpectrumAnalyzer";
import { TopBar } from "./components/TopBar";
import { applyMixerUpdates } from "./state/flow8Decode";
import { initialMixerState } from "./state/initialMixerState";
import { normalizeMeterPayload } from "./state/meters";
import {
  busBalanceCommand,
  busFxParametersCommand,
  busFxPresetCommand,
  busLimiterCommand,
  busLevelCommand,
  busMuteCommand,
  channelNumberCommand,
  channelToggleCommand,
  fxTempoCommand,
} from "./state/flow8Map";
import type { ChannelControlLayer, ChannelNumericField, EqBand, MixerBus, MixerChannel, MixerState } from "./state/mixerTypes";

const EDIT_HOLD_MS = 600;
// A full-state read can be older than a change the app has just sent, so it must not overwrite it.
const DUMP_EDIT_HOLD_MS = 2500;
const EQ_SEND_INTERVAL_MS = 80;
const SERVICES_KEY = "flow8.optionalServices";
const THEME_KEY = "flow8.theme";
const CHANNEL_APPEARANCE_KEY = "flow8.channelAppearance";
const INTERFACE_PRESETS_KEY = "flow8.interfacePresets";
const STRIP_SECTION_SIZES_KEY = "flow8.stripSectionSizes";
const LOGO_YELLOW = "#fbbc32";
const DEFAULT_MASTER_WIDTH = 340;
const MIN_MASTER_WIDTH = 260;
const MAX_MASTER_WIDTH = 560;
const MIN_CHANNELS_WIDTH = 620;
const MIN_MIXER_HEIGHT = 280;
const MIN_SPECTRUM_HEIGHT = 240;
const MIN_DUAL_MONO_GAIN = 0.001;

type Theme = "dark" | "light";
type StripSection = "eq" | "lowCut" | "mixer" | "balance";
type StripSectionBoundary = "eq-lowCut" | "lowCut-mixer" | "mixer-balance";
type StripSectionSizes = Record<StripSection, number>;

type ChannelAppearance = Pick<MixerChannel, "id" | "name" | "color" | "headerImage">;

type InterfacePreset = {
  name: string;
  createdAt: number;
  theme: Theme;
  channels: ChannelAppearance[];
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

function dualMonoGainsFromGainPan(gain: number, pan: number) {
  return pan < 0
    ? { left: gain, right: gain * (1 + pan) }
    : { left: gain * (1 - pan), right: gain };
}

export function gainPanFromDualMonoGains(left: number, right: number) {
  const gain = Math.max(left, right);
  const pan = gain <= MIN_DUAL_MONO_GAIN ? 0 : (right - left) / gain;
  return { gain, pan };
}

const CHANNEL_CONTROL_LAYERS: { field: ChannelControlLayer; label: string }[] = [
  { field: "fader", label: "Main" },
  { field: "fxSend", label: "FX 1" },
  { field: "fx2Send", label: "FX 2" },
  { field: "monitorSend", label: "Mon 1" },
  { field: "monitor2Send", label: "Mon 2" },
];

const STRIP_SECTION_BOUNDARIES: Record<StripSectionBoundary, [StripSection, StripSection]> = {
  "eq-lowCut": ["eq", "lowCut"],
  "lowCut-mixer": ["lowCut", "mixer"],
  "mixer-balance": ["mixer", "balance"],
};

const DEFAULT_STRIP_SECTION_SIZES: StripSectionSizes = {
  eq: 0.85,
  lowCut: 0.32,
  mixer: 1.7,
  balance: 0.26,
};

const MIN_STRIP_SECTION_HEIGHTS: Record<StripSection, number> = {
  eq: 56,
  lowCut: 34,
  mixer: 120,
  balance: 28,
};

type EqWrite = {
  kind: "channel" | "bus";
  id: string;
  strip: number;
  band: number;
  qCode: number;
  values: Pick<EqBand, "frequency" | "gain">;
  version: number;
  timer: number | null;
  sending: boolean;
};

function loadServicesText(): string {
  const saved = localStorage.getItem(SERVICES_KEY);
  if (!saved) return DEFAULT_OPTIONAL_SERVICES.join("\n");

  const services = new Set([
    ...DEFAULT_OPTIONAL_SERVICES,
    ...saved
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean),
  ]);
  return [...services].join("\n");
}

function loadTheme(): Theme {
  return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
}

function channelAppearance(channels: MixerChannel[]): ChannelAppearance[] {
  return channels.map(({ id, name, color, headerImage }) => ({ id, name, color, headerImage }));
}

function applyChannelAppearance(state: MixerState, appearance: ChannelAppearance[]): MixerState {
  const byId = new Map(appearance.map((item) => [item.id, item]));
  return {
    ...state,
    channels: state.channels.map((channel) => {
      const saved = byId.get(channel.id);
      if (!saved) return channel;
      return {
        ...channel,
        name: saved.name.trim() || channel.name,
        color: /^#[0-9a-f]{6}$/i.test(saved.color) ? saved.color : channel.color,
        headerImage: typeof saved.headerImage === "string" && saved.headerImage.startsWith("data:image/") ? saved.headerImage : null,
      };
    }),
  };
}

function loadChannelAppearance(): ChannelAppearance[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHANNEL_APPEARANCE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadInitialMixerState(): MixerState {
  return applyChannelAppearance(initialMixerState, loadChannelAppearance());
}

function loadInterfacePresets(): InterfacePreset[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(INTERFACE_PRESETS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((preset): preset is InterfacePreset =>
      typeof preset?.name === "string" &&
      typeof preset?.createdAt === "number" &&
      (preset?.theme === "dark" || preset?.theme === "light") &&
      Array.isArray(preset?.channels),
    );
  } catch {
    return [];
  }
}

function loadStripSectionSizes(): StripSectionSizes {
  try {
    const parsed = JSON.parse(localStorage.getItem(STRIP_SECTION_SIZES_KEY) ?? "{}");
    return (Object.keys(DEFAULT_STRIP_SECTION_SIZES) as StripSection[]).reduce((sizes, section) => {
      const value = Number(parsed?.[section]);
      sizes[section] = Number.isFinite(value) && value > 0 ? value : DEFAULT_STRIP_SECTION_SIZES[section];
      return sizes;
    }, { ...DEFAULT_STRIP_SECTION_SIZES });
  } catch {
    return DEFAULT_STRIP_SECTION_SIZES;
  }
}

export default function App() {
  const client = useMemo(() => new Flow8Client(), []);
  const snapshot = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const [mixer, setMixer] = useState<MixerState>(loadInitialMixerState);
  const [meters, setMeters] = useState<Uint8Array>(() => new Uint8Array(16));
  const [debugOpen, setDebugOpen] = useState(false);
  const [servicesText, setServicesText] = useState(loadServicesText);
  const [eqError, setEqError] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [interfacePresets, setInterfacePresets] = useState<InterfacePreset[]>(loadInterfacePresets);
  const [presetName, setPresetName] = useState("");
  const [loadPresetName, setLoadPresetName] = useState("");
  const [deletePresetName, setDeletePresetName] = useState("");
  const [openPresetMenu, setOpenPresetMenu] = useState<"save" | "list" | null>(null);
  const [controlLayer, setControlLayer] = useState<ChannelControlLayer>("fader");
  const [selectedEqTargetId, setSelectedEqTargetId] = useState<string>(initialMixerState.selectedChannelId ?? "ch1");
  const [masterWidth, setMasterWidth] = useState(DEFAULT_MASTER_WIDTH);
  const [mixerHeight, setMixerHeight] = useState<number | null>(null);
  const [stripSectionSizes, setStripSectionSizes] = useState<StripSectionSizes>(loadStripSectionSizes);
  const workspaceRef = useRef<HTMLElement>(null);
  const mixerLayoutRef = useRef<HTMLDivElement>(null);
  const eqPending = useRef(new Map<string, EqWrite>());
  const hadReadback = useRef(false);

  const appStyle = { "--accent": LOGO_YELLOW } as CSSProperties;
  const workspaceStyle = {
    "--mixer-row": mixerHeight === null ? undefined : `${mixerHeight}px`,
    "--spectrum-row": mixerHeight === null ? undefined : "minmax(240px, 1fr)",
  } as CSSProperties;
  const mixerLayoutStyle = { "--master-width": `${masterWidth}px` } as CSSProperties;

  const startMasterResize = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const layout = mixerLayoutRef.current;
    if (!layout) return;
    event.preventDefault();
    document.body.classList.add("is-resizing-layout");

    const resize = (pointerEvent: globalThis.PointerEvent) => {
      const bounds = layout.getBoundingClientRect();
      const maxWidth = bounds.width - MIN_CHANNELS_WIDTH;
      setMasterWidth(clamp(bounds.right - pointerEvent.clientX, MIN_MASTER_WIDTH, Math.min(MAX_MASTER_WIDTH, maxWidth)));
    };
    const stop = () => {
      document.body.classList.remove("is-resizing-layout");
      window.removeEventListener("pointermove", resize);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };

    resize(event.nativeEvent);
    window.addEventListener("pointermove", resize);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  }, []);

  const startSpectrumResize = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    event.preventDefault();
    document.body.classList.add("is-resizing-layout");

    const resize = (pointerEvent: globalThis.PointerEvent) => {
      const bounds = workspace.getBoundingClientRect();
      const maxHeight = bounds.height - MIN_SPECTRUM_HEIGHT;
      setMixerHeight(clamp(pointerEvent.clientY - bounds.top, MIN_MIXER_HEIGHT, maxHeight));
    };
    const stop = () => {
      document.body.classList.remove("is-resizing-layout");
      window.removeEventListener("pointermove", resize);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };

    resize(event.nativeEvent);
    window.addEventListener("pointermove", resize);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  }, []);

  const startStripSectionResize = useCallback((boundary: StripSectionBoundary, event: PointerEvent<HTMLDivElement>) => {
    const [beforeSection, afterSection] = STRIP_SECTION_BOUNDARIES[boundary];
    const beforeElement = event.currentTarget.previousElementSibling;
    const afterElement = event.currentTarget.nextElementSibling;
    if (!(beforeElement instanceof HTMLElement) || !(afterElement instanceof HTMLElement)) return;

    event.preventDefault();
    event.stopPropagation();
    document.body.classList.add("is-resizing-layout", "is-resizing-strip-section");

    const startY = event.clientY;
    const startBeforeHeight = beforeElement.getBoundingClientRect().height;
    const startAfterHeight = afterElement.getBoundingClientRect().height;
    const startSizes = stripSectionSizes;
    const adjacentSize = startSizes[beforeSection] + startSizes[afterSection];
    const adjacentHeight = startBeforeHeight + startAfterHeight;

    const resize = (pointerEvent: globalThis.PointerEvent) => {
      if (adjacentHeight <= 0 || adjacentSize <= 0) return;
      const delta = clamp(
        pointerEvent.clientY - startY,
        MIN_STRIP_SECTION_HEIGHTS[beforeSection] - startBeforeHeight,
        startAfterHeight - MIN_STRIP_SECTION_HEIGHTS[afterSection],
      );
      const nextBeforeHeight = startBeforeHeight + delta;
      const nextBeforeSize = adjacentSize * (nextBeforeHeight / adjacentHeight);

      setStripSectionSizes({
        ...startSizes,
        [beforeSection]: nextBeforeSize,
        [afterSection]: adjacentSize - nextBeforeSize,
      });
    };
    const stop = () => {
      document.body.classList.remove("is-resizing-layout", "is-resizing-strip-section");
      window.removeEventListener("pointermove", resize);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };

    resize(event.nativeEvent);
    window.addEventListener("pointermove", resize);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  }, [stripSectionSizes]);

  const updateServices = useCallback((text: string) => {
    setServicesText(text);
    localStorage.setItem(SERVICES_KEY, text);
  }, []);

  const updateTheme = useCallback((nextTheme: Theme) => {
    setTheme(nextTheme);
    localStorage.setItem(THEME_KEY, nextTheme);
  }, []);

  const saveInterfacePresets = (presets: InterfacePreset[]) => {
    setInterfacePresets(presets);
    localStorage.setItem(INTERFACE_PRESETS_KEY, JSON.stringify(presets));
  };

  const savePreset = () => {
    const name = presetName.trim() || `Preset ${interfacePresets.length + 1}`;
    const nextPreset: InterfacePreset = {
      name,
      createdAt: Date.now(),
      theme,
      channels: channelAppearance(mixer.channels),
    };
    saveInterfacePresets([...interfacePresets.filter((preset) => preset.name !== name), nextPreset]);
    setPresetName("");
  };

  const loadPreset = (name: string) => {
    const preset = interfacePresets.find((item) => item.name === name);
    if (!preset) return;
    updateTheme(preset.theme);
    setMixer((m) => applyChannelAppearance(m, preset.channels));
    localStorage.setItem(CHANNEL_APPEARANCE_KEY, JSON.stringify(preset.channels));
    setLoadPresetName("");
  };

  const deletePreset = (name: string) => {
    saveInterfacePresets(interfacePresets.filter((preset) => preset.name !== name));
    setDeletePresetName("");
  };

  const connect = () => {
    const services = servicesText
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    void client.connect(services);
  };

  const connectPreferBridge = async () => {
    await client.connectViaBridge();
    if (client.getSnapshot().status === "error") connect();
  };

  const updateChannel = (id: string, patch: Partial<MixerState["channels"][number]>) =>
    setMixer((m) => ({
      ...m,
      channels: m.channels.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));

  useEffect(() => {
    localStorage.setItem(CHANNEL_APPEARANCE_KEY, JSON.stringify(channelAppearance(mixer.channels)));
  }, [mixer.channels]);

  useEffect(() => {
    localStorage.setItem(STRIP_SECTION_SIZES_KEY, JSON.stringify(stripSectionSizes));
  }, [stripSectionSizes]);

  const sendCommand = (command: Flow8Command) => {
    void client.sendCommand(command);
  };

  const changeNumber = (id: string, field: ChannelNumericField, value: number) => {
    const ch = mixer.channels.find((c) => c.id === id);
    if (!ch) return;
    if ((field === "dualMonoLeftGain" || field === "dualMonoRightGain") && ch.type === "stereo") {
      const left = field === "dualMonoLeftGain" ? value : ch.dualMonoLeftGain;
      const right = field === "dualMonoRightGain" ? value : ch.dualMonoRightGain;
      const { gain, pan } = gainPanFromDualMonoGains(left, right);
      markEdit("channel", ch.strip, "gain");
      markEdit("channel", ch.strip, "pan");
      updateChannel(id, { [field]: value, gain, pan });
      sendCommand(channelNumberCommand(ch, "gain", gain));
      sendCommand(channelNumberCommand(ch, "pan", pan));
      return;
    }
    markEdit("channel", ch.strip, field);
    const patch = field === "lowCut" ? { lowCut: value, lowCutOn: true } : { [field]: value };
    updateChannel(id, patch);
    sendCommand(field === "lowCut" ? { type: "lowCut", strip: ch.strip, frequency: value, on: true } : channelNumberCommand(ch, field, value));
  };

  const setDualMonoMode = (id: string, on: boolean) => {
    const ch = mixer.channels.find((c) => c.id === id);
    if (!ch || ch.type !== "stereo" || ch.dualMono === on) return;
    const { left, right } = dualMonoGainsFromGainPan(ch.gain, ch.pan);
    updateChannel(id, {
      dualMono: on,
      dualMonoLeftGain: left,
      dualMonoRightGain: right,
    });
  };

  const toggleLowCut = (id: string, on: boolean) => {
    const ch = mixer.channels.find((c) => c.id === id);
    if (!ch) return;
    markEdit("channel", ch.strip, "lowCut");
    updateChannel(id, { lowCutOn: on });
    sendCommand({ type: "lowCut", strip: ch.strip, frequency: ch.lowCut, on });
  };

  const sendPendingEq = async (key: string, entry: EqWrite) => {
    if (eqPending.current.get(key) !== entry || entry.sending) return;
    if (client.getSnapshot().status !== "connected") return;
    if (entry.timer !== null) window.clearTimeout(entry.timer);
    entry.timer = null;
    entry.sending = true;
    const { kind, id, strip, band, qCode, values, version } = entry;
    markEdit(kind, strip, `eq:${band}`);
    try {
      await client.sendEqCommand({ type: kind === "channel" ? "eq" : "busEq", strip, band, ...values, qCode });
      if (eqPending.current.get(key) !== entry) return;
      markEdit(kind, strip, `eq:${band}`);
      if (entry.version === version) {
        eqPending.current.delete(key);
        setMixer((m) => ({
          ...m,
          channels: kind === "channel" ? m.channels.map((c) => c.id === id
            ? { ...c, eq: c.eq.map((item, index) => index === band && item.frequency === values.frequency && item.gain === values.gain
              ? { ...item, dirty: false } : item) }
            : c)
            : m.channels,
          buses: kind === "bus" ? m.buses.map((b) => b.id === id
            ? { ...b, eq: b.eq.map((item, index) => index === band && item.frequency === values.frequency && item.gain === values.gain
              ? { ...item, dirty: false } : item) }
            : b)
            : m.buses,
        }));
      }
    } catch (error) {
      if (eqPending.current.get(key) !== entry) return;
      setEqError(`EQ write failed for ${id} band ${band + 1}: ${error instanceof Error ? error.message : String(error)}`);
      if (entry.version === version) {
        eqPending.current.delete(key);
        recentEdits.current.delete(`${kind}:${strip}:eq:${band}`);
        setMixer((m) => ({
          ...m,
          channels: kind === "channel" ? m.channels.map((c) => c.id === id
            ? { ...c, eq: c.eq.map((item, index) => index === band ? { ...item, dirty: false, confirmed: false } : item) }
            : c)
            : m.channels,
          buses: kind === "bus" ? m.buses.map((b) => b.id === id
            ? { ...b, eq: b.eq.map((item, index) => index === band ? { ...item, dirty: false, confirmed: false } : item) }
            : b)
            : m.buses,
        }));
        void client.requestState();
      }
    } finally {
      entry.sending = false;
      if (eqPending.current.get(key) === entry && entry.timer === null) {
        entry.timer = window.setTimeout(() => void sendPendingEq(key, entry), EQ_SEND_INTERVAL_MS);
      }
    }
  };

  const changeEq = (id: string, bandIndex: number, values: Pick<EqBand, "frequency" | "gain">) => {
    const channel = mixer.channels.find((c) => c.id === id);
    const bus = channel ? undefined : mixer.buses.find((b) => b.id === id);
    const target = channel ?? bus;
    const kind = channel ? "channel" : "bus";
    const band = target?.eq[bandIndex];
    if (!target || !band) return;
    setEqError(null);
    if (snapshot.status === "connected") {
      const key = `${kind}:${id}:${bandIndex}`;
      const entry = eqPending.current.get(key) ?? {
        kind, id, strip: target.strip, band: bandIndex, qCode: band.qCode, values, version: 0, timer: null, sending: false,
      };
      entry.values = values;
      entry.version++;
      eqPending.current.set(key, entry);
      if (!entry.sending && entry.timer === null) {
        entry.timer = window.setTimeout(() => void sendPendingEq(key, entry), EQ_SEND_INTERVAL_MS);
      }
    }
    setMixer((m) => ({
      ...m,
      channels: kind === "channel" ? m.channels.map((c) => c.id === id
        ? { ...c, eq: c.eq.map((item, index) => index === bandIndex ? { ...item, ...values, dirty: snapshot.status === "connected" } : item) }
        : c)
        : m.channels,
      buses: kind === "bus" ? m.buses.map((b) => b.id === id
        ? { ...b, eq: b.eq.map((item, index) => index === bandIndex ? { ...item, ...values, dirty: snapshot.status === "connected" } : item) }
        : b)
        : m.buses,
    }));
  };

  const flushEq = (id: string, band: number) => {
    const key = `${mixer.channels.some((c) => c.id === id) ? "channel" : "bus"}:${id}:${band}`;
    const entry = eqPending.current.get(key);
    if (entry && !entry.sending) void sendPendingEq(key, entry);
  };

  const resetEq = (id: string) => {
    const channel = mixer.channels.find((c) => c.id === id);
    const bus = channel ? undefined : mixer.buses.find((b) => b.id === id);
    const target = channel ?? bus;
    const kind = channel ? "channel" : "bus";
    if (!target) return;
    setEqError(null);
    if (snapshot.status === "connected") {
      target.eq.forEach((band, index) => {
        changeEq(id, index, { frequency: band.frequency, gain: 0 });
        flushEq(id, index);
      });
      return;
    }
    setMixer((m) => ({
      ...m,
      channels: kind === "channel" ? m.channels.map((c) => c.id === id
        ? { ...c, eq: c.eq.map((band) => ({ ...band, gain: 0, dirty: false })) }
        : c)
        : m.channels,
      buses: kind === "bus" ? m.buses.map((b) => b.id === id
        ? { ...b, eq: b.eq.map((band) => ({ ...band, gain: 0, dirty: false })) }
        : b)
        : m.buses,
    }));
  };

  const updateBus = (id: string, patch: Partial<MixerBus>) =>
    setMixer((m) => ({ ...m, buses: m.buses.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));

  // Numeric controls the user is moving are not overwritten by the mixer echoing older values back.
  const recentEdits = useRef(new Map<string, number>());
  const markEdit = (kind: "channel" | "bus", strip: number, field: string) =>
    recentEdits.current.set(`${kind}:${strip}:${field}`, Date.now());

  useEffect(() => {
    if (snapshot.status === "connected") {
      setEqError(null);
      return;
    }
    if (snapshot.status === "connecting" || snapshot.status === "handshaking") return;
    for (const entry of eqPending.current.values()) if (entry.timer !== null) window.clearTimeout(entry.timer);
    eqPending.current.clear();
    for (const key of recentEdits.current.keys()) if (key.includes(":eq:")) recentEdits.current.delete(key);
    setMixer((m) => ({
      ...m,
      channels: m.channels.map((c) => ({ ...c, eq: c.eq.map((band) => ({ ...band, confirmed: false, dirty: false })) })),
      buses: m.buses.map((b) => ({ ...b, eq: b.eq.map((band) => ({ ...band, confirmed: false, dirty: false })) })),
    }));
  }, [snapshot.status]);

  useEffect(() => {
    const liveSync = snapshot.subscribed.length > 0;
    if (hadReadback.current && !liveSync && snapshot.status === "connected") {
      setMixer((m) => ({
        ...m,
        channels: m.channels.map((c) => ({ ...c, eq: c.eq.map((band) => ({ ...band, confirmed: false })) })),
        buses: m.buses.map((b) => ({ ...b, eq: b.eq.map((band) => ({ ...band, confirmed: false })) })),
      }));
    }
    hadReadback.current = liveSync;
  }, [snapshot.status, snapshot.subscribed.length]);

  // Mute state last sent to / reported by the mixer per strip, used to apply and undo the mix-solo.
  const mixerMutes = useRef(new Map<number, boolean>());
  const anySolo = mixer.channels.some((c) => c.solo);
  const anySoloRef = useRef(anySolo);
  anySoloRef.current = anySolo;

  useEffect(() => client.onMeters((raw) => setMeters(normalizeMeterPayload(raw))), [client]);
  useEffect(() => {
    if (snapshot.status !== "connected") setMeters(new Uint8Array(16));
  }, [snapshot.status]);

  useEffect(
    () =>
      client.onMixerUpdates((updates, source) => {
        for (const u of updates) {
          if (u.kind === "channelToggle" && u.field === "muted") mixerMutes.current.set(u.strip, u.on);
        }
        setMixer((m) =>
          applyMixerUpdates(
            m,
            updates,
            (kind, strip, field) => {
              const at = recentEdits.current.get(`${kind}:${strip}:${field}`);
              return at !== undefined && Date.now() - at < (source === "dump" ? DUMP_EDIT_HOLD_MS : EDIT_HOLD_MS);
            },
            anySoloRef.current,
          ),
        );
      }),
    [client],
  );

  const sendMute = (channel: MixerChannel, on: boolean) => {
    mixerMutes.current.set(channel.strip, on);
    markEdit("channel", channel.strip, "muted");
    sendCommand(channelToggleCommand(channel, "muted", on));
  };

  // Mix-solo: while any channel is soloed every other channel is muted on the mixer, so the main mix (and the
  // spectrum analyzer) carries only the soloed channel(s). The user's own mute choices are kept and restored.
  const wasSolo = useRef(false);
  useEffect(() => {
    if (snapshot.status !== "connected") {
      mixerMutes.current.clear();
      return;
    }
    for (const c of mixer.channels) {
      const wanted = anySolo ? !c.solo : wasSolo.current ? c.muted : null;
      if (wanted !== null && mixerMutes.current.get(c.strip) !== wanted) sendMute(c, wanted);
    }
    wasSolo.current = anySolo;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anySolo, mixer.channels.map((c) => c.solo).join(), snapshot.status]);

  const analyzerTarget = mixer.channels.find((c) => c.id === selectedEqTargetId)
    ?? mixer.buses.find((bus) => bus.id === selectedEqTargetId)
    ?? mixer.channels.find((c) => c.id === mixer.selectedChannelId)
    ?? null;

  return (
    <div className="app" data-theme={theme} style={appStyle}>
      <TopBar
        status={snapshot.status}
        connectionError={snapshot.connectionError}
        bluetoothSupported={isBluetoothSupported()}
        deviceName={snapshot.deviceName}
        meterFrameCount={snapshot.meterFrameCount}
        lastMeterAt={snapshot.lastMeterAt}
        lastMeterMax={snapshot.lastMeterMax}
        liveSync={snapshot.subscribed.length > 0}
        theme={theme}
        onConnect={() => void connectPreferBridge()}
        onConnectBridge={() => void client.connectViaBridge()}
        onDisconnect={() => client.disconnect()}
        onRetryPairing={() => void client.startSession()}
        onThemeChange={updateTheme}
        mixerControls={(
          <div className="channel-layer-bar" aria-label="Channel control layer">
            {CHANNEL_CONTROL_LAYERS.map((layer) => (
              <button
                key={layer.field}
                className={`layer-${layer.field}${controlLayer === layer.field ? " active" : ""}`}
                aria-pressed={controlLayer === layer.field}
                onClick={() => setControlLayer(layer.field)}
              >
                {layer.label}
              </button>
            ))}
            <details
              className="preset-menu preset-save-menu"
              open={openPresetMenu === "save"}
            >
              <summary
                aria-label="Save interface preset"
                onClick={(event) => {
                  event.preventDefault();
                  setOpenPresetMenu((open) => open === "save" ? null : "save");
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M5 4h12l2 2v14H5z" />
                  <path d="M8 4v6h8V4" />
                  <path d="M8 15h8v5H8z" />
                </svg>
              </summary>
              <div className="preset-popover preset-save-popover" aria-label="Save interface preset">
                <input
                  type="text"
                  value={presetName}
                  placeholder="Preset name"
                  aria-label="Preset name"
                  onChange={(event) => setPresetName(event.target.value)}
                />
                <button onClick={savePreset}>Save preset</button>
              </div>
            </details>
            <details
              className="preset-menu"
              open={openPresetMenu === "list"}
            >
              <summary
                aria-label="Interface presets"
                onClick={(event) => {
                  event.preventDefault();
                  setOpenPresetMenu((open) => open === "list" ? null : "list");
                }}
              >
                <span aria-hidden="true" />
                <span aria-hidden="true" />
                <span aria-hidden="true" />
              </summary>
              <div className="preset-popover" aria-label="Interface presets">
                <select
                  value={loadPresetName}
                  aria-label="Load interface preset"
                  onChange={(event) => {
                    setLoadPresetName(event.target.value);
                    loadPreset(event.target.value);
                  }}
                >
                  <option value="" disabled>Load preset</option>
                  {interfacePresets.map((preset) => (
                    <option key={preset.name} value={preset.name}>{preset.name}</option>
                  ))}
                </select>
                <select
                  value={deletePresetName}
                  aria-label="Delete interface preset"
                  onChange={(event) => {
                    setDeletePresetName(event.target.value);
                    deletePreset(event.target.value);
                  }}
                >
                  <option value="" disabled>Delete preset</option>
                  {interfacePresets.map((preset) => (
                    <option key={preset.name} value={preset.name}>{preset.name}</option>
                  ))}
                </select>
              </div>
            </details>
          </div>
        )}
      />
      <main className="ableton-workspace" ref={workspaceRef} style={workspaceStyle}>
        <div className="mixer-layout" ref={mixerLayoutRef} style={mixerLayoutStyle}>
          <MixerSurface
            state={mixer}
            meters={meters}
            controlLayer={controlLayer}
            stripSectionSizes={stripSectionSizes}
            onStripSectionResize={startStripSectionResize}
            onSelect={(id) => {
              setSelectedEqTargetId(id);
              setMixer((m) => ({ ...m, selectedChannelId: id }));
            }}
            onName={(id, name) => updateChannel(id, { name })}
            onColor={(id, color) => updateChannel(id, { color })}
            onHeaderImage={(id, headerImage) => updateChannel(id, { headerImage })}
            onNumber={changeNumber}
            onLowCutToggle={toggleLowCut}
            onDualMonoToggle={setDualMonoMode}
            onToggle={(id, field) => {
              const ch = mixer.channels.find((c) => c.id === id);
              if (!ch) return;
              const next = !ch[field];
              updateChannel(id, { [field]: next });
              if (field === "solo") {
                markEdit("channel", ch.strip, "solo");
                sendCommand(channelToggleCommand(ch, "solo", next));
              } else if (field === "phantomPower") {
                markEdit("channel", ch.strip, "phantomPower");
                sendCommand(channelToggleCommand(ch, "phantomPower", next));
              } else if (!anySolo) {
                sendMute(ch, next);
              }
            }}
          />
          <div
            className="resize-handle resize-handle-x"
            role="separator"
            aria-label="Resize channel strips and main section"
            aria-orientation="vertical"
            onPointerDown={startMasterResize}
          />
            <MasterSection
              buses={mixer.buses}
              meters={meters}
              controlLayer={controlLayer}
              fxTempoBpm={mixer.fxTempoBpm}
              onLevel={(id, value) => {
                const bus = mixer.buses.find((b) => b.id === id);
                if (!bus) return;
              markEdit("bus", bus.strip, "fader");
              updateBus(id, { fader: value });
              sendCommand(busLevelCommand(bus, value));
            }}
            onEqSelect={setSelectedEqTargetId}
            onControl={(id, field, value) => {
              const bus = mixer.buses.find((b) => b.id === id);
              if (!bus) return;
              markEdit("bus", bus.strip, field);
              updateBus(id, { [field]: value });
              sendCommand(field === "balance" ? busBalanceCommand(bus, value) : busLimiterCommand(bus, value));
            }}
            onFxPreset={(id, preset) => {
              const bus = mixer.buses.find((b) => b.id === id);
              if (!bus) return;
              markEdit("bus", bus.strip, "fxPreset");
              updateBus(id, { fxPreset: preset });
              sendCommand(busFxPresetCommand(bus, preset));
            }}
            onFxParam={(id, field, value) => {
              const bus = mixer.buses.find((b) => b.id === id);
              if (!bus) return;
              const patch = { [field]: field === "fxParam2" ? (value ? 1 : 0) : value } as Partial<MixerBus>;
              const nextBus = { ...bus, ...patch };
              markEdit("bus", bus.strip, "fxParameters");
              updateBus(id, patch);
              sendCommand(busFxParametersCommand(nextBus));
            }}
            onFxTempo={(bpm) => {
              const fx2 = mixer.buses.find((b) => b.id === "fx2");
              if (!fx2) return;
              markEdit("bus", fx2.strip, "fxTempo");
              setMixer((m) => ({ ...m, fxTempoBpm: bpm }));
              sendCommand(fxTempoCommand(bpm));
            }}
            onFxRouteFlags={(id, flags) => {
              const bus = mixer.buses.find((b) => b.id === id);
              if (!bus) return;
              const nextBus = { ...bus, fxRouteFlags: flags & 0x07 };
              markEdit("bus", bus.strip, "fxParameters");
              updateBus(id, { fxRouteFlags: nextBus.fxRouteFlags });
              sendCommand(busFxParametersCommand(nextBus));
            }}
            onMute={(id) => {
              const bus = mixer.buses.find((b) => b.id === id);
              if (!bus) return;
              updateBus(id, { muted: !bus.muted });
              sendCommand(busMuteCommand(bus, !bus.muted));
            }}
          />
        </div>
        <div
          className="resize-handle resize-handle-y"
          role="separator"
          aria-label="Resize mixer and spectrum analyzer"
          aria-orientation="horizontal"
          onPointerDown={startSpectrumResize}
        />
        <SpectrumAnalyzer
          soloedChannels={mixer.channels.filter((c) => c.solo).map((c) => c.name)}
          target={analyzerTarget}
          eqError={eqError}
          onEqChange={changeEq}
          onEqApply={flushEq}
          onEqReset={resetEq}
        />
      </main>
      <BluetoothDebugPanel
        client={client}
        snapshot={snapshot}
        open={debugOpen}
        onClose={() => setDebugOpen(false)}
        optionalServicesText={servicesText}
        onOptionalServicesChange={updateServices}
      />
    </div>
  );
}
