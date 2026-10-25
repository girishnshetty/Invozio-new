import Decimal from 'decimal.js';

Decimal.set({ precision: 36, rounding: Decimal.ROUND_HALF_UP });
export type GSTRow = Record<string, any>;
export const taxHeads = ['cgst', 'sgst', 'igst', 'cess'] as const;
export type TaxHead = (typeof taxHeads)[number];
export type TaxHeads = Record<TaxHead, number>;
export const zeroTax = (): TaxHeads => ({ cgst: 0, sgst: 0, igst: 0, cess: 0 });
export function decimal(value: any = 0) {
  const n = new Decimal(
    value === '' || value === undefined || value === null ? 0 : value,
  );
  if (!n.isFinite() || n.abs().gt('100000000000'))
    throw new Error(
      'Amounts must be finite and no greater than INR 100 billion.',
    );
  return n;
}
export const money2 = (value: any) =>
  decimal(value).toDecimalPlaces(2).toNumber();
export const addMoney = (...values: any[]) =>
  values
    .reduce((sum: Decimal, value) => sum.plus(decimal(value)), new Decimal(0))
    .toDecimalPlaces(2)
    .toNumber();
export const taxSum = (heads: Partial<TaxHeads>) =>
  addMoney(...taxHeads.map((h) => heads[h] || 0));
export const addTax = (...values: Partial<TaxHeads>[]): TaxHeads =>
  Object.fromEntries(
    taxHeads.map((h) => [h, addMoney(...values.map((v) => v[h] || 0))]),
  ) as TaxHeads;
export const scaleTax = (heads: TaxHeads, sign: number): TaxHeads =>
  Object.fromEntries(
    taxHeads.map((h) => [h, money2(decimal(heads[h]).times(sign))]),
  ) as TaxHeads;
export function readTax(value: GSTRow = {}, suffix = ''): TaxHeads {
  return Object.fromEntries(
    taxHeads.map((h) => [h, money2(value[`${h}${suffix}`] || 0)]),
  ) as TaxHeads;
}
export const validGSTDate = (s: any): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(String(s)) &&
  !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const normaliseInvoiceNumber = (value: any) =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
export function gstinChecksum(base: string): string {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0,
    factor = 2;
  for (let i = base.length - 1; i >= 0; i--) {
    const value = chars.indexOf(base[i]);
    if (value < 0) return '';
    const product = value * factor;
    sum += Math.floor(product / 36) + (product % 36);
    factor = factor === 2 ? 1 : 2;
  }
  return chars[(36 - (sum % 36)) % 36];
}
export function validGSTIN(value: any): boolean {
  const v = String(value || '')
    .trim()
    .toUpperCase();
  return (
    /^(?:0[1-9]|[12]\d|3[0-8]|97|99)[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(
      v,
    ) && gstinChecksum(v.slice(0, 14)) === v[14]
  );
}
export function stateCode(value: any): string {
  const s = String(value || '').trim();
  return /^\d{2}$/.test(s) ? s : /\((\d{2})\)\s*$/.exec(s)?.[1] || '';
}
export function financialYear(date: string): string {
  if (!validGSTDate(date)) throw new Error('Choose a valid date.');
  const y = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
  return `${y}-${String(y + 1).slice(2)}`;
}
export function gstPeriod(input: GSTRow = {}) {
  const today = new Date().toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  });
  const fy = String(input.fy || financialYear(today)),
    year = Number(fy.slice(0, 4));
  if (!/^20\d{2}-\d{2}$/.test(fy) || Number(fy.slice(-2)) !== (year + 1) % 100)
    throw new Error('Choose a financial year such as 2026-27.');
  const kind = input.kind === 'month' ? 'month' : 'quarter';
  const month = Number(input.month || today.slice(5, 7)),
    quarter = Number(
      input.quarter ||
        Math.floor(((Number(today.slice(5, 7)) + 8) % 12) / 3) + 1,
    );
  if (
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12 ||
    !Number.isInteger(quarter) ||
    quarter < 1 ||
    quarter > 4
  )
    throw new Error('Choose a valid month or financial-year quarter.');
  const firstMonth = kind === 'month' ? month : [4, 7, 10, 1][quarter - 1],
    firstYear = firstMonth < 4 ? year + 1 : year;
  const start = `${firstYear}-${String(firstMonth).padStart(2, '0')}-01`,
    end = new Date(
      Date.UTC(firstYear, firstMonth - 1 + (kind === 'month' ? 1 : 3), 0),
    )
      .toISOString()
      .slice(0, 10);
  return {
    fy,
    kind,
    month: kind === 'month' ? month : undefined,
    quarter: kind === 'quarter' ? quarter : undefined,
    start,
    end,
    key: kind === 'month' ? `${fy}:M${month}` : `${fy}:Q${quarter}`,
    label: kind === 'month' ? start.slice(0, 7) : `${fy} · Q${quarter}`,
  };
}
export function gstCalculator(input: GSTRow) {
  const rate = decimal(input.rate),
    amount = decimal(input.amount),
    cessRate = decimal(input.cessRate || 0);
  if (
    rate.lt(0) ||
    rate.gt(100) ||
    amount.lt(0) ||
    cessRate.lt(0) ||
    cessRate.gt(100)
  )
    throw new Error(
      'Enter a positive amount and tax percentages from 0 to 100.',
    );
  const taxable = input.inclusive
    ? amount.div(new Decimal(1).plus(rate.plus(cessRate).div(100)))
    : amount;
  const base = money2(taxable),
    gst = money2(taxable.times(rate).div(100)),
    cess = money2(taxable.times(cessRate).div(100));
  const heads = input.interstate
    ? { ...zeroTax(), igst: gst, cess }
    : {
        ...zeroTax(),
        cgst: money2(decimal(gst).div(2)),
        sgst: money2(decimal(gst).minus(money2(decimal(gst).div(2)))),
        cess,
      };
  return {
    taxable: base,
    rate: rate.toNumber(),
    ...heads,
    total: addMoney(base, taxSum(heads)),
    explanation: input.inclusive
      ? 'Taxable value = inclusive amount / (1 + GST%/100 + ad-valorem cess%/100).'
      : 'GST and ad-valorem cess are calculated on the taxable value. Actual statutory rates must be selected by the business.',
  };
}

