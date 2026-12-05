"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Chart,
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
} from "chart.js";
import {
  ArrowUpRight,
  CheckCheck,
  CircleAlert,
  Clock3,
  Inbox,
  Send,
  Smartphone,
  ArrowRight,
  Mail,
  Radio,
} from "lucide-react";
import type { Message } from "@smartsms/contracts";
import {
  useRead,
  deviceState,
  stamp,
  type Bucket,
  type Device,
  type Items,
  type Totals,
} from "../lib/data";
import { useSession } from "./shell";
import { Badge, Empty, Load } from "./common";
Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip);
const metrics = [
  ["total", "Outgoing", Mail],
  ["submitted", "Submitted", Send],
  ["delivered", "Delivered", CheckCheck],
  ["failed", "Failed", CircleAlert],
  ["pending", "Pending", Clock3],
  ["incoming", "Incoming", Inbox],
] as const;
function Bars({ items }: { items: Bucket[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart = new Chart(ref.current, {
      type: "bar",
      data: {
        labels: items.map((i) => i.bucket),
        datasets: [
          {
            label: "Outgoing",
            data: items.map((i) => i.total),
            backgroundColor: "#257769",
            borderRadius: 4,
            maxBarThickness: 24,
          },
          {
            label: "Delivered",
            data: items.map((i) => i.delivered),
            backgroundColor: "#b2cf79",
            borderRadius: 4,
            maxBarThickness: 24,
          },
          {
            label: "Failed",
            data: items.map((i) => i.failed),
            backgroundColor: "#bb6555",
            borderRadius: 4,
            maxBarThickness: 24,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: { tooltip: { mode: "index", intersect: false } },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { precision: 0 },
            grid: { color: "#e7ebe5" },
          },
          x: { grid: { display: false }, ticks: { maxTicksLimit: 7 } },
        },
      },
    });
    return () => chart.destroy();
  }, [items]);
  return (
    <div className="plot">
      <canvas
        ref={ref}
        role="img"
        aria-label="Outgoing, delivered and failed messages by period"
      />
    </div>
  );
}
function Volume({ full }: { full: boolean }) {
  const [period, setPeriod] = useState("day");
  const { interval } = useSession();
  const r = useRead<Items<Bucket>>(
    "analytics/messages?period=" + period,
    interval,
  );
  const items = (r.data?.items ?? []).slice(0, full ? 90 : 14).reverse();
  return (
    <section className="panel">
      <div className="row wrap">
        <h2>Message volume</h2>
        <div className="segment">
          {["day", "week", "month"].map((p) => (
            <button
              key={p}
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
            >
              {p}
            </button>
          ))}
        </div>
      </div>
      <div className="legend">
        <span>Outgoing</span>
        <span>Delivered</span>
        <span>Failed</span>
      </div>
      <Load {...r} retry={r.refresh}>
        {items.length ? (
          <>
            <Bars items={items} />
            <details>
              <summary>View chart data · UTC</summary>
              <table>
                <thead>
                  <tr>
                    {["Period", "Outgoing", "Delivered", "Failed"].map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((b) => (
                    <tr key={b.bucket}>
                      <td>{b.bucket}</td>
                      <td>{b.total}</td>
                      <td>{b.delivered}</td>
                      <td>{b.failed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        ) : (
          <Empty>
            Message volume will appear after your first outgoing SMS.
          </Empty>
        )}
      </Load>
    </section>
  );
}
function DevicePanel({ full }: { full: boolean }) {
  const { interval } = useSession();
  const r = useRead<Items<Device>>("analytics/devices", interval);
  return (
    <section className="panel">
      <div className="row">
        <h2>{full ? "Device activity" : "Gateway health"}</h2>
        <Radio size={19} />
      </div>
      <Load {...r} retry={r.refresh}>
        {r.data?.items.length ? (
          r.data.items.slice(0, full ? 50 : 3).map((d) => (
            <div className="devrow" key={d.id}>
              <span className="deviceicon">
                <Smartphone />
              </span>
              <div>
                <strong>{d.name}</strong>
                <small>
                  {full
                    ? d.completed_attempts + " completed attempts"
                    : "Last seen " + stamp(d.last_seen)}
                </small>
              </div>
              <Badge value={deviceState(d)} />
            </div>
          ))
        ) : (
          <Empty>No gateway paired yet.</Empty>
        )}
      </Load>
      <Link className="textlink" href="/devices/">
        Manage devices <ArrowRight size={15} />
      </Link>
    </section>
  );
}
export function Overview({ analytics = false }: { analytics?: boolean }) {
  const { interval } = useSession();
  const r = useRead<Totals>("analytics/overview", interval);
  return (
    <>
      <div className="title">
        <div>
          <h1>{analytics ? "Analytics" : "Gateway overview"}</h1>
        </div>
        <Link className="primary" href="/send/">
          <Send size={17} /> Send SMS
        </Link>
      </div>
      <Load {...r} retry={r.refresh}>
        <div className="metrics">
          {metrics.map(([key, name, Icon]) => (
            <div className={"metric " + key} key={key}>
              <div className="row">
                <span>{name}</span>
                <Icon size={16} />
              </div>
              <strong>{r.data?.[key].toLocaleString()}</strong>
            </div>
          ))}
        </div>
      </Load>
      <div className="gridwide">
        <Volume full={analytics} />
        <DevicePanel full={analytics} />
      </div>
      {analytics ? (
        r.data && (
          <section className="panel">
            <h2>Outcomes across all outgoing messages</h2>
            <div className="rates">
              <div>
                Successful submissions
                <strong>{(r.data.submissionRate * 100).toFixed(1)}%</strong>
              </div>
              <div>
                Failures
                <strong>{(r.data.failureRate * 100).toFixed(1)}%</strong>
              </div>
              <div>
                Outcome unknown<strong>{r.data.unknown}</strong>
              </div>
              <div>
                Cancelled<strong>{r.data.cancelled}</strong>
              </div>
            </div>
          </section>
        )
      ) : (
        <Recent />
      )}
    </>
  );
}
function Recent() {
  const { interval } = useSession();
  const r = useRead<Items<Message>>("messages", interval);
  return (
    <section className="panel">
      <div className="row">
        <h2>Recent messages</h2>
        <Link className="textlink" href="/messages/">
          View history <ArrowUpRight size={15} />
        </Link>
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
                  <th>Queued</th>
                </tr>
              </thead>
              <tbody>
                {r.data.items.slice(0, 5).map((m) => (
                  <tr key={m.id}>
                    <td>{m.recipient}</td>
                    <td className="excerpt">{m.body}</td>
                    <td>
                      <Badge value={m.state} />
                    </td>
                    <td>{stamp(m.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Your outgoing messages will appear here.</Empty>
        )}
      </Load>
    </section>
  );
}
