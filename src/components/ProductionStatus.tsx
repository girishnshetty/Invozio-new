import React from 'react';
import { ShieldCheck, Activity, Database } from 'lucide-react';
import { Pill } from './StudioUI';
export function ProductionStatus({ runtime }: { runtime: any }) {
  if (!runtime) return null;
  const jobs = runtime.maintenance.jobs,
    recovery = runtime.maintenance.recovery;
  const date = (v: string) =>
    v ? new Date(v).toLocaleString('en-IN') : 'Not recorded yet';
  return (
    <section className="card expansion-panel">
      <div className="launch-plan-heading">
        <div>
          <span className="eyebrow">SERVICE OBSERVABILITY</span>
          <h2>Readiness & background work</h2>
        </div>
        <Pill tone={runtime.ready ? 'green' : 'orange'}>
          {runtime.ready ? 'Ready for traffic' : 'Needs attention'}
        </Pill>
      </div>
      <div className="ops-status-grid">
        {[
          ['Requests handled', runtime.http.requests],
          ['Requests in progress', runtime.http.active],
          ['Server errors', runtime.http.serverErrors],
          ['Requests throttled', runtime.http.rateLimited],
          ['Background tasks', runtime.backgroundTasks],
          ['Process memory', `${Math.round(runtime.memory.rss / 1048576)} MB`],
        ].map(([name, value]) => (
          <div key={String(name)} className="card">
            <small>{name}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="expansion-split">
        <article>
          <h3>
            <Activity size={17} /> Scheduled invoices & reminders
          </h3>
          <Pill tone={jobs.consecutiveFailures ? 'orange' : 'green'}>
            {jobs.running
              ? 'Running'
              : jobs.consecutiveFailures
                ? 'Check failed'
                : 'Available'}
          </Pill>
          <p className="muted">
            Last successful check: {date(jobs.lastSuccessAt)}
            <br />
            Consecutive failures: {jobs.consecutiveFailures}
          </p>
        </article>
        <article>
          <h3>
            <Database size={17} /> Complete recovery automation
          </h3>
          <Pill
            tone={
              recovery.consecutiveFailures
                ? 'orange'
                : recovery.enabled
                  ? 'green'
                  : ''
            }
          >
            {recovery.running
              ? 'Creating backup'
              : recovery.enabled
                ? `Every ${recovery.intervalHours} hours`
                : 'Manual backups only'}
          </Pill>
          <p className="muted">
            Last complete backup: {date(recovery.lastSuccessAt)}
            <br />
            Consecutive failures: {recovery.consecutiveFailures}
          </p>
        </article>
      </div>
      <div className="notice">
        <ShieldCheck size={18} />
        <span>
          Readiness checks database access and writable storage. Backups remain
          on this server; keep encrypted copies off this device. Request IDs
          help trace errors without exposing customer records.
        </span>
      </div>
    </section>
  );
}