export const gstCollections = [
  'gst_registrations',
  'gst_invoice_meta',
  'gst_uploads',
  'gst_reconciliations',
  'gst_entries',
  'gst_returns',
  'gst_events',
  'gst_migrations',
];
export function migrateGSTCollections(
  db: Record<string, GSTRow[]>,
  timestamp: string,
) {
  let changed = false;
  for (const name of gstCollections)
    if (!db[name]) {
      db[name] = [];
      changed = true;
    }
  if (!db.gst_migrations.some((r) => r.id === 'gst-v1')) {
    db.gst_migrations.push({
      id: 'gst-v1',
      version: 1,
      appliedAt: timestamp,
      collections: gstCollections,
    });
    changed = true;
  }
  return changed;
}
export function gstRegistrations(
  db: Record<string, GSTRow[]>,
  orgId: string,
): GSTRow[] {
  const org = db.organisations.find((o) => o.id === orgId);
  if (!org) throw new Error('Workspace not found.');
  const stored = (db.gst_registrations || [])
    .filter((r) => r.orgId === orgId)
    .map((r) => ({ ...r, id: r.registrationId || r.id }));
  return [
    ...(stored.some((r) => r.id === 'primary')
      ? []
      : [
          {
            id: 'primary',
            orgId,
            name: org.name,
            gstin: org.gstin || '',
            scheme: 'monthly',
            rule86B: 'not_assessed',
            inferred: true,
          },
        ]),
    ...stored,
  ];
}
export function gstRegistration(
  db: Record<string, GSTRow[]>,
  orgId: string,
  registrationId = 'primary',
) {
  const found = gstRegistrations(db, orgId).find(
    (r) => r.id === registrationId,
  );
  if (!found) throw new Error('GST registration not found in this business.');
  return found;
}
export function gstRecordLocked(
  db: Record<string, GSTRow[]>,
  orgId: string,
  invoiceId: string,
): boolean {
  return (db.gst_returns || []).some(
    (r) =>
      r.orgId === orgId &&
      ['Filed', 'Amended'].includes(r.status) &&
      [
        ...(r.snapshot?.documents || []),
        ...(r.snapshot?.itcDetails || []),
      ].some((d: GSTRow) => d.invoiceId === invoiceId),
  );
}

/** Rule 88A: IGST first; no CGST/SGST cross-use; cess only against cess. RCM is excluded here. */
export function utiliseITC(
  liability: TaxHeads,
  available: TaxHeads,
  reservedCash = zeroTax(),
) {
  const due = Object.fromEntries(
    taxHeads.map((h) => [
      h,
      Math.max(0, money2(decimal(liability[h]).minus(reservedCash[h]))),
    ]),
  ) as TaxHeads;
  const credit = { ...available },
    steps: GSTRow[] = [];
  const apply = (from: TaxHead, to: TaxHead) => {
    const amount = Math.min(Math.max(0, credit[from]), Math.max(0, due[to]));
    if (amount) {
      credit[from] = money2(decimal(credit[from]).minus(amount));
      due[to] = money2(decimal(due[to]).minus(amount));
      steps.push({ from, to, amount });
    }
  };
  apply('igst', 'igst');
  const shortfall = (h: 'cgst' | 'sgst') =>
    Math.max(0, money2(decimal(due[h]).minus(credit[h])));
  const order: ('cgst' | 'sgst')[] =
    shortfall('cgst') >= shortfall('sgst')
      ? ['cgst', 'sgst']
      : ['sgst', 'cgst'];
  for (const head of order) {
    const amount = Math.min(credit.igst, shortfall(head));
    if (amount) {
      credit.igst = money2(decimal(credit.igst).minus(amount));
      due[head] = money2(decimal(due[head]).minus(amount));
      steps.push({ from: 'igst', to: head, amount });
    }
  }
  apply('igst', 'cgst');
  apply('igst', 'sgst');
  apply('cgst', 'cgst');
  apply('sgst', 'sgst');
  apply('cgst', 'igst');
  apply('sgst', 'igst');
  apply('cess', 'cess');
  return {
    steps,
    utilised: money2(steps.reduce((n, s) => addMoney(n, s.amount), 0)),
    cashBeforeRCM: addTax(due, reservedCash),
    excessITC: credit,
  };
}

