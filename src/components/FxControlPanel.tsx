import { useRef } from "react";
import type { MixerBus } from "../state/mixerTypes";
import { FX_PRESETS, fxPresetDefinition, type FxBusId } from "../state/fxPresets";

type Props = {
  bus: MixerBus;
  fxTempoBpm: number;
  onPreset: (preset: number) => void;
  onParam: (field: "fxParam1" | "fxParam2" | "fxParam3", value: number) => void;
  onTempo: (bpm: number) => void;
};

type RouteProps = {
  bus: MixerBus;
  onRouteFlags: (flags: number) => void;
};

const ROUTES = [
  { bit: 1, label: "Main" },
  { bit: 2, label: "Mon 1" },
  { bit: 4, label: "Mon 2" },
];

const isFxBusId = (id: string): id is FxBusId => id === "fx1" || id === "fx2";

const clampBpm = (bpm: number) => Math.min(300, Math.max(20, Math.round(bpm)));

export function FxRoutePanel({ bus, onRouteFlags }: RouteProps) {
  if (!isFxBusId(bus.id)) return null;

  return (
    <div className="fx-route-panel" aria-label={`${bus.name} effect routing`}>
      <div className="fx-routes fx1-routes">
        {ROUTES.map((route) => {
          const active = (bus.fxRouteFlags & route.bit) !== 0;
          return (
            <button
              key={route.bit}
              type="button"
              className={active ? "active" : ""}
              aria-pressed={active}
              onClick={() => onRouteFlags(active ? bus.fxRouteFlags & ~route.bit : bus.fxRouteFlags | route.bit)}
            >
              {route.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function FxControlPanel({ bus, fxTempoBpm, onPreset, onParam, onTempo }: Props) {
  const tapTimes = useRef<number[]>([]);
  if (!isFxBusId(bus.id)) return null;
  const presets = FX_PRESETS[bus.id];
  const preset = fxPresetDefinition(bus.id, bus.fxPreset) ?? presets[0];
  const variant = preset.parameter2Values[bus.fxParam2];

  const tapTempo = () => {
    const now = Date.now();
    const previous = tapTimes.current[tapTimes.current.length - 1];
    tapTimes.current = previous && now - previous <= 2000 ? [...tapTimes.current, now].slice(-5) : [now];
    if (tapTimes.current.length < 2) return;

    const intervals = tapTimes.current.slice(1).map((time, index) => time - tapTimes.current[index]);
    const averageInterval = intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length;
    if (averageInterval > 0) onTempo(clampBpm(60000 / averageInterval));
  };

  if (bus.id === "fx1") {
    const nextVariantIndex = bus.fxParam2 === 0 ? 1 : 0;
    const nextVariant = preset.parameter2Values[nextVariantIndex];

    return (
      <div className="fx-panel fx-panel-fx1" aria-label={`${bus.name} effect controls`}>
        <label className="fx-field fx-preset-field fx1-preset-field">
          <select
            value={bus.fxPreset}
            aria-label={`${bus.name} effect preset`}
            onChange={(event) => onPreset(Number(event.target.value))}
          >
            {presets.map((item, index) => (
              <option key={item.name} value={index}>{index + 1}. {item.name}</option>
            ))}
          </select>
        </label>

        <div className="fx1-control-pair">
          <label className="fx-field fx1-param-row">
            <span>{preset.parameter1Label}</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={bus.fxParam1}
              aria-label={`${bus.name} ${preset.parameter1Label}`}
              onChange={(event) => onParam("fxParam1", Number(event.target.value))}
            />
            <strong>{bus.fxParam1}%</strong>
          </label>

          <button
            type="button"
            className="fx1-switch"
            aria-label={`${bus.name} switch: ${variant}. Switch to ${nextVariant}`}
            aria-pressed={bus.fxParam2 === 1}
            onClick={() => onParam("fxParam2", nextVariantIndex)}
          >
            {preset.parameter2Values.map((label, index) => (
              <span key={label} className={bus.fxParam2 === index ? "active" : ""}>
                {label}
              </span>
            ))}
          </button>
        </div>

      </div>
    );
  }

  if (bus.id === "fx2") {
    const nextVariantIndex = bus.fxParam2 === 0 ? 1 : 0;
    const nextVariant = preset.parameter2Values[nextVariantIndex];

    return (
      <div className="fx-panel fx-panel-fx1 fx-panel-fx2" aria-label={`${bus.name} effect controls`}>
        <label className="fx-field fx-preset-field fx1-preset-field">
          <select
            value={bus.fxPreset}
            aria-label={`${bus.name} effect preset`}
            onChange={(event) => onPreset(Number(event.target.value))}
          >
            {presets.map((item, index) => (
              <option key={item.name} value={index}>{index + 1}. {item.name}</option>
            ))}
          </select>
        </label>

        <div className="fx1-control-pair fx2-control-pair">
          <label className="fx-field fx1-param-row">
            <span>{preset.parameter1Label}</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={bus.fxParam1}
              aria-label={`${bus.name} ${preset.parameter1Label}`}
              onChange={(event) => onParam("fxParam1", Number(event.target.value))}
            />
            <strong>{bus.fxParam1}%</strong>
          </label>

          <button
            type="button"
            className="fx1-switch"
            aria-label={`${bus.name} switch: ${variant}. Switch to ${nextVariant}`}
            aria-pressed={bus.fxParam2 === 1}
            onClick={() => onParam("fxParam2", nextVariantIndex)}
          >
            {preset.parameter2Values.map((label, index) => (
              <span key={label} className={bus.fxParam2 === index ? "active" : ""}>
                {label}
              </span>
            ))}
          </button>
        </div>

        {preset.tempoEnabled && (
          <div
            className="fx2-tempo-row"
            role="button"
            tabIndex={0}
            aria-label={`${bus.name} tap tempo, ${fxTempoBpm} BPM`}
            onClick={tapTempo}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                tapTempo();
              }
            }}
          >
            <span className="fx2-tap-label">Tap</span>
            <label className="fx2-bpm-field">
              <span>BPM</span>
              <input
                type="number"
                min={20}
                max={300}
                step={1}
                value={fxTempoBpm}
                aria-label={`${bus.name} BPM`}
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => event.stopPropagation()}
                onChange={(event) => onTempo(clampBpm(Number(event.target.value)))}
              />
            </label>
          </div>
        )}

      </div>
    );
  }

  return null;
}
