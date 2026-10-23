import React, { useState, useEffect } from 'react';
import { SaaSStore } from '../utils/saasStore';
import { Search, ShieldAlert } from 'lucide-react';
import { AuditLog } from '../types';

interface OrgAuditLogsViewProps {
  
}

export const OrgAuditLogsView: React.FC<OrgAuditLogsViewProps> = ({}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [logs, setLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    
      setLogs(SaaSStore.getAuditLogs('all'));
  }, []);
  const filteredLogs = logs.filter(log => {
    const term = searchTerm.toLowerCase();
    return (
      log.action.toLowerCase().includes(term) ||
      log.userName.toLowerCase().includes(term) ||
      (log.ipAddress && log.ipAddress.toLowerCase().includes(term))
    );
  });

  return (
    <div className="space-y-6">
      {/* Search and Title section */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200">
        <div>
          <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-teal-500" />
            ORGANISATION SECURITY EVENT REGISTRY
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Real-time tamper-proof ledger of bookkeeping operations and user access events.
          </p>
        </div>
        
        <div className="relative max-w-xs w-full">
          <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            placeholder="Search action logs..."
            className="w-full pl-9 pr-4 py-1.5 border border-slate-200 rounded-lg text-xs font-sans text-slate-700 focus:outline-none focus:ring-1 focus:ring-teal-500"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {/* Main logs table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 uppercase tracking-wider text-[10px] font-bold text-slate-500">
              <tr>
                <th className="p-3">Date and Time</th>
                <th className="p-3">User Name</th>
                <th className="p-3">Module Name</th>
                <th className="p-3">Action Type</th>
                <th className="p-3">Action Details</th>
                <th className="p-3">Old Value</th>
                <th className="p-3">New Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans text-slate-700">
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/20">
                  <td className="p-3 font-mono text-[10.5px] text-slate-400 whitespace-nowrap">
                    {new Date(log.dateTime).toLocaleString()}
                  </td>
                  <td className="p-3 font-semibold text-slate-900">
                    {log.userName}
                  </td>
                  <td className="p-3 font-medium text-slate-800">
                    {log.moduleName || '-'}
                  </td>
                  <td className="p-3 font-medium text-slate-800">
                    {log.actionType || 'System Event'}
                  </td>
                  <td className="p-3 font-medium text-slate-800">
                    {log.action}
                  </td>
                  <td className="p-3 font-mono text-[10.5px] text-slate-500 whitespace-nowrap">
                    {log.oldValue || '-'}
                  </td>
                  <td className="p-3 font-mono text-[10.5px] text-slate-800 whitespace-nowrap">
                    {log.newValue || '-'}
                  </td>
                </tr>
              ))}
              {filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400 italic">
                    No active security ledger audits found under this partition matching your request.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
