import React from 'react';
import { Check } from 'lucide-react';
import { invoiceTemplates, InvoiceTemplate } from '../utils/invoiceTemplates';

export function InvoiceTemplatePicker({ value = 'modern', colour = '#245fa6', onChange }: { value?: InvoiceTemplate; colour?: string; onChange: (value: InvoiceTemplate) => void }) {
  return <div className="invoice-theme-gallery" role="group" aria-label="Invoice template">{invoiceTemplates.map(template => <button type="button" key={template.id} aria-pressed={value === template.id} className={`invoice-theme-card ${value === template.id ? 'selected' : ''}`} onClick={() => onChange(template.id)}>
    <div className={`invoice-theme-paper ${template.id}`} style={{ '--theme-accent': template.id === 'luxury' ? '#8b713e' : colour } as React.CSSProperties} aria-hidden="true"><div className="theme-paper-heading"><b /><span /></div><div className="theme-paper-meta"><i /><i /><i /></div><div className="theme-paper-party"><i /><i /></div><div className="theme-paper-table"><b />{[1,2,3,4].map(i => <i key={i} />)}</div><div className="theme-paper-total"><i /><strong /></div><div className="theme-paper-footer"><i /><i /></div></div>
    <span className="theme-card-title">{template.name}{value === template.id && <Check size={16} />}</span><small>{template.description}</small>
  </button>)}</div>;
}
