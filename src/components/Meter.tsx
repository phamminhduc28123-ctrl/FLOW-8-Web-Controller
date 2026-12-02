import { useEffect, useRef } from "react";

type MeterProps = {
  /** 0 (silence) to 1 (clipping). */
  level: number;
  label?: string;
};

// The mixer reports a level only a few times per second. The bar jumps up immediately and falls smoothly,
// like a hardware meter, so it keeps moving between reports.
const ATTACK_PER_S = 40;
const RELEASE_PER_S = 2.5;
const GRID_STEPS = 32;

export function Meter({ level, label = "Level meter" }: MeterProps) {
  const fillRef = useRef<HTMLDivElement>(null);
  const target = useRef(0);
  target.current = Math.max(0, Math.min(1, level));

  useEffect(() => {
    let shown = 0;
    let last = performance.now();
    let raf = requestAnimationFrame(function frame(now) {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const rate = target.current > shown ? ATTACK_PER_S : RELEASE_PER_S;
      shown += (target.current - shown) * Math.min(1, rate * dt);
      const stepped = Math.ceil(shown * GRID_STEPS) / GRID_STEPS;
      const visible = shown > 0 ? Math.max(stepped, 1 / GRID_STEPS) : 0;
      if (fillRef.current) fillRef.current.style.clipPath = `inset(${100 - visible * 100}% 0 0 0)`;
      raf = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const pct = Math.round(target.current * 100);
  return (
    <div className="meter" title={label} aria-label={label} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div ref={fillRef} className="meter-fill" />
    </div>
  );
}
