import React, { useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, GitCommitHorizontal, Rocket, Activity, Trash2 } from 'lucide-react';

export default function EventStream({ events = [], deployments = [], onClear }) {
  const [expanded, setExpanded] = useState(false);

  const combinedFeed = useMemo(() => {
    const depItems = (deployments || []).map((d) => ({
      id: d.id,
      category: d.source || 'Deploy',
      kind: d.kind,
      title: d.title,
      detail: d.detail,
      status: d.status,
      timestamp: d.timestamp,
    }));

    const sseItems = (events || []).map((evt, idx) => ({
      id: evt.id || `sse-${evt.timestamp}-${idx}`,
      category: 'SSE',
      kind: evt.event,
      raw: evt,
      timestamp: evt.timestamp,
    }));

    return [...depItems, ...sseItems].sort(
      (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
    );
  }, [events, deployments]);

  return (
    <section className="cp-card rounded-2xl" aria-label="Activity and Deployments Log">
      <div className="flex items-center justify-between px-5 py-3.5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex items-center gap-2.5 text-left font-display text-xs font-medium text-zinc-300 hover:text-zinc-100"
        >
          <span>Activity &amp; Recent Deployments</span>
          <span className="font-mono text-zinc-400 tabular-nums">
            ({deployments.length} pushes/deploys · {events.length} live events)
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
          )}
        </button>

        {expanded && events.length > 0 && onClear && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-100"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            <span>Clear Live Events</span>
          </button>
        )}
      </div>

      {expanded && (
        <div className="border-t border-zinc-800 px-5 py-3">
          {combinedFeed.length === 0 ? (
            <p className="text-xs text-zinc-400">
              No pushes, deployments, or live infrastructure events found.
            </p>
          ) : (
            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {combinedFeed.map((item) => {
                if (item.category !== 'SSE') {
                  const isGit = item.kind === 'git-push';
                  return (
                    <div
                      key={item.id}
                      className="cp-subcard flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2 text-zinc-200">
                        {isGit ? (
                          <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0 text-[#FF9900]" aria-hidden="true" />
                        ) : (
                          <Rocket className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                        )}
                        <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">
                          {item.category}
                        </span>
                        <span className="truncate font-medium text-zinc-100">{item.title}</span>
                        <span className="font-mono text-[11px] text-zinc-400">{item.detail}</span>
                      </div>
                      <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                        {item.timestamp ? new Date(item.timestamp).toLocaleString() : ''}
                      </span>
                    </div>
                  );
                }

                const evt = item.raw;
                return (
                  <div
                    key={item.id}
                    className="cp-subcard flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-zinc-200">
                      <Activity className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                      <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-zinc-400">
                        {evt.event}
                      </span>
                      {evt.event === 'resource:updated' && (
                        <span className="flex items-center gap-1.5">
                          <span className="font-mono">{evt.resourceId}</span>
                          {evt.region && <span className="text-zinc-400">({evt.region})</span>}
                          {evt.previousStatus && (
                            <>
                              <span className="text-zinc-400">{evt.previousStatus}</span>
                              <ArrowRight className="h-3 w-3 text-zinc-500" aria-hidden="true" />
                            </>
                          )}
                          <span className="font-medium text-emerald-400">{evt.status}</span>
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
                        <span className="text-zinc-400">
                          Stream connected ({evt.demoMode ? 'Demo Mode' : 'Live AWS'})
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      {evt.timestamp ? new Date(evt.timestamp).toLocaleTimeString() : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
