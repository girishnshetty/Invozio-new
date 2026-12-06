import { openPeriod } from '../../shared/premium';
import express from 'express';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  unlinkSync,
} from 'node:fs';
import { fork } from 'node:child_process';
import { isDraining, onDrain } from '../lifecycle';
import {
  ExpansionContext,
  apiRoute as route,
  textValue as text,
} from '../warehouses';
import { assertCommerceInvoice } from '../commerce';
import {
  addMoney,
  addTax,
  calculateGST,
  decimal,
  eligibleITC,
  financialYear,
  gstCalculator,
  gstDocuments,
  gstPeriod,
  gstRecordLocked,
  gstRegistration,
  gstRegistrations,
  GSTRow,
  itcCheckKeys,
  money2,
  normaliseInvoiceNumber,
  portalSchemaStatus,
  readTax,
  reconcileGST2B,
  stateCode,
  taxHeads,
  taxSum,
  validGSTDate,
  validGSTIN,
  zeroTax,
} from '../../shared/gst';
import { assertSpreadsheetBudget, assertImageBudget } from './extraction';
import { exportGSTReport } from './reports';

const digest = (v: any) =>
  createHash('sha256')
    .update(Buffer.isBuffer(v) ? v : JSON.stringify(v))
    .digest('hex');
const today = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const supplyTypes = [
  'regular',
  'export_with_tax',
  'export_without_tax',
  'sez_with_tax',
  'sez_without_tax',
  'exempt',
  'nil',
  'non_gst',
  'deemed_export',
];
export function gstRouter(ctx: ExpansionContext & { dataDir: string }) {
  const { db, id, now, persist, fail, manager, audit, dataDir } = ctx,
    router = express.Router();
  const scoped = (table: string, key: string, req: any) =>
    db[table].find((r) => r.id === key && r.orgId === req.user.assignedOrgId) ||
    fail(404, 'GST record not found in this business.');
  const reg = (
    req: any,
    key = req.body?.registrationId || req.query.registrationId || 'primary',
  ) => {
    try {
      return gstRegistration(db, req.user.assignedOrgId, String(key));
    } catch {
      return fail(404, 'GST registration not found in this business.');
    }
  };
  const record = (
    req: any,
    type: string,
    detail: string,
    targetId?: string,
  ) => {
    db.gst_events.unshift({
      id: id(),
      orgId: req.user.assignedOrgId,
      actor: req.user.name,
      type,
      detail,
      targetId,
      createdAt: now(),
    });
    audit(req.user, `GST: ${detail}`);
  };
  const date = (value: any) => {
    if (!validGSTDate(value))
      fail(400, 'Use an actual calendar date in YYYY-MM-DD format.');
    return value;
  };
  const amount = (value: any, signed = false) => {
    let n: number;
    try {
      n = money2(value);
    } catch {
      return fail(400, 'Enter a finite monetary amount up to INR 100 billion.');
    }
    if (!signed && n < 0)
      fail(400, 'Negative amounts require an amendment or credit note.');
    return n;
  };
  const heads = (value: GSTRow = {}, signed = false) =>
    Object.fromEntries(taxHeads.map((h) => [h, amount(value[h] || 0, signed)]));
  const frozenEntry = (row: GSTRow) =>
    db.gst_returns.some(
      (r) =>
        r.orgId === row.orgId &&
        ['Filed', 'Amended'].includes(r.status) &&
        r.snapshot?.entries?.some((e: GSTRow) => e.id === row.id),
    );
  router.use((req: any, _res, next) => {
    if (!manager(req.user))
      return next(
        Object.assign(
          new Error('Manager access is required for GST management.'),
          { status: 403 },
        ),
      );
    next();
  });

  router.use((req:any,_res,next)=>{try{if(!['GET','HEAD','OPTIONS'].includes(req.method)){const dates:any[]=[];if(req.path==='/entries'&&req.body.date)dates.push(req.body.date);const entry=req.path.match(/^\/entries\/([^/]+)\/reverse$/);if(entry){const row=db.gst_entries.find(r=>r.id===entry[1]&&r.orgId===req.user.assignedOrgId);if(row)dates.push(row.date);}if(/^\/uploads\/[^/]+\/commit$/.test(req.path)){for(const row of req.body.candidates||[])if(row.date)dates.push(row.date);if(req.body.linkInvoiceId){const row=db.invoices.find(r=>r.id===req.body.linkInvoiceId&&r.orgId===req.user.assignedOrgId);if(row)dates.push(row.invoiceDate);}}for(const date of dates)openPeriod(db,req.user.assignedOrgId,date,fail);}next();}catch(e){next(e);}});

  router.get(
    '/bootstrap',
    route((req, res) =>
      res.json({
        registrations: gstRegistrations(db, req.user.assignedOrgId),
        documents: gstDocuments(
          db,
          req.user.assignedOrgId,
          String(req.query.registrationId || 'primary'),
        ),
        uploads: db.gst_uploads
          .filter((r) => r.orgId === req.user.assignedOrgId)
          .map(safeUpload),
        reconciliations: db.gst_reconciliations
          .filter((r) => r.orgId === req.user.assignedOrgId)
          .map(({ matches, ...r }) => ({ ...r, count: matches.length })),
        entries: db.gst_entries.filter(
          (r) => r.orgId === req.user.assignedOrgId,
        ),
        returns: db.gst_returns
          .filter((r) => r.orgId === req.user.assignedOrgId)
          .map(safeReturn),
        events: db.gst_events
          .filter((r) => r.orgId === req.user.assignedOrgId)
          .slice(0, 100),
        portalSchema: portalSchemaStatus,
      }),
    ),
  );
  router.put(
    '/registrations/:id',
    route((req, res) => {
      const orgId = req.user.assignedOrgId,
        key = req.params.id === 'primary' ? 'primary' : text(req.params.id, 60);
      if (!/^[a-zA-Z0-9-]{1,60}$/.test(key))
        fail(
          400,
          'Use a short registration ID with letters, numbers and hyphens.',
        );
      const old = db.gst_registrations.find(
          (r) => r.orgId === orgId && r.registrationId === key,
        ),
        gstin = text(req.body.gstin, 15).toUpperCase();
      if (!validGSTIN(gstin)) fail(400, 'GSTIN format or checksum is invalid.');
      if (
        gstRegistrations(db, orgId).some(
          (r) => r.id !== key && r.gstin === gstin,
        )
      )
        fail(409, 'This GSTIN already has a registration profile.');
      if (
        !['monthly', 'qrmp'].includes(req.body.scheme) ||
        !['not_assessed', 'applies', 'exempt'].includes(req.body.rule86B)
      )
        fail(400, 'Choose the filing scheme and Rule 86B assessment.');
      if (
        req.body.rule86B === 'exempt' &&
        text(req.body.rule86BReason, 1000).length < 8
      )
        fail(
          400,
          'Document why Rule 86B does not restrict credit utilization.',
        );
      const previous = gstRegistration(
        db,
        orgId,
        key === 'primary' ? 'primary' : old?.registrationId || 'primary',
      );
      if (
        db.gst_returns.some(
          (r) =>
            r.orgId === orgId &&
            r.registrationId === key &&
            ['Filed', 'Amended'].includes(r.status),
        ) &&
        previous.gstin !== gstin
      )
        fail(
          409,
          'Filed registration GSTINs are fixed. Add a new registration profile.',
        );
      const row = {
        id: `${orgId}:${key}`,
        registrationId: key,
        orgId,
        name: text(req.body.name, 120) || gstin,
        gstin,
        scheme: req.body.scheme,
        rule86B: req.body.rule86B,
        rule86BReason: text(req.body.rule86BReason, 1000),
        updatedAt: now(),
        updatedBy: req.user.name,
      };
      if (old) Object.assign(old, row);
      else db.gst_registrations.push(row);
      record(req, 'registration', `Reviewed GST registration ${gstin}`, key);
      persist();
      res.json({ ...row, id: key });
    }),
  );
  router.get(
    '/overview',
    route((req, res) => {
      const registration = reg(req);
      try {
        res.json(
          calculateGST(db, req.user.assignedOrgId, registration.id, req.query),
        );
      } catch (e: any) {
        fail(400, e.message);
      }
    }),
  );
  router.post(
    '/calculator',
    route((req, res) => {
      try {
        res.json(gstCalculator(req.body));
      } catch (e: any) {
        fail(400, e.message);
      }
    }),
  );
  router.put(
    '/invoices/:id/meta',
    route((req, res) => {
      const invoice = scoped('invoices', req.params.id, req),
        orgId = req.user.assignedOrgId;
      const documentId = req.body.documentId || `invoice:${invoice.id}`;
      const target = gstRegistrations(db, orgId)
        .flatMap((r) => gstDocuments(db, orgId, r.id))
        .find((d) => d.id === documentId && d.invoiceId === invoice.id);
      if (!target)
        fail(
          404,
          'GST source document not found. Select its current registration before reviewing it.',
        );
      if (
        documentId === `invoice:${invoice.id}`
          ? gstRecordLocked(db, orgId, invoice.id)
          : db.gst_returns.some(
              (r) =>
                r.orgId === orgId &&
                ['Filed', 'Amended'].includes(r.status) &&
                r.snapshot?.documents.some((d: GSTRow) => d.id === documentId),
            )
      )
        fail(
          409,
          'This document is protected by a filed return. Use a linked amendment.',
        );
      const old = db.gst_invoice_meta.find(
          (r) =>
            r.orgId === orgId &&
            r.invoiceId === invoice.id &&
            (documentId === `invoice:${invoice.id}`
              ? !r.documentId || r.documentId === documentId
              : r.documentId === documentId),
        ),
        b = req.body,
        registration = reg(req),
        supplyType =
          b.supplyType || old?.supplyType || invoice.gstSupplyType || 'regular';
      if (!supplyTypes.includes(supplyType))
        fail(400, 'Choose a supported supply classification.');
      if (
        b.itcStatus &&
        !['pending', 'eligible', 'ineligible'].includes(b.itcStatus)
      )
        fail(400, 'Choose an ITC review state.');
      if (b.claimDate) date(b.claimDate);
      if (
        b.iffPeriod &&
        (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(b.iffPeriod) ||
          registration.scheme !== 'qrmp' ||
          String(b.iffReference || '').length < 8)
      )
        fail(
          400,
          'IFF requires a QRMP profile, furnishing month and reference.',
        );
      if (b.ecoGSTIN && !validGSTIN(b.ecoGSTIN))
        fail(400, 'E-commerce operator GSTIN is invalid.');
      if (b.exception && !['import', 'rcm', 'isd'].includes(b.exception))
        fail(400, 'Choose an allowed ITC exception.');
      const row = {
        ...old,
        id: old?.id || id(),
        orgId,
        invoiceId: invoice.id,
        documentId,
        registrationId: registration.id,
        supplyType,
        placeOfSupply: stateCode(
          b.placeOfSupply || old?.placeOfSupply || invoice.placeOfSupply,
        ),
        reverseCharge:
          b.reverseCharge ??
          old?.reverseCharge ??
          invoice.reverseCharge ??
          false,
        itcStatus: b.itcStatus || old?.itcStatus || 'pending',
        checks: Object.fromEntries(
          itcCheckKeys.map((k) => [k, b.checks?.[k] === true]),
        ),
        in2B: b.in2B === true,
        exception: b.exception || '',
        rcmPaid: b.rcmPaid === true,
        evidence: text(b.evidence, 1500),
        reason: text(b.reason, 1000),
        claimDate: b.claimDate || invoice.invoiceDate,
        iffPeriod: b.iffPeriod || '',
        iffReference: text(b.iffReference, 100),
        ecoGSTIN: text(b.ecoGSTIN, 15).toUpperCase(),
        documentNumber: text(b.documentNumber || invoice.supplierInvoiceNo, 80),
        reviewedBy: req.user.name,
        reviewedAt: now(),
      };
      if (row.itcStatus === 'eligible') {
        const check = eligibleITC(row, {
          partyGSTIN: invoice.customerDetails?.gstin,
          reverseCharge: row.reverseCharge,
        });
        if (!check.eligible) fail(400, check.reason);
      }
      if (old) Object.assign(old, row);
      else db.gst_invoice_meta.push(row);
      record(
        req,
        'document_review',
        `Reviewed ${invoice.invoiceNo}: ${row.itcStatus} ITC; ${supplyType}`,
        invoice.id,
      );
      persist();
      res.json(row);
    }),
  );

  // Originals are outside the public directory. Only authenticated, tenant-scoped routes resolve IDs to paths.
  const folder = path.resolve(dataDir, 'gst-documents');
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const safeUpload = (r: GSTRow) => {
    const { storageName, candidates, extractedText, ...safe } = r;
    return safe;
  };
  const safeReturn = (r: GSTRow) => {
    const { snapshot, ...safe } = r;
    return { ...safe, metrics: snapshot?.metrics };
  };
  let running = false;
  let stopWorker: (() => void) | undefined;
  onDrain(() => {
    const pending = db.gst_uploads.filter((r) => r.status === 'Queued');
    for (const job of pending) {
      job.status = 'Failed';
      job.error = 'Server restarting. Retry extraction after reconnecting.';
    }
    queue.length = 0;
    if (pending.length) persist();
    stopWorker?.();
  });
  const queue: string[] = [];
  for (const job of db.gst_uploads.filter((r) =>
    ['Queued', 'Processing'].includes(r.status),
  )) {
    job.status = 'Failed';
    job.error =
      'Extraction interrupted by server restart. Retry this document.';
  }
  const pump = () => {
    if (running || !queue.length || isDraining()) return;
    const job = db.gst_uploads.find((r) => r.id === queue.shift());
    if (!job) {
      pump();
      return;
    }
    running = true;
    job.status = 'Processing';
    persist();
    const built = process.argv[1]?.endsWith('.cjs') ||
      (process.env.NODE_ENV === 'test' && process.env.INVOZIO_TEST_COMPILED_WORKER === 'true'),
      workerPath = path.resolve(
        built ? 'dist/gst-worker.cjs' : 'api/gst/worker.ts',
      );
    const child = fork(workerPath, [], {
      execArgv: built
        ? ['--max-old-space-size=512']
        : ['--import', 'tsx', '--max-old-space-size=512'],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        NODE_ENV: process.env.NODE_ENV,
      },
    });
    let finished = false;
    const finish = (result: any) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      child.kill();
      const current = db.gst_uploads.find((r) => r.id === job.id);
      if (current) {
        current.status = result.ok ? 'Review' : 'Failed';
        current.error = result.ok
          ? ''
          : text(
              result.error ||
                'Local extraction failed. Retry or use the CSV template.',
              400,
            );
        if (result.ok) {
          current.candidates = result.candidates?.slice(0, 5000) || [];
          current.extractedText = text(result.text, 300000);
          current.method = text(result.method, 100);
        }
        current.updatedAt = now();
        try {
          persist();
        } catch {
          /* Storage rollback is handled by persist; a restart marks unfinished jobs failed. */
        }
      }
      running = false;
      pump();
    };
    stopWorker = () =>
      finish({
        ok: false,
        error: 'Server restarting. Retry extraction after reconnecting.',
      });
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          error:
            'Extraction exceeded 180 seconds. Split the document or import CSV.',
        }),
      180000,
    );
    timer.unref();
    child.once('message', finish);
    child.once('error', () => finish({ ok: false }));
    child.once('exit', () => finish({ ok: false }));
    child.send({
      path: path.join(folder, job.storageName),
      ext: job.ext,
      purpose: job.purpose,
      companyGSTIN: gstRegistration(db, job.orgId, job.registrationId).gstin,
    });
  };
  router.post(
    '/uploads',
    route((req, res) => {
      const registration = reg(req),
        purpose = req.body.purpose || 'purchase';
      if (!['purchase', 'sale', '2b'].includes(purpose))
        fail(400, 'Choose purchase, sale or GSTR-2B upload.');
      const name = path
          .basename(text(req.body.name, 180))
          .replace(/[\x00-\x1f<>:"|?*]/g, '_'),
        ext = path.extname(name).toLowerCase();
      if (
        !(
          purpose === '2b'
            ? ['.csv', '.xlsx', '.json']
            : ['.pdf', '.jpg', '.jpeg', '.png', '.csv', '.xlsx']
        ).includes(ext)
      )
        fail(
          400,
          'Use PDF, JPG, PNG, XLSX or CSV; GSTR-2B also accepts supported JSON statements.',
        );
      if (
        typeof req.body.base64 !== 'string' ||
        req.body.base64.length > 11200000 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(req.body.base64)
      )
        fail(400, 'Upload a valid file of at most 8 MB.');
      const bytes = Buffer.from(req.body.base64, 'base64');
      if (!bytes.length || bytes.length > 8 * 1024 * 1024)
        fail(400, 'Upload a nonempty file of at most 8 MB.');
      if (
        (ext === '.pdf' &&
          !bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) ||
        (ext === '.png' &&
          !bytes
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
        (['.jpg', '.jpeg'].includes(ext) &&
          !(bytes[0] === 255 && bytes[1] === 216)) ||
        (ext === '.xlsx' && !(bytes[0] === 80 && bytes[1] === 75))
      )
        fail(400, 'File content does not match its extension.');
      if (['.png', '.jpg', '.jpeg'].includes(ext)) {
        try {
          assertImageBudget(bytes, ext);
        } catch (e: any) {
          fail(400, e.message);
        }
      }
      if (
        ['.csv', '.json'].includes(ext) &&
        (bytes.includes(0) || /^\s*</.test(bytes.toString('utf8', 0, 100)))
      )
        fail(400, 'Use plain CSV or JSON text.');
      if (ext === '.xlsx') {
        try {
          assertSpreadsheetBudget(bytes);
        } catch (e: any) {
          fail(400, e.message);
        }
      }
      const sha256 = digest(bytes),
        existing = db.gst_uploads.find(
          (r) =>
            r.orgId === req.user.assignedOrgId &&
            r.registrationId === registration.id &&
            r.purpose === purpose &&
            r.sha256 === sha256,
        );
      if (existing)
        return res.json({ ...safeUpload(existing), duplicate: true });
      if (queue.length >= 20)
        fail(
          429,
          'The local extraction queue is full. Wait for a document to finish.',
        );
      const uploadId = id(),
        storageName = `${uploadId}${ext}`,
        row = {
          id: uploadId,
          orgId: req.user.assignedOrgId,
          registrationId: registration.id,
          purpose,
          name,
          ext,
          storageName,
          sha256,
          bytes: bytes.length,
          status: 'Queued',
          createdAt: now(),
          createdBy: req.user.name,
          linkedInvoiceIds: [],
        };
      writeFileSync(path.join(folder, storageName), bytes, {
        flag: 'wx',
        mode: 0o600,
      });
      try {
        db.gst_uploads.unshift(row);
        record(
          req,
          'upload',
          `Uploaded ${name} for ${purpose} review`,
          uploadId,
        );
        persist();
      } catch (e) {
        unlinkSync(path.join(folder, storageName));
        throw e;
      }
      queue.push(uploadId);
      res.status(202).json(safeUpload(row));
      setImmediate(pump);
    }),
  );
  router.get(
    '/uploads/:id',
    route((req, res) => {
      const { storageName, ...safe } = scoped(
        'gst_uploads',
        req.params.id,
        req,
      );
      res.json(safe);
    }),
  );
  router.get(
    '/uploads/:id/original',
    route((req, res) => {
      const row = scoped('gst_uploads', req.params.id, req);
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.download(path.join(folder, path.basename(row.storageName)), row.name);
    }),
  );
  router.post(
    '/uploads/:id/retry',
    route((req, res) => {
      const row = scoped('gst_uploads', req.params.id, req);
      if (row.status !== 'Failed' || queue.length >= 20)
        fail(
          409,
          'Only failed uploads can be retried when queue space is available.',
        );
      row.status = 'Queued';
      row.error = '';
      persist();
      queue.push(row.id);
      res.json(safeUpload(row));
      setImmediate(pump);
    }),
  );
  const validateCandidate = (c: GSTRow) => {
    if (
      ['taxable', 'total'].some(
        (k) => c[k] === undefined || c[k] === null || c[k] === '',
      )
    )
      fail(400, 'Taxable value and invoice total must be explicitly reviewed.');
    const number = text(c.number, 80);
    if (!number || !normaliseInvoiceNumber(number) || !text(c.party, 160))
      fail(400, 'Invoice number and party name are required.');
    date(c.date);
    const gstin = text(c.gstin, 15).toUpperCase();
    if (gstin && !validGSTIN(gstin))
      fail(400, `${number}: party GSTIN checksum is invalid.`);
    const supplyType = c.supplyType || 'regular';
    if (!supplyTypes.includes(supplyType))
      fail(400, 'Choose a supported supply type.');
    const pos = stateCode(c.pos);
    if (!pos && !supplyType.startsWith('export'))
      fail(400, `${number}: enter the two-digit place-of-supply code.`);
    const taxable = amount(c.taxable),
      taxes = heads(c.taxes),
      total = amount(c.total),
      roundOff = amount(c.roundOff || 0, true);
    if (Math.abs(addMoney(taxable, taxSum(taxes), roundOff, -total)) > 0.02)
      fail(
        400,
        `${number}: taxable value, tax heads and round-off do not match the invoice total.`,
      );
    const items = (
      Array.isArray(c.items) && c.items.length
        ? c.items
        : [
            {
              description: c.description || 'Imported invoice',
              hsn: c.hsn,
              rate: c.rate,
              taxable,
              taxes,
              total: addMoney(taxable, taxSum(taxes)),
            },
          ]
    ).map((item: GSTRow) => {
      if (item.rate === undefined || item.rate === null || item.rate === '')
        fail(400, `${number}: confirm the GST rate for every line.`);
      const base = amount(item.taxable),
        t = heads(item.taxes),
        rate = amount(item.rate);
      if (rate > 100 || !/^\d{4}(?:\d{2}){0,2}$/.test(String(item.hsn || '')))
        fail(
          400,
          `${number}: enter an HSN/SAC of 4, 6 or 8 digits and a GST rate from 0 to 100.`,
        );
      if (
        Math.abs(
          addMoney(
            money2(decimal(base).times(rate).div(100)),
            -t.cgst,
            -t.sgst,
            -t.igst,
          ),
        ) > 0.03
      )
        fail(400, `${number}: line GST does not match its rate.`);
      return {
        id: id(),
        productName: text(item.description, 250) || 'Imported invoice',
        hsnSac: String(item.hsn),
        gstRate: rate,
        quantity: 1,
        rate: base,
        amount: base,
        ...t,
        total: addMoney(base, taxSum(t)),
      };
    });
    if (
      items.length > 500 ||
      Math.abs(addMoney(...items.map((i) => i.amount), -taxable)) > 0.02 ||
      taxHeads.some(
        (h) => Math.abs(addMoney(...items.map((i) => i[h]), -taxes[h])) > 0.02,
      )
    )
      fail(400, `${number}: line values do not add up to document totals.`);
    const kind = c.kind || 'invoice';
    if (!['invoice', 'credit_note', 'debit_note'].includes(kind))
      fail(400, 'Choose invoice, credit note or debit note.');
    return {
      number,
      date: c.date,
      party: text(c.party, 160),
      gstin,
      pos,
      taxable,
      taxes,
      total,
      roundOff,
      items,
      supplyType,
      reverseCharge: c.reverseCharge === true,
      kind,
      invoiceId: c.invoiceId,
    };
  };
  router.post(
    '/uploads/:id/commit',
    route((req, res) => {
      const upload = scoped('gst_uploads', req.params.id, req),
        orgId = req.user.assignedOrgId;
      if (upload.status === 'Saved')
        return res.json({
          invoiceIds: upload.linkedInvoiceIds,
          alreadySaved: true,
        });
      if (
        upload.status !== 'Review' ||
        upload.purpose === '2b' ||
        req.body.reviewed !== true
      )
        fail(
          409,
          'Review extracted invoices before saving. Statements use the reconciliation screen.',
        );
      if (req.body.linkInvoiceId) {
        const invoice = scoped('invoices', req.body.linkInvoiceId, req);
        if (
          (invoice.type === 'purchase_order' ? 'purchase' : 'sale') !==
          upload.purpose
        )
          fail(400, 'Select an invoice with the same direction.');
        if (gstRecordLocked(db, orgId, invoice.id))
          fail(
            409,
            'A filed source cannot be changed. The original remains available in the upload history.',
          );
        const doc = gstDocuments(db, orgId, upload.registrationId).find(
          (d) => d.invoiceId === invoice.id && d.kind === 'invoice',
        );
        if (!doc)
          fail(
            400,
            'The selected invoice is assigned to another GST registration.',
          );
        upload.linkedInvoiceIds = [invoice.id];
        upload.status = 'Saved';
        upload.reviewedBy = req.user.name;
        upload.reviewedAt = now();
        record(
          req,
          'link',
          `Linked original ${upload.name} to ${invoice.invoiceNo}; invoice values preserved`,
          invoice.id,
        );
        persist();
        return res.json({ invoiceIds: [invoice.id], linked: true });
      }
      if (
        !Array.isArray(req.body.candidates) ||
        !req.body.candidates.length ||
        req.body.candidates.length > 5000
      )
        fail(400, 'Select between 1 and 5,000 reviewed invoices.');
      const candidates = req.body.candidates.map(validateCandidate),
        existing = gstDocuments(db, orgId, upload.registrationId),
        seen = new Set<string>();
      for (const c of candidates) {
        const key = `${c.kind}:${upload.purpose === 'sale' ? 'outward' : c.gstin || c.party.toUpperCase()}:${normaliseInvoiceNumber(c.number)}:${financialYear(c.date)}`;
        if (
          seen.has(key) ||
          existing.some(
            (d) =>
              d.direction === upload.purpose &&
              d.kind === c.kind &&
              (upload.purpose === 'sale' ||
                (d.partyGSTIN || d.party.toUpperCase()) ===
                  (c.gstin || c.party.toUpperCase())) &&
              normaliseInvoiceNumber(d.number) ===
                normaliseInvoiceNumber(c.number) &&
              validGSTDate(d.date) &&
              financialYear(d.date) === financialYear(c.date),
          )
        )
          fail(
            409,
            `${c.number}: duplicate invoice/note. Link the original to the existing record instead.`,
          );
        seen.add(key);
      }
      const invoices: GSTRow[] = [],
        customers: GSTRow[] = [],
        notes: GSTRow[] = [];
      for (const c of candidates) {
        if (c.kind !== 'invoice') {
          const parent = scoped('invoices', c.invoiceId, req),
            doc = existing.find(
              (d) => d.invoiceId === parent.id && d.kind === 'invoice',
            );
          if (
            !doc?.included ||
            doc.direction !== upload.purpose ||
            doc.partyGSTIN !== c.gstin ||
            c.date < doc.date
          )
            fail(
              400,
              `${c.number}: link a posted original with the same party GSTIN and direction, dated no later than the note.`,
            );
          if (doc.supplyType !== c.supplyType || doc.pos !== c.pos)
            fail(
              400,
              `${c.number}: note classification and place of supply must match the linked original.`,
            );
          if (c.kind === 'credit_note') {
            const credits = existing.filter(
                (d) =>
                  d.invoiceId === parent.id &&
                  d.kind === 'credit_note' &&
                  d.included,
              ),
              batch = notes.filter(
                (n) => n.invoiceId === parent.id && n.kind === 'credit_note',
              );
            if (
              addMoney(
                c.total,
                ...credits.map((d) => d.total),
                ...batch.map((n) => n.total),
              ) >
                doc.total + 0.02 ||
              taxHeads.some(
                (h) =>
                  addMoney(
                    c.taxes[h],
                    ...credits.map((d) => d.taxes[h]),
                    ...batch.map((n) => n.taxes[h]),
                  ) >
                  doc.taxes[h] + 0.02,
              )
            )
              fail(
                400,
                `${c.number}: cumulative credit notes exceed original values.`,
              );
          }
          notes.push({
            id: id(),
            orgId,
            registrationId: upload.registrationId,
            invoiceId: parent.id,
            kind: c.kind,
            number: c.number,
            reference: c.number,
            date: c.date,
            items: c.items,
            subtotal: c.taxable,
            taxes: c.taxes,
            ...Object.fromEntries(
              taxHeads.map((h) => [`${h}Total`, c.taxes[h]]),
            ),
            total: c.total,
            roundOff: c.roundOff,
            reason: `Reviewed original ${upload.name}`,
            originalReference: parent.invoiceNo,
            importSourceId: upload.id,
            createdAt: now(),
            createdBy: req.user.name,
          });
          continue;
        }
        let customer = [...db.customers, ...customers].find(
          (r) =>
            r.orgId === orgId &&
            (c.gstin ? r.gstin === c.gstin : r.customerName === c.party),
        );
        if (!customer) {
          customer = {
            id: id(),
            orgId,
            customerName: c.party,
            gstin: c.gstin,
            address: '',
            email: '',
            phone: '',
            createdAt: now(),
            createdBy: req.user.name,
          };
          customers.push(customer);
        }
        let invoiceNo = c.number;
        if (
          [...db.invoices, ...invoices].some(
            (r) => r.orgId === orgId && r.invoiceNo === invoiceNo,
          )
        )
          invoiceNo = `${upload.purpose === 'purchase' ? 'PUR' : 'EXT'}/${c.number}/${id().slice(0, 8)}`;
        if (upload.purpose === 'sale')
          for (const item of c.items)
            item.rate = addMoney(item.amount, item.cgst, item.sgst, item.igst);
        const row = {
          id: id(),
          orgId,
          invoiceNo,
          supplierInvoiceNo:
            upload.purpose === 'purchase' ? c.number : undefined,
          invoiceDate: c.date,
          dueDate: c.date,
          customerId: customer.id,
          customerDetails: {
            ...customer,
            customerName: c.party,
            gstin: c.gstin,
          },
          items: c.items,
          subtotal: c.taxable,
          ...Object.fromEntries(taxHeads.map((h) => [`${h}Total`, c.taxes[h]])),
          grandTotal: c.total,
          roundOff: c.roundOff,
          placeOfSupply: c.pos,
          countryOfSupply: 'India',
          gstRegistrationId: upload.registrationId,
          gstIssuerGSTIN: gstRegistration(db, orgId, upload.registrationId)
            .gstin,
          gstSupplyType: c.supplyType,
          reverseCharge: c.reverseCharge,
          status: 'Pending',
          amountPaid: 0,
          type: upload.purpose === 'purchase' ? 'purchase_order' : 'invoice',
          workflow: 'draft',
          createdAt: now(),
          createdBy: req.user.name,
          importSourceId: upload.id,
          notes:
            'Imported original reviewed in GST Management. Approve this draft through the existing document workflow.',
        };
        assertCommerceInvoice(db, row, undefined, fail);
        invoices.push(row);
      }
      db.customers.push(...customers);
      db.invoices.unshift(...invoices);
      db.gst_entries.unshift(...notes);
      upload.status = 'Saved';
      upload.linkedInvoiceIds = [
        ...new Set([
          ...invoices.map((i) => i.id),
          ...notes.map((n) => n.invoiceId),
        ]),
      ];
      upload.linkedNoteIds = notes.map((n) => n.id);
      upload.reviewedAt = now();
      upload.reviewedBy = req.user.name;
      for (const invoice of invoices)
        ctx.event(
          invoice,
          'created',
          `Reviewed ${upload.purpose} import; saved as draft, ITC pending`,
          req.user.name,
        );
      record(
        req,
        'import_saved',
        `Saved ${invoices.length} invoice drafts and ${notes.length} reviewed linked GST notes from ${upload.name}`,
        upload.id,
      );
      persist();
      res.status(201).json({
        invoiceIds: upload.linkedInvoiceIds,
        noteIds: upload.linkedNoteIds,
      });
    }),
  );

  router.post(
    '/reconciliations',
    route((req, res) => {
      const upload = scoped('gst_uploads', req.body.uploadId, req),
        registration = reg(req),
        month = text(req.body.statementPeriod, 7);
      if (
        upload.purpose !== '2b' ||
        upload.status !== 'Review' ||
        upload.registrationId !== registration.id ||
        req.body.reviewed !== true
      )
        fail(400, 'Select a reviewed GSTR-2B statement for this registration.');
      if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))
        fail(400, 'Enter the statement tax period as YYYY-MM.');
      if (upload.ext === '.json') {
        const parsed = JSON.parse(
            readFileSync(path.join(folder, upload.storageName), 'utf8'),
          ),
          root = parsed.data || parsed;
        if (root.gstin && root.gstin !== registration.gstin)
          fail(
            400,
            'Statement recipient GSTIN does not match this registration.',
          );
        const p = root.rtnprd || root.ret_period || root.fp;
        if (
          p &&
          ![
            month.replace('-', ''),
            `${month.slice(5)}${month.slice(0, 4)}`,
          ].includes(String(p))
        )
          fail(400, 'Statement tax period does not match your selected month.');
      }
      const statement = upload.candidates;
      for (const c of statement) {
        date(c.date);
        if (!validGSTIN(c.gstin) || !c.number)
          fail(
            400,
            'Statement supplier GSTIN, invoice number and dates must be valid.',
          );
        amount(c.taxable);
        heads(c.taxes);
      }
      const keys = new Set(
        statement.map(
          (c: GSTRow) => `${c.gstin}:${normaliseInvoiceNumber(c.number)}`,
        ),
      );
      const docs = gstDocuments(
        db,
        req.user.assignedOrgId,
        registration.id,
      ).filter(
        (d) =>
          d.date?.startsWith(month) ||
          keys.has(`${d.partyGSTIN}:${normaliseInvoiceNumber(d.number)}`),
      );
      const previous = db.gst_reconciliations.find(
        (r) =>
          r.orgId === req.user.assignedOrgId &&
          r.uploadId === upload.id &&
          r.statementPeriod === month &&
          !r.superseded,
      );
      if (previous) return res.json(previous);
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        registrationId: registration.id,
        uploadId: upload.id,
        statementPeriod: month,
        matches: reconcileGST2B(docs, statement),
        createdAt: now(),
        createdBy: req.user.name,
        superseded: false,
      };
      for (const old of db.gst_reconciliations.filter(
        (r) =>
          r.orgId === row.orgId &&
          r.registrationId === row.registrationId &&
          r.statementPeriod === month &&
          !r.superseded,
      )) {
        old.superseded = true;
        old.supersededBy = row.id;
      }
      db.gst_reconciliations.unshift(row);
      record(
        req,
        'reconciled',
        `Compared ${upload.name} against purchase records for ${month}`,
        row.id,
      );
      persist();
      res.status(201).json(row);
    }),
  );
  router.get(
    '/reconciliations/:id',
    route((req, res) =>
      res.json(scoped('gst_reconciliations', req.params.id, req)),
    ),
  );
  router.post(
    '/reconciliations/:id/review',
    route((req, res) => {
      const row = scoped('gst_reconciliations', req.params.id, req),
        match = row.matches.find((m: GSTRow) => m.id === req.body.matchId);
      if (!match || row.superseded)
        fail(409, 'Choose a match in the latest reconciliation.');
      if (match.invoiceId && gstRecordLocked(db, row.orgId, match.invoiceId))
        fail(409, 'This purchase review is protected by a filed return.');
      if (text(req.body.reason, 1000).length < 8)
        fail(400, 'Explain the reviewed discrepancy and adjustment evidence.');
      match.review = {
        accepted: req.body.accepted === true,
        reason: text(req.body.reason, 1000),
        reviewedAt: now(),
        reviewedBy: req.user.name,
      };
      record(
        req,
        'reconciliation_review',
        `${match.number}: ${match.review.accepted ? 'accepted discrepancy' : 'requires correction'} — ${match.review.reason}`,
        row.id,
      );
      persist();
      res.json(row);
    }),
  );
  router.post(
    '/entries',
    route((req, res) => {
      const registration = reg(req),
        b = req.body,
        orgId = req.user.assignedOrgId,
        kind = b.kind;
      if (
        ![
          'opening_credit',
          'itc_reversal',
          'reverse_charge',
          'liability_adjustment',
          'cash_payment',
          'credit_note',
          'debit_note',
          'amendment',
          'advance_received',
          'advance_adjustment',
        ].includes(kind)
      )
        fail(400, 'Choose an allowed adjustment kind.');
      date(b.date);
      if (text(b.reason, 1500).length < 8 || !text(b.reference, 80))
        fail(400, 'A reference and a clear reason are required.');
      const requestKey = text(b.requestKey, 100);
      if (!requestKey) fail(400, 'An idempotency request key is required.');
      const requestHash = digest({ ...b, requestKey: undefined }),
        prior = db.gst_entries.find(
          (e) => e.orgId === orgId && e.requestKey === requestKey,
        );
      if (prior) {
        if (prior.requestHash !== requestHash)
          fail(409, 'This request key was already used with different values.');
        return res.json(prior);
      }
      const signed = [
          'liability_adjustment',
          'amendment',
          'advance_adjustment',
        ].includes(kind),
        taxes = heads(b.taxes, signed);
      if (kind === 'cash_payment' && (b.confirmed !== true || b.date > today()))
        fail(
          400,
          'Confirm an actual payment date and challan reference; estimates are not payments.',
        );
      if (
        kind === 'opening_credit' &&
        (!b.date.endsWith('-01') ||
          db.gst_entries.some(
            (e) =>
              e.orgId === orgId &&
              e.registrationId === registration.id &&
              e.kind === kind &&
              e.date === b.date &&
              !e.reversedBy,
          ))
      )
        fail(
          409,
          'Record one opening credit entry on the first day of the period; reverse an incorrect entry first.',
        );
      const row: GSTRow = {
        id: id(),
        orgId,
        registrationId: registration.id,
        kind,
        date: b.date,
        taxes,
        reference: text(b.reference, 80),
        reason: text(b.reason, 1500),
        requestKey,
        requestHash,
        createdAt: now(),
        createdBy: req.user.name,
      };
      if (b.advanceId) {
        const advance = scoped('gst_entries', b.advanceId, req);
        if (
          !advance.kind.startsWith('advance_') ||
          advance.registrationId !== registration.id
        )
          fail(400, 'Select an advance in the same registration.');
        row.advanceId = advance.id;
      }
      if (['credit_note', 'debit_note', 'amendment'].includes(kind)) {
        const invoice = scoped('invoices', b.invoiceId, req),
          doc = gstDocuments(db, orgId, registration.id).find(
            (d) => d.invoiceId === invoice.id && d.kind === 'invoice',
          );
        if (!doc?.included)
          fail(400, 'Link an approved source invoice in this registration.');
        if (b.date < invoice.invoiceDate)
          fail(400, 'A linked adjustment cannot precede the original invoice.');
        row.invoiceId = invoice.id;
        row.originalReference = invoice.invoiceNo;
        if (kind === 'amendment') {
          row.taxableDelta = amount(b.taxableDelta, true);
          row.supplyType = b.supplyType || doc.supplyType;
        } else {
          const c = validateCandidate({
            ...b,
            number: b.reference,
            party: invoice.customerDetails.customerName,
            gstin: invoice.customerDetails.gstin,
            pos: doc.pos,
            taxable: b.taxable,
            total: b.total,
            taxes,
            supplyType: doc.supplyType,
          });
          Object.assign(row, {
            number: c.number,
            items: c.items,
            subtotal: c.taxable,
            total: c.total,
            ...Object.fromEntries(
              taxHeads.map((h) => [`${h}Total`, c.taxes[h]]),
            ),
          });
          if (
            gstDocuments(db, orgId, registration.id).some(
              (d) =>
                d.kind === kind &&
                normaliseInvoiceNumber(d.number) ===
                  normaliseInvoiceNumber(c.number) &&
                financialYear(d.date) === financialYear(c.date),
            )
          )
            fail(409, 'This note number already exists.');
          if (kind === 'credit_note') {
            const credits = gstDocuments(db, orgId, registration.id).filter(
              (d) =>
                d.invoiceId === invoice.id &&
                d.kind === 'credit_note' &&
                d.included,
            );
            if (
              addMoney(c.total, ...credits.map((d) => d.total)) >
                doc.total + 0.02 ||
              taxHeads.some(
                (h) =>
                  addMoney(c.taxes[h], ...credits.map((d) => d.taxes[h])) >
                  doc.taxes[h] + 0.02,
              )
            )
              fail(
                400,
                'Cumulative credit notes cannot exceed the original document values.',
              );
          }
        }
      }
      db.gst_entries.unshift(row);
      record(
        req,
        'adjustment',
        `${kind}: ${row.reference} — ${row.reason}`,
        row.id,
      );
      persist();
      res.status(201).json(row);
    }),
  );
  router.post(
    '/entries/:id/reverse',
    route((req, res) => {
      const row = scoped('gst_entries', req.params.id, req);
      if (row.reversedBy || frozenEntry(row))
        fail(
          409,
          'This adjustment is already reversed or protected by a filed return.',
        );
      if (text(req.body.reason).length < 8) fail(400, 'Explain the reversal.');
      const eventId = id();
      row.reversedBy = eventId;
      row.reversedAt = now();
      record(
        req,
        'reversal',
        `Reversed ${row.reference}: ${text(req.body.reason)}`,
        row.id,
      );
      persist();
      res.json(row);
    }),
  );

  const calculate = (req: any, registrationId: string, period: GSTRow) =>
    calculateGST(db, req.user.assignedOrgId, registrationId, period);
  const fingerprint = (snapshot: GSTRow) => digest(snapshot);
  router.post(
    '/returns',
    route((req, res) => {
      const registration = reg(req),
        type = req.body.type;
      if (!['GSTR-1', 'GSTR-3B'].includes(type))
        fail(400, 'Choose GSTR-1 or GSTR-3B.');
      const period = gstPeriod(req.body.period),
        prior = db.gst_returns.find(
          (r) =>
            r.orgId === req.user.assignedOrgId &&
            r.registrationId === registration.id &&
            r.type === type &&
            r.period.key === period.key &&
            !['Filed', 'Amended'].includes(r.status),
        );
      if (prior) return res.json(prior);
      if (
        db.gst_returns.some(
          (r) =>
            r.orgId === req.user.assignedOrgId &&
            r.registrationId === registration.id &&
            r.type === type &&
            r.period.key === period.key &&
            r.status === 'Filed',
        )
      )
        fail(
          409,
          'A filed snapshot already exists. Create an amendment revision from filing history.',
        );
      const snapshot = calculate(req, registration.id, period),
        revision =
          db.gst_returns.filter(
            (r) =>
              r.orgId === req.user.assignedOrgId &&
              r.registrationId === registration.id &&
              r.type === type &&
              r.period.key === period.key,
          ).length + 1;
      const row = {
        id: id(),
        orgId: req.user.assignedOrgId,
        registrationId: registration.id,
        gstin: registration.gstin,
        type,
        period,
        revision,
        snapshot,
        sourceHash: fingerprint(snapshot),
        status: 'Draft',
        createdAt: now(),
        createdBy: req.user.name,
        exports: [],
        history: [{ status: 'Draft', at: now(), actor: req.user.name }],
      };
      db.gst_returns.unshift(row);
      record(
        req,
        'return_created',
        `Prepared ${type} ${period.label}, revision ${revision}`,
        row.id,
      );
      persist();
      res.status(201).json(row);
    }),
  );
  router.get(
    '/returns/:id',
    route((req, res) => res.json(scoped('gst_returns', req.params.id, req))),
  );
  router.post(
    '/returns/:id/refresh',
    route((req, res) => {
      const row = scoped('gst_returns', req.params.id, req);
      if (!['Draft', 'Under Review'].includes(row.status))
        fail(409, 'Return this snapshot to Draft before refreshing.');
      const snapshot = calculate(req, row.registrationId, row.period);
      row.history.push({
        status: row.status,
        action: 'refresh',
        previousHash: row.sourceHash,
        at: now(),
        actor: req.user.name,
      });
      row.snapshot = snapshot;
      row.sourceHash = fingerprint(snapshot);
      record(
        req,
        'return_refreshed',
        `Refreshed ${row.type} ${row.period.label}`,
        row.id,
      );
      persist();
      res.json(row);
    }),
  );
  router.post(
    '/returns/:id/transition',
    route((req, res) => {
      const row = scoped('gst_returns', req.params.id, req),
        next = req.body.status;
      const allowed = {
        Draft: ['Under Review'],
        'Under Review': ['Draft', 'Approved'],
        Approved: ['Draft'],
        Exported: ['Draft', 'Filed'],
        Filed: ['Amended'],
        Amended: [],
      };
      if (!allowed[row.status]?.includes(next))
        fail(
          409,
          'This return status transition is not allowed. Exports are recorded by downloading a report.',
        );
      if (text(req.body.reason, 1500).length < 8)
        fail(400, 'Add a review note for the status change.');
      if (['Approved', 'Filed'].includes(next)) {
        const ancestors = new Set<string>();
        let ancestor = row.amendsReturnId;
        while (ancestor && !ancestors.has(ancestor)) {
          ancestors.add(ancestor);
          ancestor = db.gst_returns.find(
            (r) => r.id === ancestor && r.orgId === row.orgId,
          )?.amendsReturnId;
        }
        if (
          db.gst_returns.some(
            (r) =>
              r.orgId === row.orgId &&
              r.registrationId === row.registrationId &&
              r.type === row.type &&
              r.id !== row.id &&
              ['Filed', 'Amended'].includes(r.status) &&
              r.period.start <= row.period.end &&
              r.period.end >= row.period.start &&
              !ancestors.has(r.id),
          )
        )
          fail(
            409,
            'This return overlaps a protected filing period. Use its amendment revision instead of preparing another return.',
          );
        if (
          fingerprint(calculate(req, row.registrationId, row.period)) !==
          row.sourceHash
        )
          fail(
            409,
            'Source data changed after this snapshot. Return to Draft, refresh and review again.',
          );
        const blocks = row.snapshot.blockers.filter(
          (b: GSTRow) => b.scope === 'all' || b.scope === row.type,
        );
        if (blocks.length)
          fail(
            409,
            `${blocks.length} validation issue(s) must be resolved: ${blocks[0].message}`,
          );
        if (
          (row.snapshot.registration.scheme === 'qrmp') !==
          (row.period.kind === 'quarter')
        )
          fail(
            409,
            'Return period must match the registration filing scheme. Monthly taxpayers can preview quarterly working reports without approving them as a return.',
          );
      }
      if (next === 'Filed') {
        date(req.body.filingDate);
        if (
          req.body.confirmed !== true ||
          req.body.filingDate > today() ||
          req.body.filingDate <= row.period.end ||
          !/^[A-Z0-9]{15}$/.test(String(req.body.arn || '').toUpperCase())
        )
          fail(
            400,
            'Confirm actual filing, enter a filing date no later than today and a 15-character ARN.',
          );
        row.filingDate = req.body.filingDate;
        row.arn = String(req.body.arn).toUpperCase();
        row.filingVerification = 'Manually recorded; not verified with GSTN';
      }
      if (next === 'Amended') {
        const revision: GSTRow = {
          ...row,
          id: id(),
          revision: row.revision + 1,
          amendsReturnId: row.id,
          status: 'Draft',
          snapshot: calculate(req, row.registrationId, row.period),
          exports: [],
          history: [
            {
              status: 'Draft',
              at: now(),
              actor: req.user.name,
              reason: 'Amendment revision',
            },
          ],
          filingDate: undefined,
          arn: undefined,
          filingVerification: undefined,
          createdAt: now(),
          createdBy: req.user.name,
        };
        revision.sourceHash = fingerprint(revision.snapshot);
        db.gst_returns.unshift(revision);
        row.amendedBy = revision.id;
      }
      row.status = next;
      row.history.push({
        status: next,
        at: now(),
        actor: req.user.name,
        reason: text(req.body.reason, 1500),
      });
      record(
        req,
        'return_status',
        `${row.type} ${row.period.label}: ${next}`,
        row.id,
      );
      persist();
      res.json(row);
    }),
  );
  router.get(
    '/returns/:id/export',
    route(async (req, res) => {
      const row = scoped('gst_returns', req.params.id, req),
        format = String(req.query.format || 'xlsx');
      if (format === 'json') fail(409, portalSchemaStatus.reason);
      if (!['csv', 'xlsx', 'pdf'].includes(format))
        fail(400, 'Choose CSV, Excel or PDF.');
      if (
        ['Approved', 'Exported'].includes(row.status) &&
        fingerprint(calculate(req, row.registrationId, row.period)) !==
          row.sourceHash
      )
        fail(
          409,
          'Source data changed. Return to Draft and refresh before exporting this approved snapshot.',
        );
      const result = await exportGSTReport(row.snapshot, row.type, format),
        name = `${row.type}-${row.period.start}-${row.period.end}-r${row.revision}-working.${format}`;
      row.exports.push({
        id: id(),
        format,
        name,
        sha256: digest(result.bytes),
        at: now(),
        actor: req.user.name,
        sourceHash: row.sourceHash,
      });
      if (row.status === 'Approved') {
        row.status = 'Exported';
        row.history.push({
          status: 'Exported',
          at: now(),
          actor: req.user.name,
        });
      }
      record(
        req,
        'report_exported',
        `Exported ${name}; filing status ${row.status}`,
        row.id,
      );
      persist();
      res.setHeader('Content-Type', result.mime);
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      res.send(result.bytes);
    }),
  );
  router.use((error: any, _req: any, _res: any, next: any) =>
    next(
      error.status
        ? error
        : Object.assign(
            new Error(
              error.message?.startsWith('Choose ')
                ? error.message
                : 'GST processing failed. Review the input or server storage configuration.',
            ),
            { status: 400 },
          ),
    ),
  );
  return router;
}
