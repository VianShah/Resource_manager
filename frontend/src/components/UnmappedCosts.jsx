import React from 'react';
import Section from './Section.jsx';

const usd = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What AWS says about the item now. An item with no state is a service charge, not a machine that can be off. */
function stateOf(status) {
  const s = String(status || '').toLowerCase();
  if (!s) return { label: 'Service charge', tone: 'text-zinc-400' };
  if (['running', 'available', 'active'].includes(s)) return { label: 'Running', tone: 'text-[#087A66]' };
  return { label: 'Stopped', tone: 'text-[#D95F4B]' };
}

/** AWS costs that belong to no product, biggest first, with whether each is running. They make up the Extras card. */
export default function UnmappedCosts({ items = [], period }) {
  if (!items.length) return null;
  const total = items.reduce((t, x) => t + x.usd, 0);
  const small = items.filter((x) => x.usd < 0.5);
  const shown = items.filter((x) => x.usd >= 0.5);
  return (
    <Section id="aws-unmapped" title="AWS costs not mapped to a product" summary={`${usd(total)} · ${period}`}>
      <p className="text-xs text-zinc-400">
        These add up to the Extras card. &ldquo;Running&rdquo; means switched on in AWS, not that someone is using it.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-xs">
          <thead className="text-zinc-400">
            <tr className="border-b border-[var(--cp-border)]">
              <th scope="col" className="py-2 pr-3 font-medium">Item</th>
              <th scope="col" className="py-2 pr-3 font-medium">AWS service</th>
              <th scope="col" className="py-2 pr-3 font-medium">State</th>
              <th scope="col" className="py-2 pr-3 font-medium">Charged to</th>
              <th scope="col" className="py-2 text-right font-medium">Cost</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => {
              const state = stateOf(x.status);
              return (
                <tr key={`${x.service}|${x.name}`} className="border-b border-[var(--cp-border)] last:border-0">
                  <td className="py-2 pr-3 font-medium text-zinc-100">{x.name}</td>
                  <td className="py-2 pr-3 text-zinc-300">{x.service}</td>
                  <td className={`py-2 pr-3 font-medium ${state.tone}`}>{state.label}</td>
                  <td className="py-2 pr-3 text-zinc-300">{x.clientName || 'Internal'}</td>
                  <td className="py-2 text-right font-mono tabular-nums text-zinc-100">{usd(x.usd)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {small.length > 0 && (
        <p className="text-xs text-zinc-400">
          Plus {small.length} item{small.length === 1 ? '' : 's'} under $0.50 each, {usd(small.reduce((t, x) => t + x.usd, 0))} in all.
        </p>
      )}
    </Section>
  );
}
