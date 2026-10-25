import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { mkdtempSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  approvalStep,
  cashForecast,
  foreignSnapshot,
  settlementAmounts,
  openPeriod,
  validDate,
} from "../shared/premium";
import { base32, totp, totpCounter, twoFactorVault } from "../api/twoFactor";
import { safeWebhookURL, publicAddress, premiumService } from "../api/premium";
import { renderInvoiceDocument } from "../src/utils/invoiceDocument";
import { WorkspaceStorage } from "../api/storage";
import {
  createRecoveryBundle,
  restoreRecoveryBundle,
  verifyRecoveryBundle,
} from "../api/recovery";
process.env.INVOZIO_DATA_DIR = mkdtempSync(
  path.join(process.cwd(), "test-results-premium-"),
);
process.env.NODE_ENV = "test";
process.env.INVOZIO_STORAGE = "sqlite";
process.env.INVOZIO_ENFORCE_BILLING = "false";
for (const k of [
  "INVOZIO_ENCRYPTION_KEY",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "APP_URL",
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
])
  delete process.env[k];
const { workspaceRouter, workspaceStorage, runWorkspaceJobs } =
  await import("../api/workspace");
const app = express();
app.use("/api", workspaceRouter);
let server: any,
  base: string,
  a: any,
  b: any,
  ca = "",
  cb = "",
  manager1 = "",
  manager2 = "",
  project: any,
  milestone: any,
  draft: any,
  access: any,
  fx: any,
  key: any,
  secret = "",
  recovery: string[] = [],
  mfaCookie = "";
const day = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kolkata",
  }),
  password = "test-premium-password-123";
