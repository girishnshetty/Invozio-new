import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { mkdtempSync } from "node:fs";
import path from "node:path";
import {
  randomUUID,
  randomBytes,
  generateKeyPairSync,
  createHash,
  sign,
} from "node:crypto";
import { encodeCBOR } from "@levischuck/tiny-cbor";
import {
  billAmounts,
  journalLines,
  reorderSuggestions,
  reportCSV,
  branchAccess,
  visibleBranch,
  syncLedger,
  defaultAccounts,
  trialBalance,
} from "../shared/enterprise";
import { identityConfig } from "../api/enterpriseAuth";
process.env.INVOZIO_DATA_DIR = mkdtempSync(
  path.join(process.cwd(), "test-results-enterprise-"),
);
process.env.NODE_ENV = "test";
process.env.INVOZIO_STORAGE = "sqlite";
process.env.INVOZIO_ENFORCE_BILLING = "false";
for (const key of [
  "APP_URL",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "INVOZIO_SSO_ISSUER",
  "INVOZIO_SSO_CLIENT_ID",
  "INVOZIO_SSO_CLIENT_SECRET",
  "INVOZIO_SSO_ORG_ID",
  "INVOZIO_SCIM_TOKEN",
  "INVOZIO_SCIM_ORG_ID",
])
  delete process.env[key];
const { workspaceRouter, workspaceStorage, runWorkspaceJobs } =
  await import("../api/workspace");
const app = express();
app.use("/api", workspaceRouter);
let server: any,
  base = "",
  root = "",
  ca = "",
  cb = "",
  a: any,
  b: any,
  supplier: any,
  product: any,
  order: any,
  bill: any,
  project: any,
  entry: any,
  accountantCookie = "",
  staffCookie = "",
  branch: any,
  branchUser: any,
  branchCookie = "",
  fx: any;
const password = "enterprise-test-password-123",
  day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  root = `http://127.0.0.1:${server.address().port}`;
  base = root + "/api";
});
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  workspaceStorage.close();
});
async function req(
  url: string,
  method = "GET",
  body?: any,
  cookie = ca,
  headers: any = {},
) {
  const response = await fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie, ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return {
    status: response.status,
    data,
    cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
    headers: response.headers,
  };
}
const put = (table: string, row: any, cookie = ca) =>
  req(`/data/${table}/${row.id}`, "PUT", row, cookie);
