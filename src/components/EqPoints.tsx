import { useRef } from "react";
import type { KeyboardEvent, PointerEvent, RefObject } from "react";
import { eqResponseDb } from "../state/eqResponse";
import type { EqBand } from "../state/mixerTypes";

const MIN_HZ = 20;
const MAX_HZ = 20000;
type Values = Pick<EqBand, "frequency" | "gain">;

export type EqPointTarget = {
  id: string;
  name: string;
  eq: EqBand[];
};

type Props = {
  channel: EqPointTarget;
  plotRef: RefObject<HTMLDivElement>;
  sampleRate: number;
  enabled: boolean;
  onChange: (id: string, band: number, values: Values) => void;
  onApply: (id: string, band: number) => void;
};

export function EqPoints({ channel, plotRef, sampleRate, enabled, onChange, onApply }: Props) {
  const drag = useRef<{ pointerId: number; index: number; values: Values; moved: boolean } | null>(null);

  const pointPosition = (band: EqBand) => {
    const x = Math.log(band.frequency / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ) * 100;
    const response = eqResponseDb(channel.eq, band.frequency, sampleRate);
    const y = Math.max(4, Math.min(96, (30 - Math.max(-30, Math.min(30, response))) / 60 * 100));
    return { x, y };
  };

  const move = (event: PointerEvent<HTMLElement>) => {
    const active = drag.current;
    const rect = plotRef.current?.querySelector("canvas")?.getBoundingClientRect() ?? plotRef.current?.getBoundingClientRect();
    if (!enabled || !active || active.pointerId !== event.pointerId || !rect || rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const frequency = Math.round(MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, x));
    const otherBands = channel.eq.map((band, index) => index === active.index ? { ...band, gain: 0 } : band);
    const otherGain = eqResponseDb(otherBands, frequency, sampleRate);
    const band = channel.eq[active.index];
    const shelf = band.qCode === 0 && (active.index === 0 || active.index === 3);
    const gain = Math.round(Math.max(-15, Math.min(15, (30 - y * 60 - otherGain) * (shelf ? 2 : 1))) * 10) / 10;
    active.values = { frequency, gain };
    active.moved = true;
    onChange(channel.id, active.index, active.values);
  };

  const keyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const band = channel.eq[index];
    let { frequency, gain } = band;
    if (event.key === "ArrowLeft") frequency = Math.max(MIN_HZ, Math.round(frequency / Math.pow(2, 1 / 12)));
    else if (event.key === "ArrowRight") frequency = Math.min(MAX_HZ, Math.max(frequency + 1, Math.round(frequency * Math.pow(2, 1 / 12))));
    else if (event.key === "ArrowUp") gain = Math.min(15, Math.round((gain + 0.5) * 10) / 10);
    else if (event.key === "ArrowDown") gain = Math.max(-15, Math.round((gain - 0.5) * 10) / 10);
    else return;
    event.preventDefault();
    const values = { frequency, gain };
    onChange(channel.id, index, values);
    onApply(channel.id, index);
  };

  return (
    <>
      {channel.eq.map((band, index) => {
        const { x, y } = pointPosition(band);
        const description = `${channel.name} band ${index + 1}: ${band.frequency} Hz, ${band.gain.toFixed(1)} dB${band.confirmed ? "" : " (unverified)"}`;
        return (
          <button
            type="button" className={`eq-point${band.confirmed ? "" : " eq-point-unverified"}`} key={index}
            disabled={!enabled}
            style={{ left: `${x}%`, top: `${y}%` }}
            aria-label={description} title={`${description}. Drag or use arrow keys.`}
            onPointerDown={(event) => {
              if (!enabled || event.button !== 0) return;
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { pointerId: event.pointerId, index, values: { frequency: band.frequency, gain: band.gain }, moved: false };
            }}
            onPointerMove={move}
            onPointerUp={(event) => {
              const active = drag.current;
              if (!active || active.pointerId !== event.pointerId) return;
              drag.current = null;
              if (active.moved) onApply(channel.id, active.index);
            }}
            onPointerCancel={() => { drag.current = null; }}
            onKeyDown={(event) => keyDown(event, index)}
          >{index + 1}</button>
        );
      })}
    </>
  );
}
