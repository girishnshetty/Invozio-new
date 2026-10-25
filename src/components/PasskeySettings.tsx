import React, { useEffect, useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { api, post, SaaSStore, notify } from "../utils/saasStore";
import { Pill } from "./StudioUI";
export function PasskeySettings() {
  const [data, setData] = useState<any>(null),
    [password, setPassword] = useState(""),
    [code, setCode] = useState(""),
    [name, setName] = useState("My device"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const user = SaaSStore.getSessionUser() as any;
  async function refresh() {
    try {
      setData(await api("/auth/passkeys"));
      setError("");
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function enroll() {
    setBusy(true);
    setError("");
    try {
      const options = await post("/auth/passkeys/register/options", {
          password,
          code,
          name,
        }),
        response = await startRegistration({ optionsJSON: options });
      await post("/auth/passkeys/register/verify", { response });
      setPassword("");
      setCode("");
      await refresh();
      notify("Passkey enrolled.");
    } catch (e: any) {
      setError(
        e.name === "NotAllowedError"
          ? "Device verification was cancelled or timed out."
          : e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  async function revoke(id: string) {
    setBusy(true);
    try {
      await post("/auth/passkeys/" + id + "/revoke", { password, code });
      setPassword("");
      setCode("");
      await refresh();
      notify("Passkey revoked.");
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
          <h2>Passkeys & company sign-in</h2>
          <p className="muted">
            Use a supported device or security key to sign in. Existing
            authenticator requirements still apply.
          </p>
        </div>
        <Pill>{data?.passkeys.length || 0} passkeys</Pill>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {user?.demo ? (
        <p className="notice">
          Create a real workspace to enroll a passkey. Your device handles the
          fingerprint, face or PIN check.
        </p>
      ) : (
        <div className="premium-form">
          <label>
            Passkey name
            <input
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Current password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              maxLength={200}
              onChange={(e) => setPassword(e.target.value)}
            />
            <small className="muted">
              A company or passkey sign-in within the last five minutes can
              confirm your identity instead.
            </small>
          </label>
          {user?.mfaEnabled && (
            <label>
              Authenticator or recovery code
              <input
                autoComplete="one-time-code"
                maxLength={24}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          )}
          <button
            className="btn primary"
            disabled={busy || !name}
            onClick={enroll}
          >
            {busy ? "Verifying…" : "Enroll a passkey"}
          </button>
          {data?.passkeys.map((p: any) => (
            <div className="premium-rule" key={p.id}>
              <div>
                <strong>{p.name}</strong>
                <p>
                  Added {new Date(p.createdAt).toLocaleDateString("en-IN")} ·{" "}
                  {p.lastUsedAt
                    ? "Last used " +
                      new Date(p.lastUsedAt).toLocaleDateString("en-IN")
                    : "Not used yet"}
                </p>
              </div>
              <button
                className="btn"
                disabled={busy}
                onClick={() => revoke(p.id)}
              >
                Revoke
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="premium-rule">
        <div>
          <strong>Company identity provider</strong>
          <p>
            {data?.identity.sso
              ? "Configured for company sign-in"
              : "Not connected"}
          </p>
        </div>
        <Pill tone={data?.identity.sso ? "green" : ""}>
          {data?.identity.sso ? "Connected" : "Optional"}
        </Pill>
      </div>
      <div className="premium-rule">
        <div>
          <strong>Centralized team provisioning</strong>
          <p>
            {data?.identity.scim
              ? "SCIM provisioning configured"
              : "Your administrator can connect company provisioning when an identity provider is available."}
          </p>
        </div>
        <Pill>{data?.identity.scim ? "Configured" : "Not connected"}</Pill>
      </div>
    </section>
  );
}
