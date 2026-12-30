import React, { useMemo, useState } from 'react';
import { Bell, ChevronRight, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  formatDateTime,
  formatNotificationMessage,
  formatNotificationType,
} from '../lib/notificationFormat.ts';
import type { AppNotification, LangCode } from '../shared/types.ts';

export function NotificationDrawer({
  open,
  onClose,
  notifications,
  lang,
  onMarkAllRead,
  onSelectNotification,
}: {
  open: boolean;
  onClose: () => void;
  notifications: AppNotification[];
  lang: LangCode;
  onMarkAllRead: () => void;
  onSelectNotification: (notif: AppNotification) => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const sorted = useMemo(() => {
    return [...notifications]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .filter((n) => (filter === 'unread' ? !n.read : true));
  }, [notifications, filter]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col bg-white shadow-xl border-l border-[#E2DFD7]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2DFD7] px-5 py-4">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#1B5E3A]" />
            <h2 className="text-base font-semibold text-[#1B241E]">{t('nav.notifications')}</h2>
            {unreadCount > 0 && (
              <span className="rounded-full bg-[#1B5E3A] px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                {unreadCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-xs font-medium text-[#1B5E3A] underline cursor-pointer"
              >
                {t('common.markAllRead')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="rounded-lg p-1.5 text-[#536058] hover:bg-[#F3F2EE] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 border-b border-[#E2DFD7] bg-[#F7F6F2]/70 px-5 py-2.5">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
              filter === 'all'
                ? 'bg-[#1B5E3A] text-white'
                : 'bg-white text-[#536058] border border-[#E2DFD7] hover:text-[#1B241E]'
            }`}
          >
            {t('notificationCenter.filterAll')} ({notifications.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('unread')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
              filter === 'unread'
                ? 'bg-[#1B5E3A] text-white'
                : 'bg-white text-[#536058] border border-[#E2DFD7] hover:text-[#1B241E]'
            }`}
          >
            {t('notificationCenter.filterUnread')} ({unreadCount})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#E2DFD7]">
          {sorted.length === 0 ? (
            <p className="p-6 text-sm text-[#536058]">
              {filter === 'unread' ? t('notificationCenter.emptyUnread') : t('common.noData')}
            </p>
          ) : (
            sorted.map((n) => {
              const title = formatNotificationType(n, t);
              const message = formatNotificationMessage(n, t, lang);
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectNotification(n)}
                  className={`flex w-full items-start justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[#F3F2EE]/80 cursor-pointer ${
                    n.read ? 'bg-white' : 'bg-[#E8F1EC]/55 border-l-4 border-l-[#1B5E3A]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-semibold text-[#1B5E3A]">{title}</span>
                      {!n.read && (
                        <span className="rounded bg-[#1B5E3A] px-1.5 py-0.5 text-[9px] font-semibold text-white shrink-0">
                          {t('notificationCenter.unreadBadge')}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-sm text-[#1B241E] line-clamp-2 break-words">{message}</p>
                    <p className="mt-1 text-xs text-[#536058] tabular-nums">
                      {formatDateTime(n.createdAt, lang)}
                    </p>
                  </div>
                  <ChevronRight className="mt-3 h-4 w-4 shrink-0 text-[#536058]" />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
