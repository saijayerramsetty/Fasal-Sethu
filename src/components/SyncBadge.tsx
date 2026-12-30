import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OutboxStatus } from '../lib/offlineDb.ts';

interface SyncBadgeProps {
  status: OutboxStatus;
  onRetry?: () => void;
  compact?: boolean;
  className?: string;
}

export const SyncBadge: React.FC<SyncBadgeProps> = ({
  status,
  onRetry,
  compact = false,
  className = '',
}) => {
  const { t } = useTranslation();

  const styles: Record<OutboxStatus, { bg: string; text: string; border: string; icon: React.ReactNode; label: string }> = {
    pending: {
      bg: 'bg-amber-50',
      text: 'text-amber-800',
      border: 'border-amber-200',
      icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
      label: t('offline.badgeSaved'),
    },
    sending: {
      bg: 'bg-blue-50',
      text: 'text-blue-800',
      border: 'border-blue-200',
      icon: <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />,
      label: t('offline.badgeSending'),
    },
    pending_confirmation: {
      bg: 'bg-amber-50',
      text: 'text-amber-900',
      border: 'border-amber-300',
      icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
      label: t('offline.badgePendingConfirm'),
    },
    synced: {
      bg: 'bg-emerald-50',
      text: 'text-emerald-800',
      border: 'border-emerald-200',
      icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
      label: t('offline.badgeSynced'),
    },
    failed: {
      bg: 'bg-red-50',
      text: 'text-red-800',
      border: 'border-red-300',
      icon: <AlertCircle className="w-3.5 h-3.5 shrink-0" />,
      label: t('offline.badgeFailed'),
    },
    rejected: {
      bg: 'bg-rose-50',
      text: 'text-rose-900',
      border: 'border-rose-300',
      icon: <XCircle className="w-3.5 h-3.5 shrink-0" />,
      label: t('offline.badgeRejected'),
    },
  };

  const cfg = styles[status];
  const baseClass = `inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap ${
    compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
  } ${cfg.bg} ${cfg.text} ${cfg.border} ${className}`;

  if (status === 'failed' && onRetry) {
    return (
      <button
        type="button"
        onClick={onRetry}
        className={`${baseClass} hover:bg-red-100 cursor-pointer transition-colors`}
      >
        {cfg.icon}
        <span>{cfg.label}</span>
        <RefreshCw className="w-3 h-3 shrink-0" />
      </button>
    );
  }

  return (
    <span className={baseClass}>
      {cfg.icon}
      <span>{cfg.label}</span>
    </span>
  );
};