function invoice(id: string = randomUUID(), total = 100, extra: any = {}) {
  return {
    id,
    invoiceNo: "TEST-" + id,
    invoiceDate: day,
    dueDate: day,
    customerId: "enterprise-customer",
    customerDetails: {
      id: "enterprise-customer",
      customerName: "Enterprise customer",
    },
    items: [
      {
        id: randomUUID(),
        productName: "Consulting",
        hsnSac: "9983",
        quantity: 1,
        rate: total,
        gstRate: 0,
        amount: total,
        cgst: 0,
        sgst: 0,
        igst: 0,
        total,
      },
    ],
    subtotal: total,
    cgstTotal: 0,
    sgstTotal: 0,
    igstTotal: 0,
    grandTotal: total,
    roundOff: 0,
    status: "Pending",
    amountPaid: 0,
    type: "invoice",
    ...extra,
  };
}
test("purchase math rounds money, rejects invalid quantities, and balances journal lines", () => {
  assert.equal(
    billAmounts([{ quantity: 3, rate: 0.1, gstRate: 18 }]).total,
    0.35,
  );
  assert.throws(() => billAmounts([{ quantity: -1, rate: 2, gstRate: 18 }]));
  assert.throws(() =>
    journalLines([
      { account: "1000", debit: 100, credit: 0 },
      { account: "3000", debit: 0, credit: 99 },
    ]),
  );
  assert.throws(() =>
    journalLines([{ account: "1000", debit: 100, credit: 100 }]),
  );
  assert.equal(
    journalLines([
      { account: "1000", debit: 100 },
      { account: "3000", credit: 100 },
    ]).length,
    2,
  );
});
test("reorder planning subtracts issued outstanding orders and rounds to minimum packs", () => {
  const db: any = {
    products: [
      {
        id: "p",
        orgId: "org",
        trackStock: true,
        openingStock: 0,
        reorderLevel: 10,
      },
    ],
    invoices: [],
    stock_adjustments: [],
    credit_notes: [],
    goods_receipts: [],
    supplier_bills: [],
    purchase_orders_v2: [
      {
        id: "po",
        orgId: "org",
        status: "issued",
        items: [{ id: "line", productId: "p", quantity: 5 }],
      },
    ],
    reorder_settings: [
      {
        orgId: "org",
        productId: "p",
        leadDays: 7,
        safetyDays: 7,
        minOrder: 6,
        packSize: 4,
      },
    ],
  };
  const r = reorderSuggestions(db, "org", day)[0];
  assert.equal(r.onOrder, 5);
  assert.equal(r.suggested, 8);
});
test("identity settings reject partial, non-HTTPS and weak provisioning configuration", () => {
  assert.throws(() =>
    identityConfig({ INVOZIO_SSO_ISSUER: "https://idp.example" }),
  );
  assert.throws(() =>
    identityConfig({ INVOZIO_SCIM_TOKEN: "short", INVOZIO_SCIM_ORG_ID: "org" }),
  );
  assert.throws(() =>
    identityConfig({
      INVOZIO_SSO_ISSUER: "http://idp.example",
      INVOZIO_SSO_CLIENT_ID: "id",
      INVOZIO_SSO_CLIENT_SECRET: "secret",
      INVOZIO_SSO_ORG_ID: "org",
      APP_URL: "https://app.example",
    }),
  );
  assert.deepEqual(identityConfig({}), { sso: false, scim: false });
});
test("moving a source date reverses its original period and posts its new period without losing history", () => {
  const db: any = {
    ledger_settings: [{ orgId: "org", enabled: true }],
    ledger_accounts: defaultAccounts.map(([code, name, type]) => ({
      orgId: "org",
      code,
      name,
      type,
    })),
    journal_entries: [],
    ledger_sources: [],
    invoices: [],
    payment_entries: [],
    credit_notes: [],
    supplier_bills: [],
    supplier_payments: [],
    refund_entries: [],
    expenses: [
      {
        id: "cost",
        orgId: "org",
        date: "2026-10-20",
        amount: 100,
        description: "Delivery",
      },
    ],
  };
  syncLedger(db, randomUUID, () => new Date().toISOString());
  db.expenses[0].date = "2026-10-21";
  syncLedger(db, randomUUID, () => new Date().toISOString());
  assert.equal(db.journal_entries.length, 3);
  assert.equal(trialBalance(db, "org", "2026-10-20").expenses, 0);
  assert.equal(trialBalance(db, "org", "2026-10-21").expenses, 100);
  assert.ok(
    reportCSV(["value"], [{ value: '\t=HYPERLINK("bad")' }]).includes(
      "'\t=HYPERLINK",
    ),
  );
});
test("creates isolated workspaces, customer and team fixtures", async () => {
  const r = await req(
    "/auth/signup",
    "POST",
    {
      name: "Business owner",
      businessName: "Enterprise One",
      email: "enterprise-one@example.test",
      password,
    },
    "",
  );
  assert.equal(r.status, 201);
  a = r.data.user;
  ca = r.cookie;
  const second = await req(
    "/auth/signup",
    "POST",
    {
      name: "Other owner",
      businessName: "Enterprise Two",
      email: "enterprise-two@example.test",
      password,
    },
    "",
  );
  b = second.data.user;
  cb = second.cookie;
  await put("customers", {
    id: "enterprise-customer",
    customerName: "Enterprise customer",
  });
  for (const role of ["accountant", "staff", "manager"]) {
    const user = {
      id: "enterprise-" + role,
      name: "Test " + role,
      email: role + "-enterprise@example.test",
      role,
      isActive: true,
      password,
    };
    assert.equal((await put("users", user)).status, 200);
    const login = await req(
      "/auth/login",
      "POST",
      { email: user.email, password },
      "",
    );
    if (role === "accountant") accountantCookie = login.cookie;
    if (role === "staff") staffCookie = login.cookie;
    if (role === "manager") branchUser = user;
  }
  assert.equal(
    (await req("/enterprise/suppliers", "GET", undefined, staffCookie)).status,
    403,
  );
});
test("suppliers are tenant isolated and validate terms", async () => {
  assert.equal(
    (
      await req("/enterprise/suppliers", "POST", {
        name: "Bad",
        paymentTerms: 999,
      })
    ).status,
    400,
  );
  const r = await req("/enterprise/suppliers", "POST", {
    name: "Materials vendor",
    paymentTerms: 30,
  });
  assert.equal(r.status, 201);
  supplier = r.data;
  assert.equal(
    (await req("/enterprise/suppliers", "GET", undefined, cb)).data.suppliers
      .length,
    0,
  );
  assert.equal(
    (
      await req(
        "/enterprise/suppliers/" + supplier.id + "/statement",
        "GET",
        undefined,
        cb,
      )
    ).status,
    404,
  );
});
test("purchase orders do not change stock and receipts post each quantity exactly once", async () => {
  product = {
    id: "enterprise-product",
    productName: "Material",
    sku: "ENT-001",
    hsnSac: "4820",
    gstRate: 18,
    defaultRate: 236,
    unitCost: 100,
    trackStock: true,
    openingStock: 10,
    reorderLevel: 20,
  };
  assert.equal((await put("products", product)).status, 200);
  const r = await req("/enterprise/purchasing/orders", "POST", {
    supplierId: supplier.id,
    branchId: "main",
    date: day,
    expectedDate: day,
    items: [{ productId: product.id, quantity: 5, rate: 100, gstRate: 18 }],
  });
  assert.equal(r.status, 201);
  order = r.data;
  assert.equal(
    (await req("/workspace")).data.data.inventory.find(
      (s: any) => s.productId === product.id,
    ).quantity,
    10,
  );
  await req(`/enterprise/purchasing/orders/${order.id}/issue`, "POST", {});
  const body = {
    date: day,
    requestKey: randomUUID(),
    items: [{ lineId: order.items[0].id, quantity: 2 }],
  };
  assert.equal(
    (
      await req(
        `/enterprise/purchasing/orders/${order.id}/receive`,
        "POST",
        body,
      )
    ).status,
    201,
  );
  assert.equal(
    (
      await req(
        `/enterprise/purchasing/orders/${order.id}/receive`,
        "POST",
        body,
      )
    ).status,
    200,
  );
  assert.equal(
    (await req("/workspace")).data.data.inventory.find(
      (s: any) => s.productId === product.id,
    ).quantity,
    12,
  );
  assert.equal(
    (
      await req(`/enterprise/purchasing/orders/${order.id}/receive`, "POST", {
        ...body,
        requestKey: randomUUID(),
        items: [{ lineId: order.items[0].id, quantity: 4 }],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await req(
        `/enterprise/purchasing/orders/${order.id}/receive`,
        "POST",
        body,
        cb,
      )
    ).status,
    404,
  );
});
test("three-way matching rejects unreceived quantities and requires a price variance reason", async () => {
  const create = (number: string, quantity: number, rate: number) =>
    req("/enterprise/supplier-bills", "POST", {
      supplierId: supplier.id,
      branchId: "main",
      orderId: order.id,
      number,
      date: day,
      dueDate: day,
      items: [{ orderLineId: order.items[0].id, quantity, rate }],
    });
  const excessive = await create("TOO-MANY", 3, 100);
  assert.equal(excessive.status, 201);
  assert.equal(
    (
      await req(
        `/enterprise/supplier-bills/${excessive.data.id}/post`,
        "POST",
        {},
      )
    ).status,
    409,
  );
  const r = await create("VENDOR-001", 2, 110);
  assert.equal(r.status, 201);
  bill = r.data;
  assert.equal(
    (await req(`/enterprise/supplier-bills/${bill.id}/post`, "POST", {}))
      .status,
    409,
  );
  assert.equal(
    (
      await req(`/enterprise/supplier-bills/${bill.id}/post`, "POST", {
        varianceReason: "Supplier confirmed revised material price",
      })
    ).status,
    200,
  );
  assert.equal(
    (await req("/workspace")).data.data.inventory.find(
      (s: any) => s.productId === product.id,
    ).quantity,
    12,
  );
});
test("supplier payments are partial, confirmed, capped, idempotent and ledgered in statements", async () => {
  const payload = {
    amount: 100,
    date: day,
    reference: "SUPPLIER-BANK-1",
    confirmed: true,
    requestKey: randomUUID(),
  };
  assert.equal(
    (
      await req(`/enterprise/supplier-bills/${bill.id}/payments`, "POST", {
        ...payload,
        confirmed: false,
      })
    ).status,
    400,
  );
  const p = await req(
    `/enterprise/supplier-bills/${bill.id}/payments`,
    "POST",
    payload,
  );
  assert.equal(p.status, 201);
  assert.equal(
    (
      await req(
        `/enterprise/supplier-bills/${bill.id}/payments`,
        "POST",
        payload,
      )
    ).data.id,
    p.data.id,
  );
  assert.equal(
    (
      await req(`/enterprise/supplier-bills/${bill.id}/payments`, "POST", {
        ...payload,
        requestKey: randomUUID(),
        amount: 1000,
      })
    ).status,
    400,
  );
  const statement = (
    await req(`/enterprise/suppliers/${supplier.id}/statement`)
  ).data;
  assert.equal(statement.entries.length, 2);
  assert.equal(statement.entries.at(-1).balance, 159.6);
  assert.equal(
    (
      await req(`/enterprise/supplier-bills/${bill.id}/void`, "POST", {
        reason: "No",
      })
    ).status,
    409,
  );
});
test("project timesheets require approval, and invoice conversion is repeat-safe", async () => {
  project = (
    await req("/premium/projects", "POST", {
      name: "Consulting project",
      customerId: "enterprise-customer",
      budget: 10000,
    })
  ).data;
  const time = await req(
    "/enterprise/time/entries",
    "POST",
    {
      projectId: project.id,
      date: day,
      description: "Workshop",
      minutes: 90,
      hourlyRate: 2000,
      billable: true,
    },
    staffCookie,
  );
  assert.equal(time.status, 201);
  entry = time.data;
  assert.equal(
    (
      await req("/enterprise/time/invoice", "POST", {
        entryIds: [entry.id],
        gstRate: 18,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await req(
        `/enterprise/time/entries/${entry.id}/submit`,
        "POST",
        {},
        staffCookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await req(
        `/enterprise/time/entries/${entry.id}/approve`,
        "POST",
        {},
        staffCookie,
      )
    ).status,
    409,
  );
  assert.equal(
    (await req(`/enterprise/time/entries/${entry.id}/approve`, "POST", {}))
      .status,
    200,
  );
  const r = await req("/enterprise/time/invoice", "POST", {
    entryIds: [entry.id],
    gstRate: 18,
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.workflow, "draft");
  assert.equal(r.data.subtotal, 3000);
  assert.equal(r.data.grandTotal, 3540);
  assert.equal(
    (
      await req("/enterprise/time/invoice", "POST", {
        entryIds: [entry.id],
        gstRate: 18,
      })
    ).data.id,
    r.data.id,
  );
});
test("server timers allow one active timer per user and keep staff entries private", async () => {
  const r = await req(
    "/enterprise/time/timer/start",
    "POST",
    { projectId: project.id, description: "Research", hourlyRate: 1000 },
    staffCookie,
  );
  assert.equal(r.status, 201);
  assert.equal(
    (
      await req(
        "/enterprise/time/timer/start",
        "POST",
        { projectId: project.id, hourlyRate: 1000 },
        staffCookie,
      )
    ).status,
    409,
  );
  const stop = await req(
    "/enterprise/time/timer/stop",
    "POST",
    {},
    staffCookie,
  );
  assert.equal(stop.status, 201);
  assert.equal(stop.data.minutes, 1);
  assert.equal(
    (
      await req(
        "/enterprise/time/entries",
        "POST",
        {
          projectId: project.id,
          date: day,
          description: "Too much",
          minutes: 1440,
          hourlyRate: 10,
        },
        staffCookie,
      )
    ).status,
    400,
  );
  assert.equal(
    (await req("/enterprise/time", "GET", undefined, cb)).data.entries.length,
    0,
  );
});
test("accountants can request corrections and review checklists but cannot change operational records", async () => {
  const sale = (await put("invoices", invoice("enterprise-sale", 100))).data;
  assert.equal(
    (
      await put(
        "invoices",
        { ...sale, notes: "Unauthorized" },
        accountantCookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req(
        "/commerce/payments",
        "POST",
        {
          invoiceId: sale.id,
          amount: 5,
          date: day,
          method: "Cash",
          idempotencyKey: randomUUID(),
        },
        accountantCookie,
      )
    ).status,
    403,
  );
  const review = await req(
    "/enterprise/accountant/reviews",
    "POST",
    {
      table: "invoices",
      recordId: sale.id,
      reason: "Confirm the purchase reference",
    },
    accountantCookie,
  );
  assert.equal(review.status, 201);
  assert.equal(
    (
      await req(
        `/enterprise/accountant/reviews/${review.data.id}/resolve`,
        "POST",
        { resolution: "Checked" },
        accountantCookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req(
        `/enterprise/accountant/reviews/${review.data.id}/resolve`,
        "POST",
        { resolution: "Reference confirmed with customer" },
      )
    ).status,
    200,
  );
  const checklist = await req(
    "/enterprise/accountant/checklists",
    "POST",
    { month: day.slice(0, 7), branchId: "main" },
    accountantCookie,
  );
  assert.equal(checklist.status, 200);
  assert.equal(
    (
      await req(
        `/enterprise/accountant/checklists/${checklist.data.id}/items/${checklist.data.items[0].id}`,
        "POST",
        { done: true },
        accountantCookie,
      )
    ).data.items[0].done,
    true,
  );
});
test("ledger initialization produces balanced journals and later changes create adjustments once", async () => {
  await put("expenses", {
    id: "enterprise-expense",
    date: day,
    amount: 15,
    category: "Office",
    description: "Materials delivery",
  });
  assert.equal(
    (await req("/enterprise/ledger/initialize", "POST", {}, accountantCookie))
      .status,
    403,
  );
  assert.equal(
    (await req("/enterprise/ledger/initialize", "POST", {})).status,
    200,
  );
  let ledger = (await req("/enterprise/ledger")).data;
  assert.equal(ledger.trial.debits, ledger.trial.credits);
  assert.equal(
    ledger.trial.assets,
    Math.round(
      (ledger.trial.liabilities +
        ledger.trial.equity +
        ledger.trial.netProfit) *
        100,
    ) / 100,
  );
  const count = ledger.journals.length;
  await req("/jobs/run", "POST", {});
  assert.equal((await req("/enterprise/ledger")).data.journals.length, count);
  const current = (await req("/workspace")).data.data.invoices.find(
    (i: any) => i.id === "enterprise-sale",
  );
  const updated = invoice("enterprise-sale", 150, {
    amountPaid: current.amountPaid,
    status: current.status,
  });
  assert.equal((await put("invoices", updated)).status, 200);
  ledger = (await req("/enterprise/ledger")).data;
  assert.equal(
    ledger.journals.filter(
      (j: any) => j.sourceKey === "invoice:enterprise-sale",
    ).length,
    2,
  );
  assert.equal(ledger.trial.debits, ledger.trial.credits);
});
test("manual journals require existing accounts and balance; reversals append without deleting history", async () => {
  const bad = await req(
    "/enterprise/ledger/journals",
    "POST",
    {
      date: day,
      description: "Bad",
      branchId: "main",
      requestKey: randomUUID(),
      lines: [
        { account: "1000", debit: 20 },
        { account: "3000", credit: 19 },
      ],
    },
    accountantCookie,
  );
  assert.equal(bad.status, 400);
  const payload = {
    date: day,
    description: "Opening cash",
    branchId: "main",
    requestKey: randomUUID(),
    lines: [
      { account: "1000", debit: 5000 },
      { account: "3000", credit: 5000 },
    ],
  };
  const r = await req(
    "/enterprise/ledger/journals",
    "POST",
    payload,
    accountantCookie,
  );
  assert.equal(r.status, 201);
  assert.equal(
    (
      await req(
        "/enterprise/ledger/journals",
        "POST",
        payload,
        accountantCookie,
      )
    ).data.id,
    r.data.id,
  );
  const reverse = await req(
    `/enterprise/ledger/journals/${r.data.id}/reverse`,
    "POST",
    { date: day, reason: "Opening balance correction" },
    accountantCookie,
  );
  assert.equal(reverse.status, 201);
  assert.equal(
    (
      await req(
        `/enterprise/ledger/journals/${r.data.id}/reverse`,
        "POST",
        { date: day, reason: "Again" },
        accountantCookie,
      )
    ).status,
    409,
  );
  assert.equal(
    (await req("/enterprise/ledger")).data.trial.debits,
    (await req("/enterprise/ledger")).data.trial.credits,
  );
});
test("workflow rules require approval for discounted invoices and deduplicate follow-up tasks", async () => {
  assert.equal(
    (
      await req("/enterprise/automations", "POST", {
        name: "Discount review",
        branchId: "main",
        trigger: "invoice.discount",
        threshold: 10,
        action: "approval",
        assigneeId: a.id,
      })
    ).status,
    201,
  );
  const row = invoice("discount-sale", 80);
  row.items[0].discountPercent = 20;
  assert.equal((await put("invoices", row)).data.workflow, "draft");
  await req("/enterprise/automations", "POST", {
    name: "Due today follow-up",
    branchId: "main",
    trigger: "invoice.overdue",
    threshold: 0,
    action: "task",
    assigneeId: a.id,
  });
  await req("/jobs/run", "POST", {});
  const count = (await req("/enterprise/automations")).data.tasks.length;
  assert.ok(count >= 1);
  await req("/jobs/run", "POST", {});
  assert.equal((await req("/enterprise/automations")).data.tasks.length, count);
});
test("collection promises, disputes and tasks do not mutate invoice balances", async () => {
  const before = (await req("/workspace")).data.data.invoices.find(
    (i: any) => i.id === "enterprise-sale",
  );
  const promise = await req("/enterprise/collections/promises", "POST", {
    invoiceId: before.id,
    amount: 50,
    dueDate: day,
  });
  assert.equal(promise.status, 201);
  const dispute = await req("/enterprise/collections/disputes", "POST", {
    invoiceId: before.id,
    reason: "Delivery clarification",
  });
  assert.equal(dispute.status, 201);
  assert.equal(
    (
      await req(
        `/enterprise/collections/disputes/${dispute.data.id}/resolve`,
        "POST",
        { resolution: "Customer confirmed receipt" },
      )
    ).status,
    200,
  );
  const task = await req("/enterprise/collections/tasks", "POST", {
    invoiceId: before.id,
    description: "Call customer",
    dueDate: day,
    assigneeId: "enterprise-staff",
  });
  assert.equal(task.status, 201);
  assert.ok(
    (
      await req("/enterprise/tasks", "GET", undefined, staffCookie)
    ).data.tasks.some((t: any) => t.id === task.data.id),
  );
  assert.equal(
    (await req("/workspace")).data.data.invoices.find(
      (i: any) => i.id === before.id,
    ).amountPaid,
    before.amountPaid,
  );
  assert.equal(
    (
      await req(
        `/enterprise/tasks/${task.data.id}/complete`,
        "POST",
        {},
        staffCookie,
      )
    ).status,
    200,
  );
  await req("/commerce/payments", "POST", {
    invoiceId: before.id,
    amount: 50,
    date: day,
    method: "Cash",
    idempotencyKey: randomUUID(),
  });
  await req("/jobs/run", "POST", {});
  assert.equal(
    (await req("/enterprise/collections")).data.promises.find(
      (p: any) => p.id === promise.data.id,
    ).status,
    "kept",
  );
});
test("custom reports validate columns, export private snapshots and schedule once per day", async () => {
  assert.equal(
    (
      await req("/enterprise/reports", "POST", {
        name: "Unsafe",
        dataset: "sales",
        columns: ["DROP TABLE"],
      })
    ).status,
    400,
  );
  const r = await req(
    "/enterprise/reports",
    "POST",
    {
      name: "Sales detail",
      dataset: "sales",
      columns: ["date", "number", "total"],
      schedule: "daily",
      branchId: "*",
    },
    accountantCookie,
  );
  assert.equal(r.status, 201);
  const run = await req(
    `/enterprise/reports/${r.data.id}/run`,
    "POST",
    {},
    accountantCookie,
  );
  assert.equal(run.status, 201);
  assert.ok(run.data.rows.length > 0);
  const csv = await req(
    `/enterprise/reports/runs/${run.data.run.id}/download`,
    "GET",
    undefined,
    accountantCookie,
  );
  assert.equal(csv.status, 200);
  assert.ok(String(csv.data).includes("enterprise-sale"));
  assert.equal(
    (
      await req(
        `/enterprise/reports/runs/${run.data.run.id}/download`,
        "GET",
        undefined,
        cb,
      )
    ).status,
    404,
  );
  await req("/jobs/run", "POST", {});
  const count = (await req("/enterprise/reports")).data.runs.filter(
    (x: any) => x.reportId === r.data.id && x.bucket,
  ).length;
  await req("/jobs/run", "POST", {});
  assert.equal(
    (await req("/enterprise/reports")).data.runs.filter(
      (x: any) => x.reportId === r.data.id && x.bucket,
    ).length,
    count,
  );
  assert.equal(count, 1);
  assert.ok(
    reportCSV(["name"], [{ name: '=HYPERLINK("bad")' }]).includes(
      "'=HYPERLINK",
    ),
  );
});
test("branches use dedicated receiving warehouses and enforce financial scope without trusting request IDs", async () => {
  const r = await req("/enterprise/branches", "POST", {
    name: "North branch",
    code: "NORTH",
  });
  assert.equal(r.status, 201);
  branch = r.data;
  assert.ok(branch.warehouseId);
  await req("/enterprise/branches/memberships", "POST", {
    userId: branchUser.id,
    branchIds: [branch.id],
  });
  const login = await req(
    "/auth/login",
    "POST",
    { email: branchUser.email, password },
    "",
  );
  branchCookie = login.cookie;
  const state = (await req("/workspace", "GET", undefined, branchCookie)).data;
  assert.equal(state.user.branchRestricted, true);
  assert.equal(state.user.currentBranchId, branch.id);
  assert.ok(state.data.invoices.every((i: any) => i.branchId === branch.id));
  assert.equal(
    (
      await req(
        "/invoices/enterprise-sale/comment",
        "POST",
        { comment: "Cross branch" },
        branchCookie,
      )
    ).status,
    404,
  );
  assert.equal(
    (await put("invoices", invoice("branch-invoice", 25), branchCookie)).status,
    200,
  );
  const created = (
    await req("/workspace", "GET", undefined, branchCookie)
  ).data.data.invoices.find((i: any) => i.id === "branch-invoice");
  assert.equal(created.branchId, branch.id);
  assert.ok(created.invoiceNo.includes("/NORTH/"));
  assert.equal(
    (
      await req(
        "/enterprise/branches/select",
        "POST",
        { branchId: "main" },
        branchCookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req(
        "/enterprise/branches/select",
        "POST",
        { branchId: "*" },
        branchCookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (await req("/gst/bootstrap", "GET", undefined, branchCookie)).status,
    403,
  );
  assert.equal(
    (
      await req(
        "/enterprise/reports",
        "POST",
        {
          name: "Cross branches",
          dataset: "sales",
          columns: ["number"],
          branchId: "*",
        },
        branchCookie,
      )
    ).status,
    403,
  );
  assert.equal(
    (await req("/enterprise/suppliers", "GET", undefined, branchCookie)).data
      .bills.length,
    0,
  );
  assert.ok(
    (await req("/enterprise/branches")).data.summary.some(
      (s: any) => s.branchId === branch.id && s.sales === 25,
    ),
  );
});
test("branch stock checks cannot consume main warehouse inventory", async () => {
  const row = invoice("branch-stock", 100);
  row.items[0].productId = product.id;
  row.items[0].productName = product.productName;
  row.items[0].hsnSac = product.hsnSac;
  assert.equal((await put("invoices", row, branchCookie)).status, 409);
  assert.equal(
    (await req("/enterprise/replenishment", "GET", undefined, branchCookie))
      .status,
    403,
  );
});
test("foreign credits and refunds retain carrying values, are capped and balance the ledger", async () => {
  const draft = (
    await put(
      "invoices",
      invoice("fx-correction-invoice", 8300, { offlineDraft: true }),
    )
  ).data;
  await req("/invoices/" + draft.id + "/workflow", "POST", {
    action: "submit",
  });
  await req("/invoices/" + draft.id + "/workflow", "POST", {
    action: "return",
    comment: "Set billing currency",
  });
  fx = (
    await req("/premium/currencies/" + draft.id, "POST", {
      currency: "USD",
      exchangeRate: 83,
    })
  ).data;
  assert.ok(fx.fx);
  await req("/invoices/" + draft.id + "/workflow", "POST", {
    action: "submit",
  });
  await req("/invoices/" + draft.id + "/workflow", "POST", {
    action: "approve",
  });
  assert.equal(
    (
      await req("/premium/currencies/" + draft.id + "/settlements", "POST", {
        amount: 100,
        exchangeRate: 84,
        date: day,
        reference: "FX-COLLECT",
        requestKey: randomUUID(),
      })
    ).status,
    201,
  );
  const noteBody = {
      invoiceId: draft.id,
      amount: 20,
      date: day,
      reason: "Scope reduced",
      requestKey: randomUUID(),
    },
    note = await req(
      "/enterprise/currency-corrections/notes",
      "POST",
      noteBody,
    );
  assert.equal(note.status, 201);
  assert.equal(note.data.carryingAmount, 1660);
  assert.equal(
    (await req("/enterprise/currency-corrections/notes", "POST", noteBody)).data
      .id,
    note.data.id,
  );
  assert.equal(
    (
      await req("/enterprise/currency-corrections/refunds", "POST", {
        invoiceId: draft.id,
        amount: 21,
        exchangeRate: 85,
        date: day,
        reference: "TOO-MUCH",
        confirmed: true,
        requestKey: randomUUID(),
      })
    ).status,
    400,
  );
  const refund = await req("/enterprise/currency-corrections/refunds", "POST", {
    invoiceId: draft.id,
    amount: 20,
    exchangeRate: 85,
    date: day,
    reference: "FX-REFUND",
    confirmed: true,
    requestKey: randomUUID(),
  });
  assert.equal(refund.status, 201);
  assert.equal(refund.data.receivedINR, 1700);
  assert.equal(refund.data.exchangeDifference, -40);
  const trial = (await req("/enterprise/ledger")).data.trial;
  assert.equal(trial.debits, trial.credits);
});
test("closed periods protect new purchasing, time, payment and journal postings", async () => {
  const lock = (
    await req("/premium/periods", "POST", {
      startDate: day,
      endDate: day,
      reason: "Enterprise close",
    })
  ).data;
  assert.equal(
    (
      await req("/enterprise/purchasing/orders", "POST", {
        supplierId: supplier.id,
        branchId: "main",
        date: day,
        expectedDate: day,
        items: [{ productId: product.id, quantity: 1, rate: 100, gstRate: 18 }],
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await req(
        "/enterprise/time/entries",
        "POST",
        {
          projectId: project.id,
          date: day,
          description: "Locked",
          minutes: 20,
          hourlyRate: 10,
        },
        staffCookie,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await req("/enterprise/ledger/journals", "POST", {
        date: day,
        branchId: "main",
        description: "Locked",
        requestKey: randomUUID(),
        lines: [
          { account: "1000", debit: 1 },
          { account: "3000", credit: 1 },
        ],
      })
    ).status,
    409,
  );
  await req("/premium/periods/" + lock.id + "/reopen", "POST", {
    reason: "Continue authentication fixture",
  });
});

const keyPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" }),
  credentialId = randomBytes(32),
  b64 = (v: Uint8Array) => Buffer.from(v).toString("base64url");
let passkey: any;
function deviceResponse(
  challenge: string,
  type: "register" | "login",
  counter = 0,
  flags?: number,
  origin = root,
) {
  const client = Buffer.from(
    JSON.stringify({
      type: type === "register" ? "webauthn.create" : "webauthn.get",
      challenge,
      origin,
      crossOrigin: false,
    }),
  );
  const rpHash = createHash("sha256").update("127.0.0.1").digest(),
    count = Buffer.alloc(4);
  count.writeUInt32BE(counter);
  const jwk = keyPair.publicKey.export({ format: "jwk" }),
    cose = encodeCBOR(
      new Map<any, any>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, new Uint8Array(Buffer.from(jwk.x!, "base64url"))],
        [-3, new Uint8Array(Buffer.from(jwk.y!, "base64url"))],
      ]),
    );
  let auth = Buffer.concat([
    rpHash,
    Buffer.from([flags ?? (type === "register" ? 0x45 : 0x05)]),
    count,
  ]);
  if (type === "register") {
    const length = Buffer.alloc(2);
    length.writeUInt16BE(credentialId.length);
    auth = Buffer.concat([
      auth,
      Buffer.alloc(16),
      length,
      credentialId,
      Buffer.from(cose),
    ]);
    return {
      id: b64(credentialId),
      rawId: b64(credentialId),
      type: "public-key",
      response: {
        clientDataJSON: b64(client),
        attestationObject: b64(
          encodeCBOR(
            new Map<any, any>([
              ["fmt", "none"],
              ["attStmt", new Map()],
              ["authData", new Uint8Array(auth)],
            ]),
          ),
        ),
        transports: ["internal"],
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }
  return {
    id: b64(credentialId),
    rawId: b64(credentialId),
    type: "public-key",
    response: {
      clientDataJSON: b64(client),
      authenticatorData: b64(auth),
      signature: b64(
        sign(
          "sha256",
          Buffer.concat([auth, createHash("sha256").update(client).digest()]),
          keyPair.privateKey,
        ),
      ),
      userHandle: null,
    },
    clientExtensionResults: {},
    authenticatorAttachment: "platform",
  };
}
test("passkey enrollment verifies a real signature structure and consumes its registration challenge", async () => {
  const options = await req("/auth/passkeys/register/options", "POST", {
    password,
    name: "Synthetic test authenticator",
  });
  assert.equal(options.status, 200);
  const cookie = ca + "; " + options.cookie,
    response = deviceResponse(options.data.challenge, "register"),
    verified = await req(
      "/auth/passkeys/register/verify",
      "POST",
      { response },
      cookie,
    );
  assert.equal(verified.status, 201);
  passkey = verified.data;
  assert.equal(
    (await req("/auth/passkeys/register/verify", "POST", { response }, cookie))
      .status,
    401,
  );
  const keys = (await req("/auth/passkeys")).data.passkeys;
  assert.equal(keys.find((k: any) => k.id === passkey.id).publicKey, undefined);
});
test("passkey sign-in checks signature, origin, user verification and monotonic counter", async () => {
  const start = await req("/auth/passkeys/login/options", "POST", {}, ""),
    response = deviceResponse(start.data.challenge, "login", 1);
  const login = await req(
    "/auth/passkeys/login/verify",
    "POST",
    { response },
    start.cookie,
  );
  assert.equal(login.status, 200);
  assert.equal(login.data.user.id, a.id);
  assert.ok(login.cookie);
  assert.equal(
    (
      await req(
        "/auth/passkeys/login/verify",
        "POST",
        { response },
        start.cookie,
      )
    ).status,
    401,
  );
  const cloned = await req("/auth/passkeys/login/options", "POST", {}, "");
  assert.equal(
    (
      await req(
        "/auth/passkeys/login/verify",
        "POST",
        { response: deviceResponse(cloned.data.challenge, "login", 1) },
        cloned.cookie,
      )
    ).status,
    401,
  );
  const noUV = await req("/auth/passkeys/login/options", "POST", {}, "");
  assert.equal(
    (
      await req(
        "/auth/passkeys/login/verify",
        "POST",
        { response: deviceResponse(noUV.data.challenge, "login", 2, 0x01) },
        noUV.cookie,
      )
    ).status,
    401,
  );
  const wrongOrigin = await req("/auth/passkeys/login/options", "POST", {}, "");
  assert.equal(
    (
      await req(
        "/auth/passkeys/login/verify",
        "POST",
        {
          response: deviceResponse(
            wrongOrigin.data.challenge,
            "login",
            2,
            0x05,
            "https://attacker.example",
          ),
        },
        wrongOrigin.cookie,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await req("/auth/passkeys/" + passkey.id + "/revoke", "POST", {
        password,
      })
    ).status,
    200,
  );
});
test("unconfigured company sign-in cannot create sessions or accept forged callbacks", async () => {
  assert.equal(
    (await req("/auth/sso/status", "GET", undefined, "")).data.configured,
    false,
  );
  assert.equal((await req("/auth/sso/start", "POST", {}, "")).status, 503);
  assert.equal(
    (await req("/auth/sso/callback?state=forged", "GET", undefined, "")).status,
    401,
  );
  assert.equal(
    (await req("/auth/sso/complete", "POST", { code: "000000" }, "")).status,
    401,
  );
});
test("SCIM provisioning requires a bound token, validates roles and protects administrators", async () => {
  process.env.INVOZIO_SCIM_TOKEN =
    "test-provisioning-token-" + randomBytes(20).toString("hex");
  process.env.INVOZIO_SCIM_ORG_ID = a.assignedOrgId;
  const headers = {
    Authorization: "Bearer " + process.env.INVOZIO_SCIM_TOKEN,
    "Content-Type": "application/scim+json",
  };
  assert.equal((await req("/scim/v2/Users", "GET", undefined, "")).status, 401);
  assert.equal(
    (
      await req(
        "/scim/v2/Users",
        "POST",
        {
          userName: "scim-admin@example.test",
          displayName: "No escalation",
          roles: [{ value: "org_admin" }],
        },
        "",
        headers,
      )
    ).status,
    400,
  );
  const provision = await req(
    "/scim/v2/Users",
    "POST",
    {
      userName: "scim-user@example.test",
      displayName: "Provisioned accountant",
      roles: [{ value: "accountant" }],
      active: true,
    },
    "",
    headers,
  );
  assert.equal(provision.status, 201);
  assert.equal(provision.data.roles[0].value, "accountant");
  const userId = provision.data.id;
  assert.equal(
    (await req("/scim/v2/Users/" + a.id, "DELETE", undefined, "", headers))
      .status,
    403,
  );
  assert.equal(
    (await req("/scim/v2/Users/" + b.id, "GET", undefined, "", headers)).status,
    404,
  );
  const patch = await req(
    "/scim/v2/Users/" + userId,
    "PATCH",
    { Operations: [{ op: "replace", path: "active", value: false }] },
    "",
    headers,
  );
  assert.equal(patch.status, 200);
  assert.equal(patch.data.active, false);
  const filtered = await req(
    "/scim/v2/Users?filter=" +
      encodeURIComponent('userName eq "scim-user@example.test"'),
    "GET",
    undefined,
    "",
    headers,
  );
  assert.equal(filtered.data.totalResults, 1);
  assert.equal(JSON.stringify(filtered.data).includes("passwordHash"), false);
  delete process.env.INVOZIO_SCIM_TOKEN;
  delete process.env.INVOZIO_SCIM_ORG_ID;
});
