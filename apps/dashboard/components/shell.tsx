"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  BarChart3,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  Send,
  Settings,
  Smartphone,
  UserRound,
  PanelLeftClose,
} from "lucide-react";
import { api, ApiFailure, explain, useRead, type User } from "../lib/data";
import { Brand, Notice } from "./common";
const links = [
  ["/", "Overview", LayoutDashboard],
  ["/send/", "Send SMS", Send],
  ["/messages/", "Messages", MessagesSquare],
  ["/inbox/", "Inbox", Inbox],
  ["/devices/", "Devices", Smartphone],
  ["/keys/", "API keys", KeyRound],
  ["/analytics/", "Analytics", BarChart3],
  ["/settings/", "Settings", Settings],
] as const;
const Session = createContext<{
  user: User | null;
  signIn: (u: User) => void;
  interval: number;
  setIntervalMs: (n: number) => void;
}>({ user: null, signIn: () => {}, interval: 15000, setIntervalMs: () => {} });
export const useSession = () => useContext(Session);
function HealthDot() {
  const h = useRead<{ schema: number }>("health", 30000);
  return (
    <span className={"health " + (!h.error && h.data ? "up" : "")}>
      <i />
      {h.error ? "API unavailable" : h.data ? "API connected" : "Connecting"}
    </span>
  );
}
export function Shell({ children }: { children: ReactNode }) {
  const route = usePathname().replace(/\/$/, "") || "/",
    router = useRouter();
  const [user, setUser] = useState<User | null>(null),
    [checking, setChecking] = useState(true),
    [err, setErr] = useState(""),
    [rev, refresh] = useState(0);
  const [menu, setMenu] = useState(false),
    [interval, setTime] = useState(15000);
  const publicPage = ["/login", "/register"].includes(route);
  useEffect(() => {
    let live = true;
    api<User>("auth/me")
      .then((u) => {
        if (live) setUser(u);
      })
      .catch((e) => {
        if (live && !(e instanceof ApiFailure && e.status === 401))
          setErr(explain(e));
      })
      .finally(() => {
        if (live) setChecking(false);
      });
    return () => {
      live = false;
    };
  }, [rev]);
  useEffect(() => {
    const end = () => {
      setUser(null);
      router.replace("/login/");
    };
    window.addEventListener("sms-session-ended", end);
    return () => window.removeEventListener("sms-session-ended", end);
  }, [router]);
  useEffect(() => {
    setMenu(false);
    if (!checking && !err) {
      if (!user && !publicPage) router.replace("/login/");
      else if (user && publicPage) router.replace("/");
    }
  }, [route, user, publicPage, checking, err, router]);
  useEffect(() => {
    if (user) {
      const n = localStorage.getItem("sms-refresh-" + user.id);
      setTime(n === "0" ? 0 : n === "30000" ? 30000 : 15000);
    }
  }, [user]);
  function setIntervalMs(n: number) {
    setTime(n);
    if (user) localStorage.setItem("sms-refresh-" + user.id, String(n));
  }
  async function logout() {
    try {
      await api("auth/logout", "POST");
      if (user) sessionStorage.removeItem("sms-send-" + user.id);
      setUser(null);
      router.replace("/login/");
    } catch (e) {
      setErr(explain(e));
    }
  }
  if (err)
    return (
      <main className="standalone">
        <Brand />
        <Notice error={err} />
        <button
          onClick={() => {
            setErr("");
            setChecking(true);
            refresh((n) => n + 1);
          }}
        >
          Reconnect
        </button>
      </main>
    );
  const context = { user, signIn: setUser, interval, setIntervalMs };
  if (checking || (!user && !publicPage) || (user && publicPage))
    return (
      <main className="standalone">
        <Brand />
        <p role="status">Checking session…</p>
      </main>
    );
  if (publicPage)
    return <Session.Provider value={context}>{children}</Session.Provider>;
  return (
    <Session.Provider value={context}>
      <div className="app">
        <aside className={menu ? "open" : ""}>
          <div className="row">
            <Link href="/" aria-label="SmartSMS overview">
              <Brand />
            </Link>
            <button
              className="mobile icon"
              onClick={() => setMenu(false)}
              aria-label="Close menu"
            >
              <PanelLeftClose />
            </button>
          </div>
          <nav>
            {links.map(([url, label, Icon]) => {
              const current =
                route === (url.replace(/\/$/, "") || "/") ||
                (route === "/pair" && url === "/devices/");
              return (
                <Link
                  key={url}
                  href={url}
                  aria-current={current ? "page" : undefined}
                >
                  <Icon size={18} />
                  {label}
                </Link>
              );
            })}
          </nav>
          <div className="railfoot">
            <Link href="/profile/">
              <UserRound size={17} />
              Profile
            </Link>
            <button onClick={logout}>
              <LogOut size={17} />
              Sign out
            </button>
          </div>
        </aside>
        {menu && (
          <button
            className="scrim"
            aria-label="Dismiss menu"
            onClick={() => setMenu(false)}
          />
        )}
        <div className="workspace">
          <header>
            <div className="inline">
              <button
                className="mobile icon"
                aria-label="Open menu"
                onClick={() => setMenu(true)}
              >
                <Menu />
              </button>
              <Activity size={17} />
              <span>Gateway workspace</span>
            </div>
            <div className="inline">
              <HealthDot />
              <Link
                className="avatar"
                href="/profile/"
                aria-label="Open profile"
              >
                {user?.email[0].toUpperCase()}
              </Link>
            </div>
          </header>
          <main className="content">{children}</main>
        </div>
      </div>
    </Session.Provider>
  );
}