export const itcCheckKeys = [
  'invoiceHeld',
  'goodsReceived',
  'businessUse',
  'supplierCompliance',
  'notBlocked',
  'withinTimeLimit',
  'paymentCondition',
] as const;
export function eligibleITC(
  meta: GSTRow,
  doc: GSTRow,
): { eligible: boolean; reason: string } {
  if (meta.itcStatus !== 'eligible')
    return {
      eligible: false,
      reason:
        meta.itcStatus === 'ineligible'
          ? meta.reason || 'Marked ineligible after review'
          : 'Pending eligibility review',
    };
  if (!itcCheckKeys.every((key) => meta.checks?.[key] === true))
    return {
      eligible: false,
      reason:
        'Section 16 / blocked-credit and payment conditions are not all confirmed',
    };
  if (
    !validGSTIN(doc.partyGSTIN) &&
    !['import', 'rcm', 'isd'].includes(meta.exception)
  )
    return {
      eligible: false,
      reason:
        'A valid supplier GSTIN or a documented statutory exception is required',
    };
  if (!(
    meta.in2B === true ||
    (['import', 'rcm', 'isd'].includes(meta.exception) &&
      String(meta.evidence || '').trim().length >= 8)
  ))
    return {
      eligible: false,
      reason: 'GSTR-2B confirmation or statutory-exception evidence is missing',
    };
  if (
    doc.reverseCharge &&
    !(meta.rcmPaid === true && String(meta.evidence || '').trim().length >= 8)
  )
    return {
      eligible: false,
      reason: 'Reverse-charge tax payment must be separately confirmed',
    };
  return {
    eligible: true,
    reason:
      meta.reason ||
      'Conditions explicitly confirmed by reviewer; not a GST Portal verification',
  };
}

