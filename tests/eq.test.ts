import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { commandKey, encodeFlow8Command, FLOW8_COMMAND_CHARACTERISTIC, levelFromBle } from "../src/bluetooth/protocol";
import { Flow8Client, charKey } from "../src/bluetooth/flow8Client";
import { EqPoints } from "../src/components/EqPoints";
import { MixerSurface } from "../src/components/MixerSurface";
import { SpectrumAnalyzer } from "../src/components/SpectrumAnalyzer";
import { MasterSection } from "../src/components/MasterSection";
import { applyMixerUpdates, decodeInputState, decodeParameterFrame, decodeStateDump } from "../src/state/flow8Decode";
import { channelResponseDb, eqQ, eqResponseDb, lowCutResponseDb } from "../src/state/eqResponse";
import { spectrumBandDb, spectrumDisplayDb } from "../src/state/spectrum";
import { initialMixerState } from "../src/state/initialMixerState";
import { busBalanceCommand, busFxParametersCommand, busFxPresetCommand, busLimiterCommand, channelNumberCommand } from "../src/state/flow8Map";
import { gainPanFromDualMonoGains } from "../src/App";

test("EQ frames encode frequency, Q, gain, checksum and per-band queue keys", () => {
  const command = { type: "eq" as const, strip: 0, band: 1, frequency: 500, qCode: 6, gain: 0 };
  assert.deepEqual([...encodeFlow8Command(command)], [9, 1, 0, 1, 1, 244, 6, 127, 133]);
  assert.notEqual(commandKey(command), commandKey({ ...command, band: 2 }));
  const busCommand = { type: "busEq" as const, strip: initialMixerState.buses[0].strip, band: 8, frequency: 16000, qCode: 8, gain: 0 };
  assert.deepEqual([...encodeFlow8Command(busCommand)], [3, 1, 15, 8, 62, 128, 8, 127, 96]);
  assert.notEqual(commandKey(command), commandKey(busCommand));
  assert.deepEqual(decodeParameterFrame(encodeFlow8Command(command)), [
    { kind: "channelEq", strip: 0, band: 1, frequency: 500, qCode: 6, gain: 0 },
  ]);
  assert.deepEqual(decodeParameterFrame(encodeFlow8Command(busCommand)), [
    { kind: "busEq", strip: initialMixerState.buses[0].strip, band: 8, frequency: 16000, qCode: 8, gain: 0 },
  ]);
  assert.deepEqual(decodeParameterFrame(Uint8Array.from([9, 1, 0, 4, 1, 244, 6, 127, 0])), []);
  assert.deepEqual(decodeParameterFrame(Uint8Array.from([3, 1, 15, 9, 1, 244, 6, 127, 0])), []);
  assert.deepEqual(decodeParameterFrame(Uint8Array.from([9, 1, 0, 0, 1])), []);
});

