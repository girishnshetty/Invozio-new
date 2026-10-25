import {PasskeySettings} from './PasskeySettings';
import React, { useEffect, useState } from 'react';
import { ShieldCheck, LogOut, RefreshCw } from 'lucide-react';
import { api, post, notify, SaaSStore } from '../utils/saasStore';
import { Pill } from './StudioUI';
import '../launch.css';
import {TwoFactorSettings} from './TwoFactorSettings';
export function SecuritySessions() {
  const [sessions, setSessions] = useState<any[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function refresh() {
    try {
      const data = await api('/auth/sessions');
      setSessions(data.sessions);
      setError('');
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function revoke(id?: string) {
    setBusy(true);
    try {
      if (id) await api(`/auth/sessions/${id}`, { method: 'DELETE' });
      else await post('/auth/sessions/revoke-others');
      await refresh();
      notify(
        id
          ? 'Session signed out.'
          : 'Other sessions signed out. Your current session remains active.',
      );
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page-stack">
      <TwoFactorSettings /><PasskeySettings />
      <div className="page-heading">
        <div>
          <span className="eyebrow">ACCESS YOU CONTROL</span>
          <h1>Security & sessions</h1>
          <p>Review active sign-ins and end sessions you no longer use.</p>
        </div>
        <button className="btn" disabled={busy} onClick={() => void refresh()}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      <div className="notice">
        <ShieldCheck size={19} />
        <span>
          Sessions expire after 12 hours. Password resets invalidate all
          sign-ins. Up to 20 active sessions are retained per account.
        </span>
      </div>
      <section className="card expansion-panel">
        <div className="launch-plan-heading">
          <h2>Active sessions</h2>
          <button
            className="btn"
            disabled={busy || !sessions.some((s) => !s.current)}
            onClick={() => void revoke()}
          >
            <LogOut size={15} />
            Sign out other sessions
          </button>
        </div>
        <div className="studio-table-wrap">
          <table className="studio-table">
            <thead>
              <tr>
                <th>Session</th>
                <th>Signed in</th>
                <th>Expires</th>
                <th>Access</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td>
                    <ShieldCheck size={16} />
                    {s.current ? (
                      <Pill tone="green">This session</Pill>
                    ) : (
                      <span>Browser session</span>
                    )}
                  </td>
                  <td>
                    {s.createdAt
                      ? new Date(s.createdAt).toLocaleString('en-IN')
                      : 'Earlier sign-in'}
                  </td>
                  <td>{new Date(s.expiresAt).toLocaleString('en-IN')}</td>
                  <td>
                    {s.current ? (
                      <span className="muted">
                        Use the account menu to sign out
                      </span>
                    ) : (
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => void revoke(s.id)}
                      >
                        Sign out session
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          Account reference: <code>{SaaSStore.getSessionUser()?.id}</code>
        </p>
        <p className="muted">
          This list belongs to your account. Session tokens, IP addresses and
          invoice sharing links are never shown here. Signing out a session does
          not erase offline copies on that device.
        </p>
      </section>
    </div>
  );
}
