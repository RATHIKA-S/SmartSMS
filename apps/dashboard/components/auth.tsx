"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { RadioTower, ArrowRight } from "lucide-react";
import { api, explain, type User } from "../lib/data";
import { useSession } from "./shell";
import { Brand, Notice } from "./common";
export function Auth({ register }: { register: boolean }) {
  const { signIn } = useSession();
  const [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const f = new FormData(e.currentTarget);
    const creds = {
      email: String(f.get("email")),
      password: String(f.get("password")),
    };
    try {
      if (register)
        await api("auth/register", "POST", {
          ...creds,
          invite: f.get("invite") || undefined,
        });
      signIn(await api<User>("auth/login", "POST", creds));
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth">
      <section className="authbrand">
        <Brand />
        <div className="rings" aria-hidden="true">
          <RadioTower size={64} />
        </div>
        <div>
          <h2>Edge SMS gateway</h2>
          <p>Manage the messages your SIM sends and receives.</p>
        </div>
      </section>
      <section className="authform">
        <form onSubmit={submit}>
          <h1>{register ? "Create an account" : "Sign in"}</h1>
          <p className="muted">
            {register
              ? "Create your SmartSMS workspace."
              : "Use the account paired with your gateway."}
          </p>
          <label>
            Email address
            <input
              name="email"
              type="email"
              required
              autoComplete="username"
              maxLength={254}
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              minLength={register ? 12 : 1}
              maxLength={256}
              required
              autoComplete={register ? "new-password" : "current-password"}
            />
          </label>
          {register && (
            <>
              <small>Use at least 12 characters.</small>
              <label>
                Invitation (if required)
                <input name="invite" type="password" autoComplete="off" />
              </label>
            </>
          )}
          <Notice error={err} />
          <button className="primary" disabled={busy}>
            {busy ? "Please wait…" : register ? "Create account" : "Sign in"}{" "}
            <ArrowRight size={16} />
          </button>
          <Link className="textlink" href={register ? "/login/" : "/register/"}>
            {register ? "Already registered? Sign in" : "Create an account"}
          </Link>
        </form>
      </section>
    </main>
  );
}
