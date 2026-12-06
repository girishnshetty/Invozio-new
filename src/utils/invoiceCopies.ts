import type { CompanySettings, Invoice, InvoiceCopies, PrintConfig } from '../types';
import { printDimensions, printHTML } from './compactInvoice';
import { renderInvoiceDocument } from './invoiceDocument';

export const invoiceCopyLabels = {
  original: 'ORIGINAL COPY – FOR RECIPIENT',
  duplicate: 'DUPLICATE COPY – FOR REFERENCE',
} as const;

type Copy = keyof typeof invoiceCopyLabels;

export function invoiceCopyPreference(value?: InvoiceCopies): InvoiceCopies {
  return value === 'duplicate' || value === 'both' ? value : 'original';
}

export function renderInvoiceCopy(
  invoice: Invoice, settings: CompanySettings, copy: Copy, config?: PrintConfig,
) {
  const label = `<div style="box-sizing:border-box;padding:3mm 8mm 0;text-align:right;font-size:10px;font-weight:700;color:#111;background:white">${invoiceCopyLabels[copy]}</div>`;
  return renderInvoiceDocument(invoice, settings, config).replace(/<body(?:\s[^>]*)?>/i, body => body + label);
}

type Page = { data: string; width: number; height: number };

// Measure in the template's own document so application styles cannot affect line wrapping.
function pageEnds(root: HTMLElement, capacity: number) {
  const total = root.scrollHeight;
  const blocks = Array.from(root.querySelectorAll('tr,header,footer,img,svg,section,div'))
    .filter(node => node.matches('tr,header,footer,img,svg') || node.ownerDocument.defaultView!.getComputedStyle(node).breakInside === 'avoid')
    .map(node => node.getBoundingClientRect());
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = root.ownerDocument.createRange();
  while (walker.nextNode()) {
    if (!walker.currentNode.textContent?.trim()) continue;
    range.selectNodeContents(walker.currentNode);
    blocks.push(...Array.from(range.getClientRects()));
  }
  const ends: number[] = [];
  let start = 0;
  while (start < total) {
    let end = Math.min(start + capacity, total);
    if (end < total) {
      // Moving above a row may also cross a larger protected payment or signature block.
      for (const box of blocks.filter(b => b.height <= capacity).sort((a,b) => b.top - a.top)) {
        if (box.top >= start + 1 && box.top < end && box.bottom > end) end = Math.floor(box.top);
      }
      if (!blocks.some(box => box.bottom > end && box.top >= end)) end = total;
    }
    ends.push(end);
    start = end;
  }
  return ends;
}

async function capturePages(invoice: Invoice, settings: CompanySettings, config?: PrintConfig) {
  const html2canvas = (await import('html2canvas')).default;
  const paper = printDimensions(invoice.fx ? { ...settings, printFormat: 'a4', invoiceTemplate: 'modern' } : settings, invoice.items.length);
  const frame = document.createElement('iframe');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${paper.pixels}px;height:1px;border:0`;
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  const loaded = new Promise<void>(resolve => { frame.onload = () => resolve(); });
  frame.srcdoc = renderInvoiceDocument(invoice, settings, config);
  document.body.appendChild(frame);
  try {
    await loaded;
    const doc = frame.contentDocument!;
    await doc.fonts.ready;
    await Promise.all(Array.from(doc.images, image => image.decode()));
    const root = doc.body;
    const width = Math.max(paper.pixels, root.scrollWidth);
    const mmPerPixel = Math.min(paper.width / width, 280 / (paper.pixels * 297 / 210));
    const capacity = Math.floor(280 / mmPerPixel);
    const pages: Page[] = [];
    let start = 0;
    for (const end of pageEnds(root, capacity)) {
      const canvas = await html2canvas(root, {
        x: 0, y: start, width, height: end - start, windowWidth: paper.pixels,
        scale: 2, backgroundColor: '#fff', logging: false, useCORS: true,
      });
      const scale = Math.min(mmPerPixel, 280 / (end - start));
      pages.push({ data: canvas.toDataURL('image/jpeg', .98), width: width * scale, height: (end - start) * scale });
      start = end;
    }
    if (!pages.length) throw new Error('Empty invoice');
    return pages;
  } finally {
    frame.remove();
  }
}

export async function exportInvoiceCopies(
  invoice: Invoice, settings: CompanySettings, selection: InvoiceCopies, action: 'download' | 'print', config?: PrintConfig,
) {
  const pages = await capturePages(invoice, settings, config);
  const copies: Copy[] = selection === 'both' ? ['original', 'duplicate'] : [selection];
  const sheets = copies.flatMap(copy => pages.map(page => ({ ...page, label: invoiceCopyLabels[copy] })));
  if (action === 'print') {
    printHTML(`<!doctype html><html><head><meta charset="utf-8"><title>Print invoice</title><style>
      @page{size:A4 portrait;margin:0}body{margin:0}.copy{width:210mm;height:296mm;position:relative}
      .copy+.copy{break-before:page;page-break-before:always}.copy img{display:block;margin:auto}
      .label{box-sizing:border-box;height:11mm;padding:5mm 9mm 0 0;text-align:right;font:bold 9pt Arial}
    </style></head><body>${sheets.map(page => `<div class="copy"><div class="label">${page.label}</div><img alt="Invoice" src="${page.data}" style="width:${page.width}mm;height:${page.height}mm"></div>`).join('')}</body></html>`);
    return;
  }
  const suffix = { original: 'Original', duplicate: 'Duplicate', both: 'All_Copies' }[selection];
  const { pdf, append } = await createCopyPDF();
  append(sheets);
  pdf.save(`Invoice_${invoice.invoiceNo.replace(/[<>:"/\\|?*]/g, '-')}_${suffix}.pdf`);
}

type LabeledPage = Page & { label: string };

async function createCopyPDF() {
  const { jsPDF } = await import('jspdf');
  let hasPages = false;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  pdf.setFont('helvetica','bold').setFontSize(9);
  function append(sheets: LabeledPage[]) {
    for (const page of sheets) {
      if (hasPages) pdf.addPage('a4', 'portrait');
      pdf.text(page.label, 201, 8, { align: 'right' });
      pdf.addImage(page.data, 'JPEG', (210 - page.width) / 2, 11, page.width, page.height);
      hasPages = true;
    }
  }
  return { pdf, append };
}

export async function downloadSelectedInvoices(invoices: Invoice[], settings: CompanySettings) {
  if (!invoices.length) return;
  const selection = invoiceCopyPreference(settings.invoiceCopies);
  const copies: Copy[] = selection === 'both' ? ['original', 'duplicate'] : [selection];
  const { pdf, append } = await createCopyPDF();
  for (const invoice of invoices) {
    const pages = await capturePages(invoice, settings);
    append(copies.flatMap(copy => pages.map(page => ({ ...page, label: invoiceCopyLabels[copy] }))));
  }
  pdf.save('Selected_Invoices.pdf');
}
