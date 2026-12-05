"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Send } from "lucide-react";
import type { Message } from "@smartsms/contracts";
import {
  api,
  explain,
  stamp,
  useRead,
  type Incoming,
  type Items,
} from "../lib/data";
import { Badge, Empty, Load, Modal, Notice, Pager } from "./common";
import { useSession } from "./shell";
type Draft = { recipient: string; body: string; priority: number; key: string };
export function Compose() {
  const { user } = useSession(),
    storage = "sms-send-" + user!.id;
  const [recipient, to] = useState(""),
    [body, text] = useState(""),
    [priority, rank] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null),
    [review, setReview] = useState(false),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [accepted, setAccepted] = useState<Message | null>(null);
  const lock = useRef(false);
  useEffect(() => {
    try {
      const s = sessionStorage.getItem(storage);
      if (s) {
        const v: Draft = JSON.parse(s);
        setDraft(v);
        to(v.recipient);
        text(v.body);
        rank(v.priority);
        fail(
          "An earlier request may have reached the gateway. Check history or retry this same request.",
        );
      }
    } catch {
      fail(
        "The previous request could not be restored. Check message history before sending.",
      );
    }
  }, [storage]);
  function prepare(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) {
      fail("Enter a message containing text.");
      return;
    }
    setReview(true);
  }
  async function submit() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    fail("");
    const d = draft ?? { recipient, body, priority, key: crypto.randomUUID() };
    try {
      sessionStorage.setItem(storage, JSON.stringify(d));
      setDraft(d);
      const m = await api<Message>(
        "messages",
        "POST",
        { recipient: d.recipient, body: d.body, priority: d.priority },
        { "Idempotency-Key": d.key },
      );
      sessionStorage.removeItem(storage);
      setDraft(null);
      setAccepted(m);
      to("");
      text("");
      rank(0);
    } catch (e) {
      fail(explain(e) + " Check history or retry with the same request key.");
    } finally {
      setReview(false);
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <>
      <h1>Send SMS</h1>
      <section className="panel formpanel">
        {accepted ? (
          <div role="status">
            <Badge value={accepted.state} />
            <h2>Message accepted</h2>
            <p>{accepted.recipient}</p>
            <p className="mono">{accepted.id}</p>
            <div className="actions">
              <Link className="primary" href="/messages/">
                View message history
              </Link>
              <button onClick={() => setAccepted(null)}>Compose another</button>
            </div>
          </div>
        ) : (
          <form onSubmit={prepare}>
            <h2>Compose a message</h2>
            <label>
              Recipient number
              <input
                required
                type="tel"
                pattern={"\\+[1-9][0-9]{1,14}"}
                placeholder="+91…"
                value={recipient}
                disabled={!!draft}
                onChange={(e) => to(e.target.value.trim())}
              />
            </label>
            <small>
              Use the international number saved under consenting recipients on
              your phone.
            </small>
            <label>
              Message
              <textarea
                required
                maxLength={1600}
                rows={5}
                value={body}
                disabled={!!draft}
                onChange={(e) => text(e.target.value)}
              />
            </label>
            <small>{body.length.toLocaleString()} / 1,600 characters</small>
            <label>
              Queue priority
              <select
                value={priority}
                disabled={!!draft}
                onChange={(e) => rank(+e.target.value)}
              >
                {Array.from({ length: 10 }, (_, i) => (
                  <option key={i} value={i}>
                    {i}
                    {i === 0 ? " · Normal" : i === 9 ? " · Highest" : ""}
                  </option>
                ))}
              </select>
            </label>
            <Notice error={error} />
            <div className="actions">
              <button className="primary">
                <Send size={16} />
                {draft ? "Review saved request" : "Review message"}
              </button>
              {draft && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      confirm(
                        "Discard the saved request? An accepted SMS can still be sent. Check history first.",
                      )
                    ) {
                      sessionStorage.removeItem(storage);
                      setDraft(null);
                      fail("");
                    }
                  }}
                >
                  Discard saved request
                </button>
              )}
            </div>
          </form>
        )}
      </section>
      {review && (
        <Modal
          title="Confirm SMS"
          close={() => {
            if (!busy) setReview(false);
          }}
        >
          <p>
            Queue one real SMS to <strong>{recipient}</strong> through your SIM?
            An offline gateway can send it later.
          </p>
          <blockquote>{body}</blockquote>
          <button className="primary" onClick={submit} disabled={busy}>
            {busy ? "Queuing…" : "Confirm and queue SMS"}
          </button>
        </Modal>
      )}
    </>
  );
}
type Attempt = {
  attempt_no: number;
  created_at: number;
  dispatch_at: number | null;
  error_code: string | null;
  part_count: number | null;
};
function Detail({
  id,
  close,
  changed,
}: {
  id: string;
  close: () => void;
  changed: () => void;
}) {
  const { interval } = useSession();
  const r = useRead<Message & { history: Attempt[] }>(
    "messages/" + id,
    interval,
  );
  const [err, fail] = useState(""),
    [busy, wait] = useState(false);
  async function act(action: string) {
    if (
      !confirm(
        action === "cancel"
          ? "Cancel this queued SMS?"
          : "Queue another attempt for this pre-dispatch failure?",
      )
    )
      return;
    wait(true);
    fail("");
    try {
      await api("messages/" + id + "/" + action, "POST");
      r.refresh();
      changed();
    } catch (e) {
      fail(explain(e));
      r.refresh();
    } finally {
      wait(false);
    }
  }
  const m = r.data;
  return (
    <Modal title="Message details" close={close}>
      <Load {...r} retry={r.refresh}>
        {m && (
          <>
            <Badge value={m.state} />
            <h3>{m.recipient}</h3>
            <blockquote>{m.body}</blockquote>
            <dl>
              <dt>Message ID</dt>
              <dd>{m.id}</dd>
              <dt>Gateway device</dt>
              <dd>{m.device_id ?? "Unassigned"}</dd>
              <dt>Last updated</dt>
              <dd>{stamp(m.updated_at)}</dd>
            </dl>
            <h3>Attempts</h3>
            {m.history.length ? (
              m.history.map((a) => (
                <p key={a.attempt_no}>
                  #{a.attempt_no} · {stamp(a.created_at)} ·{" "}
                  {a.error_code ??
                    (a.dispatch_at ? "Dispatch acknowledged" : "Claimed")}
                </p>
              ))
            ) : (
              <p className="muted">Waiting for the first claim.</p>
            )}
            {["claimed", "queued"].includes(m.state) && (
              <button disabled={busy} onClick={() => act("cancel")}>
                Cancel SMS
              </button>
            )}
            {m.state === "failed" &&
              m.attempts < 5 &&
              m.history.every((a) => a.dispatch_at === null) && (
                <button disabled={busy} onClick={() => act("retry")}>
                  Retry message
                </button>
              )}
          </>
        )}
      </Load>
      <Notice error={err} />
    </Modal>
  );
}
export function History() {
  const { interval } = useSession();
  const [offset, set] = useState(0),
    [selected, select] = useState("");
  const r = useRead<Items<Message>>("messages?offset=" + offset, interval);
  return (
    <>
      <div className="title">
        <h1>Message history</h1>
        <Link className="primary" href="/send/">
          <Send size={16} />
          Send SMS
        </Link>
      </div>
      <section className="panel">
        <div className="row">
          <h2>Outgoing messages</h2>
          <button onClick={r.refresh}>Refresh</button>
        </div>
        <Load {...r} retry={r.refresh}>
          {r.data?.items.length ? (
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Recipient</th>
                    <th>Message</th>
                    <th>Status</th>
                    <th>Attempts</th>
                    <th>Queued</th>
                  </tr>
                </thead>
                <tbody>
                  {r.data.items.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <button
                          className="textbtn"
                          onClick={() => select(m.id)}
                        >
                          {m.recipient}
                        </button>
                      </td>
                      <td className="excerpt">{m.body}</td>
                      <td>
                        <Badge value={m.state} />
                      </td>
                      <td>{m.attempts}</td>
                      <td>{stamp(m.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No messages on this page.</Empty>
          )}
          <Pager offset={offset} set={set} count={r.data?.items.length ?? 0} />
        </Load>
      </section>
      {selected && (
        <Detail id={selected} close={() => select("")} changed={r.refresh} />
      )}
    </>
  );
}
export function InboxPage() {
  const { interval } = useSession();
  const [offset, set] = useState(0);
  const r = useRead<Items<Incoming>>("inbox?offset=" + offset, interval);
  return (
    <>
      <h1>Inbox</h1>
      <section className="panel">
        <div className="row">
          <h2>Incoming messages</h2>
          <button onClick={r.refresh}>Refresh</button>
        </div>
        <Load {...r} retry={r.refresh}>
          {r.data?.items.length ? (
            r.data.items.map((m) => (
              <article className="inbound" key={m.id}>
                <div className="row wrap">
                  <strong>{m.sender}</strong>
                  <small>{stamp(m.received_at)}</small>
                </div>
                <p>{m.body}</p>
                <small>Device · {m.device_id}</small>
              </article>
            ))
          ) : (
            <Empty>
              No incoming SMS on this page. Replies appear after a paired phone
              forwards them.
            </Empty>
          )}
          <Pager offset={offset} count={r.data?.items.length ?? 0} set={set} />
        </Load>
      </section>
    </>
  );
}
