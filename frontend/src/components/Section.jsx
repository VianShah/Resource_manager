import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

const KEY = 'cloudpulse:closed-sections';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

/** A titled block that folds. The browser remembers what was closed, per section `id`. `summary` stays visible when folded. */
export default function Section({ id, title, summary = null, children }) {
  const [open, setOpen] = useState(() => !read()[id]);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: !next })); } catch { /* private mode: just not remembered */ }
  };
  return (
    <section className="cp-card overflow-hidden rounded-xl" data-section={id}>
      <h3>
        <button type="button" onClick={toggle} aria-expanded={open} aria-controls={`section-${id}`} className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-black/[0.03]">
          <ChevronDown className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden="true" />
          <span className="text-sm font-semibold text-zinc-100">{title}</span>
          {summary && <span className="ml-auto text-xs tabular-nums text-zinc-400">{summary}</span>}
        </button>
      </h3>
      <div id={`section-${id}`} hidden={!open} className="space-y-3 border-t border-[var(--cp-border)] p-4">{children}</div>
    </section>
  );
}
