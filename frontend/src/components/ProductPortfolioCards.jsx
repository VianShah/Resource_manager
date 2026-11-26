import React from 'react';
import { PhoneCall, Landmark, Mic, Layers, CheckCircle2, RotateCcw } from 'lucide-react';

export const PRODUCT_ORDER = ['LeadX', 'Voiz', 'Kollect', 'Extras'];

export const PRODUCT_THEME = {
  LeadX: {
    id: 'LeadX',
    label: 'LEADX',
    subtitle: 'Automated calling & lead ingestion',
    icon: PhoneCall,
    hex: '#6366F1',
    pill: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
    ring: 'border-indigo-500/70 bg-indigo-500/[0.08] shadow-[0_0_24px_rgba(99,102,241,0.16)]',
    bar: 'bg-indigo-500',
    iconBox: 'border-indigo-500/35 bg-indigo-500/15 text-indigo-300',
  },
  Voiz: {
    id: 'Voiz',
    label: 'VOIZ',
    subtitle: 'Conversational & voice AI infra',
    icon: Mic,
    hex: '#8B5CF6',
    pill: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
    ring: 'border-violet-500/70 bg-violet-500/[0.08] shadow-[0_0_24px_rgba(139,92,246,0.16)]',
    bar: 'bg-violet-500',
    iconBox: 'border-violet-500/35 bg-violet-500/15 text-violet-300',
  },
  Kollect: {
    id: 'Kollect',
    label: 'KOLLECT',
    subtitle: 'Collections & recovery suite',
    icon: Landmark,
    hex: '#06B6D4',
    pill: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
    ring: 'border-cyan-500/70 bg-cyan-500/[0.08] shadow-[0_0_24px_rgba(6,182,212,0.16)]',
    bar: 'bg-cyan-500',
    iconBox: 'border-cyan-500/35 bg-cyan-500/15 text-cyan-300',
  },
  Extras: {
    id: 'Extras',
    label: 'EXTRAS',
    subtitle: 'Shared infra, staging & untagged',
    icon: Layers,
    hex: '#FF9900',
    pill: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    ring: 'border-[#FF9900]/80 bg-[#FF9900]/[0.08] shadow-[0_0_24px_rgba(255,153,0,0.16)]',
    bar: 'bg-[#FF9900]',
    iconBox: 'border-[#FF9900]/35 bg-[#FF9900]/15 text-[#FF9900]',
  },
};

export function ProductBadge({ product = 'Extras', size = 'sm' }) {
  const theme = PRODUCT_THEME[product] || PRODUCT_THEME.Extras;
  const Icon = theme.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border font-mono font-semibold ${theme.pill} ${
        size === 'xs' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      <Icon className="h-3 w-3 shrink-0" />
      <span>{theme.label || theme.id}</span>
    </span>
  );
}

function formatUsd(val) {
  return `$${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function ProductPortfolioCards({
  productSummary,
  selectedProduct = 'all',
  onSelectProduct,
}) {
  const products = productSummary?.products || [];
  if (products.length === 0) return null;

  const productMap = new Map(products.map((p) => [p.id, p]));
  const orderedProducts = PRODUCT_ORDER.map((id) => productMap.get(id)).filter(Boolean);
  for (const p of products) {
    if (!PRODUCT_ORDER.includes(p.id)) orderedProducts.push(p);
  }

  return (
    <section id="product-portfolio" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Predixion AI Product Cost Centers
          </h2>
          <span className="text-[11px] text-zinc-500">
            Click a card to filter dashboard
          </span>
        </div>

        {selectedProduct !== 'all' && (
          <button
            type="button"
            onClick={() => onSelectProduct('all')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF9900]/40 bg-[#FF9900]/10 px-2.5 py-1 text-xs font-semibold text-[#FF9900] transition hover:bg-[#FF9900]/20"
          >
            <RotateCcw className="h-3 w-3" />
            <span>
              Showing: {PRODUCT_THEME[selectedProduct]?.label || selectedProduct} · Reset to All Products
            </span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {orderedProducts.map((prod) => {
          const theme = PRODUCT_THEME[prod.id] || PRODUCT_THEME.Extras;
          const Icon = theme.icon;
          const isSelected = selectedProduct === prod.id;
          const isDimmed = selectedProduct !== 'all' && !isSelected;
          const svcEntries = Object.entries(prod.serviceCounts || {});

          return (
            <button
              key={prod.id}
              type="button"
              onClick={() => onSelectProduct(isSelected ? 'all' : prod.id)}
              className={`cp-card group flex flex-col justify-between rounded-2xl p-4 text-left transition ${
                isSelected
                  ? theme.ring
                  : isDimmed
                    ? 'opacity-55 hover:opacity-90 hover:border-zinc-600'
                    : 'hover:border-zinc-600'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className={`flex h-9 w-9 items-center justify-center rounded-xl border ${theme.iconBox}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold tracking-wide text-white">
                          {theme.label || prod.name}
                        </span>
                        {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                      </div>
                      <p className="text-[11px] text-zinc-400">{theme.subtitle}</p>
                    </div>
                  </div>
                  <span className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${theme.pill}`}>
                    {prod.sharePercent}% org
                  </span>
                </div>

                {/* MTD Spend & Projected Run-Rate */}
                <div className="mt-3.5 flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      MTD Spend
                    </div>
                    <div className="font-mono text-xl font-bold tracking-tight text-white tabular-nums">
                      {formatUsd(prod.mtdSpend)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Run-Rate
                    </div>
                    <div className="font-mono text-xs font-semibold text-[#FF9900] tabular-nums">
                      {formatUsd(prod.projectedMonthlyUsd)}/mo
                    </div>
                  </div>
                </div>

                {/* Proportion Bar */}
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className={`h-full rounded-full transition-all ${theme.bar}`}
                    style={{ width: `${Math.min(100, Math.max(4, prod.sharePercent))}%` }}
                  />
                </div>
              </div>

              {/* Service Counts & Live Running Instance Indicator */}
              <div className="mt-3 space-y-2 border-t border-zinc-800/80 pt-2.5">
                <div className="flex flex-wrap gap-1">
                  {svcEntries.length === 0 ? (
                    <span className="font-mono text-[10px] text-zinc-500">No resources in active regions</span>
                  ) : (
                    <>
                      {svcEntries.slice(0, 5).map(([svcName, count]) => (
                        <span
                          key={svcName}
                          className="rounded border border-zinc-800 bg-[#09090B] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300"
                        >
                          {svcName} ({count})
                        </span>
                      ))}
                      {svcEntries.length > 5 && (
                        <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                          +{svcEntries.length - 5} more
                        </span>
                      )}
                    </>
                  )}
                </div>

                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-emerald-400 tabular-nums">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
                    <span>{prod.runningCount} running</span>
                  </span>
                  <span className="text-zinc-500 tabular-nums">
                    {prod.totalResources} total · est ${Number(prod.estimatedMonthlyRunRate || 0).toFixed(0)}/mo
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