before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  workspaceStorage.close();
});
test('webhook outbox records invoice, payment and stock changes without duplicating unchanged state',async()=>{
  const db:any={organisations:[{id:'org',isActive:true}],users:[],invoices:[],products:[],stock_adjustments:[],credit_notes:[],payment_entries:[],recurring:[],expenses:[]};
  let clock=new Date().toISOString(),service:any;
  const delivered:any[]=[];
  const context:any={db,id:randomUUID,now:()=>clock,persist:()=>service?.captureChanges(),fail:failure,manager:()=>true,audit:()=>{},invoiceOf:()=>null,event:()=>{},dataDir:process.env.INVOZIO_DATA_DIR,passwordMatches:()=>true,cookie:()=>undefined,createDraft:()=>({}),paymentLink:async()=>({}),webhookDelivery:async(_url:string,body:string,secret:string,eventId:string)=>{delivered.push({body:JSON.parse(body),secret,eventId});return delivered.length===1?503:204;}};
  db.billing_accounts=[];db.billing_periods=[];service=premiumService(context);db.api_endpoints.push({id:'endpoint',orgId:'org',url:'https://example.com/hook',secret:service.vault.seal('test-hook-secret')});
  db.invoices.push({id:'invoice',orgId:'org',invoiceNo:'HOOK-1',grandTotal:100,subtotal:100,amountPaid:0,status:'Pending',workflow:'approved',items:[]});
  db.products.push({id:'product',orgId:'org',productName:'Fixture',trackStock:true,openingStock:10});
  service.captureChanges();assert.equal(db.api_events.length,2);assert.equal(db.api_deliveries.length,2);service.captureChanges();assert.equal(db.api_deliveries.length,2);
  await service.runWebhooks();assert.equal(db.api_deliveries[0].status,'pending');assert.equal(db.api_deliveries[1].status,'delivered');assert.equal(delivered[0].body.id,delivered[0].eventId);assert.equal(delivered[0].secret,'test-hook-secret');
  clock=new Date(Date.now()+3600000).toISOString();await service.runWebhooks();assert.equal(db.api_deliveries[0].status,'delivered');assert.equal(delivered[0].eventId,delivered[2].eventId);
  db.invoices[0].amountPaid=10;db.invoices[0].status='Partially Paid';db.stock_adjustments.push({id:'adjustment',orgId:'org',productId:'product',quantity:5,date:day});service.captureChanges();assert.ok(db.api_events.some((e:any)=>e.type==='payment.recorded'));assert.equal(db.api_events.filter((e:any)=>e.type==='stock.changed').length,2);
});
test('webhook retries stop after five failures and revoked endpoints never receive pending events',async()=>{
  const db:any={organisations:[{id:'org',isActive:true}],users:[],invoices:[],products:[],stock_adjustments:[],credit_notes:[]};let service:any,calls=0;
  const context:any={db,id:randomUUID,now:()=>new Date(Date.now()+86400000).toISOString(),persist:()=>{},fail:failure,manager:()=>true,audit:()=>{},invoiceOf:()=>null,event:()=>{},dataDir:process.env.INVOZIO_DATA_DIR,passwordMatches:()=>true,cookie:()=>undefined,createDraft:()=>({}),paymentLink:async()=>({}),webhookDelivery:async()=>{calls++;return 500;}};
  db.billing_accounts=[];db.billing_periods=[];service=premiumService(context);db.api_endpoints.push({id:'endpoint',orgId:'org',url:'https://example.com/hook',secret:service.vault.seal('test-hook-secret')});db.api_events.push({id:'event',orgId:'org',type:'connection.test',data:{}});db.api_deliveries.push({id:'delivery',orgId:'org',endpointId:'endpoint',eventId:'event',status:'pending',attempts:0,nextAttemptAt:'2000-01-01'});
  for(let n=0;n<7;n++)await service.runWebhooks();assert.equal(calls,5);assert.equal(db.api_deliveries[0].status,'failed');db.api_endpoints[0].revokedAt=day;db.api_deliveries.push({id:'cancelled',orgId:'org',endpointId:'endpoint',eventId:'event',status:'pending',attempts:0,nextAttemptAt:'2000-01-01'});await service.runWebhooks();assert.equal(calls,5);assert.equal(db.api_deliveries[1].status,'cancelled');
});
async function req(
  url: string,
  method = "GET",
  body?: any,
  cookie = ca,
  headers: any = {},
) {
  const r = await fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie, ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: r.status,
    data: await r.json(),
    cookie: r.headers.get("set-cookie")?.split(";")[0] || "",
  };
}
const put = (table: string, row: any, cookie = ca) =>
  req(`/data/${table}/${row.id}`, "PUT", row, cookie);
const failure = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

