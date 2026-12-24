import React from 'react';
import { Cloud, GraduationCap, Layers, LayoutDashboard, Package, Server, Users, X } from 'lucide-react';

const inrShort = (n) => {
  if (!Number.isFinite(n)) return null;
  if (n >= 100_000) return `₹${(n / 100_000).toFixed(2)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}k`;
  return `₹${Math.round(n)}`;
};

const COST_PAGES = [
  { id: 'clients', label: 'All clients', icon: Users },
  { id: 'products', label: 'Products', icon: Package },
  { id: 'aws', label: 'AWS & Fleet', icon: Server },
  { id: 'services', label: 'Individual services', icon: Layers },
];

function Item({ active, onClick, icon: Icon, initial, label, badge }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition ${
        active ? 'bg-[#efeff0] font-semibold text-zinc-100' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
      }`}
    >
      {Icon ? (
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-[#0B9E84]/10 text-[9px] font-bold text-[#087A66]" aria-hidden="true">
          {initial}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge && <span className="shrink-0 rounded-md bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">{badge}</span>}
    </button>
  );
}

function Section({ title, children }) {
  return (
    <div className="space-y-0.5">
      <div className="px-2.5 pb-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">{title}</div>
      {children}
    </div>
  );
}

/** Left navigation. `page` is a page id ('overview', 'clients', ... or 'client/<id>'). */
export default function Sidebar({ page, onNavigate, tenants, tenantsNote, open, onClose, account }) {
  const go = (id) => {
    onNavigate(id);
    onClose();
  };
  return (
    <>
      {open && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={onClose} aria-hidden="true" />}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-[var(--cp-border)] bg-white transition-transform lg:visible lg:translate-x-0 ${
          open ? 'visible translate-x-0' : 'invisible -translate-x-full'
        }`}
      >
        <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-[var(--cp-border)] px-4">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#18181b] text-white">
            <Cloud className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-sm font-bold text-zinc-100">CloudPulse</span>
          <button type="button" onClick={onClose} aria-label="Close navigation" className="ml-auto rounded-md p-1 text-zinc-400 hover:bg-zinc-900 lg:hidden">
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Pages" className="flex-1 space-y-5 overflow-y-auto px-2 py-4">
          <Section title="Overview">
            <Item label="Overview" icon={LayoutDashboard} active={page === 'overview'} onClick={() => go('overview')} />
          </Section>
          <Section title="Client pages">
            {tenants.map((t) => (
              <Item
                key={t.id}
                label={t.name}
                initial={t.name.slice(0, 1)}
                badge={inrShort(t.grossInr)}
                active={page === `client/${t.id}`}
                onClick={() => go(`client/${t.id}`)}
              />
            ))}
            {tenantsNote && <p className="px-2.5 py-1 text-[11px] leading-relaxed text-zinc-500">{tenantsNote}</p>}
          </Section>
          <Section title="Costs">
            {COST_PAGES.map((p) => (
              <Item key={p.id} label={p.label} icon={p.icon} active={page === p.id} onClick={() => go(p.id)} />
            ))}
          </Section>
          <Section title="Learn">
            <Item label="AWS Learning" icon={GraduationCap} active={page === 'learning'} onClick={() => go('learning')} />
          </Section>
        </nav>

        <div className="flex shrink-0 items-center gap-2.5 border-t border-[var(--cp-border)] px-4 py-3">
          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--cp-border)] text-[11px] font-bold text-zinc-200">P</span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-zinc-100">Predixion AI</div>
            <div className="truncate text-[11px] text-zinc-500">{account}</div>
          </div>
        </div>
      </aside>
    </>
  );
}
