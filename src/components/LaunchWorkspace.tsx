import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  CreditCard,
  Database,
  LockKeyhole,
  Plug,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { api, post, notify, SaaSStore } from '../utils/saasStore';
import { money } from '../utils/billing';
import {
  pricingPlans,
  PlanId,
  BillingCycle,
  formatPlanPrice,
} from '../../shared/pricing';
import { Pill } from './StudioUI';
import '../launch.css';

const date = (value?: string) =>
  value
    ? new Date(value).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';
function useRemote(url: string) {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const result = await api(url);
      setData(result);
      setError('');
      return result;
    } catch (e: any) {
      setError(e.message);
      throw e;
    }
  }, [url]);
  useEffect(() => {
    void refresh().catch(() => {});
  }, [refresh]);
  return { data, error, refresh };
}
async function checkoutSDK() {
  if ((window as any).Razorpay) return;
  await new Promise<void>((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>(
      'script[data-invozio-checkout]',
    );
    const timer = setTimeout(
      () =>
        reject(
          new Error(
            'Checkout did not load. Check your connection and reconcile the order before retrying.',
          ),
        ),
      15000,
    );
    const done = (error?: Error) => {
      clearTimeout(timer);
      error ? reject(error) : resolve();
    };
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.dataset.invozioCheckout = 'true';
      document.head.appendChild(script);
    }
    script.addEventListener(
      'load',
      () =>
        (window as any).Razorpay
          ? done()
          : done(new Error('Checkout is unavailable.')),
      { once: true },
    );
    script.addEventListener(
      'error',
      () => {
        script?.remove();
        done(
          new Error(
            'Checkout could not be loaded. Your pending order remains available.',
          ),
        );
      },
      { once: true },
    );
  });
}

