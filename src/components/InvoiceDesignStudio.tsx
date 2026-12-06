import { InvoiceCopyActions } from './InvoiceCopyActions';
import React, { useState } from 'react';
import { Download, Printer, Save, SlidersHorizontal } from 'lucide-react';
import type { CompanySettings, PrintConfig, User } from '../types';
import { effectivePrintFormat, getInvoiceTemplate, InvoiceTemplate } from '../utils/invoiceTemplates';
import { defaultInvoicePrintConfig, templateSampleInvoice } from '../utils/invoiceTemplateSample';
import { renderInvoiceDocument } from '../utils/invoiceDocument';
import { printDimensions, printHTML } from '../utils/compactInvoice';
import { downloadInvoicePDF } from '../utils/helpers';
import { SaaSStore, notify } from '../utils/saasStore';
import { InvoiceTemplatePicker } from './InvoiceTemplatePicker';
import { InvoiceDocumentFrame } from './InvoiceDocumentFrame';

export function InvoiceDesignStudio({ settings, user }: { settings: CompanySettings; user: User }) {
  const invoices = SaaSStore.getInvoices('all'), org = SaaSStore.getOrganisations()[0];
  const [invoiceId, setInvoiceId] = useState(invoices[0]?.id || ''), [template, setTemplate] = useState<InvoiceTemplate>(settings.invoiceTemplate || 'advanced-gst');
  const [format, setFormat] = useState<CompanySettings['printFormat']>(effectivePrintFormat(settings)), [colour, setColour] = useState(settings.invoiceThemeColor || getInvoiceTemplate(settings.invoiceTemplate).accent || settings.brandColor || '#245fa6');
  const [options, setOptions] = useState<PrintConfig>({ ...defaultInvoicePrintConfig, ...settings.invoicePrintConfig }), [busy, setBusy] = useState(false), [saving, setSaving] = useState(false);
  const theme = getInvoiceTemplate(template), invoice = invoices.find(i => i.id === invoiceId), preview = invoice || templateSampleInvoice;
  const documentSettings: CompanySettings = { ...settings, invoiceTemplate: template, invoiceThemeColor: colour, printFormat: effectivePrintFormat({ invoiceTemplate: template, printFormat: format }), invoicePrintConfig: options };
  const paper = printDimensions(documentSettings), html = renderInvoiceDocument(preview, documentSettings), printFormat = effectivePrintFormat(documentSettings);
  function chooseTheme(id: InvoiceTemplate) {
    const chosen = getInvoiceTemplate(id);
    setTemplate(id); setFormat(chosen.paper); setColour(chosen.accent || settings.brandColor || '#245fa6');
  }
  async function saveDefault() {
    setSaving(true);
    try { await SaaSStore.updateOrganisation({ ...org, invoiceTemplate: template, invoiceThemeColor: colour, printFormat, invoicePrintConfig: options } as any, user); notify('Invoice theme, paper size and display options saved.'); }
    catch (error: any) { notify(error.message || 'Could not save invoice defaults.', true); }
    finally { setSaving(false); }
  }
  return <div className="invoice-design-workspace">
    <div className="invoice-design-heading"><div><span className="eyebrow">A FINISH THAT FITS YOUR BUSINESS</span><h2>Your invoices. Your signature.</h2><p>Business essentials, traditional formats and seasonal touches. Choose your layout and make it yours.</p></div>{['org_admin','super_admin'].includes(user.role) && <button type="button" className="btn primary" disabled={saving} onClick={saveDefault}><Save size={15} />{saving ? 'Saving…' : 'Set as default'}</button>}</div>
    <div className="invoice-designer"><aside className="invoice-designer-library"><div className="theme-library-heading"><strong>Template collection</strong><span>18 original layouts</span></div><InvoiceTemplatePicker value={template} colour={colour} onChange={chooseTheme} previewSettings={settings} /></aside>
      <section className="invoice-designer-canvas" aria-label="Invoice design preview"><div className="invoice-design-controls"><div className="invoice-design-title"><div><strong>{theme.name}</strong><span>{printFormat.startsWith('thermal') ? 'Compact receipt layout' : `${printFormat.toUpperCase()} · ${theme.category}`}</span></div>{invoice && (!invoice.type || invoice.type === "invoice") ? <InvoiceCopyActions invoice={invoice} settings={documentSettings} /> : (<div className="row"><button type="button" className="btn" disabled={!invoice} onClick={() => printHTML(html)}><Printer size={15} />Print</button><button type="button" className="btn" disabled={!invoice || busy} onClick={async () => { if (!invoice) return; setBusy(true); try { await downloadInvoicePDF(invoice, documentSettings); } catch { notify('PDF export failed. Try browser print.', true); } finally { setBusy(false); } }}><Download size={15} />{busy ? 'Preparing…' : 'PDF'}</button></div>)}</div>
        <div className="invoice-design-fields"><label>Document<select aria-label="Print document" value={invoiceId} onChange={e => setInvoiceId(e.target.value)}>{!invoices.length && <option value="">Sample document · preview only</option>}{invoices.map(i => <option key={i.id} value={i.id}>{i.invoiceNo} · {i.customerDetails.customerName}</option>)}</select></label><label>Paper size<select aria-label="Print paper size" value={printFormat} onChange={e => setFormat(e.target.value as CompanySettings['printFormat'])}><option value="a4" disabled={theme.paper === 'a5'}>A4</option><option value="a5">A5</option><option value="thermal80">80 mm receipt</option><option value="thermal58">58 mm receipt</option></select></label><label>Accent<input type="color" aria-label="Invoice accent colour" value={colour} onChange={e => setColour(e.target.value)} /></label></div>
        <details className="invoice-display-options"><summary><SlidersHorizontal size={14} />Display options<span>Branding, payment & finishing details</span></summary><div>{([['showBankDetails','Bank details'],['showUpiQr','UPI QR code'],['showNotes','Notes & terms'],['showSignature','Signature'],['showFooter','Footer'],['showCoverTheme','Colours & ornaments']] as const).map(([key,label]) => <label key={key}><input type="checkbox" checked={options[key]} onChange={e => setOptions({ ...options, [key]: e.target.checked })} />{label}</label>)}</div></details>
      </div>{!invoice && <p className="invoice-sample-notice">Sample preview · create an invoice to print or download a customer document.</p>}{theme.paper === 'a5' && !printFormat.startsWith('thermal') && <p className="invoice-paper-notice">This template uses A5 paper. Preview, PDF and saved defaults use the same size.</p>}
      <div className="print-studio-preview"><InvoiceDocumentFrame title="Selected print format preview" html={html} width={paper.pixels} height={printFormat === 'a4' ? 1123 : printFormat === 'a5' ? 794 : 900} /></div><p className="invoice-paper-guidance">Use matching paper, 100% scale and no browser headers or footers. Thermal formats use the compact receipt layout.</p>
      </section></div>
  </div>;
}
