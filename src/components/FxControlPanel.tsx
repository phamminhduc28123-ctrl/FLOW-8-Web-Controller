import type { MixerBus } from "../state/mixerTypes";
import { FX_PRESETS, fxPresetDefinition, type FxBusId } from "../state/fxPresets";

type Props = {
  bus: MixerBus;
  onPreset: (preset: number) => void;
  onParam: (field: "fxParam1" | "fxParam2" | "fxParam3", value: number) => void;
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

const CATEGORY_COPY = {
  reverb: {
    title: "Space",
    description: "Room shape and tail controls for ambience and reverb programs.",
  },
  delay: {
    title: "Delay",
    description: "Repeat amount and tone controls. Tempo sync is planned after BLE tempo verification.",
  },
  echo: {
    title: "Echo",
    description: "Filtered repeat controls with character or stereo-width variants.",
  },
  modulation: {
    title: "Modulation",
    description: "Movement and stereo character controls for flanger and chorus programs.",
  },
} as const;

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

export function FxControlPanel({ bus, onPreset, onParam }: Props) {
  if (!isFxBusId(bus.id)) return null;
  const presets = FX_PRESETS[bus.id];
  const preset = fxPresetDefinition(bus.id, bus.fxPreset) ?? presets[0];
  const variant = preset.parameter2Values[bus.fxParam2];
  const category = CATEGORY_COPY[preset.category];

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

  return (
    <div className={`fx-panel fx-panel-${preset.category}`} aria-label={`${bus.name} effect controls`}>
      <label className="fx-field fx-preset-field">
        <span>Effect</span>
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

      <div className="fx-mode-card">
        <strong>{category.title}</strong>
        <p>{category.description}</p>
      </div>

      {preset.category === "reverb" && (
        <div className="fx-layout fx-layout-reverb">
          <label className="fx-field fx-primary-param">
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
          <div className="fx-field fx-variant-field">
            <span>{preset.parameter2Label}</span>
            <div className="fx-variant-toggle" role="group" aria-label={`${bus.name} ${preset.parameter2Label}`}>
              {preset.parameter2Values.map((label, index) => (
                <button key={label} type="button" className={bus.fxParam2 === index ? "active" : ""} aria-pressed={bus.fxParam2 === index} onClick={() => onParam("fxParam2", index)}>
                  {label}
                </button>
              ))}
            </div>
            <strong>{variant}</strong>
          </div>
        </div>
      )}

      {(preset.category === "delay" || preset.category === "echo") && (
        <div className="fx-layout fx-layout-repeat">
          <div className="fx-repeat-topline">
            <label className="fx-field">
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
            <div className="fx-tempo-placeholder" aria-disabled="true">Tempo pending</div>
          </div>
          <div className="fx-field fx-variant-field">
            <span>{preset.parameter2Label}</span>
            <div className="fx-variant-toggle" role="group" aria-label={`${bus.name} ${preset.parameter2Label}`}>
              {preset.parameter2Values.map((label, index) => (
                <button key={label} type="button" className={bus.fxParam2 === index ? "active" : ""} aria-pressed={bus.fxParam2 === index} onClick={() => onParam("fxParam2", index)}>
                  {label}
                </button>
              ))}
            </div>
            <strong>{variant}</strong>
          </div>
        </div>
      )}

      {preset.category === "modulation" && (
        <div className="fx-layout fx-layout-modulation">
          <label className="fx-field fx-primary-param">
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
          <div className="fx-field fx-variant-field">
            <span>{preset.parameter2Label}</span>
            <div className="fx-variant-toggle fx-wide-toggle" role="group" aria-label={`${bus.name} ${preset.parameter2Label}`}>
              {preset.parameter2Values.map((label, index) => (
                <button key={label} type="button" className={bus.fxParam2 === index ? "active" : ""} aria-pressed={bus.fxParam2 === index} onClick={() => onParam("fxParam2", index)}>
                  {label}
                </button>
              ))}
            </div>
            <strong>{variant}</strong>
          </div>
        </div>
      )}

      <label className="fx-field">
        <span>{preset.parameter3Label}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={bus.fxParam3}
          aria-label={`${bus.name} ${preset.parameter3Label}`}
          onChange={(event) => onParam("fxParam3", Number(event.target.value))}
        />
        <strong>{bus.fxParam3}%</strong>
      </label>
      <p className="fx-note">Advanced parameter is protocol-confirmed; its audible meaning is still unverified.</p>

      {bus.id === "fx2" && (
        <p className="fx-note">
          Tempo/tap applies to FX 2 delay and echo presets. It is left disabled until the BLE tempo byte order is verified.
        </p>
      )}
    </div>
  );
}
