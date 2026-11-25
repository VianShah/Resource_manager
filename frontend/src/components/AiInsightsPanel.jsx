import React, { useState } from 'react';
import {
  Sparkles,
  Bot,
  Send,
  Lightbulb,
  Cpu,
  ArrowUpRight,
  Loader2,
} from 'lucide-react';
import { askFinOpsAi } from '../api/client.js';

const SUGGESTED_PROMPTS = [
  'Predict my end-of-month bill & future risks',
  'Find idle resources & monthly savings',
  'Detect spend anomalies this month',
  'Audit untagged AWS resources',
];

export default function AiInsightsPanel({
  insights,
  resources = [],
  selectedRegions = [],
  excludeCredits = true,
  onInspectResource,
}) {
  const [prompt, setPrompt] = useState('');
  const [asking, setAsking] = useState(false);
  const [messages, setMessages] = useState([]);

  const recommendations = insights?.recommendations || [];
  const savingsOpportunityUsd = Number(insights?.savingsOpportunityUsd || 0);
  const llmStatus = insights?.llmStatus || {
    enabled: false,
    provider: 'builtin',
    mode: 'predictive-statistical-engine',
  };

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
        { role: 'assistant', text: resp.answer, source: resp.source },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: `Error: ${err.message}`, source: 'error' },
      ]);
    } finally {
      setAsking(false);
    }
  }

  return (
    <section id="ai-copilot" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Predictive Savings & Future LLM Adapter Readiness */}
      <div className="cp-card rounded-2xl p-5 lg:col-span-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-violet-500/30 bg-violet-500/15 text-violet-300">
              <Lightbulb className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">FinOps Optimization &amp; Savings Radar</h2>
              <p className="text-xs text-zinc-400">
                Actionable right-sizing, idle storage, and governance insights
              </p>
            </div>
          </div>

          <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-emerald-400 tabular-nums">
            Est. Savings: ${savingsOpportunityUsd.toFixed(2)}/mo
          </span>
        </div>

        <div className="space-y-2">
          {recommendations.length === 0 ? (
            <div className="cp-subcard rounded-xl px-3.5 py-4 text-xs text-zinc-400">
              Analyzing discovered inventory and Cost Explorer metrics...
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
                  className={`cp-subcard rounded-xl p-3 text-xs transition ${
                    linkedResource ? 'cursor-pointer hover:border-[#FF9900]/50' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#252F3E] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#FF9900]">
                        {rec.category}
                      </span>
                      <span className="font-semibold text-zinc-100">{rec.title}</span>
                    </div>
                    {rec.monthlySavingsUsd > 0 && (
                      <span className="shrink-0 font-mono font-semibold text-emerald-400 tabular-nums">
                        -${rec.monthlySavingsUsd.toFixed(2)}/mo
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{rec.detail}</p>
                  {linkedResource && (
                    <div className="mt-1.5 inline-flex items-center gap-1 font-mono text-[10px] text-[#FF9900]">
                      <span>Inspect {linkedResource.id}</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Pluggable Future LLM Adapter Status */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-500/25 bg-violet-500/5 px-3 py-2 text-[11px]">
          <div className="flex items-center gap-2 text-violet-300">
            <Cpu className="h-3.5 w-3.5 shrink-0" />
            <span>
              Engine: <span className="font-mono font-semibold">{llmStatus.mode}</span>
            </span>
          </div>
          <span className="font-mono text-[10px] text-zinc-400">
            Future LLM Ready: set LLM_ENABLED=true (Bedrock / OpenAI / Anthropic)
          </span>
        </div>
      </div>

      {/* Right: Interactive Ask CloudPulse AI Copilot */}
      <div className="cp-card flex flex-col rounded-2xl p-5 lg:col-span-6">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#FF9900]/30 bg-[#252F3E] text-[#FF9900]">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">CloudPulse AI FinOps Copilot</h2>
              <p className="text-xs text-zinc-400">
                Grounded in live AWS Cost Explorer &amp; resource telemetry
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-0.5 font-mono text-[10px] text-violet-300">
            <Sparkles className="h-3 w-3" />
            <span>{llmStatus.enabled ? llmStatus.provider.toUpperCase() : 'Predictive AI'}</span>
          </span>
        </div>

        {/* Quick Prompt Chips */}
        <div className="mb-3 flex flex-wrap gap-1.5">
          {SUGGESTED_PROMPTS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={asking}
              onClick={() => handleAsk(chip)}
              className="cp-subcard rounded-lg px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-[#FF9900]/50 hover:text-[#FF9900] disabled:opacity-50"
            >
              {chip}
            </button>
          ))}
        </div>

        {/* Conversation Feed */}
        <div className="cp-subcard mb-3 flex-1 space-y-2.5 overflow-y-auto rounded-xl p-3 text-xs min-h-[170px] max-h-[260px]">
          {messages.length === 0 ? (
            <div className="flex h-full min-h-[140px] flex-col items-center justify-center text-center text-zinc-500">
              <Sparkles className="mb-2 h-5 w-5 text-[#FF9900]/70" />
              <p>Click a prompt above or ask about EOM predictions, anomalies, or savings.</p>
            </div>
          ) : (
            messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl px-3 py-2 ${
                  m.role === 'user'
                    ? 'ml-8 border border-[#FF9900]/30 bg-[#FF9900]/10 text-zinc-100'
                    : 'mr-4 border border-zinc-800 bg-[#09090B]/90 text-zinc-200'
                }`}
              >
                <div className="whitespace-pre-line leading-relaxed">{m.text}</div>
                {m.source && (
                  <div className="mt-1 font-mono text-[10px] text-zinc-500">via {m.source}</div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Input Form */}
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
            placeholder="Ask about future EOM spend, top services, or idle savings..."
            className="cp-subcard flex-1 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-[#FF9900]"
          />
          <button
            type="submit"
            disabled={asking || !prompt.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF9900] px-3.5 py-2 text-xs font-bold text-[#252F3E] transition hover:bg-[#ffad33] disabled:opacity-40"
          >
            {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            <span>Ask</span>
          </button>
        </form>
      </div>
    </section>
  );
}
