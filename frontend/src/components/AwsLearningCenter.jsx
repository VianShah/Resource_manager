import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  askLearningAssistant,
  fetchLearningStatus,
  fetchLearningTopics,
  reloadLearningEnv,
} from '../api/client.js';

const STARTER_DOUBTS = [
  'Why does Cost Explorer show $0.00 or -$68.35 when services are running?',
  'How do I reduce EC2 - Other and NAT Gateway charges on AWS?',
  'Explain IAM Identity Center SSO vs temporary keys and AWS_PROFILE precedence',
  'When should I choose Graviton t4g over x86 t3a and gp3 over gp2?',
];

const ENV_SNIPPET = `# Add ONE of these keys in root .env to unlock the AWS Learning Center LLM Chatbot:
OPENAI_API_KEY=sk-proj-...
# ANTHROPIC_API_KEY=sk-ant-...
# GEMINI_API_KEY=AIza...`;

function renderInlineSegments(line) {
  const parts = String(line).split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="rounded border border-zinc-700/80 bg-[#09090B] px-1.5 py-0.5 font-mono text-[11px] text-[#FF9900]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedAnswer({ text }) {
  const blocks = String(text || '').split(/(```[\s\S]*?```)/g);
  return (
    <div className="space-y-2 text-xs leading-relaxed text-zinc-200">
      {blocks.map((block, bIdx) => {
        if (block.startsWith('```') && block.endsWith('```')) {
          const inner = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '');
          return (
            <pre
              key={bIdx}
              className="overflow-x-auto rounded-lg border border-zinc-800 bg-[#050507] p-2.5 font-mono text-[11px] text-emerald-300"
            >
              <code>{inner.trim()}</code>
            </pre>
          );
        }
        return (
          <div key={bIdx} className="space-y-1">
            {block
              .split('\n')
              .filter((line, idx, arr) => !(line.trim() === '' && idx === arr.length - 1))
              .map((line, lIdx) => {
                const trimmed = line.trim();
                if (!trimmed) return <div key={lIdx} className="h-1" />;
                if (/^#{1,4}\s+/.test(trimmed)) {
                  return (
                    <div key={lIdx} className="pt-1 text-xs font-bold text-[#FF9900]">
                      {renderInlineSegments(trimmed.replace(/^#{1,4}\s+/, ''))}
                    </div>
                  );
                }
                if (/^([-*]|\d+\.)\s+/.test(trimmed)) {
                  return (
                    <div key={lIdx} className="flex items-start gap-2 pl-1">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#FF9900]" />
                      <span>{renderInlineSegments(trimmed.replace(/^([-*]|\d+\.)\s+/, ''))}</span>
                    </div>
                  );
                }
                return <p key={lIdx}>{renderInlineSegments(line)}</p>;
              })}
          </div>
        );
      })}
    </div>
  );
}

export default function AwsLearningCenter({ initialStatus = null, onStatusChange }) {
  const [topics, setTopics] = useState([]);
  const [categories, setCategories] = useState([]);
  const [libraryTotal, setLibraryTotal] = useState(0);
  const [loadingTopics, setLoadingTopics] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [expandedTopicId, setExpandedTopicId] = useState('cost-explorer-credits');

  const [llmStatus, setLlmStatus] = useState(
    initialStatus || {
      enabled: false,
      configured: false,
      requiresApiKey: true,
      provider: null,
      model: null,
      supportedKeyVars: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'LLM_API_KEY'],
      awsOnly: true,
    }
  );
  const [checkingEnv, setCheckingEnv] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const [messages, setMessages] = useState([]);
  const [prompt, setPrompt] = useState('');
  const [asking, setAsking] = useState(false);
  const [chatError, setChatError] = useState(null);
  const chatEndRef = useRef(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoadingTopics(true);
      try {
        const data = await fetchLearningTopics({
          q: searchQuery,
          category: selectedCategory,
        });
        if (!active) return;
        setTopics(data.topics || []);
        setCategories(data.categories || []);
        setLibraryTotal(data.libraryTotal || (data.topics || []).length);
        if (data.llmStatus) {
          setLlmStatus(data.llmStatus);
          onStatusChange?.(data.llmStatus);
        }
      } catch {
        // Ignore transient fetch issues during filter typing
      } finally {
        if (active) setLoadingTopics(false);
      }
    }
    const timer = setTimeout(load, 80);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery, selectedCategory, onStatusChange]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, asking]);

  async function handleRecheckEnv() {
    setCheckingEnv(true);
    setChatError(null);
    try {
      const next = await reloadLearningEnv().catch(() => fetchLearningStatus());
      setLlmStatus(next);
      onStatusChange?.(next);
    } catch (err) {
      setChatError(err.message);
    } finally {
      setCheckingEnv(false);
    }
  }

  async function handleCopySnippet() {
    try {
      await navigator.clipboard.writeText(ENV_SNIPPET);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS context
    }
  }

  async function handleAskDoubt(customQuestion) {
    const q = String(customQuestion ?? prompt).trim();
    if (!q || asking) return;
    if (!llmStatus.enabled) {
      setChatError(
        'Chatbot is locked: add OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, or LLM_API_KEY in .env first.'
      );
      return;
    }

    setChatError(null);
    if (!customQuestion) setPrompt('');
    setAsking(true);

    const historyPayload = messages
      .filter((m) => !m.isError)
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, { role: 'user', content: q }]);

    try {
      const reply = await askLearningAssistant({
        prompt: q,
        history: historyPayload,
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: reply.answer,
          refused: Boolean(reply.refused),
          source: reply.source,
          relatedTopicIds: reply.relatedTopicIds || [],
        },
      ]);
    } catch (err) {
      if (err.data?.requiresApiKey && err.data?.llmStatus) {
        setLlmStatus(err.data.llmStatus);
        onStatusChange?.(err.data.llmStatus);
      }
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: err.message,
          isError: true,
          source: 'error',
        },
      ]);
    } finally {
      setAsking(false);
    }
  }

  const topicsById = useMemo(() => {
    const map = {};
    for (const t of topics) map[t.id] = t;
    return map;
  }, [topics]);

  return (
    <section id="aws-learning-center" className="space-y-5">
      {/* Hero Banner with CloudPulse AWS Branding */}
      <div className="cp-card relative overflow-hidden rounded-2xl border-[#FF9900]/30 p-5">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[#FF9900]/10 blur-3xl" />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#FF9900]/50 bg-[#252F3E] shadow-lg shadow-[#FF9900]/10">
              <GraduationCap className="h-6 w-6 text-[#FF9900]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold tracking-tight text-white sm:text-lg">
                  Cloud<span className="text-[#FF9900]">Pulse</span> AWS Learning Center
                </h2>
                <span className="rounded border border-[#FF9900]/40 bg-[#252F3E] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FF9900]">
                  AWS-Only Scope
                </span>
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Search curated AWS service architecture &amp; FinOps guides locally, or ask live AWS doubts through your configured environment LLM API key.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium ${
                llmStatus.enabled
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
              }`}
            >
              {llmStatus.enabled ? (
                <>
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span>
                    LLM Active:{' '}
                    <strong className="font-mono text-white">
                      {llmStatus.provider} ({llmStatus.model})
                    </strong>
                  </span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4 text-amber-400" />
                  <span>Chatbot Locked · Add LLM API Key in .env</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={handleRecheckEnv}
              disabled={checkingEnv}
              className="cp-subcard inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-[#FF9900]/50 disabled:opacity-50"
              title="Re-read .env for OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#FF9900] ${checkingEnv ? 'animate-spin' : ''}`} />
              <span>Re-check .env Key</span>
            </button>
          </div>
        </div>

        {/* Search & Category Controls */}
        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#FF9900]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search AWS services, Cost Explorer, EC2 - Other, Graviton, IAM SSO, Bedrock, CLI..."
              className="cp-subcard w-full rounded-xl py-2.5 pl-10 pr-9 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-[#FF9900]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-100"
                title="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {['all', ...categories].map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                    active
                      ? 'border-[#FF9900] bg-[#FF9900]/15 text-[#FF9900]'
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  {cat === 'all' ? `All (${libraryTotal})` : cat}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main 2-Column Interactive Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Searchable AWS Knowledge Library */}
        <div className="cp-card flex flex-col rounded-2xl p-4 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[#FF9900]" />
              <h3 className="text-sm font-semibold text-white">AWS Reference &amp; Search Library</h3>
            </div>
            <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
              {loadingTopics ? 'Searching...' : `${topics.length} guides`}
            </span>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto pr-1 max-h-[650px]">
            {topics.length === 0 ? (
              <div className="cp-subcard rounded-xl p-5 text-center text-xs text-zinc-400">
                <p>No local guide matched &ldquo;{searchQuery}&rdquo;.</p>
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      if (llmStatus.enabled) {
                        handleAskDoubt(searchQuery.trim());
                      } else {
                        setPrompt(searchQuery.trim());
                        setChatError(
                          'Configure an LLM API key in .env to ask custom AWS doubts directly to the chatbot.'
                        );
                      }
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#FF9900] px-3 py-1.5 text-xs font-bold text-[#252F3E] transition hover:bg-[#ffad33]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Ask AWS Chatbot about &ldquo;{searchQuery.trim()}&rdquo;</span>
                  </button>
                )}
              </div>
            ) : (
              topics.map((topic) => {
                const isExpanded = expandedTopicId === topic.id;
                return (
                  <div
                    key={topic.id}
                    className={`cp-subcard rounded-xl p-3.5 transition ${
                      isExpanded ? 'border-[#FF9900]/50 bg-[#18181B]' : 'hover:border-zinc-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedTopicId(isExpanded ? null : topic.id)}
                      className="flex w-full items-start justify-between gap-2 text-left"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-[#252F3E] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FF9900]">
                            {topic.serviceTag}
                          </span>
                          <span className="text-[10px] text-zinc-500">{topic.category}</span>
                        </div>
                        <div className="text-xs font-semibold text-zinc-100">{topic.title}</div>
                      </div>
                      {isExpanded ? (
                        <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-[#FF9900]" />
                      ) : (
                        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-zinc-500" />
                      )}
                    </button>

                    <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                      {topic.summary}
                    </p>

                    {isExpanded && (
                      <div className="mt-3 space-y-3 border-t border-zinc-800 pt-3 text-[11px]">
                        <div className="space-y-1.5">
                          <div className="font-semibold uppercase tracking-wider text-zinc-400 text-[10px]">
                            Key Takeaways
                          </div>
                          {topic.keyConcepts.map((concept, idx) => (
                            <div key={idx} className="flex items-start gap-2 text-zinc-300">
                              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#FF9900]" />
                              <span>{concept}</span>
                            </div>
                          ))}
                        </div>

                        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-2 text-emerald-300">
                          <span className="font-semibold text-emerald-400">FinOps Tip: </span>
                          {topic.costOptimizationTip}
                        </div>

                        {topic.cliOrCodeExample && (
                          <div className="rounded-lg border border-zinc-800 bg-[#09090B] p-2.5">
                            <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] text-zinc-500">
                              <Terminal className="h-3 w-3 text-[#FF9900]" />
                              <span>AWS CLI Example</span>
                            </div>
                            <code className="block break-all font-mono text-[10px] text-cyan-300">
                              {topic.cliOrCodeExample}
                            </code>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <a
                            href={topic.docsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-400 hover:underline"
                          >
                            <span>Official AWS Docs</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          <div className="flex flex-wrap gap-1.5">
                            {(topic.sampleDoubts || []).slice(0, 1).map((doubt, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => {
                                  if (llmStatus.enabled) handleAskDoubt(doubt);
                                  else setPrompt(doubt);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#FF9900]/40 bg-[#FF9900]/10 px-2.5 py-1 text-[11px] font-semibold text-[#FF9900] transition hover:bg-[#FF9900]/20"
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>{llmStatus.enabled ? 'Ask LLM Tutor' : 'Load Question'}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Strict AWS-Only LLM Chatbot */}
        <div className="cp-card flex flex-col rounded-2xl p-5 lg:col-span-7 min-h-[600px] max-h-[720px]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#FF9900]/40 bg-[#252F3E] text-[#FF9900]">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-white">AWS-Only LLM Doubts Chatbot</h3>
                  <span className="rounded bg-[#FF9900]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#FF9900]">
                    AWS ONLY
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Powered exclusively by your .env LLM API key · Non-AWS questions are blocked
                </p>
              </div>
            </div>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="cp-subcard inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] text-zinc-400 transition hover:text-zinc-100"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear Chat</span>
              </button>
            )}
          </div>

          {!llmStatus.enabled ? (
            /* Gated Setup State when NO LLM API Key is present in .env */
            <div className="flex flex-1 flex-col justify-between gap-4">
              <div className="cp-subcard rounded-2xl border-amber-500/30 bg-amber-500/5 p-5">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-300">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold text-amber-200">
                      LLM API Key Required in Environment (.env)
                    </h4>
                    <p className="text-xs leading-relaxed text-zinc-300">
                      By design, the <strong>CloudPulse AWS Learning Center Chatbot</strong> answers doubts{' '}
                      <strong>only through a live LLM</strong> when an API key is configured in your environment{' '}
                      (<code className="font-mono text-[#FF9900]">OPENAI_API_KEY</code>,{' '}
                      <code className="font-mono text-[#FF9900]">ANTHROPIC_API_KEY</code>,{' '}
                      <code className="font-mono text-[#FF9900]">GEMINI_API_KEY</code>, or{' '}
                      <code className="font-mono text-[#FF9900]">LLM_API_KEY</code>). Built-in Knowledge Library search on the left works offline right now.
                    </p>
                  </div>
                </div>

                <div className="mt-4 rounded-xl border border-zinc-800 bg-[#09090B] p-3">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-zinc-400">
                    <span className="font-mono">Root .env Configuration</span>
                    <button
                      type="button"
                      onClick={handleCopySnippet}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-0.5 text-[10px] text-zinc-200 hover:border-[#FF9900]/50"
                    >
                      {copiedSnippet ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-emerald-300">
                    <code>{ENV_SNIPPET}</code>
                  </pre>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                  <span>
                    Save <code className="font-mono text-zinc-200">.env</code> in your project root, then click{' '}
                    <strong className="text-zinc-200">Re-check .env Key</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={handleRecheckEnv}
                    disabled={checkingEnv}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF9900] px-3 py-1.5 text-xs font-bold text-[#252F3E] transition hover:bg-[#ffad33] disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${checkingEnv ? 'animate-spin' : ''}`} />
                    <span>{checkingEnv ? 'Checking .env...' : 'Re-check .env Key'}</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Example AWS Doubts (Unlocked Once LLM Key Is Added)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STARTER_DOUBTS.map((q) => (
                    <span
                      key={q}
                      className="cp-subcard rounded-lg px-2.5 py-1 text-[11px] text-zinc-500"
                    >
                      {q}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* Live AWS-Only Multi-Turn Chatbot State */
            <>
              <div className="mb-3 flex flex-wrap gap-1.5">
                {STARTER_DOUBTS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={asking}
                    onClick={() => handleAskDoubt(chip)}
                    className="cp-subcard rounded-lg px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-[#FF9900]/50 hover:text-[#FF9900] disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              <div className="cp-subcard mb-3 flex-1 space-y-3 overflow-y-auto rounded-xl p-3.5">
                {messages.length === 0 ? (
                  <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center text-zinc-500">
                    <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl border border-[#FF9900]/30 bg-[#252F3E] text-[#FF9900]">
                      <GraduationCap className="h-5 w-5" />
                    </div>
                    <p className="text-xs font-medium text-zinc-300">
                      Ask any AWS doubt — Services, Architecture, IAM, CLI, or FinOps Billing
                    </p>
                    <p className="mt-1 max-w-md text-[11px] text-zinc-500">
                      Strict AWS-only tutor running on <span className="font-mono text-[#FF9900]">{llmStatus.provider}</span> ({llmStatus.model}).
                    </p>
                  </div>
                ) : (
                  messages.map((m, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl px-3.5 py-2.5 ${
                        m.role === 'user'
                          ? 'ml-10 border border-[#FF9900]/30 bg-[#FF9900]/10 text-xs text-zinc-100'
                          : m.refused
                            ? 'mr-6 border border-amber-500/35 bg-amber-500/10'
                            : m.isError
                              ? 'mr-6 border border-rose-500/35 bg-rose-500/10 text-xs text-rose-300'
                              : 'mr-6 border border-zinc-800 bg-[#09090B]/95'
                      }`}
                    >
                      {m.refused && (
                        <div className="mb-1.5 inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                          <ShieldAlert className="h-3 w-3" />
                          <span>AWS-Only Guardrail</span>
                        </div>
                      )}

                      {m.role === 'user' || m.isError ? (
                        <div className="whitespace-pre-line leading-relaxed">{m.content}</div>
                      ) : (
                        <FormattedAnswer text={m.content} />
                      )}

                      {m.source && m.role === 'assistant' && !m.isError && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-1.5">
                          <span className="font-mono text-[10px] text-zinc-500">via {m.source}</span>
                          {m.relatedTopicIds?.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {m.relatedTopicIds
                                .filter((id) => topicsById[id])
                                .map((id) => (
                                  <button
                                    key={id}
                                    type="button"
                                    onClick={() => setExpandedTopicId(id)}
                                    className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-[#FF9900] hover:border-[#FF9900]/50"
                                  >
                                    Guide: {topicsById[id].serviceTag}
                                  </button>
                                ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
                {asking && (
                  <div className="mr-6 flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#09090B]/90 px-3.5 py-2.5 text-xs text-zinc-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF9900]" />
                    <span>Consulting AWS Tutor ({llmStatus.provider}:{llmStatus.model})...</span>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>
            </>
          )}

          {chatError && (
            <div className="mb-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-300">
              {chatError}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAskDoubt();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={prompt}
              disabled={!llmStatus.enabled || asking}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                llmStatus.enabled
                  ? 'Ask an AWS doubt (e.g., How do VPC endpoints cut NAT Gateway bills?)...'
                  : 'Add OPENAI_API_KEY, ANTHROPIC_API_KEY, or GEMINI_API_KEY in .env to unlock chatbot...'
              }
              className="cp-subcard flex-1 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-[#FF9900] disabled:cursor-not-allowed disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!llmStatus.enabled || asking || !prompt.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF9900] px-4 py-2.5 text-xs font-bold text-[#252F3E] transition hover:bg-[#ffad33] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {asking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : !llmStatus.enabled ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{llmStatus.enabled ? 'Ask AWS Tutor' : 'Locked'}</span>
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