test("input processing controls map to BLE values, sync echoes and exclude USB/BT faders", () => {
  const channel = initialMixerState.channels[0];
  const command = channelNumberCommand(channel, "compressor", 0.5);
  const lowCut = channelNumberCommand(channel, "lowCut", 100);
  assert.deepEqual(command, { type: "compressor", strip: channel.strip, value: 0.5 });
  assert.deepEqual(lowCut, { type: "lowCut", strip: channel.strip, frequency: 100, on: true });
  assert.deepEqual([...encodeFlow8Command(command)], [0x13, 0x01, channel.strip, 128, 0x94]);
  assert.deepEqual([...encodeFlow8Command(lowCut)], [0x04, 0x01, channel.strip, 0x01, 0x00, 0x64, 0x6a]);
  assert.deepEqual(decodeParameterFrame(encodeFlow8Command(command)), [
    { kind: "channelNumber", strip: channel.strip, field: "compressor", value: 128 / 255 },
  ]);
  assert.deepEqual(decodeParameterFrame(encodeFlow8Command(lowCut)), [
    { kind: "channelLowCut", strip: channel.strip, on: true, frequency: 100 },
  ]);
  assert.deepEqual(decodeParameterFrame(encodeFlow8Command({ ...lowCut, on: false })), [
    { kind: "channelLowCut", strip: channel.strip, on: false, frequency: 100 },
  ]);
  assert.deepEqual(decodeParameterFrame(Uint8Array.from([0x13, 0x01, channel.strip, 128, 0x94, 0])), []);
  assert.deepEqual(decodeParameterFrame(Uint8Array.from([0x04, 0x01, 0x06, 0x01, 0x00, 0x64, 0x70])), []);
  assert.equal(encodeFlow8Command({ ...command, value: 2 })[3], 255);
  assert.equal(encodeFlow8Command({ ...lowCut, frequency: 999 })[5], 0x58);
  assert.equal(initialMixerState.channels.every((item) => item.compressor === 0), true);
  assert.equal(initialMixerState.channels.every((item) => item.lowCutOn === false), true);
  assert.equal(initialMixerState.channels.every((item) => item.lowCut === 20), true);
  const markup = renderToStaticMarkup(createElement(MixerSurface, {
    state: initialMixerState,
    meters: new Uint8Array(16),
    controlLayer: "fader",
    stripSectionSizes: { eq: 0.85, lowCut: 0.32, mixer: 1.7, balance: 0.26 },
    onStripSectionResize: () => {},
    onSelect: () => {},
    onName: () => {},
    onColor: () => {},
    onHeaderImage: () => {},
    onNumber: () => {},
    onLowCutToggle: () => {},
    onDualMonoToggle: () => {},
    onToggle: () => {},
  }));
  assert.equal((markup.match(/aria-label="Comp"/g) ?? []).length, 6);
  assert.equal((markup.match(/aria-label="Low Cut"/g) ?? []).length, 6);
  assert.equal((markup.match(/stereo mode/g) ?? []).length, 2);
});

test("dual mono virtual gain controls render as split stereo trims", () => {
  const state = {
    ...initialMixerState,
    channels: initialMixerState.channels.map((channel) => channel.id === "ch56"
      ? { ...channel, dualMono: true, dualMonoLeftGain: 0.8, dualMonoRightGain: 0.4, gain: 0.8, pan: -0.5 }
      : channel),
  };
  const markup = renderToStaticMarkup(createElement(MixerSurface, {
    state,
    meters: new Uint8Array(16),
    controlLayer: "fader",
    stripSectionSizes: { eq: 0.85, lowCut: 0.32, mixer: 1.7, balance: 0.26 },
    onStripSectionResize: () => {},
    onSelect: () => {},
    onName: () => {},
    onColor: () => {},
    onHeaderImage: () => {},
    onNumber: () => {},
    onLowCutToggle: () => {},
    onDualMonoToggle: () => {},
    onToggle: () => {},
  }));
  assert.match(markup, /5 Gain/);
  assert.match(markup, /6 Gain/);
  assert.doesNotMatch(markup, /L Gain|R Gain/);
  assert.match(markup, /CH 5\/6 left virtual gain/);
  assert.match(markup, /CH 5\/6 right virtual gain/);
});

test("dual mono virtual gains map to real gain and balance", () => {
  assert.deepEqual(gainPanFromDualMonoGains(0.8, 0.4), { gain: 0.8, pan: -0.5 });
  assert.deepEqual(gainPanFromDualMonoGains(0.25, 0.5), { gain: 0.5, pan: 0.5 });
  assert.deepEqual(gainPanFromDualMonoGains(0, 0), { gain: 0, pan: 0 });
});

test("bus balance and limiter controls encode to FLOW 8 BLE frames and sync echoes", () => {
  const bus = initialMixerState.buses[0];
  const balance = busBalanceCommand(bus, 0);
  const limiter = busLimiterCommand(bus, 0.5);
  assert.deepEqual(balance, { type: "pan", strip: bus.strip, value: 0 });
  assert.deepEqual(limiter, { type: "limiter", strip: bus.strip, value: 0.5 });
  assert.deepEqual([...encodeFlow8Command(balance)], [0x00, 0x01, bus.strip, 127, 143]);
  assert.deepEqual([...encodeFlow8Command(limiter)], [0x14, 0x01, bus.strip, 127, 163]);
  assert.deepEqual(decodeParameterFrame(encodeFlow8Command(balance)), [
    { kind: "busNumber", strip: bus.strip, field: "balance", value: 0 },
  ]);
  assert.deepEqual(decodeParameterFrame(encodeFlow8Command(limiter)), [
    { kind: "busNumber", strip: bus.strip, field: "limiter", value: 128 / 255 },
  ]);
  const state = applyMixerUpdates(initialMixerState, decodeParameterFrame(encodeFlow8Command(limiter)), () => false);
  assert.equal(state.buses[0].limiter, 128 / 255);
});