test("authenticator follows RFC 6238 SHA1 vectors and prevents reusing a time step", () => {
  const s = base32(Buffer.from("12345678901234567890"));
  assert.equal(s, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  assert.equal(totp(s, 59000), "287082");
  assert.equal(totpCounter(s, "287082", -1, 59000), 1);
  assert.equal(totpCounter(s, "287082", 1, 59000), null);
  assert.equal(totpCounter(s, "abcdef", -1, 59000), null);
});
test("private secrets are encrypted, reject tampering, and production needs an explicit key", () => {
  const vault = twoFactorVault(process.env.INVOZIO_DATA_DIR!);
  const encrypted = vault.seal("a-test-secret");
  assert.equal(vault.open(encrypted), "a-test-secret");
  assert.ok(!encrypted.includes("a-test-secret"));
  assert.throws(() => vault.open(encrypted.slice(0, -2) + "00"));
  process.env.NODE_ENV = "production";
  assert.throws(() => vault.seal("test"), /INVOZIO_ENCRYPTION_KEY/);
  process.env.NODE_ENV = "test";
});
test("date and FX rules reject invalid values and preserve paise at final settlement", () => {
  assert.equal(validDate("2026-02-30"), false);
  const invoice: any = { grandTotal: 100, amountPaid: 0, status: "Pending" };
  assert.throws(() => foreignSnapshot(invoice, "USD", 0));
  invoice.fx = foreignSnapshot(invoice, "USD", 3);
  assert.equal(invoice.fx.foreignTotal, 33.33);
  assert.equal(settlementAmounts(invoice, 33.33, 4, 0).carryingAmount, 100);
  assert.equal(
    settlementAmounts(invoice, 33.33, 4, 0).exchangeDifference,
    33.32,
  );
  assert.throws(() => settlementAmounts(invoice, 34, 4, 0));
});
test("webhook endpoints reject private literal targets and unsafe URLs", () => {
  for (const url of [
    "http://example.com/hook",
    "https://127.0.0.1/hook",
    "https://[::1]/hook",
    "https://a:b@example.com",
    "https://example.com:444/hook",
    "https://internal.local/hook",
  ])
    assert.throws(() => safeWebhookURL(url));
  assert.equal(
    safeWebhookURL("https://example.com/webhook").hostname,
    "example.com",
  );
  for (const ip of [
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.2",
    "169.254.169.254",
    "192.168.0.1",
    "::1",
    "fc00::1",
    "::ffff:127.0.0.1",
    "2001:db8::1",
  ])
    assert.equal(publicAddress(ip), false, ip);
  assert.equal(publicAddress("8.8.8.8"), true);
});
test("creates isolated real workspaces and role fixtures", async () => {
  const first = await req(
    "/auth/signup",
    "POST",
    {
      name: "Owner",
      businessName: "Premium A",
      email: "premium-a@example.test",
      password,
    },
    "",
  );
  assert.equal(first.status, 201);
  a = first.data.user;
  ca = first.cookie;
  const second = await req(
    "/auth/signup",
    "POST",
    {
      name: "Other owner",
      businessName: "Premium B",
      email: "premium-b@example.test",
      password,
    },
    "",
  );
  b = second.data.user;
  cb = second.cookie;
  assert.equal(
    (
      await put("customers", {
        id: "client-a",
        customerName: "Client A",
        email: "client-a@example.test",
      })
    ).status,
    200,
  );
  await put("customers", { id: "client-b", customerName: "Client B" }, cb);
  for (const n of [1, 2]) {
    assert.equal(
      (
        await put("users", {
          id: "manager-" + n,
          name: "Reviewer " + n,
          email: `reviewer-${n}@example.test`,
          password,
          role: "manager",
          isActive: true,
        })
      ).status,
      200,
    );
    const r = await req(
      "/auth/login",
      "POST",
      { email: `reviewer-${n}@example.test`, password },
      "",
    );
    if (n === 1) manager1 = r.cookie;
    else manager2 = r.cookie;
  }
});
test("projects validate ownership and create real milestone invoice drafts idempotently", async () => {
  assert.equal(
    (
      await req("/premium/projects", "POST", {
        name: "Bad",
        customerId: "client-b",
        budget: 100,
      })
    ).status,
    404,
  );
  const p = await req("/premium/projects", "POST", {
    name: "Design engagement",
    customerId: "client-a",
    budget: 100000,
  });
  assert.equal(p.status, 201);
  project = p.data;
  assert.equal(
    (
      await req(
        `/premium/projects/${project.id}/milestones`,
        "POST",
        { label: "Cross tenant", amount: 10, dueDate: day },
        cb,
      )
    ).status,
    404,
  );
  milestone = (
    await req(`/premium/projects/${project.id}/milestones`, "POST", {
      label: "Deposit",
      amount: 10000,
      gstRate: 18,
      dueDate: day,
      kind: "advance",
    })
  ).data;
  const invoice = await req(
    `/premium/milestones/${milestone.id}/invoice`,
    "POST",
    {},
  );
  assert.equal(invoice.status, 201);
  draft = invoice.data;
  assert.equal(draft.workflow, "draft");
  assert.equal(draft.projectId, project.id);
  assert.equal(draft.grandTotal, 11800);
  assert.equal(
    (await req(`/premium/milestones/${milestone.id}/invoice`, "POST", {})).data
      .id,
    draft.id,
  );
});
test("project costs appear once in Expenses and billable cost invoicing is idempotent", async () => {
  const c = await req(`/premium/projects/${project.id}/costs`, "POST", {
    label: "Travel",
    date: day,
    amount: 500,
    billable: true,
  });
  assert.equal(c.status, 201);
  const state = (await req("/workspace")).data.data;
  assert.equal(
    state.expenses.filter((e: any) => e.id === c.data.expenseId).length,
    1,
  );
  const invoice = await req(`/premium/costs/${c.data.id}/invoice`, "POST", {});
  assert.equal(invoice.status, 201);
  assert.equal(
    (await req(`/premium/costs/${c.data.id}/invoice`, "POST", {})).data.id,
    invoice.data.id,
  );
  assert.equal(
    (await req(`/data/expenses/${c.data.expenseId}`, "DELETE")).status,
    409,
  );
  assert.equal(
    (await put("expenses", { id: c.data.expenseId, amount: 600 })).status,
    409,
  );
});
test("monthly retainer billing creates one recurring draft schedule", async () => {
  const m = (
    await req(`/premium/projects/${project.id}/milestones`, "POST", {
      label: "Monthly service",
      amount: 2000,
      gstRate: 0,
      dueDate: day,
      kind: "retainer",
    })
  ).data;
  const i = await req(`/premium/milestones/${m.id}/invoice`, "POST", {});
  assert.equal(i.status, 201);
  await req(`/premium/milestones/${m.id}/invoice`, "POST", {});
  const rows = (await req("/workspace")).data.data.recurring.filter(
    (r: any) => r.invoiceId === i.data.id,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].projectId, project.id);
  assert.equal(rows[0].requireApproval, true);
});
test("advanced approval rules prevent self approval and require distinct reviewers", async () => {
  const rule = await req("/premium/approvals", "POST", {
    name: "High value",
    threshold: 10000,
    approverCount: 2,
    preventSelfApproval: true,
  });
  assert.equal(rule.status, 201);
  assert.equal(
    (
      await req(
        "/premium/approvals",
        "POST",
        { name: "Unauthorized", threshold: 0, approverCount: 1 },
        manager1,
      )
    ).status,
    403,
  );
  assert.equal(
    (await req(`/invoices/${draft.id}/workflow`, "POST", { action: "submit" }))
      .data.workflow,
    "review",
  );
  assert.equal(
    (await req(`/invoices/${draft.id}/workflow`, "POST", { action: "approve" }))
      .status,
    403,
  );
  const first = await req(
    `/invoices/${draft.id}/workflow`,
    "POST",
    { action: "approve" },
    manager1,
  );
  assert.equal(first.data.workflow, "review");
  assert.equal(
    (
      await req(
        `/invoices/${draft.id}/workflow`,
        "POST",
        { action: "approve" },
        manager1,
      )
    ).status,
    409,
  );
  const second = await req(
    `/invoices/${draft.id}/workflow`,
    "POST",
    { action: "approve" },
    manager2,
  );
  assert.equal(second.data.workflow, "approved");
  draft = second.data;
});
test("editing an approved revision clears votes and requires a new review", async () => {
  const edited = await put("invoices", { ...draft, notes: "Revised terms" });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.workflow, "draft");
  assert.deepEqual(edited.data.approvalVotes, []);
  await req(`/invoices/${draft.id}/workflow`, "POST", { action: "submit" });
  assert.equal(
    (
      await req(
        `/invoices/${draft.id}/workflow`,
        "POST",
        { action: "return" },
        manager1,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await req(
        `/invoices/${draft.id}/workflow`,
        "POST",
        { action: "return", comment: "Please clarify the scope" },
        manager1,
      )
    ).data.workflow,
    "draft",
  );
  await req(`/invoices/${draft.id}/workflow`, "POST", { action: "submit" });
  await req(
    `/invoices/${draft.id}/workflow`,
    "POST",
    { action: "approve" },
    manager1,
  );
  draft = (
    await req(
      `/invoices/${draft.id}/workflow`,
      "POST",
      { action: "approve" },
      manager2,
    )
  ).data;
});
test("customer-wide access excludes drafts, other customers, costs and staff identities", async () => {
  access = (await req("/premium/customers/client-a/link", "POST", {})).data;
  const token = access.path.split("=")[1],
    r = await req("/client/" + token, "GET", undefined, "");
  assert.equal(r.status, 200);
  assert.ok(r.data.invoices.some((i: any) => i.id === draft.id));
  assert.ok(
    r.data.invoices.every(
      (i: any) => i.workflow === "approved" || i.workflow === "sent",
    ),
  );
  assert.equal(r.data.invoices[0].createdBy, undefined);
  assert.equal(r.data.invoices[0].items[0].unitCost, undefined);
  assert.equal(r.data.projects, undefined);
  assert.equal(r.data.customer.customerName, "Client A");
  assert.equal(
    (await req("/premium/customers/client-b/link", "POST", {})).status,
    404,
  );
  assert.equal(
    (
      await req(
        "/client/" + token + "/queries",
        "POST",
        { message: "Please confirm the scope", invoiceId: draft.id },
        "",
      )
    ).status,
    201,
  );
  assert.equal(
    (
      await req(
        "/client/" + token + "/queries",
        "POST",
        { message: "No", invoiceId: "other" },
        "",
      )
    ).status,
    404,
  );
});
test("customer questions accept replies and access revocation is immediate", async () => {
  const q = (await req("/premium/customers")).data.queries[0];
  assert.equal(
    (
      await req(`/premium/queries/${q.id}/reply`, "POST", {
        reply: "Scope confirmed.",
      })
    ).status,
    200,
  );
  const token = access.path.split("=")[1];
  assert.equal(
    (await req("/client/" + token, "GET", undefined, "")).data.queries[0].reply,
    "Scope confirmed.",
  );
  assert.equal(
    (await req(`/premium/customer-access/${access.id}/revoke`, "POST", {}))
      .status,
    200,
  );
  assert.equal(
    (await req("/client/" + token, "GET", undefined, "")).status,
    401,
  );
});
test("cash forecast applies collection assumptions and planned amounts without re-counting expenses", async () => {
  assert.equal(
    (
      await req("/premium/forecast/settings", "POST", {
        openingBalance: 20000,
        delayDays: 10,
        collectionPercent: 50,
      })
    ).status,
    200,
  );
  const item = await req("/premium/forecast/items", "POST", {
    label: "Rent",
    date: day,
    kind: "outflow",
    amount: 3000,
  });
  assert.equal(item.status, 201);
  const r = await req("/premium/forecast");
  assert.equal(r.status, 200);
  assert.equal(r.data.periods[0].inflow, 5900);
  assert.equal(r.data.periods[0].outflow, 3000);
  assert.equal(r.data.periods[0].closingBalance, 22900);
  assert.equal(
    (
      await req(
        `/premium/forecast/items/${item.data.id}`,
        "DELETE",
        undefined,
        cb,
      )
    ).status,
    404,
  );
  assert.equal(
    (await req(`/premium/forecast/items/${item.data.id}`, "DELETE")).status,
    200,
  );
});
test("closed periods block document changes, receipt dates, expenses and milestone invoicing", async () => {
  const lock = await req("/premium/periods", "POST", {
    startDate: day,
    endDate: day,
    reason: "Monthly close",
  });
  assert.equal(lock.status, 201);
  assert.equal(
    (await put("invoices", { ...draft, notes: "Change closed record" })).status,
    409,
  );
  assert.equal(
    (await put("expenses", { id: "closed-expense", date: day, amount: 20 }))
      .status,
    409,
  );
  assert.equal(
    (
      await req("/commerce/payments", "POST", {
        invoiceId: draft.id,
        amount: 100,
        date: day,
        method: "Cash",
        idempotencyKey: randomUUID(),
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await req(`/premium/projects/${project.id}/costs`, "POST", {
        label: "Closed cost",
        date: day,
        amount: 10,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await req(
        `/premium/periods/${lock.data.id}/reopen`,
        "POST",
        { reason: "No" },
        manager1,
      )
    ).status,
    403,
  );
  assert.equal(
    (await req(`/premium/periods/${lock.data.id}/reopen`, "POST", {})).status,
    400,
  );
  assert.equal(
    (
      await req(`/premium/periods/${lock.data.id}/reopen`, "POST", {
        reason: "Correcting review",
      })
    ).status,
    200,
  );
});
test("closed period enforcement catches scheduled invoices rather than advancing past the lock", async () => {
  const schedule = await req("/recurring", "POST", {
    invoiceId: draft.id,
    intervalMonths: 1,
    nextDate: day,
    requireApproval: true,
  });
  assert.equal(schedule.status, 409); // Project billing owns its recurring schedules.
  const state = (await req("/workspace")).data.data;
  const source = {
    ...draft,
    id: randomUUID(),
    invoiceNo: "PLAIN-RECUR",
    projectId: null,
    notes: "",
    amountPaid: 0,
  };
  assert.equal((await put("invoices", source)).status, 200);
  const s = (
    await req("/recurring", "POST", {
      invoiceId: source.id,
      intervalMonths: 1,
      nextDate: day,
      requireApproval: true,
    })
  ).data;
  const lock = (
    await req("/premium/periods", "POST", {
      startDate: day,
      endDate: day,
      reason: "Close for schedule check",
    })
  ).data;
  await runWorkspaceJobs();
  const after = (await req("/workspace")).data.data;
  assert.equal(after.recurring.find((r: any) => r.id === s.id).nextDate, day);
  assert.ok(after.recurring.find((r: any) => r.id === s.id).lastError);
  assert.equal(
    after.invoices.filter((i: any) => i.recurringSourceId === s.id).length,
    0,
  );
  await req(`/premium/periods/${lock.id}/reopen`, "POST", {
    reason: "Resume schedule",
  });
  await req(`/recurring/${s.id}`, "PATCH", { active: false });
});
test("foreign-currency invoices fix a rate, print currency amounts and reject ordinary settlement paths", async () => {
  const m = (
    await req(`/premium/projects/${project.id}/milestones`, "POST", {
      label: "Overseas",
      amount: 8300,
      gstRate: 0,
      dueDate: day,
      kind: "milestone",
    })
  ).data;
  const i = (await req(`/premium/milestones/${m.id}/invoice`, "POST", {})).data;
  const f = await req(`/premium/currencies/${i.id}`, "POST", {
    currency: "USD",
    exchangeRate: 83,
  });
  assert.equal(f.status, 200);
  fx = f.data;
  assert.equal(fx.fx.foreignTotal, 100);
  assert.equal(
    (await put("invoices", { ...fx, grandTotal: 9000 })).status,
    409,
  );
  await req(`/invoices/${fx.id}/workflow`, "POST", { action: "submit" });
  fx = (await req(`/invoices/${fx.id}/workflow`, "POST", { action: "approve" }))
    .data;
  const html = renderInvoiceDocument(fx, {
    businessName: "Premium A",
    email: "owner@example.test",
  } as any);
  assert.ok(html.includes("Total USD"));
  assert.ok(html.includes("100.00"));
  assert.ok(html.includes("Outstanding USD"));
  assert.equal(
    (
      await req("/commerce/payments", "POST", {
        invoiceId: fx.id,
        date: day,
        amount: 100,
        method: "Cash",
        idempotencyKey: randomUUID(),
      })
    ).status,
    409,
  );
  assert.equal(
    (await req(`/invoices/${fx.id}/payment-link`, "POST", {})).status,
    409,
  );
});
test("FX partial settlements preserve the carrying amount, recognize differences and retry safely", async () => {
  const payload = {
      amount: 40,
      exchangeRate: 84,
      date: day,
      reference: "BANK-FOREIGN-1",
      requestKey: randomUUID(),
    },
    first = await req(
      `/premium/currencies/${fx.id}/settlements`,
      "POST",
      payload,
    );
  assert.equal(first.status, 201);
  assert.equal(first.data.carryingAmount, 3320);
  assert.equal(first.data.receivedINR, 3360);
  assert.equal(first.data.exchangeDifference, 40);
  assert.equal(
    (await req(`/premium/currencies/${fx.id}/settlements`, "POST", payload))
      .data.id,
    first.data.id,
  );
  assert.equal(
    (
      await req(`/premium/currencies/${fx.id}/settlements`, "POST", {
        ...payload,
        amount: 50,
      })
    ).status,
    409,
  );
  const second = await req(`/premium/currencies/${fx.id}/settlements`, "POST", {
    amount: 60,
    exchangeRate: 82,
    date: day,
    reference: "BANK-FOREIGN-2",
    requestKey: randomUUID(),
  });
  assert.equal(second.data.exchangeDifference, -60);
  const result = (await req("/workspace")).data.data.invoices.find(
    (i: any) => i.id === fx.id,
  );
  assert.equal(result.status, "Paid");
  assert.equal(result.amountPaid, 8300);
});
test("scoped API keys enforce bearer isolation, permissions and draft-only idempotent creation", async () => {
  key = (
    await req("/premium/developer/keys", "POST", {
      name: "Invoice reader",
      scopes: ["invoices:read"],
    })
  ).data;
  assert.ok(key.token.startsWith("ivz_"));
  assert.equal(key.tokenHash, undefined);
  assert.equal((await req("/v1/invoices", "GET", undefined, ca)).status, 401);
  const headers = { Authorization: "Bearer " + key.token };
  const result = await req("/v1/invoices", "GET", undefined, "", headers);
  assert.equal(result.status, 200);
  assert.ok(result.data.items.every((i: any) => i.orgId === a.assignedOrgId));
  assert.equal(
    (await req("/v1/customers", "GET", undefined, "", headers)).status,
    403,
  );
  assert.equal(
    (await req("/premium/developer", "GET")).data.keys[0].tokenHash,
    undefined,
  );
  const writer = (
      await req("/premium/developer/keys", "POST", {
        name: "Invoice writer",
        scopes: ["invoices:write"],
      })
    ).data,
    writeHeaders = {
      Authorization: "Bearer " + writer.token,
      "Idempotency-Key": randomUUID(),
    },
    payload = {
      customerId: "client-a",
      items: [
        {
          productName: "API service",
          hsnSac: "9983",
          quantity: 2,
          rate: 500,
          gstRate: 18,
        },
      ],
      status: "Paid",
      workflow: "approved",
    };
  const invoice = await req("/v1/invoices", "POST", payload, "", writeHeaders);
  assert.equal(invoice.status, 201);
  assert.equal(invoice.data.workflow, "draft");
  assert.equal(invoice.data.amountPaid, 0);
  assert.equal(invoice.data.grandTotal, 1180);
  assert.equal(
    (await req("/v1/invoices", "POST", payload, "", writeHeaders)).data.id,
    invoice.data.id,
  );
  assert.equal(
    (
      await req(
        "/v1/invoices",
        "POST",
        { ...payload, notes: "different" },
        "",
        writeHeaders,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await req(
        "/v1/invoices",
        "POST",
        { ...payload, customerId: "client-b" },
        "",
        { ...writeHeaders, "Idempotency-Key": randomUUID() },
      )
    ).status,
    400,
  );
  await req(`/premium/developer/keys/${key.id}/revoke`, "POST", {});
  assert.equal(
    (await req("/v1/invoices", "GET", undefined, "", headers)).status,
    401,
  );
});
test("authenticator enrollment verifies password and proof; secrets never reach workspace exports", async () => {
  const before = await req(
    "/auth/login",
    "POST",
    { email: a.email, password },
    "",
  );
  assert.equal(before.status, 200);
  assert.equal(
    (await req("/auth/mfa/setup", "POST", { password: "wrong" })).status,
    401,
  );
  const setup = await req("/auth/mfa/setup", "POST", { password });
  assert.equal(setup.status, 200);
  secret = setup.data.secret;
  const enabled = await req("/auth/mfa/enable", "POST", {
    password,
    code: totp(secret),
  });
  assert.equal(enabled.status, 200);
  recovery = enabled.data.recoveryCodes;
  assert.equal(recovery.length, 10);
  assert.equal(
    (await req("/session", "GET", undefined, before.cookie)).data.user,
    null,
  );
  const state = await req("/workspace");
  assert.ok(!JSON.stringify(state.data).includes(secret));
  assert.equal(state.data.user.mfaEnabled, true);
  const disk = workspaceStorage.load();
  assert.ok(disk.users.find((u) => u.id === a.id).mfaSecret);
  assert.ok(!disk.users.find((u) => u.id === a.id).mfaSecret.includes(secret));
});
test("two-factor sign-in rejects missing/replayed codes and consumes recovery codes once", async () => {
  assert.equal(
    (await req("/auth/login", "POST", { email: a.email, password }, "")).status,
    401,
  );
  assert.equal(
    (
      await req(
        "/auth/login",
        "POST",
        { email: a.email, password, code: totp(secret) },
        "",
      )
    ).status,
    401,
  );
  const login = await req(
    "/auth/login",
    "POST",
    { email: a.email, password, code: recovery[0] },
    "",
  );
  assert.equal(login.status, 200);
  mfaCookie = login.cookie;
  assert.equal(
    (
      await req(
        "/auth/login",
        "POST",
        { email: a.email, password, code: recovery[0] },
        "",
      )
    ).status,
    401,
  );
  assert.equal(
    (await req("/auth/mfa", "GET", undefined, mfaCookie)).data
      .recoveryCodesRemaining,
    9,
  );
});
test("team MFA policy blocks unenrolled business actions while leaving enrollment accessible", async () => {
  assert.equal(
    (
      await req(
        "/auth/mfa/policy",
        "POST",
        { password, code: recovery[1], required: true },
        mfaCookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (await req("/premium/projects", "GET", undefined, manager1)).status,
    403,
  );
  assert.equal(
    (await req("/auth/mfa", "GET", undefined, manager1)).status,
    200,
  );
  assert.equal(
    (
      await req(
        "/auth/mfa/disable",
        "POST",
        { password, code: recovery[2] },
        mfaCookie,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await req(
        "/auth/mfa/policy",
        "POST",
        { password, code: recovery[2], required: false },
        mfaCookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await req(
        "/auth/mfa/disable",
        "POST",
        { password, code: recovery[3] },
        mfaCookie,
      )
    ).status,
    200,
  );
  ca = mfaCookie;
});
test("complete recovery preserves local encryption material and invalidates customer/API credentials", async () => {
  const token = (
    await req("/premium/developer/keys", "POST", {
      name: "Recovery fixture",
      scopes: ["invoices:read"],
    })
  ).data;
  const link = (await req("/premium/customers/client-a/link", "POST", {})).data;
  const bundle = await createRecoveryBundle(workspaceStorage),
    directory = path.join(process.env.INVOZIO_DATA_DIR!, "recovery", bundle.id);
  const verified = await verifyRecoveryBundle(directory);
  assert.ok(
    verified.manifest.files.some((f: any) => f.name === "security.key"),
  );
  const target = path.join(process.env.INVOZIO_DATA_DIR!, "restore-fixture");
  await restoreRecoveryBundle(directory, target, true);
  const storage = new WorkspaceStorage(target),
    restored = storage.load();
  assert.equal((restored.sessions || []).length, 0);
  assert.ok(restored.api_keys.find((k: any) => k.id === token.id).revokedAt);
  assert.ok(
    restored.customer_access.find((k: any) => k.id === link.id).revokedAt,
  );
  assert.equal(
    readFileSync(path.join(target, "security.key"), "utf8"),
    readFileSync(
      path.join(process.env.INVOZIO_DATA_DIR!, "security.key"),
      "utf8",
    ),
  );
  storage.close();
});
