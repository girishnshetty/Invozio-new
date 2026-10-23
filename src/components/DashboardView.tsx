import React, { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import { Invoice, Expense, Product } from '../types';
import { formatCurrency } from '../utils/currency';
import { SaaSStore } from '../utils/saasStore';
import { DashboardWidget } from './DashboardWidget';
import { 
  FileText, 
  CheckCircle, 
  Clock, 
  ArrowRight,
  ArrowUp,
  ArrowDown,
  TrendingUp, 
  TrendingDown,
  Minus,
  Edit,
  Receipt,
  Users,
  ShoppingBag,
  Percent,
  Landmark,
  UserPlus,
  PackagePlus,
  UploadCloud,
  CreditCard,
  Calendar,
  BarChart as BarChartIcon,
  DollarSign
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  Legend 
} from 'recharts';

const TrendIndicator = ({ value, label }: { value: number; label: string }) => {
  if (value === 0) {
    return (
      <div className="flex items-center gap-1.5 mt-2">
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
          <Minus className="w-3 h-3" />
          0%
        </span>
        <span className="text-xs text-slate-400">{label}</span>
      </div>
    );
  }
  const isPositive = value > 0;
  return (
    <div className="flex items-center gap-1.5 mt-2">
      <span className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded ${isPositive ? 'text-emerald-700 bg-emerald-100' : 'text-rose-700 bg-rose-100'}`}>
        {isPositive ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
        {Math.abs(value).toFixed(1)}%
      </span>
      <span className="text-xs text-slate-400">{label}</span>
    </div>
  );
};

interface DashboardViewProps {
  invoices: Invoice[];
  products: Product[];
  expenses?: Expense[];
  onNavigate: (tab: string) => void;
  onSelectInvoice: (invoice: Invoice) => void;
  onEditInvoice?: (invoice: Invoice) => void;
  userRole?: string;
  currentOrgId?: string;
  currentUser?: any;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ 
  invoices, 
  products,
  expenses = [],
  onNavigate, 
  onSelectInvoice, 
  onEditInvoice,
  userRole,
  currentOrgId = 'all',
  currentUser
}) => {
  const isViewer = userRole === 'viewer';
  const canEdit = !['viewer'].includes(userRole || '');

  // Date Filter State
  const [dateFilter, setDateFilter] = useState<string>('Financial Year');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');

  // Tab state for Recent Transactions
  const [activeRecentTab, setActiveRecentTab] = useState<'sales' | 'purchases'>('sales');

  // Helper to parse dates in local timezone to avoid off-by-one/timezone discrepancies
  const parseLocalDate = (dateStr: string) => {
    if (!dateStr) return new Date();
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1; // 0-indexed
      const day = parseInt(parts[2], 10);
      return new Date(year, month, day);
    }
    return new Date(dateStr);
  };

  const filteredInvoices = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return invoices.filter(inv => {
      if (!inv.invoiceDate) return false;
      const invDate = parseLocalDate(inv.invoiceDate);
      
      switch (dateFilter) {
        case 'Today':
          return invDate.getFullYear() === today.getFullYear() && 
                 invDate.getMonth() === today.getMonth() && 
                 invDate.getDate() === today.getDate();
        case 'This Month':
          return invDate.getMonth() === today.getMonth() && invDate.getFullYear() === today.getFullYear();
        case 'This Quarter':
          const currentQuarter = Math.floor(today.getMonth() / 3);
          const invQuarter = Math.floor(invDate.getMonth() / 3);
          return currentQuarter === invQuarter && invDate.getFullYear() === today.getFullYear();
        case 'Financial Year':
          const startYear = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
          const endYear = startYear + 1;
          const startDate = new Date(startYear, 3, 1, 0, 0, 0, 0);
          const endDate = new Date(endYear, 2, 31, 23, 59, 59, 999);
          return invDate >= startDate && invDate <= endDate;
        case 'Custom Date':
          if (customFrom && customTo) {
            const from = parseLocalDate(customFrom);
            const to = parseLocalDate(customTo);
            to.setHours(23, 59, 59, 999);
            return invDate >= from && invDate <= to;
          }
          if (customFrom) return invDate >= parseLocalDate(customFrom);
          if (customTo) {
            const to = parseLocalDate(customTo);
            to.setHours(23, 59, 59, 999);
            return invDate <= to;
          }
          return true;
        default:
          return true;
      }
    });
  }, [invoices, dateFilter, customFrom, customTo]);

  // Compute Metrics
  // Extract and filter expenses for current metrics
  const filteredExpenses = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return expenses.filter(exp => {
      if (!exp.date) return false;
      const expDate = parseLocalDate(exp.date);
      
      switch (dateFilter) {
        case 'Today': return expDate.getFullYear() === today.getFullYear() && expDate.getMonth() === today.getMonth() && expDate.getDate() === today.getDate();
        case 'This Month': return expDate.getMonth() === today.getMonth() && expDate.getFullYear() === today.getFullYear();
        case 'This Quarter': return Math.floor(today.getMonth() / 3) === Math.floor(expDate.getMonth() / 3) && expDate.getFullYear() === today.getFullYear();
        case 'Financial Year':
          const startYear = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
          const endYear = startYear + 1;
          return expDate >= new Date(startYear, 3, 1, 0, 0, 0, 0) && expDate <= new Date(endYear, 2, 31, 23, 59, 59, 999);
        case 'Custom Date':
          if (customFrom && customTo) return expDate >= parseLocalDate(customFrom) && expDate <= (() => { const t = parseLocalDate(customTo); t.setHours(23, 59, 59, 999); return t; })();
          if (customFrom) return expDate >= parseLocalDate(customFrom);
          if (customTo) return expDate <= (() => { const t = parseLocalDate(customTo); t.setHours(23, 59, 59, 999); return t; })();
          return true;
        default: return true;
      }
    });
  }, [expenses, dateFilter, customFrom, customTo]);

  // 1. Sales & Receipts
  const salesAndReceipts = filteredInvoices.filter(inv => inv.type !== 'purchase_order' && inv.type !== 'proforma');
  const totalSalesCount = salesAndReceipts.length;

  const totalSalesVolume = salesAndReceipts.reduce((sum, inv) => sum + inv.grandTotal, 0);
  const paidSales = salesAndReceipts.filter(inv => inv.status === 'Paid');
  const totalRevenue = paidSales.reduce((sum, inv) => sum + inv.grandTotal, 0);

  // 2. Pending Payments
  const pendingSales = salesAndReceipts.filter(inv => inv.status === 'Pending' || inv.status === 'Partially Paid');
  const totalPendingVolume = pendingSales.reduce((sum, inv) => sum + inv.grandTotal, 0);
  const pendingSalesCount = pendingSales.length;

  // 3. Purchase orders / Inward supplies
  const purchaseOrders = filteredInvoices.filter(inv => inv.type === 'purchase_order');
  const totalPurchasesVolume = purchaseOrders.reduce((sum, inv) => sum + inv.grandTotal, 0);
  const totalPurchasesCount = purchaseOrders.length;

  // Net Sales (Total Sales - Output GST) = Subtotal of sales invoices
  const netSales = salesAndReceipts.reduce((sum, inv) => sum + (inv.type !== 'receipt' ? (inv.subtotal || 0) : 0), 0);
  
  // Net Purchases (Total Purchases - Input GST) = Subtotal of purchase invoices
  const netPurchases = purchaseOrders.reduce((sum, inv) => sum + (inv.subtotal || 0), 0);
  
  // Expenses & Business Profit
  const totalExpensesVolume = filteredExpenses.reduce((sum, exp) => sum + exp.amount, 0);
  
  // Profit = Net Sales - Net Purchases - Expenses
  const totalBusinessProfit = Number((netSales - netPurchases - totalExpensesVolume).toFixed(2));

  // 4. GST Computations
  const salesOnly = salesAndReceipts.filter(inv => inv.type !== 'receipt');
  
  const cgstCollect = salesOnly.reduce((sum, inv) => sum + (inv.cgstTotal || 0), 0);
  const sgstCollect = salesOnly.reduce((sum, inv) => sum + (inv.sgstTotal || 0), 0);
  const igstCollect = salesOnly.reduce((sum, inv) => sum + (inv.igstTotal || 0), 0);
  const totalGstCollected = cgstCollect + sgstCollect + igstCollect;

  const inputCgst = purchaseOrders.reduce((sum, inv) => sum + (inv.cgstTotal || 0), 0);
  const inputSgst = purchaseOrders.reduce((sum, inv) => sum + (inv.sgstTotal || 0), 0);
  const inputIgst = purchaseOrders.reduce((sum, inv) => sum + (inv.igstTotal || 0), 0);
  const totalInputGst = inputCgst + inputSgst + inputIgst;

  const gstPayable = totalGstCollected - totalInputGst;

  // Trend Calculations (Previous Period)
  const previousPeriodInvoices = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    let currStart: Date | null = null;
    let currEnd: Date | null = null;
    
    switch (dateFilter) {
      case 'Today':
        currStart = new Date(today);
        currEnd = new Date(today);
        currEnd.setHours(23,59,59,999);
        break;
      case 'This Month':
        currStart = new Date(today.getFullYear(), today.getMonth(), 1);
        currEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
        break;
      case 'This Quarter':
        const q = Math.floor(today.getMonth() / 3);
        currStart = new Date(today.getFullYear(), q * 3, 1);
        currEnd = new Date(today.getFullYear(), q * 3 + 3, 0, 23, 59, 59, 999);
        break;
      case 'Financial Year':
        const sy = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
        currStart = new Date(sy, 3, 1);
        currEnd = new Date(sy + 1, 2, 31, 23, 59, 59, 999);
        break;
      case 'Custom Date':
        if (customFrom && customTo) {
          currStart = parseLocalDate(customFrom);
          currEnd = parseLocalDate(customTo);
          currEnd.setHours(23, 59, 59, 999);
        } else if (customFrom) {
          currStart = parseLocalDate(customFrom);
          currEnd = new Date(today);
          currEnd.setHours(23, 59, 59, 999);
        }
        break;
    }

    if (!currStart || !currEnd) return { prevInvoices: [], prevExpenses: [] };

    const duration = currEnd.getTime() - currStart.getTime();
    const prevEnd = new Date(currStart.getTime() - 1);
    const prevStart = new Date(prevEnd.getTime() - duration);

    return {
      prevInvoices: invoices.filter(inv => {
        if (!inv.invoiceDate) return false;
        const d = parseLocalDate(inv.invoiceDate);
        return d >= prevStart && d <= prevEnd;
      }),
      prevExpenses: expenses.filter(exp => {
        if (!exp.date) return false;
        const d = parseLocalDate(exp.date);
        return d >= prevStart && d <= prevEnd;
      })
    };
  }, [invoices, expenses, dateFilter, customFrom, customTo]);

  const pSalesAndReceipts = previousPeriodInvoices.prevInvoices.filter(inv => inv.type !== 'purchase_order' && inv.type !== 'proforma');
  const pTotalSalesVolume = pSalesAndReceipts.reduce((sum, inv) => sum + inv.grandTotal, 0);
  const pTotalRevenue = pSalesAndReceipts.filter(inv => inv.status === 'Paid').reduce((sum, inv) => sum + inv.grandTotal, 0);
  const pTotalPendingVolume = pSalesAndReceipts.filter(inv => inv.status === 'Pending' || inv.status === 'Partially Paid').reduce((sum, inv) => sum + inv.grandTotal, 0);
  const pPurchaseOrders = previousPeriodInvoices.prevInvoices.filter(inv => inv.type === 'purchase_order');
  const pTotalPurchasesVolume = pPurchaseOrders.reduce((sum, inv) => sum + inv.grandTotal, 0);

  const pNetSales = pSalesAndReceipts.reduce((sum, inv) => sum + (inv.type !== 'receipt' ? (inv.subtotal || 0) : 0), 0);
  const pNetPurchases = pPurchaseOrders.reduce((sum, inv) => sum + (inv.subtotal || 0), 0);
  const pTotalExpensesVolume = previousPeriodInvoices.prevExpenses.reduce((sum, exp) => sum + exp.amount, 0);
  const pTotalBusinessProfit = Number((pNetSales - pNetPurchases - pTotalExpensesVolume).toFixed(2));

  const pTotalGstCollected = pSalesAndReceipts.filter(inv => inv.type !== 'receipt').reduce((sum, inv) => sum + (inv.cgstTotal || 0) + (inv.sgstTotal || 0) + (inv.igstTotal || 0), 0);
  const pTotalInputGst = previousPeriodInvoices.prevInvoices.filter(inv => inv.type === 'purchase_order').reduce((sum, inv) => sum + (inv.cgstTotal || 0) + (inv.sgstTotal || 0) + (inv.igstTotal || 0), 0);
  const pGstPayable = pTotalGstCollected - pTotalInputGst;

  const getTrend = (current: number, previous: number) => {
    if (previous === 0) return current > 0 ? 100 : 0;
    return ((current - previous) / Math.abs(previous)) * 100;
  };
  
  const salesVolumeTrend = getTrend(totalSalesVolume, pTotalSalesVolume);
  const pendingTrend = getTrend(totalPendingVolume, pTotalPendingVolume);
  const purchasesTrend = getTrend(totalPurchasesVolume, pTotalPurchasesVolume);
  const businessProfitTrend = getTrend(totalBusinessProfit, pTotalBusinessProfit);
  const gstCollectedTrend = getTrend(totalGstCollected, pTotalGstCollected);
  const gstPayableTrend = getTrend(gstPayable, pGstPayable);

  // 4. Products and Customers
  const customersCount = SaaSStore.getCustomers(currentOrgId || 'all').length;
  const productsCount = SaaSStore.getProducts(currentOrgId || 'all').length;

  // Monthly Chart Data Prep including Sales, Purchases, and Expenses
  const monthData = useMemo(() => {
    const dataMap = new Map();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    
    // Process invoices
    const sortedInv = [...filteredInvoices].sort((a,b) => parseLocalDate(a.invoiceDate!).getTime() - parseLocalDate(b.invoiceDate!).getTime());
    sortedInv.forEach(inv => {
      if(!inv.invoiceDate) return;
      const d = parseLocalDate(inv.invoiceDate);
      const mName = months[d.getMonth()] + ' ' + d.getFullYear();
      if(!dataMap.has(mName)) {
        dataMap.set(mName, { name: mName, Sales: 0, NetSales: 0, GST: 0, InputGST: 0, Payments: 0, PendingAmount: 0, Purchases: 0, NetPurchases: 0, Expenses: 0, Profit: 0, InvoiceCount: 0 });
      }
      const entry = dataMap.get(mName);
      
      if (inv.type === 'purchase_order') {
        entry.Purchases += inv.grandTotal;
        entry.NetPurchases += (inv.subtotal || 0);
        entry.InputGST += (inv.cgstTotal || 0) + (inv.sgstTotal || 0) + (inv.igstTotal || 0);
      } else {
        entry.Sales += inv.grandTotal;
        if (inv.type !== 'receipt') {
          entry.NetSales += (inv.subtotal || 0);
          entry.GST += (inv.cgstTotal || 0) + (inv.sgstTotal || 0) + (inv.igstTotal || 0);
        }
        if (inv.status === 'Paid') {
          entry.Payments += inv.grandTotal;
        } else if (inv.status === 'Pending' || inv.status === 'Partially Paid') {
          entry.PendingAmount += inv.grandTotal;
        }
      }
      entry.InvoiceCount += 1;
    });

    // Process expenses
    const sortedExp = [...filteredExpenses].sort((a,b) => parseLocalDate(a.date).getTime() - parseLocalDate(b.date).getTime());
    sortedExp.forEach(exp => {
      if(!exp.date) return;
      const d = parseLocalDate(exp.date);
      const mName = months[d.getMonth()] + ' ' + d.getFullYear();
      if(!dataMap.has(mName)) {
        dataMap.set(mName, { name: mName, Sales: 0, NetSales: 0, GST: 0, InputGST: 0, Payments: 0, PendingAmount: 0, Purchases: 0, NetPurchases: 0, Expenses: 0, Profit: 0, InvoiceCount: 0 });
      }
      const entry = dataMap.get(mName);
      entry.Expenses += exp.amount;
    });

    // Ensure they are naturally sorted from map insertions roughly by date and compute Profit
    const result = Array.from(dataMap.values()).map(entry => {
      entry.Profit = Number((entry.NetSales - entry.NetPurchases - entry.Expenses).toFixed(2));
      return entry;
    });
    return result;
  }, [filteredInvoices, filteredExpenses]);

  // Recent invoices & recent purchases
  const recentSalesList = [...salesAndReceipts]
    .sort((a, b) => parseLocalDate(b.invoiceDate).getTime() - parseLocalDate(a.invoiceDate).getTime())
    .slice(0, 5);

  const recentPurchasesList = [...purchaseOrders]
    .sort((a, b) => parseLocalDate(b.invoiceDate).getTime() - parseLocalDate(a.invoiceDate).getTime())
    .slice(0, 5);

  const customTooltipFormatter = (value: any, name: string) => {
    if (name === 'InvoiceCount') return [value, 'Invoice Count'];
    return [formatCurrency(Number(value)), name];
  };

  const sixMonthRevenueData = useMemo(() => {
    const dataMap = new Map();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    
    // Create the last 6 months buckets
    const today = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const mName = months[d.getMonth()] + ' ' + d.getFullYear();
      dataMap.set(mName, { name: mName, Paid: 0, Pending: 0 });
    }

    invoices.forEach(inv => {
      if(!inv.invoiceDate || inv.type === 'purchase_order' || inv.type === 'proforma') return;
      const d = parseLocalDate(inv.invoiceDate);
      const mName = months[d.getMonth()] + ' ' + d.getFullYear();
      
      if(dataMap.has(mName)) {
        const entry = dataMap.get(mName);
        if (inv.status === 'Paid') {
          entry.Paid += inv.grandTotal;
        } else if (inv.status === 'Pending' || inv.status === 'Partially Paid') {
          entry.Pending += inv.grandTotal;
        }
      }
    });

    return Array.from(dataMap.values());
  }, [invoices]);

  const quickInsights = useMemo(() => {
    const insights: string[] = [];
    const today = new Date();
    
    // Insight 1: Invoices due in 48 hours
    const dueIn48 = pendingSales.filter(inv => {
      if (!inv.dueDate) return false;
      const dueDate = parseLocalDate(inv.dueDate);
      const diffTime = dueDate.getTime() - today.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      return diffDays >= 0 && diffDays <= 2;
    });

    if (dueIn48.length > 0) {
      insights.push(`${dueIn48.length} invoice${dueIn48.length > 1 ? 's are' : ' is'} due in the next 48 hours.`);
    }

    // Insight 2: Client with highest pending balance
    const clientBalances = new Map<string, {name: string, amount: number}>();
    pendingSales.forEach(inv => {
      const clientName = inv.customerDetails?.customerName || 'Unknown Client';
      if (!clientBalances.has(clientName)) {
        clientBalances.set(clientName, { name: clientName, amount: 0 });
      }
      clientBalances.get(clientName)!.amount += inv.grandTotal;
    });

    let maxClient = { name: '', amount: 0 };
    clientBalances.forEach(client => {
      if (client.amount > maxClient.amount) {
        maxClient = client;
      }
    });

    if (maxClient.amount > 0) {
      insights.push(`${maxClient.name} has the highest pending balance at ${formatCurrency(maxClient.amount)}.`);
    }

    // Insight 3: Monthly collection summary
    const collectedThisMonth = paidSales.filter(inv => {
      if (!inv.invoiceDate) return false;
      const invDate = parseLocalDate(inv.invoiceDate);
      return invDate.getMonth() === today.getMonth() && invDate.getFullYear() === today.getFullYear();
    }).reduce((sum, inv) => sum + inv.grandTotal, 0);

    if (collectedThisMonth > 0) {
      insights.push(`Total collected this month is ${formatCurrency(collectedThisMonth)}.`);
    }

    return insights;
  }, [pendingSales, paidSales]);

  return (
    <div className="space-y-6 font-sans pb-10 max-w-7xl mx-auto xl:max-w-screen-2xl">
      
      {/* Clean Dashboard Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Business Dashboard</h2>
          <p className="text-slate-500 text-sm mt-1">Track key metrics like GST, sales volume, purchases, and net payable taxes.</p>
        </div>
        
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 self-stretch lg:self-auto">
          {/* Date Filter */}
          <div className="flex items-center gap-2 bg-white px-1 py-1 rounded-lg border border-slate-200 shadow-sm flex-wrap max-w-full">
            <Calendar className="w-4 h-4 text-slate-400 ml-2 shrink-0" />
            <select 
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="px-2 py-1 bg-transparent text-sm font-medium text-slate-700 outline-none cursor-pointer"
            >
              <option value="Today">Today</option>
              <option value="This Month">This Month</option>
              <option value="This Quarter">This Quarter</option>
              <option value="Financial Year">Financial Year</option>
              <option value="Custom Date">Custom Date</option>
            </select>
            {dateFilter === 'Custom Date' && (
              <div className="flex items-center gap-2 px-2 border-l border-slate-200 overflow-x-auto min-w-0">
                <input 
                  type="date" 
                  value={customFrom} onChange={e => setCustomFrom(e.target.value)}
                  className="px-2 py-1 text-xs border border-slate-200 rounded text-slate-700 w-28 shrink-0" 
                />
                <span className="text-slate-400 text-xs shrink-0">to</span>
                <input 
                  type="date" 
                  value={customTo} onChange={e => setCustomTo(e.target.value)}
                  className="px-2 py-1 text-xs border border-slate-200 rounded text-slate-700 w-28 shrink-0" 
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Quick Insights */}
      {quickInsights.length > 0 && (
        <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="flex-1">
            <h4 className="text-sm font-bold text-slate-800 mb-1">Quick Insights</h4>
            <ul className="list-disc list-inside text-xs text-slate-600 space-y-0.5">
              {quickInsights.map((insight, idx) => (
                <li key={idx}>{insight}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Quick Action Buttons */}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3 mb-6">
          <button onClick={() => onNavigate('create')} className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs uppercase tracking-wider rounded-lg shadow-sm transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 active:scale-95 flex items-center gap-2 cursor-pointer">
            <FileText className="w-4 h-4" /> Create Invoice
          </button>
          <button onClick={() => onNavigate('payments')} className="px-4 py-2 bg-white hover:bg-indigo-50/20 hover:text-indigo-700 hover:border-indigo-300 border border-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-lg shadow-sm transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 active:scale-95 flex items-center gap-2 cursor-pointer">
            <Receipt className="w-4 h-4" /> Record Payment
          </button>
          <button onClick={() => onNavigate('purchase_orders')} className="px-4 py-2 bg-white hover:bg-indigo-50/20 hover:text-indigo-700 hover:border-indigo-300 border border-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-lg shadow-sm transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 active:scale-95 flex items-center gap-2 cursor-pointer">
            <UploadCloud className="w-4 h-4" /> Upload Purchase Invoice
          </button>
          <button onClick={() => onNavigate('customers')} className="px-4 py-2 bg-white hover:bg-indigo-50/20 hover:text-indigo-700 hover:border-indigo-300 border border-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-lg shadow-sm transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 active:scale-95 flex items-center gap-2 cursor-pointer">
            <UserPlus className="w-4 h-4" /> Add Customer
          </button>
          <button onClick={() => onNavigate('products')} className="px-4 py-2 bg-white hover:bg-indigo-50/20 hover:text-indigo-700 hover:border-indigo-300 border border-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-lg shadow-sm transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 active:scale-95 flex items-center gap-2 cursor-pointer">
            <PackagePlus className="w-4 h-4" /> Add Product
          </button>
        </div>
      )}

      {/* Prominent Current Month Invoiced & Outstanding Summary Widgets */}
      <DashboardWidget invoices={invoices} onNavigate={onNavigate} />

      {/* KPI Metrics Grid with 6 columns for detailed visibility */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-6 gap-4">
        {/* KPI 1: Total Sales */}
        <motion.div 
          initial={{ opacity: 0, y: 15 }} 
          animate={{ opacity: 1, y: 0 }} 
          transition={{ duration: 0.4, delay: 0.05 }}
          className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between transition-all duration-300 hover:shadow-md hover:-translate-y-1 hover:border-slate-300 cursor-pointer"
        >
          <div className="flex justify-between items-start">
            <div className="flex flex-col w-full">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Total Sales (Volume)</span>
              <div className="text-2xl font-bold text-slate-900 mt-2 font-mono">{formatCurrency(totalSalesVolume)}</div>
              
              {/* Detailed Breakdown */}
              <div className="flex flex-col gap-0.5 mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                <div className="flex justify-between">
                  <span>1. GST Tax Invoices:</span>
                  <span className="font-semibold text-slate-700 font-mono">
                    {formatCurrency(salesAndReceipts.filter(i => i.type === 'invoice').reduce((sum, i) => sum + i.grandTotal, 0))}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>2. Receipts:</span>
                  <span className="font-semibold text-slate-700 font-mono">
                    {formatCurrency(salesAndReceipts.filter(i => i.type === 'receipt').reduce((sum, i) => sum + i.grandTotal, 0))}
                  </span>
                </div>
              </div>
              
              <div className="text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100 flex justify-between items-center">
                <span>Paid (Received):</span>
                <span className="font-bold text-emerald-600 font-mono">{formatCurrency(totalRevenue)}</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-1">Total {totalSalesCount} sales documents created</div>
              <TrendIndicator value={salesVolumeTrend} label="vs previous period" />
            </div>
            <div className="p-3 bg-indigo-50 border border-indigo-100 text-indigo-600 rounded-lg shrink-0 ml-2">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>
        </motion.div>

        {/* KPI 2: Total Purchases (Previously missing!) */}
        <motion.div 
          initial={{ opacity: 0, y: 15 }} 
          animate={{ opacity: 1, y: 0 }} 
          transition={{ duration: 0.4, delay: 0.08 }}
          className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between transition-all duration-300 hover:shadow-md hover:-translate-y-1 hover:border-slate-300 cursor-pointer"
        >
          <div className="flex justify-between items-start">
            <div className="flex flex-col">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Total Purchases</span>
              <div className="text-2xl font-bold text-rose-600 mt-2 font-mono">{formatCurrency(totalPurchasesVolume)}</div>
              <div className="text-xs text-slate-400 mt-1">{totalPurchasesCount} purchase invoices</div>
              <div className="text-[11px] text-slate-500 mt-1">
                <span>Input Credit: </span><span className="font-semibold text-blue-600">{formatCurrency(totalInputGst)}</span>
              </div>
              <TrendIndicator value={purchasesTrend} label="vs previous period" />
            </div>
            <div className="p-3 bg-rose-50 border border-rose-100 text-rose-600 rounded-lg shrink-0">
              <ShoppingBag className="w-5 h-5" />
            </div>
          </div>
        </motion.div>

        {/* KPI 3: Pending Payments */}
        <motion.div 
          initial={{ opacity: 0, y: 15 }} 
          animate={{ opacity: 1, y: 0 }} 
          transition={{ duration: 0.4, delay: 0.1 }}
          className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between transition-all duration-300 hover:shadow-md hover:-translate-y-1 hover:border-slate-300 cursor-pointer"
        >
          <div className="flex justify-between items-start">
            <div className="flex flex-col">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Pending Payments</span>
              <div className="text-2xl font-bold text-amber-600 mt-2 font-mono">{formatCurrency(totalPendingVolume)}</div>
              <div className="text-xs text-slate-400 mt-1">{pendingSalesCount} awaiting</div>
              <div className="text-[11px] text-slate-500 mt-1">
                <span>Outstandings</span>
              </div>
              <TrendIndicator value={pendingTrend} label="vs previous period" />
            </div>
            <div className="p-3 bg-amber-50 border border-amber-100 text-amber-600 rounded-lg shrink-0">
              <Clock className="w-5 h-5" />
            </div>
          </div>
        </motion.div>
        
        {/* KPI 4: GST Collected */}
        <motion.div 
          initial={{ opacity: 0, y: 15 }} 
          animate={{ opacity: 1, y: 0 }} 
          transition={{ duration: 0.4, delay: 0.15 }}
          className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between transition-all duration-300 hover:shadow-md hover:-translate-y-1 hover:border-slate-300 cursor-pointer"
        >
          <div className="flex justify-between items-start">
            <div className="flex flex-col">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">GST Collected</span>
              <div className="text-2xl font-bold text-blue-600 mt-2 font-mono">{formatCurrency(totalGstCollected)}</div>
              <div className="text-xs text-slate-400 mt-1">Output GST (Sales)</div>
              <div className="text-[11px] text-slate-500 mt-1">
                <span>Collected taxes</span>
              </div>
              <TrendIndicator value={gstCollectedTrend} label="vs previous period" />
            </div>
            <div className="p-3 bg-blue-50 border border-blue-100 text-blue-600 rounded-lg shrink-0">
              <Percent className="w-5 h-5" />
            </div>
          </div>
        </motion.div>

        {/* KPI 5: GST Payable */}
        <motion.div 
          initial={{ opacity: 0, y: 15 }} 
          animate={{ opacity: 1, y: 0 }} 
          transition={{ duration: 0.4, delay: 0.2 }}
          className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm relative overflow-hidden flex flex-col justify-between transition-all duration-300 hover:shadow-md hover:-translate-y-1 hover:border-slate-300 cursor-pointer"
        >
          <div className="absolute top-0 right-0 w-24 h-24 bg-slate-50 rounded-bl-full -z-10 mix-blend-multiply opacity-50"></div>
          <div className="flex justify-between items-start">
            <div className="flex flex-col">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">GST Payable</span>
              <div className="text-2xl font-bold mt-2 font-mono">
                {gstPayable > 0 ? (
                  <span className="text-rose-600">{formatCurrency(gstPayable)}</span>
                ) : gstPayable < 0 ? (
                  <span className="text-emerald-600">Credit {formatCurrency(Math.abs(gstPayable))}</span>
                ) : (
                  <span className="text-slate-600">Nil</span>
                )}
              </div>
              <div className="text-xs font-semibold mt-1">
                {gstPayable > 0 ? (
                  <span className="text-rose-500 flex flex-col">Payable Amount</span>
                ) : gstPayable < 0 ? (
                  <span className="text-emerald-500 flex flex-col">Input Credit Available</span>
                ) : (
                  <span className="text-slate-400 flex items-center gap-1">Zero balance</span>
                )}
              </div>
              <div className="mt-2">
                <TrendIndicator value={gstPayableTrend} label="vs previous period" />
              </div>
            </div>
            <div className={`p-3 rounded-lg border shrink-0 ${gstPayable > 0 ? 'bg-rose-50 border-rose-100 text-rose-600' : gstPayable < 0 ? 'bg-emerald-50 border-emerald-100 text-emerald-600' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
              <Landmark className="w-5 h-5" />
            </div>
          </div>
        </motion.div>

        {/* KPI 6: Business Profit */}
        <motion.div 
          initial={{ opacity: 0, y: 15 }} 
          animate={{ opacity: 1, y: 0 }} 
          transition={{ duration: 0.4, delay: 0.25 }}
          className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm relative overflow-hidden flex flex-col justify-between transition-all duration-300 hover:shadow-md hover:-translate-y-1 hover:border-slate-300 cursor-pointer"
        >
          <div className="flex justify-between items-start">
            <div className="flex flex-col">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Estimated Profit</span>
              <div className="text-2xl font-bold mt-2 font-mono">
                {totalBusinessProfit >= 0 ? (
                  <span className="text-emerald-600">{formatCurrency(totalBusinessProfit)}</span>
                ) : (
                  <span className="text-rose-600">-{formatCurrency(Math.abs(totalBusinessProfit))}</span>
                )}
              </div>
              <div className="text-xs text-slate-400 mt-1">Revenue - Expenses - Purchases</div>
              <div className="text-[11px] text-slate-500 mt-1">
                <span className="text-rose-500">Exp: {formatCurrency(totalExpensesVolume)}</span>
              </div>
              <TrendIndicator value={businessProfitTrend} label="vs prev period" />
            </div>
            <div className={`p-3 rounded-lg border shrink-0 ${totalBusinessProfit >= 0 ? 'bg-emerald-50 border-emerald-100 text-emerald-600' : 'bg-rose-50 border-rose-100 text-rose-600'}`}>
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
        </motion.div>
      </div>

      {/* 6-Month Revenue Trends Chart */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm mt-6">
        <h3 className="text-sm font-bold text-slate-800 tracking-tight mb-6 flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-slate-400" />
          6-Month Revenue Trend (Paid vs Pending)
        </h3>
        <div className="w-full h-80">
          {sixMonthRevenueData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={sixMonthRevenueData} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorPaid" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="colorPending" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#F59E0B" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(val) => `₹${(val/1000).toFixed(0)}k`} />
                <Tooltip cursor={{fill: '#f8fafc', strokeWidth: 1, strokeDasharray: '4 4'}} formatter={customTooltipFormatter} contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '13px' }} />
                <Legend wrapperStyle={{ paddingTop: '20px', fontSize: '12px' }} />
                <Area type="monotone" dataKey="Paid" stroke="#10B981" strokeWidth={2} fillOpacity={1} fill="url(#colorPaid)" name="Paid Revenue" />
                <Area type="monotone" dataKey="Pending" stroke="#F59E0B" strokeWidth={2} fillOpacity={1} fill="url(#colorPending)" name="Pending Revenue" />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="w-full h-full flex items-center justify-center text-slate-400 border border-dashed border-slate-200 rounded-lg">
              No revenue data available for the last 6 months
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6 mt-6">
        
        {/* Left Col: Chart */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm xl:col-span-2">
          <h3 className="text-sm font-bold text-slate-800 tracking-tight mb-6 flex items-center gap-2">
            <BarChartIcon className="w-4 h-4 text-slate-400" />
            Monthly Cashflow & Profit Insight
          </h3>
          
          <div className="w-full h-80">
            {monthData.length > 0 ? (
               <ResponsiveContainer width="100%" height="100%">
                 <BarChart data={monthData} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                   <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                   <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dy={10} />
                   <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(val) => `₹${(val/1000).toFixed(0)}k`} />
                   <Tooltip cursor={{fill: '#f8fafc'}} formatter={customTooltipFormatter} contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '13px' }} />
                   <Legend wrapperStyle={{ paddingTop: '20px', fontSize: '12px' }} />
                   <Bar dataKey="NetSales" fill="#0EA5E9" radius={[2, 2, 0, 0]} name="Net Sales" />
                   <Bar dataKey="NetPurchases" fill="#F43F5E" radius={[2, 2, 0, 0]} name="Net Purchases" />
                   <Bar dataKey="Expenses" fill="#FB923C" radius={[2, 2, 0, 0]} name="Expenses" />
                   <Bar dataKey="Profit" fill="#10B981" radius={[2, 2, 0, 0]} name="Estimated Profit" />
                   <Bar dataKey="InvoiceCount" hide={true} name="InvoiceCount" />
                 </BarChart>
               </ResponsiveContainer>
            ) : (
               <div className="w-full h-full flex items-center justify-center text-slate-400 border border-dashed border-slate-200 rounded-lg">
                 No transaction data available for the selected period
               </div>
            )}
          </div>
        </div>

        {/* Right Col: Detailed GST Summary */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col">
          <h3 className="text-sm font-bold text-slate-800 tracking-tight mb-4 flex items-center gap-2">
            <Percent className="w-4 h-4 text-slate-400" />
            Detailed GST Summary
          </h3>

          <div className="flex-1 flex flex-col space-y-4">
            <div className="overflow-x-auto rounded-lg border border-slate-200 flex-none">
              <table className="w-full text-left text-xs whitespace-nowrap">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold w-12">GST Type</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Collected <div><span className="text-[9px] font-normal text-slate-400">from Sales</span></div></th>
                    <th className="py-2.5 px-3 font-semibold text-right">Paid <div><span className="text-[9px] font-normal text-slate-400">on Purchase</span></div></th>
                    <th className="py-2.5 px-3 font-semibold text-right">Payable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-3 px-3 font-bold text-slate-700">CGST</td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600">{formatCurrency(cgstCollect)}</td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600">{formatCurrency(inputCgst)}</td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-slate-800">{formatCurrency(cgstCollect - inputCgst)}</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-3 font-bold text-slate-700">SGST</td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600">{formatCurrency(sgstCollect)}</td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600">{formatCurrency(inputSgst)}</td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-slate-800">{formatCurrency(sgstCollect - inputSgst)}</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-3 font-bold text-slate-700">IGST</td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600">{formatCurrency(igstCollect)}</td>
                    <td className="py-3 px-3 text-right font-mono text-slate-600">{formatCurrency(inputIgst)}</td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-slate-800">{formatCurrency(igstCollect - inputIgst)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 mt-auto">
              <div className="space-y-3">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600 font-medium">Total GST Collected</span>
                  <span className="font-mono font-semibold text-slate-800">{formatCurrency(totalGstCollected)}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600 font-medium">Total Input GST Paid</span>
                  <span className="font-mono font-semibold text-slate-800">{formatCurrency(totalInputGst)}</span>
                </div>
                <div className="pt-3 border-t border-slate-200 flex justify-between items-center">
                  <span className="text-sm font-bold text-slate-900">Total GST Payable to Government</span>
                  <span className={`font-mono font-bold text-lg ${gstPayable > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {formatCurrency(gstPayable)}
                  </span>
                </div>
              </div>
            </div>
            
          </div>
        </div>
      </div>

      {/* Tabs-based Recent Transactions Switcher (Resolves purchase data not listing on dashboard!) */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm mt-6">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between mb-4 gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-4">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2 mr-2">
              <FileText className="w-4 h-4 text-slate-400" />
              Recent Transactions
            </h3>
            
            {/* Tabs control */}
            <div className="flex p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-xs font-semibold">
              <button
                onClick={() => setActiveRecentTab('sales')}
                className={`px-3 py-1.5 rounded-md transition ${activeRecentTab === 'sales' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
              >
                Sales & Receipts ({recentSalesList.length})
              </button>
              <button
                onClick={() => setActiveRecentTab('purchases')}
                className={`px-3 py-1.5 rounded-md transition ${activeRecentTab === 'purchases' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
              >
                Purchase Invoices ({recentPurchasesList.length})
              </button>
            </div>
          </div>

          <button
            onClick={() => onNavigate(activeRecentTab === 'sales' ? 'invoices' : 'purchase_orders')}
            className="text-xs font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1 transition self-end sm:self-auto"
          >
            View All {activeRecentTab === 'sales' ? 'Sales' : 'Purchases'} <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        {activeRecentTab === 'sales' ? (
          recentSalesList.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-500 bg-slate-50/50 rounded-lg border border-dashed border-slate-200">
              <Receipt className="w-8 h-8 text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-400">No recent sales or receipts available</p>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider">Invoice No</th>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider">Customer</th>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider">Date</th>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider text-right">Amount</th>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider text-center">Status</th>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider text-right w-24">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {recentSalesList.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50 transition">
                      <td className="py-3 px-4">
                        <div className="flex flex-col">
                          <span className="font-mono font-medium text-slate-900">{inv.invoiceNo}</span>
                          <span className={`inline-flex self-start items-center px-1.5 py-0.2 mt-1 rounded text-[9px] uppercase font-extrabold tracking-wider border ${
                            inv.type === 'receipt' 
                              ? 'bg-purple-50 text-purple-700 border-purple-100' 
                              : 'bg-blue-50 text-blue-700 border-blue-100'
                          }`}>
                            {inv.type === 'receipt' ? 'Receipt' : 'Tax Invoice'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 truncate max-w-[200px] font-medium">{inv.customerDetails?.customerName || 'Walk-in Customer'}</td>
                      <td className="py-3 px-4 font-mono text-xs">{inv.invoiceDate}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900">{formatCurrency(inv.grandTotal)}</td>
                      <td className="py-3 px-4 text-center">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider border ${
                          inv.status === 'Paid' ? 'bg-emerald-50 border-emerald-100 text-emerald-700' :
                          inv.status === 'Pending' ? 'bg-amber-50 border-amber-100 text-amber-700' :
                          inv.status === 'Partially Paid' ? 'bg-blue-50 border-blue-100 text-blue-700' :
                          'bg-slate-50 border-slate-200 text-slate-600'
                        }`}>
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => onSelectInvoice(inv)}
                            className="px-2.5 py-1 bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 font-medium rounded transition text-xs shadow-sm"
                          >
                            View
                          </button>
                          {onEditInvoice && (
                            <button
                              onClick={() => onEditInvoice(inv)}
                              className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-600 rounded transition"
                              title="Edit"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          recentPurchasesList.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-500 bg-slate-50/50 rounded-lg border border-dashed border-slate-200">
              <ShoppingBag className="w-8 h-8 text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-400">No purchase invoices or orders uploaded yet</p>
              <button onClick={() => onNavigate('purchase_orders')} className="mt-3 text-xs bg-slate-900 text-white font-bold tracking-wider uppercase px-3 py-1.5 rounded hover:bg-slate-800 transition">
                Upload Purchase
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider">Purchase No / Ref</th>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider">Vendor / Supplier</th>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider">Date</th>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider text-right">Amount</th>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider text-center">Status</th>
                    <th className="py-3 px-4 font-semibold text-xs uppercase tracking-wider text-right w-24">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {recentPurchasesList.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50 transition">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900">{inv.invoiceNo}</td>
                      <td className="py-3 px-4 truncate max-w-[200px] font-medium">{inv.customerDetails?.customerName || 'Unknown Vendor'}</td>
                      <td className="py-3 px-4 font-mono text-xs">{inv.invoiceDate}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900">{formatCurrency(inv.grandTotal)}</td>
                      <td className="py-3 px-4 text-center">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider border ${
                          inv.status === 'Paid' ? 'bg-emerald-50 border-emerald-100 text-emerald-700' :
                          inv.status === 'Pending' ? 'bg-amber-50 border-amber-100 text-amber-700' :
                          inv.status === 'Partially Paid' ? 'bg-blue-50 border-blue-100 text-blue-700' :
                          'bg-slate-50 border-slate-200 text-slate-600'
                        }`}>
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => onSelectInvoice(inv)}
                            className="px-2.5 py-1 bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 font-medium rounded transition text-xs shadow-sm"
                          >
                            View
                          </button>
                          {onEditInvoice && (
                            <button
                              onClick={() => onEditInvoice(inv)}
                              className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-600 rounded transition"
                              title="Edit"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>
    </div>
  );
};


