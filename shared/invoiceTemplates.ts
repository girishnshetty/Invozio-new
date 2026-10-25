export const invoiceTemplates = [
  { id: 'advanced-gst', name: 'Advanced GST', description: 'Detailed tax columns and an HSN summary.', category: 'Business', family: 'gst', paper: 'a4', accent: '' },
  { id: 'gst-tally', name: 'Advanced GST · Tally', description: 'A boxed accounting layout with a compact header.', category: 'Business', family: 'accounting', paper: 'a4', accent: '#303b4c' },
  { id: 'stylish', name: 'Stylish', description: 'A colour-block header and a bold payment summary.', category: 'Business', family: 'stylish', paper: 'a4', accent: '#176e73' },
  { id: 'contemporary', name: 'Modern', description: 'Open spacing, soft panels and clear typography.', category: 'Business', family: 'contemporary', paper: 'a4', accent: '#245fa6' },
  { id: 'simple', name: 'Simple', description: 'A clean, ink-friendly invoice for everyday use.', category: 'Classic', family: 'simple', paper: 'a4', accent: '#334155' },
  { id: 'billbook', name: 'Billbook', description: 'A familiar ruled bill with a centered business header.', category: 'Classic', family: 'billbook', paper: 'a4', accent: '#384d65' },
  { id: 'luxury', name: 'Luxury · Signature', description: 'Gold details, fine borders and a refined serif header.', category: 'Business', family: 'luxury', paper: 'a4', accent: '#8b713e' },
  { id: 'advanced-gst-a5', name: 'Advanced GST · A5', description: 'Detailed tax information on a compact A5 page.', category: 'Compact', family: 'gst', paper: 'a5', accent: '' },
  { id: 'billbook-a5', name: 'Billbook · A5', description: 'The traditional ruled bill, sized for A5 printing.', category: 'Compact', family: 'billbook', paper: 'a5', accent: '#384d65' },
  { id: 'festive-diwali', name: 'Diwali', description: 'Warm amber, lamps and understated festive detail.', category: 'Seasonal', family: 'seasonal', paper: 'a4', accent: '#a65f17' },
  { id: 'festive-onam', name: 'Onam', description: 'Botanical green with a floral celebration motif.', category: 'Seasonal', family: 'seasonal', paper: 'a4', accent: '#467441' },
  { id: 'festive-rakhi', name: 'Rakhi', description: 'Rose accents and an ornamental thread border.', category: 'Seasonal', family: 'seasonal', paper: 'a4', accent: '#a24660' },
  { id: 'festive-janmashtami', name: 'Janmashtami', description: 'Peacock blue with a delicate feather motif.', category: 'Seasonal', family: 'seasonal', paper: 'a4', accent: '#247583' },
  { id: 'festive-eid', name: 'Eid-e-Milad', description: 'Emerald accents, a crescent and a geometric border.', category: 'Seasonal', family: 'seasonal', paper: 'a4', accent: '#237365' },
  { id: 'festive-ganesh', name: 'Ganesh Chaturthi', description: 'Marigold accents and a celebratory arch motif.', category: 'Seasonal', family: 'seasonal', paper: 'a4', accent: '#b46b28' },
  { id: 'modern', name: 'Uploaded format', description: 'Your original three-column invoice layout.', category: 'Original', family: 'uploaded', paper: 'a4', accent: '' },
  { id: 'minimal', name: 'Minimal', description: 'Quiet typography and a spacious white layout.', category: 'Original', family: 'legacy', paper: 'a4', accent: '' },
  { id: 'professional', name: 'Professional', description: 'A bold header with your brand colour.', category: 'Original', family: 'legacy', paper: 'a4', accent: '' },
] as const;
export type InvoiceTemplate = typeof invoiceTemplates[number]['id'];
export type InvoiceTheme = typeof invoiceTemplates[number];
export type PrintFormat = 'a4' | 'a5' | 'thermal80' | 'thermal58';
export const getInvoiceTemplate = (id?: string): InvoiceTheme => invoiceTemplates.find(theme => theme.id === id) || invoiceTemplates.find(theme => theme.id === 'modern')!;
export function effectivePrintFormat(settings: { invoiceTemplate?: string; printFormat?: PrintFormat }): PrintFormat {
  if (settings.printFormat?.startsWith('thermal')) return settings.printFormat;
  return getInvoiceTemplate(settings.invoiceTemplate).paper === 'a5' ? 'a5' : settings.printFormat || 'a4';
}
