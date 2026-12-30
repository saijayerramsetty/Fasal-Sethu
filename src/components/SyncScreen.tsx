import React from 'react';
import {
  CheckCircle2,
  Clock,
  Paperclip,
  RefreshCw,
  Trash2,
  X,
  AlertTriangle,
  WifiOff,
  Smartphone,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OutboxItem } from '../lib/offlineDb.ts';
import { SyncBadge } from './SyncBadge.tsx';
import { formatSyncClock } from './OfflineBanner.tsx';

interface SyncScreenProps {
  open: boolean;
  onClose: () => void;
  items: OutboxItem[];
  isOnline: boolean;
  isSyncing: boolean;
  authExpired: boolean;
  lastSuccessfulSyncAt?: string | null;
  onSyncNow: () => void;
  onRetryItem: (id: string) => void;
  onRetryAllFailed: () => void;
  onDiscardItem: (id: string) => void;
  onRelogin?: () => void;
}

export const SyncScreen: React.FC<SyncScreenProps> = ({
  open,
  onClose,
  items,
  isOnline,
  isSyncing,
  authExpired,
  lastSuccessfulSyncAt,
  onSyncNow,
  onRetryItem,
  onRetryAllFailed,
  onDiscardItem,
  onRelogin,
}) => {
  const { t } = useTranslation();
  if (!open) return null;

  const queued = items.filter((i) => i.status === 'pending' || i.status === 'sending');
  const pendingConfirm = items.filter((i) => i.status === 'pending_confirmation');
  const failed = items.filter((i) => i.status === 'failed');
  const rejected = items.filter((i) => i.status === 'rejected');
  const synced = items.filter((i) => i.status === 'synced').slice(0, 20);

  const renderItem = (item: OutboxItem) => {
    const label = t(`offline.actionLabels.${item.actionType}`, { defaultValue: item.actionType });
    const attTotal = item.attachments?.length || 0;
    const attDone = item.attachments?.filter((a) => a.status === 'uploaded').length || 0;
    const deviceStr = formatSyncClock(item.createdAt);
    const serverStr = formatSyncClock(item.serverTimestamp);

    return (
      <div
        key={item.id}
        className="rounded-xl border border-stone-200 bg-white p-3.5 space-y-2 shadow-xs"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-semibold text-sm text-[#1A1A18]">{label}</div>
            {item.labelKey && (
              <div className="text-xs text-stone-600 mt-0.5 break-words">
                {t(item.labelKey, item.labelParams || {})}
              </div>
            )}
          </div>
          <SyncBadge
            status={item.status}
            compact
            onRetry={item.status === 'failed' ? () => onRetryItem(item.id) : undefined}
          />
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-stone-500">
          <span>{t('offline.deviceTime', { time: deviceStr || item.createdAt })}</span>
          {serverStr && <span>{t('offline.serverTime', { time: serverStr })}</span>}
          {item.retryCount > 0 && <span>{t('offline.retriesLabel', { count: item.retryCount })}</span>}
          {attTotal > 0 && (
            <span className="inline-flex items-center gap-1">
              <Paperclip className="w-3 h-3" />
              {t('offline.attachmentsLabel', { done: attDone, total: attTotal })}
            </span>
          )}
        </div>

        {/* Attachment progress bars */}
        {attTotal > 0 && (
          <div className="space-y-1.5 pt-1">
            {item.attachments!.map((att) => (
              <div key={att.id} className="text-[11px] space-y-0.5">
                <div className="flex justify-between text-stone-600">
                  <span className="truncate max-w-[70%]">{att.fileName}</span>
                  <span className="capitalize">{att.status} ({att.progress}%)</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-stone-100 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      att.status === 'uploaded'
                        ? 'bg-emerald-600'
                        : att.status === 'failed'
                          ? 'bg-red-500'
                          : 'bg-blue-600'
                    }`}
                    style={{ width: `${att.progress}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {(item.serverNote || item.lastError) && (
          <div
            className={`text-xs rounded-lg px-2.5 py-1.5 ${
              item.status === 'rejected'
                ? 'bg-rose-50 text-rose-800 border border-rose-200'
                : 'bg-red-50 text-red-800 border border-red-200'
            }`}
          >
            {item.serverNote || item.lastError}
          </div>
        )}

        {(item.status === 'failed' || item.status === 'rejected' || item.status === 'pending' || item.status === 'pending_confirmation') && (
          <div className="flex items-center justify-end gap-2 pt-1">
            {item.status === 'failed' && (
              <button
                type="button"
                onClick={() => onRetryItem(item.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1B5E3A] text-white text-xs font-semibold hover:bg-[#14472c]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t('offline.retry')}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDiscardItem(item.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 text-stone-600 text-xs font-medium hover:bg-stone-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t('offline.discard')}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4">
      <div className="bg-[#F7F6F2] rounded-2xl border border-stone-200 shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="bg-white border-b border-stone-200 px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-[#1A1A18] truncate">
              {t('offline.syncScreenTitle')}
            </h2>
            <p className="text-xs text-stone-500 flex items-center gap-1.5 mt-0.5">
              <Clock className="w-3.5 h-3.5" />
              {lastSuccessfulSyncAt
                ? t('offline.lastSyncAt', { time: formatSyncClock(lastSuccessfulSyncAt) })
                : t('offline.lastSyncNever')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-5 flex-1">
          {/* Action bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-stone-200 p-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              {isOnline ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <WifiOff className="w-4 h-4 text-amber-600" />
              )}
              <span>{isOnline ? t('offline.online') : t('offline.offline')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {authExpired && onRelogin && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRelogin();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800"
                >
                  {t('offline.reloginToSync')}
                </button>
              )}
              {failed.length > 0 && (
                <button
                  type="button"
                  onClick={onRetryAllFailed}
                  className="px-3 py-1.5 rounded-lg border border-red-300 bg-red-50 text-red-800 text-xs font-semibold hover:bg-red-100"
                >
                  {t('offline.retryAll')}
                </button>
              )}
              <button
                type="button"
                disabled={!isOnline || isSyncing}
                onClick={onSyncNow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B5E3A] text-white text-xs font-semibold hover:bg-[#14472c] disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing ? t('offline.syncing') : t('offline.syncNow')}
              </button>
            </div>
          </div>

          {authExpired && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 flex items-start gap-2 text-xs text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t('offline.sessionExpiredSync')}</span>
            </div>
          )}

          {items.length === 0 ? (
            <div className="rounded-xl bg-white border border-stone-200 p-8 text-center text-sm text-stone-600">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
              <p>{t('offline.noQueuedItems')}</p>
            </div>
          ) : (
            <>
              {pendingConfirm.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-amber-800">
                    {t('offline.pendingConfirmSection')} ({pendingConfirm.length})
                  </h3>
                  <div className="space-y-2">{pendingConfirm.map(renderItem)}</div>
                </section>
              )}

              {queued.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-blue-800">
                    {t('offline.queuedSection')} ({queued.length})
                  </h3>
                  <div className="space-y-2">{queued.map(renderItem)}</div>
                </section>
              )}

              {failed.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-red-800">
                    {t('offline.failedSection')} ({failed.length})
                  </h3>
                  <div className="space-y-2">{failed.map(renderItem)}</div>
                </section>
              )}

              {rejected.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-rose-800">
                    {t('offline.rejectedSection')} ({rejected.length})
                  </h3>
                  <div className="space-y-2">{rejected.map(renderItem)}</div>
                </section>
              )}

              {synced.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                    {t('offline.syncedSection')} ({synced.length})
                  </h3>
                  <div className="space-y-2">{synced.map(renderItem)}</div>
                </section>
              )}
            </>
          )}

          {/* Honest notes about SMS backup & iOS Safari */}
          <div className="rounded-xl bg-white border border-stone-200 p-3 space-y-1.5 text-xs text-stone-600">
            <div className="flex items-start gap-2">
              <Smartphone className="w-4 h-4 shrink-0 text-[#1B5E3A] mt-0.5" />
              <div className="space-y-1">
                <p>{t('offline.smsBackupNote')}</p>
                <p className="text-stone-500">{t('offline.iosLimitationNote')}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
