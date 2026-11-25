import React from 'react';
import { Activity, ArrowRight } from 'lucide-react';

export default function EventStream({ events }) {
  return (
    <section className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Real-Time SSE Event Stream</h2>
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          {events.length} recent events
        </span>
      </div>

      {events.length === 0 ? (
        <p className="text-xs text-slate-500">
          Listening for live state transitions, inventory syncs, and mode switches...
        </p>
      ) : (
        <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
          {events.map((evt, idx) => (
            <div
              key={evt.id || `${evt.timestamp}-${idx}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/70 bg-slate-950/60 px-3 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-indigo-300">
                  {evt.event}
                </span>
                {evt.event === 'resource:updated' && (
                  <span className="flex items-center gap-1.5 text-slate-200">
                    <span className="font-mono text-slate-300">{evt.resourceId}</span>
                    {evt.region && <span className="text-slate-500">({evt.region})</span>}
                    {evt.previousStatus && (
                      <>
                        <span className="text-slate-400">{evt.previousStatus}</span>
                        <ArrowRight className="h-3 w-3 text-slate-500" />
                      </>
                    )}
                    <span className="font-semibold text-emerald-300">{evt.status}</span>
                  </span>
                )}
                {evt.event === 'inventory:synced' && (
                  <span className="text-slate-300">
                    Synced {evt.count} resources across {(evt.regions || []).join(', ')}
                  </span>
                )}
                {evt.event === 'mode:changed' && (
                  <span className="text-slate-300">
                    Switched to {evt.demoMode ? 'Demo Mode' : `Live AWS (${evt.source})`}
                  </span>
                )}
                {evt.event === 'connected' && (
                  <span className="text-slate-400">
                    SSE stream established ({evt.demoMode ? 'Demo Mode' : 'Live AWS'})
                  </span>
                )}
              </div>
              <span className="font-mono text-[10px] text-slate-500">
                {evt.timestamp ? new Date(evt.timestamp).toLocaleTimeString() : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
