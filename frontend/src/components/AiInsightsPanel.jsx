import React, { useState } from 'react';
import { Send, ArrowUpRight, Loader2, ChevronDown, ChevronUp } from 'lucide-react';
import { askFinOpsAi } from '../api/client.js';

const SUGGESTED_PROMPTS = [
  'Predict EOM bill & risks',
  'Find idle resources & savings',
  'Detect spend anomalies',
  'Audit untagged resources',
];

export default function AiInsightsPanel({
  insights,
  resources = [],
  selectedRegions = [],
  excludeCredits = true,
  onInspectResource,
}) {
  const [expanded, setExpanded] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [asking, setAsking] = useState(false);
  const [messages, setMessages] = useState([]);

  const recommendations = insights?.recommendations || [];
  const savingsOpportunityUsd = Number(insights?.savingsOpportunityUsd || 0);

  async function handleAsk(customPrompt) {
    const q = (customPrompt ?? prompt).trim();
    if (!q || asking) return;
    setAsking(true);
    if (!customPrompt) setPrompt('');

    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    try {
      const resp = await askFinOpsAi({
        prompt: q,
        regions: selectedRegions,
        excludeCredits,
      });
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: resp.answer },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: `Error: ${err.message}` },
      ]);
    } finally {
      setAsking(false);
    }
  }

  return (
    <section id="ai-copilot" className="cp-card rounded-2xl" aria-label="Optimization and FinOps Copilot">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3.5 text-left transition hover:bg-black/[0.03]"
      >
        <div className="flex items-center gap-3">
          <h2 className="font-display text-sm font-semibold text-zinc-100">
            Optimization Recommendations &amp; FinOps Assistant
          </h2>
          <span className="font-mono text-xs text-zinc-400">
            {recommendations.length} recommendations
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-xs font-medium text-emerald-400 tabular-nums">
            Est. savings ${savingsOpportunityUsd.toFixed(2)}/mo
          </span>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-zinc-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-zinc-400" aria-hidden="true" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="grid grid-cols-1 gap-5 border-t border-zinc-800 p-5 lg:grid-cols-12">
          {/* Left: Recommendations */}
          <div className="space-y-2 lg:col-span-6">
            <div className="text-xs font-medium text-zinc-400">Actionable Recommendations</div>
            {recommendations.length === 0 ? (
              <div className="cp-subcard rounded-lg px-3.5 py-4 text-xs text-zinc-400">
                No optimization recommendations flagged right now.
              </div>
            ) : (
              recommendations.map((rec) => {
                const linkedResource = rec.resourceId
                  ? resources.find((r) => r.id === rec.resourceId)
                  : null;
                return (
                  <div
                    key={rec.id}
                    onClick={() => linkedResource && onInspectResource?.(linkedResource)}
                    className={`cp-subcard rounded-lg p-3 text-xs transition ${
                      linkedResource ? 'cursor-pointer hover:border-zinc-600' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="mr-2 font-mono text-[11px] text-zinc-400">
                          [{rec.category}]
                        </span>
                        <span className="font-medium text-zinc-100">{rec.title}</span>
                      </div>
                      {rec.monthlySavingsUsd > 0 && (
                        <span className="shrink-0 font-mono font-medium text-emerald-400 tabular-nums">
                          -${rec.monthlySavingsUsd.toFixed(2)}/mo
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-400">{rec.detail}</p>
                    {linkedResource && (
                      <div className="mt-1.5 inline-flex items-center gap-1 font-mono text-[11px] text-[#087A66]">
                        <span>Inspect {linkedResource.id}</span>
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Right: Q&A */}
          <div className="flex flex-col lg:col-span-6">
            <div className="mb-2 text-xs font-medium text-zinc-400">Ask About Your Spend</div>
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {SUGGESTED_PROMPTS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={asking}
                  onClick={() => handleAsk(chip)}
                  className="cp-subcard rounded-lg px-2.5 py-1 text-xs text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100 disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>

            <div className="cp-subcard mb-2.5 flex-1 space-y-2 overflow-y-auto rounded-lg p-3 text-xs min-h-[150px] max-h-[240px]">
              {messages.length === 0 ? (
                <div className="flex h-full min-h-[120px] items-center justify-center text-center text-zinc-400">
                  Select a prompt above or ask a question about EOM projections or savings.
                </div>
              ) : (
                messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`rounded-lg px-3 py-2 ${
                      m.role === 'user'
                        ? 'ml-8 border border-zinc-700 bg-zinc-800/70 text-zinc-100'
                        : 'mr-4 border border-zinc-800 bg-[var(--cp-surface-2)] text-zinc-200'
                    }`}
                  >
                    <div className="whitespace-pre-line leading-relaxed">{m.text}</div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAsk();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask about EOM spend, anomalies, or idle savings..."
                aria-label="Ask FinOps assistant"
                className="cp-subcard flex-1 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-[#0B9E84]"
              />
              <button
                type="submit"
                disabled={asking || !prompt.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#18181b] px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-[#3f3f46] disabled:opacity-40"
              >
                {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                <span>Ask</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
