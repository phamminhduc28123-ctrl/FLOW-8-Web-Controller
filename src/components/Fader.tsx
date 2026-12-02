import type { CSSProperties } from "react";

type FaderProps = {
  label: string;
  value: number;
  onChange: (value: number) => void;
  orientation?: "vertical" | "horizontal";
  min?: number;
  max?: number;
  disabled?: boolean;
  hideLabel?: boolean;
  formatValue?: (value: number) => string;
  thumbValue?: (value: number) => string;
};

export function Fader({
  label,
  value,
  onChange,
  orientation = "horizontal",
  min = 0,
  max = 1,
  disabled = false,
  hideLabel = false,
  formatValue,
  thumbValue,
}: FaderProps) {
  const pct = max === min ? 0 : ((value - min) / (max - min)) * 100;
  const clampedPct = Math.max(0, Math.min(100, pct));

  return (
    <label
      className={`fader fader-${orientation}`}
      style={{
        "--fader-pct": `${clampedPct}%`,
        "--fader-thumb-offset": `${(0.5 - clampedPct / 100) * 24}px`,
      } as CSSProperties}
    >
      {!hideLabel && <span className="fader-label">{label}</span>}
      <input
        type="range"
        min={min}
        max={max}
        step={0.01}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {thumbValue && <span className="fader-thumb-value" aria-hidden="true">{thumbValue(value)}</span>}
      {!thumbValue && <span className="fader-value">{formatValue ? formatValue(value) : Math.round(value * 100)}</span>}
    </label>
  );
}
