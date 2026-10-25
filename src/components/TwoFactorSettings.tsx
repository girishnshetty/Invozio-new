import React, { useEffect, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { api, post, SaaSStore, notify } from "../utils/saasStore";
import { Pill } from "./StudioUI";
import "../premium.css";
export function TwoFactorSettings() {
  const [data, setData] = useState<any>(null),
    [setup, setSetup] = useState<any>(null),
    [codes, setCodes] = useState<string[]>([]),
    [password, setPassword] = useState(""),
    [code, setCode] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const user = SaaSStore.getSessionUser() as any,
    admin = ["org_admin", "super_admin"].includes(user?.role);
  async function refresh() {
    try {
      setData(await api("/auth/mfa"));
      setError("");
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function action(name: string, extra: any = {}) {
    setBusy(true);
    setError("");
    try {
      const r = await post("/auth/mfa/" + name, { password, code, ...extra });
      if (name === "setup") setSetup(r);
      if (r.recoveryCodes) {
        setCodes(r.recoveryCodes);
        setSetup(null);
      }
      if (name === "disable") {
        setSetup(null);
        setCodes([]);
      }
      setCode("");
      if (name !== "setup") setPassword("");
      await refresh();
      await SaaSStore.refresh();
      notify(
        name === "setup"
          ? "Scan the QR code, then verify your authenticator."
          : "Security settings updated.",
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card premium-section">
      <div className="premium-between">
        <div>
          <h2>Two-factor authentication</h2>
          <p className="muted">
            Protect sign-ins with an authenticator app. Recovery codes let you
            regain access if your device is lost.
          </p>
        </div>
        <Pill tone={data?.enabled ? "green" : "orange"}>
          {data?.enabled ? "Enabled" : "Not enabled"}
        </Pill>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {user?.demo ? (
        <p className="notice">
          Create a real workspace to enable account authentication. Sample
          accounts have no password.
        </p>
      ) : (
        data && (
          <>
            <p className="muted">
              Workspace policy:{" "}
              {data.required ? "Required for every team member" : "Optional"}
              {data.enabled
                ? ` · ${data.recoveryCodesRemaining} unused recovery codes`
                : ""}
              .
            </p>
            <div className="premium-form">
              <label>
                Current password
                <input
                  type="password"
                  autoComplete="current-password"
                  maxLength={200}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              {(setup || data.enabled) && (
                <label>
                  Authenticator or recovery code
                  <input
                    autoComplete="one-time-code"
                    maxLength={24}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={
                      setup
                        ? "Six-digit code"
                        : "Six-digit code or unused recovery code"
                    }
                  />
                </label>
              )}
              {setup && (
                <div>
                  <div className="premium-mfa-qr">
                    <QRCodeCanvas value={setup.uri} size={180} />
                  </div>
                  <p className="muted">
                    Scan with your authenticator app, or enter this setup key
                    manually. Setup expires in ten minutes.
                  </p>
                  <code className="premium-secret">{setup.secret}</code>
                  <button
                    className="btn primary"
                    disabled={busy || !(password||data?.reauthenticated) || !code}
                    onClick={() => action("enable")}
                  >
                    Verify and enable
                  </button>
                </div>
              )}
              {!data.enabled && !setup && (
                <button
                  className="btn primary"
                  disabled={busy || !(password||data?.reauthenticated)}
                  onClick={() => action("setup")}
                >
                  Set up authenticator
                </button>
              )}
              {data.enabled && (
                <div className="row">
                  <button
                    className="btn"
                    disabled={busy || !(password||data?.reauthenticated) || !code}
                    onClick={() => action("recovery")}
                  >
                    Replace recovery codes
                  </button>
                  <button
                    className="btn"
                    disabled={busy || data.required || !(password||data?.reauthenticated) || !code}
                    onClick={() => action("disable")}
                  >
                    Disable two-factor
                  </button>
                  {admin && (
                    <button
                      className="btn"
                      disabled={busy || !(password||data?.reauthenticated) || !code}
                      onClick={() =>
                        action("policy", { required: !data.required })
                      }
                    >
                      {data.required
                        ? "Make team enrollment optional"
                        : "Require two-factor for the team"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )
      )}
      {!!codes.length && (
        <div>
          <h3>Save your recovery codes</h3>
          <p className="notice">
            These codes are shown once. Store them securely outside this
            browser. Each code works once; replacement invalidates previous
            codes.
          </p>
          <ul className="premium-recovery">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <button
            className="btn"
            onClick={() => {
              const url = URL.createObjectURL(
                  new Blob(["Invozio recovery codes\n" + codes.join("\n")], {
                    type: "text/plain",
                  }),
                ),
                a = document.createElement("a");
              a.href = url;
              a.download = "invozio-recovery-codes.txt";
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Save recovery codes
          </button>{" "}
          <button className="btn" onClick={() => setCodes([])}>
            I have saved them
          </button>
        </div>
      )}
    </section>
  );
}