test("FX presets and parameters encode, decode and render dynamic controls", () => {
  const fx1 = initialMixerState.buses.find((bus) => bus.id === "fx1")!;
  const fx2 = initialMixerState.buses.find((bus) => bus.id === "fx2")!;
  assert.deepEqual([...encodeFlow8Command(busFxPresetCommand(fx1, 0))], [0x31, 0x01, 0x0c, 0x00, 0x3e]);
  assert.deepEqual([...encodeFlow8Command(busFxPresetCommand(fx2, 0))], [0x31, 0x01, 0x0d, 0x00, 0x3f]);

  const fxParams = { ...fx1, fxParam1: 50, fxParam2: 1 as const, fxParam3: 25, fxRouteFlags: 3 };
  assert.deepEqual([...encodeFlow8Command(busFxParametersCommand(fxParams))], [0x11, 0x01, 0x0c, 0x32, 0x01, 0x19, 0x03, 0x6d]);
  assert.deepEqual(decodeParameterFrame(encodeFlow8Command(busFxPresetCommand(fx1, 4))), [
    { kind: "busFxPreset", strip: fx1.strip, preset: 4 },
  ]);
  assert.deepEqual(decodeParameterFrame(encodeFlow8Command(busFxParametersCommand(fxParams))), [
    { kind: "busFxParameters", strip: fx1.strip, param1: 50, param2: 1, param3: 25, routeFlags: 3 },
  ]);
  const state = applyMixerUpdates(initialMixerState, [
    ...decodeParameterFrame(encodeFlow8Command(busFxPresetCommand(fx2, 12))),
    ...decodeParameterFrame(encodeFlow8Command({ type: "fxParameters", strip: fx2.strip, param1: 66, param2: 1, param3: 12, routeFlags: 5 })),
  ], () => false);
  const synced = state.buses.find((bus) => bus.id === "fx2")!;
  assert.equal(synced.fxPreset, 12);
  assert.equal(synced.fxParam1, 66);
  assert.equal(synced.fxParam2, 1);
  assert.equal(synced.fxParam3, 12);
  assert.equal(synced.fxRouteFlags, 5);

  const markup = renderToStaticMarkup(createElement(MasterSection, {
    buses: state.buses,
    meters: new Uint8Array(16),
    controlLayer: "fx2Send",
    onLevel: () => {},
    onEqSelect: () => {},
    onControl: () => {},
    onFxPreset: () => {},
    onFxParam: () => {},
    onFxRouteFlags: () => {},
    onMute: () => {},
  }));
  assert.match(markup, /FLANGER/);
  assert.match(markup, /Mod Speed/);
  assert.match(markup, /Mono/);
  assert.match(markup, /Stereo/);
});

function stateDump(labelLengths: number[]) {
  const shift = labelLengths.reduce((a, b) => a + b, 0) - 4;
  const dump = new Uint8Array(0x17d + shift);
  let offset = 0;
  for (let strip = 0; strip < 7; strip++) {
    dump[offset] = strip;
    dump[offset + 23] = strip;
    dump[offset + 26] = labelLengths[strip];
    for (let band = 0; band < 4; band++) {
      const frequency = 300 + strip * 100 + band * 1000;
      dump[offset + 7 + band] = band === 0 ? 254 : 127;
      dump[offset + 11 + band * 2] = frequency >> 8;
      dump[offset + 12 + band * 2] = frequency & 255;
      dump[offset + 19 + band] = strip + band + 1;
    }
    offset += 27 + labelLengths[strip];
  }
  dump[0xc6 + shift] = 191;
  return dump;
}

