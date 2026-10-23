export const invoiceTemplates = [
  { id: 'advanced-gst', name: 'Advanced GST', description: 'Clear tax columns, HSN summary and payment details.' },
  { id: 'luxury', name: 'Signature', description: 'Warm gold accents and a refined business header.' },
  { id: 'modern', name: 'Uploaded format', description: 'Your original three-column invoice layout.' },
  { id: 'minimal', name: 'Minimal', description: 'Quiet typography and a spacious white layout.' },
  { id: 'professional', name: 'Professional', description: 'A bold header with your brand colour.' },
] as const;
export type InvoiceTemplate = typeof invoiceTemplates[number]['id'];
