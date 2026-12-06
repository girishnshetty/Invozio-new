import './invoiceCopyActions.css';
import React, { useState } from 'react';
import type { CompanySettings, Invoice, InvoiceCopies, PrintConfig } from '../types';
import { exportInvoiceCopies, invoiceCopyPreference } from '../utils/invoiceCopies';
import { notify } from '../utils/saasStore';

const options = [
  ['original', 'Original Copy Only'],
  ['duplicate', 'Duplicate Copy Only'],
  ['both', 'Original & Duplicate Copies'],
] as const;

export function InvoiceCopyActions({ invoice, settings, config }: { invoice: Invoice; settings: CompanySettings; config?: PrintConfig }) {
  const [action, setAction] = useState<"download" | "print" | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(action: 'download' | 'print', selection: InvoiceCopies) {
    setAction(null);
    setBusy(true);
    try {
      await exportInvoiceCopies(invoice, settings, selection, action, config);
    } catch {
      notify('Could not prepare the invoice copies. Please try again.', true);
    } finally {
      setBusy(false);
    }
  }
  const preference = invoiceCopyPreference(settings.invoiceCopies);
  return <div className="invoice-copy-actions">
    <div className="row">
      <button type="button" className="btn" disabled={busy} onClick={() => setAction('download')}>{busy ? 'Preparing…' : 'Download Invoice'}</button>
      <button type="button" className="btn" disabled={busy} onClick={() => setAction('print')}>Print Invoice</button>
    </div>
    {action && <dialog className="invoice-copy-picker" ref={node => { if (node && !node.open) node.showModal(); }}
      aria-label="Invoice copies" onCancel={() => setAction(null)}>
      <strong>{action === 'download' ? 'Download' : 'Print'} {invoice.invoiceNo}</strong>
      <div className="invoice-copy-options">
        {options.map(([value, label]) =>
          <button key={value} type="button" autoFocus={value === preference}
            className={value === preference ? 'btn primary' : 'btn'} onClick={() => run(action, value)}>
            {label}
          </button>
        )}
        <button type="button" className="btn" onClick={() => setAction(null)}>Cancel</button>
      </div>
    </dialog>}
  </div>;
}