test("dump syncs complete EQ with variable labels and preserves dirty or recently edited bands", () => {
  const dump = stateDump([1, 0, 3, 5, 2, 0, 7]);
  const updates = decodeStateDump(dump);
  const state = applyMixerUpdates(initialMixerState, updates, () => false);
  assert.equal(state.channels[0].eq[0].gain, 15);
  assert.equal(state.channels[0].eq[0].frequency, 300);
  assert.equal(state.channels[0].eq[0].qCode, 1);
  assert.equal(state.channels[0].eq[0].confirmed, true);
  assert.equal(state.channels[6].eq[3].frequency, 3900);
  assert.equal(state.channels[6].eq[3].qCode, 10);
  assert.equal(state.channels[0].fader, levelFromBle(191));
  const channel = state.channels[0];
  const dirty = { ...state, channels: [{ ...channel, eq: channel.eq.map((b, i) => i ? b : { ...b, gain: -3, dirty: true }) }, ...state.channels.slice(1)] };
  assert.equal(applyMixerUpdates(dirty, updates, () => false).channels[0].eq[0].gain, -3);
  assert.equal(applyMixerUpdates(initialMixerState, updates, (_kind, strip, field) => strip === 0 && field === "eq:0").channels[0].eq[0].confirmed, false);
  const live = decodeParameterFrame(encodeFlow8Command({ type: "eq", strip: 1, band: 2, frequency: 3500, qCode: 12, gain: 0 }));
  const synced = applyMixerUpdates(state, live, () => false).channels[1].eq[2];
  assert.equal(synced.frequency, 3500);
  assert.equal(synced.qCode, 12);
  assert.equal(synced.confirmed, true);
});

test("rejects malformed or truncated input records rather than applying misaligned state", () => {
  const dump = stateDump([0, 0, 0, 0, 0, 0, 4]);
  assert.ok(decodeStateDump(dump).length > 0);
  assert.deepEqual(decodeStateDump(dump.slice(0, -1)), []);
  const badId = dump.slice();
  badId[27] = 9;
  assert.deepEqual(decodeStateDump(badId), []);
  const badLength = dump.slice();
  badLength[26] = 21;
  assert.deepEqual(decodeStateDump(badLength), []);
});

test("individual input-state notifications synchronize the mixer's EQ and reject malformed records", () => {
  const record = stateDump([0, 0, 0, 0, 0, 0, 4]).slice(27, 54);
  const state = applyMixerUpdates(initialMixerState, decodeInputState(record), () => false);
  assert.equal(state.channels[1].eq[2].frequency, 2400);
  assert.equal(state.channels[1].eq[2].qCode, 4);
  assert.equal(state.channels[1].eq[2].confirmed, true);
  assert.deepEqual(decodeInputState(record.slice(0, -1)), []);
  const bad = record.slice();
  bad[26] = 3;
  assert.deepEqual(decodeInputState(bad), []);
});

test("individual and full mixer states reassemble independently and accept unfragmented messages", () => {
  const client = new Flow8Client();
  const received: number[] = [];
  client.onMixerUpdates((updates) => {
    received.push(updates.filter((update) => update.kind === "channelEq").length);
  });
  const send = (data: number[]) => {
    const checksum = data.reduce((sum, byte) => (sum + byte) & 255, 0);
    Reflect.get(client, "dispatchMixerMessage").call(client, Uint8Array.from([...data, checksum]));
  };
  const dump = stateDump([0, 0, 0, 0, 0, 0, 4]);
  const input = [...dump.slice(27, 54)];
  const state = [...dump];
  send([0x38, 2, 1, 0, ...state.slice(0, 180)]);
  send([0x17, 2, 1, 0, ...input.slice(0, 12)]);
  send([0x38, 2, 1, 1, ...state.slice(180)]);
  send([0x17, 2, 1, 1, ...input.slice(12)]);
  send([0x17, 1, ...input]);
  assert.deepEqual(received, [28, 4, 4]);
});

