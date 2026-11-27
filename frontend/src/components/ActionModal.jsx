import React, { useEffect, useState } from 'react';
import { AlertTriangle, Play, Square, RotateCw, X, ArrowRight, Loader2 } from 'lucide-react';
import { StatusBadge } from './ResourceTable.jsx';

const ACTION_CONFIG = {
  start: {
    title: 'Start EC2 Instance',
    verb: 'Start',
    targetState: 'running',
    transitionalState: 'pending',
    icon: Play,
    accent: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
    button: 'bg-emerald-600 hover:bg-emerald-500 text-white',
    warning:
      'Starting this instance will resume compute billing for its instance type and allocate a dynamic public IP if configured on the subnet.',
  },
  stop: {
    title: 'Stop EC2 Instance',
    verb: 'Stop',
    targetState: 'stopped',
    transitionalState: 'stopping',
    icon: Square,
    accent: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
    button: 'bg-rose-600 hover:bg-rose-500 text-white',
    warning:
      'Stopping this instance will interrupt active workloads and erase any data stored on ephemeral instance-store volumes (EBS volumes remain intact).',
  },
  reboot: {
    title: 'Reboot EC2 Instance',
    verb: 'Reboot',
    targetState: 'running',
    transitionalState: 'rebooting',
    icon: RotateCw,
    accent: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
    button: 'bg-[#FF9900] hover:bg-[#ffad33] text-[#252F3E]',
    warning:
      'Rebooting performs an OS-level restart while keeping the instance on the same physical host, retaining its private/public IP addresses and ephemeral volumes.',
  },
};

export default function ActionModal({ modalState, demoMode, submitting, onClose, onConfirm }) {
  const [confirmText, setConfirmText] = useState('');

  useEffect(() => {
    setConfirmText('');
  }, [modalState]);

  useEffect(() => {
    if (!modalState) return;
    function onKeyDown(e) {
      if (e.key === 'Escape' && !submitting) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalState, submitting, onClose]);

  if (!modalState) return null;
  const { resource, action } = modalState;
  const cfg = ACTION_CONFIG[action];
  if (!cfg) return null;

  const Icon = cfg.icon;
  const envVal = String(resource.tags?.Environment || resource.tags?.Env || '').toLowerCase();
  const requiresTypedConfirm =
    !demoMode &&
    (action === 'stop' || action === 'reboot') &&
    (envVal === 'production' || envVal === 'prod');

  const typedMatch =
    !requiresTypedConfirm ||
    confirmText.trim() === resource.id ||
    confirmText.trim() === resource.name;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={() => !submitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={cfg.title}
        className="cp-card w-full max-w-lg rounded-2xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl border ${cfg.accent}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold">{cfg.title}</h3>
              <p className="text-xs text-[var(--cp-muted)]">Confirm infrastructure lifecycle action</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--cp-muted)] transition hover:bg-zinc-800/50 hover:text-[var(--cp-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="cp-subcard mt-5 space-y-3 rounded-xl p-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[var(--cp-muted)]">Instance Name</span>
            <span className="font-semibold">{resource.name}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--cp-muted)]">Instance ID</span>
            <span className="font-mono">{resource.id}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--cp-muted)]">Region / Type</span>
            <span className="font-mono">
              {resource.region} · {resource.type}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-[var(--cp-border)] pt-3">
            <span className="text-[var(--cp-muted)]">State Transition</span>
            <div className="flex items-center gap-1.5">
              <StatusBadge status={resource.status} />
              <ArrowRight className="h-3.5 w-3.5 text-[var(--cp-muted)]" />
              <StatusBadge status={cfg.transitionalState} />
              <ArrowRight className="h-3.5 w-3.5 text-[var(--cp-muted)]" />
              <StatusBadge status={cfg.targetState} />
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#FF9900]/30 bg-[#FF9900]/5 p-3 text-xs">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF9900]" />
          <p>{cfg.warning}</p>
        </div>

        {requiresTypedConfirm && (
          <div className="mt-4 space-y-1.5 text-xs">
            <label className="block font-medium text-rose-400">
              Production Guard: Type <span className="font-mono">{resource.id}</span> or{' '}
              <span className="font-mono">{resource.name}</span> to confirm
            </label>
            <input
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={resource.id}
              className="cp-subcard w-full rounded-lg px-3 py-2 font-mono text-xs outline-none focus:border-rose-500"
            />
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="cp-subcard rounded-xl px-4 py-2 text-xs font-medium transition hover:border-zinc-500 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting || !typedMatch}
            onClick={() => onConfirm(resource, action)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-40 ${cfg.button}`}
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Confirm {cfg.verb}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
