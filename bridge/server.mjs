// Local BLE bridge for the FLOW 8 Web Controller.
// Chrome on macOS cannot subscribe to the FLOW 8's notifications, so this process talks to the
// mixer through CoreBluetooth and relays raw frames to the web app over a local WebSocket:
//   app -> bridge : binary message = bytes to write (with response) to the command characteristic
//   bridge -> app : binary message = bytes notified by the mixer; text message = JSON status
import noble from "@stoprocent/noble";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.FLOW8_BRIDGE_PORT ?? 8765);
const SERVICE = "14839ad48d7e415c9a42167340cf2339";
const COMMAND = "0034594aa8e74b1aa6b1cd5243059a57";
const SCAN_TIMEOUT_MS = 20_000;

const wss = new WebSocketServer({
  host: "127.0.0.1",
  port: PORT,
  // Only pages served from this machine may drive the mixer.
  verifyClient: ({ origin }) => !origin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin),
});

let active = null; // { ws, peripheral, characteristic }
let scanStopped = Promise.resolve();
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);
const status = (ws, state, extra = {}) => {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "status", state, ...extra }));
};

const isFlow8 = (p) => {
  const name = p.advertisement?.localName ?? "";
  const services = (p.advertisement?.serviceUuids ?? []).map((u) => u.replace(/-/g, "").toLowerCase());
  return name.toUpperCase().startsWith("FLOW 8") || services.includes(SERVICE);
};

async function waitPoweredOn(signal) {
  if (signal.aborted) throw new Error("Connection cancelled.");
  if (noble.state === "poweredOn") return;
  await new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(t);
      noble.removeListener("stateChange", onState);
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => { cleanup(); reject(new Error("Connection cancelled.")); };
    const onState = (s) => {
      if (s === "poweredOn") {
        cleanup();
        resolve();
      }
    };
    const t = setTimeout(() => { cleanup(); reject(new Error(`Bluetooth is ${noble.state}`)); }, 8000);
    noble.on("stateChange", onState);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function findMixer(ws, signal) {
  await waitPoweredOn(signal);
  await scanStopped;
  if (signal.aborted) throw new Error("Connection cancelled.");
  return new Promise((resolve, reject) => {
    let finished = false;
    let scanStart = Promise.resolve();
    const done = (fn, v) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      noble.removeListener("discover", onDiscover);
      signal.removeEventListener("abort", onAbort);
      scanStopped = scanStart.catch(() => undefined).then(() => noble.stopScanningAsync()).catch((err) => log("Scan stop failed:", err.message));
      fn(v);
    };
    const onAbort = () => done(reject, new Error("Connection cancelled."));
    const onDiscover = (p) => {
      if (isFlow8(p)) done(resolve, p);
    };
    const timer = setTimeout(
      () => done(reject, new Error("FLOW 8 not found. Is it on, in range and not connected to another app or browser tab?")),
      SCAN_TIMEOUT_MS,
    );
    noble.on("discover", onDiscover);
    signal.addEventListener("abort", onAbort, { once: true });
    status(ws, "scanning");
    try {
      scanStart = noble.startScanningAsync([], false);
      scanStart.catch((e) => done(reject, e));
    } catch (err) {
      done(reject, err);
    }
  });
}

async function openSession(ws) {
  const session = { ws, peripheral: null, characteristic: null, connectPromise: null, closed: false, abort: new AbortController() };
  active = session;
  try {
    const peripheral = await findMixer(ws, session.abort.signal);
    if (session.closed) return;
    session.peripheral = peripheral;
    log("Found", peripheral.advertisement.localName ?? peripheral.id);
    status(ws, "connecting", { name: peripheral.advertisement.localName ?? "FLOW 8" });
    peripheral.once("disconnect", () => {
      log("Mixer disconnected");
      if (!session.closed) {
        status(ws, "disconnected");
        ws.close();
      }
    });
    session.connectPromise = peripheral.connectAsync();
    await session.connectPromise;
    if (session.closed) return;
    const { characteristics } = await peripheral.discoverAllServicesAndCharacteristicsAsync();
    if (session.closed) return;
    const characteristic = characteristics.find((c) => c.uuid === COMMAND);
    if (!characteristic) throw new Error("FLOW 8 command characteristic not found.");
    session.characteristic = characteristic;
    characteristic.on("data", (data) => {
      if (ws.readyState === ws.OPEN) ws.send(data, { binary: true });
    });
    try {
      await characteristic.subscribeAsync();
    } catch (err) {
      // The FLOW 8 reports a missing CCCD here, yet notifications still start flowing.
      log("Subscribe reported:", err.message, "(continuing)");
    }
    if (session.closed) return;
    log("Subscribed to notifications");
    status(ws, "ready", { name: peripheral.advertisement.localName ?? "FLOW 8", id: peripheral.id });
  } catch (err) {
    if (session.closed) return;
    log("Error:", err.message);
    status(ws, "error", { message: err.message });
    closeSession(session);
    ws.close();
  }
}

function closeSession(session) {
  if (session.closed) return;
  session.closed = true;
  session.abort.abort();
  session.characteristic?.removeAllListeners("data");
  void (async () => {
    if (session.connectPromise) {
      try {
        await session.connectPromise;
      } catch (err) {
        log("Cancelled connection ended:", err.message);
      }
    }
    if (session.peripheral && session.peripheral.state !== "disconnected") {
      try {
        await session.peripheral.disconnectAsync();
      } catch (err) {
        log("Disconnect failed:", err.message);
      }
    }
    if (active === session) active = null;
  })();
}

wss.on("connection", (ws) => {
  if (active) {
    status(ws, "error", { message: "Another app tab is already using the bridge." });
    ws.close();
    return;
  }
  log("App connected");
  void openSession(ws);
  const current = active;
  // Writes arrive as [id, ...frame]; they are executed one at a time and acknowledged with the same id.
  let writes = Promise.resolve();
  ws.on("message", (data, isBinary) => {
    if (!isBinary) return;
    const message = Buffer.from(data);
    const id = message[0];
    const frame = message.subarray(1);
    writes = writes.then(async () => {
      let error;
      try {
        if (!current?.characteristic) throw new Error("Not connected to the mixer yet.");
        await current.characteristic.writeAsync(frame, false);
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "ack", ack: id, ...(error ? { message: error } : {}) }));
    });
  });
  ws.on("close", () => {
    log("App disconnected");
    if (current) closeSession(current);
  });
});

wss.on("listening", () => log(`FLOW 8 BLE bridge listening on ws://127.0.0.1:${PORT}`));
process.on("SIGINT", () => {
  if (active) closeSession(active);
  setTimeout(() => process.exit(0), 300);
});
