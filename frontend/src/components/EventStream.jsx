import React, { useMemo, useState } from 'react';
import { Activity, ArrowRight, Trash2 } from 'lucide-react';

export default function EventStream({ events, onClear }) {
  const [filter, setFilter] = useState('all'); // 'all' | 'transitions' | 'syncs'

  const filteredEvents = useMemo(() => {
    if (filter === 'transitions') return events.filter((e) => e.event === 'resource:updated');
    if (filter === 'syncs') {
      return events.filter((e) => e.event === 'inventory:synced' || e.event === 'mode:changed');
    }
    return events;
  }, [events, filter]);

  return (
    <section className="cp-card rounded-2xl p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold">Real-Time SSE Event Stream</h2>
          <span className="cp-subcard rounded-md px-2 py-0.5 font-mono text-[11px]">
            {filteredEvents.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="cp-subcard inline-flex items-center rounded-lg p-0.5 text-[11px]">
            {[
              { id: 'all', label: 'All' },
              { id: 'transitions', label: 'Transitions' },
              { id: 'syncs', label: 'Syncs' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  filter === tab.id
                    ? 'bg-[#252F3E] text-[#FF9900]'
                    : 'text-[var(--cp-muted)] hover:text-[var(--cp-text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {events.length > 0 && onClear && (
            <button
              type="button"
              onClick={onClear}
              title="Clear local event log"
              className="cp-subcard inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[var(--cp-muted)] transition hover:border-[#FF9900]/50 hover:text-[var(--cp-text)]"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {filteredEvents.length === 0 ? (
        <p className="text-xs text-[var(--cp-muted)]">
          Listening for live state transitions, inventory syncs, and mode switches...
        </p>
      ) : (
        <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
          {filteredEvents.map((evt, idx) => (
            <div
              key={evt.id || `${evt.timestamp}-${idx}`}
              className="cp-subcard flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-[#252F3E] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#FF9900]">
                  {evt.event}
                </span>
                {evt.event === 'resource:updated' && (
                  <span className="flex items-center gap-1.5">
                    <span className="font-mono">{evt.resourceId}</span>
                    {evt.region && <span className="text-[var(--cp-muted)]">({evt.region})</span>}
                    {evt.previousStatus && (
                      <>
                        <span className="text-[var(--cp-muted)]">{evt.previousStatus}</span>
                        <ArrowRight className="h-3 w-3 text-[var(--cp-muted)]" />
                      </>
                    )}
                    <span className="font-semibold text-emerald-400">{evt.status}</span>
                  </span>
                )}
                {evt.event === 'inventory:synced' && (
                  <span>
                    Synced {evt.count} resources across {(evt.regions || []).join(', ')}
                  </span>
                )}
                {evt.event === 'mode:changed' && (
                  <span>
                    Switched to {evt.demoMode ? 'Demo Mode' : `Live AWS (${evt.source})`}
                  </span>
                )}
                {evt.event === 'connected' && (
                  <span className="text-[var(--cp-muted)]">
                    SSE stream established ({evt.demoMode ? 'Demo Mode' : 'Live AWS'})
                  </span>
                )}
              </div>
              <span className="font-mono text-[10px] text-[var(--cp-muted)]">
                {evt.timestamp ? new Date(evt.timestamp).toLocaleTimeString() : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
