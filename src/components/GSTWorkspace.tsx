import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpRight,
  Calculator,
  FileText,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { api, post, notify, SaaSStore } from '../utils/saasStore';
import { money } from '../utils/billing';
import { Dialog, Empty, Pill } from './StudioUI';
import {
  financialYear,
  GSTRow as Row,
  itcCheckKeys,
  taxHeads,
  taxSum,
  zeroTax,
} from '../../shared/gst';
import '../gst.css';
const titles: Record<string, string> = {
  'gst-overview': 'GST overview',
  'gst-upload': 'Purchase invoice upload',
  'gst-sales': 'Sales GST summary',
  'gst-2b': 'GSTR-2B reconciliation',
  'gst-calculator': 'GST calculator',
  'gst-gstr1': 'Quarterly GSTR-1',
  'gst-3b': 'GSTR-3B working',
  'gst-history': 'GST filing history',
};
const supplies = [
  'regular',
  'export_with_tax',
  'export_without_tax',
  'sez_with_tax',
  'sez_without_tax',
  'exempt',
  'nil',
  'non_gst',
  'deemed_export',
];
const pretty = (s: string) =>
  s.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
const today = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const Field = ({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) => (
  <label className="gst-field">
    <span>{label}</span>
    {children}
  </label>
);
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const template =
  'invoiceNumber,date,partyName,supplierGSTIN,taxable,CGST,SGST,IGST,cess,total,gstRate,HSN,placeOfSupply,description,documentType,lineNumber\r\n';

export function GSTWorkspace({
  page,
  navigate,
  selectInvoice,
}: {
  page: string;
  navigate: (p: string) => void;
  selectInvoice: (r: any) => void;
}) {
  const [boot, setBoot] = useState<Row | null>(null),
    [report, setReport] = useState<Row | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [registrationId, setReg] = useState('primary');
  const [fy, setFY] = useState(financialYear(today())),
    [kind, setKind] = useState('quarter'),
    [quarter, setQuarter] = useState(
      String(Math.floor(((new Date().getMonth() + 9) % 12) / 3) + 1),
    ),
    [month, setMonth] = useState(String(new Date().getMonth() + 1));
  const [search, setSearch] = useState(''),
    [profile, setProfile] = useState<Row | null>(null),
    [review, setReview] = useState<Row | null>(null),
    [entry, setEntry] = useState<Row | null>(null),
    [upload, setUpload] = useState<Row | null>(null),
    [returned, setReturned] = useState<Row | null>(null),
    [reconciliation, setReconciliation] = useState<Row | null>(null);
  const epoch = useRef(0),
    period = { fy, kind, quarter: Number(quarter), month: Number(month) },
    query = new URLSearchParams({
      registrationId,
      fy,
      kind,
      quarter,
      month,
    }).toString(),
    purpose =
      page === 'gst-2b' ? '2b' : page === 'gst-sales' ? 'sale' : 'purchase';
  const currentFilter = useRef({ registrationId, query });
  currentFilter.current = { registrationId, query };
  const load = async () => {
    const generation = ++epoch.current;
    const [b, r] = await Promise.all([
      api(
        `/gst/bootstrap?registrationId=${currentFilter.current.registrationId}`,
      ),
      api(`/gst/overview?${currentFilter.current.query}`),
    ]);
    if (generation === epoch.current) {
      setBoot(b);
      setReport(r);
    }
  };
  useEffect(() => {
    setError('');
    setReport(null);
    setReturned(null);
    load().catch((e) => setError(e.message));
    return () => {
      epoch.current++;
    };
  }, [query]);
  useEffect(() => {
    setReturned(null);
    setSearch('');
  }, [page]);
  useEffect(() => {
    if (
      !boot?.uploads.some((u: Row) =>
        ['Queued', 'Processing'].includes(u.status),
      )
    )
      return;
    const timer = setInterval(() => load().catch(() => {}), 2500);
    return () => clearInterval(timer);
  }, [boot?.uploads, query]);
  async function act(fn: () => Promise<any>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message);
      notify(e.message, true);
    } finally {
      setBusy(false);
    }
  }
  const registration = boot?.registrations.find(
      (r: Row) => r.id === registrationId,
    ),
    uploads =
      boot?.uploads.filter((u: Row) => u.registrationId === registrationId) ||
      [],
    entries =
      boot?.entries.filter((e: Row) => e.registrationId === registrationId) ||
      [];
  const documents = (report?.documents || []).filter((d: Row) =>
    `${d.number} ${d.party} ${d.partyGSTIN} ${d.supplyType} ${d.excludedReason || ''}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const openInvoice = async (invoiceId: string) => {
    await SaaSStore.refresh();
    const invoice = SaaSStore.getInvoices('all').find(
      (i) => i.id === invoiceId,
    );
    if (invoice) selectInvoice(invoice);
  };
  const prepare = async (type: string) =>
    act(async () =>
      setReturned(await post('/gst/returns', { registrationId, type, period })),
    );
  const exportReport = async (row: Row, format: string) =>
    act(async () => {
      const r = await fetch(
        `/api/gst/returns/${row.id}/export?format=${format}`,
        { credentials: 'same-origin' },
      );
      if (!r.ok) throw new Error((await r.json()).error || 'Export failed.');
      download(
        await r.blob(),
        `${row.type}-${row.period.start}-r${row.revision}-working.${format}`,
      );
      setReturned(await api(`/gst/returns/${row.id}`));
    });
  const exports = (row: Row | null, formats = ['xlsx', 'csv', 'pdf']) => (
    <div className="gst-actions">
      {formats.map((f) => (
        <button
          className="btn"
          disabled={!row || busy}
          key={f}
          onClick={() => exportReport(row!, f)}
        >
          <ArrowDownToLine size={15} />
          {f === 'xlsx'
            ? 'Download Excel'
            : f === 'pdf'
              ? 'PDF summary'
              : 'Download CSV'}
        </button>
      ))}
      <button className="btn" disabled title={boot?.portalSchema.reason}>
        GST Portal JSON unavailable
      </button>
    </div>
  );
  return (
    <div className="page-stack gst-workspace">
      <div className="page-heading">
        <div>
          <span className="eyebrow">GST MANAGEMENT · WORKING ESTIMATES</span>
          <h1>{titles[page]}</h1>
          <p>
            Your existing invoices, connected to a clear tax working and review
            trail.
          </p>
        </div>
        <div className="gst-actions">
          <button className="btn" disabled={busy} onClick={() => act(load)}>
            <RefreshCw size={16} />
            Refresh
          </button>
          <button
            className="btn"
            onClick={() => setProfile(registration || {})}
          >
            <ShieldCheck size={16} />
            GST profile
          </button>
        </div>
      </div>
      <section className="card gst-filters">
        <Field label="GST registration">
          <select
            value={registrationId}
            onChange={(e) => setReg(e.target.value)}
          >
            {boot?.registrations.map((r: Row) => (
              <option key={r.id} value={r.id}>
                {r.name} · {r.gstin || 'GSTIN needed'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Financial year">
          <input
            aria-label="GST financial year"
            value={fy}
            onChange={(e) => setFY(e.target.value)}
            placeholder="2026-27"
          />
        </Field>
        <Field label="View period">
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="quarter">Quarter</option>
            <option value="month">Month</option>
          </select>
        </Field>
        {kind === 'quarter' ? (
          <Field label="Quarter">
            <select
              value={quarter}
              onChange={(e) => setQuarter(e.target.value)}
            >
              {[
                'Q1 · April–June',
                'Q2 · July–September',
                'Q3 · October–December',
                'Q4 · January–March',
              ].map((s, i) => (
                <option key={s} value={i + 1}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="Month">
            <select value={month} onChange={(e) => setMonth(e.target.value)}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {new Date(2026, i, 1).toLocaleString('en-IN', {
                    month: 'long',
                  })}
                </option>
              ))}
            </select>
          </Field>
        )}
      </section>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {!report && !error && (
        <section className="card gst-panel" role="status">
          Loading your GST records…
        </section>
      )}
      {report && (
        <>
          {page === 'gst-overview' && (
            <>
              <div className="gst-metrics">
                {[
                  ['taxableSales', 'Total taxable sales'],
                  ['taxablePurchases', 'Total taxable purchases'],
                  ['outputGST', 'Output GST collected'],
                  ['purchaseGST', 'GST paid on purchases'],
                  ['eligibleITC', 'Eligible input tax credit'],
                  ['pendingITC', 'ITC pending verification'],
                  ['netLiability', 'Estimated net GST liability'],
                  ['additionalCash', 'Estimated additional cash payable'],
                ].map(([k, label]) => (
                  <section
                    className={`card gst-metric ${k === 'additionalCash' ? 'gst-highlight' : ''}`}
                    key={k}
                  >
                    <span>{label}</span>
                    <strong>{money(report.metrics[k])}</strong>
                    <small>{report.period.label}</small>
                  </section>
                ))}
              </div>
              <div className="gst-two">
                <section className="card gst-panel">
                  <h2>Sales & purchase activity</h2>
                  {report.months.length ? (
                    <div
                      className="gst-chart"
                      aria-label="Monthly taxable sales and purchases"
                    >
                      {report.months.map((r: Row) => {
                        const max = Math.max(
                          1,
                          ...report.months.flatMap((m: Row) => [
                            Math.abs(m.sales),
                            Math.abs(m.purchases),
                          ]),
                        );
                        return (
                          <div key={r.month}>
                            <span>{r.month}</span>
                            <div>
                              <div
                                className="gst-bar"
                                style={{
                                  width: `${Math.max(2, (Math.abs(r.sales) / max) * 100)}%`,
                                }}
                              />
                              <small>Sales {money(r.sales)}</small>
                              <div
                                className="gst-bar purchase"
                                style={{
                                  width: `${Math.max(2, (Math.abs(r.purchases) / max) * 100)}%`,
                                }}
                              />
                              <small>Purchases {money(r.purchases)}</small>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="muted">
                      No posted transactions in this period.
                    </p>
                  )}
                </section>
                <section className="card gst-panel">
                  <ShieldCheck size={25} />
                  <h2>Review before you claim</h2>
                  <p>
                    Uploading a purchase or matching GSTR-2B does not make ITC
                    eligible. Confirm statutory conditions in the purchase
                    review.
                  </p>
                  <div className="gst-balance">
                    <span>Excess available ITC</span>
                    <strong>{money(report.metrics.excessITC)}</strong>
                  </div>
                  <div className="gst-balance">
                    <span>Excess recorded cash</span>
                    <strong>{money(taxSum(report.heads.excessCash))}</strong>
                  </div>
                  <button className="btn" onClick={() => navigate('gst-2b')}>
                    Reconcile purchases
                    <ArrowUpRight size={15} />
                  </button>
                </section>
              </div>
              <TaxBreakdown report={report} />
              <div className="gst-actions">
                <button
                  className="btn primary"
                  onClick={() => setEntry({ kind: 'opening_credit' })}
                >
                  <Plus size={16} />
                  Record tax adjustment or payment
                </button>
                <button className="btn" onClick={() => navigate('gst-upload')}>
                  <Upload size={16} />
                  Review purchases
                </button>
              </div>
              <Validation report={report} />
              <section className="card gst-panel">
                <h2>Calculation explanations</h2>
                {report.explanations.map((s: string) => (
                  <p className="muted" key={s}>
                    {s}
                  </p>
                ))}
              </section>
              <section className="card gst-panel">
                <h2>Adjustments & payment history</h2>
                <div className="studio-table-wrap">
                  <table className="studio-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Kind / reference</th>
                        <th>Tax heads total</th>
                        <th>Reason</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entries.slice(0, 100).map((e: Row) => (
                        <tr key={e.id}>
                          <td>{e.date}</td>
                          <td>
                            {pretty(e.kind)}
                            <small>{e.reference}</small>
                          </td>
                          <td>{money(taxSum(e.taxes))}</td>
                          <td>{e.reason}</td>
                          <td>
                            {e.reversedBy ? (
                              <Pill>Reversed</Pill>
                            ) : (
                              <button
                                className="text-button"
                                onClick={() =>
                                  setEntry({
                                    reverseId: e.id,
                                    reference: e.reference,
                                  })
                                }
                              >
                                Reverse with reason
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!entries.length && (
                    <p className="muted">No GST adjustments recorded.</p>
                  )}
                </div>
              </section>
            </>
          )}
          {['gst-upload', 'gst-sales', 'gst-2b'].includes(page) && (
            <>
              <section className="card gst-panel">
                <div className="gst-section-head">
                  <div>
                    <h2>
                      {purpose === '2b'
                        ? 'Import a downloaded GSTR-2B statement'
                        : purpose === 'sale'
                          ? 'Existing sales are already connected'
                          : 'Add a purchase original'}
                    </h2>
                    <p className="muted">
                      {purpose === '2b'
                        ? 'Supported GSTN JSON, normalized CSV or XLSX. Confirm the statement period before comparing.'
                        : 'PDF text extraction and English OCR run locally. Reviewed imports become drafts in the existing invoice register.'}
                    </p>
                  </div>
                  <button
                    className="btn"
                    onClick={() =>
                      download(
                        new Blob([template], { type: 'text/csv' }),
                        'gst-import-template.csv',
                      )
                    }
                  >
                    CSV template
                  </button>
                </div>
                <div className="gst-upload-line">
                  <Upload size={26} />
                  <div>
                    <strong>
                      {purpose === '2b'
                        ? 'CSV, XLSX or supported GSTN JSON'
                        : 'PDF, JPG, PNG, XLSX or CSV'}
                    </strong>
                    <small>Up to 8 MB · private originals</small>
                  </div>
                  <label className="btn primary">
                    Choose document
                    <input
                      type="file"
                      aria-label="Upload GST document"
                      disabled={busy}
                      accept={
                        purpose === '2b'
                          ? '.csv,.xlsx,.json'
                          : '.pdf,.jpg,.jpeg,.png,.xlsx,.csv'
                      }
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        act(async () => {
                          if (file.size > 8 * 1024 * 1024)
                            throw new Error(
                              'Choose a document no larger than 8 MB.',
                            );
                          const base64 = await new Promise<string>(
                            (resolve, reject) => {
                              const reader = new FileReader();
                              reader.onload = () =>
                                resolve(String(reader.result).split(',')[1]);
                              reader.onerror = () =>
                                reject(new Error('File could not be read.'));
                              reader.readAsDataURL(file);
                            },
                          );
                          const r = await post('/gst/uploads', {
                            registrationId,
                            purpose,
                            name: file.name,
                            base64,
                          });
                          notify(
                            r.duplicate
                              ? 'This original is already in the upload history.'
                              : 'Document queued for local extraction.',
                          );
                        });
                      }}
                    />
                  </label>
                </div>
                <div className="studio-table-wrap">
                  <table className="studio-table">
                    <thead>
                      <tr>
                        <th>Document</th>
                        <th>Status</th>
                        <th>Added</th>
                        <th>Review</th>
                      </tr>
                    </thead>
                    <tbody>
                      {uploads
                        .filter((u: Row) => u.purpose === purpose)
                        .map((u: Row) => (
                          <tr key={u.id}>
                            <td>
                              {u.name}
                              <small>{u.error}</small>
                            </td>
                            <td>
                              <Pill>{u.status}</Pill>
                            </td>
                            <td>{u.createdAt.slice(0, 10)}</td>
                            <td>
                              {u.status === 'Review' && (
                                <button
                                  className="btn"
                                  onClick={() =>
                                    act(async () =>
                                      setUpload(
                                        await api(`/gst/uploads/${u.id}`),
                                      ),
                                    )
                                  }
                                >
                                  Review extraction
                                </button>
                              )}
                              {u.status === 'Failed' && (
                                <button
                                  className="btn"
                                  onClick={() =>
                                    act(() =>
                                      post(`/gst/uploads/${u.id}/retry`),
                                    )
                                  }
                                >
                                  Retry
                                </button>
                              )}
                              {u.status === 'Saved' && (
                                <button
                                  className="text-button"
                                  onClick={() =>
                                    openInvoice(u.linkedInvoiceIds[0])
                                  }
                                >
                                  Open saved invoice
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {!uploads.some((u: Row) => u.purpose === purpose) && (
                  <p className="muted">No uploads yet.</p>
                )}
              </section>
              {purpose !== '2b' && (
                <>
                  <div className="gst-section-head">
                    <h2>
                      {purpose === 'sale'
                        ? 'Outward supply register'
                        : 'Existing purchase register'}
                    </h2>
                    <button
                      className="btn"
                      onClick={() => setEntry({ kind: 'debit_note' })}
                    >
                      <Plus size={15} />
                      Linked note / amendment
                    </button>
                  </div>
                  <SearchBox value={search} set={setSearch} />
                  <DocumentTable
                    rows={documents.filter((d: Row) => d.direction === purpose)}
                    review={setReview}
                    open={openInvoice}
                  />
                  {purpose === 'sale' && <SectionSummary report={report} />}
                </>
              )}
              {purpose === '2b' && (
                <section className="card gst-panel">
                  <h2>Reconciliation history</h2>
                  <p className="muted">
                    Discrepancy reviews remain separate from ITC eligibility.
                    Earlier runs are preserved.
                  </p>
                  {boot?.reconciliations
                    .filter((r: Row) => r.registrationId === registrationId)
                    .map((r: Row) => (
                      <button
                        className="gst-history-row"
                        key={r.id}
                        onClick={() =>
                          act(async () =>
                            setReconciliation(
                              await api(`/gst/reconciliations/${r.id}`),
                            ),
                          )
                        }
                      >
                        <FileText size={18} />
                        <span>
                          {r.statementPeriod}
                          <small>
                            {r.count} comparisons · {r.createdAt.slice(0, 10)}
                          </small>
                        </span>
                        <Pill>{r.superseded ? 'Superseded' : 'Latest'}</Pill>
                        <ArrowUpRight size={15} />
                      </button>
                    ))}
                </section>
              )}
            </>
          )}
          {page === 'gst-calculator' && <CalculatorView act={act} />}
          {['gst-gstr1', 'gst-3b'].includes(page) && (
            <>
              <section className="card gst-panel">
                <div className="gst-section-head">
                  <div>
                    <h2>
                      {page === 'gst-gstr1'
                        ? 'Prepare outward supplies'
                        : 'Prepare liability & ITC working'}
                    </h2>
                    <p className="muted">
                      {registration?.scheme === 'qrmp'
                        ? 'QRMP registration · quarterly return preparation.'
                        : 'Monthly registration · quarterly previews remain working reports.'}{' '}
                      {report.period.start} to {report.period.end}
                    </p>
                  </div>
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      prepare(page === 'gst-gstr1' ? 'GSTR-1' : 'GSTR-3B')
                    }
                  >
                    Preview {page === 'gst-gstr1' ? 'GSTR-1' : 'GSTR-3B'}
                  </button>
                </div>
                {exports(
                  returned,
                  page === 'gst-gstr1'
                    ? ['xlsx', 'csv', 'pdf']
                    : ['xlsx', 'pdf'],
                )}
                <p className="notice">{boot?.portalSchema.reason}</p>
                {returned && (
                  <div className="gst-section-head">
                    <Pill>
                      {returned.type} · {returned.status} · r{returned.revision}
                    </Pill>
                    <button
                      className="text-button"
                      onClick={() => navigate('gst-history')}
                    >
                      Manage approval & filing
                      <ArrowUpRight size={15} />
                    </button>
                  </div>
                )}
              </section>
              {page === 'gst-gstr1' ? (
                <SectionSummary report={returned?.snapshot || report} />
              ) : (
                <TaxBreakdown report={returned?.snapshot || report} />
              )}
              <Validation
                report={returned?.snapshot || report}
                type={page === 'gst-gstr1' ? 'GSTR-1' : 'GSTR-3B'}
              />
              <SearchBox value={search} set={setSearch} />
              <DocumentTable
                rows={documents.filter(
                  (d: Row) => page === 'gst-3b' || d.direction === 'sale',
                )}
                review={setReview}
                open={openInvoice}
              />
            </>
          )}
          {page === 'gst-history' && (
            <>
              <section className="card gst-panel">
                <div className="gst-section-head">
                  <div>
                    <h2>Versioned return snapshots</h2>
                    <p className="muted">
                      Downloads record an export. Mark Filed only after actual
                      filing; ARN details are recorded manually.
                    </p>
                  </div>
                  <div className="gst-actions">
                    <button className="btn" onClick={() => prepare('GSTR-1')}>
                      New GSTR-1
                    </button>
                    <button className="btn" onClick={() => prepare('GSTR-3B')}>
                      New GSTR-3B
                    </button>
                  </div>
                </div>
                <div className="studio-table-wrap">
                  <table className="studio-table">
                    <thead>
                      <tr>
                        <th>Return / period</th>
                        <th>GSTIN</th>
                        <th>Net liability / ITC</th>
                        <th>Additional cash</th>
                        <th>Status</th>
                        <th>Filing reference</th>
                        <th>Review</th>
                      </tr>
                    </thead>
                    <tbody>
                      {boot?.returns
                        .filter((r: Row) => r.registrationId === registrationId)
                        .map((r: Row) => (
                          <tr key={r.id}>
                            <td>
                              <strong>{r.type}</strong>
                              <small>
                                {r.period.label} · r{r.revision}
                              </small>
                            </td>
                            <td>{r.gstin}</td>
                            <td>
                              {money(r.metrics.netLiability)}
                              <small>ITC {money(r.metrics.eligibleITC)}</small>
                            </td>
                            <td>{money(r.metrics.additionalCash)}</td>
                            <td>
                              <Pill>{r.status}</Pill>
                            </td>
                            <td>
                              {r.arn || 'Not recorded'}
                              <small>{r.filingDate}</small>
                            </td>
                            <td>
                              <button
                                className="btn"
                                onClick={() =>
                                  act(async () =>
                                    setReturned(
                                      await api(`/gst/returns/${r.id}`),
                                    ),
                                  )
                                }
                              >
                                Open snapshot
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {!boot?.returns.length && (
                  <Empty
                    title="No return snapshots yet"
                    text="Prepare GSTR-1 or GSTR-3B for a registration and period."
                  />
                )}
              </section>
              <section className="card gst-panel">
                <h2>GST audit trail</h2>
                {boot?.events.slice(0, 40).map((e: Row) => (
                  <div className="gst-audit" key={e.id}>
                    <span>{e.detail}</span>
                    <small>
                      {e.actor} ·{' '}
                      {new Date(e.createdAt).toLocaleString('en-IN')}
                    </small>
                  </div>
                ))}
              </section>
            </>
          )}
        </>
      )}
      {profile && (
        <ProfileDialog
          initial={profile}
          busy={busy}
          close={() => setProfile(null)}
          save={(v) =>
            act(async () => {
              await api(`/gst/registrations/${v.id}`, {
                method: 'PUT',
                body: JSON.stringify(v),
              });
              setReg(v.id);
              setProfile(null);
            })
          }
        />
      )}
      {review && (
        <ReviewDialog
          doc={review}
          registrations={boot?.registrations || []}
          busy={busy}
          close={() => setReview(null)}
          save={(v) =>
            act(async () => {
              await api(`/gst/invoices/${review.invoiceId}/meta`, {
                method: 'PUT',
                body: JSON.stringify(v),
              });
              setReview(null);
            })
          }
        />
      )}
      {entry && (
        <EntryDialog
          initial={entry}
          documents={boot?.documents || []}
          entries={entries}
          busy={busy}
          close={() => setEntry(null)}
          save={(v) =>
            act(async () => {
              if (v.reverseId)
                await post(`/gst/entries/${v.reverseId}/reverse`, v);
              else await post('/gst/entries', { ...v, registrationId });
              setEntry(null);
            })
          }
        />
      )}
      {upload && (
        <UploadReview
          value={upload}
          documents={boot?.documents || []}
          busy={busy}
          close={() => setUpload(null)}
          save={(v) =>
            act(async () => {
              if (upload.purpose === '2b')
                setReconciliation(
                  await post('/gst/reconciliations', {
                    ...v,
                    registrationId,
                    uploadId: upload.id,
                  }),
                );
              else {
                await post(`/gst/uploads/${upload.id}/commit`, v);
                await SaaSStore.refresh();
                notify(
                  'Reviewed original saved. New imports are drafts awaiting approval.',
                );
              }
              setUpload(null);
            })
          }
        />
      )}
      {reconciliation && (
        <ReconciliationDialog
          row={reconciliation}
          busy={busy}
          close={() => setReconciliation(null)}
          review={(matchId, reason, accepted) =>
            act(async () =>
              setReconciliation(
                await post(`/gst/reconciliations/${reconciliation.id}/review`, {
                  matchId,
                  reason,
                  accepted,
                }),
              ),
            )
          }
        />
      )}
      {returned && page === 'gst-history' && (
        <ReturnDialog
          row={returned}
          busy={busy}
          close={() => setReturned(null)}
          exports={exports(returned)}
          action={(action, v) =>
            act(async () =>
              setReturned(
                await post(`/gst/returns/${returned.id}/${action}`, v),
              ),
            )
          }
        />
      )}
    </div>
  );
}
function SearchBox({
  value,
  set,
}: {
  value: string;
  set: (s: string) => void;
}) {
  return (
    <label className="gst-search">
      <Search size={17} />
      <input
        aria-label="Search GST invoices"
        placeholder="Search invoice, party, GSTIN or classification…"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
function DocumentTable({
  rows,
  review,
  open,
}: {
  rows: Row[];
  review: (r: Row) => void;
  open: (id: string) => void;
}) {
  return (
    <section className="card">
      <div className="studio-table-wrap">
        <table className="studio-table">
          <thead>
            <tr>
              <th>Document / party</th>
              <th>Date / type</th>
              <th>Taxable</th>
              {taxHeads.map((h) => (
                <th key={h}>{h.toUpperCase()}</th>
              ))}
              <th>Review state</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 500).map((d) => (
              <tr key={d.id}>
                <td>
                  <button
                    className="text-button"
                    onClick={() => open(d.invoiceId)}
                  >
                    {d.number}
                  </button>
                  <small>
                    {d.party}
                    <br />
                    {d.partyGSTIN || 'Unregistered'}
                  </small>
                </td>
                <td>
                  {d.date}
                  <small>
                    {pretty(d.kind)} · {pretty(d.supplyType || 'regular')}
                  </small>
                </td>
                <td>{money(d.taxable * d.sign)}</td>
                {taxHeads.map((h) => (
                  <td key={h}>{money(d.taxes[h] * d.sign)}</td>
                ))}
                <td>
                  <Pill>
                    {d.included
                      ? d.direction === 'purchase'
                        ? d.meta.itcStatus || 'ITC pending'
                        : 'Included'
                      : d.excludedReason}
                  </Pill>
                  <small>{d.issues.join(' · ')}</small>
                </td>
                <td>
                  <button className="btn" onClick={() => review(d)}>
                    GST review
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <Empty
            title="No documents in this selection"
            text="Change the period or add an invoice. Existing posted records are connected automatically."
          />
        )}
        {rows.length > 500 && (
          <p className="notice">
            Showing 500 matches. Refine your search or export the complete
            register.
          </p>
        )}
      </div>
    </section>
  );
}
function TaxBreakdown({ report }: { report: Row }) {
  return (
    <section className="card gst-panel">
      <h2>Every tax head, explained</h2>
      <div className="studio-table-wrap">
        <table className="studio-table">
          <thead>
            <tr>
              <th>Calculation</th>
              {taxHeads.map((h) => (
                <th key={h}>{h.toUpperCase()}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[
              ['outward', 'Outward liability'],
              ['purchaseGST', 'Purchase GST (not eligibility)'],
              ['eligibleITC', 'Verified eligible ITC'],
              ['pendingITC', 'Pending verification'],
              ['ineligibleITC', 'Ineligible ITC'],
              ['openingITC', 'Opening credit'],
              ['reversals', 'ITC reversals'],
              ['liabilityAdjustments', 'Liability adjustments'],
              ['amendmentTaxes', 'Amendment deltas'],
              ['reservedCash', 'Assessed minimum cash'],
              ['reverseCharge', 'Reverse charge · cash only'],
              ['reversalShortfall', 'Reversals exceeding available credit'],
              ['netLiability', 'Estimated net liability'],
              ['payments', 'Recorded cash payments'],
              ['additionalCash', 'Additional cash required'],
              ['excessITC', 'Excess available ITC'],
              ['negativeLiability', 'Negative liability · separate review'],
              ['excessCash', 'Excess recorded cash'],
            ].map(([k, label]) => (
              <tr key={k}>
                <td>{label}</td>
                {taxHeads.map((h) => (
                  <td key={h}>{money(report.heads[k][h])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Credit utilization</h3>
      {report.utilisation.length ? (
        <div className="gst-utilisation">
          {report.utilisation.map((s: Row, i: number) => (
            <div key={i}>
              <span>
                {s.from.toUpperCase()} credit → {s.to.toUpperCase()} liability
              </span>
              <strong>{money(s.amount)}</strong>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">No credit utilized in this working.</p>
      )}
      <details>
        <summary>GSTR-3B section working</summary>
        <div className="studio-table-wrap">
          <table className="studio-table">
            <thead>
              <tr>
                <th>Section / working schedule</th>
                <th>Taxable</th>
                {taxHeads.map((h) => (
                  <th key={h}>{h.toUpperCase()}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(report.gstr3b || []).map((r: Row) => (
                <tr key={r.key}>
                  <td>
                    {r.key}
                    <small>{r.label}</small>
                  </td>
                  <td>{money(r.taxable)}</td>
                  {taxHeads.map((h) => (
                    <td key={h}>{money(r.taxes[h])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          This is a preparation schedule. Unmapped adjustments, ITC
          subcategories, section 3.2 special recipient categories and other
          applicable treatments require official return review.
        </p>
      </details>
    </section>
  );
}
function Validation({ report, type }: { report: Row; type?: string }) {
  const blocks = report.blockers.filter(
    (b: Row) => !type || b.scope === 'all' || b.scope === type,
  );
  return (
    <section className="card gst-panel">
      <div className="gst-section-head">
        <h2>Validation & calculation boundaries</h2>
        <Pill>{blocks.length} issues</Pill>
      </div>
      {blocks.length ? (
        <ul className="gst-issues">
          {blocks.slice(0, 50).map((b: Row, i: number) => (
            <li key={i}>{b.message}</li>
          ))}
        </ul>
      ) : (
        <p>No blocking source-data issues detected for this working.</p>
      )}
      {blocks.length > 50 && (
        <p>More issues are included in the report export.</p>
      )}
      {report.warnings.map((s: string) => (
        <p className="muted" key={s}>
          {s}
        </p>
      ))}
    </section>
  );
}
function SectionSummary({ report }: { report: Row }) {
  return (
    <section className="card gst-panel">
      <h2>GSTR-1 outward-supply sections</h2>
      <div className="gst-section-grid">
        {Object.entries(report.sections).map(([key, value]: [string, any]) => (
          <details key={key}>
            <summary>
              <span>{pretty(key)}</span>
              <Pill>{value.length}</Pill>
            </summary>
            {value.length ? (
              <div className="studio-table-wrap">
                <table className="studio-table">
                  <thead>
                    <tr>
                      <th>Reference</th>
                      <th>Taxable / count</th>
                      <th>GST & cess</th>
                    </tr>
                  </thead>
                  <tbody>
                    {value.slice(0, 100).map((d: Row, i: number) => (
                      <tr key={d.id || i}>
                        <td>
                          {d.number ||
                            d.hsnSac ||
                            d.reference ||
                            pretty(d.kind || '')}
                          <small>{d.party || d.reason}</small>
                        </td>
                        <td>
                          {key === 'DOCS'
                            ? `${d.issued} issued · ${d.cancelled} cancelled`
                            : money(
                                (d.taxable ?? d.taxableDelta ?? 0) *
                                  (d.sign || 1),
                              )}
                        </td>
                        <td>
                          {d.taxes
                            ? money(taxSum(d.taxes) * (d.sign || 1))
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">No records in this section.</p>
            )}
          </details>
        ))}
      </div>
      <p className="muted">
        IFF-furnished invoice rows are excluded from quarterly B2B/note
        sections. HSN and document summaries retain quarter activity. Special
        sections and amendments need official utility review.
      </p>
    </section>
  );
}

function ProfileDialog({
  initial,
  close,
  save,
  busy,
}: {
  initial: Row;
  close: () => void;
  save: (r: Row) => void;
  busy: boolean;
}) {
  const [v, set] = useState<Row>({
    ...initial,
    scheme: initial.scheme || 'monthly',
    rule86B: initial.rule86B || 'not_assessed',
  });
  const put = (k: string, x: any) => set({ ...v, [k]: x });
  return (
    <Dialog title="GST registration profile" onClose={close}>
      <form
        className="gst-form"
        onSubmit={(e) => {
          e.preventDefault();
          save(v);
        }}
      >
        <p className="muted">
          Configure filing frequency and cash restriction assessment before
          approval. Existing invoices default to primary.
        </p>
        {[
          ['id', 'Registration ID'],
          ['name', 'Business / branch name'],
          ['gstin', 'GSTIN'],
        ].map(([k, label]) => (
          <Field key={k} label={label}>
            <input
              required
              disabled={k === 'id' && !!initial.id && v.id === initial.id}
              value={v[k] || ''}
              onChange={(e) =>
                put(
                  k,
                  k === 'gstin' ? e.target.value.toUpperCase() : e.target.value,
                )
              }
            />
          </Field>
        ))}
        <Field label="Filing scheme">
          <select
            value={v.scheme}
            onChange={(e) => put('scheme', e.target.value)}
          >
            <option value="monthly">Monthly</option>
            <option value="qrmp">QRMP · quarterly</option>
          </select>
        </Field>
        <Field label="Rule 86B assessment">
          <select
            value={v.rule86B}
            onChange={(e) => put('rule86B', e.target.value)}
          >
            <option value="not_assessed">Not assessed</option>
            <option value="applies">Applies · threshold / minimum cash</option>
            <option value="exempt">
              Does not restrict credit · evidence required
            </option>
          </select>
        </Field>
        <Field label="Assessment basis / evidence">
          <textarea
            value={v.rule86BReason || ''}
            onChange={(e) => put('rule86BReason', e.target.value)}
          />
        </Field>
        <div className="gst-actions">
          <button className="btn primary" disabled={busy}>
            Save profile
          </button>
          <button
            type="button"
            className="btn"
            onClick={() =>
              set({
                id: '',
                name: '',
                gstin: '',
                scheme: 'monthly',
                rule86B: 'not_assessed',
              })
            }
          >
            Add another GSTIN
          </button>
        </div>
      </form>
    </Dialog>
  );
}
function ReviewDialog({
  doc,
  registrations,
  close,
  save,
  busy,
}: {
  doc: Row;
  registrations: Row[];
  close: () => void;
  save: (r: Row) => void;
  busy: boolean;
}) {
  const [v, set] = useState<Row>({
    ...doc.meta,
    documentId: doc.id,
    registrationId: doc.registrationId || 'primary',
    supplyType: doc.supplyType || 'regular',
    placeOfSupply: doc.pos || '',
    reverseCharge: !!doc.reverseCharge,
    itcStatus: doc.meta.itcStatus || 'pending',
    claimDate: doc.meta.claimDate || doc.date,
  });
  const put = (k: string, x: any) => set({ ...v, [k]: x });
  return (
    <Dialog title={`GST review · ${doc.number}`} onClose={close} wide>
      <form
        className="gst-form"
        onSubmit={(e) => {
          e.preventDefault();
          save(v);
        }}
      >
        <p className="notice">
          This changes GST metadata. Edit original amounts in the existing
          invoice register. Filed source records are protected.
        </p>
        <div className="gst-form-grid">
          <Field label="Registration">
            <select
              value={v.registrationId}
              onChange={(e) => put('registrationId', e.target.value)}
            >
              {registrations.map((r) => (
                <option value={r.id} key={r.id}>
                  {r.name} · {r.gstin}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Supply classification">
            <select
              value={v.supplyType}
              onChange={(e) => put('supplyType', e.target.value)}
            >
              {supplies.map((s) => (
                <option value={s} key={s}>
                  {pretty(s)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Place of supply · state code">
            <input
              maxLength={2}
              value={v.placeOfSupply}
              onChange={(e) => put('placeOfSupply', e.target.value)}
            />
          </Field>
          <Field label="Supplier invoice number (purchase)">
            <input
              value={v.documentNumber || ''}
              onChange={(e) => put('documentNumber', e.target.value)}
            />
          </Field>
        </div>
        <label className="gst-check">
          <input
            type="checkbox"
            checked={v.reverseCharge}
            onChange={(e) => put('reverseCharge', e.target.checked)}
          />
          Reverse-charge supply
        </label>
        {doc.direction === 'purchase' && (
          <>
            <h3>Separate ITC eligibility review</h3>
            <div className="gst-form-grid">
              <Field label="ITC status">
                <select
                  value={v.itcStatus}
                  onChange={(e) => put('itcStatus', e.target.value)}
                >
                  <option value="pending">Pending verification</option>
                  <option value="eligible">Eligible after review</option>
                  <option value="ineligible">Ineligible</option>
                </select>
              </Field>
              <Field label="ITC claim date">
                <input
                  type="date"
                  required
                  value={v.claimDate}
                  onChange={(e) => put('claimDate', e.target.value)}
                />
              </Field>
              <Field label="Statutory exception">
                <select
                  value={v.exception || ''}
                  onChange={(e) => put('exception', e.target.value)}
                >
                  <option value="">No exception</option>
                  <option value="import">Import</option>
                  <option value="rcm">Reverse charge</option>
                  <option value="isd">ISD</option>
                </select>
              </Field>
            </div>
            <div className="gst-checks">
              {itcCheckKeys.map((k) => (
                <label className="gst-check" key={k}>
                  <input
                    type="checkbox"
                    checked={v.checks?.[k] === true}
                    onChange={(e) =>
                      put('checks', { ...v.checks, [k]: e.target.checked })
                    }
                  />
                  {
                    {
                      invoiceHeld: 'Valid tax invoice held',
                      goodsReceived: 'Goods / services received',
                      businessUse: 'Business use confirmed',
                      supplierCompliance:
                        'Supplier compliance conditions checked',
                      notBlocked: 'Not blocked under section 17(5)',
                      withinTimeLimit: 'Within statutory claim time limit',
                      paymentCondition: 'Payment / reversal conditions checked',
                    }[k]
                  }
                </label>
              ))}
              {[
                ['in2B', 'Confirmed in applicable GSTR-2B'],
                [
                  'rcmPaid',
                  'Reverse-charge tax separately paid (if applicable)',
                ],
              ].map(([k, label]) => (
                <label className="gst-check" key={k}>
                  <input
                    type="checkbox"
                    checked={v[k] === true}
                    onChange={(e) => put(k, e.target.checked)}
                  />
                  {label}
                </label>
              ))}
            </div>
            <Field label="Evidence / statutory exception reference">
              <textarea
                value={v.evidence || ''}
                onChange={(e) => put('evidence', e.target.value)}
              />
            </Field>
          </>
        )}
        {doc.direction === 'sale' && (
          <div className="gst-form-grid">
            <Field label="Already furnished through IFF · month">
              <input
                type="month"
                value={v.iffPeriod || ''}
                onChange={(e) => put('iffPeriod', e.target.value)}
              />
            </Field>
            <Field label="IFF furnishing reference">
              <input
                value={v.iffReference || ''}
                onChange={(e) => put('iffReference', e.target.value)}
              />
            </Field>
            <Field label="E-commerce operator GSTIN">
              <input
                value={v.ecoGSTIN || ''}
                onChange={(e) => put('ecoGSTIN', e.target.value.toUpperCase())}
              />
            </Field>
          </div>
        )}
        <Field label="Review reason / notes">
          <textarea
            required
            value={v.reason || ''}
            onChange={(e) => put('reason', e.target.value)}
          />
        </Field>
        <button className="btn primary" disabled={busy}>
          Save reviewed metadata
        </button>
      </form>
    </Dialog>
  );
}
function EntryDialog({
  initial,
  documents,
  entries,
  close,
  save,
  busy,
}: {
  initial: Row;
  documents: Row[];
  entries: Row[];
  close: () => void;
  save: (r: Row) => void;
  busy: boolean;
}) {
  const [v, set] = useState<Row>({
    date: today(),
    taxes: zeroTax(),
    requestKey: crypto.randomUUID(),
    ...initial,
  });
  const put = (k: string, x: any) => set({ ...v, [k]: x }),
    note = ['credit_note', 'debit_note'].includes(v.kind);
  return (
    <Dialog
      title={
        v.reverseId ? `Reverse ${v.reference}` : 'GST adjustment / payment'
      }
      onClose={close}
      wide
    >
      <form
        className="gst-form"
        onSubmit={(e) => {
          e.preventDefault();
          save(v);
        }}
      >
        {!v.reverseId && (
          <>
            <p className="notice">
              These entries affect GST working. Inventory returns and refunds
              use Credit notes & returns. Do not record the same note twice.
            </p>
            <div className="gst-form-grid">
              <Field label="Entry kind">
                <select
                  value={v.kind}
                  onChange={(e) => put('kind', e.target.value)}
                >
                  {[
                    'opening_credit',
                    'itc_reversal',
                    'reverse_charge',
                    'liability_adjustment',
                    'cash_payment',
                    'credit_note',
                    'debit_note',
                    'amendment',
                    'advance_received',
                    'advance_adjustment',
                  ].map((s) => (
                    <option value={s} key={s}>
                      {pretty(s)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Effective date">
                <input
                  type="date"
                  required
                  value={v.date}
                  onChange={(e) => put('date', e.target.value)}
                />
              </Field>
              <Field label="Reference / note number / challan">
                <input
                  required
                  value={v.reference || ''}
                  onChange={(e) => put('reference', e.target.value)}
                />
              </Field>
              {['credit_note', 'debit_note', 'amendment'].includes(v.kind) && (
                <Field label="Original invoice">
                  <select
                    required
                    value={v.invoiceId || ''}
                    onChange={(e) => put('invoiceId', e.target.value)}
                  >
                    <option value="">Choose posted source</option>
                    {documents
                      .filter((d) => d.included && d.kind === 'invoice')
                      .map((d) => (
                        <option value={d.invoiceId} key={d.id}>
                          {d.number} · {d.party}
                        </option>
                      ))}
                  </select>
                </Field>
              )}
              {(note || v.kind === 'amendment') && (
                <Field label={note ? 'Taxable value' : 'Signed taxable delta'}>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={note ? (v.taxable ?? '') : (v.taxableDelta ?? '')}
                    onChange={(e) =>
                      put(note ? 'taxable' : 'taxableDelta', e.target.value)
                    }
                  />
                </Field>
              )}
              {note &&
                [
                  ['rate', 'GST rate %'],
                  ['hsn', 'HSN / SAC'],
                  ['total', 'Note total'],
                ].map(([k, label]) => (
                  <Field key={k} label={label}>
                    <input
                      required
                      type={k === 'hsn' ? 'text' : 'number'}
                      step="0.01"
                      value={v[k] ?? ''}
                      onChange={(e) => put(k, e.target.value)}
                    />
                  </Field>
                ))}
              {taxHeads.map((h) => (
                <Field key={h} label={`${h.toUpperCase()} amount`}>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={v.taxes[h]}
                    onChange={(e) =>
                      put('taxes', { ...v.taxes, [h]: e.target.value })
                    }
                  />
                </Field>
              ))}
              {v.kind === 'liability_adjustment' && (
                <Field label="Linked advance (if applicable)">
                  <select
                    value={v.advanceId || ''}
                    onChange={(e) => put('advanceId', e.target.value)}
                  >
                    <option value="">No advance link</option>
                    {entries
                      .filter(
                        (e) => e.kind.startsWith('advance_') && !e.reversedBy,
                      )
                      .map((e) => (
                        <option value={e.id} key={e.id}>
                          {e.reference} · {e.date}
                        </option>
                      ))}
                  </select>
                </Field>
              )}
            </div>
            {v.kind === 'cash_payment' && (
              <label className="gst-check">
                <input
                  type="checkbox"
                  required
                  checked={v.confirmed || false}
                  onChange={(e) => put('confirmed', e.target.checked)}
                />
                I confirm this challan/payment was actually paid.
              </label>
            )}
          </>
        )}
        <Field label="Reason / supporting evidence">
          <textarea
            required
            minLength={8}
            value={v.reason || ''}
            onChange={(e) => put('reason', e.target.value)}
          />
        </Field>
        <button className="btn primary" disabled={busy}>
          {v.reverseId ? 'Record reversal' : 'Save adjustment'}
        </button>
      </form>
    </Dialog>
  );
}

function UploadReview({
  value,
  documents,
  close,
  save,
  busy,
}: {
  value: Row;
  documents: Row[];
  close: () => void;
  save: (r: Row) => void;
  busy: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(value.candidates || []),
    [index, setIndex] = useState(0),
    [confirmed, setConfirmed] = useState(false),
    [link, setLink] = useState(''),
    [statementPeriod, setMonth] = useState(today().slice(0, 7));
  const r = rows[index] || {},
    put = (k: string, v: any) =>
      setRows((current) =>
        current.map((r, i) => (i === index ? { ...r, [k]: v } : r)),
      );
  return (
    <Dialog title={`Review extraction · ${value.name}`} onClose={close} wide>
      <form
        className="gst-form"
        onSubmit={(e) => {
          e.preventDefault();
          save({
            candidates: rows,
            reviewed: confirmed,
            linkInvoiceId: link || undefined,
            statementPeriod,
          });
        }}
      >
        <div className="gst-section-head">
          <Pill>{value.method}</Pill>
          <a
            className="btn"
            href={`/api/gst/uploads/${value.id}/original`}
            target="_blank"
            rel="noreferrer"
          >
            Download private original
          </a>
        </div>
        <p className="notice">
          Extraction is a suggestion. Check numbers, dates, GSTIN, tax heads and
          totals against the original. ITC is not automatically claimed.
        </p>
        {value.purpose === '2b' ? (
          <>
            <Field label="GSTR-2B tax period">
              <input
                type="month"
                required
                value={statementPeriod}
                onChange={(e) => setMonth(e.target.value)}
              />
            </Field>
            <p>
              {rows.length} statement rows parsed. Supplier invoice dates may
              belong to earlier periods.
            </p>
            <div className="studio-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>GSTIN / invoice</th>
                    <th>Date</th>
                    <th>Taxable</th>
                    <th>GST & cess</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 100).map((c, i) => (
                    <tr key={i}>
                      <td>
                        {c.gstin}
                        <small>{c.number}</small>
                      </td>
                      <td>{c.date}</td>
                      <td>{money(c.taxable || 0)}</td>
                      <td>{money(taxSum(c.taxes))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted">
              If a statement is incorrect, correct the source CSV/XLSX and
              reimport. Original GSTN JSON values are preserved.
            </p>
          </>
        ) : (
          <>
            <Field label="Link original to an existing invoice instead">
              <select value={link} onChange={(e) => setLink(e.target.value)}>
                <option value="">Create reviewed draft invoice(s)</option>
                {documents
                  .filter(
                    (d) =>
                      d.direction === value.purpose && d.kind === 'invoice',
                  )
                  .map((d) => (
                    <option value={d.invoiceId} key={d.id}>
                      {d.number} · {d.party}
                    </option>
                  ))}
              </select>
            </Field>
            {!link && (
              <>
                <div className="gst-section-head">
                  <h3>
                    Invoice {index + 1} of {rows.length}
                  </h3>
                  <div className="gst-actions">
                    <button
                      className="btn"
                      type="button"
                      disabled={index === 0}
                      onClick={() => setIndex((i) => i - 1)}
                    >
                      Previous
                    </button>
                    <button
                      className="btn"
                      type="button"
                      disabled={index >= rows.length - 1}
                      onClick={() => setIndex((i) => i + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
                {r.warnings?.map((s: string, i: number) => (
                  <p className="notice" key={i}>
                    {s}
                  </p>
                ))}
                <div className="gst-form-grid">
                  {[
                    ['number', 'Invoice number'],
                    ['date', 'Invoice date'],
                    ['party', 'Supplier / customer name'],
                    ['gstin', 'Party GSTIN'],
                    ['pos', 'Place of supply · state code'],
                    ['taxable', 'Taxable amount'],
                    ['rate', 'GST rate %'],
                    ['hsn', 'HSN / SAC'],
                    ['total', 'Invoice total'],
                    ['roundOff', 'Round-off (signed)'],
                  ].map(([k, label]) => (
                    <Field key={k} label={label}>
                      <input
                        type={
                          k === 'date'
                            ? 'date'
                            : ['taxable', 'rate', 'total', 'roundOff'].includes(
                                  k,
                                )
                              ? 'number'
                              : 'text'
                        }
                        step="0.01"
                        required={
                          !['gstin', 'roundOff'].includes(k) &&
                          !(r.items?.length && ['rate', 'hsn'].includes(k))
                        }
                        value={r[k] ?? ''}
                        onChange={(e) => put(k, e.target.value)}
                      />
                    </Field>
                  ))}
                  {taxHeads.map((h) => (
                    <Field label={h.toUpperCase()} key={h}>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={r.taxes?.[h] ?? 0}
                        onChange={(e) =>
                          put('taxes', { ...r.taxes, [h]: e.target.value })
                        }
                      />
                    </Field>
                  ))}
                  <Field label="Document type">
                    <select
                      value={r.kind || 'invoice'}
                      onChange={(e) => put('kind', e.target.value)}
                    >
                      <option value="invoice">Invoice · saved as draft</option>
                      <option value="credit_note">
                        Credit note · linked GST adjustment
                      </option>
                      <option value="debit_note">
                        Debit note · linked GST adjustment
                      </option>
                    </select>
                  </Field>
                  {r.kind && r.kind !== 'invoice' && (
                    <Field label="Posted original invoice">
                      <select
                        required
                        value={r.invoiceId || ''}
                        onChange={(e) => put('invoiceId', e.target.value)}
                      >
                        <option value="">Choose original</option>
                        {documents
                          .filter(
                            (d) =>
                              d.included &&
                              d.kind === 'invoice' &&
                              d.direction === value.purpose,
                          )
                          .map((d) => (
                            <option value={d.invoiceId} key={d.id}>
                              {d.number} · {d.party}
                            </option>
                          ))}
                      </select>
                    </Field>
                  )}
                  <Field label="Supply type">
                    <select
                      value={r.supplyType || 'regular'}
                      onChange={(e) => put('supplyType', e.target.value)}
                    >
                      {supplies.map((s) => (
                        <option value={s} key={s}>
                          {pretty(s)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <label className="gst-check">
                  <input
                    type="checkbox"
                    checked={r.reverseCharge === true}
                    onChange={(e) => put('reverseCharge', e.target.checked)}
                  />
                  Reverse charge
                </label>
                <Field label="Description">
                  <input
                    value={r.description || ''}
                    onChange={(e) => put('description', e.target.value)}
                  />
                </Field>
                <details>
                  <summary>Multi-rate line items (optional)</summary>
                  <p className="muted">
                    Array of objects with description, hsn, rate, taxable and
                    taxes (cgst, sgst, igst, cess). Empty uses the single line
                    above.
                  </p>
                  <textarea
                    className="gst-json"
                    key={index}
                    defaultValue={
                      r.items ? JSON.stringify(r.items, null, 2) : ''
                    }
                    onBlur={(e) => {
                      try {
                        put(
                          'items',
                          e.target.value.trim()
                            ? JSON.parse(e.target.value)
                            : undefined,
                        );
                        e.target.setCustomValidity('');
                      } catch {
                        e.target.setCustomValidity(
                          'Enter valid JSON line items.',
                        );
                      }
                    }}
                  />
                </details>
              </>
            )}
          </>
        )}
        {value.extractedText && (
          <details>
            <summary>Extracted text for comparison</summary>
            <pre className="gst-extracted">{value.extractedText}</pre>
          </details>
        )}
        <label className="gst-check">
          <input
            type="checkbox"
            required
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          I reviewed all {rows.length}{' '}
          {value.purpose === '2b'
            ? 'statement rows and the tax period'
            : 'invoice values or the selected existing invoice link'}{' '}
          against the original.
        </label>
        <button className="btn primary" disabled={busy || !confirmed}>
          {value.purpose === '2b'
            ? 'Run reconciliation'
            : link
              ? 'Link original; preserve invoice values'
              : 'Save reviewed records'}
        </button>
      </form>
    </Dialog>
  );
}
function ReconciliationDialog({
  row,
  busy,
  close,
  review,
}: {
  row: Row;
  busy: boolean;
  close: () => void;
  review: (id: string, reason: string, accepted: boolean) => void;
}) {
  const [selected, set] = useState(''),
    [reason, setReason] = useState(''),
    [filter, setFilter] = useState('All');
  return (
    <Dialog
      title={`GSTR-2B reconciliation · ${row.statementPeriod}`}
      onClose={close}
      wide
    >
      <div className="gst-form">
        <Field label="Comparison status">
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            {[
              'All',
              'Matched',
              'Missing in GSTR-2B',
              'Missing in Purchase Register',
              'Amount Mismatch',
              'Duplicate',
              'Ineligible ITC',
              'Needs Review',
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <div className="studio-table-wrap">
          <table className="studio-table">
            <thead>
              <tr>
                <th>Invoice / GSTIN</th>
                <th>Status</th>
                <th>Books / statement date</th>
                <th>Taxable variance</th>
                <th>Tax variance</th>
                <th>Review</th>
              </tr>
            </thead>
            <tbody>
              {row.matches
                .filter((m: Row) => filter === 'All' || m.status === filter)
                .map((m: Row) => (
                  <tr key={m.id}>
                    <td>
                      {m.number}
                      <small>{m.gstin}</small>
                    </td>
                    <td>
                      <Pill>{m.status}</Pill>
                    </td>
                    <td>
                      {m.book?.date || '—'}
                      <small>{m.statement?.date || '—'}</small>
                    </td>
                    <td>{m.variance ? money(m.variance.taxable) : '—'}</td>
                    <td>
                      {m.variance
                        ? taxHeads
                            .map(
                              (h) =>
                                `${h.toUpperCase()} ${money(m.variance[h])}`,
                            )
                            .join(' · ')
                        : '—'}
                    </td>
                    <td>
                      {m.review && (
                        <small>
                          {m.review.accepted
                            ? 'Accepted discrepancy'
                            : 'Correction required'}
                          : {m.review.reason}
                        </small>
                      )}
                      <button
                        className="text-button"
                        disabled={row.superseded}
                        onClick={() => {
                          set(m.id);
                          setReason(m.review?.reason || '');
                        }}
                      >
                        Review discrepancy
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {selected && (
          <form
            className="gst-form"
            onSubmit={(e) => {
              e.preventDefault();
              review(selected, reason, true);
            }}
          >
            <strong>
              Review: {row.matches.find((m: Row) => m.id === selected)?.number}
            </strong>
            <Field label="Adjustment evidence / reason">
              <textarea
                required
                minLength={8}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <p className="muted">
              This records a review decision. Correct source invoices or add
              linked GST adjustments as needed. ITC needs its own eligibility
              review.
            </p>
            <div className="gst-actions">
              <button className="btn primary" disabled={busy}>
                Accept discrepancy with evidence
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy || reason.length < 8}
                onClick={() => review(selected, reason, false)}
              >
                Needs correction
              </button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
function ReturnDialog({
  row,
  close,
  action,
  busy,
  exports,
}: {
  row: Row;
  close: () => void;
  action: (s: string, v: Row) => void;
  busy: boolean;
  exports: React.ReactNode;
}) {
  const [reason, setReason] = useState(''),
    [filingDate, setDate] = useState(today()),
    [arn, setARN] = useState(''),
    [confirmed, setConfirmed] = useState(false);
  const transitions: Record<string, string[]> = {
    Draft: ['Under Review'],
    'Under Review': ['Draft', 'Approved'],
    Approved: ['Draft'],
    Exported: ['Draft', 'Filed'],
    Filed: ['Amended'],
    Amended: [],
  };
  return (
    <Dialog
      title={`${row.type} · ${row.period.label} · revision ${row.revision}`}
      onClose={close}
      wide
    >
      <div className="gst-form">
        <div className="gst-section-head">
          <Pill>{row.status}</Pill>
          <span>{row.gstin}</span>
        </div>
        <p className="notice">
          {row.filingVerification ||
            'Working statement. This application does not submit returns to GSTN.'}
          {row.arn && ` · ${row.arn} · ${row.filingDate}`}
        </p>
        {exports}
        <p className="muted">
          Portal JSON is disabled because a validated official schema is not
          bundled.
        </p>
        <div className="gst-return-metrics">
          <span>
            Net liability
            <strong>{money(row.snapshot.metrics.netLiability)}</strong>
          </span>
          <span>
            Verified ITC
            <strong>{money(row.snapshot.metrics.eligibleITC)}</strong>
          </span>
          <span>
            Additional cash
            <strong>{money(row.snapshot.metrics.additionalCash)}</strong>
          </span>
        </div>
        <Validation report={row.snapshot} type={row.type} />
        {['Draft', 'Under Review'].includes(row.status) && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => action('refresh', {})}
          >
            <RefreshCw size={15} />
            Refresh from source records
          </button>
        )}
        <Field label="Review / status-change reason">
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        {row.status === 'Exported' && (
          <>
            <div className="gst-form-grid">
              <Field label="Actual filing date">
                <input
                  type="date"
                  max={today()}
                  value={filingDate}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>
              <Field label="ARN · 15 characters">
                <input
                  value={arn}
                  maxLength={15}
                  onChange={(e) => setARN(e.target.value.toUpperCase())}
                />
              </Field>
            </div>
            <label className="gst-check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              I confirm this return was actually filed outside this application.
            </label>
          </>
        )}
        <div className="gst-actions">
          {transitions[row.status]?.map((s) => (
            <button
              className="btn primary"
              key={s}
              disabled={
                busy ||
                reason.length < 8 ||
                (s === 'Filed' && (!confirmed || arn.length !== 15))
              }
              onClick={() =>
                action('transition', {
                  status: s,
                  reason,
                  filingDate,
                  arn,
                  confirmed,
                })
              }
            >
              {s === 'Amended' ? 'Create amendment revision' : `Move to ${s}`}
            </button>
          ))}
        </div>
        <details>
          <summary>Snapshot tax breakdown</summary>
          <TaxBreakdown report={row.snapshot} />
          {row.type === 'GSTR-1' && <SectionSummary report={row.snapshot} />}
        </details>
        <details>
          <summary>Snapshot history & downloads</summary>
          {row.history.map((h: Row, i: number) => (
            <p key={i}>
              {h.at} · {h.actor} · {h.action || h.status} · {h.reason}
            </p>
          ))}
          {row.exports.map((e: Row) => (
            <p key={e.id}>
              {e.at} · {e.name} · {e.actor}
              <small className="gst-hash">SHA-256 {e.sha256}</small>
            </p>
          ))}
        </details>
      </div>
    </Dialog>
  );
}
function CalculatorView({ act }: { act: (fn: () => Promise<any>) => void }) {
  const [v, set] = useState<Row>({
      amount: '',
      rate: 18,
      cessRate: 0,
      inclusive: false,
      interstate: false,
    }),
    [result, setResult] = useState<Row | null>(null),
    put = (k: string, x: any) => set({ ...v, [k]: x });
  return (
    <section className="card gst-panel">
      <h2>Inclusive or exclusive GST</h2>
      <p className="muted">
        Decimal arithmetic with separate tax heads and ad-valorem cess. Select
        the actual rate applicable to your supply.
      </p>
      <form
        className="gst-form"
        onSubmit={(e) => {
          e.preventDefault();
          act(async () => setResult(await post('/gst/calculator', v)));
        }}
      >
        <div className="gst-form-grid">
          {[
            ['amount', 'Amount (INR)'],
            ['rate', 'GST rate %'],
            ['cessRate', 'Ad-valorem cess %'],
          ].map(([k, label]) => (
            <Field key={k} label={label}>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={v[k]}
                onChange={(e) => put(k, e.target.value)}
              />
            </Field>
          ))}
        </div>
        {[
          ['inclusive', 'Amount includes tax'],
          ['interstate', 'Interstate supply (IGST)'],
        ].map(([k, label]) => (
          <label className="gst-check" key={k}>
            <input
              type="checkbox"
              checked={v[k]}
              onChange={(e) => put(k, e.target.checked)}
            />
            {label}
          </label>
        ))}
        <button className="btn primary">
          <Calculator size={16} />
          Calculate GST
        </button>
      </form>
      {result && (
        <div className="gst-calculator-result">
          <div className="gst-return-metrics">
            {['taxable', ...taxHeads, 'total'].map((k) => (
              <span key={k}>
                {pretty(k).toUpperCase()}
                <strong>{money(result[k])}</strong>
              </span>
            ))}
          </div>
          <p>{result.explanation}</p>
        </div>
      )}
    </section>
  );
}
