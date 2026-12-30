import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, Bell, CheckCircle2, Clock, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api.ts';
import {
  formatDateTime,
  formatNotificationMessage,
  formatNotificationType,
} from '../lib/notificationFormat.ts';
import type { AppNotification, LangCode, NotificationRelatedType } from '../shared/types.ts';

export function NotificationDetailModal({
  notificationId,
  initialNotification,
  token,
  lang,
  onClose,
  onMarkedRead,
  onOpenRelated,
}: {
  notificationId: string | null;
  initialNotification?: AppNotification | null;
  token: string;
  lang: LangCode;
  onClose: () => void;
  onMarkedRead: (id: string) => void;
  onOpenRelated: (type: NotificationRelatedType, id: string) => void;
}) {
  const { t } = useTranslation();
  const [notification, setNotification] = useState<AppNotification | null>(initialNotification || null);
  const [relatedAvailable, setRelatedAvailable] = useState<boolean>(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!notificationId) return;
    let active = true;
    setLoading(true);
    setNotification(initialNotification || null);
    setRelatedAvailable(false);

    const loadAndMarkRead = async () => {
      try {
        const res = await apiFetch<{ notification: AppNotification; relatedAvailable: boolean }>(
          `/api/notifications/${notificationId}`,
          {},
          token
        );
        if (!active) return;
        setNotification(res.notification);
        setRelatedAvailable(res.relatedAvailable);
        if (!res.notification.read) {
          await apiFetch(`/api/notifications/${notificationId}/read`, { method: 'PATCH' }, token);
          if (active) {
            setNotification((prev) => (prev ? { ...prev, read: true } : prev));
            onMarkedRead(notificationId);
          }
        }
      } catch {
        // Keep initialNotification visible if server fetch fails
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadAndMarkRead();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notificationId, token]);

  if (!notificationId) return null;

  const hasRelatedLink = Boolean(notification?.relatedType && notification?.relatedId);
  const actionLabel = notification?.relatedType
    ? t(`notificationCenter.actions.${notification.relatedType}`, {
        defaultValue: t('notificationCenter.openItem'),
      })
    : t('notificationCenter.openItem');

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[#E2DFD7] bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2DFD7] px-5 py-4">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="h-4 w-4 text-[#1B5E3A] shrink-0" />
            <h2 className="truncate text-base font-semibold text-[#1B241E]">
              {notification ? formatNotificationType(notification, t) : t('notificationCenter.detailTitle')}
            </h2>
          </div>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#536058] hover:bg-[#F3F2EE] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading && !notification ? (
            <p className="text-sm text-[#536058]">{t('auth.loading')}</p>
          ) : notification ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#536058]">
                <span className="rounded-md bg-[#E8F1EC] px-2 py-0.5 font-medium text-[#1B5E3A]">
                  {formatNotificationType(notification, t)}
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="h-3.5 w-3.5" />
                  {formatDateTime(notification.createdAt, lang)}
                </span>
                {notification.read && (
                  <span className="inline-flex items-center gap-1 text-[#166534]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t('notificationCenter.markRead')}
                  </span>
                )}
              </div>

              <div className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                <p className="text-sm leading-relaxed text-[#1B241E] whitespace-pre-wrap break-words">
                  {formatNotificationMessage(notification, t, lang)}
                </p>
              </div>

              {hasRelatedLink && !loading && (
                relatedAvailable ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenRelated(
                        notification.relatedType as NotificationRelatedType,
                        notification.relatedId as string
                      );
                      onClose();
                    }}
                    className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#1B5E3A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#14472B] cursor-pointer"
                  >
                    <span>{actionLabel}</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                ) : (
                  <div className="flex items-start gap-2 rounded-lg border border-[#D4D0C5] bg-[#EFEDE7] p-3 text-xs text-[#536058]">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{t('notificationCenter.itemUnavailable')}</span>
                  </div>
                )
              )}
            </>
          ) : (
            <div className="flex items-start gap-2 text-sm text-[#536058]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{t('notificationCenter.itemUnavailable')}</span>
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-[#E2DFD7] px-5 py-3 bg-[#F7F6F2]/50">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#E2DFD7] bg-white px-4 py-2 text-xs font-medium text-[#1B241E] hover:bg-[#F3F2EE] cursor-pointer"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
