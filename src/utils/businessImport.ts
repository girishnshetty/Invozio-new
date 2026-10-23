export function businessImportFields(type: string, controls: boolean) {
  return type === 'customers' ? ['customerName', 'email', 'phone', 'address', 'gstin', 'pan', 'contactPerson', ...(controls ? ['creditLimit', 'paymentTerms', 'priceTier'] : [])] : ['productName', 'hsnSac', 'gstRate', 'defaultRate', 'unitCost', 'sku', 'barcode', 'category', 'unit', ...(controls ? ['wholesaleRate', 'trackStock', 'openingStock', 'reorderLevel'] : [])];
}
export function businessImportExample(type: string, fields: string[]) {
  const example: Record<string, unknown> = type === 'customers' ? { customerName: 'Example Company', email: 'accounts@example.test', phone: '9000000000', address: 'Your billing address', contactPerson: 'Alex', creditLimit: 100000, paymentTerms: 30, priceTier: 'standard' } : { productName: 'Studio essentials kit', hsnSac: '4820', gstRate: 18, defaultRate: 2360, unitCost: 1200, sku: 'KIT-001', barcode: '8901000000011', category: 'Studio supplies', unit: 'pcs', wholesaleRate: 2124, trackStock: 'true', openingStock: 48, reorderLevel: 10 };
  return fields.map(field => example[field] ?? '');
}
export function prepareBusinessImport(rows: string[][], mapping: Record<string, number>, type: string, existing: Record<string, any>[], controls: boolean) {
  const fields = businessImportFields(type, controls); const keys = new Set<string>(), skus = new Set<string>(), barcodes = new Set<string>();
  return rows.slice(1).map((cells, index) => {
    const row: Record<string, any> = {}, errors: string[] = [];
    for (const field of fields) if (mapping[field] >= 0 && cells[mapping[field]]?.trim()) row[field] = cells[mapping[field]].trim();
    for (const required of type === 'customers' ? ['customerName'] : ['productName', 'defaultRate', 'gstRate']) if (row[required] === undefined) errors.push(`${required} is required`);
    if (type === 'customers') {
      if (row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) errors.push('Invalid email');
      for (const field of ['creditLimit', 'paymentTerms']) if (row[field] !== undefined) { row[field] = Number(row[field]); if (!Number.isFinite(row[field]) || row[field] < 0 || field === 'paymentTerms' && (!Number.isInteger(row[field]) || row[field] > 365)) errors.push(`Invalid ${field}`); }
      if (row.priceTier) { row.priceTier = row.priceTier.toLowerCase(); if (!['standard', 'wholesale'].includes(row.priceTier)) errors.push('Invalid priceTier'); }
    } else {
      for (const field of ['gstRate', 'defaultRate', 'unitCost', 'wholesaleRate', 'openingStock', 'reorderLevel']) if (row[field] !== undefined) { row[field] = Number(row[field]); if (!Number.isFinite(row[field]) || row[field] < 0 || field === 'gstRate' && row[field] > 100) errors.push(`Invalid ${field}`); }
      if (row.gstRate > 0 && !/^\d{4,8}$/.test(row.hsnSac || '')) errors.push('A taxable product needs a 4 to 8 digit HSN/SAC');
      if (row.trackStock !== undefined) { const raw = String(row.trackStock).toLowerCase(); if (!['true', 'false', 'yes', 'no', '1', '0', 'on', 'off'].includes(raw)) errors.push('trackStock must be true or false'); row.trackStock = ['true', 'yes', '1', 'on'].includes(raw); }
      else if (Number(row.openingStock) > 0) row.trackStock = true;
      for (const [field, seen] of [['sku', skus], ['barcode', barcodes]] as const) if (row[field]) { const key = row[field].toLowerCase(); if (seen.has(key) || existing.some(p => String(p[field] || '').toLowerCase() === key)) errors.push(`Duplicate ${field}`); seen.add(key); }
    }
    const identifier = String(type === 'customers' ? row.email || row.customerName || '' : row.sku || row.productName || '').toLowerCase();
    if (identifier && (keys.has(identifier) || existing.some(p => String(type === 'customers' ? p.email || p.customerName : p.sku || p.productName).toLowerCase() === identifier))) errors.push('Duplicate record');
    keys.add(identifier);
    return { row, errors, index: index + 2 };
  });
}
