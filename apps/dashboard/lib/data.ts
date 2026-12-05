"use client";
import { useCallback, useEffect, useState } from "react";

export interface User {
  id: string;
  email: string;
  created_at?: number;
}
export interface Device {
  id: string;
  name: string;
  online: number;
  enabled: number;
  sim_ready: number | null;
  revoked_at: number | null;
  battery: number | null;
  network: string | null;
  last_seen: number | null;
  priority: number;
  completed_attempts: number;
}
export interface KeyRow {
  id: string;
  label: string;
  prefix: string;
  created_at: number;
  revoked_at: number | null;
  last_used_at: number | null;
  use_count: number;
}
export interface Incoming {
  id: string;
  device_id: string;
  sender: string;
  body: string;
  received_at: number;
}
export interface Totals {
  total: number;
  submitted: number;
  delivered: number;
  failed: number;
  pending: number;
  incoming: number;
  unknown: number;
  cancelled: number;
  submissionRate: number;
  failureRate: number;
}
export interface Bucket {
  bucket: string;
  total: number;
  delivered: number;
  failed: number;
}
export interface Items<T> {
  items: T[];
}
export const stamp = (n?: number | null) =>
  n ? new Date(n * 1000).toLocaleString() : "Never";
export const deviceState = (d: Device) =>
  d.revoked_at
    ? "Revoked"
    : !d.online
      ? "Offline"
      : !d.enabled
        ? "Stopped"
        : !d.sim_ready
          ? "SIM unavailable"
          : "Ready";
export class ApiFailure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  headers: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<T> {
  const r = await fetch("/api/" + path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers:
      body === undefined
        ? headers
        : { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(20000),
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    if (
      r.status === 401 &&
      !["auth/login", "auth/register", "auth/me"].includes(path)
    )
      window.dispatchEvent(new Event("sms-session-ended"));
    const code = data?.error?.code;
    const labels: Record<string, string> = {
      invalid_login: "Email or password is incorrect.",
      invite_required:
        "Enter the registration invitation from your administrator.",
      email_unavailable: "That email is already registered.",
      rate_limited: "Too many requests. Please try again in a minute.",
      transition_unavailable:
        "The message status changed. Refresh its history.",
      database_unavailable: "The API cannot reach the migrated database.",
    };
    throw new ApiFailure(
      r.status,
      labels[code] ??
        (code
          ? String(code).replaceAll("_", " ")
          : "Request failed (HTTP " + r.status + ")"),
    );
  }
  if (!data) throw new Error("Unexpected API response.");
  return data;
}
export const explain = (e: unknown) =>
  e instanceof Error ? e.message : "Request failed.";
export function useRead<T>(path: string, interval = 0) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    path: string;
    data?: T;
    error?: string;
  }>({ path });
  const refresh = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function read() {
      if (loading) return;
      loading = true;
      try {
        const data = await api<T>(
          path,
          "GET",
          undefined,
          {},
          AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
        );
        if (!controller.signal.aborted) setState({ path, data });
      } catch (e) {
        if (!controller.signal.aborted)
          setState((old) => ({
            path,
            data: old.path === path ? old.data : undefined,
            error: explain(e),
          }));
      } finally {
        loading = false;
      }
    }
    void read();
    const timer = interval
      ? window.setInterval(() => {
          if (document.visibilityState === "visible") void read();
        }, interval)
      : undefined;
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [path, revision, interval]);
  return { ...(state.path === path ? state : {}), refresh };
}