export function gstDocuments(
  db: Record<string, GSTRow[]>,
  orgId: string,
  registrationId = 'primary',
) {
  const reg = gstRegistration(db, orgId, registrationId),
    result: GSTRow[] = [];
  const metaFor = (id: string) =>
    (db.gst_invoice_meta || []).find(
      (m) =>
        m.orgId === orgId &&
        m.invoiceId === id &&
        (!m.documentId || m.documentId === `invoice:${id}`),
    ) || {};
  const build = (invoice: GSTRow, note?: GSTRow, entry?: GSTRow) => {
    const parentMeta = metaFor(invoice.id),
      sourceKey = `${entry ? 'entry' : note ? 'credit' : 'invoice'}:${(entry || note || invoice).id}`;
    const noteMeta = (db.gst_invoice_meta || []).find(
      (m) => m.orgId === orgId && m.documentId === sourceKey,
    );
    const meta =
      entry || note
        ? {
            ...parentMeta,
            iffPeriod: '',
            iffReference: '',
            itcStatus: 'pending',
            in2B: false,
            checks: {},
            evidence: '',
            exception: '',
            rcmPaid: false,
            claimDate: undefined,
            ...noteMeta,
          }
        : parentMeta;
    if (
      (meta.registrationId || invoice.gstRegistrationId || 'primary') !==
      registrationId
    )
      return;
    const direction = invoice.type === 'purchase_order' ? 'purchase' : 'sale',
      items = note?.items || entry?.items || invoice.items || [],
      source = entry || note || invoice;
    const date = source.date || invoice.invoiceDate,
      kind = note
        ? 'credit_note'
        : entry?.kind === 'debit_note'
          ? 'debit_note'
          : entry?.kind === 'credit_note'
            ? 'credit_note'
            : 'invoice';
    const taxes = readTax(source, 'Total'),
      taxable = money2(source.subtotal || 0),
      total = money2(
        source.grandTotal ?? source.total ?? invoice.grandTotal ?? 0,
      );
    const number =
      source.number ||
      (direction === 'purchase'
        ? invoice.supplierInvoiceNo || meta.documentNumber
        : '') ||
      invoice.invoiceNo;
    const row: GSTRow = {
      id: `${entry ? 'entry' : note ? 'credit' : 'invoice'}:${source.id}`,
      invoiceId: invoice.id,
      sourceId: source.id,
      date,
      number,
      direction,
      kind,
      sign: kind === 'credit_note' ? -1 : 1,
      taxable,
      taxes,
      total,
      items,
      party: invoice.customerDetails?.customerName || '',
      partyGSTIN: String(invoice.customerDetails?.gstin || '')
        .trim()
        .toUpperCase(),
      pos: stateCode(meta.placeOfSupply || invoice.placeOfSupply),
      supplyType: meta.supplyType || invoice.gstSupplyType || 'regular',
      reverseCharge: meta.reverseCharge ?? invoice.reverseCharge ?? false,
      meta,
      registrationId,
      included:
        invoice.status !== 'Cancelled' &&
        !['draft', 'review'].includes(invoice.workflow || 'approved'),
      status: invoice.status,
      workflow: invoice.workflow || 'approved',
      issues: [],
      createdAt: source.createdAt || invoice.createdAt || '',
    };
    if (!row.included)
      row.excludedReason =
        invoice.status === 'Cancelled' ? 'Cancelled' : 'Draft / under review';
    if (!validGSTDate(date)) {
      row.issues.push('Invalid invoice date');
      row.included = false;
      row.excludedReason = 'Invalid date';
    }
    if (!number) row.issues.push('Invoice number is missing');
    if (row.partyGSTIN && !validGSTIN(row.partyGSTIN))
      row.issues.push('Party GSTIN format or checksum is invalid');
    if (invoice.gstIssuerGSTIN && invoice.gstIssuerGSTIN !== reg.gstin)
      row.issues.push(
        'Recorded issuer GSTIN differs from the selected registration',
      );
    if (!row.pos && !row.supplyType.startsWith('export'))
      row.issues.push('Place-of-supply state code is missing');
    if (
      Math.abs(
        decimal(taxable)
          .plus(taxSum(taxes))
          .plus(source.roundOff || 0)
          .minus(total)
          .toNumber(),
      ) > 0.02
    )
      row.issues.push(
        'Taxable value, GST, cess and round-off do not match the document total',
      );
    if (taxHeads.some((h) => taxes[h] < 0) || taxable < 0)
      row.issues.push(
        'Negative document amounts need an explicit credit or amendment',
      );
    const sumLines = money2(
      items.reduce(
        (sum: Decimal, item: GSTRow) => sum.plus(decimal(item.amount || 0)),
        new Decimal(0),
      ),
    );
    if (Math.abs(decimal(sumLines).minus(taxable).toNumber()) > 0.02)
      row.issues.push('Taxable total differs from line items');
    if (
      !items.length ||
      items.some(
        (item: GSTRow) =>
          !/^\d{4}(?:\d{2}){0,2}$/.test(String(item.hsnSac || '')),
      )
    )
      row.issues.push('Review HSN/SAC codes');
    if (
      items.some(
        (item: GSTRow) =>
          Math.abs(
            decimal(item.amount || 0)
              .times(item.gstRate || 0)
              .div(100)
              .minus(addMoney(item.cgst || 0, item.sgst || 0, item.igst || 0))
              .toNumber(),
          ) > 0.03,
      )
    )
      row.issues.push(
        'Recorded GST differs from the item rate; review the original invoice',
      );
    const supplierState =
        direction === 'sale'
          ? reg.gstin?.slice(0, 2)
          : row.partyGSTIN.slice(0, 2),
      special = /^(export|sez)/.test(row.supplyType);
    if (
      !special &&
      supplierState &&
      row.pos &&
      (supplierState === row.pos
        ? taxes.igst > 0
        : taxes.cgst > 0 || taxes.sgst > 0)
    )
      row.issues.push(
        'Tax heads conflict with the supplier state / place of supply',
      );
    if (
      [
        'exempt',
        'nil',
        'non_gst',
        'export_without_tax',
        'sez_without_tax',
      ].includes(row.supplyType) &&
      taxSum(taxes) > 0
    )
      row.issues.push('This supply classification conflicts with recorded tax');
    if (
      row.meta.iffPeriod &&
      (!/^\d{4}-\d{2}$/.test(row.meta.iffPeriod) ||
        String(row.meta.iffReference || '').length < 8)
    )
      row.issues.push('IFF furnishing needs a period and reference');
    result.push(row);
  };
  const safeBuild = (invoice: GSTRow, note?: GSTRow, entry?: GSTRow) => {
    try {
      build(invoice, note, entry);
    } catch {
      if (
        (metaFor(invoice.id).registrationId ||
          invoice.gstRegistrationId ||
          'primary') === registrationId
      )
        result.push({
          id: `invalid:${entry?.id || note?.id || invoice.id}`,
          invoiceId: invoice.id,
          sourceId: entry?.id || note?.id || invoice.id,
          number: entry?.number || note?.number || invoice.invoiceNo,
          date: entry?.date || note?.date || invoice.invoiceDate,
          direction: invoice.type === 'purchase_order' ? 'purchase' : 'sale',
          kind: entry?.kind || (note ? 'credit_note' : 'invoice'),
          sign: 1,
          taxable: 0,
          total: 0,
          taxes: zeroTax(),
          items: [],
          party: invoice.customerDetails?.customerName || '',
          partyGSTIN: invoice.customerDetails?.gstin || '',
          meta: metaFor(invoice.id),
          included: false,
          excludedReason: 'Invalid numeric data',
          issues: [
            'Invalid numeric data; correct the source document before preparing a return',
          ],
          createdAt: invoice.createdAt || '',
        });
    }
  };
  for (const invoice of db.invoices.filter(
    (i) =>
      i.orgId === orgId &&
      (!i.type || ['invoice', 'purchase_order'].includes(i.type)),
  ))
    safeBuild(invoice);
  for (const note of db.credit_notes.filter((n) => n.orgId === orgId)) {
    const parent = db.invoices.find(
      (i) => i.id === note.invoiceId && i.orgId === orgId,
    );
    if (parent) safeBuild(parent, note);
  }
  for (const entry of (db.gst_entries || []).filter(
    (e) =>
      e.orgId === orgId &&
      ['credit_note', 'debit_note'].includes(e.kind) &&
      !e.reversedBy,
  )) {
    const parent = db.invoices.find(
      (i) => i.id === entry.invoiceId && i.orgId === orgId,
    );
    if (parent) safeBuild(parent, undefined, entry);
  }
  const seen = new Map<string, GSTRow>();
  for (const row of [...result].sort(
    (a, b) =>
      a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  )) {
    const key = `${row.direction}:${row.kind}:${row.direction === 'sale' ? 'outward' : row.partyGSTIN || row.party.toUpperCase()}:${normaliseInvoiceNumber(row.number)}:${validGSTDate(row.date) ? financialYear(row.date) : row.date}`;
    if (row.included && seen.has(key)) {
      row.included = false;
      row.duplicateOf = seen.get(key)!.id;
      row.excludedReason = 'Duplicate';
      row.issues.push(`Duplicate of ${seen.get(key)!.number}`);
    } else if (row.included) seen.set(key, row);
  }
  return result;
}

