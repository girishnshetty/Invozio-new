import Decimal from "decimal.js";
import { invoiceDue, postedDocument, saleDocument } from "./commerce";
type Row = Record<string, any>;
export const premiumCollections = [
  "projects",
  "project_milestones",
  "project_costs",
  "forecast_settings",
  "forecast_items",
  "approval_policies",
  "period_locks",
  "customer_access",
  "customer_queries",
  "api_keys",
  "api_events",
  "api_endpoints",
  "api_deliveries",
  "fx_settlements",
  "security_settings",
];
export const currencies = ["USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD"];
export const decimalMoney = (v: Decimal.Value) =>
  new Decimal(v || 0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
export function validDate(value: any): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + "T12:00:00Z")) &&
    new Date(value + "T12:00:00Z").toISOString().slice(0, 10) === value
  );
}
export function openPeriod(
  db: Record<string, Row[]>,
  orgId: string,
  date: string,
  fail: (status: number, message: string) => never,
) {
  if (!validDate(date)) fail(400, "Enter a valid accounting date.");
  if (
    (db.period_locks || []).some(
      (p) =>
        p.orgId === orgId &&
        !p.reopenedAt &&
        date >= p.startDate &&
        date <= p.endDate,
    )
  )
    fail(
      409,
      "This accounting period is closed. An administrator must reopen it with a reason before changing records.",
    );
}
export function approvalPolicy(
  db: Record<string, Row[]>,
  orgId: string,
  amount: number,
) {
  return (db.approval_policies || [])
    .filter((p) => p.orgId === orgId && p.enabled && amount >= p.threshold)
    .sort((a, b) => b.threshold - a.threshold)[0];
}
export function approvalStep(
  db: Record<string, Row[]>,
  invoice: Row,
  user: Row,
  action: string,
  comment: string,
  fail: (status: number, message: string) => never,
) {
  const policy = approvalPolicy(db, invoice.orgId, invoice.grandTotal);
  const eligible = ["org_admin", "super_admin", "manager"].includes(user.role);
  if (action === "submit" && invoice.workflow === "draft")
    return {
      workflow: "review",
      approvalVotes: [],
      approvalRequiredCount: policy?.approverCount || 1,
      approvalNoSelf: policy?.preventSelfApproval === true,
      approvalPolicyId: policy?.id || null,
    };
  if (invoice.workflow !== "review" || !eligible)
    fail(400, "This approval transition is not allowed.");
  if (action === "return") {
    if (!comment.trim()) fail(400, "Provide a rejection reason.");
    return {
      workflow: "draft",
      approvalVotes: [],
      rejectionReason: comment.trim().slice(0, 1000),
    };
  }
  if (action !== "approve") fail(400, "Choose submit, approve or return.");
  if (
    invoice.approvalNoSelf &&
    (invoice.createdById
      ? invoice.createdById === user.id
      : invoice.createdBy === user.name)
  )
    fail(403, "A different manager must approve this document.");
  const votes = invoice.approvalVotes || [];
  if (votes.some((v: Row) => v.userId === user.id))
    fail(409, "You have already approved this revision.");
  const next = [
    ...votes,
    { userId: user.id, name: user.name, at: new Date().toISOString() },
  ];
  return {
    approvalVotes: next,
    workflow:
      next.length >= (invoice.approvalRequiredCount || 1)
        ? "approved"
        : "review",
  };
}
export function projectSummary(db: Record<string, Row[]>, project: Row) {
  const invoices = (db.invoices || []).filter(
    (i) =>
      i.orgId === project.orgId &&
      i.projectId === project.id &&
      saleDocument(i),
  );
  const posted = invoices.filter(postedDocument);
  const cost = (db.project_costs || [])
    .filter((c) => c.orgId === project.orgId && c.projectId === project.id)
    .reduce((s, c) => s + c.amount, 0);
  const billed = posted.reduce(
    (s, i) => s + i.grandTotal - (i.creditAmount || 0),
    0,
  );
  const revenue = posted.reduce((s, i) => s + i.subtotal, 0);
  return {
    ...project,
    billed: decimalMoney(billed),
    collected: decimalMoney(
      posted.reduce((s, i) => s + (i.amountPaid || 0), 0),
    ),
    outstanding: decimalMoney(posted.reduce((s, i) => s + invoiceDue(i), 0)),
    recordedCost: decimalMoney(cost),
    indicativeProfit: decimalMoney(revenue - cost),
    invoices: invoices.map((i) => i.id),
  };
}
export function cashForecast(
  db: Record<string, Row[]>,
  orgId: string,
  asOf: string,
) {
  const settings = (db.forecast_settings || []).find(
    (s) => s.orgId === orgId,
  ) || { openingBalance: 0, delayDays: 0, collectionPercent: 100 };
  const day = (value: string) =>
    Math.floor(
      (Date.parse(value + "T12:00:00Z") - Date.parse(asOf + "T12:00:00Z")) /
        86400000,
    );
  const expected = (db.invoices || [])
    .filter(
      (i) =>
        i.orgId === orgId &&
        saleDocument(i) &&
        postedDocument(i) &&
        invoiceDue(i) > 0,
    )
    .map((i) => ({
      id: i.id,
      kind: "inflow",
      source: i.invoiceNo,
      date: i.dueDate,
      offset: Math.max(0, day(i.dueDate) + settings.delayDays),
      amount: decimalMoney(
        new Decimal(invoiceDue(i)).mul(settings.collectionPercent).div(100),
      ),
    }));
  const planned = (db.forecast_items || [])
    .filter((i) => i.orgId === orgId && !i.archivedAt && day(i.date) >= 0)
    .map((i) => ({ ...i, offset: day(i.date), source: i.label }));
  const entries: Row[] = [...expected, ...planned].sort(
    (a, b) => a.offset - b.offset,
  );
  return {
    asOf,
    settings,
    entries: entries.filter((e) => e.offset <= 90),
    periods: [30, 60, 90].map((days) => {
      const rows = entries.filter((e) => e.offset <= days),
        inflow = decimalMoney(
          rows
            .filter((e) => e.kind === "inflow")
            .reduce((s, e) => s + e.amount, 0),
        ),
        outflow = decimalMoney(
          rows
            .filter((e) => e.kind === "outflow")
            .reduce((s, e) => s + e.amount, 0),
        );
      return {
        days,
        inflow,
        outflow,
        closingBalance: decimalMoney(
          new Decimal(settings.openingBalance).add(inflow).sub(outflow),
        ),
      };
    }),
  };
}
export function foreignSnapshot(invoice: Row, currency: string, rate: number) {
  if (
    !currencies.includes(currency) ||
    !Number.isFinite(rate) ||
    rate <= 0 ||
    rate > 1000000
  )
    throw new Error(
      "Choose a supported currency and a positive INR-per-unit exchange rate.",
    );
  if (invoice.grandTotal <= 0)
    throw new Error("A foreign-currency invoice must have a positive total.");
  if (decimalMoney(new Decimal(invoice.grandTotal).div(rate)) <= 0)
    throw new Error("The foreign-currency total must be at least 0.01.");
  return {
    currency,
    exchangeRate: rate,
    foreignTotal: decimalMoney(new Decimal(invoice.grandTotal).div(rate)),
    baseCurrency: "INR",
    rateDate: invoice.invoiceDate,
  };
}
export function settlementAmounts(
  invoice: Row,
  amount: number,
  rate: number,
  settled: number,
) {
  if (
    !invoice.fx ||
    !Number.isFinite(amount) ||
    !Number.isFinite(rate) ||
    amount <= 0 ||
    rate <= 0 ||
    rate > 1000000 ||
    decimalMoney(amount) !== amount ||
    amount + settled > invoice.fx.foreignTotal + 0.00001
  )
    throw new Error(
      "Enter a positive foreign amount within the remaining invoice balance and a valid INR-per-unit settlement rate.",
    );
  const final = Math.abs(amount + settled - invoice.fx.foreignTotal) < 0.00001;
  const remaining = invoiceDue(invoice);
  const carryingAmount = final
    ? remaining
    : Math.min(
        remaining,
        decimalMoney(new Decimal(amount).mul(invoice.fx.exchangeRate)),
      );
  const receivedINR = decimalMoney(new Decimal(amount).mul(rate));
  return {
    carryingAmount,
    receivedINR,
    exchangeDifference: decimalMoney(
      new Decimal(receivedINR).sub(carryingAmount),
    ),
  };
}
