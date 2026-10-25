import Decimal from "decimal.js";
import { decimalMoney as cash, validDate, openPeriod } from "./premium";
import {
  invoiceDue,
  postedDocument,
  saleDocument,
  stockQuantity,
} from "./commerce";
export type BusinessRow = Record<string, any>;
export const enterpriseCollections = [
  "suppliers",
  "purchase_orders_v2",
  "goods_receipts",
  "supplier_bills",
  "supplier_payments",
  "time_entries",
  "time_timers",
  "accountant_reviews",
  "close_checklists",
  "ledger_settings",
  "ledger_accounts",
  "journal_entries",
  "ledger_sources",
  "automation_rules",
  "work_tasks",
  "collection_promises",
  "collection_disputes",
  "reorder_settings",
  "saved_reports",
  "report_runs",
  "branches",
  "branch_memberships",
  "fx_notes",
  "fx_refunds",
  "passkeys",
  "auth_challenges",
  "oidc_links",
  "oidc_states",
];
export const localDate = (date = new Date()) =>
  date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const administrator = (user: BusinessRow) =>
  ["org_admin", "super_admin"].includes(user.role);
export const financeUser = (user: BusinessRow) =>
  ["org_admin", "super_admin", "manager", "accountant"].includes(user.role);
export const branchOf = (row: BusinessRow) => row.branchId || "main";
export function branchAccess(
  db: Record<string, BusinessRow[]>,
  user: BusinessRow,
  branchId: string,
) {
  if (administrator(user)) return true;
  const membership = (db.branch_memberships || []).find(
    (m) => m.orgId === user.assignedOrgId && m.userId === user.id,
  );
  return !membership || membership.branchIds.includes(branchId);
}
export function restrictedBranches(
  db: Record<string, BusinessRow[]>,
  user: BusinessRow,
) {
  return (
    !administrator(user) &&
    (db.branch_memberships || []).some(
      (m) => m.orgId === user.assignedOrgId && m.userId === user.id,
    )
  );
}
export function visibleBranch(
  db: Record<string, BusinessRow[]>,
  user: BusinessRow,
  row: BusinessRow,
) {
  return (
    row.orgId === user.assignedOrgId &&
    branchAccess(db, user, branchOf(row)) &&
    (!user.currentBranchId ||
      user.currentBranchId === "*" ||
      branchOf(row) === user.currentBranchId)
  );
}
export function selectedBranch(
  db: Record<string, BusinessRow[]>,
  user: BusinessRow,
  requested?: string,
) {
  const branch =
    requested ||
    (user.currentBranchId && user.currentBranchId !== "*"
      ? user.currentBranchId
      : "main");
  if (branch === "*")
    throw new Error("Choose a specific branch before creating this record.");
  if (
    branch !== "main" &&
    !(db.branches || []).some(
      (b) => b.id === branch && b.orgId === user.assignedOrgId && b.isActive,
    )
  )
    throw new Error("Choose an active workspace branch.");
  if (!branchAccess(db, user, branch))
    throw new Error("You do not have access to this branch.");
  return branch;
}
export function billAmounts(items: BusinessRow[]) {
  const lines = items.map((i) => {
    const quantity = new Decimal(i.quantity),
      rate = new Decimal(i.rate),
      gstRate = new Decimal(i.gstRate || 0);
    if (
      !quantity.isFinite() ||
      quantity.lte(0) ||
      quantity.gt(1e8) ||
      !rate.isFinite() ||
      rate.lt(0) ||
      rate.gt(1e10) ||
      ![0, 5, 12, 18, 28].includes(gstRate.toNumber())
    )
      throw new Error(
        "Enter positive quantities, valid pretax rates and supported tax rates.",
      );
    const net = cash(quantity.mul(rate)),
      tax = cash(new Decimal(net).mul(gstRate).div(100));
    if (net > 1e12)
      throw new Error(
        "A purchase line cannot exceed the supported amount limit.",
      );
    return {
      ...i,
      quantity: quantity.toNumber(),
      rate: rate.toNumber(),
      gstRate: gstRate.toNumber(),
      net,
      tax,
      total: cash(net + tax),
    };
  });
  return {
    items: lines,
    subtotal: cash(lines.reduce((s, i) => s + i.net, 0)),
    tax: cash(lines.reduce((s, i) => s + i.tax, 0)),
    total: cash(lines.reduce((s, i) => s + i.total, 0)),
  };
}
export function supplierDue(
  db: Record<string, BusinessRow[]>,
  bill: BusinessRow,
) {
  if (bill.status !== "posted") return 0;
  return Math.max(
    0,
    cash(
      bill.total -
        (db.supplier_payments || [])
          .filter((p) => p.billId === bill.id && p.orgId === bill.orgId)
          .reduce((s, p) => s + p.amount, 0),
    ),
  );
}
export function purchaseStatus(
  db: Record<string, BusinessRow[]>,
  order: BusinessRow,
) {
  const received = (db.goods_receipts || [])
    .filter((r) => r.orderId === order.id && r.orgId === order.orgId)
    .flatMap((r) => r.items);
  const billed = (db.supplier_bills || [])
    .filter(
      (b) =>
        b.orderId === order.id &&
        b.orgId === order.orgId &&
        b.status === "posted",
    )
    .flatMap((b) => b.items);
  return order.items.map((i: BusinessRow) => ({
    ...i,
    received: received
      .filter((r) => r.lineId === i.id)
      .reduce((s, r) => s + r.quantity, 0),
    billed: billed
      .filter((r) => r.orderLineId === i.id)
      .reduce((s, r) => s + r.quantity, 0),
  }));
}
export function reorderSuggestions(
  db: Record<string, BusinessRow[]>,
  orgId: string,
  date = localDate(),
) {
  const start = new Date(date + "T12:00:00Z");
  start.setUTCDate(start.getUTCDate() - 30);
  const from = start.toISOString().slice(0, 10);
  return (db.products || [])
    .filter((p) => p.orgId === orgId && p.trackStock)
    .map((p) => {
      const config = (db.reorder_settings || []).find(
        (r) => r.orgId === orgId && r.productId === p.id,
      ) || { leadDays: 7, safetyDays: 7, minOrder: 1, packSize: 1 };
      const sold = (db.invoices || [])
        .filter(
          (i) =>
            i.orgId === orgId &&
            saleDocument(i) &&
            postedDocument(i) &&
            i.invoiceDate >= from &&
            i.invoiceDate <= date,
        )
        .flatMap((i) => i.items || [])
        .filter((i) => i.productId === p.id)
        .reduce((s, i) => s + i.quantity, 0);
      const returned = (db.credit_notes || [])
        .filter(
          (n) =>
            n.orgId === orgId && n.restock && n.date >= from && n.date <= date,
        )
        .flatMap((n) => n.items)
        .filter((i) => i.productId === p.id)
        .reduce((s, i) => s + i.quantity, 0);
      const daily = Math.max(0, sold - returned) / 30,
        available = stockQuantity(db, p),
        onOrder = (db.purchase_orders_v2 || [])
          .filter((o) => o.orgId === orgId && o.status === "issued")
          .flatMap((o) => purchaseStatus(db, o))
          .filter((i) => i.productId === p.id)
          .reduce((s, i) => s + Math.max(0, i.quantity - i.received), 0),
        target = Math.max(
          Number(p.reorderLevel || 0),
          daily * (config.leadDays + config.safetyDays),
        ),
        need = Math.max(0, target - available - onOrder),
        suggested =
          need > 0
            ? Math.max(
                config.minOrder,
                Math.ceil(need / config.packSize) * config.packSize,
              )
            : 0;
      return {
        productId: p.id,
        name: p.productName,
        sku: p.sku,
        available,
        onOrder,
        sold30Days: Math.max(0, sold - returned),
        dailySales: Math.round(daily * 1000) / 1000,
        target: Math.ceil(target),
        suggested,
        ...config,
      };
    });
}
export const defaultAccounts = [
  ["1000", "Cash and bank", "asset"],
  ["1100", "Trade receivables", "asset"],
  ["1200", "Input tax", "asset"],
  ["1300", "Inventory adjustments", "asset"],
  ["2000", "Trade payables", "liability"],
  ["2100", "Output tax", "liability"],
  ["3000", "Opening equity", "equity"],
  ["4000", "Sales revenue", "income"],
  ["4100", "Exchange gains", "income"],
  ["5000", "Purchases", "expense"],
  ["5100", "Operating expenses", "expense"],
  ["5200", "Sales returns", "expense"],
  ["5300", "Exchange losses", "expense"],
  ["5400", "Rounding differences", "expense"],
];
export function journalLines(lines: BusinessRow[]) {
  const sums = new Map<string, Decimal>();
  for (const line of lines) {
    const debit = Number(line.debit || 0),
      credit = Number(line.credit || 0);
    if (
      !Number.isFinite(debit) ||
      !Number.isFinite(credit) ||
      debit < 0 ||
      credit < 0 ||
      (debit && credit) ||
      cash(debit) !== debit ||
      cash(credit) !== credit
    )
      throw new Error(
        "Journal lines need nonnegative two-decimal debit or credit amounts.",
      );
    sums.set(
      line.account,
      new Decimal(sums.get(line.account) || 0).add(debit).sub(credit),
    );
  }
  const result = [...sums]
    .map(([account, v]) => ({
      account,
      debit: v.gt(0) ? cash(v) : 0,
      credit: v.lt(0) ? cash(v.neg()) : 0,
    }))
    .filter((l) => l.debit || l.credit);
  if (
    !result.length ||
    new Decimal(result.reduce((s, l) => s + l.debit, 0))
      .sub(result.reduce((s, l) => s + l.credit, 0))
      .abs()
      .gt(0.005)
  )
    throw new Error("Journal debits and credits must balance.");
  return result;
}
function signedLines(values: Record<string, number>) {
  return Object.entries(values)
    .map(([account, v]) => ({
      account,
      debit: v > 0 ? cash(v) : 0,
      credit: v < 0 ? cash(-v) : 0,
    }))
    .filter((l) => l.debit || l.credit);
}
export function ledgerProjection(
  db: Record<string, BusinessRow[]>,
  orgId: string,
) {
  const sources: BusinessRow[] = [];
  const add = (
    key: string,
    row: BusinessRow,
    date: string,
    values: Record<string, number>,
    description: string,
  ) => {
    const lines = signedLines(values);
    if (lines.length) {
      journalLines(lines);
      sources.push({
        key,
        orgId,
        branchId: branchOf(row),
        date,
        description,
        lines,
      });
    }
  };
  for (const i of (db.invoices || []).filter(
    (i) =>
      i.orgId === orgId &&
      postedDocument(i) &&
      ["invoice", "purchase_order", undefined].includes(i.type),
  )) {
    const total = cash(i.grandTotal),
      net = cash(i.subtotal),
      tax = cash(
        (i.cgstTotal || 0) +
          (i.sgstTotal || 0) +
          (i.igstTotal || 0) +
          (i.cessTotal || 0),
      ),
      round = cash(total - net - tax);
    if (i.type === "purchase_order") {
      add(
        "purchase:" + i.id,
        i,
        i.invoiceDate,
        { "5000": net, "1200": tax, "5400": round, "2000": -total },
        i.invoiceNo,
      );
      const paid = i.status === "Paid" ? total : Number(i.amountPaid || 0);
      if (paid)
        add(
          "purchase-payment:" + i.id,
          i,
          i.paymentDate || i.invoiceDate,
          { "2000": paid, "1000": -paid },
          "Purchase payment " + i.invoiceNo,
        );
    } else
      add(
        "invoice:" + i.id,
        i,
        i.invoiceDate,
        { "1100": total, "4000": -net, "2100": -tax, "5400": -round },
        i.invoiceNo,
      );
  }
  for (const p of (db.payment_entries || []).filter((p) => p.orgId === orgId)) {
    const invoice = db.invoices.find(
      (i) => i.id === p.invoiceId && i.orgId === orgId,
    );
    if (!invoice || !postedDocument(invoice)) continue;
    const fx = (db.fx_settlements || []).find((s) => s.id === p.fxSettlementId),
      amount = p.amount;
    const difference = fx?.exchangeDifference || 0;
    add(
      "receipt:" + p.id,
      { ...p, branchId: branchOf(invoice) },
      p.date,
      {
        "1000": cash(amount + difference),
        "1100": -amount,
        [difference >= 0 ? "4100" : "5300"]: -difference,
      },
      "Receipt " + (p.reference || invoice.invoiceNo),
    );
  }
  for (const c of (db.credit_notes || []).filter((c) => c.orgId === orgId)) {
    const invoice = db.invoices.find(
      (i) => i.id === c.invoiceId && i.orgId === orgId,
    );
    const net = c.subtotal || 0,
      tax = cash(
        (c.cgstTotal || 0) +
          (c.sgstTotal || 0) +
          (c.igstTotal || 0) +
          (c.cessTotal || 0),
      );
    add(
      "credit:" + c.id,
      { ...c, branchId: branchOf(invoice || c) },
      c.date,
      {
        "5200": net,
        "2100": -0 + tax,
        "5400": cash(c.total - net - tax),
        "1100": -c.total,
      },
      c.number,
    );
  }
  for (const e of (db.expenses || []).filter(
    (e) => e.orgId === orgId && !e.voidedAt && e.amount,
  ))
    add(
      "expense:" + e.id,
      e,
      e.date,
      { "5100": e.amount, "1000": -e.amount },
      e.description || e.category,
    );
  for (const b of (db.supplier_bills || []).filter(
    (b) => b.orgId === orgId && b.status === "posted",
  ))
    add(
      "supplier-bill:" + b.id,
      b,
      b.date,
      { "5000": b.subtotal, "1200": b.tax, "2000": -b.total },
      "Supplier bill " + b.number,
    );
  for (const p of (db.supplier_payments || []).filter((p) => p.orgId === orgId))
    add(
      "supplier-payment:" + p.id,
      p,
      p.date,
      { "2000": p.amount, "1000": -p.amount },
      "Supplier payment " + p.reference,
    );
  for (const r of (db.refund_entries || []).filter((r) => r.orgId === orgId)) {
    const invoice = db.invoices.find(
      (i) => i.id === r.invoiceId && i.orgId === orgId,
    );
    add(
      "refund:" + r.id,
      { ...r, branchId: branchOf(invoice || r) },
      r.date,
      { "1100": r.amount, "1000": -r.amount },
      "Customer refund " + r.reference,
    );
  }
  for (const n of (db.fx_notes || []).filter((n) => n.orgId === orgId))
    add(
      "fx-note:" + n.id,
      n,
      n.date,
      {
        "5200": n.subtotal ?? n.carryingAmount,
        "2100": n.tax || 0,
        "5400": cash(
          n.carryingAmount - (n.subtotal ?? n.carryingAmount) - (n.tax || 0),
        ),
        "1100": -n.carryingAmount,
      },
      "Foreign credit " + n.number,
    );
  for (const r of (db.fx_refunds || []).filter((r) => r.orgId === orgId)) {
    const difference = cash(r.receivedINR - r.carryingAmount);
    add(
      "fx-refund:" + r.id,
      r,
      r.date,
      {
        "1100": r.carryingAmount,
        "1000": -r.receivedINR,
        [difference >= 0 ? "5300" : "4100"]: difference,
      },
      "Foreign refund " + r.reference,
    );
  }
  return sources;
}
export function syncLedger(
  db: Record<string, BusinessRow[]>,
  id: () => string,
  now: () => string,
) {
  for (const setting of db.ledger_settings || []) {
    if (!setting.enabled) continue;
    const projection = ledgerProjection(db, setting.orgId),
      seen = new Set(projection.map((p) => p.key));
    for (const old of (db.ledger_sources || []).filter(
      (s) => s.orgId === setting.orgId && !seen.has(s.key) && s.active,
    )) {
      projection.push({
        ...old,
        date: localDate(),
        lines: [],
        description: "Reverse removed source " + old.description,
      });
    }
    for (const source of projection) {
      const old = db.ledger_sources.find(
        (s) => s.orgId === source.orgId && s.key === source.key,
      );
      if (
        old &&
        old.date === source.date &&
        JSON.stringify(old.lines) === JSON.stringify(source.lines)
      )
        continue;
      let previousLines = old?.lines || [];
      if (
        old &&
        source.lines.length &&
        old.date !== source.date &&
        previousLines.length
      ) {
        db.journal_entries.push({
          id: id(),
          orgId: source.orgId,
          branchId: source.branchId,
          sourceKey: source.key,
          date: old.date,
          description: "Re-date reversal · " + old.description,
          lines: previousLines.map((l: BusinessRow) => ({
            ...l,
            debit: l.credit,
            credit: l.debit,
          })),
          createdAt: now(),
          createdBy: "Automatic ledger",
          kind: "automatic",
        });
        previousLines = [];
      }
      const balance: Record<string, number> = {};
      for (const line of source.lines)
        balance[line.account] = cash(
          (balance[line.account] || 0) + line.debit - line.credit,
        );
      for (const line of previousLines)
        balance[line.account] = cash(
          (balance[line.account] || 0) - line.debit + line.credit,
        );
      const lines = signedLines(balance);
      if (lines.length) {
        journalLines(lines);
        db.journal_entries.push({
          id: id(),
          orgId: source.orgId,
          branchId: source.branchId,
          sourceKey: source.key,
          date: source.date,
          description: (old ? "Adjustment · " : "") + source.description,
          lines,
          createdAt: now(),
          createdBy: "Automatic ledger",
          kind: "automatic",
        });
      }
      const row = {
        ...source,
        id: old?.id || id(),
        active: !!source.lines.length,
        updatedAt: now(),
      };
      if (old) Object.assign(old, row);
      else db.ledger_sources.push(row);
    }
  }
}
export function trialBalance(
  db: Record<string, BusinessRow[]>,
  orgId: string,
  to: string,
  branchIds?: Set<string>,
) {
  const entries = (db.journal_entries || []).filter(
    (e) =>
      e.orgId === orgId &&
      e.date <= to &&
      (!branchIds || branchIds.has(branchOf(e))),
  );
  const accounts: BusinessRow[] = (db.ledger_accounts || [])
    .filter((a) => a.orgId === orgId)
    .map((a) => {
      const lines = entries
          .flatMap((e) => e.lines)
          .filter((l) => l.account === a.code),
        debit = cash(lines.reduce((s, l) => s + l.debit, 0)),
        credit = cash(lines.reduce((s, l) => s + l.credit, 0));
      return { ...a, debit, credit, balance: cash(debit - credit) };
    });
  const income = cash(
      accounts
        .filter((a) => a.type === "income")
        .reduce((s, a) => s - a.balance, 0),
    ),
    expenses = cash(
      accounts
        .filter((a) => a.type === "expense")
        .reduce((s, a) => s + a.balance, 0),
    );
  return {
    accounts,
    income,
    expenses,
    netProfit: cash(income - expenses),
    assets: cash(
      accounts
        .filter((a) => a.type === "asset")
        .reduce((s, a) => s + a.balance, 0),
    ),
    liabilities: cash(
      accounts
        .filter((a) => a.type === "liability")
        .reduce((s, a) => s - a.balance, 0),
    ),
    equity: cash(
      accounts
        .filter((a) => a.type === "equity")
        .reduce((s, a) => s - a.balance, 0),
    ),
    debits: cash(accounts.reduce((s, a) => s + a.debit, 0)),
    credits: cash(accounts.reduce((s, a) => s + a.credit, 0)),
  };
}
export function invoiceDiscount(invoice: BusinessRow) {
  return Math.max(
    0,
    ...(invoice.items || []).map((i: BusinessRow) =>
      Number(i.discountPercent || 0),
    ),
  );
}
export function needsAutomationApproval(
  db: Record<string, BusinessRow[]>,
  invoice: BusinessRow,
) {
  return (db.automation_rules || []).some(
    (r) =>
      r.orgId === invoice.orgId &&
      r.enabled &&
      r.trigger === "invoice.discount" &&
      invoiceDiscount(invoice) >= r.threshold &&
      r.action === "approval",
  );
}
export const reportColumns: Record<string, string[]> = {
  sales: [
    "date",
    "number",
    "customer",
    "project",
    "branch",
    "total",
    "paid",
    "outstanding",
    "status",
  ],
  expenses: ["date", "description", "category", "branch", "amount"],
  suppliers: [
    "date",
    "number",
    "supplier",
    "branch",
    "total",
    "paid",
    "outstanding",
    "status",
  ],
  projects: ["name", "customer", "branch", "budget", "billed", "collected"],
  journals: ["date", "description", "branch", "account", "debit", "credit"],
};
export function reportRows(
  db: Record<string, BusinessRow[]>,
  report: BusinessRow,
  user: BusinessRow,
) {
  const eligible = (row: BusinessRow) =>
    visibleBranch(
      db,
      { ...user, currentBranchId: report.branchId || user.currentBranchId },
      row,
    ) &&
    (!report.branchId ||
      report.branchId === "*" ||
      branchOf(row) === report.branchId);
  const dates = (row: BusinessRow) => !report.from || row.date >= report.from;
  let rows: BusinessRow[] = [];
  if (report.dataset === "sales")
    rows = (db.invoices || [])
      .filter((i) => eligible(i) && saleDocument(i) && postedDocument(i))
      .map((i) => ({
        date: i.invoiceDate,
        number: i.invoiceNo,
        customer: i.customerDetails?.customerName,
        project: db.projects?.find((p) => p.id === i.projectId)?.name || "",
        branch: branchOf(i),
        total: i.grandTotal,
        paid: i.amountPaid || 0,
        outstanding: invoiceDue(i),
        status: i.status,
      }));
  if (report.dataset === "expenses")
    rows = (db.expenses || []).filter(eligible).map((e) => ({
      date: e.date,
      description: e.description,
      category: e.category,
      branch: branchOf(e),
      amount: e.amount,
    }));
  if (report.dataset === "suppliers")
    rows = (db.supplier_bills || []).filter(eligible).map((b) => ({
      date: b.date,
      number: b.number,
      supplier: db.suppliers.find((s) => s.id === b.supplierId)?.name,
      branch: branchOf(b),
      total: b.total,
      paid: b.status === "posted" ? cash(b.total - supplierDue(db, b)) : 0,
      outstanding: supplierDue(db, b),
      status: b.status,
    }));
  if (report.dataset === "projects")
    rows = (db.projects || []).filter(eligible).map((p) => {
      const invoices = db.invoices.filter(
        (i) =>
          i.projectId === p.id &&
          eligible(i) &&
          postedDocument(i) &&
          saleDocument(i),
      );
      return {
        name: p.name,
        customer: db.customers.find((c) => c.id === p.customerId)?.customerName,
        branch: branchOf(p),
        budget: p.budget,
        billed: cash(invoices.reduce((s, i) => s + i.grandTotal, 0)),
        collected: cash(invoices.reduce((s, i) => s + (i.amountPaid || 0), 0)),
      };
    });
  if (report.dataset === "journals")
    rows = (db.journal_entries || []).filter(eligible).flatMap((e) =>
      e.lines.map((l: BusinessRow) => ({
        date: e.date,
        description: e.description,
        branch: branchOf(e),
        ...l,
      })),
    );
  return rows
    .filter(
      (r) =>
        (!r.date || dates(r)) && (!report.to || !r.date || r.date <= report.to),
    )
    .slice(0, 5000);
}
export function reportCSV(columns: string[], rows: BusinessRow[]) {
  const cell = (v: any) => {
    let value = String(v ?? "");
    if (/^[\s\x00-\x1f]*[=+@-]/.test(value)) value = "'" + value;
    return '"' + value.replaceAll('"', '""') + '"';
  };
  return (
    "\uFEFF" +
    [
      columns.map(cell).join(","),
      ...rows.map((r) => columns.map((c) => cell(r[c])).join(",")),
    ].join("\r\n")
  );
}
