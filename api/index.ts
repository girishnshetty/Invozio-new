import { csvCell } from '../shared/csv';
import express from 'express';
import { logEvent } from './productionHttp';
import { GoogleGenAI, Type } from '@google/genai';

const app = express();

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// API Route: Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Invozio',
    timestamp: new Date().toISOString(),
  });
});

// API Route: Export GST Report in CSV format (Backend processing)
app.post('/api/export/gst-csv', (req, res) => {
  try {
    const { invoices } = req.body;
    if (!Array.isArray(invoices)) {
      return res.status(400).json({ error: 'Invoices array is required' });
    }

    // Generate CSV rows
    const headers = [
      'Invoice Number',
      'Invoice Date',
      'Customer Name',
      'Customer GSTIN',
      'Place of Supply',
      'Taxable Value (INR)',
      'CGST (INR)',
      'SGST (INR)',
      'IGST (INR)',
      'Round Off (INR)',
      'Total Invoice Value (INR)',
      'Status',
    ];

    const rows = invoices.map((inv: any) => [
      csvCell(inv.invoiceNo || ''),
      csvCell(inv.invoiceDate || ''),
      csvCell(inv.customerDetails?.customerName),
      csvCell(inv.customerDetails?.gstin || 'URP'),
      csvCell(inv.placeOfSupply || ''),
      (inv.subtotal || 0).toFixed(2),
      (inv.cgstTotal || 0).toFixed(2),
      (inv.sgstTotal || 0).toFixed(2),
      (inv.igstTotal || 0).toFixed(2),
      (inv.roundOff || 0).toFixed(2),
      (inv.grandTotal || 0).toFixed(2),
      csvCell(inv.status || 'Pending'),
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map((r) => r.join(',')),
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename=GST_Report_Invozio.csv',
    );
    return res.status(200).send(csvContent);
  } catch (err: any) {
    logEvent('csv_export_failed', {
      code: 'EXPORT_FAILURE',
      requestId: res.locals.requestId,
    });
    return res.status(500).json({ error: 'Failed to generate CSV' });
  }
});

// API Route: Export Invoices List (Standard CSV)
app.post('/api/export/invoices-csv', (req, res) => {
  try {
    const { invoices } = req.body;
    if (!Array.isArray(invoices)) {
      return res.status(400).json({ error: 'Invoices array is required' });
    }

    const headers = [
      'Invoice Number',
      'PO Number',
      'Invoice Date',
      'Due Date',
      'Billed To',
      'Total Amount (INR)',
      'Status',
      'Payment Mode',
      'Transaction Ref',
    ];

    const rows = invoices.map((inv: any) => [
      csvCell(inv.invoiceNo || ''),
      csvCell(inv.poNumber || ''),
      csvCell(inv.invoiceDate || ''),
      csvCell(inv.dueDate || ''),
      csvCell(inv.customerDetails?.customerName),
      (inv.grandTotal || 0).toFixed(2),
      csvCell(inv.status || 'Pending'),
      csvCell(inv.paymentMode || 'N/A'),
      csvCell(inv.transactionRef || 'N/A'),
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map((r) => r.join(',')),
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename=Invoice_Log_Invozio.csv',
    );
    return res.status(200).send(csvContent);
  } catch (err: any) {
    console.error('Invoices CSV Export Error:', err);
    return res.status(500).json({ error: 'Failed to generate CSV' });
  }
});

const extractions = new Set<string>();
// API Route: Parse uploaded invoice via Gemini
app.post('/api/parse-purchase-invoice', async (req, res) => {
  const user = (req as any).user;
  if (!user)
    return res.status(401).json({ error: 'Sign in to scan an invoice.' });
  if (!['org_admin','super_admin','manager','staff'].includes(user.role))
    return res.status(403).json({ error: 'Editor access is required.' });
  if (user.demo)
    return res.status(409).json({
      error:
        'External AI is disabled in the sample workspace. Use local GST extraction.',
    });
  const workspace = user.assignedOrgId;
  if (extractions.has(workspace))
    return res.status(429).json({
      error: 'An AI extraction is already running for this workspace.',
    });
  extractions.add(workspace);
  try {
    const { fileBase64, mimeType: rawMimeType } = req.body;
    if (
      typeof fileBase64 !== 'string' ||
      !fileBase64 ||
      fileBase64.length > 14e6 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(fileBase64)
    ) {
      return res.status(400).json({ error: 'fileBase64 is required' });
    }

    // Default mimeType if missing or empty
    const mimeType = rawMimeType || 'image/jpeg';
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(mimeType))
      return res.status(400).json({ error: 'Use a JPG, PNG or PDF document.' });
    const signal = AbortSignal.timeout(25000);

    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error:
          'AI extraction is not connected. Use local GST extraction or enter the details manually.',
      });
    }

    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        timeout: 10000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const config = {
      abortSignal: signal,
      systemInstruction:
        "You are an expert invoice parser. Extract the details accurately. Keep dates strictly as YYYY-MM-DD. For invoiceNo, extract the full exact reference. Ensure GSTIN is 15-character (do not extract the buyer's GSTIN). Ignore page-level sub-totals. The output MUST be a JSON object matching the requested schema.",
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          invoiceNo: {
            type: Type.STRING,
            description:
              'The exact reference number of the invoice, preserve any forward slashes, hyphens, and letters exactly.',
          },
          poNumber: {
            type: Type.STRING,
            description:
              'The exact purchase order (PO) number if present on the document, otherwise empty.',
          },
          invoiceDate: {
            type: Type.STRING,
            description: 'The invoice date strictly formatted as YYYY-MM-DD',
          },
          customerName: {
            type: Type.STRING,
            description:
              'The vendor or supplier name (the seller/issuer of the invoice, NOT Designing Space or the buyer)',
          },
          address: {
            type: Type.STRING,
            description: 'The physical address of the vendor/supplier',
          },
          gstin: {
            type: Type.STRING,
            description:
              "The 15-character GSTIN of the vendor/supplier/seller who issued the invoice. Do NOT extract the buyer's/recipient's GSTIN. Ensure it is exactly 15 characters.",
          },
          pan: {
            type: Type.STRING,
            description:
              "The 10-character PAN of the vendor/supplier. If missing, extract characters 3 to 12 from the vendor's 15-character GSTIN.",
          },
          email: {
            type: Type.STRING,
            description:
              'The vendor or supplier email address if explicitly written or clearly identifiable on the invoice.',
          },
          phone: {
            type: Type.STRING,
            description:
              'The vendor or supplier contact phone number if explicitly written on the invoice.',
          },
          subtotal: { type: Type.NUMBER },
          cgstTotal: { type: Type.NUMBER },
          sgstTotal: { type: Type.NUMBER },
          igstTotal: { type: Type.NUMBER },
          grandTotal: { type: Type.NUMBER },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                productName: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                rate: {
                  type: Type.NUMBER,
                  description:
                    'The unit price of the item before tax (exclusive of GST)',
                },
                hsnSac: { type: Type.STRING },
                gstRate: {
                  type: Type.NUMBER,
                  description:
                    'The GST tax rate percentage, e.g., 5, 12, 18 or 28',
                },
                amount: {
                  type: Type.NUMBER,
                  description:
                    'The base taxable amount for the line item (quantity * rate)',
                },
                cgst: {
                  type: Type.NUMBER,
                  description:
                    'CGST amount for this item if applicable, otherwise 0',
                },
                sgst: {
                  type: Type.NUMBER,
                  description:
                    'SGST amount for this item if applicable, otherwise 0',
                },
                igst: {
                  type: Type.NUMBER,
                  description:
                    'IGST amount for this item if applicable, otherwise 0',
                },
                total: {
                  type: Type.NUMBER,
                  description:
                    'The total amount for this item inclusive of GST',
                },
              },
            },
          },
        },
      },
    };

    const contents = {
      parts: [
        {
          inlineData: {
            data: fileBase64,
            mimeType: mimeType,
          },
        },
        {
          text: 'Analyze the provided purchase invoice (which may span multiple pages) and extract the final consolidated details. For invoiceNo, extract the complete invoice number (e.g. "CO/B/173/26-27") exactly as it appears. Extract the correct 15-character GSTIN of the vendor/supplier who is the ISSUER (the seller/vendor, e.g. listed at the top or on the letterhead). Crucially, DO NOT extract the GSTIN of Designing Space or SM Enterprises (the recipient/buyer); ignore the buyer\'s details and focus purely on the vendor\'s details. Extract the vendor\'s 10-character Permanent Account Number (PAN). If the PAN is not explicitly written on the invoice, extract characters 3 to 12 from the vendor\'s 15-character GSTIN format (e.g. GSTIN: "29AAICA3918J1ZE" contains PAN: "AAICA3918J"). Extract the vendor\'s email address and phone number if written on the invoice. For each item in the items array, the "rate" MUST be the standard EXCLUSIVE unit rate (the base rate before GST is added). Ensure you look closely at all item lines and calculate/extract the tax splits (cgst, sgst, igst) and total for each item. Ignore page-level sub-totals or headers. Keep dates in YYYY-MM-DD format strictly. Ensure numbers are numbers.',
        },
      ],
    };

    const modelCandidates = [
      'gemini-3.5-flash',
      'gemini-2.5-flash',
      'gemini-flash-latest',
    ];

    let response = null;
    let winningModel = '';
    let lastError = null;

    logEvent('ai_extraction_started', { requestId: res.locals.requestId });
    for (const model of modelCandidates) {
      let attempts = 0;
      const maxAttempts = 2;
      let delay = 1200; // start with 1.2s delay for retry
      while (attempts < maxAttempts) {
        try {
          attempts++;
          if (signal.aborted) throw new Error('Extraction timed out.');
          const generated = await ai.models.generateContent({
            model,
            contents,
            config,
          });
          if (generated) {
            response = generated;
            winningModel = model;
            logEvent('ai_extraction_completed', {
              requestId: res.locals.requestId,
            });
            break;
          }
          throw new Error(`Model ${model} returned empty response`);
        } catch (err: any) {
          if (signal.aborted) throw new Error('Extraction timed out.');
          lastError = err;
          const errStr = String(err.message || '').toLowerCase();
          const isQuotaOrRateLimit =
            errStr.includes('429') ||
            errStr.includes('quota') ||
            errStr.includes('rate limit') ||
            errStr.includes('resource_exhausted') ||
            errStr.includes('resource has been exhausted') ||
            errStr.includes('limit:');
          const isLastModel =
            model === modelCandidates[modelCandidates.length - 1];

          if (isQuotaOrRateLimit && !isLastModel) {
            logEvent('ai_provider_limited', {
              code: 'PROVIDER_LIMIT',
              requestId: res.locals.requestId,
            });
            break; // Break the retry loop and proceed to the next model candidate
          }

          const isTransient =
            errStr.includes('503') ||
            errStr.includes('high demand') ||
            errStr.includes('temporarily unavailable') ||
            errStr.includes('service unavailable') ||
            isQuotaOrRateLimit;
          if (isTransient && attempts < maxAttempts) {
            logEvent('ai_provider_retry', { requestId: res.locals.requestId });
            await new Promise((resolve: any) => setTimeout(resolve, delay));
            delay *= 2;
          } else {
            break; // Proceed to the next model candidate if non-transient or direct limit reached
          }
        }
      }
      if (response) {
        break; // Stop iterating through modelCandidates as we have successfully got a response
      }
    }

    if (!response) {
      throw (
        lastError ||
        new Error(
          'All model candidates failed to extract data from the invoice.',
        )
      );
    }

    const jsonStr = (response.text || '').trim();
    let parsedData;
    try {
      parsedData = JSON.parse(jsonStr);
    } catch (parseError) {
      // Strip markdown backticks block and attempt to re-parse
      const cleanedStr = jsonStr
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/, '')
        .replace(/```$/, '')
        .trim();
      parsedData = JSON.parse(cleanedStr);
    }

    return res.status(200).json({ data: parsedData });
  } catch (err: any) {
    logEvent('ai_extraction_failed', {
      code: 'PROVIDER_EXTRACTION_FAILURE',
      requestId: res.locals.requestId,
    });
    return res.status(502).json({
      error:
        'AI extraction could not be completed. Try local GST extraction or enter details manually.',
      requestId: res.locals.requestId,
    });
  } finally {
    extractions.delete(workspace);
  }
});

export default app;
