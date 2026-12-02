import { useEffect, useState } from "react";
import { charKey, type Flow8Client, type Flow8Snapshot } from "../bluetooth/flow8Client";
import { isValidHex } from "../bluetooth/hex";
import type { BluetoothLogEntry, DiscoveredCharacteristic } from "../bluetooth/types";

type Props = {
  client: Flow8Client;
  snapshot: Flow8Snapshot;
  open: boolean;
  onClose: () => void;
  optionalServicesText: string;
  onOptionalServicesChange: (text: string) => void;
};

type LogFilter = "all" | "in" | "read" | "out" | "error";

const FILTERS: { id: LogFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "in", label: "Notifications" },
  { id: "read", label: "Reads" },
  { id: "out", label: "Outgoing" },
  { id: "error", label: "Errors" },
];

function formatTime(ts: number): string {
  const d = new Date(ts);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

function formatLog(e: BluetoothLogEntry): string {
  const dir = e.direction.toUpperCase();
  const where = e.characteristicUuid
    ? ` service: ${e.serviceUuid} characteristic: ${e.characteristicUuid}`
    : "";
  return `[${formatTime(e.timestamp)}] ${dir}${where} ${e.hex ?? e.text}`;
}

function propList(c: DiscoveredCharacteristic): string {
  return (
    Object.entries(c.properties)
      .filter(([, on]) => on)
      .map(([name]) => name)
      .join(", ") || "none"
  );
}

export function BluetoothDebugPanel({
  client,
  snapshot,
  open,
  onClose,
  optionalServicesText,
  onOptionalServicesChange,
}: Props) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hex, setHex] = useState("");
  const [sequence, setSequence] = useState("37 01 38\n07 01 08");
  const [keepaliveOn, setKeepaliveOn] = useState(false);
  const [filter, setFilter] = useState<LogFilter>("all");

  const connected = snapshot.status === "connected" || snapshot.status === "pairing-required";
  const canDiscover = connected || snapshot.status === "no-services";
  const byService = new Map<string, DiscoveredCharacteristic[]>();
  for (const c of snapshot.characteristics) {
    byService.set(c.serviceUuid, [...(byService.get(c.serviceUuid) ?? []), c]);
  }
  const selected = snapshot.characteristics.find(
    (c) => charKey(c.serviceUuid, c.characteristicUuid) === selectedKey,
  );
  const firstWritable = snapshot.characteristics.find(
    (c) => c.properties.write || c.properties.writeWithoutResponse,
  );
  const writable = !!selected && (selected.properties.write || selected.properties.writeWithoutResponse);
  const hexValid = isValidHex(hex);
  const logs = snapshot.logs.filter((l) => filter === "all" || l.direction === filter);

  useEffect(() => {
    if (!selectedKey && firstWritable) {
      setSelectedKey(charKey(firstWritable.serviceUuid, firstWritable.characteristicUuid));
    }
  }, [firstWritable, selectedKey]);

  useEffect(() => {
    if (!connected) setKeepaliveOn(false);
  }, [connected]);

  if (!open) return null;

  const exportJson = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            deviceName: snapshot.deviceName,
            deviceId: snapshot.deviceId,
            status: snapshot.status,
            characteristics: snapshot.characteristics,
            subscribed: snapshot.subscribed,
            lastReads: snapshot.lastReads,
            logs: snapshot.logs,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "flow8-ble-discovery.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="panel debug" role="dialog" aria-modal="false" aria-label="Bluetooth debug protocol">
      <div className="debug-header">
        <h2>Bluetooth debug / protocol</h2>
        <button onClick={onClose}>Hide</button>
      </div>

      <div className="debug-grid">
        <div>
          <h3>Device</h3>
          <p>Name: {snapshot.deviceName ?? "—"}</p>
          <p>ID: {snapshot.deviceId ?? "—"}</p>
          <h3>Optional services (applied on next connect)</h3>
          <textarea
            rows={5}
            value={optionalServicesText}
            onChange={(e) => onOptionalServicesChange(e.target.value)}
            aria-label="Optional service UUIDs"
            spellCheck={false}
          />
          <p className="muted">One UUID or standard service name per line.</p>
          <div className="row">
            <button onClick={() => void client.discover()} disabled={!canDiscover}>
              Re-discover
            </button>
            <button onClick={() => void client.readAllReadable()} disabled={!canDiscover}>
              Read all
            </button>
            <button onClick={exportJson}>Export JSON</button>
            <button
              onClick={() => client.resetPairing()}
              title="Generates a new client ID on next handshake. Use PAIR APP on the mixer afterwards."
            >
              Reset client ID
            </button>
          </div>
        </div>

        <div className="debug-chars">
          <h3>Services &amp; characteristics</h3>
          {byService.size === 0 && <p className="muted">Nothing discovered yet.</p>}
          {[...byService.entries()].map(([service, chars]) => (
            <div key={service} className="service">
              <div className="service-uuid">Service {service}</div>
              {chars.map((c) => {
                const key = charKey(c.serviceUuid, c.characteristicUuid);
                const subscribed = snapshot.subscribed.includes(key);
                return (
                  <div
                    key={key}
                    className={`char${key === selectedKey ? " char-selected" : ""}`}
                    onClick={() => setSelectedKey(key)}
                  >
                    <div className="char-uuid">{c.characteristicUuid}</div>
                    <div className="muted">{propList(c)}</div>
                    {c.descriptors && c.descriptors.length > 0 && (
                      <div className="muted read-value">Descriptors: {c.descriptors.join(", ")}</div>
                    )}
                    {snapshot.lastReads[key] && (
                      <div className="muted read-value">Last read: {snapshot.lastReads[key]}</div>
                    )}
                    <div className="row">
                      {c.properties.read && (
                        <button onClick={() => void client.read(c.serviceUuid, c.characteristicUuid)}>
                          Read
                        </button>
                      )}
                      {snapshot.lastReads[key] && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setHex(snapshot.lastReads[key]);
                            if (firstWritable) {
                              setSelectedKey(charKey(firstWritable.serviceUuid, firstWritable.characteristicUuid));
                            }
                          }}
                        >
                          Use read as write
                        </button>
                      )}
                      {(c.properties.notify || c.properties.indicate) && (
                        <button
                          onClick={() =>
                            void (subscribed
                              ? client.unsubscribeNotifications(c.serviceUuid, c.characteristicUuid)
                              : client.subscribeNotifications(c.serviceUuid, c.characteristicUuid))
                          }
                        >
                          {subscribed ? "Unsubscribe" : "Subscribe"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}

          <h3>Raw write</h3>
          <p className="muted">
            {selected
              ? `Target: ${selected.characteristicUuid}${writable ? "" : " (not writable)"}`
              : "Select a writable characteristic above."}
          </p>
          <div className="row">
            <input
              type="text"
              placeholder="01 02 0A FF"
              value={hex}
              onChange={(e) => setHex(e.target.value)}
              disabled={!writable}
              aria-label="Raw hex payload"
              spellCheck={false}
            />
            <button
              disabled={!connected || !writable || !hexValid}
              onClick={() =>
                selected && void client.writeHex(selected.serviceUuid, selected.characteristicUuid, hex)
              }
            >
              Send
            </button>
            <button
              disabled={!connected || !writable || !hexValid}
              onClick={() => {
                if (!selected) return;
                if (keepaliveOn) {
                  client.stopWriteKeepalive();
                  setKeepaliveOn(false);
                } else {
                  client.startWriteKeepalive(selected.serviceUuid, selected.characteristicUuid, hex);
                  setKeepaliveOn(true);
                }
              }}
            >
              {keepaliveOn ? "Stop keepalive" : "Start write keepalive"}
            </button>
          </div>
          {hex.trim() !== "" && !hexValid && <p className="warning">Invalid hex payload.</p>}
          <h3>Write sequence</h3>
          <p className="muted">One hex payload per line. Sends to the selected writable characteristic.</p>
          <textarea
            rows={4}
            value={sequence}
            onChange={(e) => setSequence(e.target.value)}
            aria-label="Raw write sequence"
            spellCheck={false}
          />
          <div className="row">
            <button
              disabled={!connected || !writable || sequence.trim() === ""}
              onClick={() =>
                selected && void client.writeSequence(selected.serviceUuid, selected.characteristicUuid, sequence)
              }
            >
              Send sequence
            </button>
          </div>
        </div>
      </div>

      <div className="debug-log-header">
        <h3>Log</h3>
        {FILTERS.map((f) => (
          <button
            key={f.id}
            className={filter === f.id ? "active" : ""}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
        <button onClick={() => client.clearLogs()}>Clear</button>
      </div>
      <pre className="log">
        {logs.length === 0 ? "No entries." : logs.map((l) => `${formatLog(l)}\n`).join("")}
      </pre>
    </section>
  );
}
