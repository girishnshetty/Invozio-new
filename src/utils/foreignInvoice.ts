import { escapeHTML as e } from "./invoiceFormatting";
import type { Invoice, CompanySettings } from "../types";
import { decimalMoney } from "../../shared/premium";
export function renderForeignInvoice(
  invoice: Invoice,
  settings: CompanySettings,
) {
  const fx = invoice.fx!,
    n = (amount: number) =>
      new Intl.NumberFormat("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(amount || 0),
    foreign = (amount: number) => n(decimalMoney(amount / fx.exchangeRate));
  const lines = invoice.items
    .map(
      (i) =>
        `<tr><td>${e(i.productName)}<small>${e(i.hsnSac)}</small></td><td>${e(i.quantity)}</td><td>${foreign(i.quantity ? i.amount / i.quantity : i.rate)}</td><td>${e(i.gstRate)}%</td><td>${foreign(i.total)}</td></tr>`,
    )
    .join("");
  const paid =
      invoice.status === "Paid"
        ? invoice.grandTotal
        : Number(invoice.amountPaid || 0),
    due = Math.max(
      0,
      invoice.grandTotal - paid - ((invoice as any).creditAmount || 0),
    );
  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(invoice.invoiceNo)}</title><style>@page{size:A4;margin:0}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#203049;margin:0;background:white}.document{width:210mm;min-height:297mm;padding:18mm}header{border-bottom:3px solid #2563eb;padding-bottom:24px;display:flex;justify-content:space-between;gap:20px}h1{font-size:26px;margin:0 0 12px}h2{font-size:19px;margin:0 0 10px}p{line-height:1.7;white-space:pre-line}small{display:block;color:#64748b;margin-top:6px}.parties{display:flex;gap:35px;padding:24px 0}.parties>div{flex:1;overflow-wrap:anywhere}.meta{padding:14px;background:#eff6ff;line-height:1.8}table{width:100%;border-collapse:collapse;margin:20px 0}th,td{text-align:right;padding:14px 8px;border-bottom:1px solid #e2e8f0}th:first-child,td:first-child{text-align:left}th{font-size:10px;background:#f8fafc}.totals{margin-left:auto;width:300px}.totals div{display:flex;justify-content:space-between;gap:25px;padding:9px}.total{font-size:19px;font-weight:bold;border-top:2px solid #2563eb}.note{font-size:11px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:20px;margin-top:25px}tr{break-inside:avoid}</style></head><body><article class="document"><header><div><h2>${e(settings.businessName)}</h2><p>${e(settings.address)}</p><p>${e(settings.email)}<br>${e(settings.phone)}</p>${settings.gstin ? `<small>GSTIN: ${e(settings.gstin)}</small>` : ""}</div><div><h1>${invoice.type==='credit_note'?'CREDIT NOTE':'INVOICE'}</h1><strong>${e(invoice.invoiceNo)}</strong><p>Billing currency: ${e(fx.currency)}</p></div></header><section class="parties"><div><small>BILL TO</small><h2>${e(invoice.customerDetails.customerName)}</h2><p>${e(invoice.customerDetails.address)}</p><p>${e(invoice.customerDetails.email)}</p>${invoice.customerDetails.gstin ? `<small>GSTIN: ${e(invoice.customerDetails.gstin)}</small>` : ""}</div><div><small>ISSUED</small><p>${e(invoice.invoiceDate)}</p><small>PAYMENT DUE</small><p>${e(invoice.dueDate)}</p></div></section><div class="meta">Invoice rate: 1 ${e(fx.currency)} = INR ${e(fx.exchangeRate)} · rate date ${e(fx.rateDate)}<br>INR book value: ${n(invoice.grandTotal)} · Customer amount: ${e(fx.currency)} ${n(fx.foreignTotal)}</div><table><thead><tr><th>Description / HSN</th><th>Qty</th><th>Rate (${e(fx.currency)})</th><th>GST</th><th>Total (${e(fx.currency)})</th></tr></thead><tbody>${lines}</tbody></table><section class="totals"><div><span>Subtotal</span><span>${foreign(invoice.subtotal)}</span></div><div><span>Tax</span><span>${foreign(invoice.cgstTotal + invoice.sgstTotal + invoice.igstTotal + (invoice.cessTotal || 0))}</span></div><div class="total"><span>Total ${e(fx.currency)}</span><span>${n(fx.foreignTotal)}</span></div><div><span>Outstanding ${e(fx.currency)}</span><span>${foreign(due)}</span></div></section><section class="note"><p>${e(invoice.notes || "")}</p><p>Payment instructions: contact ${e(settings.email || settings.businessName)} for the appropriate foreign-currency account details. INR UPI checkout is not enabled for this invoice.</p><p>Foreign amounts are derived from fixed INR line values at the recorded rate. Individual converted lines may have minor rounding differences. Invoice preparation does not validate export eligibility or complete statutory filing.</p></section></article></body></html>`;
}