test("conflicting or corrupt channel-state fragments are not applied", () => {
  const client = new Flow8Client();
  const received: number[] = [];
  client.onMixerUpdates((updates) => received.push(updates.length));
  const dispatch = (bytes: number[]) => Reflect.get(client, "dispatchMixerMessage").call(client, Uint8Array.from(bytes));
  const send = (data: number[]) => dispatch([...data, data.reduce((sum, byte) => (sum + byte) & 255, 0)]);
  const input = [...stateDump([0, 0, 0, 0, 0, 0, 4]).slice(0, 27)];
  send([0x17, 2, 1, 0, ...input.slice(0, 12)]);
  const bad = input.slice(0, 12);
  bad[1] = 1;
  send([0x17, 2, 1, 0, ...bad]);
  send([0x17, 2, 1, 1, ...input.slice(12)]);
  assert.equal(received.length, 0);
  dispatch([0x17, 1, ...input, 0]);
  assert.equal(received.length, 0);
  send([0x17, 2, 1, 0, ...input.slice(0, 12)]);
  assert.equal(received.length, 1);
});

test("EQ writes report transport failures and allow a later successful write", async () => {
  const client = new Flow8Client();
  const command = { type: "eq" as const, strip: 0, band: 0, frequency: 100, qCode: 0, gain: 0 };
  await assert.rejects(client.sendEqCommand(command), /not connected/);
  const serviceUuid = "service";
  Object.assign(client, {
    snapshot: { ...client.getSnapshot(), status: "connected", characteristics: [{ serviceUuid, characteristicUuid: FLOW8_COMMAND_CHARACTERISTIC }] },
    server: { connected: true },
    chars: new Map([[charKey(serviceUuid, FLOW8_COMMAND_CHARACTERISTIC), {
      properties: { write: true },
      writeValueWithResponse: async () => { throw new Error("transport failed"); },
    }]]),
  });
  await assert.rejects(client.sendEqCommand(command), /transport failed/);
  Object.assign(client, { chars: new Map([[charKey(serviceUuid, FLOW8_COMMAND_CHARACTERISTIC), {
    properties: { write: true }, writeValueWithResponse: async () => {},
  }]]) });
  await client.sendEqCommand(command);
});

test("EQ points remain visible and editable when readback is unavailable", () => {
  const channel = initialMixerState.channels[0];
  const bus = initialMixerState.buses[0];
  const render = (enabled: boolean, confirmed: boolean) => renderToStaticMarkup(createElement(EqPoints, {
    channel: { ...channel, eq: channel.eq.map((band) => ({ ...band, confirmed })) },
    plotRef: createRef<HTMLDivElement>(),
    sampleRate: 48000,
    enabled,
    onChange: () => {},
    onApply: () => {},
  }));
  assert.equal((render(false, true).match(/disabled=""/g) ?? []).length, 4);
  assert.equal((render(true, false).match(/disabled=""/g) ?? []).length, 0);
  assert.equal((render(true, false).match(/eq-point-unverified/g) ?? []).length, 4);
  assert.equal((render(true, true).match(/disabled=""/g) ?? []).length, 0);
  assert.doesNotMatch(render(true, true), /eq-point-unverified/);
  const busMarkup = renderToStaticMarkup(createElement(EqPoints, {
    channel: { ...bus, eq: bus.eq.map((band) => ({ ...band, confirmed: false })) },
    plotRef: createRef<HTMLDivElement>(),
    sampleRate: 48000,
    enabled: true,
    onChange: () => {},
    onApply: () => {},
  }));
  assert.equal((busMarkup.match(/eq-point eq-point-unverified/g) ?? []).length, 9);
  assert.match(busMarkup, /Main band 9/);
});

test("analyzer displays unverified EQ points and explains readback limitations", () => {
  const markup = renderToStaticMarkup(createElement(SpectrumAnalyzer, {
    soloedChannels: [],
    target: initialMixerState.channels[0],
    connected: true,
    liveSync: false,
    eqError: null,
    onEqChange: () => {},
    onEqApply: () => {},
    onEqReset: () => {},
  }));
  assert.equal((markup.match(/class="eq-point eq-point-unverified"/g) ?? []).length, 4);
  assert.equal((markup.match(/<canvas/g) ?? []).length, 1);
  assert.match(markup, /Reset EQ/);
  assert.match(markup, /last-known or default frequency and Q/);
  const busMarkup = renderToStaticMarkup(createElement(SpectrumAnalyzer, {
    soloedChannels: [],
    target: initialMixerState.buses[0],
    connected: true,
    liveSync: false,
    eqError: null,
    onEqChange: () => {},
    onEqApply: () => {},
    onEqReset: () => {},
  }));
  assert.equal((busMarkup.match(/class="eq-point eq-point-unverified"/g) ?? []).length, 9);
});