export const portalSchemaStatus = {
  available: false,
  reason:
    'No versioned official GSTN JSON schema has been bundled and validated for this tax period. Use the working reports and official offline utility; portal JSON export is disabled.',
  officialURL: 'https://www.gst.gov.in/download/returns',
};

export function calculateGST(
  db: Record<string, GSTRow[]>,
  orgId: string,
  registrationId: string,
  input: GSTRow,
) {
  const registration = gstRegistration(db, orgId, registrationId),
    period = gstPeriod(input),
    all = gstDocuments(db, orgId, registrationId);
  const within = (date: string) => date >= period.start && date <= period.end;
  const documents = all.filter((d) => within(d.date) || !validGSTDate(d.date)),
    active = documents.filter((d) => d.included),
    sales = active.filter((d) => d.direction === 'sale'),
    purchases = active.filter((d) => d.direction === 'purchase');
  const entries = (db.gst_entries || []).filter(
    (e) =>
      e.orgId === orgId &&
      e.registrationId === registrationId &&
      within(e.date) &&
      !e.reversedBy,
  );
  const sumDocs = (rows: GSTRow[]) =>
    rows.reduce(
      (sum, row) => addTax(sum, scaleTax(row.taxes, row.sign)),
      zeroTax(),
    );
  const taxableSum = (rows: GSTRow[]) =>
    rows.reduce(
      (sum, row) => addMoney(sum, decimal(row.taxable).times(row.sign)),
      0,
    );
  const warnings: string[] = [],
    blockers: GSTRow[] = [];
  if (!validGSTIN(registration.gstin))
    blockers.push({
      scope: 'all',
      message:
        'The business GSTIN is missing or its checksum is invalid. Configure the registration before approving a return.',
    });
  for (const d of documents.filter(
    (d) =>
      d.included || d.duplicateOf || /^Invalid/.test(d.excludedReason || ''),
  ))
    for (const message of d.issues)
      blockers.push({
        scope: message.includes('HSN') ? 'GSTR-1' : 'all',
        documentId: d.id,
        message: `${d.number}: ${message}`,
      });
  let eligible = zeroTax(),
    pending = zeroTax(),
    ineligible = zeroTax();
  const itcDetails: GSTRow[] = [];
  const reconciliationMatches = (db.gst_reconciliations || [])
    .filter(
      (r) =>
        r.orgId === orgId &&
        r.registrationId === registrationId &&
        !r.superseded,
    )
    .flatMap((r) => r.matches || []);
  const needsReconciliationReview = (documentId: string) => {
    const match = reconciliationMatches.find(
      (m: GSTRow) => m.documentId === documentId,
    );
    return !!match && match.status !== 'Matched' && !match.review?.accepted;
  };
  for (const d of all.filter((d) => d.included && d.direction === 'purchase')) {
    const parent =
      d.kind === 'invoice'
        ? undefined
        : all.find((p) => p.invoiceId === d.invoiceId && p.kind === 'invoice');
    const claimDate =
      d.kind === 'invoice'
        ? d.meta.claimDate || d.date
        : [d.date, d.meta.claimDate || '', parent?.meta.claimDate || '']
            .sort()
            .at(-1)!;
    if (!within(claimDate)) continue;
    const check = eligibleITC(d.meta, d),
      signed = scaleTax(d.taxes, d.sign);
    const reconciled = [...(db.gst_reconciliations || [])]
      .filter(
        (r) =>
          r.orgId === orgId &&
          r.registrationId === registrationId &&
          !r.superseded,
      )
      .flatMap((r) => r.matches || [])
      .find((m: GSTRow) => m.documentId === d.id);
    const unresolved =
      reconciled &&
      reconciled.status !== 'Matched' &&
      !reconciled.review?.accepted;
    const claimedBefore =
      parent &&
      (db.gst_returns || []).some(
        (r) =>
          r.orgId === orgId &&
          r.type === 'GSTR-3B' &&
          ['Filed', 'Amended'].includes(r.status) &&
          r.snapshot?.itcDetails?.some(
            (i: GSTRow) =>
              i.documentId === parent.id && i.state === 'Eligible after review',
          ),
      );
    const parentVerified =
      parent?.included &&
      !parent.issues.length &&
      eligibleITC(parent.meta, parent).eligible &&
      (!needsReconciliationReview(parent.id) ||
        (parent.meta.exception && parent.meta.evidence));
    const requiredReversal =
      d.kind === 'credit_note' &&
      (parentVerified || claimedBefore) &&
      !d.issues.length;
    const valid =
      requiredReversal ||
      (check.eligible &&
        !d.issues.length &&
        (!unresolved || (d.meta.exception && d.meta.evidence)));
    if (valid) eligible = addTax(eligible, signed);
    else if (d.meta.itcStatus === 'ineligible')
      ineligible = addTax(ineligible, signed);
    else pending = addTax(pending, signed);
    itcDetails.push({
      documentId: d.id,
      invoiceId: d.invoiceId,
      number: d.number,
      claimDate,
      taxes: signed,
      state: requiredReversal
        ? 'Credit-note reversal of verified ITC'
        : valid
          ? 'Eligible after review'
          : d.meta.itcStatus === 'ineligible'
            ? 'Ineligible ITC'
            : 'Pending verification',
      reason: requiredReversal
        ? 'Reduces previously verified purchase credit; a credit note never grants new ITC.'
        : d.issues.length
          ? d.issues.join('; ')
          : unresolved
            ? 'Unresolved GSTR-2B discrepancy'
            : check.reason,
    });
  }
  const sumEntries = (kind: string) =>
    entries
      .filter(
        (e) =>
          e.kind === kind &&
          (kind !== 'opening_credit' || e.date === period.start),
      )
      .reduce((sum, e) => addTax(sum, e.taxes || zeroTax()), zeroTax());
  if (
    entries.some((e) => e.kind === 'opening_credit' && e.date !== period.start)
  )
    warnings.push(
      'Opening credits inside this period are excluded: only the balance at the selected period start is used. Review monthly carry-forwards separately.',
    );
  const openingITC = sumEntries('opening_credit'),
    reversals = sumEntries('itc_reversal'),
    liabilityAdjustments = sumEntries('liability_adjustment'),
    payments = sumEntries('cash_payment');
  const amendments = entries.filter((e) => e.kind === 'amendment'),
    amendmentTaxes = amendments.reduce(
      (sum, e) => addTax(sum, e.taxes || zeroTax()),
      zeroTax(),
    );
  const outward = sumDocs(sales.filter((d) => !d.reverseCharge)),
    purchaseGST = sumDocs(purchases),
    reverseCharge = addTax(
      sumDocs(purchases.filter((d) => d.reverseCharge)),
      sumEntries('reverse_charge'),
    );
  const rawLiability = addTax(outward, liabilityAdjustments, amendmentTaxes),
    negativeLiability = zeroTax(),
    normalLiability = zeroTax(),
    available = zeroTax(),
    reversalShortfall = zeroTax();
  for (const h of taxHeads) {
    normalLiability[h] = Math.max(0, rawLiability[h]);
    negativeLiability[h] = Math.max(0, -rawLiability[h]);
    const net = addMoney(openingITC[h], eligible[h], -reversals[h]);
    available[h] = Math.max(0, net);
    reversalShortfall[h] = Math.max(0, -net);
  }
  if (
    period.end >= '2021-01-01' &&
    (registration.rule86B === 'not_assessed' || !registration.rule86B)
  )
    blockers.push({
      scope: 'GSTR-3B',
      message:
        'Assess Rule 86B / cash-payment restrictions in the registration profile. The estimate does not assume an exemption.',
    });
  const reservedCash = zeroTax();
  if (registration.rule86B === 'applies' && period.end >= '2021-01-01') {
    const months = new Set(sales.map((d) => d.date.slice(0, 7)));
    for (const month of months) {
      if (month < '2021-01') continue;
      const rows = sales.filter(
        (d) =>
          d.date.startsWith(month) &&
          !d.reverseCharge &&
          ![
            'nil',
            'exempt',
            'non_gst',
            'export_without_tax',
            'export_with_tax',
            'sez_without_tax',
            'sez_with_tax',
          ].includes(d.supplyType),
      );
      if (taxableSum(rows) > 5000000) {
        const monthly = sumDocs(rows);
        for (const h of ['cgst', 'sgst', 'igst'] as TaxHead[])
          reservedCash[h] = addMoney(
            reservedCash[h],
            decimal(Math.max(0, monthly[h]))
              .times('.01')
              .toDecimalPlaces(2, Decimal.ROUND_UP),
          );
      }
    }
  }
  for (const h of taxHeads)
    reservedCash[h] = Math.min(reservedCash[h], normalLiability[h]);
  const utilisation = utiliseITC(normalLiability, available, reservedCash),
    netLiability = addTax(
      utilisation.cashBeforeRCM,
      reverseCharge,
      reversalShortfall,
    ),
    additionalCash = zeroTax(),
    excessCash = zeroTax();
  for (const h of taxHeads) {
    additionalCash[h] = Math.max(0, addMoney(netLiability[h], -payments[h]));
    excessCash[h] = Math.max(0, addMoney(payments[h], -netLiability[h]));
  }
  if (period.start < '2019-04-01')
    blockers.push({
      scope: 'all',
      message:
        'The utilization engine supports the Rule 88A period from April 2019 onward. Earlier periods require a different ruleset.',
    });
  const threshold = period.start >= '2024-08-01' ? 100000 : 250000;
  const sections: Record<string, GSTRow[]> = {
    B2B: [],
    B2CL: [],
    B2CS: [],
    CDNR: [],
    CDNUR: [],
    EXP: [],
    SEZ: [],
    NIL: [],
    HSN_B2B: [],
    HSN_B2C: [],
    DOCS: [],
    AMENDMENTS: amendments,
    ADVANCES: [],
    IFF_ALREADY_FURNISHED: [],
    ECO: [],
  };
  const hsn = new Map<string, GSTRow>();
  for (const d of sales) {
    const inIFF =
      registration.scheme === 'qrmp' &&
      period.kind === 'quarter' &&
      d.meta.iffPeriod &&
      d.meta.iffReference &&
      d.meta.iffPeriod >= period.start.slice(0, 7) &&
      d.meta.iffPeriod < period.end.slice(0, 7) &&
      validGSTIN(d.partyGSTIN);
    if (inIFF) sections.IFF_ALREADY_FURNISHED.push(d);
    let section =
      d.kind !== 'invoice'
        ? d.partyGSTIN
          ? 'CDNR'
          : 'CDNUR'
        : /export/.test(d.supplyType)
          ? 'EXP'
          : /sez/.test(d.supplyType)
            ? 'SEZ'
            : ['nil', 'exempt', 'non_gst'].includes(d.supplyType)
              ? 'NIL'
              : d.partyGSTIN
                ? 'B2B'
                : d.pos !== registration.gstin?.slice(0, 2) &&
                    d.total > (d.date >= '2024-08-01' ? 100000 : 250000)
                  ? 'B2CL'
                  : 'B2CS';
    if (!inIFF) sections[section].push(d);
    if (d.meta.ecoGSTIN) sections.ECO.push(d);
    for (const item of d.items) {
      const group = d.partyGSTIN ? 'B2B' : 'B2C',
        key = `${group}:${item.hsnSac}:${item.gstRate}`;
      const old = hsn.get(key) || {
        group,
        hsnSac: item.hsnSac,
        gstRate: Number(item.gstRate || 0),
        taxable: 0,
        quantity: 0,
        taxes: zeroTax(),
      };
      old.taxable = addMoney(
        old.taxable,
        decimal(item.amount || 0).times(d.sign),
      );
      old.quantity = decimal(old.quantity)
        .plus(decimal(item.quantity || 0).times(d.sign))
        .toDecimalPlaces(3)
        .toNumber();
      old.taxes = addTax(old.taxes, scaleTax(readTax(item), d.sign));
      hsn.set(key, old);
    }
  }
  for (const row of hsn.values()) sections[`HSN_${row.group}`].push(row);
  for (const kind of ['invoice', 'credit_note', 'debit_note']) {
    const issued = documents.filter(
      (d) =>
        d.direction === 'sale' &&
        d.kind === kind &&
        d.workflow !== 'draft' &&
        !d.duplicateOf,
    );
    if (issued.length)
      sections.DOCS.push({
        kind,
        from: issued.map((d) => d.number).sort()[0],
        to: issued
          .map((d) => d.number)
          .sort()
          .at(-1),
        issued: issued.length,
        cancelled: issued.filter((d) => d.status === 'Cancelled').length,
        net: issued.filter((d) => d.status !== 'Cancelled').length,
      });
  }
  for (const entry of entries.filter((e) =>
    ['advance_received', 'advance_adjustment'].includes(e.kind),
  ))
    sections.ADVANCES.push(entry);
  for (const entry of sections.ADVANCES)
    if (
      !entries.some(
        (e) => e.kind === 'liability_adjustment' && e.advanceId === entry.id,
      )
    )
      blockers.push({
        scope: 'all',
        message: `Advance ${entry.reference}: record a linked, reviewed liability adjustment before approval.`,
      });
  if (amendments.length)
    warnings.push(
      'Amendments are working deltas linked to original documents; official section mapping must be reviewed in the GST offline utility.',
    );
  if (registration.scheme === 'qrmp' && period.kind === 'month')
    warnings.push(
      'QRMP monthly figures are working estimates; GSTR-1 / GSTR-3B preparation uses the quarter.',
    );
  warnings.push(
    'ITC eligibility is a reviewer attestation, not inferred from an upload or match. Interest, late fees, Rule 86A restrictions and other special statutory adjustments require separate review.',
  );
  const statementRow = (key: string, label: string, rows: GSTRow[]) => ({
    key,
    label,
    taxable: taxableSum(rows),
    taxes: sumDocs(rows),
  });
  const gstr3b = [
    statementRow(
      '3.1(a)',
      'Taxable outward supplies other than zero-rated, nil and exempt',
      sales.filter(
        (d) =>
          !d.reverseCharge &&
          ![
            'export_with_tax',
            'export_without_tax',
            'sez_with_tax',
            'sez_without_tax',
            'nil',
            'exempt',
            'non_gst',
          ].includes(d.supplyType),
      ),
    ),
    statementRow(
      '3.1(b)',
      'Zero-rated outward supplies',
      sales.filter((d) => /^(export|sez)/.test(d.supplyType)),
    ),
    statementRow(
      '3.1(c)',
      'Nil-rated and exempt outward supplies',
      sales.filter((d) => ['nil', 'exempt'].includes(d.supplyType)),
    ),
    {
      ...statementRow(
        '3.1(d)',
        'Inward supplies liable to reverse charge',
        purchases.filter((d) => d.reverseCharge),
      ),
      taxes: reverseCharge,
    },
    statementRow(
      '3.1(e)',
      'Non-GST outward supplies',
      sales.filter((d) => d.supplyType === 'non_gst'),
    ),
    {
      key: '4 working',
      label: 'Verified eligible ITC (not an upload/match inference)',
      taxable: 0,
      taxes: eligible,
    },
    {
      key: '4 reversals',
      label: 'Recorded ITC reversals',
      taxable: 0,
      taxes: reversals,
    },
    {
      key: '6 working',
      label: 'Cash liability after utilization, including RCM',
      taxable: 0,
      taxes: netLiability,
    },
    {
      key: 'Adjustments',
      label:
        'Unmapped liability/amendment deltas; review official section mapping',
      taxable: addMoney(...amendments.map((e) => e.taxableDelta || 0)),
      taxes: addTax(liabilityAdjustments, amendmentTaxes),
    },
  ];
  const interstateUnregistered = sales.filter(
    (d) =>
      !d.partyGSTIN &&
      d.pos !== registration.gstin?.slice(0, 2) &&
      d.supplyType === 'regular',
  );
  const gstr3bInterstate = [
    ...new Set(interstateUnregistered.map((d) => d.pos)),
  ].map((pos) => ({
    pos,
    taxable: taxableSum(interstateUnregistered.filter((d) => d.pos === pos)),
    taxes: sumDocs(interstateUnregistered.filter((d) => d.pos === pos)),
  }));
  const months = [...new Set(active.map((d) => d.date.slice(0, 7)))]
    .sort()
    .map((month) => ({
      month,
      sales: taxableSum(sales.filter((d) => d.date.startsWith(month))),
      purchases: taxableSum(purchases.filter((d) => d.date.startsWith(month))),
      outputGST: taxSum(
        sumDocs(
          sales.filter((d) => d.date.startsWith(month) && !d.reverseCharge),
        ),
      ),
    }));
  return {
    version: 'gst-working-v1',
    period,
    registration,
    portalSchema: portalSchemaStatus,
    rules: {
      b2clThreshold: threshold,
      hsnSplitRequired: period.start >= '2025-05-01',
      utilisation: 'Rule 88A',
      estimatesOnly: true,
    },
    documents,
    entries,
    itcDetails,
    sections,
    gstr3b,
    gstr3bInterstate,
    heads: {
      outward,
      purchaseGST,
      eligibleITC: eligible,
      pendingITC: pending,
      ineligibleITC: ineligible,
      openingITC,
      reversals,
      reverseCharge,
      liabilityAdjustments,
      amendmentTaxes,
      availableITC: available,
      reservedCash,
      netLiability,
      payments,
      additionalCash,
      excessCash,
      negativeLiability,
      reversalShortfall,
      excessITC: utilisation.excessITC,
    },
    utilisation: utilisation.steps,
    metrics: {
      taxableSales: addMoney(
        taxableSum(sales),
        ...amendments.map((e) => e.taxableDelta || 0),
      ),
      taxablePurchases: taxableSum(purchases),
      outputGST: taxSum(outward),
      purchaseGST: taxSum(purchaseGST),
      eligibleITC: taxSum(eligible),
      pendingITC: taxSum(pending),
      netLiability: taxSum(netLiability),
      additionalCash: taxSum(additionalCash),
      excessITC: taxSum(utilisation.excessITC),
    },
    blockers,
    warnings,
    months,
    explanations: [
      'Existing posted sales and purchases are read directly; draft, under-review, cancelled and duplicate documents do not add to liability.',
      'Linked sales credit notes reduce GST once in the credit-note period, without reducing the original invoice again.',
      'IGST credit pays IGST first; remaining IGST is allocated to CGST/SGST shortfalls before other credits. CGST and SGST are never cross-utilised; cess credit pays cess only.',
      'Reverse-charge liability and assessed Rule 86B minimum cash are cash-only. Recorded payments are applied by tax head; excess credit and excess cash remain separate.',
      'Opening credits and payment entries apply only to their recorded period; closing ITC is not silently carried into another return.',
    ],
  };
}

