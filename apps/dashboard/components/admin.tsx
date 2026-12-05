"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { KeyRound, Plus, Smartphone } from "lucide-react";
import type { PairingOffer } from "@smartsms/contracts";
import {
  api,
  explain,
  stamp,
  useRead,
  deviceState,
  type Items,
  type Device,
  type KeyRow,
  type User,
} from "../lib/data";
import { Badge, Empty, Load, Modal, Notice, Pager } from "./common";
import { useSession } from "./shell";
export function Pair() {
  const [offer, set] = useState<PairingOffer | null>(null),
    [until, expires] = useState(0),
    [left, tick] = useState(0),
    [err, fail] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    if (!offer) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      tick(seconds);
      if (!seconds) set(null);
    }, 500);
    return () => clearInterval(timer);
  }, [offer, until]);
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const label = new FormData(e.currentTarget).get("label");
    wait(true);
    fail("");
    try {
      const o = await api<PairingOffer>("devices/pairing", "POST", { label });
      expires(Date.now() + o.expiresIn * 1000);
      tick(o.expiresIn);
      set(o);
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <h1>Pair a device</h1>
      <section className="panel formpanel">
        {offer ? (
          <>
            <h2>Scan with SmartSMS</h2>
            <img
              className="qr"
              src={
                "data:image/svg+xml;charset=utf-8," +
                encodeURIComponent(offer.qrSvg)
              }
              alt="One-time gateway pairing QR code"
            />
            <label>
              Manual pairing code
              <output className="secret">{offer.code}</output>
            </label>
            <p>
              Backend origin · <code>{JSON.parse(offer.qrPayload).origin}</code>
            </p>
            <p>
              Expires in {Math.floor(left / 60)}m {left % 60}s. Confirm the
              server address on your phone.
            </p>
            <Link href="/devices/" className="primary">
              Check device list
            </Link>
          </>
        ) : (
          <form onSubmit={create}>
            <h2>New gateway</h2>
            <p className="muted">
              Open the pairing screen on the Android device after generating its
              code.
            </p>
            {until > 0 && (
              <p>Pairing code expired. Generate another to continue.</p>
            )}
            <label>
              Device name
              <input
                name="label"
                placeholder="e.g. OPPO F25 Pro 5G"
                maxLength={80}
                required
              />
            </label>
            <button className="primary" disabled={busy}>
              Generate pairing code
            </button>
          </form>
        )}
        <Notice error={err} />
      </section>
    </>
  );
}
function DeviceDetails({
  id,
  close,
  changed,
}: {
  id: string;
  close: () => void;
  changed: () => void;
}) {
  const r = useRead<
    Device & {
      events: { kind: string; detail: string | null; created_at: number }[];
    }
  >("devices/" + id);
  const [err, fail] = useState(""),
    [busy, wait] = useState(false);
  async function update(method: string, priority?: number) {
    wait(true);
    fail("");
    try {
      await api(
        "devices/" + id,
        method,
        priority === undefined ? undefined : { priority },
      );
      changed();
      r.refresh();
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  const d = r.data;
  return (
    <Modal title="Device details" close={close}>
      <Load {...r} retry={r.refresh}>
        {d && (
          <>
            <h3>{d.name}</h3>
            <Badge value={deviceState(d)} />
            <dl>
              <dt>Device ID</dt>
              <dd>{d.id}</dd>
              <dt>Last heartbeat</dt>
              <dd>{stamp(d.last_seen)}</dd>
              <dt>Network</dt>
              <dd>{d.network ?? "Unknown"}</dd>
              <dt>SIM</dt>
              <dd>
                {d.sim_ready
                  ? "Ready"
                  : d.sim_ready === null
                    ? "Unknown"
                    : "Unavailable"}
              </dd>
              <dt>Completed attempts</dt>
              <dd>{d.completed_attempts}</dd>
            </dl>
            {!d.revoked_at && (
              <>
                <form
                  className="inline wrap"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void update(
                      "PATCH",
                      Number(new FormData(e.currentTarget).get("priority")),
                    );
                  }}
                >
                  <label>
                    Routing priority
                    <input
                      defaultValue={d.priority}
                      type="number"
                      name="priority"
                      min={0}
                      max={9}
                      required
                    />
                  </label>
                  <button disabled={busy}>Save priority</button>
                </form>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        "Revoke this device? Pair it again to restore access.",
                      )
                    )
                      void update("DELETE");
                  }}
                >
                  Revoke device
                </button>
              </>
            )}
            <h3>Recent device events</h3>
            {d.events.map((v, i) => (
              <p key={i}>
                {stamp(v.created_at)} · {v.kind} {v.detail}
              </p>
            ))}
          </>
        )}
      </Load>
      <Notice error={err} />
    </Modal>
  );
}
export function Devices() {
  const { interval } = useSession();
  const [offset, set] = useState(0),
    [id, select] = useState("");
  const r = useRead<Items<Device>>("devices?offset=" + offset, interval);
  return (
    <>
      <div className="title">
        <h1>Gateway devices</h1>
        <Link href="/pair/" className="primary">
          <Plus size={16} />
          Pair device
        </Link>
      </div>
      <section className="panel">
        <div className="row">
          <h2>Registered devices</h2>
          <button onClick={r.refresh}>Refresh</button>
        </div>
        <Load {...r} retry={r.refresh}>
          {r.data?.items.length ? (
            r.data.items.map((d) => (
              <div className="devrow wrap" key={d.id}>
                <span className="deviceicon">
                  <Smartphone />
                </span>
                <div>
                  <strong>{d.name}</strong>
                  <small>
                    {d.battery === null
                      ? "Battery unknown"
                      : d.battery + "% battery"}{" "}
                    · {d.network ?? "No network reported"}
                  </small>
                </div>
                <Badge value={deviceState(d)} />
                <button onClick={() => select(d.id)}>Details</button>
              </div>
            ))
          ) : (
            <Empty>No devices on this page.</Empty>
          )}
          <Pager offset={offset} set={set} count={r.data?.items.length ?? 0} />
        </Load>
      </section>
      {id && (
        <DeviceDetails id={id} close={() => select("")} changed={r.refresh} />
      )}
    </>
  );
}
export function Keys() {
  const [offset, set] = useState(0),
    [issued, issue] = useState(""),
    [err, fail] = useState(""),
    [busy, wait] = useState(false);
  const r = useRead<Items<KeyRow>>("api-keys?offset=" + offset);
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    wait(true);
    fail("");
    try {
      const k = await api<{ key: string }>("api-keys", "POST", {
        label: new FormData(form).get("label"),
      });
      issue(k.key);
      form.reset();
      set(0);
      r.refresh();
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  async function revoke(k: KeyRow) {
    if (
      !confirm(
        "Revoke API key " +
          k.label +
          "? Applications using it will lose access.",
      )
    )
      return;
    wait(true);
    fail("");
    try {
      await api("api-keys/" + k.id, "DELETE");
      r.refresh();
    } catch (e) {
      fail(explain(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <h1>API keys</h1>
      <section className="panel">
        <h2>Create an API key</h2>
        <form className="inline wrap" onSubmit={create}>
          <label>
            Key label
            <input
              name="label"
              maxLength={80}
              required
              placeholder="Integration name"
            />
          </label>
          <button className="primary" disabled={busy}>
            <KeyRound size={16} />
            Generate key
          </button>
        </form>
        <Notice error={err} />
      </section>
      <section className="panel">
        <h2>Access keys</h2>
        <Load {...r} retry={r.refresh}>
          {r.data?.items.length ? (
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Label</th>
                    <th>Prefix</th>
                    <th>Requests</th>
                    <th>Last used</th>
                    <th>Access</th>
                  </tr>
                </thead>
                <tbody>
                  {r.data.items.map((k) => (
                    <tr key={k.id}>
                      <td>{k.label}</td>
                      <td>
                        <code>{k.prefix}…</code>
                      </td>
                      <td>{k.use_count}</td>
                      <td>{stamp(k.last_used_at)}</td>
                      <td>
                        {k.revoked_at ? (
                          <Badge value="Revoked" />
                        ) : (
                          <button disabled={busy} onClick={() => revoke(k)}>
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No API keys on this page.</Empty>
          )}
          <Pager offset={offset} count={r.data?.items.length ?? 0} set={set} />
        </Load>
      </section>
      {issued && (
        <Modal title="Save your API key" close={() => issue("")}>
          <p>Copy this key into your credential store. It is shown once.</p>
          <output className="secret">{issued}</output>
          <button className="primary" onClick={() => issue("")}>
            Done
          </button>
        </Modal>
      )}
    </>
  );
}
export function SettingsPage() {
  const { interval, setIntervalMs } = useSession();
  const h = useRead<{ schema: number }>("health");
  return (
    <>
      <h1>Settings</h1>
      <section className="panel formpanel">
        <h2>Dashboard preferences</h2>
        <label>
          Automatic refresh
          <select
            value={interval}
            onChange={(e) => setIntervalMs(+e.target.value)}
          >
            <option value={15000}>Every 15 seconds</option>
            <option value={30000}>Every 30 seconds</option>
            <option value={0}>Manual only</option>
          </select>
        </label>
        <p className="muted">
          Applies to message, inbox, device and analytics views in this browser.
        </p>
        <button onClick={() => window.location.reload()}>
          Refresh dashboard
        </button>
      </section>
      <section className="panel formpanel">
        <div className="row">
          <h2>System health</h2>
          <button onClick={h.refresh}>Check again</button>
        </div>
        <Load {...h} retry={h.refresh}>
          <p>Connected · Database migration {h.data?.schema} detected</p>
        </Load>
      </section>
    </>
  );
}
export function Profile() {
  const r = useRead<User>("auth/me");
  return (
    <>
      <h1>Profile</h1>
      <section className="panel formpanel">
        <h2>Account details</h2>
        <Load {...r} retry={r.refresh}>
          {r.data && (
            <dl>
              <dt>Email</dt>
              <dd>{r.data.email}</dd>
              <dt>Account ID</dt>
              <dd>{r.data.id}</dd>
              <dt>Registered</dt>
              <dd>{stamp(r.data.created_at)}</dd>
            </dl>
          )}
        </Load>
      </section>
    </>
  );
}
