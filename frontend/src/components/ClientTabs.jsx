import React from 'react';

/** One row of tabs on the Clients page: every client together, then each client on its own. */
export default function ClientTabs({ page, tenants, onNavigate }) {
  const tabs = [{ id: 'clients', name: 'All clients' }, ...tenants.map((t) => ({ id: `client/${t.id}`, name: t.name }))];
  return (
    <nav aria-label="Clients" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-[var(--cp-border)]">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onNavigate(t.id)}
          aria-current={page === t.id ? 'page' : undefined}
          className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-xs font-medium transition ${
            page === t.id ? 'border-[#0B9E84] text-[#022440]' : 'border-transparent text-zinc-400 hover:text-zinc-100'
          }`}
        >
          {t.name}
        </button>
      ))}
    </nav>
  );
}
