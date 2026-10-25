import express from "express";
import { subscriptionState } from "../shared/subscriptions";
import { enforceBilling } from "./subscriptions";
import { randomUUID, createHash } from "node:crypto";
import Decimal from "decimal.js";
import {
  enterpriseCollections,
  administrator,
  financeUser,
  branchOf,
  branchAccess,
  restrictedBranches,
  visibleBranch,
  selectedBranch,
  localDate,
  billAmounts,
  supplierDue,
  purchaseStatus,
  reorderSuggestions,
  defaultAccounts,
  journalLines,
  syncLedger,
  trialBalance,
  invoiceDiscount,
  needsAutomationApproval,
  reportColumns,
  reportRows,
  reportCSV,
  BusinessRow as Row,
} from "../shared/enterprise";
import { decimalMoney as cash, openPeriod, validDate } from "../shared/premium";
import { invoiceDue, postedDocument, saleDocument } from "../shared/commerce";
import { warehouseQuantity } from "../shared/warehouse";
type Context = {
  db: Record<string, Row[]>;
  id: () => string;
  now: () => string;
  persist: () => void;
  fail: (status: number, message: string) => never;
  manager: (user: Row) => boolean;
  audit: (user: Row, message: string) => void;
  invoiceOf: (id: string, user: Row) => Row;
  event: (invoice: Row, type: string, detail: string, actor?: string) => void;
  createDraft: (input: Row, user: Row) => Row;
  cookie: (req: any) => string | undefined;
  isOperator: (user: Row) => boolean;
};
const clean = (v: any, max = 500) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const route =
  (fn: (req: any, res: any) => any) => (req: any, res: any, next: any) =>
    Promise.resolve()
      .then(() => fn(req, res))
      .catch(next);
