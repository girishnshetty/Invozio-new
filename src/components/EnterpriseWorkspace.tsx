import React, { useEffect, useState } from "react";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  Check,
  Clock,
  Download,
  Plus,
  RefreshCw,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { api, post, SaaSStore, notify } from "../utils/saasStore";
import { money, today } from "../utils/billing";
import { Dialog, Empty, Pill } from "./StudioUI";
import { reportColumns, reportCSV } from "../../shared/enterprise";
import { downloadInvoicePDF } from "../utils/helpers";
import "../enterprise-workspace.css";
type Row = Record<string, any>;
type Field = {
  key: string;
  label: string;
  type?: string;
  options?: any[];
  value?: any;
  required?: boolean;
  min?: any;
  max?: any;
  step?: any;
  help?: string;
};
const names: Record<string, string> = {
  suppliers: "Suppliers & payables",
  purchasing: "Purchase to receipt",
  time: "Timesheets",
  accountant: "Accountant desk",
  ledger: "General ledger",
  automations: "Workflow rules",
  collections: "Collections",
  replenishment: "Replenishment",
  reports: "Report builder",
  branches: "Branches",
  "currency-corrections": "Currency corrections",
  tasks: "My tasks",
};
function Table({
  headers,
  rows,
  empty = "No records yet.",
}: {
  headers: string[];
  rows: React.ReactNode[][];
  empty?: string;
}) {
  return (
    <div className="studio-table-wrap">
      <table className="studio-table">
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={headers.length} className="muted">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
function Metric({ label, value }: any) {
  return (
    <article className="premium-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}
function saveCSV(name: string, columns: string[], rows: Row[]) {
  const url = URL.createObjectURL(
      new Blob([reportCSV(columns, rows)], { type: "text/csv" }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
function DataForm({
  title,
  fields,
  initial = {},
  boot,
  mode,
  order,
  busy,
  error,
  close,
  save,
}: any) {
  const [form, setForm] = useState<Row>(() => ({
      requestKey: crypto.randomUUID(),
      ...Object.fromEntries(
        (fields as Field[]).map((f) => [
          f.key,
          f.value ?? (f.type === "checkbox" ? false : ""),
        ]),
      ),
      ...initial,
    })),
    [lines, setLines] = useState<Row[]>(() =>
      order
        ? (order.lines || order.items).map((i: Row) => ({
            productId: i.productId,
            lineId: i.id,
            orderLineId: i.id,
            name: i.name,
            quantity: String(
              mode === "receipt"
                ? Math.max(0, i.quantity - (i.received || 0))
                : Math.max(0, (i.received || 0) - (i.billed || 0)),
            ),
            rate: String(i.rate),
            gstRate: i.gstRate,
            batchId: "",
          }))
        : [{ productId: "", quantity: "1", rate: "0", gstRate: 0 }],
    );
  const change = (key: string, value: any) =>
    setForm((f) => ({ ...f, [key]: value }));
  return (
    <Dialog title={title} onClose={close} wide={!!mode}>
      <form
        className="dialog-body enterprise-form"
        onSubmit={(e) => {
          e.preventDefault();
          save({
            ...form,
            ...(mode
              ? { items: lines.filter((l) => Number(l.quantity) > 0) }
              : {}),
          });
        }}
      >
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        <div className="enterprise-form-grid">
          {fields.map((f: Field) => (
            <label
              key={f.key}
              className={f.type === "textarea" ? "span-two" : ""}
            >
              {f.type !== "checkbox" && f.label}
              {f.type === "select" ? (
                <select
                  required={f.required !== false}
                  value={form[f.key]}
                  onChange={(e) => change(f.key, e.target.value)}
                >
                  <option value="">Choose…</option>
                  {f.options?.map((o: any) => (
                    <option
                      key={typeof o === "object" ? o.value : o}
                      value={typeof o === "object" ? o.value : o}
                    >
                      {typeof o === "object" ? o.label : o}
                    </option>
                  ))}
                </select>
              ) : f.type === "checkbox" ? (
                <span className="toggle-label">
                  <input
                    type="checkbox"
                    checked={!!form[f.key]}
                    onChange={(e) => change(f.key, e.target.checked)}
                  />
                  {f.label}
                </span>
              ) : f.type === "textarea" ? (
                <textarea
                  required={f.required !== false}
                  maxLength={2000}
                  value={form[f.key]}
                  onChange={(e) => change(f.key, e.target.value)}
                />
              ) : (
                <input
                  type={f.type || "text"}
                  required={f.required !== false}
                  value={form[f.key]}
                  min={f.min}
                  max={f.max}
                  step={f.step || (f.type === "number" ? "0.01" : undefined)}
                  onChange={(e) => change(f.key, e.target.value)}
                />
              )}{" "}
              {f.help && <small className="muted">{f.help}</small>}
            </label>
          ))}
        </div>
        {mode && (
          <>
            <p className="muted">
              {mode === "receipt"
                ? "Record only goods physically received. Zero quantities are omitted. Register serial numbers in Warehouses after receipt."
                : "Prices are before tax. Goods receipts update stock; supplier bills record the amount payable."}
            </p>
            <div className="studio-table-wrap">
              <table className="studio-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Quantity</th>
                    {mode !== "receipt" && (
                      <>
                        <th>Pretax unit rate</th>
                        <th>GST %</th>
                      </>
                    )}
                    {mode === "receipt" && <th>Batch, if tracked</th>}
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i}>
                      <td>
                        {order ? (
                          l.name
                        ) : (
                          <select
                            aria-label={`Product line ${i + 1}`}
                            required
                            value={l.productId}
                            onChange={(e) => {
                              const p = boot.products.find(
                                (p: Row) => p.id === e.target.value,
                              );
                              setLines(
                                lines.map((r, j) =>
                                  j === i
                                    ? {
                                        ...r,
                                        productId: e.target.value,
                                        rate: String(p?.unitCost || 0),
                                        gstRate: p?.gstRate || 0,
                                      }
                                    : r,
                                ),
                              );
                            }}
                          >
                            <option value="">Choose product</option>
                            {boot.products.map((p: Row) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td>
                        <input
                          aria-label={`Quantity line ${i + 1}`}
                          type="number"
                          min={order ? "0" : "0.000001"}
                          step="0.000001"
                          required
                          value={l.quantity}
                          onChange={(e) =>
                            setLines(
                              lines.map((r, j) =>
                                j === i
                                  ? { ...r, quantity: e.target.value }
                                  : r,
                              ),
                            )
                          }
                        />
                      </td>
                      {mode !== "receipt" && (
                        <>
                          <td>
                            <input
                              aria-label={`Rate line ${i + 1}`}
                              type="number"
                              min="0"
                              step="0.01"
                              required
                              value={l.rate}
                              onChange={(e) =>
                                setLines(
                                  lines.map((r, j) =>
                                    j === i
                                      ? { ...r, rate: e.target.value }
                                      : r,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td>
                            {order ? (
                              l.gstRate
                            ) : (
                              <select
                                aria-label={`GST line ${i + 1}`}
                                value={l.gstRate}
                                onChange={(e) =>
                                  setLines(
                                    lines.map((r, j) =>
                                      j === i
                                        ? {
                                            ...r,
                                            gstRate: Number(e.target.value),
                                          }
                                        : r,
                                    ),
                                  )
                                }
                              >
                                {[0, 5, 12, 18, 28].map((n) => (
                                  <option key={n}>{n}</option>
                                ))}
                              </select>
                            )}
                          </td>
                        </>
                      )}
                      {mode === "receipt" && (
                        <td>
                          <select
                            aria-label={`Batch line ${i + 1}`}
                            value={l.batchId}
                            onChange={(e) =>
                              setLines(
                                lines.map((r, j) =>
                                  j === i
                                    ? { ...r, batchId: e.target.value }
                                    : r,
                                ),
                              )
                            }
                          >
                            <option value="">Not batch tracked</option>
                            {(boot.batches || [])
                              .filter((b: Row) => b.productId === l.productId)
                              .map((b: Row) => (
                                <option key={b.id} value={b.id}>
                                  {b.number || b.name || b.id}
                                </option>
                              ))}
                          </select>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!order && (
              <button
                type="button"
                className="btn"
                onClick={() =>
                  setLines([
                    ...lines,
                    { productId: "", quantity: "1", rate: "0", gstRate: 0 },
                  ])
                }
              >
                <Plus size={14} />
                Add product line
              </button>
            )}
          </>
        )}
        <button className="btn primary" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
      </form>
    </Dialog>
  );
}
export function EnterpriseWorkspace({ page, navigate, selectInvoice }: any) {
  const section = page.replace("enterprise-", ""),
    [boot, setBoot] = useState<Row | null>(null),
    [data, setData] = useState<Row | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [dialog, setDialog] = useState<Row | null>(null),
    [detail, setDetail] = useState<Row | null>(null),
    [selectedTimes, setSelectedTimes] = useState<string[]>([]),
    [gstRate, setGstRate] = useState("18"),
    [asOf, setAsOf] = useState(today()),
    [ledgerLines, setLedgerLines] = useState<Row[]>([
      { account: "", debit: "0", credit: "0" },
      { account: "", debit: "0", credit: "0" },
    ]),
    [reportDataset, setReportDataset] = useState("sales"),
    [reportFields, setReportFields] = useState<string[]>(reportColumns.sales),
    [ticker, setTicker] = useState(Date.now());
  const user = SaaSStore.getSessionUser() as any,
    finance = ["org_admin", "super_admin", "manager", "accountant"].includes(
      user?.role,
    ),
    manager = ["org_admin", "super_admin", "manager"].includes(user?.role),
    admin = ["org_admin", "super_admin"].includes(user?.role);
  async function refresh() {
    try {
      const [b, d] = await Promise.all([
        api("/enterprise/bootstrap"),
        api(
          "/enterprise/" +
            section +
            (section === "ledger" ? "?to=" + asOf : ""),
        ),
      ]);
      setBoot(b);
      setData(d);
      setError("");
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => {
    void refresh();
  }, [section, asOf]);
  useEffect(() => {
    if (!data?.timer) return;
    const t = setInterval(() => setTicker(Date.now()), 1000);
    return () => clearInterval(t);
  }, [data?.timer?.id]);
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
  const options = (table: string, label: string) =>
    ((boot?.[table] || data?.[table] || []) as Row[]).map((r) => ({
      value: r.id,
      label: r[label],
    }));
  const bid =
    boot?.currentBranchId && boot.currentBranchId !== "*"
      ? boot.currentBranchId
      : "main";
  const field = (
    key: string,
    label: string,
    type = "text",
    extra: Partial<Field> = {},
  ): Field => ({ key, label, type, ...extra });
  const dateField = (key = "date", label = "Date"): Field =>
    field(key, label, "date", { value: today() });
  const branchField = field("branchId", "Branch", "select", {
    options: options("branches", "name"),
    value: bid,
  });
  const supplierField = field("supplierId", "Supplier", "select", {
    options: options("suppliers", "name"),
  });
  const projectField = field("projectId", "Project", "select", {
    options: options("projects", "name"),
  });
  const open = (
    title: string,
    path: string,
    fields: Field[],
    initial: Row = {},
    extra: Row = {},
  ) => {
    setError("");
    setDialog({ title, path, fields, initial, ...extra });
  };
  const createBill = (order?: Row) =>
    open(
      "Record supplier bill",
      "/supplier-bills",
      [
        supplierField,
        branchField,
        field("number", "Supplier invoice number"),
        dateField(),
        dateField("dueDate", "Due date"),
      ],
      order
        ? {
            supplierId: order.supplierId,
            branchId: order.branchId || "main",
            orderId: order.id,
          }
        : {},
      { mode: "bill", order },
    );
  const remaining = (b: Row) =>
    b.due ??
    Math.max(
      0,
      b.total -
        (data?.payments || [])
          .filter((p: Row) => p.billId === b.id)
          .reduce((s: number, p: Row) => s + p.amount, 0),
    );
  const tabs = finance
    ? [
        "suppliers",
        "purchasing",
        "time",
        "accountant",
        "ledger",
        ...(manager ? ["automations"] : []),
        "collections",
        ...(manager && !boot?.restricted ? ["replenishment"] : []),
        "reports",
        "branches",
        "currency-corrections",
        "tasks",
      ]
    : ["time", "branches", "tasks"];
  const invoices = SaaSStore.getInvoices("all");
  return (
    <div className="page-stack enterprise-workspace">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            <BriefcaseBusiness size={14} /> BUSINESS OPERATIONS
          </span>
          <h1>{names[section] || "Business operations"}</h1>
          <p>
            Connected records, clear responsibilities, and a traceable next
            step.
          </p>
        </div>
        <button className="btn" onClick={refresh}>
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>
      <nav className="enterprise-tabs" aria-label="Business operations">
        {tabs.map((t) => (
          <button
            key={t}
            className={t === section ? "active" : ""}
            onClick={() => navigate("enterprise-" + t)}
          >
            {names[t]}
          </button>
        ))}
      </nav>
      {boot && (
        <div className="enterprise-context">
          <ShieldCheck size={14} />
          <span>
            {boot.currentBranchId === "*"
              ? "Organization view"
              : boot.branches.find((b: Row) => b.id === boot.currentBranchId)
                  ?.name || "Assigned branch view"}{" "}
            ·{" "}
            {user?.role === "accountant"
              ? "Accountant review access"
              : boot.restricted
                ? "Branch permissions enforced"
                : "Your workspace records"}
          </span>
        </div>
      )}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {!data || !boot ? (
        <p className="muted">
          {error
            ? "This workspace could not be loaded."
            : "Loading business records…"}
        </p>
      ) : (
        <>
          {section === "suppliers" && (
            <>
              <div className="premium-metrics">
                <Metric label="Suppliers" value={data.suppliers.length} />
                <Metric
                  label="Outstanding payables"
                  value={money(
                    data.bills.reduce((s: number, b: Row) => s + b.due, 0),
                  )}
                />
                <Metric
                  label="Overdue supplier bills"
                  value={
                    data.bills.filter(
                      (b: Row) => b.due > 0 && b.dueDate < today(),
                    ).length
                  }
                />
              </div>
              {manager && (
                <div className="row">
                  <button
                    className="btn primary"
                    onClick={() =>
                      open("Add supplier", "/suppliers", [
                        field("name", "Supplier name"),
                        field("email", "Email", "email", { required: false }),
                        field("phone", "Phone", "text", { required: false }),
                        field("gstin", "GSTIN", "text", { required: false }),
                        field(
                          "paymentTerms",
                          "Payment terms (days)",
                          "number",
                          { value: 30, min: 0, max: 365, step: 1 },
                        ),
                        field("address", "Address", "textarea", {
                          required: false,
                        }),
                      ])
                    }
                  >
                    <Plus size={15} />
                    Add supplier
                  </button>
                  <button
                    className="btn"
                    disabled={!data.suppliers.length}
                    onClick={() => createBill()}
                  >
                    Record supplier bill
                  </button>
                </div>
              )}
              <section className="card premium-section">
                <h2>Supplier directory</h2>
                <Table
                  headers={["Supplier", "Contact", "Terms", "Statement"]}
                  rows={data.suppliers.map((s: Row) => [
                    s.name,
                    s.email || s.phone || "—",
                    `${s.paymentTerms} days`,
                    <button
                      className="text-button"
                      onClick={async () => {
                        const result = await act(
                          () => api(`/enterprise/suppliers/${s.id}/statement`),
                          "Statement opened.",
                        );
                        if (result) setDetail({ kind: "statement", ...result });
                      }}
                    >
                      View statement
                      <ArrowUpRight size={13} />
                    </button>,
                  ])}
                />
              </section>
              <section className="card premium-section">
                <h2>Bills & scheduled payments</h2>
                <p className="muted">
                  Record payments already made outside Invozio. These controls
                  do not transfer money.
                </p>
                <Table
                  headers={[
                    "Invoice",
                    "Supplier",
                    "Due",
                    "Total",
                    "Outstanding",
                    "Status",
                    "Actions",
                  ]}
                  rows={data.bills.map((b: Row) => [
                    b.number,
                    data.suppliers.find((s: Row) => s.id === b.supplierId)
                      ?.name,
                    b.dueDate,
                    money(b.total),
                    money(b.due),
                    <Pill tone={b.status === "posted" ? "green" : ""}>
                      {b.status}
                    </Pill>,
                    manager ? (
                      <div className="row">
                        {b.status === "draft" && (
                          <button
                            className="btn"
                            disabled={busy}
                            onClick={() =>
                              open(
                                "Review and post bill",
                                `/supplier-bills/${b.id}/post`,
                                [
                                  field(
                                    "varianceReason",
                                    "Price variance reason, if applicable",
                                    "textarea",
                                    { required: false },
                                  ),
                                ],
                              )
                            }
                          >
                            Post bill
                          </button>
                        )}
                        {b.due > 0 && (
                          <button
                            className="btn"
                            onClick={() =>
                              open(
                                "Record confirmed supplier payment",
                                `/supplier-bills/${b.id}/payments`,
                                [
                                  field(
                                    "amount",
                                    "Paid amount (INR)",
                                    "number",
                                    { value: b.due, min: 0.01, max: b.due },
                                  ),
                                  dateField(),
                                  field(
                                    "reference",
                                    "Bank / payment reference",
                                  ),
                                  field("method", "Method", "select", {
                                    options: [
                                      "Bank transfer",
                                      "UPI",
                                      "Cash",
                                      "Cheque",
                                      "Other",
                                    ],
                                    value: "Bank transfer",
                                  }),
                                  field(
                                    "confirmed",
                                    "I independently confirmed this payment",
                                    "checkbox",
                                  ),
                                ],
                              )
                            }
                          >
                            Record payment
                          </button>
                        )}
                        {b.status !== "voided" &&
                          !data.payments.some(
                            (p: Row) => p.billId === b.id,
                          ) && (
                            <button
                              className="text-button"
                              onClick={() =>
                                open(
                                  "Void unpaid bill",
                                  `/supplier-bills/${b.id}/void`,
                                  [field("reason", "Reason", "textarea")],
                                )
                              }
                            >
                              Void
                            </button>
                          )}
                      </div>
                    ) : (
                      "Review only"
                    ),
                  ])}
                />
              </section>
              <section className="card premium-section">
                <h3>Payment history</h3>
                <Table
                  headers={["Date", "Reference", "Method", "Amount"]}
                  rows={data.payments.map((p: Row) => [
                    p.date,
                    p.reference,
                    p.method,
                    money(p.amount),
                  ])}
                />
              </section>
            </>
          )}
          {section === "purchasing" && (
            <>
              {manager && (
                <div className="row">
                  <button
                    className="btn primary"
                    onClick={() =>
                      open(
                        "New purchase order",
                        "/purchasing/orders",
                        [
                          supplierField,
                          branchField,
                          dateField(),
                          dateField("expectedDate", "Expected delivery"),
                          field("notes", "Notes", "textarea", {
                            required: false,
                          }),
                        ],
                        {},
                        { mode: "purchase" },
                      )
                    }
                  >
                    <Plus size={15} />
                    New purchase order
                  </button>
                </div>
              )}
              <p className="notice">
                Orders commit quantities, goods receipts increase stock once,
                and approved supplier bills create payables. Bill posting checks
                received quantities and requires an explanation for price
                differences.
              </p>
              <section className="card premium-section">
                <h2>Purchase orders</h2>
                {data.orders.length ? (
                  data.orders.map((o: Row) => (
                    <article className="enterprise-order" key={o.id}>
                      <div className="premium-between">
                        <div>
                          <h3>{o.number}</h3>
                          <p className="muted">
                            Expected {o.expectedDate} · {money(o.total)} ·{" "}
                            <Pill>{o.status}</Pill>
                          </p>
                        </div>
                        {manager && (
                          <div className="row">
                            {o.status === "draft" && (
                              <button
                                className="btn primary"
                                disabled={busy}
                                onClick={() =>
                                  act(() =>
                                    post(
                                      `/enterprise/purchasing/orders/${o.id}/issue`,
                                    ),
                                  )
                                }
                              >
                                Issue order
                              </button>
                            )}
                            {o.status === "issued" && (
                              <>
                                <button
                                  className="btn"
                                  onClick={() =>
                                    open(
                                      "Receive purchase order",
                                      `/purchasing/orders/${o.id}/receive`,
                                      [dateField()],
                                      {},
                                      { mode: "receipt", order: o },
                                    )
                                  }
                                >
                                  Receive goods
                                </button>
                                <button
                                  className="btn"
                                  onClick={() => createBill(o)}
                                >
                                  Record matched bill
                                </button>
                              </>
                            )}
                            {!data.receipts.some(
                              (r: Row) => r.orderId === o.id,
                            ) &&
                              o.status !== "cancelled" && (
                                <button
                                  className="text-button"
                                  onClick={() =>
                                    open(
                                      "Cancel purchase order",
                                      `/purchasing/orders/${o.id}/cancel`,
                                      [
                                        field(
                                          "reason",
                                          "Cancellation reason",
                                          "textarea",
                                        ),
                                      ],
                                    )
                                  }
                                >
                                  Cancel
                                </button>
                              )}
                          </div>
                        )}
                      </div>
                      <Table
                        headers={[
                          "Product",
                          "Ordered",
                          "Received",
                          "Billed",
                          "Pretax rate",
                        ]}
                        rows={o.lines.map((l: Row) => [
                          l.name,
                          l.quantity,
                          l.received,
                          l.billed,
                          money(l.rate),
                        ])}
                      />
                    </article>
                  ))
                ) : (
                  <Empty
                    title="Connect purchasing to receipt"
                    text="Create an order, receive goods, then match the supplier bill. Add suppliers first under Suppliers & payables."
                  />
                )}
              </section>
              <section className="card premium-section">
                <h3>Goods receipt history</h3>
                <Table
                  headers={["Receipt", "Date", "Products", "Quantity"]}
                  rows={data.receipts.map((r: Row) => [
                    r.number,
                    r.date,
                    r.items.map((i: Row) => i.name).join(", "),
                    r.items.reduce((s: number, i: Row) => s + i.quantity, 0),
                  ])}
                />
              </section>
            </>
          )}
          {section === "time" && (
            <>
              {!["viewer", "accountant"].includes(user.role) && (
                <div className="row">
                  <button
                    className="btn primary"
                    onClick={() =>
                      open("Record project time", "/time/entries", [
                        projectField,
                        dateField(),
                        field("description", "Work description", "textarea"),
                        field("minutes", "Minutes", "number", {
                          value: 60,
                          min: 1,
                          max: 1440,
                          step: 1,
                        }),
                        field("hourlyRate", "Hourly rate (INR)", "number", {
                          value: 1000,
                          min: 0,
                        }),
                        field("billable", "Billable time", "checkbox", {
                          value: true,
                        }),
                      ])
                    }
                  >
                    <Plus size={15} />
                    Add time
                  </button>
                  {!data.timer && (
                    <button
                      className="btn"
                      onClick={() =>
                        open("Start project timer", "/time/timer/start", [
                          projectField,
                          field("description", "Work description"),
                          field("hourlyRate", "Hourly rate (INR)", "number", {
                            value: 1000,
                            min: 0,
                          }),
                          field("billable", "Billable time", "checkbox", {
                            value: true,
                          }),
                        ])
                      }
                    >
                      <Clock size={15} />
                      Start timer
                    </button>
                  )}
                </div>
              )}
              {data.timer && (
                <section className="card premium-section enterprise-timer">
                  <div>
                    <strong>{data.timer.description}</strong>
                    <p className="muted">
                      {Math.floor(
                        Math.max(0, ticker - Date.parse(data.timer.startedAt)) /
                          60000,
                      )}{" "}
                      minutes elapsed · timer survives a browser refresh
                    </p>
                  </div>
                  <div className="row">
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() =>
                        act(() => post("/enterprise/time/timer/stop"))
                      }
                    >
                      Stop & save draft
                    </button>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        act(() => post("/enterprise/time/timer/discard"))
                      }
                    >
                      Discard unfinished timer
                    </button>
                  </div>
                </section>
              )}
              <section className="card premium-section">
                <h2>Project timesheets</h2>
                <Table
                  headers={[
                    "Select",
                    "Date",
                    "Project / work",
                    "Team member",
                    "Hours",
                    "Rate",
                    "Status",
                    "Actions",
                  ]}
                  rows={data.entries.map((e: Row) => [
                    manager &&
                    e.status === "approved" &&
                    e.billable &&
                    !e.invoiceId ? (
                      <input
                        type="checkbox"
                        aria-label={`Select time ${e.description}`}
                        checked={selectedTimes.includes(e.id)}
                        onChange={(v) =>
                          setSelectedTimes(
                            v.target.checked
                              ? [...selectedTimes, e.id]
                              : selectedTimes.filter((i) => i !== e.id),
                          )
                        }
                      />
                    ) : null,
                    e.date,
                    <>
                      <strong>
                        {
                          boot.projects.find((p: Row) => p.id === e.projectId)
                            ?.name
                        }
                      </strong>
                      <small className="premium-sub">{e.description}</small>
                    </>,
                    e.userName,
                    (e.minutes / 60).toFixed(2),
                    money(e.hourlyRate),
                    e.invoiceId ? "Invoiced" : e.status,
                    <div className="row">
                      {e.invoiceId ? (
                        <button
                          className="text-button"
                          onClick={() => {
                            const i = invoices.find(
                              (i) => i.id === e.invoiceId,
                            );
                            if (i) selectInvoice(i);
                          }}
                        >
                          Open invoice
                        </button>
                      ) : (
                        <>
                          {e.userId === user.id &&
                            ["draft", "rejected"].includes(e.status) && (
                              <button
                                className="btn"
                                disabled={busy}
                                onClick={() =>
                                  act(() =>
                                    post(
                                      `/enterprise/time/entries/${e.id}/submit`,
                                    ),
                                  )
                                }
                              >
                                Submit
                              </button>
                            )}
                          {e.status === "review" && manager && (
                            <>
                              <button
                                className="btn"
                                disabled={busy}
                                onClick={() =>
                                  act(() =>
                                    post(
                                      `/enterprise/time/entries/${e.id}/approve`,
                                    ),
                                  )
                                }
                              >
                                Approve
                              </button>
                              <button
                                className="text-button"
                                onClick={() =>
                                  open(
                                    "Return time entry",
                                    `/time/entries/${e.id}/reject`,
                                    [
                                      field(
                                        "reason",
                                        "Review reason",
                                        "textarea",
                                      ),
                                    ],
                                  )
                                }
                              >
                                Return
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </div>,
                  ])}
                />
                {manager && (
                  <div className="row enterprise-actions">
                    <label>
                      GST rate for draft
                      <select
                        value={gstRate}
                        onChange={(e) => setGstRate(e.target.value)}
                      >
                        {[0, 5, 12, 18, 28].map((n) => (
                          <option key={n} value={n}>
                            {n}%
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="btn primary"
                      disabled={busy || !selectedTimes.length}
                      onClick={async () => {
                        const result = await act(
                          () =>
                            post("/enterprise/time/invoice", {
                              entryIds: selectedTimes,
                              gstRate: Number(gstRate),
                            }),
                          "Timesheet invoice draft created.",
                        );
                        if (result) {
                          setSelectedTimes([]);
                          selectInvoice(result);
                        }
                      }}
                    >
                      Invoice selected approved time
                    </button>
                  </div>
                )}
              </section>
            </>
          )}
          {section === "accountant" && (
            <>
              <div className="premium-metrics">
                <Metric
                  label="Open correction requests"
                  value={
                    data.reviews.filter((r: Row) => r.status === "open").length
                  }
                />
                <Metric
                  label="Unmatched bank credits"
                  value={
                    data.unmatchedBankCredits === null
                      ? "Organization access required"
                      : data.unmatchedBankCredits
                  }
                />
                <Metric
                  label="Ledger difference"
                  value={money(data.trial.debits - data.trial.credits)}
                />
              </div>
              <div className="row">
                <button
                  className="btn primary"
                  onClick={() =>
                    open(
                      "Request a financial correction",
                      "/accountant/reviews",
                      [
                        field("target", "Financial record", "select", {
                          options: data.records.map((r: Row) => ({
                            value: r.table + ":" + r.id,
                            label: r.table + " · " + r.label,
                          })),
                        }),
                        field("reason", "Requested correction", "textarea"),
                      ],
                    )
                  }
                >
                  Request correction
                </button>
                <button
                  className="btn"
                  onClick={() =>
                    open(
                      "Month-end review checklist",
                      "/accountant/checklists",
                      [
                        field("month", "Month", "month", {
                          value: today().slice(0, 7),
                        }),
                        branchField,
                      ],
                    )
                  }
                >
                  Create month checklist
                </button>
              </div>
              <section className="card premium-section">
                <h2>Financial review queue</h2>
                <Table
                  headers={["Record", "Request", "Status", "Resolution"]}
                  rows={data.reviews.map((r: Row) => [
                    <>
                      <strong>{r.reference}</strong>
                      <small className="premium-sub">
                        {r.table} · {r.recordId}
                      </small>
                    </>,
                    r.reason,
                    r.status,
                    r.status === "resolved" ? (
                      r.resolution
                    ) : manager ? (
                      <button
                        className="btn"
                        onClick={() =>
                          open(
                            "Resolve correction request",
                            `/accountant/reviews/${r.id}/resolve`,
                            [
                              field(
                                "resolution",
                                "What was corrected?",
                                "textarea",
                              ),
                            ],
                          )
                        }
                      >
                        Resolve
                      </button>
                    ) : (
                      "Awaiting manager"
                    ),
                  ])}
                />
              </section>
              {data.checklists.map((c: Row) => (
                <section className="card premium-section" key={c.id}>
                  <h3>{c.month} · close review</h3>
                  {c.items.map((i: Row) => (
                    <label className="enterprise-checklist" key={i.id}>
                      <input
                        type="checkbox"
                        checked={i.done}
                        disabled={busy}
                        onChange={(e) =>
                          act(() =>
                            post(
                              `/enterprise/accountant/checklists/${c.id}/items/${i.id}`,
                              { done: e.target.checked },
                            ),
                          )
                        }
                      />
                      <span>
                        {i.label}
                        {i.reviewedBy && (
                          <small className="premium-sub">
                            {i.reviewedBy} · {i.done ? "Reviewed" : "Reopened"}
                          </small>
                        )}
                      </span>
                    </label>
                  ))}
                  <p className="muted">
                    Checklist review records your confirmation. Close dates
                    separately under Approvals & period locks.
                  </p>
                </section>
              ))}
            </>
          )}
          {section === "ledger" && (
            <>
              {!data.enabled ? (
                <section className="card premium-section">
                  <h2>Start a balanced business ledger</h2>
                  <p>
                    Build journal entries from posted invoices, receipts,
                    expenses, supplier bills and currency corrections. Future
                    financial changes create adjustment entries rather than
                    rewriting earlier journals.
                  </p>
                  <p className="notice">
                    Review opening balances and account mappings with your
                    accountant. Inventory valuation and cost-of-goods-sold
                    journals require manual accounting entries.
                  </p>
                  {admin && (
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() =>
                        act(() => post("/enterprise/ledger/initialize"))
                      }
                    >
                      Initialize ledger from existing records
                    </button>
                  )}
                </section>
              ) : (
                <>
                  <div className="row">
                    <label>
                      Balances as of
                      <input
                        type="date"
                        value={asOf}
                        onChange={(e) => setAsOf(e.target.value)}
                      />
                    </label>
                    <button
                      className="btn"
                      onClick={() =>
                        saveCSV(
                          "trial-balance.csv",
                          [
                            "code",
                            "name",
                            "type",
                            "debit",
                            "credit",
                            "balance",
                          ],
                          data.trial.accounts,
                        )
                      }
                    >
                      <Download size={15} />
                      Export trial balance
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        open("Add ledger account", "/ledger/accounts", [
                          field("code", "Account code"),
                          field("name", "Account name"),
                          field("type", "Account type", "select", {
                            options: [
                              "asset",
                              "liability",
                              "equity",
                              "income",
                              "expense",
                            ],
                          }),
                        ])
                      }
                    >
                      Add account
                    </button>
                    <button
                      className="btn primary"
                      onClick={() => {
                        setLedgerLines([
                          { account: "", debit: "0", credit: "0" },
                          { account: "", debit: "0", credit: "0" },
                        ]);
                        setDialog({
                          kind: "journal",
                          title: "Post balanced journal",
                        });
                      }}
                    >
                      Post manual journal
                    </button>
                  </div>
                  <div className="premium-metrics">
                    <Metric label="Assets" value={money(data.trial.assets)} />
                    <Metric
                      label="Liabilities"
                      value={money(data.trial.liabilities)}
                    />
                    <Metric
                      label="Cumulative net profit"
                      value={money(data.trial.netProfit)}
                    />
                    <Metric
                      label="Unbalanced amount"
                      value={money(data.trial.debits - data.trial.credits)}
                    />
                  </div>
                  <section className="card premium-section">
                    <h2>Financial statements</h2>
                    <div className="enterprise-statements">
                      <div>
                        <h3>Profit & loss · cumulative</h3>
                        <p>
                          Income <strong>{money(data.trial.income)}</strong>
                        </p>
                        <p>
                          Expenses <strong>{money(data.trial.expenses)}</strong>
                        </p>
                        <p>
                          Net result{" "}
                          <strong>{money(data.trial.netProfit)}</strong>
                        </p>
                      </div>
                      <div>
                        <h3>Balance sheet</h3>
                        <p>
                          Assets <strong>{money(data.trial.assets)}</strong>
                        </p>
                        <p>
                          Liabilities{" "}
                          <strong>{money(data.trial.liabilities)}</strong>
                        </p>
                        <p>
                          Equity and current earnings{" "}
                          <strong>
                            {money(data.trial.equity + data.trial.netProfit)}
                          </strong>
                        </p>
                      </div>
                    </div>
                  </section>
                  <section className="card premium-section">
                    <h2>Chart of accounts & trial balance</h2>
                    <Table
                      headers={[
                        "Code",
                        "Account",
                        "Type",
                        "Debit",
                        "Credit",
                        "Net debit / (credit)",
                      ]}
                      rows={data.trial.accounts.map((a: Row) => [
                        a.code,
                        a.name,
                        a.type,
                        money(a.debit),
                        money(a.credit),
                        money(a.balance),
                      ])}
                    />
                  </section>
                  <section className="card premium-section">
                    <h3>Recent journal entries</h3>
                    {data.journals.map((j: Row) => (
                      <article className="enterprise-order" key={j.id}>
                        <div className="premium-between">
                          <div>
                            <strong>
                              {j.date} · {j.description}
                            </strong>
                            <small className="premium-sub">
                              {j.kind} · {j.id}
                            </small>
                          </div>
                          {j.kind === "manual" && !j.reversedBy && (
                            <button
                              className="text-button"
                              onClick={() =>
                                open(
                                  "Reverse manual journal",
                                  `/ledger/journals/${j.id}/reverse`,
                                  [
                                    dateField(),
                                    field(
                                      "reason",
                                      "Reversal reason",
                                      "textarea",
                                    ),
                                  ],
                                )
                              }
                            >
                              Reverse
                            </button>
                          )}
                        </div>
                        <Table
                          headers={["Account", "Debit", "Credit"]}
                          rows={j.lines.map((l: Row) => [
                            l.account,
                            money(l.debit),
                            money(l.credit),
                          ])}
                        />
                      </article>
                    ))}
                  </section>
                </>
              )}
            </>
          )}
          {section === "automations" && (
            <>
              <button
                className="btn primary enterprise-fit"
                onClick={() =>
                  open("Create workflow rule", "/automations", [
                    field("name", "Rule name"),
                    branchField,
                    field("trigger", "Trigger", "select", {
                      options: [
                        {
                          value: "invoice.overdue",
                          label: "Invoice overdue by days",
                        },
                        {
                          value: "invoice.discount",
                          label: "Invoice discount percentage",
                        },
                        {
                          value: "stock.low",
                          label: "Stock at or below target",
                        },
                      ],
                    }),
                    field(
                      "threshold",
                      "Days / percentage threshold",
                      "number",
                      { value: 7, min: 0, max: 365 },
                    ),
                    field("action", "Action", "select", {
                      options: [
                        { value: "task", label: "Create follow-up task" },
                        {
                          value: "approval",
                          label:
                            "Require invoice approval (discount trigger only)",
                        },
                      ],
                      value: "task",
                    }),
                    field("assigneeId", "Task assignee", "select", {
                      options: options("team", "name"),
                      value: user.id,
                    }),
                  ])
                }
              >
                <Plus size={15} />
                Create rule
              </button>
              <p className="notice">
                Rules create local follow-ups or require approval. They do not
                send external messages. Background jobs evaluate task rules
                while the server runs.
              </p>
              <section className="card premium-section">
                <Table
                  headers={[
                    "Rule",
                    "Trigger",
                    "Threshold",
                    "Action",
                    "Status",
                    "",
                  ]}
                  rows={data.rules.map((r: Row) => [
                    r.name,
                    r.trigger,
                    r.threshold,
                    r.action,
                    r.enabled ? "Enabled" : "Paused",
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        act(() =>
                          post(`/enterprise/automations/${r.id}/toggle`, {
                            enabled: !r.enabled,
                          }),
                        )
                      }
                    >
                      {r.enabled ? "Pause" : "Enable"}
                    </button>,
                  ])}
                />
              </section>
              <TaskTable
                tasks={data.tasks}
                boot={boot}
                busy={busy}
                complete={(id: string) =>
                  act(() => post(`/enterprise/tasks/${id}/complete`))
                }
              />
            </>
          )}
          {section === "tasks" && (
            <TaskTable
              tasks={data.tasks}
              boot={boot}
              busy={busy}
              complete={(id: string) =>
                act(() => post(`/enterprise/tasks/${id}/complete`))
              }
            />
          )}
          {section === "collections" && (
            <>
              <section className="card premium-section">
                <h2>Collection priorities</h2>
                <Table
                  headers={[
                    "Invoice",
                    "Customer",
                    "Due date",
                    "Outstanding",
                    "Follow-up",
                  ]}
                  rows={data.invoices.map((i: Row) => [
                    <button
                      className="text-button"
                      onClick={() => selectInvoice(i)}
                    >
                      {i.invoiceNo}
                    </button>,
                    i.customerDetails.customerName,
                    i.dueDate,
                    money(
                      Math.max(
                        0,
                        i.grandTotal -
                          (i.amountPaid || 0) -
                          (i.creditAmount || 0),
                      ),
                    ),
                    manager ? (
                      <div className="row">
                        <button
                          className="btn"
                          onClick={() =>
                            open(
                              "Record customer payment promise",
                              "/collections/promises",
                              [
                                field(
                                  "amount",
                                  "Promised amount (INR)",
                                  "number",
                                  {
                                    value: Math.max(
                                      0,
                                      i.grandTotal -
                                        (i.amountPaid || 0) -
                                        (i.creditAmount || 0),
                                    ),
                                    min: 0.01,
                                  },
                                ),
                                dateField("dueDate", "Promise date"),
                                field("notes", "Notes", "textarea", {
                                  required: false,
                                }),
                              ],
                              { invoiceId: i.id },
                            )
                          }
                        >
                          Promise
                        </button>
                        <button
                          className="btn"
                          onClick={() =>
                            open(
                              "Record payment dispute",
                              "/collections/disputes",
                              [field("reason", "Dispute details", "textarea")],
                              { invoiceId: i.id },
                            )
                          }
                        >
                          Dispute
                        </button>
                        <button
                          className="btn"
                          onClick={() =>
                            open(
                              "Schedule collection follow-up",
                              "/collections/tasks",
                              [
                                field(
                                  "description",
                                  "Follow-up task",
                                  "textarea",
                                ),
                                dateField("dueDate", "Follow-up date"),
                                field(
                                  "assigneeId",
                                  "Assigned teammate",
                                  "select",
                                  {
                                    options: options("team", "name"),
                                    value: user.id,
                                  },
                                ),
                              ],
                              { invoiceId: i.id },
                            )
                          }
                        >
                          Task
                        </button>
                      </div>
                    ) : (
                      "Review only"
                    ),
                  ])}
                />
              </section>
              <section className="card premium-section">
                <h3>Payment promises</h3>
                <p className="muted">
                  Promises do not record receipts. Jobs compare collected
                  balances and promise dates to mark them kept or broken.
                </p>
                <Table
                  headers={[
                    "Invoice",
                    "Promised date",
                    "Amount",
                    "Status",
                    "Notes",
                  ]}
                  rows={data.promises.map((p: Row) => [
                    invoices.find((i) => i.id === p.invoiceId)?.invoiceNo ||
                      p.invoiceId,
                    p.dueDate,
                    money(p.amount),
                    p.status,
                    p.notes,
                  ])}
                />
              </section>
              <section className="card premium-section">
                <h3>Payment disputes</h3>
                <Table
                  headers={["Invoice", "Reason", "Status", "Resolution"]}
                  rows={data.disputes.map((d: Row) => [
                    invoices.find((i) => i.id === d.invoiceId)?.invoiceNo ||
                      d.invoiceId,
                    d.reason,
                    d.status,
                    d.status === "resolved" ? (
                      d.resolution
                    ) : manager ? (
                      <button
                        className="btn"
                        onClick={() =>
                          open(
                            "Resolve payment dispute",
                            `/collections/disputes/${d.id}/resolve`,
                            [field("resolution", "Resolution", "textarea")],
                          )
                        }
                      >
                        Resolve
                      </button>
                    ) : null,
                  ])}
                />
              </section>
              <TaskTable
                tasks={data.tasks}
                boot={boot}
                busy={busy}
                complete={(id: string) =>
                  act(() => post(`/enterprise/tasks/${id}/complete`))
                }
              />
            </>
          )}
          {section === "replenishment" && (
            <>
              <p className="notice">
                Suggestions use the last 30 days of posted sales, restocked
                returns, current stock and unreceived issued orders. Review the
                supplier and quantity before creating a purchase order.
              </p>
              <section className="card premium-section">
                <Table
                  headers={[
                    "Product",
                    "Available",
                    "On order",
                    "Sold / 30 days",
                    "Target",
                    "Suggested order",
                    "Planning",
                  ]}
                  rows={data.suggestions.map((p: Row) => [
                    <>
                      <strong>{p.name}</strong>
                      <small className="premium-sub">{p.sku}</small>
                    </>,
                    p.available,
                    p.onOrder,
                    p.sold30Days,
                    p.target,
                    p.suggested,
                    <div className="row">
                      <button
                        className="btn"
                        onClick={() =>
                          open(
                            "Update replenishment assumptions",
                            `/replenishment/${p.productId}`,
                            [
                              field(
                                "supplierId",
                                "Preferred supplier",
                                "select",
                                {
                                  options: data.suppliers.map((s: Row) => ({
                                    value: s.id,
                                    label: s.name,
                                  })),
                                  required: false,
                                  value: p.supplierId || "",
                                },
                              ),
                              field(
                                "leadDays",
                                "Supplier lead time (days)",
                                "number",
                                {
                                  value: p.leadDays,
                                  min: 0,
                                  max: 365,
                                  step: 1,
                                },
                              ),
                              field(
                                "safetyDays",
                                "Safety cover (days)",
                                "number",
                                {
                                  value: p.safetyDays,
                                  min: 0,
                                  max: 365,
                                  step: 1,
                                },
                              ),
                              field(
                                "minOrder",
                                "Minimum order quantity",
                                "number",
                                { value: p.minOrder, min: 1, step: 1 },
                              ),
                              field("packSize", "Order pack size", "number", {
                                value: p.packSize,
                                min: 1,
                                step: 1,
                              }),
                            ],
                          )
                        }
                      >
                        Assumptions
                      </button>
                      <button
                        className="text-button"
                        onClick={() => navigate("enterprise-purchasing")}
                      >
                        Purchase order
                        <ArrowUpRight size={13} />
                      </button>
                    </div>,
                  ])}
                />
              </section>
            </>
          )}
          {section === "reports" && (
            <>
              <section className="card premium-section">
                <h2>Build a report</h2>
                <form
                  className="enterprise-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget),
                      result = await act(
                        () =>
                          post("/enterprise/reports", {
                            name: f.get("name"),
                            dataset: reportDataset,
                            columns: reportFields,
                            from: f.get("from") || undefined,
                            to: f.get("to") || undefined,
                            schedule: f.get("schedule"),
                            branchId: f.get("branchId"),
                          }),
                        "Report saved.",
                      );
                    if (result) (e.target as HTMLFormElement).reset();
                  }}
                >
                  <div className="enterprise-form-grid">
                    <label>
                      Report name
                      <input name="name" required />
                    </label>
                    <label>
                      Dataset
                      <select
                        value={reportDataset}
                        onChange={(e) => {
                          setReportDataset(e.target.value);
                          setReportFields(reportColumns[e.target.value]);
                        }}
                      >
                        {Object.keys(data.columns).map((d) => (
                          <option key={d}>{d}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      From date
                      <input type="date" name="from" />
                    </label>
                    <label>
                      Through date
                      <input type="date" name="to" />
                    </label>
                    <label>
                      Scope
                      <select
                        name="branchId"
                        defaultValue={boot.currentBranchId || "*"}
                      >
                        {!boot.restricted && (
                          <option value="*">All branches</option>
                        )}
                        {boot.branches.map((b: Row) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Local export schedule
                      <select name="schedule">
                        <option value="none">Manual</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly · Monday</option>
                      </select>
                    </label>
                  </div>
                  <fieldset className="enterprise-columns">
                    <legend>Columns</legend>
                    {data.columns[reportDataset].map((c: string) => (
                      <label key={c}>
                        <input
                          type="checkbox"
                          checked={reportFields.includes(c)}
                          onChange={(e) =>
                            setReportFields(
                              e.target.checked
                                ? [...reportFields, c]
                                : reportFields.filter((x) => x !== c),
                            )
                          }
                        />
                        {c}
                      </label>
                    ))}
                  </fieldset>
                  <button
                    className="btn primary"
                    disabled={busy || !reportFields.length}
                  >
                    Save report
                  </button>
                </form>
                <p className="muted">
                  Exports are private CSV snapshots, up to 5,000 rows each.
                  Scheduling generates files locally; no email is sent.
                </p>
              </section>
              <section className="card premium-section">
                <h3>Saved reports</h3>
                <Table
                  headers={["Report", "Dataset", "Schedule", "Actions"]}
                  rows={data.reports.map((r: Row) => [
                    r.name,
                    r.dataset,
                    r.enabled ? r.schedule : "Paused",
                    <div className="row">
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={async () => {
                          const result = await act(
                            () => post(`/enterprise/reports/${r.id}/run`),
                            "Report generated.",
                          );
                          if (result) setDetail({ kind: "report", ...result });
                        }}
                      >
                        Run & preview
                      </button>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() =>
                          act(() =>
                            post(`/enterprise/reports/${r.id}/toggle`, {
                              enabled: !r.enabled,
                            }),
                          )
                        }
                      >
                        {r.enabled ? "Pause" : "Resume"}
                      </button>
                    </div>,
                  ])}
                />
              </section>
              <section className="card premium-section">
                <h3>Generated exports</h3>
                <Table
                  headers={["Report", "Generated", "Rows", "Download"]}
                  rows={data.runs.map((r: Row) => [
                    r.name,
                    new Date(r.createdAt).toLocaleString("en-IN"),
                    r.rowCount,
                    <a
                      className="text-button"
                      href={`/api/enterprise/reports/runs/${r.id}/download`}
                    >
                      Download CSV
                      <Download size={14} />
                    </a>,
                  ])}
                />
              </section>
            </>
          )}
          {section === "branches" && (
            <>
              <div className="row">
                <label>
                  Current branch view
                  <select
                    value={data.currentBranchId}
                    disabled={busy}
                    onChange={async (e) => {
                      const result = await act(
                        () =>
                          post("/enterprise/branches/select", {
                            branchId: e.target.value,
                          }),
                        "Branch selected.",
                      );
                      if (result) location.reload();
                    }}
                  >
                    {!boot.restricted && (
                      <option value="*">All branches</option>
                    )}
                    {data.branches.map((b: Row) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                {admin && (
                  <>
                    <button
                      className="btn primary"
                      onClick={() =>
                        open("Create business branch", "/branches", [
                          field("name", "Branch name"),
                          field(
                            "code",
                            "Document code (2–12 characters)",
                            "text",
                            {
                              help: "Letters, numbers and hyphens. A dedicated receiving warehouse is created.",
                            },
                          ),
                        ])
                      }
                    >
                      Add branch
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        setDialog({
                          kind: "membership",
                          title: "Set teammate branch access",
                        })
                      }
                    >
                      Set team branch access
                    </button>
                  </>
                )}
              </div>
              <p className="notice">
                Branch selection filters financial records. Restricted teammates
                can use branch documents and these scoped workspaces;
                organization-wide GST, inventory settings and integrations
                require unrestricted access. Product/customer master data is
                shared.
              </p>
              <section className="card premium-section">
                <h2>Branch performance</h2>
                <Table
                  headers={[
                    "Branch",
                    "Document prefix",
                    "Sales incl. tax",
                    "Outstanding",
                    "Posted documents",
                  ]}
                  rows={data.branches.map((b: Row) => {
                    const s = data.summary.find(
                      (s: Row) => s.branchId === b.id,
                    );
                    return [
                      b.name,
                      b.code,
                      s ? money(s.sales) : "—",
                      s ? money(s.outstanding) : "—",
                      s?.documents ?? "—",
                    ];
                  })}
                />
              </section>
              {admin && (
                <section className="card premium-section">
                  <h3>Restricted memberships</h3>
                  <Table
                    headers={["Team member", "Allowed branches"]}
                    rows={data.memberships.map((m: Row) => [
                      boot.team.find((u: Row) => u.id === m.userId)?.name,
                      m.branchIds
                        .map(
                          (id: string) =>
                            data.branches.find((b: Row) => b.id === id)?.name ||
                            id,
                        )
                        .join(", ") || "No branch assigned",
                    ])}
                  />
                </section>
              )}
            </>
          )}
          {section === "currency-corrections" && (
            <>
              <p className="notice">
                Credit notes reduce the original foreign receivable. Refunds
                record payments you have already made and retain the
                invoice-rate carrying amount and refund exchange difference. No
                money is transferred.
              </p>
              <section className="card premium-section">
                <h2>Foreign invoices</h2>
                <Table
                  headers={["Invoice", "Currency total", "Credited", "Actions"]}
                  rows={data.invoices.map((i: Row) => [
                    <button
                      className="text-button"
                      onClick={() => selectInvoice(i)}
                    >
                      {i.invoiceNo}
                    </button>,
                    `${i.fx.currency} ${i.fx.foreignTotal.toFixed(2)}`,
                    `${i.fx.currency} ${data.notes
                      .filter((n: Row) => n.invoiceId === i.id)
                      .reduce((s: number, n: Row) => s + n.foreignAmount, 0)
                      .toFixed(2)}`,
                    manager ? (
                      <div className="row">
                        <button
                          className="btn"
                          onClick={() =>
                            open(
                              "Issue foreign-currency credit",
                              "/currency-corrections/notes",
                              [
                                field(
                                  "amount",
                                  `Credit amount (${i.fx.currency})`,
                                  "number",
                                  { min: 0.01 },
                                ),
                                dateField(),
                                field("reason", "Credit reason", "textarea"),
                              ],
                              { invoiceId: i.id },
                            )
                          }
                        >
                          Credit note
                        </button>
                        <button
                          className="btn"
                          onClick={() =>
                            open(
                              "Record paid foreign refund",
                              "/currency-corrections/refunds",
                              [
                                field(
                                  "amount",
                                  `Refund amount (${i.fx.currency})`,
                                  "number",
                                  { min: 0.01 },
                                ),
                                field(
                                  "exchangeRate",
                                  `INR paid for 1 ${i.fx.currency}`,
                                  "number",
                                  {
                                    min: 0.000001,
                                    step: 0.000001,
                                    value: i.fx.exchangeRate,
                                  },
                                ),
                                dateField(),
                                field("reference", "Bank refund reference"),
                                field(
                                  "confirmed",
                                  "I confirmed the refund was paid",
                                  "checkbox",
                                ),
                              ],
                              { invoiceId: i.id },
                            )
                          }
                        >
                          Record refund
                        </button>
                      </div>
                    ) : (
                      "Review only"
                    ),
                  ])}
                />
              </section>
              <section className="card premium-section">
                <h3>Foreign credit notes</h3>
                <Table
                  headers={[
                    "Number",
                    "Date",
                    "Foreign credit",
                    "INR carrying value",
                    "Reason",
                    "Document",
                  ]}
                  rows={data.notes.map((n: Row) => [
                    n.number,
                    n.date,
                    `${n.currency} ${n.foreignAmount.toFixed(2)}`,
                    money(n.carryingAmount),
                    n.reason,
                    <button
                      className="text-button"
                      onClick={() => {
                        const i = data.invoices.find(
                          (i: Row) => i.id === n.invoiceId,
                        );
                        if (!i) return;
                        const fraction = n.carryingAmount / i.grandTotal,
                          settings = {
                            ...SaaSStore.getOrganisations()[0],
                            businessName: SaaSStore.getOrganisations()[0]?.name,
                          };
                        downloadInvoicePDF(
                          {
                            ...i,
                            type: "credit_note",
                            invoiceNo: n.number,
                            invoiceDate: n.date,
                            dueDate: n.date,
                            grandTotal: n.carryingAmount,
                            subtotal: n.subtotal,
                            amountPaid: 0,
                            status: "Pending",
                            creditAmount: 0,
                            items: i.items.map((l: Row) => ({
                              ...l,
                              quantity: l.quantity * fraction,
                              amount: l.amount * fraction,
                              total: l.total * fraction,
                              cgst: l.cgst * fraction,
                              sgst: l.sgst * fraction,
                              igst: l.igst * fraction,
                            })),
                            cgstTotal: (i.cgstTotal || 0) * fraction,
                            sgstTotal: (i.sgstTotal || 0) * fraction,
                            igstTotal: (i.igstTotal || 0) * fraction,
                            fx: { ...i.fx, foreignTotal: n.foreignAmount },
                            notes: n.reason,
                          },
                          settings as any,
                        );
                      }}
                    >
                      Credit PDF
                    </button>,
                  ])}
                />
              </section>
              <section className="card premium-section">
                <h3>Foreign refund history</h3>
                <Table
                  headers={[
                    "Date",
                    "Reference",
                    "Foreign paid",
                    "INR paid",
                    "Exchange gain / (loss)",
                  ]}
                  rows={data.refunds.map((r: Row) => [
                    r.date,
                    r.reference,
                    `${r.currency} ${r.foreignAmount.toFixed(2)}`,
                    money(r.receivedINR),
                    money(r.exchangeDifference),
                  ])}
                />
              </section>
            </>
          )}
        </>
      )}
      {dialog && dialog.kind !== "journal" && dialog.kind !== "membership" && (
        <DataForm
          key={dialog.title + dialog.path}
          {...dialog}
          boot={{ ...boot, suppliers: data?.suppliers }}
          busy={busy}
          error={error}
          close={() => setDialog(null)}
          save={async (body: Row) => {
            if (dialog.path === "/accountant/reviews") {
              const [table, recordId] = String(body.target || "").split(":");
              body = { ...body, table, recordId };
            }
            const result = await act(() =>
              post("/enterprise" + dialog.path, body),
            );
            if (result) setDialog(null);
          }}
        />
      )}
      {dialog?.kind === "journal" && (
        <Dialog
          title="Post balanced journal"
          wide
          onClose={() => setDialog(null)}
        >
          <form
            className="dialog-body enterprise-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                result = await act(
                  () =>
                    post("/enterprise/ledger/journals", {
                      date: f.get("date"),
                      description: f.get("description"),
                      branchId: f.get("branchId"),
                      lines: ledgerLines,
                      requestKey:
                        dialog.requestKey ||
                        (dialog.requestKey = crypto.randomUUID()),
                    }),
                  "Journal posted.",
                );
              if (result) setDialog(null);
            }}
          >
            {error && (
              <p className="notice error" role="alert">
                {error}
              </p>
            )}
            <div className="enterprise-form-grid">
              <label>
                Posting date
                <input
                  name="date"
                  type="date"
                  required
                  defaultValue={today()}
                />
              </label>
              <label>
                Branch
                <select name="branchId" defaultValue={bid}>
                  {boot?.branches.map((b: Row) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="span-two">
                Description
                <input name="description" required />
              </label>
            </div>
            <Table
              headers={["Account", "Debit", "Credit"]}
              rows={ledgerLines.map((l, i) => [
                <select
                  aria-label={`Journal account ${i + 1}`}
                  required
                  value={l.account}
                  onChange={(e) =>
                    setLedgerLines(
                      ledgerLines.map((x, j) =>
                        j === i ? { ...x, account: e.target.value } : x,
                      ),
                    )
                  }
                >
                  <option value="">Choose account</option>
                  {data?.trial.accounts.map((a: Row) => (
                    <option key={a.code} value={a.code}>
                      {a.code} · {a.name}
                    </option>
                  ))}
                </select>,
                <input
                  aria-label={`Journal debit ${i + 1}`}
                  type="number"
                  min="0"
                  step="0.01"
                  value={l.debit}
                  onChange={(e) =>
                    setLedgerLines(
                      ledgerLines.map((x, j) =>
                        j === i ? { ...x, debit: e.target.value } : x,
                      ),
                    )
                  }
                />,
                <input
                  aria-label={`Journal credit ${i + 1}`}
                  type="number"
                  min="0"
                  step="0.01"
                  value={l.credit}
                  onChange={(e) =>
                    setLedgerLines(
                      ledgerLines.map((x, j) =>
                        j === i ? { ...x, credit: e.target.value } : x,
                      ),
                    )
                  }
                />,
              ])}
            />
            <button
              type="button"
              className="btn"
              onClick={() =>
                setLedgerLines([
                  ...ledgerLines,
                  { account: "", debit: "0", credit: "0" },
                ])
              }
            >
              Add journal line
            </button>
            <button className="btn primary" disabled={busy}>
              Post balanced journal
            </button>
          </form>
        </Dialog>
      )}
      {dialog?.kind === "membership" && (
        <Dialog
          title="Set teammate branch access"
          onClose={() => setDialog(null)}
        >
          <MembershipForm
            boot={boot}
            busy={busy}
            error={error}
            save={async (body: Row) => {
              const r = await act(
                () => post("/enterprise/branches/memberships", body),
                "Branch permissions saved; affected sessions ended.",
              );
              if (r) setDialog(null);
            }}
          />
        </Dialog>
      )}
      {detail && (
        <Dialog
          title={
            detail.kind === "statement"
              ? "Supplier statement"
              : "Report preview"
          }
          wide
          onClose={() => setDetail(null)}
        >
          <div className="dialog-body">
            {detail.kind === "statement" ? (
              <>
                <h3>{detail.supplier.name}</h3>
                <button
                  className="btn"
                  onClick={() =>
                    saveCSV(
                      "supplier-statement.csv",
                      [
                        "date",
                        "type",
                        "reference",
                        "debit",
                        "credit",
                        "balance",
                      ],
                      detail.entries,
                    )
                  }
                >
                  Export statement CSV
                </button>
                <Table
                  headers={[
                    "Date",
                    "Type",
                    "Reference",
                    "Payment",
                    "Bill",
                    "Balance due",
                  ]}
                  rows={detail.entries.map((e: Row) => [
                    e.date,
                    e.type,
                    e.reference,
                    money(e.debit),
                    money(e.credit),
                    money(e.balance),
                  ])}
                />
              </>
            ) : (
              <>
                <a
                  className="btn"
                  href={`/api/enterprise/reports/runs/${detail.run.id}/download`}
                >
                  Download full CSV
                </a>
                <p className="muted">
                  Showing up to 100 rows. Generated export contains{" "}
                  {detail.run.rowCount} rows.
                </p>
                <Table
                  headers={detail.columns}
                  rows={detail.rows.map((r: Row) =>
                    detail.columns.map((c: string) => String(r[c] ?? "")),
                  )}
                />
              </>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
function TaskTable({ tasks, boot, busy, complete }: any) {
  return (
    <section className="card premium-section">
      <h3>Follow-up tasks</h3>
      <Table
        headers={["Task", "Due", "Assigned to", "Status", ""]}
        rows={tasks.map((t: Row) => [
          t.description,
          t.dueDate,
          boot.team.find((u: Row) => u.id === t.assigneeId)?.name || "Teammate",
          t.completedAt ? "Completed" : "Open",
          !t.completedAt && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => complete(t.id)}
            >
              Complete
            </button>
          ),
        ])}
      />
    </section>
  );
}
function MembershipForm({ boot, busy, error, save }: any) {
  const [userId, setUserId] = useState(""),
    [ids, setIds] = useState<string[]>([]);
  return (
    <form
      className="dialog-body enterprise-form"
      onSubmit={(e) => {
        e.preventDefault();
        save({ userId, branchIds: ids });
      }}
    >
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      <label>
        Team member
        <select
          required
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
        >
          <option value="">Choose teammate</option>
          {boot.team
            .filter((u: Row) => !["org_admin", "super_admin"].includes(u.role))
            .map((u: Row) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
        </select>
      </label>
      <fieldset className="enterprise-columns">
        <legend>Allowed branches</legend>
        {boot.branches.map((b: Row) => (
          <label key={b.id}>
            <input
              type="checkbox"
              checked={ids.includes(b.id)}
              onChange={(e) =>
                setIds(
                  e.target.checked
                    ? [...ids, b.id]
                    : ids.filter((i) => i !== b.id),
                )
              }
            />
            {b.name}
          </label>
        ))}
      </fieldset>
      <p className="notice">
        This replaces branch permissions and ends this teammate’s sessions. An
        empty selection grants no branch access. Administrators retain
        organization-wide access.
      </p>
      <button className="btn primary" disabled={busy || !userId}>
        Save branch access
      </button>
    </form>
  );
}