export function reconcileGST2B(
  documents: GSTRow[],
  statement: GSTRow[],
  tolerance = 0.01,
) {
  const key = (row: GSTRow) =>
    `${String(row.partyGSTIN || row.gstin || '').toUpperCase()}:${normaliseInvoiceNumber(row.number || row.invoiceNumber)}:${row.kind || 'invoice'}`;
  const purchases = documents.filter(
      (d) => d.direction === 'purchase' && (d.included || d.duplicateOf),
    ),
    groups = new Map<string, { books: GSTRow[]; statement: GSTRow[] }>();
  for (const [side, rows] of [
    ['books', purchases],
    ['statement', statement],
  ] as const)
    for (const row of rows) {
      const group = groups.get(key(row)) || { books: [], statement: [] };
      group[side].push(row);
      groups.set(key(row), group);
    }
  return [...groups.values()].map((group) => {
    const a = group.books[0],
      b = group.statement[0],
      variance =
        a && b
          ? {
              taxable: addMoney(a.taxable, -b.taxable),
              ...Object.fromEntries(
                taxHeads.map((h) => [
                  h,
                  addMoney(a.taxes[h], -(b.taxes?.[h] || 0)),
                ]),
              ),
            }
          : undefined;
    const status =
      group.books.length > 1 || group.statement.length > 1
        ? 'Duplicate'
        : !a
          ? 'Missing in Purchase Register'
          : !b
            ? 'Missing in GSTR-2B'
            : a.meta.itcStatus === 'ineligible' || b.itcAvailable === false
              ? 'Ineligible ITC'
              : a.date !== b.date || !validGSTIN(b.gstin || b.partyGSTIN)
                ? 'Needs Review'
                : Object.values(variance!).some(
                      (v) => Math.abs(Number(v)) > tolerance,
                    )
                  ? 'Amount Mismatch'
                  : 'Matched';
    return {
      id: key(a || b),
      documentId: a?.id,
      invoiceId: a?.invoiceId,
      number: a?.number || b?.number || b?.invoiceNumber,
      gstin: a?.partyGSTIN || b?.gstin || b?.partyGSTIN,
      book: a ? { date: a.date, taxable: a.taxable, taxes: a.taxes } : null,
      statement: b || null,
      variance,
      status,
    };
  });
}
