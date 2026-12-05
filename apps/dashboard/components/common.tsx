"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { RadioTower, ChevronLeft, ChevronRight, X, Inbox } from "lucide-react";
export function Brand() {
  return (
    <span className="brand">
      <span className="brandmark">
        <RadioTower size={22} />
      </span>
      SmartSMS
    </span>
  );
}
export function Badge({ value }: { value: string }) {
  return (
    <span className={"badge " + value.toLowerCase().replaceAll(" ", "-")}>
      <i />
      {value}
    </span>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <Inbox size={24} />
      <span>{children}</span>
    </div>
  );
}
export function Notice({ error }: { error?: string }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
export function Load({
  data,
  error,
  retry,
  children,
}: {
  data?: unknown;
  error?: string;
  retry: () => void;
  children: ReactNode;
}) {
  return (
    <>
      {error && (
        <div>
          <Notice error={error} />
          <button className="textbtn" onClick={retry}>
            Try again
          </button>
        </div>
      )}
      {data !== undefined ? (
        children
      ) : !error ? (
        <p role="status" className="muted loading">
          Loading…
        </p>
      ) : null}
    </>
  );
}
export function Pager({
  offset,
  count,
  set,
}: {
  offset: number;
  count: number;
  set: (v: number) => void;
}) {
  return (
    <div className="pager">
      <span>{count ? `${offset + 1}–${offset + count}` : "End of list"}</span>
      <button disabled={!offset} onClick={() => set(offset - 50)}>
        <ChevronLeft size={15} /> Previous
      </button>
      <button disabled={count < 50} onClick={() => set(offset + 50)}>
        Next <ChevronRight size={15} />
      </button>
    </div>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label={title}
    >
      <div className="row">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
