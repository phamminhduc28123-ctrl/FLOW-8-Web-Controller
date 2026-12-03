import type { CSSProperties } from "react";
import type { ChannelControlLayer, MixerBus } from "../state/mixerTypes";
import { EqThumbnail } from "./EqThumbnail";
import { Fader } from "./Fader";
import { busMeterByte, meterLevel } from "../state/meters";
import { Meter } from "./Meter";
import { FxControlPanel, FxRoutePanel } from "./FxControlPanel";

type Props = {
  buses: MixerBus[];
  meters: Uint8Array;
  controlLayer: ChannelControlLayer;
  fxTempoBpm: number;
  onLevel: (id: string, value: number) => void;
  onEqSelect: (id: string) => void;
  onControl: (id: string, field: "balance" | "limiter", value: number) => void;
  onFxPreset: (id: string, preset: number) => void;
  onFxParam: (id: string, field: "fxParam1" | "fxParam2" | "fxParam3", value: number) => void;
  onFxTempo: (bpm: number) => void;
  onFxRouteFlags: (id: string, flags: number) => void;
  onMute: (id: string) => void;
};

const BUS_BY_LAYER: Partial<Record<ChannelControlLayer, string>> = {
  fader: "main",
  gain: "main",
  fxSend: "fx1",
  fx2Send: "fx2",
  monitorSend: "mon1",
  monitor2Send: "mon2",
};

const LAYER_COLORS: Record<ChannelControlLayer, string> = {
  fader: "var(--accent)",
  gain: "var(--accent)",
  fxSend: "#7666d4",
  fx2Send: "#7666d4",
  monitorSend: "var(--monitor-1-color)",
  monitor2Send: "var(--monitor-2-color)",
};

const formatBalance = (value: number) => {
  const percent = Math.round(Math.abs(value) * 100);
  if (percent === 0) return "C";
  return `${value < 0 ? "L" : "R"}${percent}`;
};

export function MasterSection({ buses, meters, controlLayer, fxTempoBpm, onLevel, onEqSelect, onControl, onFxPreset, onFxParam, onFxTempo, onFxRouteFlags, onMute }: Props) {
  const selectedBusId = BUS_BY_LAYER[controlLayer];
  const selectedBus = buses.find((bus) => bus.id === selectedBusId);
  const selectedIsFx = selectedBus?.id === "fx1" || selectedBus?.id === "fx2";

  return (
    <section className="panel master-panel">
      <div className="master-grid">
        {selectedBus && (
          <div className="master-item" style={{ "--channel-color": LAYER_COLORS[controlLayer] } as CSSProperties}>
            <div className="strip-accent" />
            <h3>{selectedBus.name}</h3>
            <div className="master-item-body">
              <div className="master-meter-rail">
                <Meter level={meterLevel(busMeterByte(selectedBus.strip, meters))} />
              </div>
              <div className={`master-main-controls${selectedIsFx ? " fx-master-controls" : ""}`}>
                {!selectedIsFx && (
                  <button
                    type="button"
                    className="clip-stack master-eq-stack master-eq-button"
                    onClick={() => onEqSelect(selectedBus.id)}
                    aria-label={`Select ${selectedBus.name} 9 band EQ`}
                  >
                    <EqThumbnail bands={selectedBus.eq} />
                  </button>
                )}
                {selectedIsFx && (
                  <FxControlPanel
                    bus={selectedBus}
                    fxTempoBpm={fxTempoBpm}
                    onPreset={(preset) => onFxPreset(selectedBus.id, preset)}
                    onParam={(field, value) => onFxParam(selectedBus.id, field, value)}
                    onTempo={onFxTempo}
                  />
                )}
                {selectedIsFx && (
                  <FxRoutePanel
                    bus={selectedBus}
                    onRouteFlags={(flags) => onFxRouteFlags(selectedBus.id, flags)}
                  />
                )}
                <div className="master-faders">
                  <Fader
                    label="Level"
                    orientation="vertical"
                    value={selectedBus.fader}
                    onChange={(v) => onLevel(selectedBus.id, v)}
                  />
                  <Fader
                    label="Limiter"
                    orientation="vertical"
                    value={selectedBus.limiter}
                    onChange={(v) => onControl(selectedBus.id, "limiter", v)}
                  />
                </div>
                <div className="master-controls" aria-label={`${selectedBus.name} master controls`}>
                  <div className="master-balance">
                    <span>L</span>
                    <Fader
                      label={`${selectedBus.name} balance`}
                      value={selectedBus.balance}
                      min={-1}
                      max={1}
                      hideLabel
                      formatValue={formatBalance}
                      onChange={(v) => onControl(selectedBus.id, "balance", v)}
                    />
                    <span>R</span>
                  </div>
                </div>
                {selectedBus.hasMute && (
                  <button
                    className={`btn-toggle${selectedBus.muted ? " on mute" : ""}`}
                    aria-pressed={selectedBus.muted}
                    onClick={() => onMute(selectedBus.id)}
                  >
                    M
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        <div className="master-item scenes">
          <h3>Scenes</h3>
          <p className="muted">Current scene: —</p>
          <select disabled aria-label="Scene list">
            <option>No scenes (not implemented)</option>
          </select>
          <div className="strip-buttons">
            <button disabled>Load scene</button>
            <button disabled>Save scene</button>
          </div>
        </div>
      </div>
    </section>
  );
}
