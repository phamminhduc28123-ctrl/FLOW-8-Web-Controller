import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { ChannelControlLayer, ChannelNumericField, MixerChannel } from "../state/mixerTypes";
import { EqThumbnail } from "./EqThumbnail";
import { Fader } from "./Fader";
import { Meter } from "./Meter";

type StripSection = "eq" | "lowCut" | "mixer" | "balance";
type StripSectionBoundary = "eq-lowCut" | "lowCut-mixer" | "mixer-balance";
type StripSectionSizes = Record<StripSection, number>;

type Props = {
  channel: MixerChannel;
  controlLayer: ChannelControlLayer;
  stripSectionSizes: StripSectionSizes;
  level: number;
  selected: boolean;
  /** Another channel is soloed, so this one is muted in the mix. */
  silencedBySolo: boolean;
  onSelect: (id: string) => void;
  onName: (id: string, name: string) => void;
  onColor: (id: string, color: string) => void;
  onHeaderImage: (id: string, image: string | null) => void;
  onNumber: (id: string, field: ChannelNumericField, value: number) => void;
  onLowCutToggle: (id: string, on: boolean) => void;
  onDualMonoToggle: (id: string, on: boolean) => void;
  onStripSectionResize: (boundary: StripSectionBoundary, event: ReactPointerEvent<HTMLDivElement>) => void;
  onToggle: (id: string, field: "muted" | "solo" | "phantomPower") => void;
};

const CHANNEL_PALETTE = [
  "#ff3b30", "#ff6b2c", "#ff9500", "#f2c230", "#d6d629",
  "#8cc63f", "#34c759", "#00a86b", "#00b894", "#00c2a8",
  "#00bcd4", "#1fb8ff", "#3d7cff", "#5856d6", "#7b61ff",
  "#af52de", "#d65ad1", "#ff2d95", "#ff5e7e", "#a0522d",
  "#8e8e93", "#5c6770", "#ffffff", "#111111", "#000000",
];

function readableTextColor(hex: string) {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!match) return "#fff";
  const value = parseInt(match[1], 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#111" : "#fff";
}

