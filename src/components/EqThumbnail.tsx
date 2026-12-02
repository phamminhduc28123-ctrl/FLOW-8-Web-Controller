import type { CSSProperties } from "react";
import type { EqBand, MixerChannel } from "../state/mixerTypes";
import { channelResponseDb, eqResponseDb } from "../state/eqResponse";

type Props = {
  channel?: MixerChannel;
  bands?: EqBand[];
};

const WIDTH = 120;
const HEIGHT = 72;
const MIN_HZ = 20;
const MAX_HZ = 20000;
const MIN_DB = -15;
const MAX_DB = 15;
const POINTS = 32;

const xForHz = (hz: number) => Math.log10(hz / MIN_HZ) / Math.log10(MAX_HZ / MIN_HZ) * WIDTH;
const yForDb = (db: number) => HEIGHT - ((Math.max(MIN_DB, Math.min(MAX_DB, db)) - MIN_DB) / (MAX_DB - MIN_DB)) * HEIGHT;

export function EqThumbnail(props: Props) {
  const channel = props.channel;
  const bands = channel?.eq ?? props.bands ?? [];
  const response = (hz: number) => channel ? channelResponseDb(channel, hz) : eqResponseDb(bands, hz);
  const path = Array.from({ length: POINTS }, (_, index) => {
    const t = index / (POINTS - 1);
    const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, t);
    const x = t * WIDTH;
    const y = yForDb(response(hz));
    return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");

  return (
    <div className="eq-thumbnail" aria-label="EQ thumbnail" style={{ "--eq-band-count": bands.length } as CSSProperties}>
      <div className="eq-thumbnail-plot" aria-hidden="true">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none">
          <line className="eq-thumbnail-zero" x1="0" y1={HEIGHT / 2} x2={WIDTH} y2={HEIGHT / 2} />
          <path className="eq-thumbnail-curve" d={path} />
          {channel?.lowCutOn && <line className="eq-thumbnail-lowcut" x1={xForHz(channel.lowCut)} y1="0" x2={xForHz(channel.lowCut)} y2={HEIGHT} />}
        </svg>
        {bands.map((band, index) => (
          <span
            key={index}
            className={`eq-thumbnail-point${band.dirty ? " dirty" : ""}`}
            style={{
              left: `${xForHz(band.frequency) / WIDTH * 100}%`,
              top: `${yForDb(response(band.frequency)) / HEIGHT * 100}%`,
            }}
          />
        ))}
      </div>
      <div className="eq-thumbnail-bands" aria-hidden="true">
        {bands.map((band, index) => (
          <span key={index}>{band.gain > 0 ? "+" : ""}{band.gain.toFixed(0)}</span>
        ))}
      </div>
    </div>
  );
}
