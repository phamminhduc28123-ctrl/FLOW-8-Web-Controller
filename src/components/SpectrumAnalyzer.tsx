import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { channelResponseDb, eqResponseDb } from "../state/eqResponse";
import { spectrumBandDb, spectrumDisplayDb } from "../state/spectrum";
import type { EqBand, MixerChannel } from "../state/mixerTypes";
import { EqPoints, type EqPointTarget } from "./EqPoints";

type Source = {
  context: AudioContext;
  stream: MediaStream;
  analyser: AnalyserNode;
};

const MIN_HZ = 20;
const MAX_HZ = 20_000;
const MIN_DB = -90;
const MAX_DB = 0;
const DISPLAY_GAIN_DB = 45;
const INTERPOLATION_FLOOR_DB = -195;
const GRID_HZ = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
const GRID_DB = [-80, -60, -40, -20];
const RETRY_MS = 3000;
const PRE_EQ_LINE = "rgba(61, 165, 255, 0.5)";

function alphaColor(color: string, alpha: number): string {
  if (color.startsWith("hsl(") && color.endsWith(")")) return color.replace("hsl(", "hsla(").replace(")", ` / ${alpha})`);
  const hex = color.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const value = Number.parseInt(hex[1], 16);
    return `rgb(${value >> 16} ${(value >> 8) & 255} ${value & 255} / ${alpha})`;
  }
  return color;
}

function formatHz(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : String(hz);
}

/**
 * Always-on spectrum of the main mix. The FLOW 8 sends its main mix to the computer over USB, so this reads the
 * FLOW 8 USB audio input (never any other input such as the computer microphone) and reconnects automatically.
 */
type Props = {
  soloedChannels: string[];
  target: EqPointTarget | null;
  eqError: string | null;
  onEqChange: (id: string, band: number, values: Pick<EqBand, "frequency" | "gain">) => void;
  onEqApply: (id: string, band: number) => void;
  onEqReset: (id: string) => void;
};

function isMixerChannel(target: EqPointTarget | null): target is MixerChannel {
  return !!target && "lowCutOn" in target;
}

function targetResponseDb(target: EqPointTarget | null, hz: number, sampleRate: number): number {
  if (!target) return 0;
  return isMixerChannel(target) ? channelResponseDb(target, hz, sampleRate) : eqResponseDb(target.eq, hz, sampleRate);
}

function targetEqColor(target: EqPointTarget | null): string | undefined {
  if (isMixerChannel(target)) return target.color;
  if (target?.id === "mon1") return "var(--monitor-1-color)";
  if (target?.id === "mon2") return "var(--monitor-2-color)";
  return undefined;
}

function targetCanvasColor(target: EqPointTarget | null, element: HTMLElement): string {
  if (isMixerChannel(target)) return target.color;
  const style = getComputedStyle(element);
  const variable = target?.id === "mon1" ? "--monitor-1-color" : target?.id === "mon2" ? "--monitor-2-color" : "--accent";
  return style.getPropertyValue(variable).trim() || style.getPropertyValue("--accent").trim() || "hsl(42 100% 50%)";
}

