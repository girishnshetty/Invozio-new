import React, { useEffect, useRef, useState } from 'react';

/** Fit paper to the available screen width without changing its print layout. */
export function InvoiceDocumentFrame({ html, title, width = 794, height = 1123, thumbnail = false }: { html: string; title: string; width?: number; height?: number; thumbnail?: boolean }) {
  const container = useRef<HTMLDivElement>(null), [available, setAvailable] = useState(width);
  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(entries => setAvailable(entries[0].contentRect.width));
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(1, available / width);
  return <div className="invoice-fitted-frame" ref={container} style={{ height: height * scale }}><iframe title={title} sandbox="" loading={thumbnail ? 'lazy' : 'eager'} tabIndex={thumbnail ? -1 : undefined} srcDoc={html} style={{ width, height, pointerEvents: thumbnail ? 'none' : undefined, transform: `scale(${scale})`, transformOrigin: 'top left' }} /></div>;
}