export function ChannelStrip({ channel, controlLayer, stripSectionSizes, level, selected, silencedBySolo, onSelect, onName, onColor, onHeaderImage, onNumber, onLowCutToggle, onDualMonoToggle, onStripSectionResize, onToggle }: Props) {
  const hasInputProcessing = channel.type === "mono" || channel.type === "stereo";
  const hasPhantomPower = channel.strip === 0 || channel.strip === 1;
  const levelControl = controlLayer === "gain" ? "fader" : controlLayer;
  const isDualMono = channel.type === "stereo" && channel.dualMono;
  const dualMonoGainTitles = channel.id === "ch56" ? ["5 Gain", "6 Gain"] : ["7 Gain", "8 Gain"];
  const fadedByFxLayer = (controlLayer === "fxSend" && channel.fxSend <= 0) || (controlLayer === "fx2Send" && channel.fx2Send <= 0);
  const faders: { title: string; label: string; field: ChannelNumericField; value: number; min?: number; max?: number; formatValue?: (value: number) => string }[] = [
    { title: "Level", label: "Level", field: levelControl, value: channel[levelControl] },
    ...(controlLayer === "fader" && hasInputProcessing ? [
      ...(isDualMono ? [
        { title: dualMonoGainTitles[0], label: `${channel.name} left virtual gain`, field: "dualMonoLeftGain" as const, value: channel.dualMonoLeftGain },
        { title: dualMonoGainTitles[1], label: `${channel.name} right virtual gain`, field: "dualMonoRightGain" as const, value: channel.dualMonoRightGain },
      ] : [
        { title: "Gain", label: "Gain", field: "gain" as const, value: channel.gain },
      ]),
      { title: "Comp", label: "Comp", field: "compressor" as const, value: channel.compressor },
    ] : []),
  ];
  const colorPickerRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [colorMenuOpen, setColorMenuOpen] = useState(false);

  const pickHeaderImage = (file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") onHeaderImage(channel.id, reader.result);
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    const closeColorPicker = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (colorPickerRef.current?.contains(target) || nameInputRef.current?.contains(target)) return;
      setColorMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeColorPicker);
    return () => document.removeEventListener("pointerdown", closeColorPicker);
  }, []);

  return (
    <section
      className={`strip${isDualMono ? " strip-dual-mono" : ""}${selected ? " strip-selected" : ""}${silencedBySolo ? " strip-silenced" : ""}${channel.muted ? " strip-muted" : ""}${fadedByFxLayer ? " strip-fx-muted" : ""}`}
      aria-label={channel.name}
      style={{
        "--channel-color": channel.color,
        "--channel-text-color": readableTextColor(channel.color),
        "--strip-eq-size": `${stripSectionSizes.eq}fr`,
        "--strip-lowcut-size": `${stripSectionSizes.lowCut}fr`,
        "--strip-mixer-size": `${stripSectionSizes.mixer}fr`,
        "--strip-balance-size": `${stripSectionSizes.balance}fr`,
        ...(channel.headerImage ? { "--channel-header-image": `url(${channel.headerImage})` } : {}),
      } as CSSProperties}
      onClick={() => onSelect(channel.id)}
    >
      <header className={`strip-header${channel.headerImage ? " strip-header-image" : ""}`}>
        <input
          ref={nameInputRef}
          className="strip-name-input"
          value={channel.name}
          aria-label={`${channel.name} name`}
          onClick={(e) => {
            e.stopPropagation();
            setColorMenuOpen(true);
          }}
          onFocus={() => {
            onSelect(channel.id);
            setColorMenuOpen(true);
          }}
          onChange={(e) => onName(channel.id, e.target.value)}
        />
        {colorMenuOpen && (
          <div ref={colorPickerRef} className="strip-color-menu" aria-label={`${channel.name} color palette`} onClick={(event) => event.stopPropagation()}>
            {CHANNEL_PALETTE.map((color) => (
              <button
                key={color}
                className={channel.color.toLowerCase() === color ? "color-selected" : ""}
                style={{ background: color }}
                aria-label={`Set ${channel.name} color to ${color}`}
                onClick={() => {
                  setColorMenuOpen(false);
                  onColor(channel.id, color);
                }}
              />
            ))}
            <button className="strip-image-action" onClick={() => imageInputRef.current?.click()}>Add image</button>
            {channel.headerImage && <button className="strip-image-action" onClick={() => onHeaderImage(channel.id, null)}>Remove image</button>}
            <input
              ref={imageInputRef}
              className="strip-image-input"
              type="file"
              accept="image/*"
              onChange={(event) => {
                pickHeaderImage(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </div>
        )}
      </header>
      <div className="strip-eq-section">
        <EqThumbnail channel={channel} />
      </div>
      <div
        className="strip-section-resize-handle"
        role="separator"
        aria-label="Resize EQ and Low Cut sections"
        aria-orientation="horizontal"
        onPointerDown={(event) => onStripSectionResize("eq-lowCut", event)}
        onClick={(event) => event.stopPropagation()}
      />
      <div className="strip-lowcut" onClick={(event) => event.stopPropagation()}>
        {hasInputProcessing ? (
          <>
            <button
              className={`strip-lowcut-toggle${channel.lowCutOn ? " on" : ""}`}
              aria-pressed={channel.lowCutOn}
              aria-label="Low Cut on/off"
              onClick={() => onLowCutToggle(channel.id, !channel.lowCutOn)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path className="lowcut-icon-axis" d="M4 18 H21" />
                <path className="lowcut-icon-curve" d="M4 18 H9 L13 8 H21" />
              </svg>
            </button>
            <Fader
              label="Low Cut"
              orientation="horizontal"
              value={channel.lowCut}
              min={20}
              max={600}
              hideLabel
              thumbValue={(value) => `${Math.round(value)}`}
              onChange={(v) => onNumber(channel.id, "lowCut", v)}
            />
          </>
        ) : (
          <span className="strip-lowcut-unavailable">No low cut</span>
        )}
      </div>
      <div
        className="strip-section-resize-handle"
        role="separator"
        aria-label="Resize Low Cut and fader sections"
        aria-orientation="horizontal"
        onPointerDown={(event) => onStripSectionResize("lowCut-mixer", event)}
        onClick={(event) => event.stopPropagation()}
      />
      <div className="strip-mixer">
        <div className="strip-buttons" aria-label={`${channel.name} mute and solo`}>
          {hasPhantomPower && (
            <button
              className={`btn-toggle phantom-power${channel.phantomPower ? " on" : ""}`}
              aria-pressed={channel.phantomPower}
              aria-label={`${channel.name} 48V phantom power ${channel.phantomPower ? "on" : "off"}`}
              onClick={(e) => {
                e.stopPropagation();
                onToggle(channel.id, "phantomPower");
              }}
            >
              48V
            </button>
          )}
          {channel.type === "stereo" && (
            <button
              className={`btn-toggle stereo-mode-switch${channel.dualMono ? " on" : ""}`}
              aria-pressed={channel.dualMono}
              aria-label={`${channel.name} ${channel.dualMono ? "dual mono" : "stereo"} mode`}
              onClick={(e) => {
                e.stopPropagation();
                onDualMonoToggle(channel.id, !channel.dualMono);
              }}
            >
              {channel.dualMono ? "Dual" : "ST"}
            </button>
          )}
          <button
            className={`btn-toggle${channel.muted ? " on mute" : ""}`}
            aria-pressed={channel.muted}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(channel.id, "muted");
            }}
          >
            M
          </button>
          <button
            className={`btn-toggle${channel.solo ? " on solo" : ""}`}
            aria-pressed={channel.solo}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(channel.id, "solo");
            }}
          >
            S
          </button>
          <button
            className={`btn-toggle fx-send${channel.fxSend > 0 ? " on" : ""}`}
            aria-pressed={channel.fxSend > 0}
            aria-label={`${channel.name} FX 1 send ${channel.fxSend > 0 ? "on" : "off"}`}
            onClick={(e) => {
              e.stopPropagation();
              onNumber(channel.id, "fxSend", channel.fxSend > 0 ? 0 : 0.75);
            }}
          >
            FX1
          </button>
          <button
            className={`btn-toggle fx-send${channel.fx2Send > 0 ? " on" : ""}`}
            aria-pressed={channel.fx2Send > 0}
            aria-label={`${channel.name} FX 2 send ${channel.fx2Send > 0 ? "on" : "off"}`}
            onClick={(e) => {
              e.stopPropagation();
              onNumber(channel.id, "fx2Send", channel.fx2Send > 0 ? 0 : 0.75);
            }}
          >
            FX2
          </button>
        </div>
        <div className="strip-body">
          <Meter level={level} />
          <div className={`strip-fader-bank strip-fader-count-${faders.length}`} onClick={(event) => event.stopPropagation()}>
            {faders.map(({ title, label, field, value, min, max, formatValue }) => (
              <div key={field} className="strip-fader-slot">
                <span className="strip-fader-title">{title}</span>
                <Fader
                  label={label}
                  orientation="vertical"
                  value={value}
                  min={min}
                  max={max}
                  hideLabel
                  formatValue={formatValue}
                  onChange={(v) => onNumber(channel.id, field, v)}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div
        className="strip-section-resize-handle"
        role="separator"
        aria-label="Resize fader and Balance sections"
        aria-orientation="horizontal"
        onPointerDown={(event) => onStripSectionResize("mixer-balance", event)}
        onClick={(event) => event.stopPropagation()}
      />
      <div className={`strip-balance${isDualMono ? " strip-balance-hidden" : ""}`} onClick={(event) => event.stopPropagation()}>
        {isDualMono ? (
          <span>Dual mono</span>
        ) : (
          <>
            <span>L</span>
            <Fader
              label="Balance"
              value={channel.pan}
              min={-1}
              max={1}
              hideLabel
              formatValue={() => ""}
              onChange={(v) => onNumber(channel.id, "pan", v)}
            />
            <span>R</span>
          </>
        )}
      </div>
    </section>
  );
}
