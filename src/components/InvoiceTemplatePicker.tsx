import React, { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { invoiceTemplates, InvoiceTemplate } from '../utils/invoiceTemplates';
import { templateSampleInvoice, templateSampleSettings } from '../utils/invoiceTemplateSample';
import { renderInvoiceDocument } from '../utils/invoiceDocument';
import { InvoiceDocumentFrame } from './InvoiceDocumentFrame';
import type { CompanySettings, Invoice } from '../types';
import '../invoice-design.css';

export function InvoiceTemplatePicker({ value = 'modern', colour = '#245fa6', onChange, previewInvoice = templateSampleInvoice, previewSettings = templateSampleSettings }: { value?: InvoiceTemplate; colour?: string; onChange: (value: InvoiceTemplate) => void; previewInvoice?: Invoice; previewSettings?: CompanySettings }) {
  const [category, setCategory] = useState('All'), [query, setQuery] = useState('');
  const categories = ['All', 'Business', 'Classic', 'Compact', 'Seasonal', 'Original'];
  const visible = invoiceTemplates.filter(t => (category === 'All' || t.category === category) && `${t.name} ${t.description}`.toLowerCase().includes(query.trim().toLowerCase()));
  const previews = useMemo(() => new Map(invoiceTemplates.map(t => [t.id, renderInvoiceDocument(previewInvoice, { ...previewSettings, invoiceTemplate: t.id, printFormat: t.paper, invoiceThemeColor: t.id === value ? colour : t.accent || previewSettings.brandColor }, { showBankDetails: false, showUpiQr: false, showNotes: false, showFooter: false, showSignature: true, showCoverTheme: true })])), [previewInvoice, previewSettings, colour, value]);
  return <div className="invoice-theme-browser"><div className="theme-search"><Search size={15} /><input type="search" aria-label="Search invoice templates" placeholder="Search layouts or occasions…" value={query} onChange={e => setQuery(e.target.value)} /></div><div className="theme-category-tabs" role="group" aria-label="Template categories">{categories.map(name => <button type="button" key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{name}<span>{name === 'All' ? invoiceTemplates.length : invoiceTemplates.filter(t => t.category === name).length}</span></button>)}</div><div className="theme-results-count" role="status">{visible.length} {visible.length === 1 ? 'layout' : 'layouts'} · select to preview</div><div className="invoice-theme-gallery" role="group" aria-label="Invoice template">{visible.map(template => <button type="button" aria-label={`Select ${template.name} template`} key={template.id} aria-pressed={value === template.id} className={`invoice-theme-card ${value === template.id ? 'selected' : ''}`} onClick={() => onChange(template.id)}>
    <div className="theme-rendered-thumbnail" aria-hidden="true"><InvoiceDocumentFrame title={`${template.name} layout thumbnail`} html={previews.get(template.id)!} width={template.paper === 'a5' ? 559 : 794} height={template.paper === 'a5' ? 794 : 1123} thumbnail /></div>
    <span className="theme-card-title">{template.name}{value === template.id && <Check size={16} />}</span><small>{template.description}</small><span className="theme-paper-badge">{template.paper.toUpperCase()}{template.category === 'Seasonal' ? ' · Seasonal' : ''}</span>
  </button>)}</div>{!visible.length && <div className="theme-no-results"><strong>No matching layouts</strong><p>Try a different name or choose another category.</p><button className="text-button" type="button" onClick={() => { setQuery(''); setCategory('All'); }}>Show all templates</button></div>}</div>;
}
