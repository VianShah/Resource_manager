import React, { useEffect } from 'react';
import { AlertTriangle, Play, Square, RotateCw, X, ArrowRight, Loader2 } from 'lucide-react';
import { StatusBadge } from './ResourceTable.jsx';

const ACTION_CONFIG = {
  start: {
    title: 'Start EC2 Instance',
    verb: 'Start',
    targetState: 'running',
    transitionalState: 'pending',
    icon: Play,
    accent: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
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
    accent: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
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
    accent: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    button: 'bg-amber-600 hover:bg-amber-500 text-white',
    warning:
      'Rebooting performs an OS-level restart while keeping the instance on the same physical host, retaining its private/public IP addresses and ephemeral volumes.',
  },
};

export default function ActionModal({ modalState, submitting, onClose, onConfirm }) {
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl border ${cfg.accent}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">{cfg.title}</h3>
              <p className="text-xs text-slate-400">Confirm infrastructure lifecycle action</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Instance Name</span>
            <span className="font-semibold text-white">{resource.name}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Instance ID</span>
            <span className="font-mono text-slate-200">{resource.id}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Region / Type</span>
            <span className="font-mono text-slate-300">
              {resource.region} · {resource.type}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-800 pt-3">
            <span className="text-slate-400">State Transition</span>
            <div className="flex items-center gap-1.5">
              <StatusBadge status={resource.status} />
              <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
              <StatusBadge status={cfg.transitionalState} />
              <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
              <StatusBadge status={cfg.targetState} />
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200/90">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <p>{cfg.warning}</p>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => onConfirm(resource, action)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm transition disabled:opacity-50 ${cfg.button}`}
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Confirm {cfg.verb}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
