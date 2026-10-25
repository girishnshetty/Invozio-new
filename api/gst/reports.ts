import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { GSTRow, taxHeads, taxSum } from '../../shared/gst';

const csvCell = (value: any) => {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^(?:\s*[=+\-@]|[\t\r\n])/.test(text))
    text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
export function reportTables(
  snapshot: GSTRow,
  type: string,
): { name: string; rows: any[][] }[] {
  const overview = [
    ['Working statement', type],
    ['GSTIN', snapshot.registration.gstin],
    ['Period', snapshot.period.label],
    ['From', snapshot.period.start],
    ['To', snapshot.period.end],
    ['Status', 'Estimate — not a GST Portal filing'],
    ['Portal JSON', snapshot.portalSchema.reason],
  ];
  const heads = [
    [
      'Tax head',
      'Outward GST',
      'Purchase GST',
      'Verified ITC',
      'Pending ITC',
      'Opening ITC',
      'Reversals',
      'RCM cash-only',
      'Net cash liability',
      'Recorded payments',
      'Additional cash',
      'Excess ITC',
    ],
    ...taxHeads.map((h) => [
      h.toUpperCase(),
      snapshot.heads.outward[h],
      snapshot.heads.purchaseGST[h],
      snapshot.heads.eligibleITC[h],
      snapshot.heads.pendingITC[h],
      snapshot.heads.openingITC[h],
      snapshot.heads.reversals[h],
      snapshot.heads.reverseCharge[h],
      snapshot.heads.netLiability[h],
      snapshot.heads.payments[h],
      snapshot.heads.additionalCash[h],
      snapshot.heads.excessITC[h],
    ]),
  ];
  const rowsFor = (rows: GSTRow[]) => [
    [
      'Invoice',
      'Date',
      'Direction',
      'Kind',
      'Party',
      'GSTIN',
      'Supply type',
      'Place of supply',
      'Taxable',
      'CGST',
      'SGST',
      'IGST',
      'Cess',
      'Total',
      'Included',
      'Review issues',
    ],
    ...rows.map((d) => [
      d.number,
      d.date,
      d.direction,
      d.kind,
      d.party,
      d.partyGSTIN,
      d.supplyType,
      d.pos,
      d.taxable * d.sign,
      ...taxHeads.map((h) => d.taxes[h] * d.sign),
      d.total * d.sign,
      d.included ? 'Yes' : d.excludedReason,
      d.issues.join('; '),
    ]),
  ];
  const tables = [
    { name: 'Overview', rows: overview },
    { name: 'Tax heads', rows: heads },
    { name: 'Source register', rows: rowsFor(snapshot.documents) },
    {
      name: 'ITC utilisation',
      rows: [
        ['From credit', 'To liability', 'Amount INR'],
        ...snapshot.utilisation.map((s: GSTRow) => [
          s.from.toUpperCase(),
          s.to.toUpperCase(),
          s.amount,
        ]),
      ],
    },
    {
      name: 'ITC review',
      rows: [
        [
          'Invoice',
          'Claim date',
          'Review state',
          'CGST',
          'SGST',
          'IGST',
          'Cess',
          'Reason',
        ],
        ...snapshot.itcDetails.map((r: GSTRow) => [
          r.number,
          r.claimDate,
          r.state,
          ...taxHeads.map((h) => r.taxes[h]),
          r.reason,
        ]),
      ],
    },
  ];
  if (type === 'GSTR-1') {
    for (const [name, rows] of Object.entries(snapshot.sections) as [
      string,
      GSTRow[],
    ][]) {
      if (name.startsWith('HSN'))
        tables.push({
          name,
          rows: [
            [
              'HSN SAC',
              'Recipient class',
              'GST rate',
              'Quantity',
              'Taxable',
              'CGST',
              'SGST',
              'IGST',
              'Cess',
            ],
            ...rows.map((r) => [
              r.hsnSac,
              r.group,
              r.gstRate,
              r.quantity,
              r.taxable,
              ...taxHeads.map((h) => r.taxes[h]),
            ]),
          ],
        });
      else if (name === 'DOCS')
        tables.push({
          name,
          rows: [
            ['Document type', 'From', 'To', 'Issued', 'Cancelled', 'Net'],
            ...rows.map((r) => [
              r.kind,
              r.from,
              r.to,
              r.issued,
              r.cancelled,
              r.net,
            ]),
          ],
        });
      else if (['AMENDMENTS', 'ADVANCES'].includes(name))
        tables.push({
          name,
          rows: [
            [
              'Reference',
              'Date',
              'Kind',
              'Original invoice',
              'Taxable delta',
              'CGST',
              'SGST',
              'IGST',
              'Cess',
              'Reason',
            ],
            ...rows.map((r) => [
              r.reference,
              r.date,
              r.kind,
              r.invoiceId || '',
              r.taxableDelta || 0,
              ...taxHeads.map((h) => r.taxes?.[h] || 0),
              r.reason,
            ]),
          ],
        });
      else tables.push({ name, rows: rowsFor(rows) });
    }
  }
  if (type === 'GSTR-3B') {
    tables.push({
      name: 'GSTR-3B sections',
      rows: [
        [
          'Working section',
          'Description',
          'Taxable',
          ...taxHeads.map((h) => h.toUpperCase()),
        ],
        ...(snapshot.gstr3b || []).map((r: GSTRow) => [
          r.key,
          r.label,
          r.taxable,
          ...taxHeads.map((h) => r.taxes[h]),
        ]),
      ],
    });
    tables.push({
      name: 'Interstate unregistered',
      rows: [
        ['Place of supply', 'Taxable', ...taxHeads.map((h) => h.toUpperCase())],
        ...(snapshot.gstr3bInterstate || []).map((r: GSTRow) => [
          r.pos,
          r.taxable,
          ...taxHeads.map((h) => r.taxes[h]),
        ]),
      ],
    });
  }
  tables.push({
    name: 'Review and rules',
    rows: [
      ['Category', 'Detail'],
      ...snapshot.blockers.map((b: GSTRow) => ['Review required', b.message]),
      ...snapshot.warnings.map((w: string) => ['Estimate boundary', w]),
      ...snapshot.explanations.map((w: string) => [
        'Calculation explanation',
        w,
      ]),
    ],
  });
  return tables;
}
export async function exportGSTReport(
  snapshot: GSTRow,
  type: string,
  format: string,
) {
  const tables = reportTables(snapshot, type),
    title = `${type} working · ${snapshot.period.label}`;
  if (format === 'csv')
    return {
      bytes: Buffer.from(
        '\ufeff' +
          tables
            .map((t) =>
              [[t.name], ...t.rows]
                .map((row) => row.map(csvCell).join(','))
                .join('\r\n'),
            )
            .join('\r\n\r\n'),
      ),
      mime: 'text/csv; charset=utf-8',
    };
  if (format === 'xlsx') {
    const book = new ExcelJS.Workbook();
    book.creator = 'Invozio';
    book.subject = 'Working GST estimates; not a filed return';
    book.created = new Date();
    for (const table of tables) {
      const sheet = book.addWorksheet(table.name.slice(0, 31));
      for (const row of table.rows)
        sheet.addRow(
          row.map((v) => (typeof v === 'number' ? v : String(v ?? ''))),
        );
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF193B60' },
      };
      sheet.getRow(1).height = 25;
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      sheet.columns.forEach((column, i) => {
        column.width = i === 0 ? 27 : 20;
      });
      sheet.eachRow((row, index) => {
        if (index > 1)
          row.eachCell((cell) => {
            if (typeof cell.value === 'number')
              cell.numFmt = '#,##0.00;[Red](#,##0.00)';
          });
      });
    }
    return {
      bytes: Buffer.from(await book.xlsx.writeBuffer()),
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }
  if (format !== 'pdf')
    throw new Error(
      'Choose CSV, Excel or PDF. GST Portal JSON is unavailable.',
    );
  const doc = new PDFDocument({
      size: 'A4',
      margin: 38,
      bufferPages: true,
      info: {
        Title: title,
        Author: 'Invozio',
        Subject: 'GST working estimates',
      },
    }),
    chunks: Buffer[] = [];
  const result = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (b: Buffer) => chunks.push(b));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const header = () => {
    doc
      .fillColor('#193b60')
      .font('Helvetica-Bold')
      .fontSize(20)
      .text('GST working statement');
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#52647b')
      .text(title.replace('·', '|'));
    doc.text(
      `GSTIN: ${snapshot.registration.gstin || 'Not configured'} | ${snapshot.period.start} to ${snapshot.period.end}`,
    );
    doc
      .fontSize(9)
      .fillColor('#a35c22')
      .text('ESTIMATE - NOT A FILED RETURN OR GST PORTAL UPLOAD');
    doc.moveDown(1);
  };
  header();
  const page = () => {
    doc.addPage();
    header();
  };
  for (const table of tables) {
    if (doc.y > 680) page();
    doc
      .font('Helvetica-Bold')
      .fontSize(12)
      .fillColor('#193b60')
      .text(table.name.replace(/_/g, ' '));
    doc.moveDown(0.4);
    // Narrow summaries use a grid; wide source registers use readable stacked records.
    const headings = table.rows[0] || [],
      wide = headings.length > 5;
    for (const [index, row] of table.rows.entries()) {
      if (index === 0 && wide) continue;
      const text = wide
        ? row
            .map(
              (value, i) =>
                `${headings[i]}: ${typeof value === 'number' ? value.toFixed(2) : value}`,
            )
            .join(' | ')
        : row
            .map((v) =>
              typeof v === 'number' ? v.toFixed(2) : String(v ?? ''),
            )
            .join('    |    ');
      doc
        .font(index === 0 ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(8)
        .fillColor('#26384d');
      const safe = text.replace(/[₹]/g, 'INR ').replace(/[–—]/g, '-'),
        height = doc.heightOfString(safe, { width: 515, lineGap: 3 });
      if (doc.y + height > 750) page();
      doc
        .font(index === 0 ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(8)
        .fillColor('#26384d')
        .text(safe, { width: 515, lineGap: 3 });
      doc.moveDown(0.5);
    }
    if (table.rows.length === 1)
      doc
        .font('Helvetica')
        .fontSize(8)
        .text('No recorded rows in this section.');
    doc.moveDown(0.8);
  }
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    doc
      .fontSize(8)
      .fillColor('#7a8798')
      .text(
        `Invozio | Working copy | Page ${i + 1} of ${range.count}`,
        38,
        786,
        { lineBreak: false },
      );
  }
  doc.end();
  return { bytes: await result, mime: 'application/pdf' };
}
