import {branchOf,selectedBranch,visibleBranch} from '../shared/enterprise';
import express from "express";
import { randomBytes, createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";
import https from "node:https";
import { isIP } from "node:net";
import {
  premiumCollections,
  decimalMoney,
  validDate,
  openPeriod,
  approvalPolicy,
  projectSummary,
  cashForecast,
  foreignSnapshot,
  settlementAmounts,
} from "../shared/premium";
import {
  saleDocument,
  postedDocument,
  invoiceDue,
  customerLedger,
  inventorySnapshot,
} from "../shared/commerce";
import { syncPaymentHistory } from "./paymentRecords";
import { base32, secretHash, totpCounter, twoFactorVault } from "./twoFactor";
import { subscriptionState } from "../shared/subscriptions";
import { enforceBilling } from "./subscriptions";
type Row = Record<string, any>;
type Context = {
  db: Record<string, Row[]>;
  id: () => string;
  now: () => string;
  persist: () => void;
  fail: (status: number, message: string) => never;
  manager: (user: Row) => boolean;
  audit: (user: Row, message: string) => void;
  invoiceOf: (id: string, user: Row) => Row;
  event: (invoice: Row, type: string, detail: string, actor: string) => void;
  dataDir: string;
  passwordMatches: (password: string, encoded: string) => boolean;
  cookie: (req: any) => string | undefined;
  createDraft: (input: Row, user: Row) => Row;
  paymentLink: (invoice: Row) => Promise<Row>;
  webhookDelivery?: typeof deliverWebhook;
};
const text = (value: any, max = 500) =>
  String(value || "")
    .trim()
    .slice(0, max);
const asyncRoute =
  (fn: (req: any, res: any) => any) => (req: any, res: any, next: any) =>
    Promise.resolve()
      .then(() => fn(req, res))
      .catch(next);
export const apiScopes = [
  "invoices:read",
  "invoices:write",
  "customers:read",
  "inventory:read",
];
export function safeWebhookURL(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    (url.port && url.port !== "443") ||
    url.hostname.length > 253 ||
    isIP(url.hostname.replace(/^\[|\]$/g, "")) ||
    !url.hostname.includes(".") ||
    /\.(localhost|local|internal|test|invalid)$/i.test(url.hostname)
  )
    throw new Error(
      "Use a public HTTPS hostname on port 443 without credentials or fragments.",
    );
  return url;
}
export function publicAddress(ip: string) {
  if (isIP(ip) === 6)
    return /^(2|3)[0-9a-f]{3}:/i.test(ip) && !/^2001:(db8|0:)/i.test(ip);
  if (isIP(ip) !== 4) return false;
  const [a, b, c] = ip.split(".").map(Number);
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0 || b === 2)) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}
export async function deliverWebhook(
  urlValue: string,
  body: string,
  secret: string,
  eventId: string,
) {
  const url = safeWebhookURL(urlValue),
    addresses = await lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
    throw new Error("Webhook address is not public.");
  const address = addresses[0],
    stamp = String(Math.floor(Date.now() / 1000)),
    signature = createHmac("sha256", secret)
      .update(stamp + "." + body)
      .digest("hex");
  return new Promise<number>((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "POST",
        timeout: 8000,
        lookup: (_host: any, _opts: any, callback: any) =>
          _opts?.all
            ? callback(null, [address])
            : callback(null, address.address, address.family),
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "X-Invozio-Event-ID": eventId,
          "X-Invozio-Timestamp": stamp,
          "X-Invozio-Signature": signature,
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode || 0);
      },
    );
    req.on("timeout", () => req.destroy(new Error("Delivery timeout")));
    req.on("error", reject);
    req.end(body);
  });
}
export function premiumService(ctx: Context) {
  const { db, id, now, persist, fail, manager, audit, invoiceOf, event } = ctx;
  for (const table of premiumCollections) db[table] ||= [];
  const router = express.Router(),
    publicRouter = express.Router(),
    apiRouter = express.Router(),
    vault = twoFactorVault(ctx.dataDir);
  const org = (user: Row) =>
    db.organisations.find((o) => o.id === user.assignedOrgId)!;
  const admin = (user: Row) => ["org_admin", "super_admin"].includes(user.role);
  const owned = (table: string, rowId: string, user: Row) => {
    const row = db[table].find(
      (r) => r.id === rowId && r.orgId === user.assignedOrgId,
    );
    if (!row) fail(404, "Record not found.");
    return row;
  };
  const managers = (req: any, _res: any, next: any) =>
    manager(req.user)
      ? next()
      : next(
          Object.assign(new Error("Manager access required."), { status: 403 }),
        );
  const admins = (req: any, _res: any, next: any) =>
    admin(req.user)
      ? next()
      : next(
          Object.assign(new Error("Administrator access required."), {
            status: 403,
          }),
        );
  const amount = (value: any, zero = false) => {
    const v = Number(value);
    if (
      !Number.isFinite(v) ||
      v < (zero ? 0 : 0.01) ||
      v > 1e12 ||
      decimalMoney(v) !== v
    )
      fail(400, "Enter a valid amount with at most two decimal places.");
    return v;
  };
  function verifyFactor(user: Row, code: string) {
    if (!user.mfaEnabled) return false;
    const counter = totpCounter(
      vault.open(user.mfaSecret),
      code,
      user.mfaLastCounter ?? -1,
    );
    if (counter !== null) {
      user.mfaLastCounter = counter;
      return true;
    }
    const hash = secretHash(code.toUpperCase().replace(/\s/g, ""));
    const index = (user.mfaRecoveryHashes || []).indexOf(hash);
    if (index >= 0) {
      user.mfaRecoveryHashes.splice(index, 1);
      return true;
    }
    return false;
  }
  function confirmPassword(req: any) {
    if (req.user.demo)
      fail(409, "Create a real workspace to configure account authentication.");
    const existing=currentSession(req);if(!req.body.password&&existing&&Date.parse(existing.ssoVerifiedAt||existing.passkeyVerifiedAt||'')>Date.now()-300000)return;
    if (
      String(req.body.password || "").length > 200 ||
      !ctx.passwordMatches(
        String(req.body.password || ""),
        req.user.passwordHash,
      )
    )
      fail(401, "Your current password is incorrect.");
  }
  const currentSession = (req: any) =>
    db.sessions.find(
      (s) =>
        s.userId === req.user.id &&
        s.tokenHash === secretHash(ctx.cookie(req) || ""),
    );
  router.get(
    "/auth/mfa",
    asyncRoute((req, res) =>
      res.json({
        enabled: !!req.user.mfaEnabled,
        required: !!org(req.user).mfaRequired,
        recoveryCodesRemaining: (req.user.mfaRecoveryHashes || []).length,reauthenticated:!!(currentSession(req)&&Date.parse(currentSession(req).ssoVerifiedAt||currentSession(req).passkeyVerifiedAt||'')>Date.now()-300000),
      }),
    ),
  );
  router.post(
    "/auth/mfa/setup",
    asyncRoute((req, res) => {
      confirmPassword(req);
      if (req.user.mfaEnabled)
        fail(409, "Two-factor authentication is already enabled.");
      const secret = base32(randomBytes(20));
      req.user.mfaPending = vault.seal(secret);
      req.user.mfaPendingUntil = new Date(Date.now() + 600000).toISOString();
      audit(req.user, "Started authenticator enrollment");
      persist();
      res.json({
        secret,
        uri: `otpauth://totp/${encodeURIComponent("Invozio:" + req.user.email)}?secret=${secret}&issuer=Invozio&algorithm=SHA1&digits=6&period=30`,
      });
    }),
  );
  router.post(
    "/auth/mfa/enable",
    asyncRoute((req, res) => {
      confirmPassword(req);
      if (
        req.user.mfaEnabled ||
        !req.user.mfaPending ||
        req.user.mfaPendingUntil < now()
      )
        fail(409, "Start a new authenticator setup.");
      const counter = totpCounter(
        vault.open(req.user.mfaPending),
        text(req.body.code),
      );
      if (counter === null)
        fail(400, "Enter a current six-digit authenticator code.");
      const codes = Array.from({ length: 10 }, () =>
        randomBytes(6).toString("hex").toUpperCase(),
      );
      Object.assign(req.user, {
        mfaEnabled: true,
        mfaSecret: req.user.mfaPending,
        mfaLastCounter: counter,
        mfaRecoveryHashes: codes.map(secretHash),
      });
      delete req.user.mfaPending;
      delete req.user.mfaPendingUntil;
      const session = currentSession(req);
      if (session) session.mfaVerified = true;
      db.sessions = db.sessions.filter(
        (s) => s.userId !== req.user.id || s === session,
      );
      audit(
        req.user,
        "Enabled two-factor authentication and ended other sessions",
      );
      persist();
      res.json({ recoveryCodes: codes });
    }),
  );
  router.post(
    "/auth/mfa/disable",
    asyncRoute((req, res) => {
      confirmPassword(req);
      if (org(req.user).mfaRequired)
        fail(409, "Your workspace requires two-factor authentication.");
      if (!verifyFactor(req.user, text(req.body.code)))
        fail(401, "Enter a valid authenticator or recovery code.");
      for (const key of [
        "mfaSecret",
        "mfaPending",
        "mfaPendingUntil",
        "mfaRecoveryHashes",
        "mfaLastCounter",
      ])
        delete req.user[key];
      req.user.mfaEnabled = false;
      const session = currentSession(req);
      db.sessions = db.sessions.filter(
        (s) => s.userId !== req.user.id || s === session,
      );
      audit(req.user, "Disabled two-factor authentication");
      persist();
      res.json({ ok: true });
    }),
  );
  router.post(
    "/auth/mfa/recovery",
    asyncRoute((req, res) => {
      confirmPassword(req);
      if (!verifyFactor(req.user, text(req.body.code)))
        fail(401, "Enter a valid authenticator or recovery code.");
      const codes = Array.from({ length: 10 }, () =>
        randomBytes(6).toString("hex").toUpperCase(),
      );
      req.user.mfaRecoveryHashes = codes.map(secretHash);
      audit(req.user, "Replaced two-factor recovery codes");
      persist();
      res.json({ recoveryCodes: codes });
    }),
  );
  router.post(
    "/auth/mfa/policy",
    admins,
    asyncRoute((req, res) => {
      confirmPassword(req);
      if (req.body.required === true && !req.user.mfaEnabled)
        fail(
          409,
          "Enable your own authenticator before requiring it for the team.",
        );
      if (!verifyFactor(req.user, text(req.body.code)))
        fail(401, "Enter a current authenticator or recovery code.");
      org(req.user).mfaRequired = req.body.required === true;
      audit(
        req.user,
        `Two-factor requirement ${org(req.user).mfaRequired ? "enabled" : "disabled"}`,
      );
      persist();
      res.json({ required: org(req.user).mfaRequired });
    }),
  );
  function enrollmentGate(req: any, res: any, next: any) {
    if (
      org(req.user)?.mfaRequired &&
      !req.user.mfaEnabled &&
      !/^\/auth\/|^\/session$|^\/workspace$|^\/billing\//.test(req.path)
    )
      return res
        .status(403)
        .json({
          error:
            "Your workspace requires two-factor authentication. Open Security & sessions to enroll.",
          enrollmentRequired: true,
        });
    next();
  }

  router.get(
    "/premium/projects",
    managers,
    asyncRoute((req, res) =>
      res.json({
        projects: db.projects
          .filter((p) => visibleBranch(db,req.user,p))
          .map((p) => projectSummary(db, p)),
        milestones: db.project_milestones.filter(
          (p) => p.orgId === req.user.assignedOrgId,
        ),
        costs: db.project_costs.filter(
          (p) => p.orgId === req.user.assignedOrgId,
        ),
      }),
    ),
  );
  router.post(
    "/premium/projects",
    managers,
    asyncRoute((req, res) => {
      const customer = owned("customers", text(req.body.customerId), req.user);
      const name = text(req.body.name, 180);
      if (!name) fail(400, "Enter a project name.");
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        name,
        branchId:selectedBranch(db,req.user),
        customerId: customer.id,
        budget: amount(req.body.budget, true),
        status: "active",
        createdAt: now(),
        createdBy: req.user.name,
      };
      db.projects.push(row);
      audit(req.user, "Created project " + name);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/premium/projects/:id/status",
    managers,
    asyncRoute((req, res) => {
      const p = owned("projects", req.params.id, req.user);
      if (!["active", "completed", "on_hold"].includes(req.body.status))
        fail(400, "Choose a project status.");
      p.status = req.body.status;
      audit(req.user, "Changed project status: " + p.name);
      persist();
      res.json(p);
    }),
  );
  router.post(
    "/premium/projects/:id/milestones",
    managers,
    asyncRoute((req, res) => {
      const p = owned("projects", req.params.id, req.user);
      if (p.status !== "active")
        fail(409, "Resume this project before adding billing milestones.");
      const label = text(req.body.label, 180),
        date = req.body.dueDate,
        kind = req.body.kind || "milestone";
      if (
        !label ||
        !validDate(date) ||
        !["advance", "milestone", "retainer"].includes(kind)
      )
        fail(400, "Enter a label, valid due date and billing type.");
      const row = {
        id: id(),
        orgId: p.orgId,
        projectId: p.id,branchId:branchOf(p),
        label,
        dueDate: date,
        kind,
        amount: amount(req.body.amount),
        gstRate: Number(req.body.gstRate || 0),
        createdAt: now(),
      };
      if (![0, 5, 12, 18, 28].includes(row.gstRate))
        fail(400, "Choose a supported GST rate.");
      db.project_milestones.push(row);
      audit(req.user, "Added project billing milestone: " + label);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/premium/milestones/:id/invoice",
    managers,
    asyncRoute((req, res) => {
      const m = owned("project_milestones", req.params.id, req.user),
        p = owned("projects", m.projectId, req.user);
      if (m.invoiceId) return res.json(invoiceOf(m.invoiceId, req.user));
      if (p.status !== "active")
        fail(409, "Resume the project before invoicing.");
      openPeriod(
        db,
        p.orgId,
        new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
        fail,
      );
      const invoice = ctx.createDraft(
        {
          customerId: p.customerId,
          dueDate: m.dueDate,
          projectId: p.id,
          milestoneId: m.id,
          items: [
            {
              productName: `${p.name} · ${m.label}`,
              hsnSac: "9983",
              quantity: 1,
              rate: m.amount,
              gstRate: m.gstRate,
            },
          ],
          notes: `${m.kind} billing · ${p.name}`,
        },
        req.user,
      );
      db.invoices.unshift(invoice);
      m.invoiceId = invoice.id;
      if (m.kind === "retainer") {
        const next = new Date(m.dueDate + "T12:00:00Z");
        next.setUTCDate(1);
        next.setUTCMonth(next.getUTCMonth() + 1);
        const last = new Date(
          Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0),
        ).getUTCDate();
        next.setUTCDate(Math.min(Number(m.dueDate.slice(-2)), last));
        const schedule = {
          id: id(),
          orgId: p.orgId,
          invoiceId: invoice.id,
          invoiceName: invoice.invoiceNo,
          customerName: invoice.customerDetails.customerName,
          projectId: p.id,
          intervalMonths: 1,
          nextDate: next.toISOString().slice(0, 10),
          anchorDay: Number(m.dueDate.slice(-2)),
          active: true,
          requireApproval: true,
          createdBy: req.user.name,
        };
        db.recurring.push(schedule);
        m.scheduleId = schedule.id;
      }
      event(
        invoice,
        "created",
        "Draft created from project milestone",
        req.user.name,
      );
      audit(req.user, "Created project invoice " + invoice.invoiceNo);
      persist();
      res.status(201).json(invoice);
    }),
  );
  router.post(
    "/premium/projects/:id/costs",
    managers,
    asyncRoute((req, res) => {
      const p = owned("projects", req.params.id, req.user),
        date = req.body.date,
        label = text(req.body.label);
      if (!label || !validDate(date))
        fail(400, "Enter a cost description and valid date.");
      openPeriod(db, p.orgId, date, fail);
      const value = amount(req.body.amount);
      const expense = {
        id: id(),
        orgId: p.orgId,
        date,
        category: "Project cost",
        amount: value,
        description: `${p.name}: ${label}`,
        projectId: p.id,
        createdAt: now(),
        createdBy: req.user.name,
      };
      const row = {
        id: id(),
        orgId: p.orgId,
        projectId: p.id,
        label,
        date,
        amount: value,
        billable: req.body.billable === true,
        expenseId: expense.id,
        createdAt: now(),
      };
      db.expenses.unshift(expense);
      db.project_costs.push(row);
      audit(req.user, "Recorded project expense: " + label);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/premium/costs/:id/invoice",
    managers,
    asyncRoute((req, res) => {
      const cost = owned("project_costs", req.params.id, req.user),
        p = owned("projects", cost.projectId, req.user);
      if (!cost.billable) fail(409, "This expense is not billable.");
      if (cost.invoiceId) return res.json(invoiceOf(cost.invoiceId, req.user));
      const invoice = ctx.createDraft(
        {
          customerId: p.customerId,
          projectId: p.id,
          items: [
            {
              productName: `Expense reimbursement · ${cost.label}`,
              hsnSac: "9983",
              quantity: 1,
              rate: cost.amount,
              gstRate: 0,
            },
          ],
          notes: "Review the applicable tax treatment before approval.",
        },
        req.user,
      );
      db.invoices.unshift(invoice);
      cost.invoiceId = invoice.id;
      audit(req.user, "Drafted billable expense invoice");
      persist();
      res.status(201).json(invoice);
    }),
  );
  router.get(
    "/premium/forecast",
    managers,
    asyncRoute((req, res) => {
      const date =
        text(req.query.asOf) ||
        new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      if (!validDate(date)) fail(400, "Choose a valid forecast date.");
      res.json(cashForecast(db, req.user.assignedOrgId, date));
    }),
  );
  router.post(
    "/premium/forecast/settings",
    managers,
    asyncRoute((req, res) => {
      const balance = Number(req.body.openingBalance),
        delay = Number(req.body.delayDays),
        percent = Number(req.body.collectionPercent);
      if (
        !Number.isFinite(balance) ||
        Math.abs(balance) > 1e12 ||
        !Number.isInteger(delay) ||
        delay < 0 ||
        delay > 365 ||
        !Number.isFinite(percent) ||
        percent < 0 ||
        percent > 100
      )
        fail(
          400,
          "Enter a valid cash balance, delay of 0–365 days and collection percentage of 0–100.",
        );
      const old = db.forecast_settings.find(
          (s) => s.orgId === req.user.assignedOrgId,
        ),
        row = {
          id: old?.id || id(),
          orgId: req.user.assignedOrgId,
          openingBalance: decimalMoney(balance),
          delayDays: delay,
          collectionPercent: percent,
          updatedAt: now(),
        };
      if (old) Object.assign(old, row);
      else db.forecast_settings.push(row);
      audit(req.user, "Updated cash forecast assumptions");
      persist();
      res.json(row);
    }),
  );
  router.post(
    "/premium/forecast/items",
    managers,
    asyncRoute((req, res) => {
      if (
        !validDate(req.body.date) ||
        !text(req.body.label) ||
        !["inflow", "outflow"].includes(req.body.kind)
      )
        fail(400, "Enter a description, date and cash direction.");
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        date: req.body.date,
        label: text(req.body.label),
        kind: req.body.kind,
        amount: amount(req.body.amount),
        createdAt: now(),
      };
      db.forecast_items.push(row);
      audit(req.user, "Added planned cash flow");
      persist();
      res.status(201).json(row);
    }),
  );
  router.delete(
    "/premium/forecast/items/:id",
    managers,
    asyncRoute((req, res) => {
      const row = owned("forecast_items", req.params.id, req.user);
      row.archivedAt = now();
      audit(req.user, "Removed planned cash flow");
      persist();
      res.json({ ok: true });
    }),
  );
  router.get(
    "/premium/controls",
    managers,
    asyncRoute((req, res) =>
      res.json({
        policies: db.approval_policies.filter(
          (r) => r.orgId === req.user.assignedOrgId,
        ),
        locks: db.period_locks.filter(
          (r) => r.orgId === req.user.assignedOrgId,
        ),
        reviews: db.invoices.filter(
          (i) => i.orgId === req.user.assignedOrgId && i.workflow === "review",
        ),
      }),
    ),
  );
  router.post(
    "/premium/approvals",
    admins,
    asyncRoute((req, res) => {
      const threshold = amount(req.body.threshold, true),
        count = Number(req.body.approverCount);
      if (
        !text(req.body.name) ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > 5
      )
        fail(400, "Enter a rule name and one to five approvers.");
      if (
        db.approval_policies.some(
          (p) =>
            p.orgId === req.user.assignedOrgId &&
            p.enabled &&
            p.threshold === threshold,
        )
      )
        fail(409, "An active rule already uses this threshold.");
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        name: text(req.body.name),
        threshold,
        approverCount: count,
        preventSelfApproval: req.body.preventSelfApproval !== false,
        enabled: true,
        createdAt: now(),
      };
      db.approval_policies.push(row);
      audit(req.user, "Created approval rule " + row.name);
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/premium/approvals/:id/disable",
    admins,
    asyncRoute((req, res) => {
      const row = owned("approval_policies", req.params.id, req.user);
      row.enabled = false;
      audit(req.user, "Disabled approval rule " + row.name);
      persist();
      res.json(row);
    }),
  );
  router.post(
    "/premium/periods",
    admins,
    asyncRoute((req, res) => {
      const { startDate, endDate } = req.body,
        reason = text(req.body.reason);
      if (
        !validDate(startDate) ||
        !validDate(endDate) ||
        startDate > endDate ||
        !reason
      )
        fail(400, "Choose an ordered date range and a closing reason.");
      if (
        db.period_locks.some(
          (l) =>
            l.orgId === req.user.assignedOrgId &&
            !l.reopenedAt &&
            startDate <= l.endDate &&
            endDate >= l.startDate,
        )
      )
        fail(409, "An active lock overlaps this date range.");
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        startDate,
        endDate,
        reason,
        closedAt: now(),
        closedBy: req.user.name,
      };
      db.period_locks.push(row);
      audit(
        req.user,
        `Closed accounting period ${startDate}–${endDate}: ${reason}`,
      );
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    "/premium/periods/:id/reopen",
    admins,
    asyncRoute((req, res) => {
      const row = owned("period_locks", req.params.id, req.user),
        reason = text(req.body.reason);
      if (row.reopenedAt || !reason)
        fail(400, "Choose a closed period and provide a reopening reason.");
      Object.assign(row, {
        reopenedAt: now(),
        reopenedBy: req.user.name,
        reopenReason: reason,
      });
      audit(
        req.user,
        `Reopened accounting period ${row.startDate}–${row.endDate}: ${reason}`,
      );
      persist();
      res.json(row);
    }),
  );

  const publicSettings = (o: Row) => ({
    businessName: o.name,
    email: o.email,
    phone: o.phone,
    address: o.address,
    gstin: o.gstin,
    logoUrl: o.logoUrl,
    brandColor: o.brandColor,
    invoiceTemplate: o.invoiceTemplate,
    accountName: o.accountName,
    accountNumber: o.accountNumber,
    bankName: o.bankName,
    ifsc: o.ifsc,
    upiId: o.upiId,
  });
  const accessFor = (token: string) => {
    if (!/^[a-f0-9]{64}$/.test(token))
      fail(401, "This customer link is invalid or expired.");
    const a = db.customer_access.find(
      (a) =>
        a.tokenHash === secretHash(token) &&
        !a.revokedAt &&
        a.expiresAt > now(),
    );
    if (!a || !db.organisations.some((o) => o.id === a.orgId && o.isActive))
      fail(401, "This customer link is invalid or expired.");
    return a;
  };
  const sharedInvoices = (access: Row) =>
    db.invoices.filter(
      (i) =>
        i.orgId === access.orgId &&
        i.customerId === access.customerId &&
        ["approved", "sent"].includes(i.workflow) &&
        i.status !== "Cancelled" &&
        (!i.type || ["invoice", "proforma"].includes(i.type)),
    );
  const visibleInvoice = (i: Row) => {
    const { createdBy, createdById, approvalVotes, unitCost, ...safe } = i;
    safe.items = (i.items || []).map(({ unitCost, ...line }: Row) => line);
    return safe;
  };
  publicRouter.get(
    "/client/:token",
    asyncRoute((req, res) => {
      const a = accessFor(req.params.token),
        invoices = sharedInvoices(a),
        invoiceIds = new Set(invoices.map((i) => i.id)),
        customer = db.customers.find(
          (c) => c.id === a.customerId && c.orgId === a.orgId,
        ),
        o = db.organisations.find((o) => o.id === a.orgId)!;
      res.json({
        customer: { customerName: customer?.customerName },
        settings: publicSettings(o),
        expiresAt: a.expiresAt,
        invoices: invoices.map(visibleInvoice),
        receipts: db.payment_entries
          .filter((p) => p.orgId === a.orgId && invoiceIds.has(p.invoiceId))
          .map((p) => ({
            id: p.id,
            invoiceId: p.invoiceId,
            amount: p.amount,
            date: p.date,
            method: p.method,
            reference: p.reference,
          })),
        credits: db.credit_notes
          .filter((c) => c.orgId === a.orgId && invoiceIds.has(c.invoiceId))
          .map((c) => ({
            id: c.id,
            invoiceId: c.invoiceId,
            number: c.number,
            date: c.date,
            total: c.total,
          })),
        queries: db.customer_queries.filter(
          (q) => q.orgId === a.orgId && q.customerId === a.customerId,
        ),
        paymentConnected: !o.demo && !!process.env.RAZORPAY_KEY_ID,
      });
    }),
  );
  publicRouter.post(
    "/client/:token/queries",
    asyncRoute((req, res) => {
      const a = accessFor(req.params.token),
        message = text(req.body.message, 2000);
      if (!message) fail(400, "Enter your question.");
      if (
        db.customer_queries.filter(
          (q) =>
            q.accessId === a.id &&
            q.createdAt > new Date(Date.now() - 3600000).toISOString(),
        ).length >= 10
      )
        fail(429, "Please wait before sending more questions.");
      if (
        req.body.invoiceId &&
        !sharedInvoices(a).some((i) => i.id === req.body.invoiceId)
      )
        fail(404, "Invoice not found.");
      const row = {
        id: id(),
        orgId: a.orgId,
        customerId: a.customerId,
        accessId: a.id,
        invoiceId: req.body.invoiceId || null,
        message,
        createdAt: now(),
        status: "open",
      };
      db.customer_queries.push(row);
      persist();
      res.status(201).json(row);
    }),
  );
  publicRouter.post(
    "/client/:token/invoices/:id/:action",
    asyncRoute(async (req, res) => {
      const a = accessFor(req.params.token),
        invoice = sharedInvoices(a).find((i) => i.id === req.params.id);
      if (!invoice) fail(404, "Invoice not found.");
      if (req.params.action === "accept" && invoice.type === "proforma") {
        if (!invoice.acceptedAt) {
          invoice.acceptedAt = now();
          event(
            invoice,
            "accepted",
            "Customer accepted the estimate",
            "Customer",
          );
          persist();
        }
        return res.json({ ok: true });
      }
      if (req.params.action === "payment-link") {
        if (db.organisations.find((o) => o.id === a.orgId)?.demo)
          fail(409, "Live payments are disabled in the sample workspace.");
        return res.json(await ctx.paymentLink(invoice));
      }
      fail(400, "Choose a valid customer action.");
    }),
  );
  router.get(
    "/premium/customers",
    managers,
    asyncRoute((req, res) =>
      res.json({
        access: db.customer_access
          .filter((a) => a.orgId === req.user.assignedOrgId)
          .map(({ tokenHash, ...a }) => a),
        queries: db.customer_queries.filter(
          (q) => q.orgId === req.user.assignedOrgId,
        ),
      }),
    ),
  );
  router.post(
    "/premium/customers/:id/link",
    managers,
    asyncRoute((req, res) => {
      const customer = owned("customers", req.params.id, req.user),
        token = randomBytes(32).toString("hex"),
        row = {
          id: id(),
          orgId: req.user.assignedOrgId,
          customerId: customer.id,
          tokenHash: secretHash(token),
          createdAt: now(),
          expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
        };
      db.customer_access.push(row);
      audit(
        req.user,
        "Created customer-wide access link for " + customer.customerName,
      );
      persist();
      res
        .status(201)
        .json({
          id: row.id,
          path: `/?client=${token}`,
          expiresAt: row.expiresAt,
        });
    }),
  );
  router.post(
    "/premium/customer-access/:id/revoke",
    managers,
    asyncRoute((req, res) => {
      const row = owned("customer_access", req.params.id, req.user);
      row.revokedAt = now();
      audit(req.user, "Revoked customer access");
      persist();
      res.json({ ok: true });
    }),
  );
  router.post(
    "/premium/queries/:id/reply",
    managers,
    asyncRoute((req, res) => {
      const q = owned("customer_queries", req.params.id, req.user),
        reply = text(req.body.reply, 2000);
      if (!reply) fail(400, "Enter a reply.");
      Object.assign(q, {
        reply,
        repliedAt: now(),
        repliedBy: req.user.name,
        status: "answered",
      });
      audit(req.user, "Replied to a customer invoice query");
      persist();
      res.json(q);
    }),
  );

  router.get(
    "/premium/currencies",
    managers,
    asyncRoute((req, res) =>
      res.json({
        invoices: db.invoices.filter(
          (i) => i.orgId === req.user.assignedOrgId && i.fx,
        ),
        settlements: db.fx_settlements.filter(
          (s) => s.orgId === req.user.assignedOrgId,
        ),
      }),
    ),
  );
  router.post(
    "/premium/currencies/:id",
    managers,
    asyncRoute((req, res) => {
      const invoice = invoiceOf(req.params.id, req.user);
      if (
        invoice.workflow !== "draft" ||
        invoice.fx ||
        invoice.amountPaid ||
        invoice.creditAmount ||
        (invoice.type && invoice.type !== "invoice")
      )
        fail(
          409,
          "Choose an unpaid sales draft without an existing currency snapshot.",
        );
      openPeriod(db, invoice.orgId, invoice.invoiceDate, fail);
      try {
        invoice.fx = foreignSnapshot(
          invoice,
          text(req.body.currency),
          Number(req.body.exchangeRate),
        );
      } catch (e: any) {
        fail(400, e.message);
      }
      audit(req.user, "Fixed invoice exchange rate for " + invoice.invoiceNo);
      persist();
      res.json(invoice);
    }),
  );
  router.post(
    '/premium/currencies/:id/remove',managers,asyncRoute((req,res)=>{
      const invoice=invoiceOf(req.params.id,req.user);if(!invoice.fx||invoice.workflow!=='draft'||invoice.amountPaid||db.fx_settlements.some(s=>s.invoiceId===invoice.id))fail(409,'Only an unpaid currency draft can return to INR.');openPeriod(db,invoice.orgId,invoice.invoiceDate,fail);delete invoice.fx;audit(req.user,'Removed draft currency snapshot for '+invoice.invoiceNo);persist();res.json(invoice);
    }),
  );
  router.post(
    "/premium/currencies/:id/settlements",
    managers,
    asyncRoute((req, res) => {
      const invoice = invoiceOf(req.params.id, req.user),
        requestKey = text(req.body.requestKey),
        date = req.body.date,
        reference = text(req.body.reference, 200);
      if (
        !/^[\w-]{8,100}$/.test(requestKey) ||
        !reference ||
        !validDate(date) ||
        date < invoice.invoiceDate
      )
        fail(400, "Enter a settlement date, reference and request key.");
      const previous = db.fx_settlements.find(
        (s) => s.orgId === invoice.orgId && s.requestKey === requestKey,
      );
      if (previous) {
        if (
          previous.invoiceId !== invoice.id ||
          previous.foreignAmount !== Number(req.body.amount) ||
          previous.settlementRate !== Number(req.body.exchangeRate) ||
          previous.date !== date ||
          previous.reference !== reference
        )
          fail(409, "This request key was used for a different settlement.");
        return res.json(previous);
      }
      if (
        !invoice.fx ||
        !postedDocument(invoice) ||
        !saleDocument(invoice)
      )
        fail(
          409,
          "Choose an approved foreign-currency invoice.",
        );
      openPeriod(db, invoice.orgId, date, fail);
      const settled = db.fx_settlements
        .filter((s) => s.invoiceId === invoice.id)
        .reduce((s, r) => s + r.foreignAmount, 0)+(db.fx_notes||[]).filter(n=>n.orgId===invoice.orgId&&n.invoiceId===invoice.id).reduce((s,n)=>s+n.foreignAmount,0);
      let values: any;
      try {
        values = settlementAmounts(
          invoice,
          Number(req.body.amount),
          Number(req.body.exchangeRate),
          settled,
        );
      } catch (e: any) {
        fail(400, e.message);
      }
      const old = { ...invoice };
      invoice.amountPaid = decimalMoney(
        (invoice.amountPaid || 0) + values.carryingAmount,
      );
      invoice.status = invoiceDue(invoice) <= 0.001 ? "Paid" : "Partially Paid";
      invoice.paymentDate = date;
      invoice.paymentMode = "Foreign currency settlement";
      invoice.transactionRef = reference;
      const row = {
        id: id(),
        orgId: invoice.orgId,branchId:branchOf(invoice),
        invoiceId: invoice.id,
        currency: invoice.fx.currency,
        foreignAmount: Number(req.body.amount),
        settlementRate: Number(req.body.exchangeRate),
        date,
        reference,
        requestKey,
        ...values,
        createdAt: now(),
        createdBy: req.user.name,
      };
      db.fx_settlements.push(row);
      syncPaymentHistory(db, invoice, old, req.user.name, id, now, {
        source: "foreign_currency",
        fxSettlementId: row.id,
      });
      event(
        invoice,
        "payment_recorded",
        "Foreign-currency settlement recorded",
        req.user.name,
      );
      audit(req.user, "Recorded currency settlement " + invoice.invoiceNo);
      persist();
      res.status(201).json(row);
    }),
  );

  router.get(
    "/premium/developer",
    admins,
    asyncRoute((req, res) =>
      res.json({
        scopes: apiScopes,
        keys: db.api_keys
          .filter((k) => k.orgId === req.user.assignedOrgId)
          .map(({ tokenHash, ...k }) => k),
        endpoints: db.api_endpoints
          .filter((e) => e.orgId === req.user.assignedOrgId)
          .map(({ secret, ...e }) => e),
        deliveries: db.api_deliveries
          .filter((d) => d.orgId === req.user.assignedOrgId)
          .slice(-100)
          .reverse(),
      }),
    ),
  );
  router.post(
    "/premium/developer/keys",
    admins,
    asyncRoute((req, res) => {
      const scopes = req.body.scopes;
      if (
        !text(req.body.name) ||
        !Array.isArray(scopes) ||
        !scopes.length ||
        scopes.some((s) => !apiScopes.includes(s))
      )
        fail(400, "Enter a key name and supported scopes.");
      const token = "ivz_" + randomBytes(32).toString("hex"),
        row = {
          id: id(),
          orgId: req.user.assignedOrgId,
          userId: req.user.id,
          name: text(req.body.name),
          prefix: token.slice(0, 12),
          tokenHash: secretHash(token),
          scopes: [...new Set(scopes)],
          createdAt: now(),
          expiresAt: new Date(Date.now() + 90 * 86400000).toISOString(),
        };
      db.api_keys.push(row);
      audit(req.user, "Created scoped API key " + row.name);
      persist();
      res.status(201).json({ ...row, token, tokenHash: undefined });
    }),
  );
  router.post(
    "/premium/developer/keys/:id/revoke",
    admins,
    asyncRoute((req, res) => {
      owned("api_keys", req.params.id, req.user).revokedAt = now();
      audit(req.user, "Revoked API key");
      persist();
      res.json({ ok: true });
    }),
  );
  router.post(
    "/premium/developer/endpoints",
    admins,
    asyncRoute((req, res) => {
      if (org(req.user).demo)
        fail(409, "Create a real workspace to connect webhooks.");
      if (
        db.api_endpoints.filter(
          (e) => e.orgId === req.user.assignedOrgId && !e.revokedAt,
        ).length >= 10
      )
        fail(409, "At most ten active webhook endpoints are supported.");
      let url: URL;
      try {
        url = safeWebhookURL(text(req.body.url, 1500));
      } catch (e: any) {
        fail(400, e.message);
      }
      const secret = randomBytes(32).toString("hex"),
        row = {
          id: id(),
          orgId: req.user.assignedOrgId,
          url: url!.toString(),
          secret: vault.seal(secret),
          createdAt: now(),
        };
      for (const i of db.invoices.filter((i) => i.orgId === row.orgId)) {
        const fingerprint = secretHash(
          JSON.stringify([
            i.workflow,
            i.status,
            i.grandTotal,
            i.amountPaid,
            i.creditAmount,
          ]),
        );
        if (
          !db.api_events.some(
            (e) => e.orgId === i.orgId && e.resourceId === i.id,
          )
        )
          db.api_events.push({
            id: id(),
            orgId: i.orgId,
            resourceId: i.id,
            fingerprint,
            type: "invoice.snapshot",
            createdAt: now(),
            data: { id: i.id,amountPaid:i.amountPaid||0 },
          });
      }
      for(const stock of inventorySnapshot(db,row.orgId)){
        const resourceId='stock:'+stock.productId;
        if(!db.api_events.some(e=>e.orgId===row.orgId&&e.resourceId===resourceId))db.api_events.push({id:id(),orgId:row.orgId,resourceId,fingerprint:secretHash(JSON.stringify(stock)),type:'stock.snapshot',createdAt:now(),data:stock});
      }
      db.api_endpoints.push(row);
      audit(req.user, "Connected signed webhook endpoint");
      persist();
      res.status(201).json({ id: row.id, secret, url: row.url });
    }),
  );
  router.post(
    "/premium/developer/endpoints/:id/revoke",
    admins,
    asyncRoute((req, res) => {
      owned("api_endpoints", req.params.id, req.user).revokedAt = now();
      audit(req.user, "Disabled webhook endpoint");
      persist();
      res.json({ ok: true });
    }),
  );
  router.post(
    "/premium/developer/endpoints/:id/test",
    admins,
    asyncRoute((req, res) => {
      const endpoint = owned("api_endpoints", req.params.id, req.user);
      if (endpoint.revokedAt) fail(409, "This endpoint is disabled.");
      const e = {
        id: id(),
        orgId: endpoint.orgId,
        type: "connection.test",
        createdAt: now(),
        data: { message: "Invozio webhook connection test" },
      };
      db.api_events.push(e);
      queueEvent(e, [endpoint]);
      persist();
      res.status(202).json({ queued: true });
    }),
  );
  router.post(
    "/premium/developer/deliveries/:id/retry",
    admins,
    asyncRoute((req, res) => {
      const d = owned("api_deliveries", req.params.id, req.user);
      if (d.status !== "failed" || d.attempts >= 5)
        fail(409, "Only failed deliveries below five attempts can be retried.");
      d.status = "pending";
      d.nextAttemptAt = now();
      audit(req.user, "Requested webhook retry");
      persist();
      res.json({ queued: true });
    }),
  );
  const apiBudgets = new Map<string, { minute: number; count: number }>();
  apiRouter.use((req: any, res, next) => {
    try {
      const raw = req
        .get("Authorization")
        ?.match(/^Bearer (ivz_[a-f0-9]{64})$/)?.[1];
      const key =
        raw &&
        db.api_keys.find(
          (k) =>
            k.tokenHash === secretHash(raw) &&
            !k.revokedAt &&
            k.expiresAt > now(),
        );
      const user =
        key &&
        db.users.find(
          (u) =>
            u.id === key.userId &&
            u.assignedOrgId === key.orgId &&
            u.isActive &&
            admin(u),
        );
      if (!key || !user || !org(user)?.isActive)
        fail(401, "A valid active API key is required.");
      if (
        !subscriptionState(db, key.orgId, now(), enforceBilling())
          .businessFeatures
      )
        fail(402, "This workspace requires an active plan.");
      if (org(user).mfaRequired && !user.mfaEnabled)
        fail(
          403,
          "The API key owner must enroll in required two-factor authentication.",
        );
      const minute = Math.floor(Date.now() / 60000);
      for (const [k, b] of apiBudgets)
        if (b.minute !== minute) apiBudgets.delete(k);
      if (apiBudgets.size >= 10000 && !apiBudgets.has(key.id))
        fail(429, "API capacity reached.");
      const budget = apiBudgets.get(key.id) || { minute, count: 0 };
      if (++budget.count > 120)
        fail(429, "API key limit exceeded. Retry in the next minute.");
      apiBudgets.set(key.id, budget);
      req.user = user;
      req.apiKey = key;
      next();
    } catch (e) {
      next(e);
    }
  });
  const scope = (value: string) => (req: any, _res: any, next: any) =>
    req.apiKey.scopes.includes(value)
      ? next()
      : next(
          Object.assign(
            new Error("This API key does not have the required scope."),
            { status: 403 },
          ),
        );
  apiRouter.get(
    "/invoices",
    scope("invoices:read"),
    asyncRoute((req, res) => {
      const offset = Math.max(0, parseInt(String(req.query.offset)) || 0),
        limit = Math.min(
          100,
          Math.max(1, parseInt(String(req.query.limit)) || 50),
        ),
        all = db.invoices.filter((i) => i.orgId === req.user.assignedOrgId);
      res.json({
        items: all.slice(offset, offset + limit).map(visibleInvoice),
        total: all.length,
        offset,
        limit,
      });
    }),
  );
  apiRouter.get(
    "/customers",
    scope("customers:read"),
    asyncRoute((req, res) =>
      res.json({
        items: db.customers
          .filter((c) => c.orgId === req.user.assignedOrgId)
          .slice(0, 100)
          .map((c) => ({
            id: c.id,
            customerName: c.customerName,
            email: c.email,
            gstin: c.gstin,
          })),
      }),
    ),
  );
  apiRouter.get(
    "/inventory",
    scope("inventory:read"),
    asyncRoute((req, res) =>
      res.json({
        items: inventorySnapshot(db, req.user.assignedOrgId).slice(0, 100).map(stock=>{const product=db.products.find(p=>p.id===stock.productId&&p.orgId===req.user.assignedOrgId);return {...stock,name:product?.productName,sku:product?.sku,unit:product?.unit};}),
      }),
    ),
  );
  apiRouter.post(
    "/invoices",
    scope("invoices:write"),
    asyncRoute((req, res) => {
      const requestKey = text(req.get("Idempotency-Key"));
      if (!/^[\w-]{8,100}$/.test(requestKey))
        fail(
          400,
          "Provide an Idempotency-Key header of 8–100 letters, numbers, underscores or hyphens.",
        );
      const digest = secretHash(JSON.stringify(req.body)),
        existing = db.invoices.find(
          (i) =>
            i.orgId === req.user.assignedOrgId &&
            i.apiKeyId === req.apiKey.id &&
            i.apiRequestKey === requestKey,
        );
      if (existing) {
        if (existing.apiRequestHash !== digest)
          fail(409, "This request key was used for different invoice data.");
        return res.json(visibleInvoice(existing));
      }
      if (org(req.user).demo)
        fail(409, "Create a real workspace before API invoice creation.");
      const invoice = ctx.createDraft(req.body, req.user);
      Object.assign(invoice, {
        apiKeyId: req.apiKey.id,
        apiRequestKey: requestKey,
        apiRequestHash: digest,
      });
      db.invoices.unshift(invoice);
      audit(req.user, "Created draft invoice through scoped API");
      event(invoice, "created", "Created through scoped API", req.apiKey.name);
      persist();
      res.status(201).json(visibleInvoice(invoice));
    }),
  );

  function queueEvent(
    e: Row,
    endpoints = db.api_endpoints.filter(
      (p) => p.orgId === e.orgId && !p.revokedAt,
    ),
  ) {
    for (const endpoint of endpoints)
      db.api_deliveries.push({
        id: id(),
        orgId: e.orgId,
        eventId: e.id,
        endpointId: endpoint.id,
        status: "pending",
        attempts: 0,
        nextAttemptAt: now(),
        createdAt: now(),
      });
  }
  function captureChanges() {
    if (!db.api_endpoints.some((e) => !e.revokedAt)) return;
    const enabled = new Set(
      db.api_endpoints.filter((e) => !e.revokedAt).map((e) => e.orgId),
    );
    for (const i of db.invoices.filter((i) => enabled.has(i.orgId))) {
      const fingerprint = secretHash(
        JSON.stringify([
          i.workflow,
          i.status,
          i.grandTotal,
          i.amountPaid,
          i.creditAmount,
        ]),
      );
      const latest = [...db.api_events]
        .reverse()
        .find((e) => e.orgId === i.orgId && e.resourceId === i.id);
      if (latest?.fingerprint === fingerprint) continue;
      const e = {
        id: id(),
        orgId: i.orgId,
        resourceId: i.id,
        fingerprint,
        type: !latest ? "invoice.created" : Number(i.amountPaid||0)!==Number(latest.data?.amountPaid||0)?'payment.recorded':"invoice.updated",
        createdAt: now(),
        data: {
          id: i.id,
          number: i.invoiceNo,
          status: i.status,
          workflow: i.workflow,
          total: i.grandTotal,
          amountPaid: i.amountPaid || 0,
          baseCurrency: "INR",
        },
      };
      db.api_events.push(e);
      queueEvent(e);
    }
    for(const orgId of enabled){
      for(const stock of inventorySnapshot(db,orgId)){
        const resourceId='stock:'+stock.productId,fingerprint=secretHash(JSON.stringify(stock)),latest=[...db.api_events].reverse().find(e=>e.orgId===orgId&&e.resourceId===resourceId);
        if(latest?.fingerprint===fingerprint)continue;
        const e={id:id(),orgId,resourceId,fingerprint,type:'stock.changed',createdAt:now(),data:stock};db.api_events.push(e);queueEvent(e);
      }
    }
  }
  let running = false;
  async function runWebhooks() {
    if (running) return;
    running = true;
    try {
      for (const d of db.api_deliveries
        .filter((d) => d.status === "pending" && d.nextAttemptAt <= now())
        .slice(0, 3)) {
        const endpoint = db.api_endpoints.find(
            (e) => e.id === d.endpointId && e.orgId === d.orgId && !e.revokedAt,
          ),
          e = db.api_events.find(
            (e) => e.id === d.eventId && e.orgId === d.orgId,
          );
        if (
          !endpoint ||
          !e ||
          !db.organisations.some(
            (o) => o.id === d.orgId && o.isActive && !o.demo,
          ) ||
          !subscriptionState(db, d.orgId, now(), enforceBilling())
            .businessFeatures
        ) {
          d.status = "cancelled";
          persist();
          continue;
        }
        d.attempts++;
        d.status = "sending";
        persist();
        let status = 0;
        try {
          status = await (ctx.webhookDelivery||deliverWebhook)(
            endpoint.url,
            JSON.stringify({
              id: e.id,
              type: e.type,
              createdAt: e.createdAt,
              data: e.data,
            }),
            vault.open(endpoint.secret),
            e.id,
          );
        } catch {}
        d.httpStatus = status || null;
        d.lastAttemptAt = now();
        d.status =
          status >= 200 && status < 300
            ? "delivered"
            : d.attempts >= 5
              ? "failed"
              : "pending";
        d.nextAttemptAt = new Date(
          Date.now() + Math.min(3600000, 60000 * 2 ** d.attempts),
        ).toISOString();
        persist();
      }
    } finally {
      running = false;
    }
  }
  for (const d of db.api_deliveries.filter((d) => d.status === "sending")) {
    d.status = d.attempts >= 5 ? "failed" : "pending";
    d.nextAttemptAt = now();
  }
  return {
    router,
    publicRouter,
    apiRouter,
    verifyFactor,
    enrollmentGate,
    captureChanges,
    runWebhooks,
    vault,
  };
}
