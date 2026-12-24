import React from 'react';

const istDay = (d) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
export const todayIst = () => istDay(new Date());
const daysAgo = (n) => istDay(new Date(Date.now() - n * 86_400_000));

/** From/To dates (IST) with quick ranges. `onChange({from, to})`. */
export default function DateRange({ from, to, onChange }) {
  const today = todayIst();
  const quick = [
    ['Today', today, today],
    ['Yesterday', daysAgo(1), daysAgo(1)],
    ['Last 7 days', daysAgo(6), today],
    ['Last 30 days', daysAgo(29), today],
    ['This month', `${today.slice(0, 7)}-01`, today],
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-300" data-testid="date-range">
      <input type="date" aria-label="From date" value={from} max={to} onChange={(e) => e.target.value && onChange({ from: e.target.value, to })} className="cp-subcard rounded-lg px-2.5 py-1.5" />
      <span>to</span>
      <input type="date" aria-label="To date" value={to} min={from} max={today} onChange={(e) => e.target.value && onChange({ from, to: e.target.value })} className="cp-subcard rounded-lg px-2.5 py-1.5" />
      {quick.map(([label, f, t]) => {
        const active = f === from && t === to;
        return (
          <button key={label} type="button" aria-pressed={active} onClick={() => onChange({ from: f, to: t })}
            className={`rounded-lg border px-2.5 py-1.5 font-medium transition ${active ? 'border-[#0B9E84] bg-[#0B9E84]/15 text-[#087A66]' : 'border-[var(--cp-border)] bg-[var(--cp-surface-2)] text-zinc-400 hover:text-zinc-100'}`}>
            {label}
          </button>
        );
      })}
    </div>
  );
}