export function enterpriseService(ctx: Context) {
  const { db, id, now, persist, fail, manager, audit, invoiceOf, event } = ctx;
  for (const name of enterpriseCollections) db[name] ||= [];
  const router = express.Router();
  const scoped = (table: string, rowId: string, user: Row) => {
    const row = db[table]?.find(
      (r) => r.id === rowId && visibleBranch(db, user, r),
    );
    if (!row) fail(404, "Record not found in your branch scope.");
    return row;
  };
  const owned = (table: string, rowId: string, user: Row) => {
    const row = db[table]?.find(
      (r) => r.id === rowId && r.orgId === user.assignedOrgId,
    );
    if (!row) fail(404, "Record not found.");
    return row;
  };
  const org = (u: Row) =>
    db.organisations.find((o) => o.id === u.assignedOrgId)!;
  const requireManager = (req: any, _res: any, next: any) =>
    manager(req.user)
      ? next()
      : next(
          Object.assign(new Error("Manager access required."), { status: 403 }),
        );
  const requireAdmin = (req: any, _res: any, next: any) =>
    administrator(req.user)
      ? next()
      : next(
          Object.assign(new Error("Administrator access required."), {
            status: 403,
          }),
        );
  const requireFinance = (req: any, _res: any, next: any) =>
    financeUser(req.user)
      ? next()
      : next(
          Object.assign(new Error("Financial review access required."), {
            status: 403,
          }),
        );
  const amount = (value: any, zero = false) => {
    const n = Number(value);
    if (
      !Number.isFinite(n) ||
      n < (zero ? 0 : 0.01) ||
      n > 1e12 ||
      cash(n) !== n
    )
      fail(400, "Enter a valid two-decimal INR amount.");
    return n;
  };
  const date = (value: any) => {
    if (!validDate(value)) fail(400, "Enter a valid date.");
    return value as string;
  };
  const branch = (u: Row, requested?: string) => {
    try {
      return selectedBranch(db, u, requested);
    } catch (e: any) {
      fail(403, e.message);
    }
  };
  const closed = (u: Row, value: string) =>
    openPeriod(db, u.assignedOrgId, date(value), fail);
  const number = (table: string, prefix: string, u: Row, bid: string) => {
    const start = `${prefix}/${localDate().slice(0, 4)}/${bid === "main" ? "MAIN" : db.branches.find((b) => b.id === bid)?.code || "BR"}/`;
    const next =
      db[table]
        .filter(
          (r) => r.orgId === u.assignedOrgId && r.number?.startsWith(start),
        )
        .reduce(
          (n, r) => Math.max(n, Number(r.number.split("/").pop()) || 0),
          0,
        ) + 1;
    return start + String(next).padStart(4, "0");
  };
  const selectBranchIds = (u: Row) =>
    new Set(
      [
        "main",
        ...db.branches
          .filter((b) => b.orgId === u.assignedOrgId)
          .map((b) => b.id),
      ].filter(
        (b) =>
          branchAccess(db, u, b) &&
          (!u.currentBranchId ||
            u.currentBranchId === "*" ||
            b === u.currentBranchId),
      ),
    );
  const rows = (table: string, u: Row) =>
    db[table].filter((r) => visibleBranch(db, u, r));
  const checkRequestKey = (value: any) => {
    const key = clean(value, 100);
    if (!/^[\w-]{8,100}$/.test(key)) fail(400, "Provide a valid request key.");
    return key;
  };
  const digest = (v: any) =>
    createHash("sha256").update(JSON.stringify(v)).digest("hex");

  router.get(
    "/bootstrap",
    route((req, res) => {
      const u = req.user,
        finance = financeUser(u),
        branches = [
          {
            id: "main",
            orgId: u.assignedOrgId,
            name: "Main branch",
            code: "MAIN",
            isActive: true,
          },
          ...db.branches.filter((b) => b.orgId === u.assignedOrgId),
        ].filter((b) => branchAccess(db, u, b.id));
      res.json({
        branches,
        currentBranchId: u.currentBranchId || "*",
        restricted: restrictedBranches(db, u),
        customers: db.customers.filter((c) => c.orgId === u.assignedOrgId),
        products: db.products
          .filter((p) => p.orgId === u.assignedOrgId)
          .map((p) => ({
            id: p.id,
            name: p.productName,
            sku: p.sku,
            unitCost: finance ? p.unitCost : undefined,
            gstRate: p.gstRate,
            trackStock: p.trackStock,
            trackingMode: p.trackingMode,
          })),
        suppliers: finance
          ? db.suppliers.filter((s) => s.orgId === u.assignedOrgId)
          : [],
        batches: db.stock_batches
          .filter((b) => b.orgId === u.assignedOrgId)
          .map((b) => ({
            id: b.id,
            productId: b.productId,
            name: b.number || b.batchNumber || b.id,
          })),
        projects: rows("projects", u).map((p) => ({
          id: p.id,
          name: p.name,
          customerId: p.customerId,
          status: p.status,
          branchId: branchOf(p),
        })),
        team: db.users
          .filter((t) => t.assignedOrgId === u.assignedOrgId && t.isActive)
          .map((t) => ({ id: t.id, name: t.name, role: t.role })),
        finance,
        manager: manager(u),
        admin: administrator(u),
      });
    }),
  );
  router.get(
    "/suppliers",
    requireFinance,
    route((req, res) => {
      const bills = rows("supplier_bills", req.user);
      res.json({
        suppliers: db.suppliers.filter(
          (s) => s.orgId === req.user.assignedOrgId,
        ),
        bills: bills.map((b) => ({ ...b, due: supplierDue(db, b) })),
        payments: rows("supplier_payments", req.user),
      });
    }),
  );
  router.post(
    "/suppliers",
    requireManager,
    route((req, res) => {
      if (!clean(req.body.name)) fail(400, "Enter a supplier name.");
      const email = clean(req.body.email, 254).toLowerCase();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        fail(400, "Enter a valid email.");
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        name: clean(req.body.name, 180),
        email,
        phone: clean(req.body.phone, 40),
        gstin: clean(req.body.gstin, 15).toUpperCase(),
        address: clean(req.body.address, 1000),
        paymentTerms: Number(req.body.paymentTerms || 30),
        createdAt: now(),
      };
      if (
        !Number.isInteger(row.paymentTerms) ||
        row.paymentTerms < 0 ||
        row.paymentTerms > 365
      )
        fail(400, "Payment terms must be 0–365 days.");
      db.suppliers.push(row);
      audit(req.user, "Added supplier " + row.name);
      persist();
      res.status(201).json(row);
    }),
  );
  router.get(
    "/purchasing",
    requireFinance,
    route((req, res) =>
      res.json({
        orders: rows("purchase_orders_v2", req.user).map((o) => ({
          ...o,
          lines: purchaseStatus(db, o),
        })),
        receipts: rows("goods_receipts", req.user),
      }),
    ),
  );
  const purchaseLines = (input: any, u: Row) => {
    if (!Array.isArray(input) || !input.length || input.length > 100)
      fail(400, "Choose one to 100 purchase lines.");
    if (new Set(input.map((i) => i.productId)).size !== input.length)
      fail(400, "Use one line per product.");
    const lines = input.map((i) => {
      const p = db.products.find(
        (p) => p.id === i.productId && p.orgId === u.assignedOrgId,
      );
      if (!p) fail(400, "Choose products from this workspace.");
      return {
        id: id(),
        productId: p.id,
        name: p.productName,
        quantity: Number(i.quantity),
        rate: Number(i.rate ?? p.unitCost ?? 0),
        gstRate: Number(i.gstRate ?? p.gstRate ?? 0),
      };
    });
    try {
      return billAmounts(lines);
    } catch (e: any) {
      fail(400, e.message);
    }
  };
  router.post(
    "/purchasing/orders",
    requireManager,
    route((req, res) => {
      const supplier = owned("suppliers", req.body.supplierId, req.user),
        bid = branch(req.user, req.body.branchId),
        ordered = date(req.body.date),
        expected = date(req.body.expectedDate);
      if (expected < ordered)
        fail(400, "Expected delivery cannot precede the order date.");
      closed(req.user, ordered);
      const values = purchaseLines(req.body.items, req.user),
        row = {
          id: id(),
          orgId: req.user.assignedOrgId,
          branchId: bid,
          supplierId: supplier.id,
          number: number("purchase_orders_v2", "PO", req.user, bid),
          date: ordered,
          expectedDate: expected,
          ...values,
          status: "draft",
          notes: clean(req.body.notes, 2000),
          createdAt: now(),
          createdBy: req.user.name,
        };
      db.purchase_orders_v2.push(row);
      audit(req.user, "Created purchase order " + row.number);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/purchasing/orders/:id/issue",
    requireManager,
    route((req, res) => {
      const o = scoped("purchase_orders_v2", req.params.id, req.user);
      closed(req.user, o.date);
      if (o.status !== "draft")
        fail(409, "Only draft purchase orders can be issued.");
      o.status = "issued";
      o.issuedAt = now();
      audit(req.user, "Issued purchase order " + o.number);
      persist();
      res.json(o);
    }),
  );
  router.post(
    "/purchasing/orders/:id/cancel",
    requireManager,
    route((req, res) => {
      const o = scoped("purchase_orders_v2", req.params.id, req.user);
      if (
        db.goods_receipts.some((r) => r.orderId === o.id) ||
        db.supplier_bills.some(
          (b) => b.orderId === o.id && b.status === "posted",
        )
      )
        fail(409, "Keep orders with receipt or bill history.");
      if (!clean(req.body.reason)) fail(400, "Enter a cancellation reason.");
      closed(req.user, o.date);
      o.status = "cancelled";
      o.cancelReason = clean(req.body.reason);
      audit(req.user, "Cancelled purchase order " + o.number);
      persist();
      res.json(o);
    }),
  );
  router.post(
    "/purchasing/orders/:id/receive",
    requireManager,
    route((req, res) => {
      const o = scoped("purchase_orders_v2", req.params.id, req.user),
        key = checkRequestKey(req.body.requestKey),
        hash = digest(req.body),
        previous = db.goods_receipts.find(
          (r) => r.orgId === o.orgId && r.requestKey === key,
        );
      if (previous) {
        if (previous.requestHash !== hash || previous.orderId !== o.id)
          fail(409, "This receipt key was used for different data.");
        return res.json(previous);
      }
      if (o.status !== "issued")
        fail(409, "Issue the purchase order before receiving goods.");
      const receivedDate = date(req.body.date);
      closed(req.user, receivedDate);
      if (receivedDate < o.date)
        fail(400, "Receipt date cannot precede the purchase order.");
      const progress = purchaseStatus(db, o),
        selection = req.body.items;
      if (
        !Array.isArray(selection) ||
        !selection.length ||
        new Set(selection.map((i) => i.lineId)).size !== selection.length
      )
        fail(400, "Choose unique received lines.");
      const warehouse =
        branchOf(o) === "main"
          ? "main"
          : db.branches.find((b) => b.id === o.branchId)?.warehouseId;
      if (!warehouse) fail(409, "This branch has no receiving warehouse.");
      const receiptId = id(),
        adjustments: Row[] = [];
      const items = selection.map((i) => {
        const line = progress.find((l) => l.id === i.lineId),
          qty = Number(i.quantity);
        if (
          !line ||
          !Number.isFinite(qty) ||
          qty <= 0 ||
          qty > line.quantity - line.received + 0.00001
        )
          fail(
            400,
            "Receipt quantities must fit the unreceived purchase order balance.",
          );
        const p = owned("products", line.productId, req.user);
        if (p.trackStock) {
          if (
            p.trackingMode === "batch" &&
            !db.stock_batches.some(
              (b) =>
                b.id === i.batchId &&
                b.orgId === o.orgId &&
                b.productId === p.id,
            )
          )
            fail(
              400,
              "Choose an existing batch for each batch-tracked product.",
            );
          adjustments.push({
            id: id(),
            orgId: o.orgId,
            branchId: branchOf(o),
            productId: p.id,
            warehouseId: warehouse,
            batchId: i.batchId || undefined,
            quantity: qty,
            date: receivedDate,
            reason: "Goods receipt " + o.number,
            goodsReceiptId: receiptId,
            requestKey: receiptId + ":" + line.id,
            createdAt: now(),
            createdBy: req.user.name,
          });
        }
        return {
          lineId: line.id,
          productId: p.id,
          name: p.productName,
          quantity: qty,
          batchId: i.batchId || undefined,
        };
      });
      const row = {
        id: receiptId,
        orgId: o.orgId,
        branchId: branchOf(o),
        orderId: o.id,
        supplierId: o.supplierId,
        number: number("goods_receipts", "GRN", req.user, branchOf(o)),
        date: receivedDate,
        items,
        warehouseId: warehouse,
        requestKey: key,
        requestHash: hash,
        createdAt: now(),
        createdBy: req.user.name,
      };
      db.stock_adjustments.push(...adjustments);
      db.goods_receipts.push(row);
      audit(req.user, "Received goods against " + o.number);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/supplier-bills",
    requireManager,
    route((req, res) => {
      const supplier = owned("suppliers", req.body.supplierId, req.user),
        bid = branch(req.user, req.body.branchId),
        billDate = date(req.body.date),
        dueDate = date(req.body.dueDate),
        ref = clean(req.body.number, 150);
      closed(req.user, billDate);
      if (
        !ref ||
        dueDate < billDate ||
        db.supplier_bills.some(
          (b) =>
            b.orgId === req.user.assignedOrgId &&
            b.supplierId === supplier.id &&
            b.number.toLowerCase() === ref.toLowerCase(),
        )
      )
        fail(
          409,
          "Enter a unique supplier invoice number and a due date on or after its issue date.",
        );
      let values: any, order: Row | undefined;
      if (req.body.orderId) {
        order = scoped("purchase_orders_v2", req.body.orderId, req.user);
        if (
          order.supplierId !== supplier.id ||
          branchOf(order) !== bid ||
          order.status !== "issued"
        )
          fail(400, "Choose an issued order for this supplier and branch.");
        if (!Array.isArray(req.body.items) || !req.body.items.length)
          fail(400, "Choose billed lines.");
        const lines = req.body.items.map((i) => {
          const line = order!.items.find((l: Row) => l.id === i.orderLineId);
          if (!line) fail(400, "Choose lines from this purchase order.");
          return {
            ...line,
            id: id(),
            orderLineId: line.id,
            quantity: Number(i.quantity),
            rate: Number(i.rate ?? line.rate),
          };
        });
        if (new Set(lines.map((i) => i.orderLineId)).size !== lines.length)
          fail(400, "Choose each order line once.");
        try {
          values = billAmounts(lines);
        } catch (e: any) {
          fail(400, e.message);
        }
      } else values = purchaseLines(req.body.items, req.user);
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        branchId: bid,
        supplierId: supplier.id,
        orderId: order?.id || null,
        number: ref,
        date: billDate,
        dueDate,
        ...values,
        status: "draft",
        createdAt: now(),
        createdBy: req.user.name,
      };
      db.supplier_bills.push(row);
      audit(req.user, "Recorded supplier bill draft " + ref);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/supplier-bills/:id/post",
    requireManager,
    route((req, res) => {
      const b = scoped("supplier_bills", req.params.id, req.user);
      if (b.status === "posted") return res.json(b);
      if (b.status !== "draft") fail(409, "Choose a supplier bill draft.");
      closed(req.user, b.date);
      const differences: Row[] = [];
      if (b.orderId) {
        const o = scoped("purchase_orders_v2", b.orderId, req.user),
          progress = purchaseStatus(db, o);
        for (const line of b.items) {
          const match = progress.find((i) => i.id === line.orderLineId);
          if (!match || line.quantity > match.received - match.billed + 0.00001)
            fail(
              409,
              "Billed quantities exceed received, uninvoiced goods. Record the goods receipt first.",
            );
          if (Math.abs(line.rate - match.rate) > 0.001)
            differences.push({
              productId: line.productId,
              orderedRate: match.rate,
              billedRate: line.rate,
            });
        }
        if (differences.length && !clean(req.body.varianceReason))
          fail(409, "Explain the price variance before approving this bill.");
      }
      Object.assign(b, {
        status: "posted",
        postedAt: now(),
        postedBy: req.user.name,
        priceVariances: differences,
        varianceReason: clean(req.body.varianceReason),
      });
      audit(req.user, "Posted supplier bill " + b.number);
      persist();
      res.json({ ...b, due: supplierDue(db, b) });
    }),
  );
  router.post(
    "/supplier-bills/:id/void",
    requireManager,
    route((req, res) => {
      const b = scoped("supplier_bills", req.params.id, req.user);
      if (
        db.supplier_payments.some((p) => p.billId === b.id) ||
        !clean(req.body.reason)
      )
        fail(409, "Only unpaid bills can be voided, with a reason.");
      closed(req.user, b.date);
      b.status = "voided";
      b.voidReason = clean(req.body.reason);
      audit(req.user, "Voided supplier bill " + b.number);
      persist();
      res.json(b);
    }),
  );
  router.post(
    "/supplier-bills/:id/payments",
    requireManager,
    route((req, res) => {
      const b = scoped("supplier_bills", req.params.id, req.user),
        key = checkRequestKey(req.body.requestKey),
        hash = digest(req.body),
        previous = db.supplier_payments.find(
          (p) => p.orgId === b.orgId && p.requestKey === key,
        );
      if (previous) {
        if (previous.billId !== b.id || previous.requestHash !== hash)
          fail(409, "This payment key was used for another payment.");
        return res.json(previous);
      }
      const value = amount(req.body.amount),
        paymentDate = date(req.body.date),
        reference = clean(req.body.reference, 200);
      if (
        req.body.confirmed !== true ||
        !reference ||
        paymentDate < b.date ||
        value > supplierDue(db, b) + 0.001
      )
        fail(
          400,
          "Confirm an independently paid amount within the supplier bill balance, with a valid date and reference.",
        );
      closed(req.user, paymentDate);
      if (
        db.supplier_payments.some(
          (p) =>
            p.orgId === b.orgId &&
            p.billId === b.id &&
            p.reference === reference &&
            p.amount === value,
        )
      )
        fail(409, "This supplier payment is already recorded.");
      const row = {
        id: id(),
        orgId: b.orgId,
        branchId: branchOf(b),
        supplierId: b.supplierId,
        billId: b.id,
        amount: value,
        date: paymentDate,
        reference,
        method: clean(req.body.method || "Bank transfer", 60),
        requestKey: key,
        requestHash: hash,
        createdAt: now(),
        createdBy: req.user.name,
      };
      db.supplier_payments.push(row);
      audit(req.user, "Recorded supplier payment " + b.number);
      persist();
      res.status(201).json(row);
    }),
  );
  router.get(
    "/suppliers/:id/statement",
    requireFinance,
    route((req, res) => {
      const supplier = owned("suppliers", req.params.id, req.user),
        bills = rows("supplier_bills", req.user).filter(
          (b) => b.supplierId === supplier.id && b.status === "posted",
        ),
        payments = rows("supplier_payments", req.user).filter(
          (p) => p.supplierId === supplier.id,
        );
      const entries = [
        ...bills.map((b) => ({
          id: b.id,
          date: b.date,
          reference: b.number,
          debit: 0,
          credit: b.total,
          type: "Bill",
        })),
        ...payments.map((p) => ({
          id: p.id,
          date: p.date,
          reference: p.reference,
          debit: p.amount,
          credit: 0,
          type: "Payment",
        })),
      ].sort(
        (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
      );
      let balance = 0;
      res.json({
        supplier,
        entries: entries.map((e) => ({
          ...e,
          balance: (balance = cash(balance + e.credit - e.debit)),
        })),
      });
    }),
  );

  router.get(
    "/time",
    route((req, res) => {
      const u = req.user;
      res.json({
        entries: rows("time_entries", u).filter(
          (e) => financeUser(u) || e.userId === u.id,
        ),
        timer:
          db.time_timers.find(
            (t) =>
              t.orgId === u.assignedOrgId && t.userId === u.id && !t.stoppedAt,
          ) || null,
      });
    }),
  );
  const timeProject = (projectId: string, u: Row) => {
    const p = scoped("projects", projectId, u);
    if (p.status !== "active") fail(409, "Choose an active project.");
    return p;
  };
  const validateMinutes = (u: Row, day: string, minutes: number) => {
    if (
      !Number.isInteger(minutes) ||
      minutes < 1 ||
      minutes > 1440 ||
      day > localDate() ||
      db.time_entries
        .filter(
          (e) =>
            e.orgId === u.assignedOrgId &&
            e.userId === u.id &&
            e.date === day &&
            e.status !== "rejected",
        )
        .reduce((s, e) => s + e.minutes, 0) +
        minutes >
        1440
    )
      fail(
        400,
        "Enter one to 1,440 minutes without exceeding 24 recorded hours per day or using a future date.",
      );
  };
  router.post(
    "/time/entries",
    route((req, res) => {
      if (["viewer", "accountant"].includes(req.user.role))
        fail(403, "Time entry requires a working team role.");
      const p = timeProject(req.body.projectId, req.user),
        day = date(req.body.date),
        minutes = Number(req.body.minutes);
      closed(req.user, day);
      validateMinutes(req.user, day, minutes);
      if (!clean(req.body.description)) fail(400, "Describe the work.");
      const row = {
        id: id(),
        orgId: p.orgId,
        branchId: branchOf(p),
        projectId: p.id,
        userId: req.user.id,
        userName: req.user.name,
        date: day,
        minutes,
        description: clean(req.body.description, 1000),
        hourlyRate: amount(req.body.hourlyRate, true),
        billable: req.body.billable !== false,
        status: "draft",
        createdAt: now(),
      };
      db.time_entries.push(row);
      audit(req.user, "Recorded project time");
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/time/timer/start",
    route((req, res) => {
      if (["viewer", "accountant"].includes(req.user.role))
        fail(403, "Time entry requires a working team role.");
      if (
        db.time_timers.some(
          (t) =>
            t.orgId === req.user.assignedOrgId &&
            t.userId === req.user.id &&
            !t.stoppedAt,
        )
      )
        fail(409, "Stop your running timer first.");
      const p = timeProject(req.body.projectId, req.user);
      const row = {
        id: id(),
        orgId: p.orgId,
        branchId: branchOf(p),
        projectId: p.id,
        userId: req.user.id,
        description: clean(req.body.description, 1000) || "Project work",
        hourlyRate: amount(req.body.hourlyRate, true),
        billable: req.body.billable !== false,
        startedAt: now(),
      };
      db.time_timers.push(row);
      audit(req.user, "Started project timer");
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/time/timer/stop",
    route((req, res) => {
      const t = db.time_timers.find(
        (t) =>
          t.orgId === req.user.assignedOrgId &&
          t.userId === req.user.id &&
          !t.stoppedAt,
      );
      if (!t || !visibleBranch(db, req.user, t))
        fail(404, "Running timer not found in this branch.");
      const elapsed = Math.ceil((Date.now() - Date.parse(t.startedAt)) / 60000),
        day = localDate(new Date(t.startedAt));
      if (elapsed > 1440)
        fail(
          409,
          "This timer exceeded 24 hours. Discard it and enter reviewed time manually.",
        );
      const minutes = Math.max(1, elapsed);
      closed(req.user, day);
      validateMinutes(req.user, day, minutes);
      t.stoppedAt = now();
      const row = {
        ...t,
        id: id(),
        timerId: t.id,
        date: day,
        minutes,
        status: "draft",
        userName: req.user.name,
        createdAt: now(),
      };
      db.time_entries.push(row);
      audit(req.user, "Stopped project timer");
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/time/timer/discard",
    route((req, res) => {
      const t = db.time_timers.find(
        (t) =>
          t.orgId === req.user.assignedOrgId &&
          t.userId === req.user.id &&
          !t.stoppedAt,
      );
      if (!t) fail(404, "Running timer not found.");
      t.stoppedAt = now();
      t.discarded = true;
      audit(req.user, "Discarded unfinished project timer");
      persist();
      res.json({ ok: true });
    }),
  );
  router.post(
    "/time/entries/:id/:action",
    route((req, res) => {
      const e = scoped("time_entries", req.params.id, req.user),
        action = req.params.action;
      if (e.invoiceId) fail(409, "Billed time remains fixed.");
      closed(req.user, e.date);
      if (
        action === "submit" &&
        e.userId === req.user.id &&
        ["draft", "rejected"].includes(e.status)
      )
        e.status = "review";
      else if (
        ["approve", "reject"].includes(action) &&
        manager(req.user) &&
        e.status === "review"
      ) {
        if (e.userId === req.user.id && !administrator(req.user))
          fail(403, "A different manager must review your time.");
        if (action === "reject" && !clean(req.body.reason))
          fail(400, "Enter a rejection reason.");
        Object.assign(e, {
          status: action === "approve" ? "approved" : "rejected",
          reviewedAt: now(),
          reviewedBy: req.user.name,
          rejectionReason: clean(req.body.reason),
        });
      } else fail(409, "This timesheet transition is unavailable.");
      audit(req.user, "Timesheet " + action);
      persist();
      res.json(e);
    }),
  );
  router.post(
    "/time/invoice",
    requireManager,
    route((req, res) => {
      const ids = req.body.entryIds;
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        ids.length > 100 ||
        new Set(ids).size !== ids.length
      )
        fail(400, "Choose one to 100 distinct time entries.");
      const entries = ids.map((i) => scoped("time_entries", i, req.user));
      const existing = entries[0].invoiceId;
      if (existing && entries.every((e) => e.invoiceId === existing))
        return res.json(invoiceOf(existing, req.user));
      if (
        entries.some(
          (e) =>
            e.invoiceId ||
            e.status !== "approved" ||
            !e.billable ||
            e.projectId !== entries[0].projectId,
        )
      )
        fail(409, "Select unbilled approved, billable time for one project.");
      const project = timeProject(entries[0].projectId, req.user);
      const invoice = ctx.createDraft(
        {
          customerId: project.customerId,
          projectId: project.id,
          branchId: branchOf(project),
          items: entries.map((e) => ({
            productName: e.description,
            hsnSac: "9983",
            quantity: Number((e.minutes / 60).toFixed(6)),
            rate: e.hourlyRate,
            gstRate: Number(req.body.gstRate || 0),
          })),
          notes: "Timesheets · " + project.name,
        },
        req.user,
      );
      db.invoices.unshift(invoice);
      for (const e of entries) e.invoiceId = invoice.id;
      event(
        invoice,
        "created",
        "Created from approved project timesheets",
        req.user.name,
      );
      audit(
        req.user,
        "Converted approved timesheets to draft " + invoice.invoiceNo,
      );
      persist();
      res.status(201).json(invoice);
    }),
  );

  router.get(
    "/accountant",
    requireFinance,
    route((req, res) =>
      res.json({
        records: [
          ...rows("invoices", req.user).map((r) => ({
            table: "invoices",
            id: r.id,
            label: r.invoiceNo,
          })),
          ...rows("expenses", req.user).map((r) => ({
            table: "expenses",
            id: r.id,
            label: r.description || r.category,
          })),
          ...rows("supplier_bills", req.user).map((r) => ({
            table: "supplier_bills",
            id: r.id,
            label: r.number,
          })),
          ...rows("journal_entries", req.user).map((r) => ({
            table: "journal_entries",
            id: r.id,
            label: r.description,
          })),
        ],
        reviews: rows("accountant_reviews", req.user),
        checklists: rows("close_checklists", req.user),
        unmatchedBankCredits: restrictedBranches(db, req.user)
          ? null
          : db.bank_transactions.filter(
              (t) =>
                t.orgId === req.user.assignedOrgId && t.status === "unmatched",
            ).length,
        trial: trialBalance(
          db,
          req.user.assignedOrgId,
          localDate(),
          selectBranchIds(req.user),
        ),
      }),
    ),
  );
  router.post(
    "/accountant/reviews",
    requireFinance,
    route((req, res) => {
      const table = req.body.table;
      if (
        !["invoices", "expenses", "supplier_bills", "journal_entries"].includes(
          table,
        ) ||
        !clean(req.body.reason, 2000)
      )
        fail(400, "Choose a financial record and explain the correction.");
      const target = scoped(table, req.body.recordId, req.user);
      const row = {
        id: id(),
        orgId: target.orgId,
        branchId: branchOf(target),
        table,
        recordId: target.id,
        reference:
          target.invoiceNo || target.number || target.description || target.id,
        reason: clean(req.body.reason, 2000),
        status: "open",
        createdAt: now(),
        createdBy: req.user.name,
      };
      db.accountant_reviews.push(row);
      audit(req.user, "Requested financial correction");
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/accountant/reviews/:id/resolve",
    requireManager,
    route((req, res) => {
      const r = scoped("accountant_reviews", req.params.id, req.user);
      if (r.status !== "open" || !clean(req.body.resolution, 2000))
        fail(400, "Enter a resolution for an open review request.");
      Object.assign(r, {
        status: "resolved",
        resolution: clean(req.body.resolution, 2000),
        resolvedAt: now(),
        resolvedBy: req.user.name,
      });
      audit(req.user, "Resolved financial correction request");
      persist();
      res.json(r);
    }),
  );
  router.post(
    "/accountant/checklists",
    requireFinance,
    route((req, res) => {
      const month = clean(req.body.month, 7),
        bid = branch(req.user, req.body.branchId);
      if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))
        fail(400, "Choose a valid accounting month.");
      let row = db.close_checklists.find(
        (c) =>
          c.orgId === req.user.assignedOrgId &&
          c.branchId === bid &&
          c.month === month,
      );
      if (!row) {
        row = {
          id: id(),
          orgId: req.user.assignedOrgId,
          branchId: bid,
          month,
          items: [
            "Invoice review",
            "Receipt and payment review",
            "Bank reconciliation",
            "GST review",
            "Journal balance review",
          ].map((label) => ({ id: id(), label, done: false })),
          createdAt: now(),
        };
        db.close_checklists.push(row);
        audit(req.user, "Created month-end review checklist");
        persist();
      }
      res.json(row);
    }),
  );
  router.post(
    "/accountant/checklists/:id/items/:item",
    requireFinance,
    route((req, res) => {
      const c = scoped("close_checklists", req.params.id, req.user),
        item = c.items.find((i: Row) => i.id === req.params.item);
      if (!item || typeof req.body.done !== "boolean")
        fail(400, "Choose a checklist item and state.");
      Object.assign(item, {
        done: req.body.done,
        reviewedAt: now(),
        reviewedBy: req.user.name,
        note: clean(req.body.note, 1000),
      });
      audit(req.user, "Updated month-end review checklist");
      persist();
      res.json(c);
    }),
  );
  router.get(
    "/ledger",
    requireFinance,
    route((req, res) => {
      const to = date(req.query.to || localDate()),
        setting = db.ledger_settings.find(
          (s) => s.orgId === req.user.assignedOrgId,
        );
      res.json({
        enabled: !!setting?.enabled,
        trial: trialBalance(
          db,
          req.user.assignedOrgId,
          to,
          selectBranchIds(req.user),
        ),
        journals: rows("journal_entries", req.user)
          .filter((e) => e.date <= to)
          .slice(-200)
          .reverse(),
        asOf: to,
      });
    }),
  );
  router.post(
    "/ledger/initialize",
    requireAdmin,
    route((req, res) => {
      if (restrictedBranches(db, req.user))
        fail(
          403,
          "Organization-wide ledger setup requires unrestricted administration.",
        );
      if (
        db.ledger_settings.some(
          (s) => s.orgId === req.user.assignedOrgId && s.enabled,
        )
      )
        return res.json({ enabled: true });
      const accounts = defaultAccounts.map(([code, name, type]) => ({
        id: id(),
        orgId: req.user.assignedOrgId,
        code,
        name,
        type,
        system: true,
      }));
      db.ledger_accounts.push(...accounts);
      db.ledger_settings.push({
        id: id(),
        orgId: req.user.assignedOrgId,
        enabled: true,
        initializedAt: now(),
        initializedBy: req.user.name,
      });
      audit(
        req.user,
        "Initialized balanced ledger from existing financial records",
      );
      persist();
      res.json({ enabled: true });
    }),
  );
  router.post(
    "/ledger/accounts",
    requireFinance,
    route((req, res) => {
      if (
        !db.ledger_settings.some(
          (s) => s.orgId === req.user.assignedOrgId && s.enabled,
        )
      )
        fail(409, "Initialize the ledger first.");
      const code = clean(req.body.code, 20),
        type = clean(req.body.type);
      if (
        !/^[A-Z0-9-]{2,20}$/i.test(code) ||
        !clean(req.body.name) ||
        !["asset", "liability", "equity", "income", "expense"].includes(type) ||
        db.ledger_accounts.some(
          (a) => a.orgId === req.user.assignedOrgId && a.code === code,
        )
      )
        fail(400, "Enter a unique account code, name and account type.");
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        code,
        name: clean(req.body.name, 180),
        type,
        system: false,
      };
      db.ledger_accounts.push(row);
      audit(req.user, "Added ledger account " + code);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/ledger/journals",
    requireFinance,
    route((req, res) => {
      if (
        !db.ledger_settings.some(
          (s) => s.orgId === req.user.assignedOrgId && s.enabled,
        )
      )
        fail(409, "Initialize the ledger first.");
      const bid = branch(req.user, req.body.branchId),
        postingDate = date(req.body.date),
        key = checkRequestKey(req.body.requestKey),
        hash = digest(req.body),
        old = db.journal_entries.find(
          (j) => j.orgId === req.user.assignedOrgId && j.requestKey === key,
        );
      if (old) {
        if (old.requestHash !== hash)
          fail(409, "This journal key was used for different data.");
        return res.json(old);
      }
      closed(req.user, postingDate);
      if (
        !clean(req.body.description) ||
        !Array.isArray(req.body.lines) ||
        req.body.lines.length > 100
      )
        fail(400, "Provide a journal description and lines.");
      let lines: Row[];
      try {
        lines = journalLines(req.body.lines);
      } catch (e: any) {
        fail(400, e.message);
      }
      if (
        lines!.some(
          (l) =>
            !db.ledger_accounts.some(
              (a) => a.orgId === req.user.assignedOrgId && a.code === l.account,
            ),
        )
      )
        fail(400, "Choose existing workspace accounts.");
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        branchId: bid,
        date: postingDate,
        description: clean(req.body.description, 1000),
        lines: lines!,
        kind: "manual",
        requestKey: key,
        requestHash: hash,
        createdAt: now(),
        createdBy: req.user.name,
      };
      db.journal_entries.push(row);
      audit(req.user, "Posted balanced manual journal");
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/ledger/journals/:id/reverse",
    requireFinance,
    route((req, res) => {
      const original = scoped("journal_entries", req.params.id, req.user);
      if (
        original.kind !== "manual" ||
        original.reversedBy ||
        !clean(req.body.reason)
      )
        fail(
          409,
          "Only unreversed manual journals can be reversed, with a reason.",
        );
      const postingDate = date(req.body.date);
      closed(req.user, postingDate);
      const row = {
        id: id(),
        orgId: original.orgId,
        branchId: branchOf(original),
        date: postingDate,
        description: "Reversal · " + clean(req.body.reason),
        lines: original.lines.map((l: Row) => ({
          ...l,
          debit: l.credit,
          credit: l.debit,
        })),
        kind: "reversal",
        reversesId: original.id,
        createdAt: now(),
        createdBy: req.user.name,
      };
      original.reversedBy = row.id;
      db.journal_entries.push(row);
      audit(req.user, "Reversed manual journal");
      persist();
      res.status(201).json(row);
    }),
  );

  router.get(
    "/tasks",
    route((req, res) =>
      res.json({
        tasks: rows("work_tasks", req.user).filter(
          (t) => financeUser(req.user) || t.assigneeId === req.user.id,
        ),
      }),
    ),
  );
  router.get(
    "/automations",
    requireManager,
    route((req, res) =>
      res.json({
        rules: rows("automation_rules", req.user),
        tasks: rows("work_tasks", req.user),
      }),
    ),
  );
  router.post(
    "/automations",
    requireManager,
    route((req, res) => {
      const trigger = clean(req.body.trigger),
        action = clean(req.body.action),
        threshold = Number(req.body.threshold),
        bid = branch(req.user, req.body.branchId);
      if (
        !["invoice.overdue", "invoice.discount", "stock.low"].includes(
          trigger,
        ) ||
        !["task", "approval"].includes(action) ||
        (action === "approval" && trigger !== "invoice.discount") ||
        !Number.isFinite(threshold) ||
        threshold < 0 ||
        threshold > 365 ||
        (trigger === "invoice.discount" && threshold > 100) ||
        !clean(req.body.name)
      )
        fail(400, "Choose a supported trigger, action and threshold.");
      if (
        req.body.assigneeId &&
        !db.users.some(
          (u) =>
            u.id === req.body.assigneeId &&
            u.assignedOrgId === req.user.assignedOrgId &&
            u.isActive,
        )
      )
        fail(400, "Choose an active teammate.");
      if (trigger === "stock.low" && restrictedBranches(db, req.user))
        fail(
          403,
          "Stock automation requires organization-wide inventory access.",
        );
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        branchId: bid,
        name: clean(req.body.name, 180),
        trigger,
        action,
        threshold,
        assigneeId: req.body.assigneeId || req.user.id,
        enabled: true,
        createdAt: now(),
      };
      db.automation_rules.push(row);
      audit(req.user, "Created workflow rule " + row.name);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/automations/:id/toggle",
    requireManager,
    route((req, res) => {
      const rule = scoped("automation_rules", req.params.id, req.user);
      rule.enabled = req.body.enabled === true;
      audit(req.user, "Changed workflow rule " + rule.name);
      persist();
      res.json(rule);
    }),
  );
  router.post(
    "/tasks/:id/complete",
    route((req, res) => {
      const task = scoped("work_tasks", req.params.id, req.user);
      if (!manager(req.user) && task.assigneeId !== req.user.id)
        fail(
          403,
          "Only the assigned teammate or a manager can close this task.",
        );
      task.completedAt = now();
      task.completedBy = req.user.name;
      audit(req.user, "Completed business follow-up");
      persist();
      res.json(task);
    }),
  );
  router.get(
    "/collections",
    requireFinance,
    route((req, res) =>
      res.json({
        invoices: rows("invoices", req.user).filter(
          (i) => saleDocument(i) && postedDocument(i) && invoiceDue(i) > 0,
        ),
        promises: rows("collection_promises", req.user),
        disputes: rows("collection_disputes", req.user),
        tasks: rows("work_tasks", req.user).filter((t) => !t.completedAt),
      }),
    ),
  );
  router.post(
    "/collections/promises",
    requireManager,
    route((req, res) => {
      const invoice = invoiceOf(req.body.invoiceId, req.user),
        value = amount(req.body.amount),
        due = date(req.body.dueDate);
      if (
        !postedDocument(invoice) ||
        !saleDocument(invoice) ||
        value > invoiceDue(invoice) ||
        due < localDate()
      )
        fail(
          400,
          "Choose an open sales invoice, an amount within its balance and a current/future promise date.",
        );
      const row = {
        id: id(),
        orgId: invoice.orgId,
        branchId: branchOf(invoice),
        invoiceId: invoice.id,
        amount: value,
        dueDate: due,
        notes: clean(req.body.notes, 1000),
        openingDue: invoiceDue(invoice),
        status: "awaiting",
        createdAt: now(),
        createdBy: req.user.name,
      };
      db.collection_promises.push(row);
      audit(req.user, "Recorded customer payment promise");
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/collections/disputes",
    requireManager,
    route((req, res) => {
      const invoice = invoiceOf(req.body.invoiceId, req.user);
      if (!clean(req.body.reason, 2000))
        fail(400, "Describe the payment dispute.");
      const row = {
        id: id(),
        orgId: invoice.orgId,
        branchId: branchOf(invoice),
        invoiceId: invoice.id,
        reason: clean(req.body.reason, 2000),
        status: "open",
        createdAt: now(),
        createdBy: req.user.name,
      };
      db.collection_disputes.push(row);
      audit(req.user, "Recorded invoice dispute");
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/collections/disputes/:id/resolve",
    requireManager,
    route((req, res) => {
      const row = scoped("collection_disputes", req.params.id, req.user);
      if (!clean(req.body.resolution, 2000))
        fail(400, "Describe the dispute resolution.");
      Object.assign(row, {
        status: "resolved",
        resolution: clean(req.body.resolution, 2000),
        resolvedAt: now(),
        resolvedBy: req.user.name,
      });
      audit(req.user, "Resolved invoice dispute");
      persist();
      res.json(row);
    }),
  );
  router.post(
    "/collections/tasks",
    requireManager,
    route((req, res) => {
      const invoice = invoiceOf(req.body.invoiceId, req.user),
        assigneeId = req.body.assigneeId || req.user.id;
      if (
        !clean(req.body.description) ||
        !db.users.some(
          (u) =>
            u.id === assigneeId &&
            u.assignedOrgId === invoice.orgId &&
            u.isActive,
        )
      )
        fail(400, "Enter a follow-up and choose an active teammate.");
      const row = {
        id: id(),
        orgId: invoice.orgId,
        branchId: branchOf(invoice),
        invoiceId: invoice.id,
        description: clean(req.body.description, 1000),
        dueDate: date(req.body.dueDate),
        assigneeId,
        source: "manual",
        createdAt: now(),
        createdBy: req.user.name,
      };
      db.work_tasks.push(row);
      audit(req.user, "Scheduled collection follow-up");
      persist();
      res.status(201).json(row);
    }),
  );
  router.get(
    "/replenishment",
    requireManager,
    route((req, res) => {
      if (restrictedBranches(db, req.user))
        fail(
          403,
          "Replenishment planning requires organization-wide inventory access.",
        );
      res.json({
        suggestions: reorderSuggestions(db, req.user.assignedOrgId),
        suppliers: db.suppliers.filter(
          (s) => s.orgId === req.user.assignedOrgId,
        ),
      });
    }),
  );
  router.post(
    "/replenishment/:id",
    requireManager,
    route((req, res) => {
      if (restrictedBranches(db, req.user))
        fail(403, "Organization-wide stock access required.");
      const p = owned("products", req.params.id, req.user),
        config = {
          leadDays: Number(req.body.leadDays),
          safetyDays: Number(req.body.safetyDays),
          minOrder: Number(req.body.minOrder),
          packSize: Number(req.body.packSize),
          supplierId: req.body.supplierId || null,
        };
      if (
        !Number.isInteger(config.leadDays) ||
        config.leadDays < 0 ||
        config.leadDays > 365 ||
        !Number.isInteger(config.safetyDays) ||
        config.safetyDays < 0 ||
        config.safetyDays > 365 ||
        !Number.isInteger(config.minOrder) ||
        config.minOrder < 1 ||
        !Number.isInteger(config.packSize) ||
        config.packSize < 1 ||
        config.minOrder > 1e8 ||
        config.packSize > 1e8
      )
        fail(
          400,
          "Enter lead/safety days of 0–365 and positive minimum/pack quantities.",
        );
      if (config.supplierId) owned("suppliers", config.supplierId, req.user);
      const old = db.reorder_settings.find(
          (s) => s.orgId === p.orgId && s.productId === p.id,
        ),
        row = {
          id: old?.id || id(),
          orgId: p.orgId,
          productId: p.id,
          ...config,
        };
      if (old) Object.assign(old, row);
      else db.reorder_settings.push(row);
      audit(req.user, "Updated supplier lead-time planning");
      persist();
      res.json(row);
    }),
  );

  const validateReport = (body: Row, u: Row) => {
    const dataset = clean(body.dataset),
      columns = body.columns;
    if (
      !reportColumns[dataset] ||
      !Array.isArray(columns) ||
      !columns.length ||
      columns.some((c) => !reportColumns[dataset].includes(c)) ||
      new Set(columns).size !== columns.length ||
      !clean(body.name)
    )
      fail(400, "Choose a report name, dataset and supported columns.");
    if (!["none", "daily", "weekly"].includes(body.schedule || "none"))
      fail(400, "Choose a supported export schedule.");
    if (body.from) date(body.from);
    if (body.to) date(body.to);
    if (body.from && body.to && body.from > body.to)
      fail(400, "Choose an ordered date range.");
    const bid = body.branchId || u.currentBranchId || "*";
    if (bid === "*" && restrictedBranches(db, u))
      fail(
        403,
        "Consolidated reports require organization-wide branch access.",
      );
    if (bid !== "*") branch(u, bid);
    return {
      name: clean(body.name, 180),
      dataset,
      columns,
      from: body.from || null,
      to: body.to || null,
      schedule: body.schedule || "none",
      branchId: bid,
    };
  };
  router.get(
    "/reports",
    requireFinance,
    route((req, res) =>
      res.json({
        columns: reportColumns,
        reports: db.saved_reports.filter(
          (r) =>
            r.orgId === req.user.assignedOrgId &&
            (r.branchId === "*"
              ? !restrictedBranches(db, req.user)
              : visibleBranch(db, req.user, r)),
        ),
        runs: db.report_runs
          .filter(
            (r) =>
              r.orgId === req.user.assignedOrgId &&
              (r.branchId === "*"
                ? !restrictedBranches(db, req.user)
                : visibleBranch(db, req.user, r)),
          )
          .slice(-100)
          .reverse()
          .map(({ csv, ...r }) => r),
      }),
    ),
  );
  router.post(
    "/reports",
    requireFinance,
    route((req, res) => {
      const values = validateReport(req.body, req.user),
        row = {
          id: id(),
          orgId: req.user.assignedOrgId,
          ...values,
          ownerId: req.user.id,
          createdAt: now(),
          enabled: true,
        };
      db.saved_reports.push(row);
      audit(req.user, "Saved custom report " + row.name);
      persist();
      res.status(201).json(row);
    }),
  );
  const reportFor = (reportId: string, u: Row) => {
    const report = owned("saved_reports", reportId, u);
    if (
      (report.branchId === "*" && restrictedBranches(db, u)) ||
      (report.branchId !== "*" && !visibleBranch(db, u, report))
    )
      fail(404, "Report not found in your scope.");
    return report;
  };
  const generateReport = (report: Row, u: Row, bucket?: string) => {
    const data = reportRows(db, report, u),
      csv = reportCSV(report.columns, data),
      row = {
        id: id(),
        orgId: report.orgId,
        branchId: report.branchId,
        reportId: report.id,
        name: report.name,
        rowCount: data.length,
        csv,
        fileName: `invozio-report-${report.id.slice(0, 8)}-${localDate()}.csv`,
        createdAt: now(),
        createdBy: u.name,
        bucket: bucket || null,
      };
    db.report_runs.push(row);
    return row;
  };
  router.post(
    "/reports/:id/run",
    requireFinance,
    route((req, res) => {
      const report = reportFor(req.params.id, req.user),
        data = reportRows(db, report, req.user),
        run = generateReport(report, req.user);
      audit(req.user, "Generated custom report " + report.name);
      persist();
      res.status(201).json({
        run: { ...run, csv: undefined },
        columns: report.columns,
        rows: data.slice(0, 100),
      });
    }),
  );
  router.post(
    "/reports/:id/toggle",
    requireFinance,
    route((req, res) => {
      const report = reportFor(req.params.id, req.user);
      if (report.ownerId !== req.user.id && !administrator(req.user))
        fail(
          403,
          "Only the report owner or administrator can change scheduling.",
        );
      report.enabled = req.body.enabled === true;
      audit(req.user, "Changed report scheduling");
      persist();
      res.json(report);
    }),
  );
  router.get(
    "/reports/runs/:id/download",
    requireFinance,
    route((req, res) => {
      const run = owned("report_runs", req.params.id, req.user);
      if (
        (run.branchId === "*" && restrictedBranches(db, req.user)) ||
        (run.branchId !== "*" && !visibleBranch(db, req.user, run))
      )
        fail(404, "Export not found in your scope.");
      res.type("text/csv").attachment(run.fileName).send(run.csv);
    }),
  );

  router.get(
    "/branches",
    route((req, res) =>
      res.json({
        branches: [
          {
            id: "main",
            orgId: req.user.assignedOrgId,
            name: "Main branch",
            code: "MAIN",
            isActive: true,
          },
          ...db.branches.filter((b) => b.orgId === req.user.assignedOrgId),
        ].filter((b) => branchAccess(db, req.user, b.id)),
        memberships: administrator(req.user)
          ? db.branch_memberships.filter(
              (m) => m.orgId === req.user.assignedOrgId,
            )
          : [],
        currentBranchId: req.user.currentBranchId || "*",
        summary: financeUser(req.user)
          ? [...selectBranchIds(req.user)].map((bid) => {
              const invoices = db.invoices.filter(
                (i) =>
                  i.orgId === req.user.assignedOrgId &&
                  branchOf(i) === bid &&
                  saleDocument(i) &&
                  postedDocument(i),
              );
              return {
                branchId: bid,
                sales: cash(
                  invoices.reduce(
                    (s, i) => s + i.grandTotal - (i.creditAmount || 0),
                    0,
                  ),
                ),
                outstanding: cash(
                  invoices.reduce((s, i) => s + invoiceDue(i), 0),
                ),
                documents: invoices.length,
              };
            })
          : [],
      }),
    ),
  );
  router.post(
    "/branches",
    requireAdmin,
    route((req, res) => {
      const code = clean(req.body.code, 12).toUpperCase(),
        name = clean(req.body.name, 180);
      if (
        !/^[A-Z0-9-]{2,12}$/.test(code) ||
        code === "MAIN" ||
        !name ||
        db.branches.some(
          (b) => b.orgId === req.user.assignedOrgId && b.code === code,
        )
      )
        fail(400, "Choose a branch name and unique 2–12 character code.");
      const warehouse = {
          id: id(),
          orgId: req.user.assignedOrgId,
          name: name + " · receiving",
          active: true,
          isActive: true,
          createdAt: now(),
          createdBy: req.user.name,
        },
        row = {
          id: id(),
          orgId: req.user.assignedOrgId,
          name,
          code,
          isActive: true,
          warehouseId: warehouse.id,
          createdAt: now(),
        };
      db.warehouses.push(warehouse);
      db.branches.push(row);
      audit(req.user, "Created branch " + name);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/branches/memberships",
    requireAdmin,
    route((req, res) => {
      const user = db.users.find(
          (u) =>
            u.id === req.body.userId &&
            u.assignedOrgId === req.user.assignedOrgId,
        ),
        ids = req.body.branchIds;
      if (!user || administrator(user) || ctx.isOperator(user))
        fail(
          403,
          "Branch restrictions apply only to non-administrator team members.",
        );
      if (
        !Array.isArray(ids) ||
        ids.length > 100 ||
        new Set(ids).size !== ids.length ||
        ids.some(
          (b) =>
            b !== "main" &&
            !db.branches.some(
              (r) =>
                r.id === b && r.orgId === req.user.assignedOrgId && r.isActive,
            ),
        )
      )
        fail(400, "Choose distinct active branches.");
      const old = db.branch_memberships.find(
        (m) => m.orgId === req.user.assignedOrgId && m.userId === user.id,
      );
      if (old) old.branchIds = ids;
      else
        db.branch_memberships.push({
          id: id(),
          orgId: req.user.assignedOrgId,
          userId: user.id,
          branchIds: ids,
        });
      db.sessions = db.sessions.filter((s) => s.userId !== user.id);
      audit(req.user, "Updated branch access and ended affected sessions");
      persist();
      res.json({ ok: true });
    }),
  );
  router.post(
    "/branches/select",
    route((req, res) => {
      const target = req.body.branchId;
      if (target === "*" && restrictedBranches(db, req.user))
        fail(403, "Choose an assigned branch.");
      if (target !== "*") branch(req.user, target);
      const hash = createHash("sha256")
          .update(ctx.cookie(req) || "")
          .digest("hex"),
        session = db.sessions.find(
          (s) => s.tokenHash === hash && s.userId === req.user.id,
        );
      if (!session) fail(401, "Sign in again.");
      session.branchId = target;
      audit(req.user, "Selected branch view");
      persist();
      res.json({ branchId: target });
    }),
  );

  router.get(
    "/currency-corrections",
    requireFinance,
    route((req, res) =>
      res.json({
        invoices: rows("invoices", req.user).filter(
          (i) => i.fx && postedDocument(i),
        ),
        settlements: rows("fx_settlements", req.user),
        notes: rows("fx_notes", req.user),
        refunds: rows("fx_refunds", req.user),
      }),
    ),
  );
  router.post(
    "/currency-corrections/notes",
    requireManager,
    route((req, res) => {
      const invoice = invoiceOf(req.body.invoiceId, req.user);
      if (!invoice.fx || !saleDocument(invoice) || !postedDocument(invoice))
        fail(409, "Choose an approved foreign-currency sales invoice.");
      const key = checkRequestKey(req.body.requestKey),
        hash = digest(req.body),
        old = db.fx_notes.find(
          (n) => n.orgId === invoice.orgId && n.requestKey === key,
        );
      if (old) {
        if (old.requestHash !== hash)
          fail(409, "This key was used for different credit data.");
        return res.json(old);
      }
      const value = amount(req.body.amount),
        noteDate = date(req.body.date),
        reason = clean(req.body.reason, 1000);
      closed(req.user, noteDate);
      if (noteDate < invoice.invoiceDate || !reason)
        fail(400, "Enter a date on/after the invoice and a credit reason.");
      const prior = db.fx_notes.filter(
          (n) => n.orgId === invoice.orgId && n.invoiceId === invoice.id,
        ),
        credited = prior.reduce((s, n) => s + n.foreignAmount, 0);
      if (value > invoice.fx.foreignTotal - credited + 0.001)
        fail(
          400,
          "Credit cannot exceed the uncredited foreign invoice amount.",
        );
      const final =
          Math.abs(value + credited - invoice.fx.foreignTotal) < 0.001,
        carryingAmount = final
          ? cash(
              invoice.grandTotal -
                prior.reduce((s, n) => s + n.carryingAmount, 0),
            )
          : cash(new Decimal(value).mul(invoice.fx.exchangeRate)),
        fraction = carryingAmount / invoice.grandTotal,
        net = cash(invoice.subtotal * fraction),
        tax = cash(
          ((invoice.cgstTotal || 0) +
            (invoice.sgstTotal || 0) +
            (invoice.igstTotal || 0) +
            (invoice.cessTotal || 0)) *
            fraction,
        ),
        row = {
          id: id(),
          orgId: invoice.orgId,
          branchId: branchOf(invoice),
          invoiceId: invoice.id,
          customerId: invoice.customerId,
          number: number("fx_notes", "FX-CN", req.user, branchOf(invoice)),
          date: noteDate,
          currency: invoice.fx.currency,
          foreignAmount: value,
          carryingAmount,
          subtotal: net,
          tax,
          reason,
          requestKey: key,
          requestHash: hash,
          createdAt: now(),
          createdBy: req.user.name,
        };
      db.fx_notes.push(row);
      invoice.creditAmount = cash((invoice.creditAmount || 0) + carryingAmount);
      if (invoiceDue(invoice) <= 0.001) invoice.status = "Paid";
      event(
        invoice,
        "credit_note",
        "Foreign-currency credit " + row.number,
        req.user.name,
      );
      audit(req.user, "Issued foreign-currency credit " + row.number);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/currency-corrections/refunds",
    requireManager,
    route((req, res) => {
      const invoice = invoiceOf(req.body.invoiceId, req.user),
        key = checkRequestKey(req.body.requestKey),
        hash = digest(req.body),
        old = db.fx_refunds.find(
          (r) => r.orgId === invoice.orgId && r.requestKey === key,
        );
      if (old) {
        if (old.requestHash !== hash)
          fail(409, "This refund key was used for different data.");
        return res.json(old);
      }
      if (!invoice.fx || !postedDocument(invoice))
        fail(409, "Choose an approved foreign-currency invoice.");
      const value = amount(req.body.amount),
        rate = Number(req.body.exchangeRate),
        day = date(req.body.date),
        reference = clean(req.body.reference, 200);
      closed(req.user, day);
      const received = db.fx_settlements
          .filter(
            (s) => s.orgId === invoice.orgId && s.invoiceId === invoice.id,
          )
          .reduce((s, r) => s + r.foreignAmount, 0),
        credited = db.fx_notes
          .filter(
            (s) => s.orgId === invoice.orgId && s.invoiceId === invoice.id,
          )
          .reduce((s, r) => s + r.foreignAmount, 0),
        refunded = db.fx_refunds
          .filter(
            (s) => s.orgId === invoice.orgId && s.invoiceId === invoice.id,
          )
          .reduce((s, r) => s + r.foreignAmount, 0),
        liability = cash(
          Math.max(0, received + credited - invoice.fx.foreignTotal - refunded),
        );
      if (
        req.body.confirmed !== true ||
        !reference ||
        !Number.isFinite(rate) ||
        rate <= 0 ||
        rate > 1e6 ||
        day < invoice.invoiceDate ||
        value > liability + 0.001
      )
        fail(
          400,
          "Confirm a paid refund within the remaining foreign credit liability, with a valid rate, date and bank reference.",
        );
      const carryingAmount = cash(
          new Decimal(value).mul(invoice.fx.exchangeRate),
        ),
        receivedINR = cash(new Decimal(value).mul(rate)),
        row = {
          id: id(),
          orgId: invoice.orgId,
          branchId: branchOf(invoice),
          invoiceId: invoice.id,
          customerId: invoice.customerId,
          currency: invoice.fx.currency,
          foreignAmount: value,
          exchangeRate: rate,
          carryingAmount,
          receivedINR,
          exchangeDifference: cash(carryingAmount - receivedINR),
          date: day,
          reference,
          requestKey: key,
          requestHash: hash,
          createdAt: now(),
          createdBy: req.user.name,
        };
      db.fx_refunds.push(row);
      invoice.refundedAmount = cash(
        (invoice.refundedAmount || 0) + carryingAmount,
      );
      audit(req.user, "Recorded independently paid foreign refund");
      event(
        invoice,
        "refund",
        "Foreign refund recorded: " + reference,
        req.user.name,
      );
      persist();
      res.status(201).json(row);
    }),
  );

  function runLocalJobs() {
    let changed = false;
    const day = localDate();
    for (const p of db.collection_promises.filter(
      (p) => p.status === "awaiting",
    )) {
      const invoice = db.invoices.find(
        (i) => i.id === p.invoiceId && i.orgId === p.orgId,
      );
      if (!invoice) continue;
      if (invoiceDue(invoice) <= p.openingDue - p.amount + 0.001) {
        p.status = "kept";
        p.closedAt = now();
        changed = true;
      } else if (p.dueDate < day) {
        p.status = "broken";
        p.closedAt = now();
        changed = true;
      }
    }
    for (const r of db.automation_rules.filter(
      (r) => r.enabled && r.action === "task",
    )) {
      const active = db.organisations.find(
        (o) => o.id === r.orgId && o.isActive,
      );
      if (
        !active ||
        !subscriptionState(db, r.orgId, now(), enforceBilling())
          .businessFeatures ||
        !db.users.some(
          (u) =>
            u.id === r.assigneeId &&
            u.assignedOrgId === r.orgId &&
            u.isActive &&
            branchAccess(db, u, r.branchId),
        )
      )
        continue;
      const matches =
        r.trigger === "stock.low"
          ? reorderSuggestions(db, r.orgId)
              .filter((p) => p.available <= p.target)
              .map((p) => ({
                id: p.productId,
                description: `Review low stock: ${p.name}`,
                invoiceId: null,
              }))
          : db.invoices
              .filter(
                (i) =>
                  i.orgId === r.orgId &&
                  branchOf(i) === r.branchId &&
                  saleDocument(i) &&
                  postedDocument(i) &&
                  (r.trigger === "invoice.overdue"
                    ? invoiceDue(i) > 0 &&
                      Math.floor(
                        (Date.parse(day + "T12:00:00Z") -
                          Date.parse(i.dueDate + "T12:00:00Z")) /
                          86400000,
                      ) >= r.threshold
                    : invoiceDiscount(i) >= r.threshold),
              )
              .map((i) => ({
                id: i.id,
                invoiceId: i.id,
                description: `${r.name}: ${i.invoiceNo}`,
              }));
      for (const match of matches) {
        const key = r.id + ":" + match.id;
        if (db.work_tasks.some((t) => t.automationKey === key)) continue;
        db.work_tasks.push({
          id: id(),
          orgId: r.orgId,
          branchId: r.branchId,
          invoiceId: match.invoiceId,
          description: match.description,
          assigneeId: r.assigneeId,
          dueDate: day,
          automationKey: key,
          source: "automation",
          createdAt: now(),
        });
        changed = true;
      }
    }
    for (const report of db.saved_reports.filter(
      (r) => r.enabled && r.schedule !== "none",
    )) {
      const owner = db.users.find(
        (u) =>
          u.id === report.ownerId &&
          u.assignedOrgId === report.orgId &&
          u.isActive &&
          financeUser(u),
      );
      if (
        !owner ||
        !subscriptionState(db, report.orgId, now(), enforceBilling())
          .businessFeatures ||
        !db.organisations.some((o) => o.id === report.orgId && o.isActive) ||
        (report.branchId === "*" && restrictedBranches(db, owner)) ||
        (report.branchId !== "*" && !branchAccess(db, owner, report.branchId))
      )
        continue;
      const weekday = new Date(day + "T12:00:00Z").getUTCDay();
      if (report.schedule === "weekly" && weekday !== 1) continue;
      const bucket = report.id + ":" + day;
      if (
        db.report_runs.some(
          (r) => r.reportId === report.id && r.bucket === bucket,
        )
      )
        continue;
      generateReport(
        report,
        { ...owner, currentBranchId: report.branchId },
        bucket,
      );
      changed = true;
    }
    if (changed) persist();
  }
  return {
    router,
    runLocalJobs,
    syncLedger: () => syncLedger(db, id, now),
    needsApproval: (invoice: Row) => needsAutomationApproval(db, invoice),
    branchAccess: (user: Row, row: Row) => visibleBranch(db, user, row),
  };
}
