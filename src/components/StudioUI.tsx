import React, { useEffect, useRef } from 'react';
import { X, ArrowUpRight, FileText } from 'lucide-react';
export function Brand({ small = false }: { small?: boolean }) { return <a className="brand" href="/" aria-label="Invozio home"><span className="brand-mark"><FileText size={small ? 19 : 22} strokeWidth={2} /></span><span>invozio<span className="brand-dot">.</span></span></a>; }
export function Empty({ title, text, action, onAction }: { title: string; text: string; action?: string; onAction?: () => void }) { return <div className="studio-empty"><span className="empty-icon"><FileText size={25} /></span><h3>{title}</h3><p>{text}</p>{action && <button className="btn primary" onClick={onAction}>{action}<ArrowUpRight size={16} /></button>}</div>; }
export function Dialog({ title, children, onClose, wide = false }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab') { const items = ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,a[href]'); if (!items?.length) return; const first = items[0], last = items[items.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } }
    };
    ref.current?.querySelector<HTMLElement>('input,button')?.focus(); document.addEventListener('keydown', handle); const old = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', handle); document.body.style.overflow = old; previous?.focus(); };
  }, []);
  return <div className="studio-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><div ref={ref} className={`studio-dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}><div className="dialog-head"><h2>{title}</h2><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={20} /></button></div>{children}</div></div>;
}
export function Pill({ children, tone = '' }: { children: React.ReactNode; tone?: string }) { return <span className={`pill ${tone}`}>{children}</span>; }
