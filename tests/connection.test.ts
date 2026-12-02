import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Flow8Client, FLOW8_CONTROL_SERVICE } from "../src/bluetooth/flow8Client";
import { TopBar } from "../src/components/TopBar";

function installGlobals(t: import("node:test").TestContext, values: Record<string, unknown>) {
  for (const [key, value] of Object.entries(values)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
}

test("browser connection opens the picker immediately without contacting the bridge", async (t) => {
  let pickerCalls = 0;
  let socketCalls = 0;
  let options: RequestDeviceOptions | undefined;
  installGlobals(t, {
    window: globalThis,
    navigator: { bluetooth: { requestDevice: (request: RequestDeviceOptions) => {
      pickerCalls++;
      options = request;
      return Promise.reject(new DOMException("Cancelled", "NotFoundError"));
    } } },
    WebSocket: class { constructor() { socketCalls++; } },
  });
  const client = new Flow8Client();
  const pending = client.connect([FLOW8_CONTROL_SERVICE]);
  assert.equal(pickerCalls, 1);
  assert.equal(socketCalls, 0);
  assert.deepEqual(options?.filters, [{ namePrefix: "FLOW 8" }, { services: [FLOW8_CONTROL_SERVICE] }]);
  await pending;
  assert.equal(client.getSnapshot().status, "disconnected");
  assert.equal(client.getSnapshot().connectionError, null);
});

test("bridge failures are visible and do not open a browser picker; retry and cancellation work", async (t) => {
  let pickerCalls = 0;
  const sockets: FakeSocket[] = [];
  class FakeSocket {
    static CLOSED = 3;
    readyState = 0;
    binaryType = "";
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    constructor() { sockets.push(this); }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  installGlobals(t, {
    window: globalThis,
    navigator: { bluetooth: { requestDevice: () => { pickerCalls++; } } },
    WebSocket: FakeSocket,
  });
  const client = new Flow8Client();
  const failed = client.connectViaBridge();
  sockets[0].onerror?.();
  await failed;
  assert.equal(client.getSnapshot().status, "error");
  assert.match(client.getSnapshot().connectionError ?? "", /bridge unavailable/i);
  assert.equal(pickerCalls, 0);
  const retry = client.connectViaBridge();
  sockets[1].readyState = 1;
  sockets[1].onopen?.();
  await retry;
  sockets[1].onmessage?.({ data: JSON.stringify({ type: "status", state: "scanning" }) });
  assert.equal(client.getSnapshot().status, "requesting");
  client.disconnect();
  sockets[1].onmessage?.({ data: JSON.stringify({ type: "status", state: "ready" }) });
  assert.equal(client.getSnapshot().status, "disconnected");
  assert.equal(sockets[1].readyState, 3);
});

test("cancelling an in-flight browser connection waits for it to close before retry", async (t) => {
  let resolveGatt: ((server: object) => void) | undefined;
  let disconnects = 0;
  installGlobals(t, {
    window: globalThis,
    navigator: { bluetooth: { requestDevice: async () => ({
      name: "FLOW 8 LE", id: "mixer", addEventListener: () => {},
      gatt: { connect: () => new Promise((resolve) => { resolveGatt = resolve; }) },
    }) } },
  });
  const client = new Flow8Client();
  const pending = client.connect([]);
  await Promise.resolve();
  client.disconnect();
  assert.equal(client.getSnapshot().status, "cancelling");
  await client.connect([]);
  assert.equal(client.getSnapshot().status, "cancelling");
  resolveGatt?.({ connected: true, disconnect: () => { disconnects++; } });
  await pending;
  assert.equal(disconnects, 1);
  assert.equal(client.getSnapshot().status, "disconnected");
});

test("a late picker result cannot interfere with a newer attempt", async (t) => {
  let resolveFirst: ((device: object) => void) | undefined;
  let calls = 0;
  let staleConnects = 0;
  installGlobals(t, {
    window: globalThis,
    navigator: { bluetooth: { requestDevice: () => {
      calls++;
      return calls === 1
        ? new Promise((resolve) => { resolveFirst = resolve; })
        : Promise.reject(new DOMException("Cancelled", "NotFoundError"));
    } } },
  });
  const client = new Flow8Client();
  const first = client.connect([]);
  client.disconnect();
  await client.connect([]);
  resolveFirst?.({ gatt: { connect: () => { staleConnects++; } } });
  await first;
  assert.equal(calls, 2);
  assert.equal(staleConnects, 0);
  assert.equal(client.getSnapshot().status, "disconnected");
});

test("connection controls expose the bridge without Web Bluetooth and display errors", () => {
  const markup = renderToStaticMarkup(createElement(TopBar, {
    status: "unsupported",
    connectionError: "BLE bridge unavailable. Start it with npm run bridge, then retry.",
    bluetoothSupported: false,
    deviceName: null,
    debugOpen: false,
    liveSync: false,
    onConnect: () => {}, onConnectBridge: () => {}, onDisconnect: () => {},
    onRetryPairing: () => {}, onSync: () => {}, onToggleDebug: () => {},
  }));
  assert.match(markup, /<button disabled="">Connect Flow 8<\/button>/);
  assert.match(markup, /<button>Connect with BLE bridge<\/button>/);
  assert.match(markup, /role="alert">BLE bridge unavailable/);
});