test("EQ response is flat at zero and represents boosts and cuts", () => {
  const bands = initialMixerState.channels[0].eq;
  for (const hz of [20, 100, 500, 2000, 12000, 20000]) assert.ok(Math.abs(eqResponseDb(bands, hz)) < 1e-8);
  const boosted = bands.map((b, i) => i === 1 ? { ...b, gain: 9 } : b);
  assert.ok(Math.abs(eqResponseDb(boosted, 500) - 9) < 0.001);
  const shelf = bands.map((b, i) => i === 0 ? { ...b, gain: -12 } : b);
  assert.ok(eqResponseDb(shelf, 20) < -11);
  assert.ok(Math.abs(eqResponseDb(shelf, 10000)) < 0.01);
});

test("low cut uses the FLOW high-pass model and combines with EQ in dB", () => {
  assert.equal(lowCutResponseDb(false, 100, 100), 0);
  assert.ok(Math.abs(lowCutResponseDb(true, 100, 100) + 3.0103) < 0.01);
  assert.ok(Math.abs(lowCutResponseDb(true, 100, 75) + 6.18) < 0.05);
  assert.ok(Math.abs(lowCutResponseDb(true, 100, 10000)) < 0.001);
  const channel = { ...initialMixerState.channels[0], lowCutOn: true, lowCut: 100 };
  assert.ok(Math.abs(channelResponseDb(channel, 100) + 3.0103) < 0.01);
  const boosted = { ...channel, eq: channel.eq.map((band, index) => index === 0 ? { ...band, gain: 6 } : band) };
  assert.ok(channelResponseDb(boosted, 100) > channelResponseDb(channel, 100));
});

test("EQ visualization uses the requested sample rate and the mixer Q code mapping", () => {
  const bands = initialMixerState.channels[0].eq.map((band, index) => index === 1 ? { ...band, frequency: 1000, gain: 12 } : band);
  assert.equal(eqQ(0), 0.3);
  assert.equal(eqQ(6), 0.8);
  assert.equal(eqQ(102), 11);
  assert.ok(Math.abs(eqResponseDb(bands, 1000, 44100) - 12) < 0.001);
  assert.ok(Number.isFinite(eqResponseDb(bands, 20000, 32000)));
});

test("spectrum interpolates between FFT bins without a hard cutoff at -89 dB", () => {
  const data = Float32Array.from([-100, -90, -80, -100]);
  assert.equal(spectrumBandDb(data, 125, 125, 8000, -120), -98.75);
  assert.equal(spectrumBandDb(data, 1000, 1000, 8000, -120), -90);
  assert.equal(spectrumBandDb(data, 1100, 1100, 8000, -120), -89);
  assert.equal(spectrumBandDb(data, 1200, 1200, 8000, -120), -88);
  assert.equal(spectrumBandDb(data, 500, 2500, 8000, -120), -80);
});

test("spectrum handles silence and frequencies outside the available range", () => {
  const data = Float32Array.from([-Infinity, -80, -Infinity, -Infinity]);
  assert.equal(spectrumBandDb(data, 0, 0, 8000, -120), -Infinity);
  assert.equal(spectrumBandDb(data, 500, 500, 8000, -120), -100);
  assert.equal(spectrumBandDb(data, 3000, 3500, 8000, -120), -Infinity);
  assert.equal(spectrumBandDb(data, 4000, 5000, 8000, -120), -Infinity);
});

test("spectrum display gain and EQ apply continuously, without inventing sound in silence", () => {
  assert.equal(spectrumDisplayDb(-90, 45, 0, -90, 0), -45);
  assert.equal(spectrumDisplayDb(-89, 45, 0, -90, 0), -44);
  assert.equal(spectrumDisplayDb(-100, 45, 12, -90, 0), -43);
  assert.equal(spectrumDisplayDb(-Infinity, 45, 12, -90, 0), -90);
});
