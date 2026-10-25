import React, { useEffect, useState } from "react";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarClock,
  Check,
  Copy,
  Globe,
  KeyRound,
  Link,
  Plus,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { api, post, SaaSStore, notify } from "../utils/saasStore";
import { money, today, outstanding } from "../utils/billing";
import { Dialog, Empty, Pill, Brand } from "./StudioUI";
import { downloadInvoicePDF } from "../utils/helpers";
import { currencies } from "../../shared/premium";
import "../premium.css";
type Row = Record<string, any>;
function useResource(path: string) {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function refresh() {
    try {
      setData(await api(path));
      setError("");
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => {
    void refresh();
  }, [path]);
  async function act(fn: () => Promise<any>, message = "Saved.") {
    setBusy(true);
    setError("");
    try {
      const result = await fn();
      await refresh();
      await SaaSStore.refresh();
      notify(message);
      return result;
    } catch (e: any) {
      setError(e.message);
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { data, error, busy, refresh, act };
}
function Heading({
  title,
  text,
  icon: Icon = BriefcaseBusiness,
  refresh,
}: any) {
  return (
    <div className="page-heading">
      <div>
        <span className="eyebrow">
          <Icon size={14} /> ROOM TO GROW
        </span>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      <button className="btn" onClick={refresh}>
        <RefreshCw size={15} />
        Refresh
      </button>
    </div>
  );
}
function ErrorNotice({ error }: any) {
  return error ? (
    <p className="notice error" role="alert">
      {error}
    </p>
  ) : null;
}
function Field({ label, type = "text", value, onChange, ...rest }: any) {
  return (
    <label>
      {label}
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
    </label>
  );
}
function Amount({ label, value, onChange, ...rest }: any) {
  return (
    <Field
      label={label}
      type="number"
      min="0"
      step="0.01"
      required
      value={value}
      onChange={onChange}
      {...rest}
    />
  );
}
function Metric({ label, value, detail }: any) {
  return (
    <article className="premium-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </article>
  );
}
export function ProjectWorkspace({ selectInvoice }: any) {
  const { data, error, busy, refresh, act } = useResource("/premium/projects"),
    [selected, setSelected] = useState(""),
    [dialog, setDialog] = useState("");
  const [form, setForm] = useState<Row>({
    name: "",
    customerId: "",
    budget: "0",
    label: "",
    dueDate: today(),
    kind: "milestone",
    amount: "",
    gstRate: "18",
    date: today(),
    billable: false,
  });
  const change = (key: string) => (value: any) =>
    setForm((f) => ({ ...f, [key]: value }));
  const customers = SaaSStore.getCustomers("all"),
    project = data?.projects.find((p: Row) => p.id === selected);
  const milestones =
      data?.milestones.filter((m: Row) => m.projectId === selected) || [],
    costs = data?.costs.filter((c: Row) => c.projectId === selected) || [];
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const path =
      dialog === "project"
        ? "/premium/projects"
        : `/premium/projects/${selected}/${dialog === "milestone" ? "milestones" : "costs"}`;
    const result = await act(() => post(path, form));
    if (result) {
      setDialog("");
      if (dialog === "project") setSelected(result.id);
      setForm((f) => ({ ...f, name: "", label: "", amount: "" }));
    }
  }
  return (
    <div className="page-stack premium-workspace">
      <Heading
        title="Projects & billing"
        text="From the first advance to the final milestone, keep the whole engagement together."
        refresh={refresh}
      />
      <ErrorNotice error={error} />
      <div className="row">
        <button className="btn primary" onClick={() => setDialog("project")}>
          <Plus size={16} />
          New project
        </button>
      </div>
      {!data ? (
        <p className="muted">Loading projects…</p>
      ) : !data.projects.length ? (
        <Empty
          title="A clear home for every project"
          text="Choose a customer, set a budget, and bill advances, milestones or monthly retainers."
        />
      ) : (
        <div className="premium-project-grid">
          <section className="card premium-project-list" aria-label="Projects">
            {data.projects.map((p: Row) => (
              <button
                key={p.id}
                className={selected === p.id ? "selected" : ""}
                onClick={() => setSelected(p.id)}
              >
                <strong>{p.name}</strong>
                <span>
                  {customers.find((c) => c.id === p.customerId)?.customerName}
                </span>
                <small>
                  {money(p.billed)} billed · {p.status.replace("_", " ")}
                </small>
              </button>
            ))}
          </section>
          <div>
            {!project ? (
              <Empty
                title="Choose a project"
                text="Open a project to see its billing and expenses."
              />
            ) : (
              <div className="page-stack">
                <section className="card premium-section">
                  <div className="premium-between">
                    <div>
                      <h2>{project.name}</h2>
                      <p className="muted">
                        Budget {money(project.budget)} · amounts in INR
                      </p>
                    </div>
                    <label>
                      Project status
                      <select
                        aria-label="Project status"
                        disabled={busy}
                        value={project.status}
                        onChange={(e) =>
                          act(() =>
                            post(`/premium/projects/${project.id}/status`, {
                              status: e.target.value,
                            }),
                          )
                        }
                      >
                        {["active", "on_hold", "completed"].map((s) => (
                          <option key={s} value={s}>
                            {s.replace("_", " ")}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="premium-metrics">
                    <Metric
                      label="Billed, including tax"
                      value={money(project.billed)}
                    />
                    <Metric
                      label="Outstanding"
                      value={money(project.outstanding)}
                    />
                    <Metric
                      label="Recorded costs"
                      value={money(project.recordedCost)}
                    />
                    <Metric
                      label="Indicative project profit"
                      value={money(project.indicativeProfit)}
                      detail="Pretax sales less recorded project costs"
                    />
                  </div>
                </section>
                <section className="card premium-section">
                  <div className="premium-between">
                    <h3>Billing milestones</h3>
                    <button
                      className="btn"
                      disabled={project.status !== "active"}
                      onClick={() => setDialog("milestone")}
                    >
                      <Plus size={15} />
                      Add milestone
                    </button>
                  </div>
                  <p className="muted">
                    Amounts are before GST. Monthly retainers create a recurring
                    draft schedule after the first invoice.
                  </p>
                  <div className="studio-table-wrap">
                    <table className="studio-table">
                      <thead>
                        <tr>
                          <th>Milestone</th>
                          <th>Due</th>
                          <th>Amount</th>
                          <th>Document</th>
                        </tr>
                      </thead>
                      <tbody>
                        {milestones.map((m: Row) => (
                          <tr key={m.id}>
                            <td>
                              <strong>{m.label}</strong>
                              <small className="premium-sub">{m.kind}</small>
                            </td>
                            <td>{m.dueDate}</td>
                            <td>
                              {money(m.amount)} + {m.gstRate}% GST
                            </td>
                            <td>
                              <button
                                className="text-button"
                                disabled={
                                  busy ||
                                  (!m.invoiceId && project.status !== "active")
                                }
                                onClick={async () => {
                                  const result = await act(
                                    () =>
                                      post(
                                        `/premium/milestones/${m.id}/invoice`,
                                      ),
                                    m.invoiceId
                                      ? "Opened invoice."
                                      : "Draft invoice created.",
                                  );
                                  if (result) selectInvoice(result);
                                }}
                              >
                                {m.invoiceId ? "Open invoice" : "Create draft"}
                                <ArrowUpRight size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!milestones.length && (
                    <p className="muted">No milestones yet.</p>
                  )}
                </section>
                <section className="card premium-section">
                  <div className="premium-between">
                    <h3>Project expenses</h3>
                    <button className="btn" onClick={() => setDialog("cost")}>
                      <Plus size={15} />
                      Record cost
                    </button>
                  </div>
                  <p className="muted">
                    Recorded once in Expenses. Mark a cost billable to create a
                    reimbursement draft.
                  </p>
                  <div className="studio-table-wrap">
                    <table className="studio-table">
                      <thead>
                        <tr>
                          <th>Description</th>
                          <th>Date</th>
                          <th>Cost</th>
                          <th>Billing</th>
                        </tr>
                      </thead>
                      <tbody>
                        {costs.map((c: Row) => (
                          <tr key={c.id}>
                            <td>{c.label}</td>
                            <td>{c.date}</td>
                            <td>{money(c.amount)}</td>
                            <td>
                              {c.billable ? (
                                <button
                                  className="text-button"
                                  disabled={busy}
                                  onClick={async () => {
                                    const r = await act(() =>
                                      post(`/premium/costs/${c.id}/invoice`),
                                    );
                                    if (r) selectInvoice(r);
                                  }}
                                >
                                  {c.invoiceId ? "Open draft" : "Bill expense"}
                                </button>
                              ) : (
                                <Pill>Internal cost</Pill>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      )}
      {dialog && (
        <Dialog
          title={
            dialog === "project"
              ? "New project"
              : dialog === "milestone"
                ? "Add billing milestone"
                : "Record project expense"
          }
          onClose={() => setDialog("")}
        >
          <form className="dialog-body" onSubmit={save}>
            <ErrorNotice error={error} />
            {dialog === "project" ? (
              <>
                <Field
                  label="Project name"
                  value={form.name}
                  onChange={change("name")}
                  required
                  maxLength={180}
                />
                <label>
                  Customer
                  <select
                    required
                    value={form.customerId}
                    onChange={(e) => change("customerId")(e.target.value)}
                  >
                    <option value="">Choose customer</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.customerName}
                      </option>
                    ))}
                  </select>
                </label>
                <Amount
                  label="Project budget (INR, before tax)"
                  value={form.budget}
                  onChange={change("budget")}
                />
              </>
            ) : (
              <>
                <Field
                  label="Description"
                  required
                  value={form.label}
                  onChange={change("label")}
                />
                <Amount
                  label={
                    dialog === "cost"
                      ? "Cost (INR)"
                      : "Billing amount before GST (INR)"
                  }
                  value={form.amount}
                  onChange={change("amount")}
                  min="0.01"
                />
                {dialog === "milestone" ? (
                  <>
                    <Field
                      label="Due date"
                      type="date"
                      required
                      value={form.dueDate}
                      onChange={change("dueDate")}
                    />
                    <label>
                      Billing type
                      <select
                        value={form.kind}
                        onChange={(e) => change("kind")(e.target.value)}
                      >
                        <option value="advance">Advance</option>
                        <option value="milestone">Milestone</option>
                        <option value="retainer">Monthly retainer</option>
                      </select>
                    </label>
                    <label>
                      GST rate
                      <select
                        value={form.gstRate}
                        onChange={(e) => change("gstRate")(e.target.value)}
                      >
                        {[0, 5, 12, 18, 28].map((n) => (
                          <option key={n} value={n}>
                            {n}%
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="muted">
                      Review supply details and tax treatment in the draft
                      before approval.
                    </p>
                  </>
                ) : (
                  <>
                    <Field
                      label="Expense date"
                      type="date"
                      required
                      value={form.date}
                      onChange={change("date")}
                    />
                    <label className="toggle-label">
                      <input
                        type="checkbox"
                        checked={form.billable}
                        onChange={(e) => change("billable")(e.target.checked)}
                      />
                      Bill this expense to the customer
                    </label>
                  </>
                )}
              </>
            )}
            <button className="btn primary" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
export function ForecastWorkspace() {
  const { data, error, busy, refresh, act } = useResource("/premium/forecast"),
    [form, setForm] = useState({
      openingBalance: "0",
      delayDays: "0",
      collectionPercent: "100",
    }),
    [item, setItem] = useState({
      label: "",
      date: today(),
      kind: "outflow",
      amount: "",
    });
  useEffect(() => {
    if (data)
      setForm(
        Object.fromEntries(
          ["openingBalance", "delayDays", "collectionPercent"].map((k) => [
            k,
            String(data.settings[k]),
          ]),
        ) as any,
      );
  }, [data]);
  return (
    <div className="page-stack premium-workspace">
      <Heading
        title="Cash-flow forecast"
        text="Plan the next 90 days with transparent collection assumptions and upcoming commitments."
        icon={TrendingUp}
        refresh={refresh}
      />
      <ErrorNotice error={error} />
      <p className="notice">
        Planning estimate in INR. Outstanding approved invoices supply expected
        collections. Add upcoming bills manually; recorded expenses are not
        deducted again. This is not a bank balance or guaranteed income.
      </p>
      {data && (
        <>
          <div className="premium-metrics">
            {data.periods.map((p: Row) => (
              <Metric
                key={p.days}
                label={`Next ${p.days} days · closing cash`}
                value={money(p.closingBalance)}
                detail={`${money(p.inflow)} expected in · ${money(p.outflow)} planned out`}
              />
            ))}
          </div>
          <div className="premium-two">
            <section className="card premium-section">
              <h3>Forecast assumptions</h3>
              <form
                className="premium-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  await act(() => post("/premium/forecast/settings", form));
                }}
              >
                <Amount
                  label={`Cash available as of ${data.asOf} (INR)`}
                  min="-1000000000000"
                  value={form.openingBalance}
                  onChange={(v) => setForm({ ...form, openingBalance: v })}
                />
                <Field
                  label="Expected collection delay (days)"
                  type="number"
                  min="0"
                  max="365"
                  required
                  value={form.delayDays}
                  onChange={(v) => setForm({ ...form, delayDays: v })}
                />
                <Field
                  label="Expected collection percentage"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  required
                  value={form.collectionPercent}
                  onChange={(v) => setForm({ ...form, collectionPercent: v })}
                />
                <button className="btn primary" disabled={busy}>
                  Update forecast
                </button>
              </form>
            </section>
            <section className="card premium-section">
              <h3>Add planned cash movement</h3>
              <form
                className="premium-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await act(() =>
                    post("/premium/forecast/items", item),
                  );
                  if (r) setItem({ ...item, label: "", amount: "" });
                }}
              >
                <Field
                  label="Description"
                  required
                  value={item.label}
                  onChange={(v) => setItem({ ...item, label: v })}
                />
                <div className="form-grid">
                  <Field
                    label="Expected date"
                    type="date"
                    required
                    min={today()}
                    value={item.date}
                    onChange={(v) => setItem({ ...item, date: v })}
                  />
                  <label>
                    Direction
                    <select
                      value={item.kind}
                      onChange={(e) =>
                        setItem({ ...item, kind: e.target.value })
                      }
                    >
                      <option value="outflow">Money out</option>
                      <option value="inflow">Additional money in</option>
                    </select>
                  </label>
                </div>
                <Amount
                  label="Amount (INR)"
                  min="0.01"
                  value={item.amount}
                  onChange={(v) => setItem({ ...item, amount: v })}
                />
                <button className="btn" disabled={busy}>
                  Add planned movement
                </button>
              </form>
            </section>
          </div>
          <section className="card premium-section">
            <h3>Expected movements within 90 days</h3>
            <div className="studio-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Timing</th>
                    <th>Direction</th>
                    <th>Expected amount</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((r: Row) => (
                    <tr key={r.id}>
                      <td>{r.source}</td>
                      <td>
                        {r.offset === 0
                          ? "Now / overdue"
                          : `In ${r.offset} days`}
                      </td>
                      <td>{r.kind === "inflow" ? "Money in" : "Money out"}</td>
                      <td>{money(r.amount)}</td>
                      <td>
                        {r.label && (
                          <button
                            className="text-button"
                            disabled={busy}
                            onClick={() =>
                              act(() =>
                                api(`/premium/forecast/items/${r.id}`, {
                                  method: "DELETE",
                                }),
                              )
                            }
                          >
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
export function ControlsWorkspace({ selectInvoice }: any) {
  const { data, error, busy, refresh, act } = useResource("/premium/controls"),
    [rule, setRule] = useState({
      name: "",
      threshold: "100000",
      approverCount: "2",
      preventSelfApproval: true,
    }),
    [period, setPeriod] = useState({
      startDate: today().slice(0, 7) + "-01",
      endDate: today(),
      reason: "",
    }),
    [reasons, setReasons] = useState<Record<string, string>>({});
  const admin = ["org_admin", "super_admin"].includes(
    SaaSStore.getSessionUser()?.role || "",
  );
  return (
    <div className="page-stack premium-workspace">
      <Heading
        title="Approvals & period locks"
        text="Give significant invoices the right review and protect closed accounting periods."
        icon={ShieldCheck}
        refresh={refresh}
      />
      <ErrorNotice error={error} />
      {data && (
        <>
          <section className="card premium-section">
            <h3>Awaiting approval</h3>
            <p className="muted">
              Each reviewer has one vote per revision. Editing financial details
              clears approval. The highest qualifying threshold applies;
              submitted documents keep their review requirements.
            </p>
            {!data.reviews.length ? (
              <p className="muted">No documents awaiting approval.</p>
            ) : (
              <div className="studio-table-wrap">
                <table className="studio-table">
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Amount</th>
                      <th>Progress</th>
                      <th>Review</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.reviews.map((i: Row) => (
                      <tr key={i.id}>
                        <td>
                          <button
                            className="text-button"
                            onClick={() => selectInvoice(i)}
                          >
                            {i.invoiceNo}
                          </button>
                        </td>
                        <td>{money(i.grandTotal)}</td>
                        <td>
                          {i.approvalVotes?.length || 0} /{" "}
                          {i.approvalRequiredCount || 1}
                        </td>
                        <td>
                          <div className="row">
                            <button
                              className="btn"
                              disabled={busy}
                              onClick={() =>
                                act(
                                  () =>
                                    post(`/invoices/${i.id}/workflow`, {
                                      action: "approve",
                                    }),
                                  "Approval recorded.",
                                )
                              }
                            >
                              Approve
                            </button>
                            <input
                              aria-label={`Rejection reason for ${i.invoiceNo}`}
                              placeholder="Reason to return"
                              value={reasons[i.id] || ""}
                              onChange={(e) =>
                                setReasons({
                                  ...reasons,
                                  [i.id]: e.target.value,
                                })
                              }
                            />
                            <button
                              className="btn"
                              disabled={busy || !reasons[i.id]}
                              onClick={() =>
                                act(
                                  () =>
                                    post(`/invoices/${i.id}/workflow`, {
                                      action: "return",
                                      comment: reasons[i.id],
                                    }),
                                  "Returned to draft.",
                                )
                              }
                            >
                              Return
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <div className="premium-two">
            <section className="card premium-section">
              <h3>Approval thresholds</h3>
              {data.policies.map((p: Row) => (
                <div className="premium-rule" key={p.id}>
                  <div>
                    <strong>{p.name}</strong>
                    <p>
                      From {money(p.threshold)} · {p.approverCount} reviewers ·{" "}
                      {p.preventSelfApproval
                        ? "Different author and approver"
                        : "Self-approval allowed"}
                    </p>
                  </div>
                  {p.enabled ? (
                    admin && (
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() =>
                          act(() => post(`/premium/approvals/${p.id}/disable`))
                        }
                      >
                        Disable
                      </button>
                    )
                  ) : (
                    <Pill>Disabled</Pill>
                  )}
                </div>
              ))}
              {admin && (
                <form
                  className="premium-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const r = await act(() => post("/premium/approvals", rule));
                    if (r) setRule({ ...rule, name: "" });
                  }}
                >
                  <Field
                    label="Rule name"
                    required
                    value={rule.name}
                    onChange={(v) => setRule({ ...rule, name: v })}
                  />
                  <Amount
                    label="Minimum invoice amount (INR)"
                    value={rule.threshold}
                    onChange={(v) => setRule({ ...rule, threshold: v })}
                  />
                  <Field
                    label="Distinct reviewers required"
                    type="number"
                    min="1"
                    max="5"
                    required
                    value={rule.approverCount}
                    onChange={(v) => setRule({ ...rule, approverCount: v })}
                  />
                  <label className="toggle-label">
                    <input
                      type="checkbox"
                      checked={rule.preventSelfApproval}
                      onChange={(e) =>
                        setRule({
                          ...rule,
                          preventSelfApproval: e.target.checked,
                        })
                      }
                    />
                    Prevent approval by the invoice author
                  </label>
                  <p className="muted">
                    Add enough managers in Team members before enabling a rule
                    with multiple reviewers.
                  </p>
                  <button className="btn primary" disabled={busy}>
                    Add approval rule
                  </button>
                </form>
              )}
            </section>
            <section className="card premium-section">
              <h3>Close an accounting period</h3>
              <p className="muted">
                Protects financial document edits, new postings and receipts
                dated in the period. Payments in an open period can still settle
                an older invoice.
              </p>
              {admin && (
                <form
                  className="premium-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await act(
                      () => post("/premium/periods", period),
                      "Period closed.",
                    );
                  }}
                >
                  <div className="form-grid">
                    <Field
                      label="From"
                      type="date"
                      required
                      value={period.startDate}
                      onChange={(v) => setPeriod({ ...period, startDate: v })}
                    />
                    <Field
                      label="Through"
                      type="date"
                      required
                      value={period.endDate}
                      onChange={(v) => setPeriod({ ...period, endDate: v })}
                    />
                  </div>
                  <Field
                    label="Closing reason"
                    required
                    value={period.reason}
                    onChange={(v) => setPeriod({ ...period, reason: v })}
                  />
                  <button className="btn primary" disabled={busy}>
                    Close period
                  </button>
                </form>
              )}
            </section>
          </div>
          <section className="card premium-section">
            <h3>Period history</h3>
            {!data.locks.length && (
              <p className="muted">No accounting periods have been closed.</p>
            )}
            {data.locks.map((l: Row) => (
              <div className="premium-rule" key={l.id}>
                <div>
                  <strong>
                    {l.startDate} – {l.endDate}
                  </strong>
                  <p>
                    {l.reason} · Closed by {l.closedBy}
                  </p>
                  {l.reopenedAt && (
                    <p>
                      Reopened by {l.reopenedBy}: {l.reopenReason}
                    </p>
                  )}
                </div>
                {l.reopenedAt ? (
                  <Pill>Reopened</Pill>
                ) : admin ? (
                  <div className="row">
                    <input
                      aria-label={`Reason to reopen ${l.startDate}`}
                      placeholder="Reopening reason"
                      value={reasons[l.id] || ""}
                      onChange={(e) =>
                        setReasons({ ...reasons, [l.id]: e.target.value })
                      }
                    />
                    <button
                      className="btn"
                      disabled={busy || !reasons[l.id]}
                      onClick={() =>
                        act(
                          () =>
                            post(`/premium/periods/${l.id}/reopen`, {
                              reason: reasons[l.id],
                            }),
                          "Period reopened.",
                        )
                      }
                    >
                      Reopen
                    </button>
                  </div>
                ) : (
                  <Pill>Closed</Pill>
                )}
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
export function CustomerAccessWorkspace() {
  const { data, error, busy, refresh, act } = useResource("/premium/customers"),
    [customerId, setCustomerId] = useState(""),
    [link, setLink] = useState(""),
    [replies, setReplies] = useState<Record<string, string>>({}),
    customers = SaaSStore.getCustomers("all");
  return (
    <div className="page-stack premium-workspace">
      <Heading
        title="Customer workspace"
        text="Give each customer a private view of their invoices, receipts, estimates and questions."
        icon={Link}
        refresh={refresh}
      />
      <ErrorNotice error={error} />
      <section className="card premium-section">
        <h3>Invite a customer</h3>
        <p className="muted">
          A link grants access to this customer’s approved documents for seven
          days. Share it privately; revoke it at any time.
        </p>
        <div className="row">
          <label>
            Customer
            <select
              required
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                setLink("");
              }}
            >
              <option value="">Choose customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.customerName}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn primary"
            disabled={!customerId || busy}
            onClick={async () => {
              const r = await act(
                () => post(`/premium/customers/${customerId}/link`),
                "Private customer link created.",
              );
              if (r) setLink(location.origin + r.path);
            }}
          >
            Create private link
          </button>
        </div>
        {link && (
          <div className="link-box">
            <input
              readOnly
              aria-label="Private customer workspace link"
              value={link}
            />
            <a
              className="text-button"
              href={link}
              target="_blank"
              rel="noreferrer"
            >
              Preview customer workspace
              <ArrowUpRight size={14} />
            </a>
            <button
              className="btn"
              onClick={() =>
                navigator.clipboard
                  .writeText(link)
                  .then(() => notify("Copied."))
                  .catch(() => notify("Select and copy the link."))
              }
            >
              <Copy size={14} />
              Copy
            </button>
          </div>
        )}
      </section>
      {data && (
        <>
          <section className="card premium-section">
            <h3>Customer access links</h3>
            <div className="studio-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Expires</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.access.map((a: Row) => (
                    <tr key={a.id}>
                      <td>
                        {customers.find((c) => c.id === a.customerId)
                          ?.customerName || "Customer"}
                      </td>
                      <td>{new Date(a.expiresAt).toLocaleString("en-IN")}</td>
                      <td>
                        {a.revokedAt
                          ? "Revoked"
                          : a.expiresAt < new Date().toISOString()
                            ? "Expired"
                            : "Active"}
                      </td>
                      <td>
                        {!a.revokedAt && (
                          <button
                            className="text-button"
                            disabled={busy}
                            onClick={() =>
                              act(
                                () =>
                                  post(
                                    `/premium/customer-access/${a.id}/revoke`,
                                  ),
                                "Customer link revoked.",
                              )
                            }
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="card premium-section">
            <h3>Customer questions</h3>
            {!data.queries.length && (
              <p className="muted">Customer questions will appear here.</p>
            )}
            {data.queries.map((q: Row) => (
              <article className="premium-query" key={q.id}>
                <strong>
                  {customers.find((c) => c.id === q.customerId)?.customerName} ·{" "}
                  {new Date(q.createdAt).toLocaleDateString("en-IN")}
                </strong>
                <p>{q.message}</p>
                {q.reply && <p className="notice">Your reply: {q.reply}</p>}
                <label>
                  Reply
                  <textarea
                    value={replies[q.id] || ""}
                    maxLength={2000}
                    onChange={(e) =>
                      setReplies({ ...replies, [q.id]: e.target.value })
                    }
                  />
                </label>
                <button
                  className="btn"
                  disabled={busy || !replies[q.id]?.trim()}
                  onClick={() =>
                    act(
                      () =>
                        post(`/premium/queries/${q.id}/reply`, {
                          reply: replies[q.id],
                        }),
                      "Reply saved to the customer workspace.",
                    )
                  }
                >
                  Save reply
                </button>
              </article>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
export function CurrencyWorkspace({ selectInvoice }: any) {
  const { data, error, busy, refresh, act } = useResource(
      "/premium/currencies",
    ),
    [form, setForm] = useState({
      invoiceId: "",
      currency: "USD",
      exchangeRate: "",
    }),
    [settlement, setSettlement] = useState<Row | null>(null),
    [payment, setPayment] = useState({
      amount: "",
      exchangeRate: "",
      date: today(),
      reference: "",
      requestKey: crypto.randomUUID(),
    });
  const drafts = SaaSStore.getInvoices("all").filter(
      (i: any) =>
        i.workflow === "draft" &&
        !i.fx &&
        (!i.type || i.type === "invoice") &&
        !i.amountPaid,
    ),
    foreign = (v: number, c: string) =>
      new Intl.NumberFormat("en-IN", { style: "currency", currency: c }).format(
        v,
      );
  return (
    <div className="page-stack premium-workspace">
      <Heading
        title="Currency invoicing"
        text="Bill overseas customers with a fixed invoice rate and a clear settlement record."
        icon={Globe}
        refresh={refresh}
      />
      <ErrorNotice error={error} />
      <section className="card premium-section">
        <h3>Set a draft’s billing currency</h3>
        <p className="muted">
          Invoice lines are recorded in INR. Fix the INR-per-unit rate to derive
          foreign amounts for the customer PDF. After this step financial lines
          are fixed; review the draft first. Rates are entered manually.
        </p>
        <form
          className="premium-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await act(
              () => post(`/premium/currencies/${form.invoiceId}`, form),
              "Invoice currency fixed.",
            );
            if (r) setForm({ ...form, invoiceId: "" });
          }}
        >
          <div className="premium-three">
            <label>
              Unpaid sales draft
              <select
                required
                value={form.invoiceId}
                onChange={(e) =>
                  setForm({ ...form, invoiceId: e.target.value })
                }
              >
                <option value="">Choose draft</option>
                {drafts.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.invoiceNo} · {money(i.grandTotal)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Billing currency
              <select
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
              >
                {currencies.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <Field
              label={`INR for 1 ${form.currency}`}
              type="number"
              min="0.000001"
              step="0.000001"
              required
              value={form.exchangeRate}
              onChange={(v) => setForm({ ...form, exchangeRate: v })}
            />
          </div>
          <button className="btn primary" disabled={busy || !form.invoiceId}>
            Fix currency and exchange rate
          </button>
        </form>
      </section>
      {data && (
        <>
          <section className="card premium-section">
            <h3>Foreign-currency invoices</h3>
            <div className="studio-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Customer amount</th>
                    <th>Book value</th>
                    <th>Invoice rate</th>
                    <th>Settled</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.invoices.map((i: Row) => {
                    const paid = data.settlements
                      .filter((s: Row) => s.invoiceId === i.id)
                      .reduce(
                        (sum: number, s: Row) => sum + s.foreignAmount,
                        0,
                      );
                    return (
                      <tr key={i.id}>
                        <td>
                          <button
                            className="text-button"
                            onClick={() => selectInvoice(i)}
                          >
                            {i.invoiceNo}
                          </button>
                        </td>
                        <td>{foreign(i.fx.foreignTotal, i.fx.currency)}</td>
                        <td>{money(i.grandTotal)}</td>
                        <td>
                          ₹{i.fx.exchangeRate} / {i.fx.currency}
                        </td>
                        <td>{foreign(paid, i.fx.currency)}</td>
                        <td>
                          <button
                            className="btn"
                            disabled={
                              busy ||
                              !["approved", "sent"].includes(i.workflow) ||
                              i.status === "Paid" ||
                              i.status === "Cancelled"
                            }
                            onClick={() => {
                              setSettlement(i);
                              setPayment({
                                amount: (i.fx.foreignTotal - paid).toFixed(2),
                                exchangeRate: String(i.fx.exchangeRate),
                                date: today(),
                                reference: "",
                                requestKey: crypto.randomUUID(),
                              });
                            }}
                          >
                            Record settlement
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!data.invoices.length && (
              <p className="muted">No foreign-currency invoices yet.</p>
            )}
          </section>
          <section className="card premium-section">
            <h3>Settlement differences</h3>
            <p className="muted">
              Positive differences are gains; negative differences are losses.
              Reports retain the original INR carrying amount. Cash received and
              exchange differences are shown separately here.
            </p>
            <div className="studio-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Reference</th>
                    <th>Foreign payment</th>
                    <th>INR received</th>
                    <th>INR carrying amount</th>
                    <th>FX difference</th>
                  </tr>
                </thead>
                <tbody>
                  {data.settlements.map((s: Row) => (
                    <tr key={s.id}>
                      <td>{s.date}</td>
                      <td>{s.reference}</td>
                      <td>{foreign(s.foreignAmount, s.currency)}</td>
                      <td>{money(s.receivedINR)}</td>
                      <td>{money(s.carryingAmount)}</td>
                      <td>{money(s.exchangeDifference)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      {settlement && (
        <Dialog
          title={`Record ${settlement.fx.currency} settlement`}
          onClose={() => setSettlement(null)}
        >
          <form
            className="dialog-body"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await act(
                () =>
                  post(
                    `/premium/currencies/${settlement.id}/settlements`,
                    payment,
                  ),
                "Settlement recorded.",
              );
              if (r) setSettlement(null);
            }}
          >
            <p className="notice">
              Record only a payment you have independently confirmed. This does
              not transfer money.
            </p>
            <ErrorNotice error={error} />
            <Amount
              label={`Amount received (${settlement.fx.currency})`}
              min="0.01"
              value={payment.amount}
              onChange={(v) => setPayment({ ...payment, amount: v })}
            />
            <Field
              label={`Settlement rate: INR for 1 ${settlement.fx.currency}`}
              type="number"
              min="0.000001"
              step="0.000001"
              required
              value={payment.exchangeRate}
              onChange={(v) => setPayment({ ...payment, exchangeRate: v })}
            />
            <Field
              label="Payment date"
              type="date"
              required
              min={settlement.invoiceDate}
              value={payment.date}
              onChange={(v) => setPayment({ ...payment, date: v })}
            />
            <Field
              label="Bank reference"
              required
              value={payment.reference}
              onChange={(v) => setPayment({ ...payment, reference: v })}
            />
            <button className="btn primary" disabled={busy}>
              Record confirmed payment
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
export function DeveloperWorkspace() {
  const { data, error, busy, refresh, act } = useResource("/premium/developer"),
    [name, setName] = useState(""),
    [scopes, setScopes] = useState<string[]>(["invoices:read"]),
    [url, setUrl] = useState(""),
    [reveal, setReveal] = useState<Row | null>(null);
  return (
    <div className="page-stack premium-workspace">
      <Heading
        title="Developer connections"
        text="Connect your tools with scoped API access and signed event notifications."
        icon={KeyRound}
        refresh={refresh}
      />
      <ErrorNotice error={error} />
      {reveal && (
        <section className="card premium-section">
          <h3>Save this secret now</h3>
          <p className="muted">
            Shown only once. Keep it on your server, outside browser code and
            Git.
          </p>
          <code className="premium-secret">
            {reveal.secret || reveal.token}
          </code>
          <button className="btn" onClick={() => setReveal(null)}>
            I have saved it
          </button>
        </section>
      )}
      {data && (
        <>
          <div className="premium-two">
            <section className="card premium-section">
              <h3>Create an API key</h3>
              <form
                className="premium-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await act(
                    () => post("/premium/developer/keys", { name, scopes }),
                    "API key created.",
                  );
                  if (r) {
                    setReveal(r);
                    setName("");
                  }
                }}
              >
                <Field
                  label="Connection name"
                  required
                  value={name}
                  onChange={setName}
                />
                {data.scopes.map((s: string) => (
                  <label className="toggle-label" key={s}>
                    <input
                      type="checkbox"
                      checked={scopes.includes(s)}
                      onChange={(e) =>
                        setScopes(
                          e.target.checked
                            ? [...scopes, s]
                            : scopes.filter((v) => v !== s),
                        )
                      }
                    />
                    {s}
                  </label>
                ))}
                <p className="muted">
                  Keys expire after 90 days and permit up to 120 requests per
                  minute. Write access creates unpaid drafts only.
                </p>
                <button
                  className="btn primary"
                  disabled={busy || !scopes.length}
                >
                  Create scoped key
                </button>
              </form>
            </section>
            <section className="card premium-section">
              <h3>Connect a webhook</h3>
              <form
                className="premium-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await act(
                    () => post("/premium/developer/endpoints", { url }),
                    "Webhook endpoint connected.",
                  );
                  if (r) {
                    setReveal(r);
                    setUrl("");
                  }
                }}
              >
                <Field
                  label="Public HTTPS endpoint"
                  type="url"
                  placeholder="https://your-service.com/webhooks/invozio"
                  required
                  value={url}
                  onChange={setUrl}
                />
                <p className="muted">
                  Receives invoice changes and connection tests. Private
                  networks and redirects are blocked. Failed deliveries retry
                  automatically, up to five attempts.
                </p>
                <button className="btn primary" disabled={busy}>
                  Connect endpoint
                </button>
              </form>
            </section>
          </div>
          <section className="card premium-section">
            <h3>API keys</h3>
            {data.keys.map((k: Row) => (
              <div className="premium-rule" key={k.id}>
                <div>
                  <strong>{k.name}</strong>
                  <p>
                    {k.prefix}… · {k.scopes.join(", ")} · expires{" "}
                    {k.expiresAt.slice(0, 10)}
                  </p>
                </div>
                {k.revokedAt ? (
                  <Pill>Revoked</Pill>
                ) : (
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      act(
                        () => post(`/premium/developer/keys/${k.id}/revoke`),
                        "Key revoked.",
                      )
                    }
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </section>
          <section className="card premium-section">
            <h3>Webhook endpoints</h3>
            {data.endpoints.map((p: Row) => (
              <div className="premium-rule" key={p.id}>
                <strong className="premium-url">{p.url}</strong>
                {p.revokedAt ? (
                  <Pill>Disabled</Pill>
                ) : (
                  <div className="row">
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        act(
                          () =>
                            post(`/premium/developer/endpoints/${p.id}/test`),
                          "Test queued for the background worker.",
                        )
                      }
                    >
                      Queue test
                    </button>
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() =>
                        act(() =>
                          post(`/premium/developer/endpoints/${p.id}/revoke`),
                        )
                      }
                    >
                      Disable
                    </button>
                  </div>
                )}
              </div>
            ))}
          </section>
          <section className="card premium-section">
            <h3>Recent deliveries</h3>
            <div className="studio-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Event ID</th>
                    <th>Status</th>
                    <th>Attempts</th>
                    <th>HTTP</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.deliveries.map((d: Row) => (
                    <tr key={d.id}>
                      <td>{d.eventId}</td>
                      <td>{d.status}</td>
                      <td>{d.attempts} / 5</td>
                      <td>{d.httpStatus || "—"}</td>
                      <td>
                        {d.status === "failed" && d.attempts < 5 && (
                          <button
                            className="btn"
                            disabled={busy}
                            onClick={() =>
                              act(() =>
                                post(
                                  `/premium/developer/deliveries/${d.id}/retry`,
                                ),
                              )
                            }
                          >
                            Retry
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="card premium-section">
            <h3>Connection contract</h3>
            <p>
              Send <code>Authorization: Bearer YOUR_API_KEY</code> to{" "}
              <code>/api/v1/invoices</code>, <code>/api/v1/customers</code> or{" "}
              <code>/api/v1/inventory</code>. Invoice reads support{" "}
              <code>?offset=0&amp;limit=50</code>.
            </p>
            <p>
              To create a draft, POST to <code>/api/v1/invoices</code> with an{" "}
              <code>Idempotency-Key</code> header and customerId, dueDate, and
              items containing productId (or productName and hsnSac), quantity,
              rate before tax, and gstRate.
            </p>
            <p>
              Verify webhook <code>X-Invozio-Signature</code> as HMAC-SHA256 of{" "}
              <code>timestamp + '.' + rawBody</code> using the endpoint secret.
              Reject stale timestamps and deduplicate{" "}
              <code>X-Invozio-Event-ID</code>. Return a 2xx response to
              acknowledge.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
export function CustomerWorkspacePortal({ token, home }: any) {
  const path = "/client/" + encodeURIComponent(token),
    [data, setData] = useState<Row | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [invoiceId, setInvoiceId] = useState("");
  async function refresh() {
    try {
      setData(await api(path));
      setError("");
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => {
    void refresh();
  }, [token]);
  async function act(action: string, body: any = {}) {
    setBusy(true);
    try {
      const r = await post(path + action, body);
      if (r.url) location.assign(r.url);
      else await refresh();
      return r;
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function statement() {
    if (!data) return;
    const rows = [
      ["Type", "Date", "Reference", "Debit INR", "Credit INR"],
      ...data.invoices
        .filter((i: Row) => !i.type || i.type === "invoice")
        .map((i: Row) => [
          "Invoice",
          i.invoiceDate,
          i.invoiceNo,
          i.grandTotal,
          0,
        ]),
      ...data.receipts.map((r: Row) => [
        "Receipt",
        r.date,
        r.reference || r.id,
        0,
        r.amount,
      ]),
      ...data.credits.map((r: Row) => [
        "Credit note",
        r.date,
        r.number,
        0,
        r.total,
      ]),
    ];
    const csv = rows
        .map((r) =>
          r
            .map(
              (v: any) =>
                '"' +
                String(v)
                  .replace(/^[=+@-]/, "'$&")
                  .replaceAll('"', '""') +
                '"',
            )
            .join(","),
        )
        .join("\r\n"),
      url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "customer-statement.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="portal-page premium-client">
      <header>
        <Brand />
        <Pill>
          <ShieldCheck size={15} />
          Private customer workspace
        </Pill>
      </header>
      <ErrorNotice error={error} />
      {!data ? (
        <section className="card premium-section">
          <h1>
            {error ? "This link is unavailable" : "Opening your workspace…"}
          </h1>
          <button className="btn" onClick={home}>
            Back to Invozio
          </button>
        </section>
      ) : (
        <>
          <div className="portal-welcome">
            <span className="eyebrow">{data.settings.businessName}</span>
            <h1>Hello, {data.customer.customerName}.</h1>
            <p>Your documents, payments and conversations in one place.</p>
          </div>
          <div className="premium-metrics">
            <Metric
              label="Outstanding (INR book value)"
              value={money(
                data.invoices
                  .filter((i: Row) => !i.type || i.type === "invoice")
                  .reduce((s: number, i: Row) => s + outstanding(i as any), 0),
              )}
            />
            <Metric label="Approved documents" value={data.invoices.length} />
          </div>
          <section className="card premium-section">
            <div className="premium-between">
              <h2>Your documents</h2>
              <button className="btn" onClick={statement}>
                Export statement CSV
              </button>
            </div>
            <div className="studio-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Date</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.invoices.map((i: Row) => (
                    <tr key={i.id}>
                      <td>
                        {i.invoiceNo}
                        <small className="premium-sub">
                          {i.type === "proforma" ? "Estimate" : "Invoice"}
                        </small>
                      </td>
                      <td>{i.invoiceDate}</td>
                      <td>
                        {i.fx
                          ? `${i.fx.currency} ${i.fx.foreignTotal.toFixed(2)}`
                          : money(i.grandTotal)}
                      </td>
                      <td>{i.status}</td>
                      <td>
                        <div className="row">
                          <button
                            className="btn"
                            onClick={() =>
                              downloadInvoicePDF(i as any, data.settings as any)
                            }
                          >
                            PDF
                          </button>
                          {i.type === "proforma" ? (
                            <button
                              className="btn primary"
                              disabled={busy || !!i.acceptedAt}
                              onClick={() => act(`/invoices/${i.id}/accept`)}
                            >
                              {i.acceptedAt ? "Accepted" : "Accept estimate"}
                            </button>
                          ) : (
                            outstanding(i as any) > 0 &&
                            !i.fx && (
                              <button
                                className="btn"
                                disabled={busy || !data.paymentConnected}
                                onClick={() =>
                                  act(`/invoices/${i.id}/payment-link`)
                                }
                              >
                                Pay online
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted">
              {data.paymentConnected
                ? "Online payments are available for eligible INR invoices."
                : "Contact the business to arrange payment; online collection is not connected."}
            </p>
          </section>
          <section className="card premium-section">
            <h2>Receipts & credits</h2>
            <div className="studio-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Reference</th>
                    <th>Amount (INR)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.receipts.map((r: Row) => (
                    <tr key={r.id}>
                      <td>{r.date}</td>
                      <td>Receipt · {r.method}</td>
                      <td>{r.reference || "—"}</td>
                      <td>{money(r.amount)}</td>
                    </tr>
                  ))}
                  {data.credits.map((r: Row) => (
                    <tr key={r.id}>
                      <td>{r.date}</td>
                      <td>Credit note</td>
                      <td>{r.number}</td>
                      <td>{money(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="card premium-section">
            <h2>Ask the business</h2>
            <form
              className="premium-form"
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await act("/queries", {
                  message,
                  invoiceId: invoiceId || undefined,
                });
                if (r) setMessage("");
              }}
            >
              <label>
                Related document
                <select
                  value={invoiceId}
                  onChange={(e) => setInvoiceId(e.target.value)}
                >
                  <option value="">General question</option>
                  {data.invoices.map((i: Row) => (
                    <option key={i.id} value={i.id}>
                      {i.invoiceNo}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Your question
                <textarea
                  required
                  maxLength={2000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </label>
              <button className="btn primary" disabled={busy}>
                Send question
              </button>
            </form>
            {data.queries.map((q: Row) => (
              <article className="premium-query" key={q.id}>
                <p>{q.message}</p>
                {q.reply ? (
                  <p className="notice">
                    {data.settings.businessName}: {q.reply}
                  </p>
                ) : (
                  <small className="muted">Awaiting a reply</small>
                )}
              </article>
            ))}
          </section>
          <footer>
            This private link expires{" "}
            {new Date(data.expiresAt).toLocaleDateString("en-IN")}. Shared
            privately by {data.settings.businessName}.
          </footer>
        </>
      )}
    </div>
  );
}
