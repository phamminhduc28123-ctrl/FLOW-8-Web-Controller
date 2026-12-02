import type { PointerEvent } from "react";
import type { ChannelControlLayer, ChannelNumericField, MixerState } from "../state/mixerTypes";
import { meterLevel } from "../state/meters";
import { ChannelStrip } from "./ChannelStrip";

type StripSection = "eq" | "lowCut" | "mixer" | "balance";
type StripSectionBoundary = "eq-lowCut" | "lowCut-mixer" | "mixer-balance";
type StripSectionSizes = Record<StripSection, number>;

type Props = {
  state: MixerState;
  meters: Uint8Array;
  controlLayer: ChannelControlLayer;
  stripSectionSizes: StripSectionSizes;
  onStripSectionResize: (boundary: StripSectionBoundary, event: PointerEvent<HTMLDivElement>) => void;
  onSelect: (id: string) => void;
  onName: (id: string, name: string) => void;
  onColor: (id: string, color: string) => void;
  onHeaderImage: (id: string, image: string | null) => void;
  onNumber: (id: string, field: ChannelNumericField, value: number) => void;
  onLowCutToggle: (id: string, on: boolean) => void;
  onDualMonoToggle: (id: string, on: boolean) => void;
  onToggle: (id: string, field: "muted" | "solo" | "phantomPower") => void;
};

export function MixerSurface({ state, meters, controlLayer, stripSectionSizes, onStripSectionResize, onSelect, onName, onColor, onHeaderImage, onNumber, onLowCutToggle, onDualMonoToggle, onToggle }: Props) {
  const anySolo = state.channels.some((c) => c.solo);
  return (
    <div className="surface">
      {state.channels.map((channel) => (
        <ChannelStrip
          key={channel.id}
          channel={channel}
          controlLayer={controlLayer}
          stripSectionSizes={stripSectionSizes}
          onStripSectionResize={onStripSectionResize}
          level={meterLevel(meters[channel.strip])}
          selected={state.selectedChannelId === channel.id}
          silencedBySolo={anySolo && !channel.solo}
          onSelect={onSelect}
          onName={onName}
          onColor={onColor}
          onHeaderImage={onHeaderImage}
          onNumber={onNumber}
          onLowCutToggle={onLowCutToggle}
          onDualMonoToggle={onDualMonoToggle}
          onToggle={onToggle}
        />
      ))}
    </div>
  );
}
