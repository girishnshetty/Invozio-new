import React, { useState, useMemo } from 'react';
import { Expense, ExpenseCategory, User } from '../types';
import { Plus, Edit2, Trash2, Search, DollarSign } from 'lucide-react';
import { SaaSStore } from '../utils/saasStore';

interface ExpenseListViewProps {
  expenses: Expense[];
  orgId: string;
  currentUser: User;
  onRefresh: () => void;
  isCompact?: boolean;
}

export const ExpenseListView: React.FC<ExpenseListViewProps> = ({ expenses, orgId, currentUser, onRefresh, isCompact }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);

  // Form State
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [category, setCategory] = useState<ExpenseCategory | string>('Software');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [referenceNo, setReferenceNo] = useState('');

  const categories: ExpenseCategory[] = ['Software', 'Travel', 'Office Supplies', 'Marketing', 'Utilities', 'Salaries', 'Other'];

  const filteredExpenses = useMemo(() => {
    return expenses.filter(e => 
      e.category.toLowerCase().includes(searchTerm.toLowerCase()) || 
      e.description.toLowerCase().includes(searchTerm.toLowerCase())
    ).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [expenses, searchTerm]);

  const handleOpenForm = (expense?: Expense) => {
    if (expense) {
      setEditingExpense(expense);
      setDate(expense.date);
      setCategory(expense.category);
      setAmount(expense.amount.toString());
      setDescription(expense.description);
      setPaymentMode(expense.paymentMode);
      setReferenceNo(expense.referenceNo || '');
    } else {
      setEditingExpense(null);
      setDate(new Date().toISOString().split('T')[0]);
      setCategory('Software');
      setAmount('');
      setDescription('');
      setPaymentMode('UPI');
      setReferenceNo('');
    }
    setIsFormOpen(true);
  };

  const handleSave = async () => {
    if (!amount || isNaN(Number(amount))) return window.alert("Invalid amount");
    

    try {
    if (editingExpense) {
      await SaaSStore.updateExpense({
        ...editingExpense,
        date,
        category,
        amount: Number(amount),
        description,
        paymentMode,
        referenceNo
      }, currentUser);
    } else {
      await SaaSStore.createExpense({
        id: 'exp-' + Date.now(),
        
        date,
        category,
        amount: Number(amount),
        description,
        paymentMode,
        referenceNo,
        createdBy: currentUser.name
      }, currentUser);
    }
    setIsFormOpen(false);
    onRefresh();
    } catch { /* The store displays the server error and keeps the form open. */ }
  };

  const handleDelete = async (id: string) => {
    if (window.confirm("Are you sure you want to delete this expense?")) {
      try { await SaaSStore.deleteExpense(id, orgId || 'all', currentUser); } catch { return; }
      onRefresh();
    }
  };

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto h-full flex flex-col">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
        <div>
          <h2 className="text-xl md:text-2xl font-bold tracking-tight text-slate-800 flex items-center gap-2">
            <DollarSign className="w-6 h-6 text-rose-500" />
            Expenses
          </h2>
          <p className="text-xs md:text-sm text-slate-500 mt-1 uppercase tracking-wider font-semibold">Track & Manage Business Expenditures</p>
        </div>
        
        {orgId !== 'all' && (
          <div className="flex items-center gap-3">
            <button
              onClick={() => handleOpenForm()}
              className="flex items-center gap-2 px-4 py-2 bg-slate-900 border border-slate-700 hover:bg-slate-800 text-white text-sm font-semibold rounded-lg transition shadow-md shadow-slate-900/10 cursor-pointer active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Log Expense</span>
            </button>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-xs flex-1 flex flex-col overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row gap-4 justify-between items-center bg-slate-50/50 shrink-0">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search by category or description..."
              className="w-full pl-9 pr-4 py-2 text-sm border-slate-200 rounded-lg outline-none transition bg-white"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        <div className="flex-1 overflow-x-auto min-h-0">
          <table className="w-full text-left border-collapse min-w-[700px]">
            <thead>
              <tr className={`bg-slate-50 border-b border-slate-200 uppercase font-bold tracking-wider text-slate-500 select-none ${isCompact ? 'text-[9px]' : 'text-[10px]'}`}>
                <th className={`${isCompact ? 'px-2 py-1' : 'px-4 py-3'} font-semibold`}>Date</th>
                <th className={`${isCompact ? 'px-2 py-1' : 'px-4 py-3'} font-semibold`}>Category</th>
                <th className={`${isCompact ? 'px-2 py-1' : 'px-4 py-3'} font-semibold`}>Description</th>
                <th className={`${isCompact ? 'px-2 py-1' : 'px-4 py-3'} font-semibold`}>Amount</th>
                <th className={`${isCompact ? 'px-2 py-1' : 'px-4 py-3'} font-semibold`}>Mode</th>
                <th className={`${isCompact ? 'px-2 py-1' : 'px-4 py-3'} font-semibold`}>Ref No.</th>
                <th className={`${isCompact ? 'px-2 py-1' : 'px-4 py-3'} font-semibold w-24 text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody className={`${isCompact ? 'text-xs' : 'text-sm'} divide-y divide-slate-100`}>
              {filteredExpenses.map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50/50 group transition duration-150">
                  <td className={`${isCompact ? 'px-2 py-1.5' : 'px-4 py-3'} text-slate-500 font-medium ${isCompact ? 'text-[11px]' : 'text-xs'}`}>{exp.date}</td>
                  <td className={`${isCompact ? 'px-2 py-1.5' : 'px-4 py-3'} text-slate-700 font-semibold`}>
                    <span className={`bg-rose-100 text-rose-700 px-2.5 py-0.5 rounded-full ${isCompact ? 'text-[10px]' : 'text-xs'} box-border border border-rose-200/50`}>
                      {exp.category}
                    </span>
                  </td>
                  <td className={`${isCompact ? 'px-2 py-1.5' : 'px-4 py-3'} text-slate-600 ${isCompact ? 'text-[11px]' : 'text-xs'}`}>{exp.description || '-'}</td>
                  <td className={`${isCompact ? 'px-2 py-1.5' : 'px-4 py-3'} text-slate-900 font-bold font-mono ${isCompact ? 'text-[11px]' : 'text-xs'}`}>₹{exp.amount.toFixed(2)}</td>
                  <td className={`${isCompact ? 'px-2 py-1.5' : 'px-4 py-3'} text-slate-500 ${isCompact ? 'text-[10px]' : 'text-xs'}`}>{exp.paymentMode}</td>
                  <td className={`${isCompact ? 'px-2 py-1.5' : 'px-4 py-3'} text-slate-500 ${isCompact ? 'text-[10px]' : 'text-xs'} font-mono`}>{exp.referenceNo || '-'}</td>
                  <td className={`${isCompact ? 'px-2 py-1.5' : 'px-4 py-3'} text-right`}>
                    <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      {orgId !== 'all' && (
                        <>
                          <button
                            onClick={() => handleOpenForm(exp)}
                            className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-md transition cursor-pointer"
                            title="Edit"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(exp.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredExpenses.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-16 text-center text-slate-500 flex flex-col items-center justify-center">
                    <DollarSign className="w-12 h-12 text-slate-200 mb-3" />
                    <p className="text-sm">No expenses found.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-4 border-b border-slate-100 shrink-0">
              <h3 className="text-lg font-bold text-slate-800">{editingExpense ? 'Edit Expense' : 'Log Expense'}</h3>
            </div>
            
            <div className="p-4 overflow-y-auto space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Date</label>
                <input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-sm outline-none" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Category</label>
                <select value={category} onChange={e => setCategory(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-sm outline-none">
                  {categories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Amount (₹)</label>
                <input type="number" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-sm outline-none" placeholder="e.g. 1500.00" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Description</label>
                <input type="text" value={description} onChange={e => setDescription(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-sm outline-none" placeholder="Brief details about the expense" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Payment Mode</label>
                <select value={paymentMode} onChange={e => setPaymentMode(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-sm outline-none">
                  <option value="UPI">UPI</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cash">Cash</option>
                  <option value="Credit Card">Credit Card</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Payment Reference No. (Optional)</label>
                <input type="text" value={referenceNo} onChange={e => setReferenceNo(e.target.value)} className="w-full border border-slate-300 rounded-lg p-2 text-sm outline-none" placeholder="e.g. UPI Ref, Chq No." />
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 flex justify-end gap-3 shrink-0 bg-slate-50">
              <button onClick={() => setIsFormOpen(false)} className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-900 cursor-pointer transition">
                Cancel
              </button>
              <button onClick={handleSave} className="px-4 py-2 bg-slate-900 text-white hover:bg-slate-800 text-sm font-semibold rounded-lg transition shadow-md shadow-slate-900/20 cursor-pointer">
                {editingExpense ? 'Save Changes' : 'Save Expense'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
