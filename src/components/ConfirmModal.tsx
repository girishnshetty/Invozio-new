import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  message,
  confirmText = 'Permanently Delete',
  cancelText = 'Cancel',
  isDanger = true,
  onConfirm,
  onCancel,
}) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop Overlay */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCancel}
            className="absolute inset-0 bg-slate-900/60 backdrop-blur-xs"
          />

          {/* Modal content box */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 15 }}
            transition={{ type: 'spring', duration: 0.35, bounce: 0.15 }}
            className="relative bg-white w-full max-w-md rounded-2xl p-6 border border-slate-200/80 shadow-2xl z-10 space-y-4 font-sans select-none"
          >
            {/* Header section with status indicator and close button */}
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div
                  className={`p-2.5 rounded-xl ${
                    isDanger ? 'bg-rose-50 text-rose-600 border border-rose-100' : 'bg-amber-50 text-amber-600 border border-amber-100'
                  }`}
                >
                  <AlertTriangle className="w-5.5 h-5.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 leading-none">
                    {title}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-mono mt-1 tracking-wider uppercase">
                    Security confirmation
                  </p>
                </div>
              </div>
              <button
                onClick={onCancel}
                className="p-1.5 hover:bg-slate-100 text-slate-400 hover:text-slate-900 rounded-lg transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Warning Message details */}
            <div className="bg-slate-50/60 p-4 rounded-xl border border-slate-100">
              <p className="text-xs text-slate-650 leading-relaxed font-medium">
                {message}
              </p>
            </div>

            {/* Action controls footer */}
            <div className="flex gap-2.5 justify-end pt-2">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 text-xs font-bold rounded-lg transition-all cursor-pointer"
              >
                {cancelText}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className={`px-4 py-2 text-white font-bold text-xs rounded-lg transition-all cursor-pointer shadow-xs ${
                  isDanger
                    ? 'bg-rose-600 hover:bg-rose-700 active:bg-rose-800'
                    : 'bg-amber-500 hover:bg-amber-600 active:bg-amber-700'
                }`}
              >
                {confirmText}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