export function SpectrumAnalyzer({ soloedChannels, target, eqError, onEqChange, onEqApply, onEqReset }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<Source | null>(null);
  const targetRef = useRef(target);
  targetRef.current = target;
  const [error, setError] = useState<string | null>(null);
  const [needsClick, setNeedsClick] = useState(false);
  const [recordingMode, setRecordingMode] = useState(false);
  const [sampleRate, setSampleRate] = useState(48000);

  const supported = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  const panelStyle = {
    "--eq-color": targetEqColor(target),
  } as CSSProperties;
  const titleTargetName = recordingMode ? "CH 1/2 inputs (not the main mix)" : (target?.name ?? "Main mix");

  useEffect(() => {
    if (!supported) return;
    let disposed = false;
    let starting = false;
    let retryTimer = 0;

    const release = () => {
      const src = sourceRef.current;
      sourceRef.current = null;
      if (!src) return;
      src.stream.getTracks().forEach((t) => t.stop());
      void src.context.close();
    };

    const findFlow8 = async (): Promise<{ device: MediaDeviceInfo | undefined; labelsHidden: boolean }> => {
      const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
      return {
        device: inputs.find((d) => /flow\s*8/i.test(d.label)),
        labelsHidden: inputs.length > 0 && inputs.every((d) => !d.label),
      };
    };

    const scheduleRetry = () => {
      window.clearTimeout(retryTimer);
      if (!disposed) retryTimer = window.setTimeout(() => void start(), RETRY_MS);
    };

    const start = async () => {
      if (disposed || starting || sourceRef.current) return;
      starting = true;
      try {
        let { device, labelsHidden } = await findFlow8();
        if (!device && labelsHidden) {
          // Chrome hides device names until audio permission is granted; the probe stream is closed immediately.
          const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
          probe.getTracks().forEach((t) => t.stop());
          ({ device } = await findFlow8());
        }
        if (!device) {
          setError(null);
          scheduleRetry();
          return;
        }
        // Processing is disabled so the analyzer sees the mixer's raw signal.
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { exact: device.deviceId },
            channelCount: { ideal: 2 },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
        if (disposed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const context = new AudioContext();
        const makeAnalyser = () => {
          const node = context.createAnalyser();
          node.fftSize = 16384;
          node.smoothingTimeConstant = 0.5;
          node.minDecibels = MIN_DB;
          node.maxDecibels = MAX_DB;
          return node;
        };
        const analyser = makeAnalyser();
        const input = context.createMediaStreamSource(stream);
        input.connect(analyser);
        sourceRef.current = { context, stream, analyser };
        setSampleRate(context.sampleRate);

        const syncContext = () => setNeedsClick(context.state === "suspended");
        context.addEventListener("statechange", syncContext);
        void context.resume().then(syncContext, syncContext);

        stream.getAudioTracks()[0].addEventListener("ended", () => {
          if (sourceRef.current?.stream !== stream) return;
          release();
          scheduleRetry();
        });
        setError(null);
        // The FLOW 8 names its USB audio device after the USB-MODE setting, e.g. "FLOW 8 (Recording)".
        setRecordingMode(/recording/i.test(device.label));
      } catch (err) {
        const denied = err instanceof DOMException && err.name === "NotAllowedError";
        setError(
          denied
            ? "Microphone/audio-input permission was denied. Allow it for this page to see the FLOW 8 USB audio (it is not used for the computer microphone)."
            : err instanceof Error
              ? err.message
              : String(err),
        );
        if (!denied) scheduleRetry();
      } finally {
        starting = false;
      }
    };

    const onDeviceChange = () => {
      void start();
    };
    // Browsers keep an AudioContext suspended until the page gets a user gesture.
    const onGesture = () => void sourceRef.current?.context.resume();
    navigator.mediaDevices.addEventListener("devicechange", onDeviceChange);
    window.addEventListener("pointerdown", onGesture);
    window.addEventListener("keydown", onGesture);
    void start();

    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      navigator.mediaDevices.removeEventListener("devicechange", onDeviceChange);
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
      release();
    };
  }, [supported]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let data: Float32Array<ArrayBuffer> | null = null;
    let eqPathCache: { key: string; path: Path2D } | null = null;

    const drawPlot = (currentCanvas: HTMLCanvasElement) => {
      const dpr = window.devicePixelRatio || 1;
      const w = currentCanvas.clientWidth;
      const h = currentCanvas.clientHeight;
      if (w <= 0 || h <= 0) return;
      if (currentCanvas.width !== Math.round(w * dpr) || currentCanvas.height !== Math.round(h * dpr)) {
        currentCanvas.width = Math.round(w * dpr);
        currentCanvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#111316";
      ctx.fillRect(0, 0, w, h);
      const currentTarget = targetRef.current;
      const postEqLine = targetCanvasColor(currentTarget, currentCanvas);
      const postEqGuide = alphaColor(postEqLine, 0.4);

      const xOf = (hz: number) => (Math.log(hz / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ)) * w;
      const yOf = (db: number) => ((MAX_DB - db) / (MAX_DB - MIN_DB)) * h;

      ctx.font = "10px system-ui, sans-serif";
      ctx.strokeStyle = "#2a3038";
      ctx.fillStyle = "#8b95a1";
      ctx.lineWidth = 1;
      for (const hz of GRID_HZ) {
        const x = Math.round(xOf(hz)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
        ctx.fillText(formatHz(hz), x + 3, h - 4);
      }
      for (const db of GRID_DB) {
        const y = Math.round(yOf(db)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
        ctx.fillText(`${db} dB`, 4, y - 3);
      }

      const src = sourceRef.current;
      const bands = currentTarget?.eq;
      if (src) {
        const analyser = src.analyser;
        const bins = analyser.frequencyBinCount;
        if (!data || data.length !== bins) data = new Float32Array(bins);
        const columns = Math.ceil(w);
        analyser.getFloatFrequencyData(data);

        const hzOfX = (x: number) => MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, x / w);
        const values = new Float32Array(columns);
        const rawValues = new Float32Array(columns);
        for (let x = 0; x < columns; x++) {
          const max = spectrumBandDb(data, hzOfX(x), hzOfX(x + 1), src.context.sampleRate, INTERPOLATION_FLOOR_DB);
          rawValues[x] = max;
          values[x] = spectrumDisplayDb(max, DISPLAY_GAIN_DB, 0, MIN_DB, MAX_DB);
        }

        ctx.strokeStyle = PRE_EQ_LINE;
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let x = 0; x < columns; x++) {
          const y = yOf(values[x]);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        if (bands) {
          ctx.strokeStyle = postEqLine;
          ctx.lineWidth = 2.5;
          ctx.setLineDash(bands.every((band) => band.confirmed) ? [] : [6, 4]);
          ctx.beginPath();
          for (let x = 0; x < columns; x++) {
            const level = spectrumDisplayDb(rawValues[x], DISPLAY_GAIN_DB, targetResponseDb(currentTarget, hzOfX(x), src.context.sampleRate), MIN_DB, MAX_DB);
            if (x === 0) ctx.moveTo(x, yOf(level));
            else ctx.lineTo(x, yOf(level));
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      if (bands) {
        const eqY = (db: number) => h / 2 - Math.max(-30, Math.min(30, db)) * h / 60;
        const eqSampleRate = src?.context.sampleRate ?? 48000;
        const lowCutKey = isMixerChannel(currentTarget) ? `${currentTarget.lowCutOn ? 1 : 0}:${currentTarget.lowCut}` : "bus";
        const eqKey = `${currentCanvas.width}:${currentCanvas.height}:${eqSampleRate}:${lowCutKey}:${bands.map((band) => `${band.frequency},${band.gain},${band.qCode}`).join(";")}`;
        if (!eqPathCache || eqPathCache.key !== eqKey) {
          const samples = Math.max(1, currentCanvas.width);
          const path = new Path2D();
          for (let i = 0; i <= samples; i++) {
            const x = (i / samples) * w;
            const frequency = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, x / w);
            const y = eqY(targetResponseDb(currentTarget, frequency, eqSampleRate));
            if (i === 0) path.moveTo(x, y);
            else path.lineTo(x, y);
          }
          eqPathCache = { key: eqKey, path };
        }
        ctx.strokeStyle = postEqGuide;
        ctx.beginPath();
        ctx.moveTo(0, eqY(0));
        ctx.lineTo(w, eqY(0));
        ctx.stroke();
        ctx.strokeStyle = postEqLine;
        ctx.lineWidth = 2;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.setLineDash(bands.every((band) => band.confirmed) ? [] : [6, 4]);
        ctx.stroke(eqPathCache.path);
        ctx.setLineDash([]);
        ctx.lineJoin = "miter";
        ctx.lineCap = "butt";
        ctx.fillStyle = postEqLine;
        ctx.textAlign = "right";
        ctx.fillText("EQ +30 dB", w - 4, 12);
        ctx.fillText("EQ 0 dB", w - 4, eqY(0) - 4);
        ctx.fillText("EQ -30 dB", w - 4, h - 4);
        ctx.textAlign = "left";
      }
    };
    const draw = () => {
      raf = requestAnimationFrame(draw);
      drawPlot(canvas);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <section className="panel spectrum-panel" style={panelStyle}>
      <div className="spectrum-header">
        <h2>Spectrum analyzer: <span className="spectrum-title-target">{titleTargetName}</span>
          {soloedChannels.length > 0 && ` (solo: ${soloedChannels.join(", ")})`}</h2>
        <button disabled={!target} onClick={() => {
          if (!target) return;
          onEqReset(target.id);
        }}>Reset EQ</button>
      </div>
      {recordingMode && (
        <p className="warning">
          The mixer is in USB-MODE "Recording": it sends 10 channels over USB, and browsers can only read the first two
          (CH 1 and CH 2), so the main mix cannot be analyzed. On the mixer press MENU, select USB-MODE, then choose
          STREAMING; the analyzer reconnects by itself and shows the main mix.
        </p>
      )}
      {!supported && <p className="warning">Web Audio input is not available in this browser.</p>}
      {error && <p className="warning">{error}</p>}
      {needsClick && <p className="warning">Click anywhere on the page to activate audio analysis.</p>}
      {eqError && <p className="warning" role="alert">{eqError}</p>}
      <div className="spectrum-plot" ref={plotRef}>
        <canvas ref={canvasRef} className="spectrum-canvas" aria-label="USB input spectrum and EQ response" />
        {target && <EqPoints key={target.id} channel={target} plotRef={plotRef} sampleRate={sampleRate} enabled={true} onChange={onEqChange} onApply={onEqApply} />}
      </div>
    </section>
  );
}
