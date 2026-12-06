import { StockAllocation } from './WarehouseOperations';
import { today } from '../utils/billing';
import { gstCalculator, money2, validGSTIN } from '../../shared/gst';
import { api, SaaSStore } from '../utils/saasStore';
import '../gst.css';
import { formatCurrency } from '../utils/currency';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Customer, Product, Invoice, InvoiceItem, InvoiceStatus, CompanySettings } from '../types';
import { 
  generateInvoiceNumber, 
  generateReceiptNumber,
  DEFAULT_COMPANY_SETTINGS,
  validateHSN,
  calculateGrandTotal,
  convertAmountToWords,
  calculateLineItem
} from '../utils/helpers';
import { Plus, Trash, Search, ArrowLeft, Check, AlertTriangle, UploadCloud } from 'lucide-react';

interface InvoiceFormViewProps {
  customers: Customer[];
  products: Product[];
  invoices: Invoice[];
  settings: CompanySettings;
  onSave: (invoice: Invoice) => void | Promise<void>;
  onNavigate: (tab: string) => void;
  editInvoice?: Invoice; // Pluggable for edits
  isReceipt?: boolean;
  isPurchaseOrder?: boolean;
  isProforma?: boolean;
}

export const InvoiceFormView: React.FC<InvoiceFormViewProps> = ({
  customers,
  products,
  invoices,
  settings,
  onSave,
  onNavigate,
  editInvoice,
  isReceipt = false,
  isPurchaseOrder = false,
  isProforma = false
}) => {
  const companyStateCode = settings.gstin ? settings.gstin.substring(0, 2) : '29';

  // Generate default sequence-based invoice or receipt number
  const getDefaultInvoiceNumber = () => {
    if (editInvoice?.id) return editInvoice.invoiceNo;
    if (isPurchaseOrder) return '';
    const prefixStr = isReceipt ? (settings.receiptPrefix || 'REC') : isProforma ? 'PRO' : (settings.invoicePrefix || 'INV');
    const sameYearItems = invoices.filter(inv => {
      const typeMatches = isPurchaseOrder ? inv.type === 'purchase_order' : isReceipt ? inv.type === 'receipt' : isProforma ? inv.type === 'proforma' : (!inv.type || inv.type === 'invoice');
      return typeMatches && inv.invoiceNo.startsWith(prefixStr);
    });
    const seqs = sameYearItems.map(inv => {
      const match = inv.invoiceNo.match(/(\d+)$/);
      if (match) {
        return parseInt(match[1], 10);
      }
      return 0;
    });
    const maxSeq = seqs.length > 0 ? Math.max(...seqs) : 0;
    const nextSeq = maxSeq + 1;
    return isReceipt 
      ? generateReceiptNumber(nextSeq, undefined, prefixStr, settings.financialYear) 
      : generateInvoiceNumber(nextSeq, undefined, prefixStr, settings.financialYear);
  };

  // Form Field States
  const [autoInvoiceNumber, setAutoInvoiceNumber] = useState(!editInvoice?.id && !isPurchaseOrder);
  const [invoiceNo, setInvoiceNo] = useState(editInvoice?.id ? editInvoice.invoiceNo : getDefaultInvoiceNumber());
  const [poNumber, setPoNumber] = useState(editInvoice ? (editInvoice.poNumber || '') : '');
  const [invoiceDate, setInvoiceDate] = useState(editInvoice ? editInvoice.invoiceDate : today());
  const [dueDate, setDueDate] = useState('');
  
  // Custom or selected customer state
  const [selectedCustomerId, setSelectedCustomerId] = useState(editInvoice ? editInvoice.customerId : '');
  const [customerName, setCustomerName] = useState(editInvoice ? editInvoice.customerDetails.customerName : '');
  const [customerAddress, setCustomerAddress] = useState(editInvoice ? editInvoice.customerDetails.address : '');
  const [customerGstin, setCustomerGstin] = useState(editInvoice ? editInvoice.customerDetails.gstin : '');
  const [customerPan, setCustomerPan] = useState(editInvoice ? editInvoice.customerDetails.pan : '');
  const [contactPerson, setContactPerson] = useState(editInvoice ? (editInvoice.customerDetails.contactPerson || '') : '');
  const [contactEmail, setContactEmail] = useState(editInvoice ? editInvoice.customerDetails.email : '');
  const [contactPhone, setContactPhone] = useState(editInvoice ? editInvoice.customerDetails.phone : '');
  const [phoneNotification, setPhoneNotification] = useState('');

  const [countryOfSupply, setCountryOfSupply] = useState(editInvoice ? editInvoice.countryOfSupply : 'India');
  const [placeOfSupply, setPlaceOfSupply] = useState(editInvoice ? editInvoice.placeOfSupply : isPurchaseOrder ? companyStateCode : 'Karnataka (29)');
  const [gstSupplyType, setSupplyType] = useState(editInvoice?.gstSupplyType || 'regular');
  const [gstRegistrationId, setRegistrationId] = useState(editInvoice?.gstRegistrationId || 'primary');
  const [supplierInvoiceNo, setSupplierNo] = useState(editInvoice?.supplierInvoiceNo || '');
  const [reverseCharge, setReverseCharge] = useState(editInvoice?.reverseCharge || false);
  const [gstProfiles, setGSTProfiles] = useState<any[]>([]);
  useEffect(() => { const actor = SaaSStore.getSessionUser(); if (actor && ['manager','org_admin','super_admin'].includes(actor.role)) api('/gst/bootstrap').then(r => setGSTProfiles(r.registrations)).catch(() => {}); }, []);
  const [createdBy, setCreatedBy] = useState(editInvoice?.id ? editInvoice.createdBy : (settings.contactPerson || settings.businessName));

  // Items State
  const [items, setItems] = useState<InvoiceItem[]>(editInvoice ? editInvoice.items : []);

  // Payment State
  const [status, setStatus] = useState<InvoiceStatus>(editInvoice ? editInvoice.status : 'Pending');
  const [paymentDate, setPaymentDate] = useState(editInvoice?.paymentDate || '');
  const [paymentMode, setPaymentMode] = useState(editInvoice?.paymentMode || 'UPI');
  const [transactionRef, setTransactionRef] = useState(editInvoice?.transactionRef || '');
  const [notes, setNotes] = useState(editInvoice?.notes || [settings.defaultNotes, settings.customFields].filter(Boolean).join('\n'));
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const draftKey = `invozio:${settings.id || 'workspace'}:draft:${isPurchaseOrder ? 'purchase' : isReceipt ? 'receipt' : isProforma ? 'estimate' : 'invoice'}:${editInvoice?.id || 'new'}`;
  const [restored, setRestored] = useState(false);

  // Validation Warnings
  const [errors, setErrors] = useState<string[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [attachmentBase64, setAttachmentBase64] = useState<string | undefined>(editInvoice?.attachmentUrl);

  // Auto Save Feature
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [lastAutoSaveTime, setLastAutoSaveTime] = useState<string | null>(null);
  const [draftAvailable, setDraftAvailable] = useState(false);

  useEffect(() => {
    const draftStr = localStorage.getItem(draftKey);
    if (draftStr && !editInvoice) {
      setDraftAvailable(true);
    }
  }, [isPurchaseOrder, isReceipt, editInvoice]);

  useEffect(() => {
    if (!autoSaveEnabled || (localStorage.getItem(draftKey) && !restored && !lastAutoSaveTime)) return;
    
    // Auto-save debounced to 1.5 seconds after a change is made to ensure zero data loss.
    const timer = setTimeout(() => {
      handleSaveDraft();
    }, 1500);

    return () => clearTimeout(timer);
  }, [
    autoSaveEnabled, invoiceNo, autoInvoiceNumber, poNumber, invoiceDate, dueDate, selectedCustomerId, customerName,
    customerAddress, customerGstin, customerPan, contactPerson, contactEmail, contactPhone, 
    countryOfSupply, placeOfSupply, createdBy, items, status, paymentDate, paymentMode, transactionRef, notes, attachmentBase64, gstSupplyType, gstRegistrationId, supplierInvoiceNo, reverseCharge
  ]);

  const handleSaveDraft = () => {
    const draftData = {
      invoiceNo, autoInvoiceNumber, poNumber, invoiceDate, dueDate, selectedCustomerId, customerName, customerAddress,
      customerGstin, customerPan, contactPerson, contactEmail, contactPhone, 
      countryOfSupply, placeOfSupply, createdBy, items, status, paymentDate, paymentMode, transactionRef, notes, attachmentBase64, gstSupplyType, gstRegistrationId, supplierInvoiceNo, reverseCharge
    };
    if (!customerName && !items.length) return;
    localStorage.setItem(draftKey, JSON.stringify(draftData));
    setLastAutoSaveTime(new Date().toLocaleTimeString());
    setDraftAvailable(true);
  };

  const handleRestoreDraft = () => {
    const draftStr = localStorage.getItem(draftKey);
    if (draftStr) {
      try {
        const data = JSON.parse(draftStr);
        setRestored(true);
        setInvoiceNo(data.invoiceNo || '');
        setAutoInvoiceNumber(data.autoInvoiceNumber === true && !editInvoice?.id && !isPurchaseOrder);
        setPoNumber(data.poNumber || '');
        setInvoiceDate(data.invoiceDate || today());
        setDueDate(data.dueDate || '');
        setSelectedCustomerId(data.selectedCustomerId || '');
        setCustomerName(data.customerName || '');
        setCustomerAddress(data.customerAddress || '');
        setCustomerGstin(data.customerGstin || '');
        setCustomerPan(data.customerPan || '');
        setContactPerson(data.contactPerson || '');
        setContactEmail(data.contactEmail || '');
        setContactPhone(data.contactPhone || '');
        setCountryOfSupply(data.countryOfSupply || 'India');
        setPlaceOfSupply(data.placeOfSupply || 'Karnataka (29)');
        setSupplyType(data.gstSupplyType || 'regular'); setRegistrationId(data.gstRegistrationId || 'primary'); setSupplierNo(data.supplierInvoiceNo || ''); setReverseCharge(data.reverseCharge || false);
        setCreatedBy(data.createdBy || 'DESIGNING SPACE');
        setItems(data.items || []);
        setStatus(data.status || 'Pending');
        setPaymentDate(data.paymentDate || '');
        setPaymentMode(data.paymentMode || 'UPI');
        setTransactionRef(data.transactionRef || '');
        setNotes(data.notes || '');
        setAttachmentBase64(data.attachmentBase64 || undefined);
        setErrors([]);
      } catch (err) {
        console.error("Draft restore failed", err);
      }
    }
  };

  const handleClearDraft = () => {
    localStorage.removeItem(draftKey);
    setRestored(true);
    setDraftAvailable(false);
  };

  // Compute calculated sub-metrics for an item using standard helpers (Inclusive/Exclusive depending on entry type)
  const calculateItemTaxesAndTotals = (qtyStr: any, rateStr: any, rGst: number, pSupply: string, productName: string): Partial<InvoiceItem> => {
    let customerStateCode = /^\d{2}$/.test(pSupply) ? pSupply : companyStateCode;
    const match = pSupply.match(/\((\d{2})\)/);
    if (match) customerStateCode = match[1];

    const prod = products.find(p => p.productName === productName);
    const unitCost = prod ? prod.unitCost || 0 : 0;

    const result = calculateLineItem(
      qtyStr,
      rateStr,
      ['exempt','nil','non_gst','export_without_tax','sez_without_tax'].includes(gstSupplyType) ? 0 : rGst,
      isReceipt,
      isPurchaseOrder,
      isPurchaseOrder && customerGstin ? customerGstin.slice(0, 2) : (gstProfiles.find(r => r.id === gstRegistrationId)?.gstin || settings.gstin || '29').slice(0,2),
      customerStateCode,
      unitCost
    );
    if (/^(export|sez)/.test(gstSupplyType) && !gstSupplyType.endsWith('without_tax')) { result.igst = money2((result.cgst || 0) + (result.sgst || 0) + (result.igst || 0)); result.cgst = 0; result.sgst = 0; }
    if (['exempt','nil','non_gst','export_without_tax','sez_without_tax'].includes(gstSupplyType)) result.gstRate = 0;
    return result;
  };

  const handleUploadInvoice = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsScanning(true);
    setErrors([]);

    const reader = new FileReader();
    reader.onload = async (event) => {
      let resolvedMimeType = file.type;
      if (!resolvedMimeType) {
        if (file.name.toLowerCase().endsWith('.pdf')) {
          resolvedMimeType = 'application/pdf';
        } else if (file.name.toLowerCase().endsWith('.png')) {
          resolvedMimeType = 'image/png';
        } else {
          resolvedMimeType = 'image/jpeg';
        }
      }

      let dataUrl = event.target?.result as string;

      // Compress image client-side to prevent 413 Payload Too Large on Github/CloudRun deployments
      if (resolvedMimeType.startsWith('image/')) {
        try {
          dataUrl = await new Promise<string>((resolve) => {
            const img = new Image();
            img.onload = () => {
              const maxDim = 1600;
              let { width, height } = img;
              if (width > maxDim || height > maxDim) {
                if (width > height) {
                  height = Math.round((height * maxDim) / width);
                  width = maxDim;
                } else {
                  width = Math.round((width * maxDim) / height);
                  height = maxDim;
                }
              }
              const canvas = document.createElement('canvas');
              canvas.width = width;
              canvas.height = height;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, width, height);
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', 0.7));
              } else {
                resolve(dataUrl);
              }
            };
            img.onerror = () => resolve(dataUrl);
            img.src = dataUrl;
          });
          resolvedMimeType = 'image/jpeg';
        } catch (err) {
          console.warn('Image compression failed, using original', err);
        }
      }

      const base64Data = dataUrl.split(',')[1];
      setAttachmentBase64(dataUrl); // Always keep the file attached regardless of parsing success
      
      try {
        const res = await fetch('/api/parse-purchase-invoice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileBase64: base64Data,
            mimeType: resolvedMimeType
          })
        });

        if (!res.ok) {
          let errorMsg = `Server error ${res.status}`;
          
          const contentType = res.headers.get('content-type');
          if (contentType && contentType.includes('text/html')) {
             throw new Error('Backend server is unreachable. If this is deployed on a static host (like GitHub Pages), this feature requires a Node.js backend to process the AI securely.');
          }

          try {
            // Clone the response so we can read it twice
            const resClone = res.clone();
            try {
              const errorPayload = await resClone.json();
              errorMsg = errorPayload.error || errorMsg;
            } catch (e) {
              const text = await res.text();
              const plainText = text.replace(/<[^>]*>?/gm, '').trim(); // strip html
              if (plainText && plainText.length > 0) {
                errorMsg = `${errorMsg}: ${plainText.substring(0, 100)}`;
              }
            }
          } catch (inner) {}
          throw new Error(errorMsg);
        }

        const contentType = res.headers.get('content-type');
        if (contentType && contentType.includes('text/html')) {
           throw new Error('Backend server is unreachable. If this is deployed on a static host (like GitHub Pages), this feature requires a Node.js backend to process the AI securely.');
        }

        const json = await res.json();
        const data = json.data;

        if (data) {
          setSelectedCustomerId('custom');
          setInvoiceNo(data.invoiceNo || '');
        setAutoInvoiceNumber(data.autoInvoiceNumber === true && !editInvoice?.id && !isPurchaseOrder);
          setPoNumber(data.poNumber || '');
          setInvoiceDate(data.invoiceDate || today());
          setCustomerName(data.customerName || '');
          setCustomerAddress(data.address || '');
          setCustomerGstin(data.gstin || '');
          setCustomerPan(data.pan || '');
          setContactEmail(data.email || '');
          setContactPhone(data.phone || '');
          
          let scanErrors = [];
          if (!data.phone) {
            scanErrors.push('Contact number was not found in the scanned invoice. Please update it manually.');
          }
          
          let localPlaceOfSupply = placeOfSupply;
          if (data.gstin) {
            const cleanGstin = data.gstin.trim().replace(/[^a-zA-Z0-9]/g, '');
            if (cleanGstin.length >= 2) {
              const prefix = cleanGstin.substring(0, 2);
              const gstinStateToPlaceOfSupply: Record<string, string> = {
                '29': 'Karnataka (29)',
                '27': 'Maharashtra (27)',
                '07': 'Delhi (07)',
                '33': 'Tamil Nadu (33)',
                '36': 'Telangana (36)',
                '06': 'Haryana (06)',
                '32': 'Kerala (32)',
              };
              if (gstinStateToPlaceOfSupply[prefix]) {
                localPlaceOfSupply = gstinStateToPlaceOfSupply[prefix];
                setPlaceOfSupply(localPlaceOfSupply);
              }
            }
          }

          if (data.items && Array.isArray(data.items)) {
            const mappedItems = data.items.map((it: any) => {
              const baseItem = {
                id: Date.now().toString() + Math.random().toString(),
                productName: it.productName || '',
                quantity: it.quantity || 1,
                rate: it.rate || 0,
                hsnSac: it.hsnSac || '',
                gstRate: it.gstRate || 0,
              };
              const calcs = calculateItemTaxesAndTotals(baseItem.quantity, baseItem.rate, baseItem.gstRate, localPlaceOfSupply, baseItem.productName);
              return {
                ...baseItem,
                amount: typeof it.amount === 'number' ? it.amount : (calcs.amount || 0),
                cgst: typeof it.cgst === 'number' ? it.cgst : (calcs.cgst || 0),
                sgst: typeof it.sgst === 'number' ? it.sgst : (calcs.sgst || 0),
                igst: typeof it.igst === 'number' ? it.igst : (calcs.igst || 0),
                total: typeof it.total === 'number' ? it.total : (calcs.total || 0),
              } as InvoiceItem;
            });
            setItems(mappedItems);
          }
          setErrors(scanErrors);
        }
      } catch (err: any) {
        console.error('Scan error', err);
        let errorMsg = err.message;
        
        // Improve standard Gemini 503 error readability
        try {
          // If the message contains stringified JSON, parse it out
          if (errorMsg.includes('{')) {
            const extractedJsonStr = errorMsg.substring(errorMsg.indexOf('{'));
            const parsedError = JSON.parse(extractedJsonStr);
            if (parsedError?.error?.message) {
              errorMsg = parsedError.error.message;
            }
          }
        } catch (e) {
          // Let original message stand
        }
        
        setErrors([`Failed to auto-parse invoice: ${errorMsg}. You can still fill details manually.`]);
      } finally {
        setIsScanning(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePhoneChange = (val: string) => {
    setContactPhone(val);
    const cleanPhone = val.replace(/\D/g, '');
    
    // Once they type at least 10 digits
    if (cleanPhone.length >= 10) {
      const match = customers.find(c => {
        if (!c.phone) return false;
        const cPhoneClean = c.phone.replace(/\D/g, '');
        return cPhoneClean.endsWith(cleanPhone.slice(-10));
      });

      if (match) {
        if (selectedCustomerId !== match.id) {
          setSelectedCustomerId(match.id);
          setPhoneNotification(`Customer found: ${match.customerName}. Details auto-filled.`);
          setTimeout(() => setPhoneNotification(''), 4000);
        }
      } else {
        if (selectedCustomerId !== 'custom') {
          setSelectedCustomerId('custom');
        }
        setPhoneNotification('New contact number - ready for manual creation.');
        setTimeout(() => setPhoneNotification(''), 4000);
      }
    } else {
      setPhoneNotification('');
      if (selectedCustomerId && selectedCustomerId !== 'custom' && val.trim() === '') {
         setSelectedCustomerId('custom');
      }
    }
  };

  // Track if initial load to prevent overwriting edit invoice customer state
  const prevCustomerId = React.useRef(selectedCustomerId);

  // When selectedCustomerId changes logically via user action, prefill customer info
  useEffect(() => {
    // If you are editing an invoice, and the dropdown hasn't changed from the invoice's customer, 
    // do not overwrite. We only want to prepopulate if the user actively selects a NEW customer.
    if (editInvoice && selectedCustomerId === editInvoice.customerId && prevCustomerId.current === selectedCustomerId) {
      return; 
    }
    
    // Only fetch from CRM master if they actually changed the customer dropdown
    // to a different customer than what was already loaded
    if (selectedCustomerId !== prevCustomerId.current) {
        if (selectedCustomerId && selectedCustomerId !== 'custom') {
          const cust = customers.find(c => c.id === selectedCustomerId);
          if (cust) {
            setCustomerName(cust.customerName);
            setCustomerAddress(cust.address);
            setCustomerGstin(cust.gstin);
            setCustomerPan(cust.pan);
            setContactPerson(cust.contactPerson || '');
            setContactEmail(cust.email);
            setContactPhone(cust.phone);
          }
        }
        
        prevCustomerId.current = selectedCustomerId;
    }
  }, [selectedCustomerId, customers, editInvoice]);

  // Set default due date (+14 days) on date selections
  useEffect(() => {
    if (invoiceDate) {
      if (editInvoice && !dueDate) {
        setDueDate(editInvoice.dueDate);
      } else {
        const d = new Date(invoiceDate);
        if (!isNaN(d.getTime())) {
          d.setDate(d.getDate() + 14);
          setDueDate(d.toLocaleDateString('en-CA'));
        }
      }
    }
  }, [invoiceDate]);

  // Set automatic invoice number if empty on mount
  useEffect(() => {
    if (!invoiceNo) {
      setInvoiceNo(getDefaultInvoiceNumber());
    }
  }, []);

  // Synchronize Place of Supply and auto-extract PAN with customer/vendor GSTIN state code prefix
  useEffect(() => {
    if (!isReceipt && customerGstin) {
      const cleanGstin = customerGstin.trim().replace(/[^a-zA-Z0-9]/g, '');
      if (cleanGstin.length >= 2) {
        const prefix = cleanGstin.substring(0, 2);
        const gstinStateToPlaceOfSupply: Record<string, string> = {
          '29': 'Karnataka (29)',
          '27': 'Maharashtra (27)',
          '07': 'Delhi (07)',
          '33': 'Tamil Nadu (33)',
          '36': 'Telangana (36)',
          '06': 'Haryana (06)',
          '32': 'Kerala (32)',
        };
        if (!isPurchaseOrder && !editInvoice && gstinStateToPlaceOfSupply[prefix] && gstinStateToPlaceOfSupply[prefix] !== placeOfSupply) {
          setPlaceOfSupply(gstinStateToPlaceOfSupply[prefix]);
        }
      }
      if (cleanGstin.length === 15) {
        const extractedPan = cleanGstin.substring(2, 12).toUpperCase();
        if (extractedPan !== customerPan) {
          setCustomerPan(extractedPan);
        }
      }
    }
  }, [customerGstin, isReceipt, isPurchaseOrder]);



  // Opening a saved invoice must not silently recompute its historical values.
  const previousTaxSettings = useRef(`${placeOfSupply}|${gstSupplyType}|${gstRegistrationId}|${isPurchaseOrder ? customerGstin.slice(0, 2) : ''}`);
  useEffect(() => {
    const signature = `${placeOfSupply}|${gstSupplyType}|${gstRegistrationId}|${isPurchaseOrder ? customerGstin.slice(0, 2) : ''}`;
    if (previousTaxSettings.current === signature) return;
    previousTaxSettings.current = signature;
    const updated = items.map(item => {
      const calcs = calculateItemTaxesAndTotals(item.quantity, item.rate, item.gstRate, placeOfSupply, item.productName);
      return { ...item, ...calcs, total: money2((calcs.total || 0) + (item.cess || 0)) } as InvoiceItem;
    });
    setItems(updated);
  }, [placeOfSupply, gstSupplyType, gstRegistrationId, isPurchaseOrder && customerGstin.slice(0,2)]);

  // Add Item to constructor list
  const handleAddItem = (productId: string = '') => {
    let newItem: InvoiceItem = {
      id: 'item-' + Date.now() + Math.random().toString(36).substring(2, 5),
      productName: '',
      hsnSac: '',
      gstRate: 18, // Default 18%
      quantity: 1,
      rate: 0,
      amount: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      total: 0
    };

    if (productId && productId !== 'custom') {
      const prod = products.find(p => p.id === productId);
      if (prod) {
        newItem.productId = prod.id;
        newItem.unitCost = prod.unitCost;
        newItem.productName = prod.productName;
        newItem.hsnSac = prod.hsnSac;
        newItem.gstRate = prod.gstRate;
        newItem.rate = prod.defaultRate;
        
        const calcs = calculateItemTaxesAndTotals(newItem.quantity, newItem.rate, newItem.gstRate, placeOfSupply, newItem.productName);
        newItem = { ...newItem, ...calcs } as InvoiceItem;
      }
    }

    setItems([...items, newItem]);
  };

  // Modify an item in the array list
  const handleUpdateItem = (index: number, key: keyof InvoiceItem, value: any) => {
    const list = [...items];
    const target = { ...list[index] };
    
    // Assign value
    if (key === 'quantity') {
      target.quantity = value;
    } else if (key === 'rate') {
      target.rate = value;
    } else if (key === 'gstRate') {
      target.gstRate = value === '' ? 18 : Number(value);
    } else {
      (target as any)[key] = value;
    }

    // Live calculate
    const calcs = calculateItemTaxesAndTotals(target.quantity, target.rate, target.gstRate, placeOfSupply, target.productName);
    list[index] = { ...target, ...calcs, total: money2((calcs.total || 0) + (target.cess || 0)) } as InvoiceItem;
    setItems(list);
  };

  // Remove item from grid
  const handleRemoveItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  // Live calculations using helpers
  const {
    subtotal: rawSubtotal,
    cgstTotal: rawCgst,
    sgstTotal: rawSgst,
    igstTotal: rawIgst,
    cessTotal: rawCess,
    roundOff: calculatedRoundOff,
    grandTotal: roundedGrandTotal
  } = calculateGrandTotal(items, placeOfSupply);

  // Form live validation flag
  const isFormValid = (() => {
    if (!customerName.trim()) return false;
    if (!isPurchaseOrder && !customerAddress.trim()) return false;
    if (!isPurchaseOrder && !contactPhone.trim()) return false;
    
    if (contactEmail.trim()) {
      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailPattern.test(contactEmail.trim())) return false;
    }
    if (!isReceipt && customerGstin.trim() && customerGstin.trim().length !== 15) return false;
    if (customerPan.trim() && customerPan.trim().length !== 10) return false;
    
    if (items.length === 0) {
      if (isPurchaseOrder && attachmentBase64) {
        // allow empty items if attachment is present for purchase invoice
      } else {
        return false;
      }
    }
    
    return items.every(item => {
      const isItemNameValid = !!item.productName.trim();
      const isItemHsnValid = (isReceipt || isPurchaseOrder) ? true : validateHSN(item.hsnSac);
      const isItemRateValid = Number(item.rate) > 0;
      const isItemQuantityValid = Number(item.quantity) > 0;
      const isItemGstValid = (isReceipt || isPurchaseOrder) ? true : [0, 3, 5, 12, 18, 28, 40].includes(Number(item.gstRate));
      
      return isItemNameValid && isItemHsnValid && isItemRateValid && isItemQuantityValid && isItemGstValid;
    });
  })();

  const clientValidation = attempted ? {
    customerName: !customerName.trim() ? "Client name is required." : "",
    customerAddress: (!isPurchaseOrder && !customerAddress.trim()) ? "Billing address is required." : "",
    contactPhone: (!isPurchaseOrder && !contactPhone.trim()) ? "Phone number is required." : "",
    contactEmail: (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) ? "Client email address is invalid format." : "",
    customerGstin: (!isReceipt && customerGstin.trim() && customerGstin.trim().length !== 15) ? "GSTIN must contain exactly 15 characters (Standard format)." : "",
    customerPan: (customerPan.trim() && customerPan.trim().length !== 10) ? "PAN must contain exactly 10 alphanumeric characters." : ""
  } : {} as Record<string, string>;

  // Final Form Submit trigger with explicit validation rules
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setAttempted(true);
    const verifFlags: string[] = [];

    // Validations
    if (!invoiceNo.trim()) verifFlags.push(isPurchaseOrder ? 'Purchase Invoice number is blank.' : isReceipt ? 'Receipt number is blank.' : isProforma ? 'Pro-forma Invoice number is blank.' : 'Invoice number is blank.');
    
    // Check sequence uniqueness (for new invoices)
    if (!editInvoice?.id && !autoInvoiceNumber) {
      const isDuplicated = invoices.some(i => {
        const typeMatches = isPurchaseOrder ? i.type === 'purchase_order' : isReceipt ? i.type === 'receipt' : isProforma ? i.type === 'proforma' : (!i.type || i.type === 'invoice');
        return typeMatches && i.invoiceNo.toLowerCase().trim() === invoiceNo.toLowerCase().trim();
      });
      if (isDuplicated) verifFlags.push(`${isPurchaseOrder ? 'Purchase Invoice' : isReceipt ? 'Receipt' : isProforma ? 'Pro-forma Invoice' : 'Invoice'} Number "${invoiceNo}" is already utilized on another ledger.`);
    }

    if (!customerName.trim()) verifFlags.push('Billing Customer Name is required.');
    
    // PO Number validation
    if (poNumber.trim()) {
      if (poNumber.trim().length > 100) {
        verifFlags.push('PO Number cannot exceed 100 characters.');
      }
      if (!/^[a-zA-Z0-9-/_]+$/.test(poNumber.trim().replace(/\s/g, ''))) {
        verifFlags.push('PO Number contains invalid characters. Only alphanumeric, -, /, _ are allowed.');
      }
    }
    
    // GSTIN Rule: 15 chars if loaded
    if (!isReceipt && customerGstin.trim() && customerGstin.trim().length !== 15) {
      verifFlags.push('Customer GSTIN must contain exactly 15 characters (Standard format).');
    }

    // PAN Rule: 10 chars if loaded
    if (customerPan.trim() && customerPan.trim().length !== 10) {
      verifFlags.push('Customer PAN must contain exactly 10 alphanumeric characters.');
    }

    // Email validation
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (contactEmail.trim() && !emailPattern.test(contactEmail.trim())) {
      verifFlags.push('Contact email address is invalid.');
    }

    // Phone validation (Indian Standard check)
    if (!isPurchaseOrder && !contactPhone.trim()) {
      verifFlags.push('Contact phone number is required.');
    }

    if (items.length === 0) {
      if (!(isPurchaseOrder && attachmentBase64)) {
        verifFlags.push(isPurchaseOrder ? 'Purchase Invoice must contain at least one billable product or service.' : isReceipt ? 'Receipt must contain at least one billable product or service.' : isProforma ? 'Pro-forma Invoice must contain at least one billable product or service.' : 'Invoice must contain at least one billable product or service.');
      }
    }

    // Items sanity
    items.forEach((item, index) => {
      if (!item.productName.trim()) {
        verifFlags.push(`Item ${index + 1}: Product description is required.`);
      }
      if (!isReceipt && !isPurchaseOrder && !validateHSN(item.hsnSac)) {
        verifFlags.push(`Item ${index + 1}: HSN code must be between 4 and 8 digits.`);
      }
      if (!isReceipt && !isPurchaseOrder && ![0, 3, 5, 12, 18, 28, 40].includes(Number(item.gstRate))) {
        verifFlags.push(`Item ${index + 1}: GST percentage must be chosen from select option.`);
      }
      if (!item.rate || Number(item.rate) <= 0) {
        verifFlags.push(`Item ${index + 1}: Selling price is required and must be greater than 0.`);
      }
      if (!item.quantity || Number(item.quantity) <= 0) {
        verifFlags.push(`Item ${index + 1}: Quantity is required and must be greater than 0.`);
      }
    });

    if (verifFlags.length > 0) {
      setErrors(verifFlags);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setErrors([]);

    if (customerGstin && customerGstin !== editInvoice?.customerDetails.gstin && !validGSTIN(customerGstin)) { setErrors(['GSTIN format or checksum is invalid.']); return; }
    // Preserve the same rounded values shown in the live form.
    const finalItems: InvoiceItem[] = items.map(item => {
      const quantity = Number(item.quantity) || 0;
      const rate = Number(item.rate) || 0;
      const gstRate = isReceipt ? 0 : (Number.isFinite(Number(item.gstRate)) ? Number(item.gstRate) : 18);
      const isLocal = (placeOfSupply.match(/\((\d{2})\)/)?.[1] || placeOfSupply || companyStateCode) === companyStateCode;

      let amount = 0;
      let totalGst = 0;
      let total = 0;

      if (isReceipt) {
        total = quantity * rate;
        amount = total;
      } else if (isPurchaseOrder) {
        // GST is EXCLUSIVE for purchase orders (Purchase Invoices)
        amount = quantity * rate;
        totalGst = amount * (gstRate / 100);
        total = amount + totalGst;
      } else {
        // GST is INCLUSIVE for standard sales GST invoices
        total = quantity * rate;
        amount = total / (1 + gstRate / 100);
        totalGst = total - amount;
      }

      return {
        ...item,
        quantity,
        rate,
        gstRate,
        amount: item.amount,
        cgst: item.cgst,
        sgst: item.sgst,
        igst: item.igst,
        cess: item.cess || 0,
        total: item.total,
      };
    });

    // Success save mapping
    const finalCustomerInfo: Customer = {
      id: selectedCustomerId && selectedCustomerId !== 'custom' ? selectedCustomerId : 'cust-' + Date.now(),
      customerName: customerName.toUpperCase().trim(),
      address: customerAddress.trim(),
      gstin: isReceipt ? '' : customerGstin.toUpperCase().trim(),
      pan: customerPan.toUpperCase().trim(),
      contactPerson: contactPerson.trim(),
      email: contactEmail.trim(),
      phone: contactPhone.trim()
    };

    const finalInvoiceObj: Invoice = {
      id: editInvoice?.id || crypto.randomUUID(),
      invoiceNo: invoiceNo.trim(),
      autoInvoiceNumber: autoInvoiceNumber && !editInvoice?.id && !isPurchaseOrder,
      poNumber: poNumber.trim() || undefined,
      invoiceDate,
      dueDate,
      createdAt: editInvoice?.id ? editInvoice.createdAt : new Date().toISOString(),
      customerId: finalCustomerInfo.id,
      customerDetails: finalCustomerInfo,
      items: finalItems,
      countryOfSupply,
      placeOfSupply,
      gstSupplyType, gstRegistrationId, supplierInvoiceNo: supplierInvoiceNo.trim() || undefined, reverseCharge,
      createdBy,
      subtotal: rawSubtotal,
      cgstTotal: isReceipt ? 0 : rawCgst,
      sgstTotal: isReceipt ? 0 : rawSgst,
      igstTotal: isReceipt ? 0 : rawIgst,
      cessTotal: isReceipt ? 0 : rawCess,
      roundOff: calculatedRoundOff,
      grandTotal: roundedGrandTotal,
      status,
      paymentDate: status !== 'Pending' ? (paymentDate || today()) : undefined,
      paymentMode: status !== 'Pending' ? paymentMode : undefined,
      transactionRef: status !== 'Pending' ? transactionRef : undefined,
      type: isPurchaseOrder ? 'purchase_order' : isReceipt ? 'receipt' : isProforma ? 'proforma' : 'invoice',
      notes: notes.trim(),
      attachmentUrl: attachmentBase64,
    };

    setSaving(true);
    try {
      await onSave(finalInvoiceObj);
      localStorage.removeItem(draftKey);
      setDraftAvailable(false);
    } catch (error: any) { setErrors([error.message || 'Could not save this invoice. Your draft has been kept.']); }
    finally { setSaving(false); }
  };

  return (
    <div className="invoice-editor bg-white rounded-2xl border border-slate-200 p-6 shadow-sm font-sans mx-auto max-w-5xl">
      {/* View Title */}
      <div className="editor-heading flex items-center justify-between mb-6 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate(isPurchaseOrder ? 'purchase_orders' : isReceipt ? 'receipts' : 'invoices')}
            className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-slate-900 transition cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex-1">
            <h2 className="text-lg font-bold text-slate-900">
              {isPurchaseOrder
                ? (editInvoice ? 'Revise Purchase Invoice' : 'Create Purchase Invoice')
                : isReceipt 
                ? (editInvoice ? 'Revise Bill Receipt' : 'Create Bill Receipt') 
                : isProforma
                ? (editInvoice ? 'Revise Pro-forma Invoice' : 'Create Pro-forma Invoice')
                : (editInvoice ? 'Edit invoice' : 'Create invoice')}
            </h2>
            <p className="text-xs text-slate-500">
              {isReceipt 
                ? 'Draft billable receipts for Invozio clients' 
                : isPurchaseOrder ? 'Draft or scan inbound vendor purchase invoices'
                : isProforma ? 'Draft estimating pro-forma document for clients'
                : 'Create something professional for your customer.'}
            </p>
          </div>
        </div>
        
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2 cursor-pointer select-none border border-slate-200 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 transition">
              <input 
                type="checkbox" 
                checked={autoSaveEnabled} 
                onChange={(e) => setAutoSaveEnabled(e.target.checked)} 
                className="w-3.5 h-3.5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
              />
              Autosave draft
            </label>
            {lastAutoSaveTime && (
              <span className="text-[10px] text-slate-400 font-mono">
                Saved: {lastAutoSaveTime}
              </span>
            )}
            {draftAvailable && (
              <div className="flex items-center gap-1">
                <button onClick={handleRestoreDraft} className="text-[10px] font-bold px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 rounded-lg uppercase transition">
                  Restore Draft
                </button>
                <button onClick={handleClearDraft} className="text-[10px] p-1.5 text-rose-400 hover:bg-rose-50 hover:text-rose-600 rounded-lg transition" title="Clear Draft">
                  <Trash className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
          
          {isPurchaseOrder && (
            <div className="flex items-center gap-3">
              {attachmentBase64 && (
                <a href={attachmentBase64} download={"Scanned_Invoice"} target="_blank" rel="noreferrer" className="flex items-center gap-2 px-4 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 font-bold text-xs uppercase rounded-lg transition border border-slate-200">
                  View Scanned
                </a>
              )}
              <div>
                <input 
                  type="file" 
                  id="upload-invoice" 
                  style={{display: 'none'}} 
                  accept="image/*,application/pdf"
                  onChange={handleUploadInvoice}
                />
                <label htmlFor="upload-invoice" className="flex items-center gap-2 px-4 py-2 bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs uppercase cursor-pointer rounded-lg transition border border-blue-200">
                  <UploadCloud className="w-4 h-4" />
                  {isScanning ? 'Scanning...' : 'Scan Invoice'}
                </label>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Errors Alert Drawer */}
      {errors.length > 0 && (
        <div className="mb-6 p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 space-y-1">
          <div className="flex items-center gap-1.5 font-bold text-rose-900 text-xs uppercase mb-1">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            {isReceipt ? 'Receipt Validation Blocks' : 'Invoice Validation Blocks'}
          </div>
          <ul className="list-disc pl-5 text-xs space-y-1">
            {errors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Primary Builder Forms */}
      <form onSubmit={handleSubmit} className="space-y-6">
        
        {/* SECTION 1: Key Metadata */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4 p-4 bg-slate-50 rounded-xl border border-slate-100">
          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                {isReceipt ? 'Receipt Number *' : 'Invoice Number *'}
              </label>
              <button 
                type="button" 
                onClick={() => { setInvoiceNo(getDefaultInvoiceNumber()); setAutoInvoiceNumber(!editInvoice?.id && !isPurchaseOrder); }}
                className="text-[9px] font-bold text-blue-500 hover:text-blue-700 uppercase tracking-wider bg-blue-50 px-1.5 py-0.5 rounded cursor-pointer"
                title="Auto-generate next sequence based on settings"
              >
                Auto Generate
              </button>
            </div>
            <input
              type="text"
              required
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono text-xs font-bold text-slate-900 uppercase focus:outline-none focus:ring-1 focus:ring-blue-500"
              placeholder="INV/YYYY-YY/001"
              aria-label="Invoice number" value={invoiceNo}
              onChange={(e) => { setInvoiceNo(e.target.value); setAutoInvoiceNumber(false); }}
            />
            {autoInvoiceNumber && <small>Final number assigned when saved.</small>}
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Purchase Order (PO) Number</label>
            <input
              type="text"
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              placeholder="Enter PO Number"
              maxLength={100}
              aria-label="Purchase order number" value={poNumber}
              onChange={(e) => setPoNumber(e.target.value)}
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Invoice Date *</label>
            <input
              type="date"
              required
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              aria-label="Invoice date" value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Due Date *</label>
            <input
              type="date"
              required
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              aria-label="Due date" value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Operator/Created By</label>
            <input
              type="text"
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs font-medium text-slate-705 focus:outline-none focus:ring-1 focus:ring-blue-500"
              value={createdBy}
              onChange={(e) => setCreatedBy(e.target.value)}
            />
          </div>
        </div>

        {/* SECTION 2: Billing Customer parameters */}
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{isPurchaseOrder ? 'Vendor Details' : 'Customer details'}</h3>
            
            {/* Quick prefill selector */}
            <div className="flex items-center gap-2 w-full md:w-auto">
              <span className="text-xs text-slate-500 flex-shrink-0">{isPurchaseOrder ? 'Load Vendor Profile:' : 'Load Client Profile:'}</span>
              <select
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50 text-slate-800 focus:outline-none"
                aria-label="Customer profile" value={selectedCustomerId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedCustomerId(val);
                  if (val === 'custom' || val === '') {
                    setCustomerName('');
                    setCustomerAddress('');
                    setCustomerGstin('');
                    setCustomerPan('');
                    setContactPerson('');
                    setContactEmail('');
                    setContactPhone('');
                  }
                }}
              >
                <option value="">-- Choose Profile --</option>
                <option value="custom">[Create Direct Custom Profile]</option>
                {customers.map(c => (
                  <option key={c.id} value={c.id}>{c.customerName}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className={isReceipt ? "md:col-span-3" : "md:col-span-2"}>
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">{isPurchaseOrder ? 'Vendor Legal Entity Name *' : 'Client Legal Entity Name *'}</label>
              <input
                type="text"
                required
                className={`w-full px-3 py-2 border rounded-lg text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 ${clientValidation.customerName ? 'border-rose-300' : 'border-slate-200'}`}
                placeholder="e.g. AMAZON SELLER SERVICES PVT LTD"
                aria-label="Customer name" value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
              {clientValidation.customerName && (
                <p className="text-rose-500 text-[10px] mt-1 font-semibold">{clientValidation.customerName}</p>
              )}
            </div>

            {!isReceipt && (
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Place of Supply *</label>
                <select
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                  aria-label="Place of supply" value={placeOfSupply}
                  onChange={(e) => setPlaceOfSupply(e.target.value)}
                >
                  {!/[A-Za-z]/.test(placeOfSupply) && <option value={placeOfSupply}>State code {placeOfSupply}</option>}
                  {[
                    "Karnataka (29)",
                    "Maharashtra (27)",
                    "Delhi (07)",
                    "Tamil Nadu (33)",
                    "Telangana (36)",
                    "Haryana (06)",
                    "Kerala (32)"
                  ].map(option => {
                    const match = option.match(/\((\d{2})\)/);
                    const optCode = match ? match[1] : '29';
                    const isIntra = optCode === companyStateCode;
                    return (
                      <option key={option} value={option}>
                        {option} {isIntra ? '[Intrastate splits: CGST+SGST]' : '[Interstate split: IGST]'}
                      </option>
                    )
                  })}
                </select>
              </div>
            )}

            {!isReceipt && <details className="md:col-span-3 card p-4"><summary className="text-xs font-semibold cursor-pointer">GST classification, supplier reference & cess</summary><div className="gst-form-grid mt-4"><label className="gst-field"><span>Supply classification</span><select aria-label="GST supply classification" value={gstSupplyType} onChange={e => setSupplyType(e.target.value)}>{['regular','export_with_tax','export_without_tax','sez_with_tax','sez_without_tax','exempt','nil','non_gst','deemed_export'].map(s => <option key={s} value={s}>{s.replace(/_/g,' ')}</option>)}</select></label><label className="gst-field"><span>GST registration</span><select aria-label="Invoice GST registration" value={gstRegistrationId} onChange={e => setRegistrationId(e.target.value)}>{gstProfiles.length ? gstProfiles.map(r => <option key={r.id} value={r.id}>{r.name} · {r.gstin}</option>) : <option value={gstRegistrationId}>{gstRegistrationId}</option>}</select></label>{isPurchaseOrder && <label className="gst-field"><span>Supplier invoice number</span><input value={supplierInvoiceNo} onChange={e => setSupplierNo(e.target.value)} /></label>}<label className="gst-check"><input type="checkbox" checked={reverseCharge} onChange={e => setReverseCharge(e.target.checked)} />Reverse-charge supply</label></div><p className="text-xs text-slate-500 mt-3">Cess is entered as an amount for each line below. ITC eligibility is reviewed separately in GST Management.</p>{items.map((item,index) => <label key={item.id} className="gst-field mt-3"><span>Cess amount · {item.productName || `Item ${index + 1}`}</span><input aria-label={`Cess amount item ${index + 1}`} type="number" step="0.01" min="0" value={item.cess || 0} onChange={e => handleUpdateItem(index,'cess',Number(e.target.value))} /></label>)}</details>}
            <div className="md:col-span-3">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Client Postal Address *</label>
              <textarea
                rows={2}
                required
                className={`w-full px-3 py-2 border rounded-lg text-xs text-slate-700 font-sans focus:outline-none focus:ring-1 focus:ring-blue-500 ${clientValidation.customerAddress ? 'border-rose-300' : 'border-slate-200'}`}
                placeholder="Complete billing address..."
                aria-label="Customer address" value={customerAddress}
                onChange={(e) => setCustomerAddress(e.target.value)}
              />
              {clientValidation.customerAddress && (
                <p className="text-rose-500 text-[10px] mt-1 font-semibold">{clientValidation.customerAddress}</p>
              )}
            </div>

            {!isReceipt && (
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">GSTIN (15 Alphanumerics)</label>
                <input
                  type="text"
                  maxLength={15}
                  className={`w-full px-3 py-2 border rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 uppercase ${clientValidation.customerGstin ? 'border-rose-300' : 'border-slate-200'}`}
                  placeholder="29AAICA3918J1ZE"
                  aria-label="Customer GSTIN" value={customerGstin}
                  onChange={(e) => setCustomerGstin(e.target.value)}
                />
                {clientValidation.customerGstin && (
                  <p className="text-rose-500 text-[10px] mt-1 font-semibold">{clientValidation.customerGstin}</p>
                )}
              </div>
            )}

            <div className={isReceipt ? "md:col-span-1" : ""}>
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">PAN (10 Characters)</label>
              <input
                type="text"
                maxLength={10}
                className={`w-full px-3 py-2 border rounded-lg font-mono text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 uppercase ${clientValidation.customerPan ? 'border-rose-300' : 'border-slate-200'}`}
                placeholder="AAICA3918J"
                aria-label="Customer PAN" value={customerPan}
                onChange={(e) => setCustomerPan(e.target.value)}
              />
              {clientValidation.customerPan && (
                <p className="text-rose-500 text-[10px] mt-1 font-semibold">{clientValidation.customerPan}</p>
              )}
            </div>

            <div className={isReceipt ? "md:col-span-2" : ""}>
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Contact Person Name</label>
              <input
                type="text"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none"
                placeholder="e.g. Anand V Sunkad"
                aria-label="Contact person" value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Contact Email Address</label>
              <input
                type="email"
                className={`w-full px-3 py-2 border rounded-lg text-xs text-slate-800 focus:outline-none font-mono ${clientValidation.contactEmail ? 'border-rose-300' : 'border-slate-200'}`}
                placeholder="contact@company.com"
                aria-label="Customer email" value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
              {clientValidation.contactEmail && (
                <p className="text-rose-500 text-[10px] mt-1 font-semibold">{clientValidation.contactEmail}</p>
              )}
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Contact Mobile (India format) *</label>
              <input
                type="text"
                required
                className={`w-full px-3 py-2 border rounded-lg text-xs text-slate-800 focus:outline-none font-mono ${clientValidation.contactPhone ? 'border-rose-300' : 'border-slate-200'}`}
                placeholder="+91 XXXXX XXXXX"
                aria-label="Customer phone" value={contactPhone}
                onChange={(e) => handlePhoneChange(e.target.value)}
              />
              {clientValidation.contactPhone && (
                <p className="text-rose-500 text-[10px] mt-1 font-semibold">{clientValidation.contactPhone}</p>
              )}
              {phoneNotification && !clientValidation.contactPhone && (
                <p className={`text-[10px] mt-1 font-semibold ${phoneNotification.includes('ready') ? 'text-amber-500' : 'text-emerald-500'}`}>
                  {phoneNotification}
                </p>
              )}
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Country of Supply</label>
              <input
                type="text"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs text-slate-805 bg-slate-50 font-mono"
                value={countryOfSupply}
                onChange={(e) => setCountryOfSupply(e.target.value)}
                disabled
              />
            </div>
          </div>
        </div>

        {/* SECTION 3: Dynamic Item Grid Constructor */}
        <div className="space-y-4 pt-4 border-t border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Items</h3>
            
            {/* Quick product catalog prefill */}
            <div className="flex items-center gap-1">
              <span className="text-slate-500 flex-shrink-0">Insert Product Catalog:</span>
              <select
                className="px-2 py-1 border border-slate-200 rounded-lg bg-slate-50 font-bold"
                onChange={(e) => {
                  if (e.target.value) {
                    handleAddItem(e.target.value);
                    e.target.value = ''; // Reset select
                  }
                }}
              >
                <option value="">-- Choose Item --</option>
                {products.map(p => (
                  <option key={p.id} value={p.id}>{p.productName} ({p.gstRate}%)</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleAddItem()}
                className="px-2.5 py-1 text-[#0F172A] bg-[#FACC15] hover:bg-[#E2B710] rounded-lg font-bold flex items-center gap-1 cursor-pointer transition shadow-sm font-sans text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Custom Item
              </button>
            </div>
          </div>

          {/* Desktop header row of titles */}
          {items.length > 0 && (
            <div className="hidden md:grid grid-cols-12 gap-3 px-4 py-2 bg-slate-100 border border-slate-200 rounded-lg font-bold uppercase text-[9px] tracking-wider text-slate-500 select-none">
              <div className={isReceipt ? "col-span-6" : "col-span-4"}>Sl No &amp; Product/Service Description</div>
              {!isReceipt && <div className="col-span-2 text-center">HSN/SAC Code</div>}
              {!isReceipt && <div className="col-span-1 text-center">GST Rate</div>}
              <div className={isReceipt ? "col-span-2 text-center" : "col-span-1 text-center"}>Quantity</div>
              <div className={isReceipt ? "col-span-2 text-right" : "col-span-2 text-right"}>
                {isPurchaseOrder ? "Rate (Excl. GST)" : isReceipt ? "Selling Price" : "Selling Price (Incl. GST)"}
              </div>
              <div className="col-span-1 text-right">Total (INR)</div>
              <div className="col-span-1"></div>
            </div>
          )}

          {items.length === 0 ? (
            <div className="text-center py-12 bg-slate-50/50 rounded-xl border border-dashed border-slate-200 text-slate-400 text-xs text-slate-400">
              No items have been appended to this workspace yet. Select a product from the dropdown above.
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item, idx) => {
                const isNameValid = !!item.productName.trim();
                const isHsnValid = (isReceipt || isPurchaseOrder) ? true : validateHSN(item.hsnSac);
                const isGstValid = (isReceipt || isPurchaseOrder) ? true : [0, 3, 5, 12, 18, 28, 40].includes(Number(item.gstRate));
                const isQtyValid = Number(item.quantity) > 0;
                const isRateValid = Number(item.rate) > 0;

                return (
                  <div key={item.id} className="relative p-4 bg-slate-50/50 hover:bg-slate-50 border border-slate-200/85 rounded-xl grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                    
                    {/* SL Row Badge & Product Name */}
                    <div className={isReceipt ? "md:col-span-6" : "md:col-span-4"}>
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-slate-200 text-[10px] font-bold text-slate-600 flex items-center justify-center font-mono">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          required
                          className={`w-full px-2.5 py-1.5 border rounded-md bg-white text-xs font-semibold focus:outline-none focus:border-[#FACC15] focus:ring-1 focus:ring-[#FACC15] ${!isNameValid ? 'border-rose-300' : 'border-slate-200'}`}
                          placeholder="Description of Goods or Services..."
                          value={item.productName}
                          onChange={(e) => handleUpdateItem(idx, 'productName', e.target.value)}
                        />
                      </div>
                      {!isNameValid && (
                        <p className="text-rose-500 text-[10px] ml-7 mt-0.5">Product description is required.</p>
                      )}
                    </div>

                    {/* HSN SAC (4-8 digits validation) */}
                    {!isReceipt && (
                      <div className="md:col-span-2">
                        <input
                          type="text"
                          maxLength={8}
                          className={`w-full px-2 py-1.5 border rounded-md bg-white text-xs font-mono text-center focus:outline-none ${!isHsnValid ? 'border-rose-300' : 'border-slate-200'}`}
                          placeholder="HSN (4-8)"
                          value={item.hsnSac}
                          onChange={(e) => {
                            const cleaned = e.target.value.replace(/[^0-9]/g, '');
                            handleUpdateItem(idx, 'hsnSac', cleaned);
                          }}
                        />
                        {!isHsnValid && (
                          <p className="text-rose-500 text-[10px] text-center mt-0.5">4 to 8 digits.</p>
                        )}
                      </div>
                    )}

                    {/* GST dropdown: restricted to 5%, 12%, 18%, 40% */}
                    {!isReceipt && (
                      <div className="md:col-span-1">
                        <select
                          className={`w-full px-1 py-1.5 border bg-white text-xs text-center rounded-md focus:outline-none ${isGstValid ? 'border-slate-200' : 'border-rose-300 bg-rose-50/10'}`}
                          value={item.gstRate}
                          onChange={(e) => handleUpdateItem(idx, 'gstRate', e.target.value)}
                        >
                          <option value={0}>0%</option>
                          <option value={3}>3%</option>
                          <option value={5}>5%</option>
                          <option value={12}>12%</option>
                          <option value={18}>18%</option>
                          <option value={28}>28%</option>
                          <option value={40}>40%</option>
                        </select>
                        {!isGstValid && (
                          <p className="text-rose-500 text-[10px] text-center mt-0.5 font-bold">Required.</p>
                        )}
                      </div>
                    )}

                    {/* QTY */}
                    <div className={isReceipt ? "md:col-span-2" : "md:col-span-1"}>
                      <input
                        type="text"
                        required
                        className={`w-full px-2 py-1.5 border rounded-md bg-white text-xs font-mono text-center focus:outline-none ${!isQtyValid ? 'border-rose-300' : 'border-slate-200'}`}
                        placeholder="Qty"
                        value={item.quantity}
                        onChange={(e) => {
                          const cleaned = e.target.value.replace(/[^0-9]/g, '');
                          handleUpdateItem(idx, 'quantity', cleaned);
                        }}
                      />
                      {!isQtyValid && (
                        <p className="text-rose-500 text-[10px] text-center mt-0.5 font-bold">Required.</p>
                      )}
                    </div>

                    {/* SELLING PRICE */}
                    <div className={isReceipt ? "md:col-span-2" : "md:col-span-2"}>
                      <input
                        type="text"
                        required
                        className={`w-full px-2 py-1.5 border rounded-md bg-white text-xs font-mono text-right focus:outline-none ${!isRateValid ? 'border-rose-300' : 'border-slate-200'}`}
                        placeholder={isPurchaseOrder ? "Rate (Excl. GST)" : isReceipt ? "Selling Price" : "Price (Incl. GST)"}
                        value={item.rate}
                        onChange={(e) => {
                          let cleaned = e.target.value.replace(/[^0-9.]/g, '');
                          const parts = cleaned.split('.');
                          if (parts.length > 2) {
                            cleaned = parts[0] + '.' + parts.slice(1).join('');
                          }
                          handleUpdateItem(idx, 'rate', cleaned);
                        }}
                      />
                      {!isRateValid && (
                        <p className="text-rose-500 text-[10px] text-right mt-0.5 font-bold">Required.</p>
                      )}
                    </div>

                    {/* Total Line Calculation indicator */}
                    <div className="md:col-span-1 text-right font-mono text-xs font-bold text-slate-900 pr-1 select-none">
                      {formatCurrency(item.total)}
                    </div>

                    {/* Delete Button */}
                    <div className="md:col-span-1 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(idx)}
                        className="p-1 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-md cursor-pointer transition"
                        title="Delete Item Row"
                      >
                        <Trash className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* SECTION 4: Payment State details */}
        <div className="p-4 bg-slate-50 rounded-xl border border-slate-200/60 pt-4 space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Payment details</h3>
          
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Settlement Status</label>
              <select
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                value={status}
                onChange={(e) => {
                  const newStatus = e.target.value as InvoiceStatus;
                  setStatus(newStatus);
                  if (newStatus === 'Paid') {
                    setPaymentDate(invoiceDate || today());
                  }
                }}
              >
                <option value="Pending">{isPurchaseOrder ? 'Due / Unpaid' : 'Pending / Unpaid'}</option>
                <option value="Paid">Fully Paid</option>
                <option value="Partially Paid">Partially Settled</option>
                <option value="Cancelled">Aborted / Cancelled</option>
              </select>
            </div>

            {status !== 'Pending' && (
              <>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Settlement Date</label>
                  <input
                    type="date"
                    required
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Payment Mode</label>
                  <select
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none"
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                  >
                    <option value="UPI">UPI Payment</option>
                    <option value="NEFT">Bank Transfer (NEFT/IMPS)</option>
                    <option value="Cheque">Bank Clearing Cheque</option>
                    <option value="Cash">Physical Hard Cash</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Transaction Ref / UTR No</label>
                  <input
                    type="text"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 font-mono focus:outline-none"
                    placeholder="TXN9611818296YBL001"
                    value={transactionRef}
                    onChange={(e) => setTransactionRef(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>
        </div>

        {!isReceipt && items.some(item => products.find(p => p.id === item.productId)?.trackStock) && <section className="card expansion-panel invoice-stock-allocations"><h3>Stock locations & traceability</h3><p className="muted">Choose the physical units for this document. Availability is checked when posting.</p>{items.map((item, index) => { const product = products.find(p => p.id === item.productId); return product?.trackStock ? <div key={item.id}><strong>{item.productName}</strong><StockAllocation product={isPurchaseOrder ? { ...product, trackingMode: 'none' } : product} item={item} onChange={patch => setItems(current => current.map((line, i) => { if (i !== index) return line; const updated = { ...line, ...patch }; return { ...updated, ...calculateItemTaxesAndTotals(updated.quantity, updated.rate, updated.gstRate, placeOfSupply, updated.productName) }; }))} /></div> : null; })}</section>}
        {/* Notes / Remarks Input Area */}
        <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl mt-6">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
            Notes &amp; Remarks (Optional)
          </label>
          <textarea
            className="w-full h-16 px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white text-slate-800 focus:outline-none"
            placeholder={isReceipt ? "Enter payment details, delivery remarks, receipt reference..." : "Enter specific notes, terms, bank details or client reference..."}
            aria-label="Invoice notes" value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {/* SECTION 5: Summary Calculation Sheet & Saving controls */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6 pt-6 border-t border-slate-100">
          
          <div className="text-xs text-slate-500 leading-relaxed max-w-sm">
            <p className="font-semibold text-slate-700">Ready for a final check?</p>
            <p>Review the customer details, item rates, place of supply, and totals before saving. Tax summaries are based on the details you enter.</p>
          </div>
          {/* Aggregative Calculations Block */}
          <div className="w-full md:w-[320px] space-y-2 text-right bg-slate-50 p-4 rounded-xl border border-slate-100">
            {isReceipt ? (
              <div className="flex justify-between text-xs text-slate-500">
                <span>Gross Sum Total:</span>
                <span className="font-mono font-medium text-slate-800">{formatCurrency(rawSubtotal)}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Gross Taxable base:</span>
                  <span className="font-mono font-medium text-slate-800">{formatCurrency(rawSubtotal)}</span>
                </div>
                
                {rawIgst === 0 ? (
                  <>
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>Central GST (CGST) Total:</span>
                      <span className="font-mono font-medium text-slate-800">{formatCurrency(rawCgst)}</span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>State GST (SGST) Total:</span>
                      <span className="font-mono font-medium text-slate-800">{formatCurrency(rawSgst)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>Integrated GST (IGST) Total:</span>
                    <span className="font-mono font-medium text-slate-800">{formatCurrency(rawIgst)}</span>
                  </div>
                )}
              </>
            )}

            {rawCess > 0 && <div className="flex justify-between text-xs text-slate-500"><span>Cess Total:</span><span className="font-mono text-slate-700">{formatCurrency(rawCess)}</span></div>}
            <div className="flex justify-between text-xs text-slate-500">
              <span>Adjustment Round-Off:</span>
              <span className="font-mono text-slate-700">{formatCurrency(calculatedRoundOff)}</span>
            </div>

            <div className="flex justify-between border-t border-slate-200 pt-2 text-xs font-bold text-slate-900">
              <span className="text-slate-800">{isReceipt ? 'Receipt Total (INR):' : 'Gross Total (INR):'}</span>
              <span className="font-mono text-base text-amber-600 font-bold block">{formatCurrency(roundedGrandTotal)}</span>
            </div>
          </div>
        </div>

        {/* Action button controls */}
        <div className="editor-actions flex justify-end gap-3 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={() => onNavigate(isPurchaseOrder ? 'purchase_orders' : isReceipt ? 'receipts' : 'invoices')}
            className="px-5 py-2.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
          >
            Cancel
          </button>
          
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 font-bold text-xs uppercase tracking-wide rounded-xl shadow-md transition transform flex items-center gap-1.5 bg-[#FACC15] hover:bg-[#E2B710] text-[#0F172A] hover:scale-[101%] cursor-pointer"
          >
            <Check className="w-4 h-4" />
            {saving ? 'Saving…' : editInvoice ? 'Save changes' : isPurchaseOrder ? 'Save purchase' : isReceipt ? 'Save receipt' : isProforma ? 'Save estimate' : 'Save invoice'}
          </button>
        </div>

      </form>
    </div>
  );
};
