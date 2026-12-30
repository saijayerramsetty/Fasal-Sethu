import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Loader2,
  RefreshCw,
  Wifi,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface OfflineBannerProps {
  isOnline: boolean;
  waitingCount: number;
  failedCount: number;
  rejectedCount: number;
  isSyncing: boolean;
  authExpired: boolean;
  offlineReadOnly?: boolean;
  lastSyncedAt?: string | null;
  onSyncNow?: () => void;
  onOpenSync?: () => void;
  onRelogin?: () => void;
}

export function formatSyncClock(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({
  isOnline,
  waitingCount,
  failedCount,
  rejectedCount,
  isSyncing,
  authExpired,
  offlineReadOnly = false,
  lastSyncedAt,
  onSyncNow,
  onOpenSync,
  onRelogin,
}) => {
  const { t } = useTranslation();
  const hasAttention = !isOnline || waitingCount > 0 || failedCount > 0 || rejectedCount > 0 || authExpired || offlineReadOnly;

  // Keep banner compact and calm when fully online & synced
  const containerClass = !isOnline
    ? 'bg-amber-600 text-white border-amber-700'
    : authExpired || failedCount > 0 || rejectedCount > 0
      ? 'bg-red-700 text-white border-red-800'
      : waitingCount > 0 || isSyncing
        ? 'bg-blue-700 text-white border-blue-800'
        : 'bg-[#EEF5F0] text-[#1B5E3A] border-[#D4E6DA]';

  const clock = formatSyncClock(lastSyncedAt);

  return (
    <div className={`w-full border-b transition-colors ${containerClass}`} role="status" aria-live="polite">
      <div className="max-w-7xl mx-auto px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {!isOnline ? (
            <CloudOff className="w-4 h-4 shrink-0" />
          ) : isSyncing ? (
            <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
          ) : authExpired || failedCount > 0 || rejectedCount > 0 ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : waitingCount > 0 ? (
            <Wifi className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}

          <span className="font-semibold">
            {!isOnline ? t('offline.offline') : isSyncing ? t('offline.syncing') : t('offline.online')}
          </span>

          {authExpired ? (
            <span className="opacity-95">{t('offline.sessionExpiredSync')}</span>
          ) : waitingCount > 0 ? (
            <span className="opacity-95">
              • {t('offline.waitingCount', { count: waitingCount })}
            </span>
          ) : offlineReadOnly ? (
            <span className="opacity-95">• {t('offline.offlineModeReadQueue')}</span>
          ) : hasAttention && failedCount > 0 ? (
            <span className="opacity-95">• {t('offline.badgeFailed')} ({failedCount})</span>
          ) : (
            <span className="opacity-85">
              • {clock ? t('offline.lastUpdated', { time: clock }) : t('offline.allSynced')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {authExpired && onRelogin && (
            <button
              type="button"
              onClick={onRelogin}
              className="px-2.5 py-1 rounded-lg bg-white text-red-800 font-semibold text-xs hover:bg-red-50 transition-colors"
            >
              {t('offline.reloginToSync')}
            </button>
          )}

          {isOnline && !offlineReadOnly && onSyncNow && (waitingCount > 0 || failedCount > 0) && (
            <button
              type="button"
              disabled={isSyncing}
              onClick={onSyncNow}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold text-xs transition-colors ${
                waitingCount > 0 || failedCount > 0
                  ? 'bg-white text-[#1A1A18] hover:bg-stone-100'
                  : 'bg-[#1B5E3A]/10 text-[#1B5E3A] hover:bg-[#1B5E3A]/20'
              } disabled:opacity-60`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? t('offline.syncing') : t('offline.syncNow')}</span>
            </button>
          )}

          {onOpenSync && (
            <button
              type="button"
              onClick={onOpenSync}
              className={`px-2.5 py-1 rounded-lg font-semibold text-xs border transition-colors ${
                !isOnline || authExpired || failedCount > 0 || rejectedCount > 0 || waitingCount > 0
                  ? 'border-white/40 bg-white/15 text-white hover:bg-white/25'
                  : 'border-[#1B5E3A]/25 bg-white text-[#1B5E3A] hover:bg-emerald-50'
              }`}
            >
              {t('offline.syncButton')}
              {waitingCount + failedCount + rejectedCount > 0
                ? ` (${waitingCount + failedCount + rejectedCount})`
                : ''}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
