import React from 'react';

import { monthChoices, monthLabel } from '../utils/months.js';

/** One switch for the whole home screen: products and clients follow the chosen month. */
/** DD-Mon-YYYY for an ISO day. */
const dayText = (iso) => {
  const [y, m, d] = iso.split('-');
  return `${d}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]}-${y}`;
};

export default function MonthSwitch({ month, day = null, onChange, onDay }) {
  const months = monthChoices();
  const todayIst = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  return (
    <div className="flex flex-wrap items-center gap-2.5" data-testid="month-switch">
      <div
        role="group"
        aria-label="Month"
        className="cp-subcard inline-flex gap-0.5 rounded-xl p-0.5"
      >
        {[[months.current, 'This month'], [months.previous, 'Last month']].map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={!day && month === key}
            onClick={() => onChange(key)}
            className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
              !day && month === key
                ? 'bg-zinc-800 text-zinc-50 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {onDay && (
        <label className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
          or one day
          <input
            type="date"
            max={todayIst}
            value={day || ''}
            onChange={(e) => onDay(e.target.value || null)}
            aria-label="Pick a day"
            data-testid="day-picker"
            className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-1 text-xs text-zinc-100 [color-scheme:dark]"
          />
        </label>
      )}
      <span className="font-display text-sm font-semibold text-zinc-100">{day ? `${dayText(day)} (IST day)` : monthLabel(month)}</span>
      {!day && month !== months.current && (
        <span className="rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-0.5 text-[11px] text-zinc-400">
          Complete month · AWS in USD pre-credit
        </span>
      )}
    </div>
  );
}
