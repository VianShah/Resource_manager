import React, { useEffect, useState } from 'react';

import { monthChoices, monthLabel } from '../utils/months.js';

/** DD-Mon-YYYY for an ISO day. */
const dayText = (iso) => {
  const [y, m, d] = iso.split('-');
  return `${d}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]}-${y}`;
};

const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * One switch for the whole home screen: a month, one day, or a date range (both days included, IST).
 * Picking only "From" shows that one day. onDay(from, to) with to = null for one day.
 */
export default function MonthSwitch({ month, day = null, dayTo = null, onChange, onDay }) {
  const months = monthChoices();
  const todayIst = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const [from, setFrom] = useState(day || '');
  const [to, setTo] = useState(dayTo || '');

  useEffect(() => {
    setFrom(day || '');
    setTo(dayTo || '');
  }, [day, dayTo]);

  const apply = (nextFrom, nextTo) => {
    if (!onDay) return;
    if (!nextFrom) return onDay(null, null);
    onDay(nextFrom, nextTo && nextTo > nextFrom ? nextTo : null);
  };

  const presets = [
    ['Today', todayIst, null],
    ['Yesterday', addDays(todayIst, -1), null],
    ['Last 7 days', addDays(todayIst, -6), todayIst],
  ];

  const label = day ? (dayTo ? `${dayText(day)} to ${dayText(dayTo)} (IST)` : `${dayText(day)} (IST day)`) : monthLabel(month);

  return (
    <div className="flex flex-wrap items-center gap-2.5" data-testid="month-switch">
      <div role="group" aria-label="Month" className="cp-subcard inline-flex gap-0.5 rounded-xl p-0.5">
        {[[months.current, 'This month'], [months.previous, 'Last month']].map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={!day && month === key}
            onClick={() => onChange(key)}
            className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
              !day && month === key ? 'bg-zinc-800 text-zinc-50 shadow-sm' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {text}
          </button>
        ))}
        {onDay &&
          presets.map(([text, f, t]) => {
            const active = day === f && (dayTo || null) === t;
            return (
              <button
                key={text}
                type="button"
                aria-pressed={active}
                onClick={() => apply(f, t)}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  active ? 'bg-zinc-800 text-zinc-50 shadow-sm' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {text}
              </button>
            );
          })}
      </div>
      {onDay && (
        <div className="inline-flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
          <label className="inline-flex items-center gap-1.5">
            From
            <input
              type="date"
              max={todayIst}
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                apply(e.target.value, to);
              }}
              aria-label="First day"
              data-testid="day-picker"
              className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-1 text-xs text-zinc-100 [color-scheme:light]"
            />
          </label>
          <label className="inline-flex items-center gap-1.5">
            To
            <input
              type="date"
              min={from || undefined}
              max={todayIst}
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                apply(from || e.target.value, e.target.value);
              }}
              aria-label="Last day (optional)"
              data-testid="day-picker-to"
              className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-1 text-xs text-zinc-100 [color-scheme:light]"
            />
          </label>
          {day && (
            <button type="button" onClick={() => onChange(month)} className="rounded-lg px-2 py-1 text-zinc-400 hover:text-zinc-200">
              Clear
            </button>
          )}
        </div>
      )}
      <span className="font-display text-sm font-semibold text-zinc-100">{label}</span>
      {!day && month !== months.current && (
        <span className="rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-2 py-0.5 text-[11px] text-zinc-400">
          Complete month · AWS in USD pre-credit
        </span>
      )}
    </div>
  );
}
