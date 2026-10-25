import ExcelJS from 'exceljs';
import { parseCSV } from '../../src/utils/billing';
import {
  addMoney,
  gstCalculator,
  money2,
  stateCode,
  taxSum,
  validGSTDate,
  validGSTIN,
  zeroTax,
  GSTRow,
} from '../../shared/gst';

export function parseGSTDate(value: any): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const s = String(value || '').trim();
  if (validGSTDate(s)) return s;
  const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(s);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return validGSTDate(iso) ? iso : '';
  }
  return '';
}
const key = (v: any) =>
  String(v || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const aliases: Record<string, string[]> = {
  gstin: ['gstin', 'suppliergstin', 'ctin', 'partygstin'],
  number: ['invoicenumber', 'invoiceno', 'billno', 'inum', 'number'],
  date: ['invoicedate', 'date', 'idt'],
  party: [
    'suppliername',
    'customername',
    'partyname',
    'supplier',
    'party',
    'trdnm',
  ],
  taxable: ['taxablevalue', 'taxableamount', 'taxable', 'txval', 'subtotal'],
  cgst: ['cgst', 'cgstamount', 'camt'],
  sgst: ['sgst', 'sgstamount', 'samt', 'utgst'],
  igst: ['igst', 'igstamount', 'iamt'],
  cess: ['cess', 'cessamount', 'csamt'],
  total: ['invoicetotal', 'grandtotal', 'total', 'val'],
  rate: ['gstrate', 'rateoftax', 'gstpercent', 'rt'],
  hsn: ['hsn', 'hsnsac', 'hsncode', 'sac'],
  description: ['description', 'item', 'itemname', 'productname'],
  pos: ['placeofsupply', 'pos', 'statecode'],
  itcAvailable: ['itcavailable', 'itcavailability', 'itcavl'],
};
const amount = (v: any) => {
  const s = String(v ?? '').replace(/[₹,\s]/g, '');
  return s === '' ? undefined : money2(s);
};
aliases.lineNumber = ['linenumber', 'lineno', 'itemnumber', 'itemno'];
aliases.kind = ['kind', 'documenttype', 'documentkind'];
export function rowsToCandidates(rows: any[][]) {
  if (rows.length < 2 || rows.length > 5001)
    throw new Error('Use a header and 1–5,000 data rows.');
  const headerIndex = rows.findIndex(
    (row) =>
      row.some((cell) => aliases.number.includes(key(cell))) &&
      row.some((cell) => aliases.taxable.includes(key(cell))),
  );
  if (headerIndex < 0)
    throw new Error(
      'Expected invoiceNumber, date, supplierGSTIN, taxable, CGST, SGST, IGST and total columns. Download the CSV template.',
    );
  const headers = rows[headerIndex].map(key),
    index = (name: string) =>
      headers.findIndex((h) => aliases[name].includes(h));
  const get = (row: any[], name: string) => row[index(name)];
  return rows
    .slice(headerIndex + 1)
    .filter((row) => row.some((v) => String(v ?? '').trim()))
    .map((row, n) => {
      const result: GSTRow = {
        row: headerIndex + n + 2,
        number: String(get(row, 'number') || '').trim(),
        date: parseGSTDate(get(row, 'date')),
        party: String(get(row, 'party') || ''),
        gstin: String(get(row, 'gstin') || '')
          .trim()
          .toUpperCase(),
        pos: stateCode(get(row, 'pos')),
        description: String(get(row, 'description') || ''),
        hsn: String(get(row, 'hsn') || ''),
        rate: amount(get(row, 'rate')),
        taxable: amount(get(row, 'taxable')),
        taxes: Object.fromEntries(
          ['cgst', 'sgst', 'igst', 'cess'].map((h) => [
            h,
            amount(get(row, h)) ?? 0,
          ]),
        ),
        total: amount(get(row, 'total')),
        warnings: [],
      };
      result.lineNumber = String(get(row, 'lineNumber') || '').trim();
      const kind = key(get(row, 'kind'));
      result.kind = ['creditnote', 'cn'].includes(kind)
        ? 'credit_note'
        : ['debitnote', 'dn'].includes(kind)
          ? 'debit_note'
          : 'invoice';
      if (result.total === undefined && result.taxable !== undefined) {
        result.total = addMoney(result.taxable, taxSum(result.taxes));
        result.warnings.push(
          'Total derived from taxable value and tax heads; confirm against the original.',
        );
      }
      if (result.rate === undefined && result.taxable > 0) {
        result.rate = money2(
          ((result.taxes.cgst + result.taxes.sgst + result.taxes.igst) * 100) /
            result.taxable,
        );
        result.warnings.push('GST rate inferred; confirm during review.');
      }
      if (index('itcAvailable') >= 0)
        result.itcAvailable = ![
          'n',
          'no',
          'false',
          'notavailable',
          'ineligible',
        ].includes(key(get(row, 'itcAvailable')));
      if (!result.number || !result.date || result.taxable === undefined)
        result.warnings.push('Required invoice fields are missing.');
      return result;
    });
}
export function assertSpreadsheetBudget(buffer: Buffer) {
  // Inspect the central-directory sizes before allowing a workbook ZIP to decompress.
  let entries = 0,
    total = 0;
  for (let i = 0; i <= buffer.length - 46; i++)
    if (buffer.readUInt32LE(i) === 0x02014b50) {
      entries++;
      total += buffer.readUInt32LE(i + 24);
      if (entries > 1000 || total > 40_000_000)
        throw new Error(
          'This spreadsheet expands beyond the safe 40 MB / 1,000 entry limit.',
        );
      const len =
        buffer.readUInt16LE(i + 28) +
        buffer.readUInt16LE(i + 30) +
        buffer.readUInt16LE(i + 32);
      i += 45 + len;
    }
  if (!entries) throw new Error('Invalid XLSX archive.');
}
export function assertImageBudget(buffer: Buffer, ext: string) {
  let width = 0,
    height = 0;
  if (ext === '.png' && buffer.length >= 24) {
    width = buffer.readUInt32BE(16);
    height = buffer.readUInt32BE(20);
  } else if (['.jpg', '.jpeg'].includes(ext)) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      while (buffer[offset] === 0xff) offset++;
      const marker = buffer[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const length = buffer.readUInt16BE(offset);
      if (length < 2 || offset + length > buffer.length) break;
      if (
        [
          0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
          0xce, 0xcf,
        ].includes(marker)
      ) {
        height = buffer.readUInt16BE(offset + 3);
        width = buffer.readUInt16BE(offset + 5);
        break;
      }
      offset += length;
    }
  }
  if (
    !width ||
    !height ||
    width * height > 20000000 ||
    width > 12000 ||
    height > 12000
  )
    throw new Error(
      'Use a valid JPG/PNG no larger than 20 megapixels or 12,000 pixels per side.',
    );
}
export async function spreadsheetRows(buffer: Buffer): Promise<any[][]> {
  assertSpreadsheetBudget(buffer);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer as any);
  const sheet = book.worksheets.find((s) => s.rowCount > 1);
  if (!sheet || sheet.rowCount > 5001 || sheet.columnCount > 100)
    throw new Error(
      'Use a worksheet with a header, at most 5,000 rows and 100 columns.',
    );
  const rows: any[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row) =>
    rows.push(
      (row.values as any[])
        .slice(1)
        .map((v) =>
          v instanceof Date
            ? v
            : v && typeof v === 'object'
              ? v.formula || v.hyperlink
                ? ''
                : v.text || v.richText?.map((t: any) => t.text).join('') || ''
              : v,
        ),
    ),
  );
  return rows;
}
export function textToCandidate(text: string, companyGSTIN = '') {
  const clean = text.replace(/\u0000/g, '').slice(0, 300000),
    lines = clean
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  const gstins = [
    ...new Set(
      clean
        .toUpperCase()
        .match(/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g) || [],
    ),
  ].filter((g) => g !== companyGSTIN);
  const find = (patterns: RegExp[]) => {
    for (const p of patterns) {
      const match = p.exec(clean);
      if (match) return match[1].trim();
    }
    return '';
  };
  const value = (label: string) => {
    const found = find([
      new RegExp(
        `(?:${label})(?:\\s*@?\\s*\\d+(?:\\.\\d+)?\\s*%)?[^\\n\\d]{0,25}([\\d,]+(?:\\.\\d{1,2})?)`,
        'i',
      ),
    ]);
    return found ? amount(found) : undefined;
  };
  const dateText = find([
    /(?:invoice\s*date|bill\s*date|dated)\s*[:.\-]?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4})/i,
  ]);
  const candidate: GSTRow = {
    number: find([
      /(?:invoice\s*(?:no\.?|number|#)|bill\s*no\.?)\s*[:.\-]?\s*([A-Z0-9][A-Z0-9/_.\-]{0,45})/i,
    ]),
    date: parseGSTDate(dateText),
    party:
      lines.find(
        (line) => !/tax\s*invoice|invoice|gstin|original/i.test(line),
      ) || '',
    gstin: gstins.find(validGSTIN) || gstins[0] || '',
    taxable: value(
      'taxable\\s*(?:value|amount)|pretax\\s*subtotal|sub\\s*total',
    ),
    taxes: {
      cgst: value('CGST(?:\\s*collected)?') || 0,
      sgst: value('SGST(?:\\s*collected)?|UTGST') || 0,
      igst: value('IGST(?:\\s*collected)?') || 0,
      cess: value('cess') || 0,
    },
    total: value('grand\\s*total|invoice\\s*total|total\\s*(?:amount|INR)'),
    pos: '',
    hsn: find([/(?:HSN\s*\/\s*SAC|HSN|SAC)\s*[:.\-]?\s*(\d{4,8})/i]),
    description: '',
    warnings: [
      'Extraction is a suggestion. Review every tax head, date, supplier and total against the original before saving.',
    ],
  };
  if (candidate.taxable > 0)
    candidate.rate = money2(
      ((candidate.taxes.cgst + candidate.taxes.sgst + candidate.taxes.igst) *
        100) /
        candidate.taxable,
    );
  if (gstins.length > 1)
    candidate.warnings.push(
      'Several party GSTINs were found. Confirm which belongs to the supplier/customer.',
    );
  if (
    !candidate.number ||
    !candidate.date ||
    candidate.taxable === undefined ||
    candidate.total === undefined
  )
    candidate.warnings.push(
      'Some required fields were not found and must be entered manually.',
    );
  return {
    candidates: [candidate],
    text: clean,
    method: 'PDF text / OCR suggestion',
  };
}
export function parseGST2BJSON(value: any): GSTRow[] {
  const root = value?.data || value,
    rows: GSTRow[] = [];
  const parseGroups = (groups: any[], kind: string) => {
    for (const supplier of groups || [])
      for (const inv of supplier.inv || supplier.nt || []) {
        const taxes = { ...zeroTax() },
          items = inv.items || inv.itms || [];
        for (const item of items.length ? items : [inv]) {
          const detail = item.itm_det || item;
          taxes.cgst = addMoney(taxes.cgst, detail.cgst ?? detail.camt ?? 0);
          taxes.sgst = addMoney(taxes.sgst, detail.sgst ?? detail.samt ?? 0);
          taxes.igst = addMoney(taxes.igst, detail.igst ?? detail.iamt ?? 0);
          taxes.cess = addMoney(taxes.cess, detail.cess ?? detail.csamt ?? 0);
        }
        const taxable = items.length
          ? items.reduce(
              (n: number, i: GSTRow) =>
                addMoney(n, (i.itm_det || i).txval || 0),
              0,
            )
          : money2(inv.txval || 0);
        rows.push({
          gstin: supplier.ctin || supplier.gstin || '',
          party: supplier.trdnm || supplier.legalnm || '',
          number: inv.inum || inv.nt_num || '',
          date: parseGSTDate(inv.dt || inv.idt || inv.nt_dt),
          taxable,
          taxes,
          total: money2(inv.val ?? addMoney(taxable, taxSum(taxes))),
          itcAvailable: !['N', 'NO'].includes(
            String(inv.itcavl || inv.itc_avl || '').toUpperCase(),
          ),
          kind: kind.includes('note')
            ? String(inv.ntty || inv.nt_ty || 'C').toUpperCase() === 'D'
              ? 'debit_note'
              : 'credit_note'
            : 'invoice',
          amended: ['amendment', 'amended_note'].includes(kind),
        });
      }
  };
  const data = root.docdata || root;
  parseGroups(data.b2b, 'invoice');
  parseGroups(data.b2ba, 'amendment');
  parseGroups(data.cdnr, 'note');
  parseGroups(data.cdnra, 'amended_note');
  if (!rows.length || rows.length > 5000)
    throw new Error(
      'No supported GSTR-2B B2B invoice/note rows found, or more than 5,000 rows. Import normalized CSV/XLSX if this GSTN statement uses a different structure.',
    );
  if (rows.some((r) => !r.number || !r.date || !validGSTIN(r.gstin)))
    throw new Error(
      'The statement contains incomplete invoice dates, numbers or supplier GSTINs. Review the original before importing.',
    );
  return rows;
}
export async function parseTabularFile(
  buffer: Buffer,
  ext: string,
  purpose = 'invoice',
) {
  if (ext === '.json' && purpose === '2b')
    return {
      candidates: parseGST2BJSON(JSON.parse(buffer.toString('utf8'))),
      method: 'GSTR-2B JSON',
      text: '',
    };
  const rows =
    ext === '.xlsx'
      ? await spreadsheetRows(buffer)
      : parseCSV(buffer.toString('utf8'));
  const candidates = rowsToCandidates(rows);
  return {
    candidates: purpose === '2b' ? candidates : groupInvoiceLines(candidates),
    method: ext === '.xlsx' ? 'Excel rows' : 'CSV rows',
    text: '',
  };
}
export function groupInvoiceLines(rows: GSTRow[]) {
  const groups = new Map<string, GSTRow[]>();
  for (const row of rows) {
    const k = `${row.gstin || row.party}:${row.number}:${row.date}`;
    const list = groups.get(k) || [];
    list.push(row);
    groups.set(k, list);
  }
  return [...groups.values()].flatMap((group) => {
    if (group.length === 1 || group.some((r) => !r.lineNumber)) return group;
    if (new Set(group.map((r) => r.lineNumber)).size !== group.length)
      throw new Error(
        `Invoice ${group[0].number}: repeated lineNumber values. Correct duplicate spreadsheet rows.`,
      );
    const first = group[0],
      taxable = addMoney(...group.map((r) => r.taxable)),
      taxes = Object.fromEntries(
        ['cgst', 'sgst', 'igst', 'cess'].map((h) => [
          h,
          addMoney(...group.map((r) => r.taxes[h])),
        ]),
      );
    const calculated = addMoney(taxable, taxSum(taxes)),
      repeatedTotal =
        group.every((r) => r.total === first.total) &&
        Math.abs(calculated - first.total) < 0.02;
    return [
      {
        ...first,
        taxable,
        taxes,
        total: repeatedTotal
          ? first.total
          : addMoney(...group.map((r) => r.total)),
        items: group.map((r) => ({
          description: r.description,
          hsn: r.hsn,
          rate: r.rate,
          taxable: r.taxable,
          taxes: r.taxes,
        })),
        warnings: [
          ...first.warnings,
          `${group.length} explicitly numbered lines grouped. Review all line rates and document totals.`,
        ],
      },
    ];
  });
}
