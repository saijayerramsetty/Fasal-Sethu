import React, { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  formatDateTime,
  formatNotificationMessage,
  formatNotificationType,
} from '../lib/notificationFormat.ts';
import type { AppNotification, LangCode } from '../shared/types.ts';

const TOAST_DURATION_MS = 7000;

export function NotificationToast({
  notification,
  lang,
  onOpen,
  onDismiss,
}: {
  notification: AppNotification | null;
  lang: LangCode;
  onOpen: (notif: AppNotification) => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!notification || paused) return;
    const timer = window.setTimeout(onDismiss, TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [notification, paused, onDismiss]);

  if (!notification) return null;

  const title = formatNotificationType(notification, t);
  const body = formatNotificationMessage(notification, t, lang);

  return (
    <div
      className="fixed bottom-4 right-4 left-4 sm:left-auto z-[60] max-w-sm rounded-xl border border-[#1B5E3A]/30 bg-white shadow-xl"
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setPaused(false)}
    >
      <div className="flex items-start gap-2.5 p-3.5">
        <button
          type="button"
          onClick={() => onOpen(notification)}
          className="flex flex-1 items-start gap-2.5 text-left min-w-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1B5E3A] rounded-lg"
        >
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E8F1EC] text-[#1B5E3A]">
            <Bell className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-[#1B5E3A]">{title}</p>
            <p className="mt-0.5 line-clamp-2 text-xs text-[#1B241E] leading-snug">{body}</p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="text-[10px] text-[#536058] tabular-nums">
                {formatDateTime(notification.createdAt, lang)}
              </span>
              <span className="text-[10px] font-medium text-[#1B5E3A] underline shrink-0">
                {t('notificationCenter.viewFull')}
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          aria-label={t('notificationCenter.closeToast')}
          onClick={onDismiss}
          className="rounded-lg p-1 text-[#536058] hover:bg-[#F3F2EE] hover:text-[#1B241E] shrink-0 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