export function BillingWorkspace() {
  const { data, error, refresh } = useRemote('/billing');
  const [plan, setPlan] = useState<PlanId>('business'),
    [cycle, setCycle] = useState<BillingCycle>('annual'),
    [quote, setQuote] = useState<any>(null),
    [quoteError, setQuoteError] = useState(''),
    [busy, setBusy] = useState('');
  const [initialized, setInitialized] = useState(false);
  useEffect(() => {
    if (data && !initialized) {
      if (data.preference) {
        setPlan(data.preference.planId);
        setCycle(data.preference.cycle);
      }
      setInitialized(true);
    }
  }, [data, initialized]);
  useEffect(() => {
    let current = true;
    setQuote(null);
    setQuoteError('');
    api(`/billing/quote?planId=${plan}&cycle=${cycle}`)
      .then((value) => {
        if (current) setQuote(value);
      })
      .catch((e) => {
        if (current) setQuoteError(e.message);
      });
    return () => {
      current = false;
    };
  }, [plan, cycle]);
  async function run(key: string, action: () => Promise<any>) {
    setBusy(key);
    try {
      await action();
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      await refresh().catch(() => {});
      setBusy('');
    }
  }
  async function pay(existing?: any) {
    await run('checkout', async () => {
      const selected = existing
        ? {
            planId: existing.planId,
            cycle: existing.cycle,
            requestKey: existing.requestKey,
          }
        : { planId: plan, cycle, requestKey: crypto.randomUUID() };
      const order = await post('/billing/checkout', selected);
      if (order.status === 'captured') {
        notify('This payment is already confirmed.');
        return;
      }
      if (order.status !== 'created' || !order.providerOrderId)
        throw new Error(
          'This checkout needs reconciliation before it can be opened.',
        );
      await checkoutSDK();
      await new Promise<void>((resolve) => {
        const checkout = new (window as any).Razorpay({
          key: order.keyId,
          order_id: order.providerOrderId,
          amount: order.amount,
          currency: 'INR',
          name: 'Invozio',
          description: `${order.quote.name} · ${order.quote.term}${order.environment === 'test' ? ' · TEST PAYMENT' : ''}`,
          theme: { color: '#315c4d' },
          modal: {
            ondismiss: () => {
              notify(
                'Checkout closed. Reconcile or resume this order whenever you are ready.',
              );
              resolve();
            },
          },
          handler: async (result: any) => {
            try {
              await post(`/billing/orders/${order.id}/verify`, {
                paymentId: result.razorpay_payment_id,
                signature: result.razorpay_signature,
              });
              notify(
                order.environment === 'test'
                  ? 'Test payment verified. This does not activate a live subscription.'
                  : 'Payment captured. Your billing period is confirmed.',
              );
            } catch (e: any) {
              notify(
                `${e.message} Use Reconcile to check the provider result.`,
                true,
              );
            } finally {
              resolve();
            }
          },
        });
        checkout.on('payment.failed', () => {
          notify(
            'The payment was not confirmed. Reconcile before trying again.',
            true,
          );
        });
        checkout.open();
      });
    });
  }
  const pending = data?.orders?.find((o: any) =>
    ['creating', 'created', 'unknown'].includes(o.status),
  );
  const labels: Record<string, string> = {
    legacy: 'Existing workspace access',
    demo: 'Sample workspace',
    trial: '14-day trial',
    active: 'Paid subscription',
    test_active: 'Test payment period',
    expired: 'Trial / subscription ended',
  };
  const status = data?.state,
    checkoutReady =
      data?.checkout.configured &&
      data?.checkout.taxConfigured &&
      (!status?.enforced || data.checkout.environment === 'live') &&
      status?.status !== 'demo';
  return (
    <div className="page-stack launch-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">BUILT FOR YOUR NEXT CHAPTER</span>
          <h1>Billing & plan</h1>
          <p>
            Choose your plan, review every charge, and keep your billing history
            in one place.
          </p>
        </div>
        <button
          className="btn"
          disabled={!!busy}
          onClick={() => void refresh().catch(() => {})}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && (
        <p className="muted" role="status">
          Loading your subscription…
        </p>
      )}
      {data && (
        <>
          <section className="card launch-membership">
            <div className="launch-membership-icon">
              <CreditCard size={25} />
            </div>
            <div>
              <span className="eyebrow">YOUR WORKSPACE</span>
              <h2>{labels[status.status] || status.status}</h2>
              <p>
                {status.status === 'legacy'
                  ? 'Your existing workspace keeps its current access. Saving a plan preference creates no charge.'
                  : status.status === 'demo'
                    ? 'Explore the billing tools with sample data. Payments are disabled here.'
                    : status.periodEnd
                      ? `${status.planName} access through ${date(status.periodEnd)} · ${status.daysRemaining} days remaining.`
                      : 'Choose a plan to continue working when billing is enforced.'}
              </p>
              {status.next && (
                <p>
                  Next period: {status.next.planId} · {date(status.next.start)}–
                  {date(status.next.end)}
                </p>
              )}
            </div>
            <Pill tone={status.canWrite ? 'green' : 'orange'}>
              {status.enforced
                ? 'Billing enforced'
                : 'Local preview · billing not enforced'}
            </Pill>
          </section>
          {data.checkout.environment === 'test' && (
            <p className="notice">
              Razorpay test mode. Test payments never activate enforced live
              subscriptions.
            </p>
          )}
          {!data.checkout.configured && (
            <div className="notice">
              <LockKeyhole size={19} />
              <span>
                Payment checkout is awaiting the operator’s provider account.
                You can save a plan preference now. No card details or charges
                are collected.
              </span>
            </div>
          )}
          {pending && (
            <section className="card launch-pending">
              <div>
                <h3>Finish your pending checkout</h3>
                <p>
                  {pending.quote.name} · {pending.quote.term} ·{' '}
                  {money(pending.quote.total)} ·{' '}
                  {pending.status.replaceAll('_', ' ')}
                </p>
                <small>
                  Reconcile checks the provider before another order can be
                  created.
                </small>
              </div>
              <div className="row">
                {pending.status === 'created' && (
                  <button
                    className="btn primary"
                    disabled={!!busy || !checkoutReady}
                    onClick={() => void pay(pending)}
                  >
                    Resume checkout
                  </button>
                )}
                <button
                  className="btn"
                  disabled={!!busy}
                  onClick={() =>
                    void run('reconcile', async () => {
                      const result = await post(
                        `/billing/orders/${pending.id}/reconcile`,
                      );
                      notify(
                        result.status === 'captured'
                          ? 'Captured payment confirmed.'
                          : 'No captured payment found. The existing order remains available.',
                      );
                    })
                  }
                >
                  <RefreshCw size={15} />
                  Reconcile
                </button>
              </div>
            </section>
          )}
          <div className="launch-billing-grid">
            <section>
              <div className="launch-plan-heading">
                <h2>A plan for your business</h2>
                <div className="launch-cycle" aria-label="Billing period">
                  {(['monthly', 'annual'] as const).map((value) => (
                    <button
                      key={value}
                      aria-pressed={cycle === value}
                      className={cycle === value ? 'active' : ''}
                      onClick={() => setCycle(value)}
                    >
                      {value === 'annual' ? 'Yearly · save 20%' : 'Monthly'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="launch-plan-grid">
                {pricingPlans.map((p) => (
                  <button
                    key={p.id}
                    className={`card launch-plan ${plan === p.id ? 'selected' : ''}`}
                    onClick={() => setPlan(p.id)}
                    aria-pressed={plan === p.id}
                  >
                    <div className="launch-plan-title">
                      <h3>{p.name}</h3>
                      {plan === p.id && <CheckCircle2 size={19} />}
                    </div>
                    <p>{p.description}</p>
                    <div className="launch-price">
                      {formatPlanPrice(
                        cycle === 'annual' ? p.annualMonthly : p.monthly,
                      )}
                      <small>/ month</small>
                    </div>
                    <small>
                      {cycle === 'annual'
                        ? `${formatPlanPrice(p.annualMonthly * 12)} billed yearly`
                        : 'Billed monthly'}{' '}
                      · before applicable tax
                    </small>
                    <ul>
                      {p.features.map((f) => (
                        <li key={f}>
                          <Check size={14} />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </button>
                ))}
              </div>
            </section>
            <section className="card launch-checkout">
              <span className="eyebrow">YOUR PLAN SUMMARY</span>
              <h2>{quote?.name || 'Preparing quote…'}</h2>
              {quoteError && <p className="notice error">{quoteError}</p>}
              {quote && (
                <>
                  <p>{quote.term} of workspace access</p>
                  <dl>
                    <div>
                      <dt>Plan amount</dt>
                      <dd>{money(quote.base)}</dd>
                    </div>
                    <div>
                      <dt>
                        {quote.taxConfigured
                          ? `Tax (${quote.taxRate}%)`
                          : 'Tax configuration'}
                      </dt>
                      <dd>
                        {quote.taxConfigured ? money(quote.tax) : 'Pending'}
                      </dd>
                    </div>
                    <div className="launch-total">
                      <dt>
                        {quote.taxConfigured ? 'Total payable' : 'Subtotal'}
                      </dt>
                      <dd>{money(quote.total)}</dd>
                    </div>
                  </dl>
                  {!quote.taxConfigured && (
                    <p className="launch-help">
                      The operator must set the applicable tax rate before
                      checkout is enabled.
                    </p>
                  )}
                  <button
                    className="btn full"
                    disabled={!!busy}
                    onClick={() =>
                      void run('preference', async () => {
                        await post('/billing/preference', {
                          planId: plan,
                          cycle,
                        });
                        notify(
                          'Plan preference saved. No charge or access change.',
                        );
                      })
                    }
                  >
                    {busy === 'preference' ? 'Saving…' : 'Save plan preference'}
                  </button>
                  <button
                    className="btn primary full"
                    disabled={
                      !!busy ||
                      !checkoutReady ||
                      !quote.taxConfigured ||
                      !!pending
                    }
                    onClick={() => void pay()}
                  >
                    <LockKeyhole size={16} />
                    {busy === 'checkout'
                      ? 'Opening checkout…'
                      : data.checkout.environment === 'test'
                        ? 'Open test checkout'
                        : 'Continue to payment'}
                  </button>
                </>
              )}
              <p className="launch-help">
                Manual renewal. No automatic debit. Access activates only after
                the server verifies full payment capture. Future renewals start
                after your current paid period ends.
              </p>
            </section>
          </div>
          <section className="card expansion-panel">
            <h2>Payment history</h2>
            {data.orders.length ? (
              <div className="studio-table-wrap">
                <table className="studio-table">
                  <thead>
                    <tr>
                      <th>Created</th>
                      <th>Plan / term</th>
                      <th>Environment</th>
                      <th>Total</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.orders.map((o: any) => (
                      <tr key={o.id}>
                        <td>{date(o.createdAt)}</td>
                        <td>
                          {o.quote.name}
                          <small>{o.quote.term}</small>
                        </td>
                        <td>{o.environment}</td>
                        <td>{money(o.quote.total)}</td>
                        <td>
                          <Pill
                            tone={o.status === 'captured' ? 'green' : 'orange'}
                          >
                            {o.status}
                          </Pill>
                        </td>
                        <td>
                          <button
                            className="text-button"
                            disabled={!!busy}
                            onClick={() =>
                              void run('reconcile', async () => {
                                const result = await post(
                                  `/billing/orders/${o.id}/reconcile`,
                                );
                                notify(
                                  `Provider check complete: ${result.status}.`,
                                );
                              })
                            }
                          >
                            Reconcile
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">
                No subscription payments yet. Saved preferences and trial access
                do not create payment records.
              </p>
            )}
            <details className="launch-details">
              <summary>Subscription activity ({data.events.length})</summary>
              {data.events.length ? (
                data.events.map((e: any) => (
                  <div className="launch-event" key={e.id}>
                    <strong>{e.type.replaceAll('_', ' ')}</strong>
                    <span>{e.detail || 'Provider event received'}</span>
                    <small>{new Date(e.at).toLocaleString('en-IN')}</small>
                  </div>
                ))
              ) : (
                <p className="muted">
                  Payment and plan events will appear here.
                </p>
              )}
            </details>
          </section>
        </>
      )}
    </div>
  );
}

export function IntegrationConsole() {
  const admin = ['org_admin', 'super_admin'].includes(
    SaaSStore.getSessionUser()?.role || '',
  );
  return admin ? (
    <AdminIntegrations />
  ) : (
    <p className="notice">
      Ask a workspace administrator to review server connection settings and run
      provider checks.
    </p>
  );
}
function AdminIntegrations() {
  const { data, error, refresh } = useRemote('/operations/integrations');
  const [busy, setBusy] = useState('');
  async function check(id: string) {
    setBusy(id);
    try {
      const result = await post(`/operations/integrations/${id}/check`);
      notify(result.detail, result.status === 'failed');
      await refresh();
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setBusy('');
    }
  }
  return (
    <div className="expansion-panel launch-page">
      {error && <p className="notice error">{error}</p>}
      {!data && !error && <p role="status">Checking configuration…</p>}
      {data && (
        <>
          <div className="launch-plan-heading">
            <div>
              <h2>Connections you can verify</h2>
              <p className="muted">
                Read-only checks confirm provider reachability without creating
                a payment or sending a message.
              </p>
            </div>
            <button
              className="btn"
              disabled={!!busy}
              onClick={() => void refresh().catch(() => {})}
            >
              <RefreshCw size={16} />
              Refresh
            </button>
          </div>
          <div className="launch-provider-grid">
            {data.entries.map((e: any) => {
              const last = data.tests.find((t: any) => t.providerId === e.id);
              return (
                <article key={e.id} className="card launch-provider">
                  <div className="launch-provider-heading">
                    <Plug size={22} />
                    <Pill
                      tone={
                        last?.status === 'failed'
                          ? 'orange'
                          : e.configured
                            ? 'green'
                            : 'orange'
                      }
                    >
                      {last?.status === 'failed'
                        ? 'Check failed'
                        : e.id === 'local-ocr'
                          ? 'Available locally'
                          : e.configured
                            ? 'Configured'
                            : 'Not connected'}
                    </Pill>
                  </div>
                  <h3>{e.name}</h3>
                  <small>
                    {e.provider}
                    {e.environment && e.configured
                      ? ` · ${e.environment} mode`
                      : ''}
                  </small>
                  {e.note && <p>{e.note}</p>}
                  {e.required.length > 0 && (
                    <details>
                      <summary>Server setup</summary>
                      <p className="launch-help">
                        Set these environment variables on the server:
                      </p>
                      <ul className="launch-env">
                        {e.required.map((v: string) => (
                          <li key={v}>
                            <code>{v}</code>
                          </li>
                        ))}
                      </ul>
                      {e.webhook && (
                        <p className="launch-help">
                          Webhook:{' '}
                          <code>
                            {data.origin ? data.origin : ''}
                            {e.webhook}
                          </code>
                          <br />
                          Events: {e.events.join(', ')}
                        </p>
                      )}
                      <p className="launch-help">
                        Restart the server after changing configuration. Keep
                        credentials out of the browser and source control.
                      </p>
                    </details>
                  )}
                  {last && (
                    <div className="launch-test-result">
                      <strong>{last.status.replaceAll('-', ' ')}</strong>
                      <p>{last.detail}</p>
                      <small>{new Date(last.at).toLocaleString('en-IN')}</small>
                    </div>
                  )}
                  {e.implemented && (
                    <button
                      className="btn"
                      disabled={!!busy || !e.configured}
                      onClick={() => void check(e.id)}
                    >
                      <ShieldCheck size={15} />
                      {busy === e.id
                        ? 'Checking…'
                        : e.id === 'local-ocr'
                          ? 'Check local runtime'
                          : 'Check connection'}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
          <section className="launch-readiness">
            <h3>Hosting readiness</h3>
            <ul>
              {data.checks.map((c: any) => (
                <li key={c.id}>
                  {c.ok ? (
                    <CheckCircle2 size={16} />
                  ) : (
                    <span className="launch-pending-dot" />
                  )}
                  <span>{c.label}</span>
                  <Pill tone={c.ok ? 'green' : 'orange'}>
                    {c.ok ? 'Ready' : 'Setup needed'}
                  </Pill>
                </li>
              ))}
            </ul>
            <p className="launch-help">{data.warning}</p>
          </section>
        </>
      )}
    </div>
  );
}

export function RecoveryConsole() {
  const { data, error, refresh } = useRemote('/operations/recovery');
  const [busy, setBusy] = useState(''),
    [verified, setVerified] = useState<Record<string, any>>({});
  async function create() {
    setBusy('create');
    try {
      await post('/operations/recovery');
      await refresh();
      notify(
        'Complete recovery bundle created with database and referenced GST originals.',
      );
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setBusy('');
    }
  }
  async function verify(id: string) {
    setBusy(id);
    try {
      const result = await post(`/operations/recovery/${id}/verify`);
      setVerified((old) => ({ ...old, [id]: result }));
      notify(
        `${result.checkedFiles} files verified against their stored checksums.`,
      );
    } catch (e: any) {
      setVerified((old) => ({ ...old, [id]: { verified: false } }));
      notify(e.message, true);
    } finally {
      setBusy('');
    }
  }
  return (
    <section className="card expansion-panel launch-page">
      <div className="launch-plan-heading">
        <div>
          <span className="eyebrow">COMPLETE RECOVERY</span>
          <h2>Your records and their originals</h2>
        </div>
        <button
          className="btn primary"
          disabled={!!busy || !data}
          onClick={() => void create()}
        >
          <Database size={16} />
          {busy === 'create' ? 'Creating bundle…' : 'Create recovery bundle'}
        </button>
      </div>
      <p className="muted">
        A consistent SQLite snapshot, referenced GST source documents, and a
        SHA-256 file manifest. Bundles stay in the private server data
        directory.
      </p>
      {error && <p className="notice error">{error}</p>}
      <div className="notice">
        <ShieldCheck size={20} />
        <span>
          Operator bundles include all workspaces. Keep an encrypted copy off
          this device. Restoration runs offline with an exact target
          confirmation and preserves the previous data folder.
        </span>
      </div>
      {data?.bundles.length ? (
        <div className="studio-table-wrap">
          <table className="studio-table">
            <thead>
              <tr>
                <th>Recovery bundle</th>
                <th>Created</th>
                <th>Files / size</th>
                <th>Integrity</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.bundles.map((b: any) => (
                <tr key={b.id}>
                  <td>
                    <strong className="launch-file-name">{b.id}</strong>
                  </td>
                  <td>{date(b.createdAt)}</td>
                  <td>
                    {b.fileCount} files
                    <small>{(b.bytes / 1048576).toFixed(2)} MB</small>
                  </td>
                  <td>
                    {verified[b.id] ? (
                      <Pill tone={verified[b.id].verified ? 'green' : 'orange'}>
                        {verified[b.id].verified ? 'Verified' : 'Check failed'}
                      </Pill>
                    ) : (
                      <span className="muted">Not checked this visit</span>
                    )}
                  </td>
                  <td>
                    <button
                      className="btn"
                      disabled={!!busy}
                      onClick={() => void verify(b.id)}
                    >
                      <ShieldCheck size={15} />
                      {busy === b.id ? 'Verifying…' : 'Verify files'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        data && (
          <p className="muted">
            Create your first complete recovery bundle before moving to another
            host.
          </p>
        )
      )}
      <details className="launch-details">
        <summary>Offline restore procedure</summary>
        <ol>
          <li>
            Create a complete bundle and copy the entire recovery folder to a
            safe location.
          </li>
          <li>
            Stop the application. Run the recovery CLI in verify mode, then
            restore without <code>--apply</code> for a dry run.
          </li>
          <li>
            Apply only after reviewing the target. The CLI requires{' '}
            <code>--confirm-target</code> with its exact absolute path.
          </li>
          <li>
            Restart and sign in again. Restore invalidates server sessions and
            secure sharing links.
          </li>
        </ol>
        <p className="launch-help">
          See LAUNCH_GUIDE.md for commands, deployment settings and limitations.
          Record-only exports in Settings are separate from a full restore
          bundle.
        </p>
      </details>
    </section>
  );
}
