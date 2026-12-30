import React, { useCallback, useEffect, useState } from 'react';
import { Bell, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getSavedLanguage, persistLanguage } from './i18n/index.ts';
import { apiFetch } from './lib/api.ts';
import { flushNegotiationQueue } from './lib/negotiationQueue.ts';
import { flushDisputeQueue } from './lib/disputeQueue.ts';
import { getLocalized } from './shared/constants.ts';
import type {
  AppNotification,
  LangCode,
  NotificationRelatedType,
  PublicUser,
  WorkspacePayload,
} from './shared/types.ts';
import { LanguageToggle } from './components/LanguageToggle.tsx';
import { NotificationDrawer } from './components/NotificationDrawer.tsx';
import { NotificationDetailModal } from './components/NotificationDetailModal.tsx';
import { NotificationToast } from './components/NotificationToast.tsx';
import { TrustScoreBadge } from './components/TrustScoreBadge.tsx';
import { LandingPage, type PublicSummary } from './pages/LandingPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { BuyerDashboard } from './dashboards/BuyerDashboard.tsx';
import { FpoDashboard } from './dashboards/FpoDashboard.tsx';
import { FarmerDashboard } from './dashboards/FarmerDashboard.tsx';
import { AdminDashboard } from './dashboards/AdminDashboard.tsx';

export interface DeepLinkTarget {
  type: NotificationRelatedType;
  id: string;
  nonce: number;
}

export default function App() {
  const { t, i18n } = useTranslation();
  const [lang, setLang] = useState<LangCode>(getSavedLanguage());
  const [summary, setSummary] = useState<PublicSummary | null>(null);
  const [view, setView] = useState<'landing' | 'auth' | 'dashboard'>('landing');
  // Session token held in React memory (never persisted in localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [toastNotif, setToastNotif] = useState<AppNotification | null>(null);
  const [detailNotif, setDetailNotif] = useState<{
    id: string;
    initial?: AppNotification | null;
  } | null>(null);
  const [deepLinkTarget, setDeepLinkTarget] = useState<DeepLinkTarget | null>(null);

  // Sync <html lang={lang}> for Indic script rendering and native date pickers
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const loadSummary = useCallback(async () => {
    try {
      const data = await apiFetch<PublicSummary>('/api/public/summary');
      setSummary(data);
    } catch {
      // leave fallback UI stats visible
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const loadWorkspace = useCallback(async (authToken: string, silent = false) => {
    if (!silent) setLoadingWorkspace(true);
    try {
      const data = await apiFetch<WorkspacePayload>('/api/workspace', {}, authToken);
      setWorkspace(data);
      if (!silent) setView('dashboard');
    } catch {
      if (!silent) {
        setToken(null);
        setWorkspace(null);
        setView('auth');
      }
    } finally {
      if (!silent) setLoadingWorkspace(false);
    }
  }, []);

  // Real-time SSE updates (Bearer header auth) + 15s polling fallback + offline queue auto-flush
  useEffect(() => {
    if (!token) return;
    let active = true;
    const controller = new AbortController();

    const silentRefresh = () => {
      if (active) void loadWorkspace(token, true);
    };

    const flushAndRefresh = () => {
      if (!active) return;
      void flushNegotiationQueue(token, silentRefresh);
      void flushDisputeQueue(token, () => {
        silentRefresh();
      });
    };

    // Start SSE stream via fetch so Authorization header is never exposed in URLs
    const startSse = async () => {
      while (active) {
        try {
          const res = await fetch('/api/events', {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          });
          if (!res.ok || !res.body) break;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (active) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

            let sepIdx = buffer.indexOf('\n\n');
            while (sepIdx !== -1) {
              const frame = buffer.slice(0, sepIdx);
              buffer = buffer.slice(sepIdx + 2);
              sepIdx = buffer.indexOf('\n\n');

              if (!frame.trim() || frame.startsWith(':')) continue;
              let eventName = 'message';
              const dataLines: string[] = [];
              for (const line of frame.split('\n')) {
                if (line.startsWith('event:')) {
                  eventName = line.slice(6).trim();
                } else if (line.startsWith('data:')) {
                  dataLines.push(line.slice(5).trim());
                }
              }
              const rawData = dataLines.join('\n');
              if (eventName === 'notification:new' && rawData) {
                try {
                  const payload = JSON.parse(rawData) as { notification?: AppNotification };
                  if (payload.notification && active) {
                    setToastNotif(payload.notification);
                  }
                } catch {
                  // Ignore malformed SSE payload
                }
                silentRefresh();
              } else if (
                eventName === 'negotiation:updated' ||
                eventName === 'dispute:updated'
              ) {
                silentRefresh();
              }
            }

            if (buffer.length > 16_384) {
              buffer = buffer.slice(-2048);
            }
          }
        } catch {
          // Will retry below unless aborted
        }
        if (!active) break;
        await new Promise((r) => setTimeout(r, 3000));
      }
    };
    void startSse();

    // 15s polling fallback ensures consistency even if proxy closes SSE stream
    const pollTimer = window.setInterval(() => {
      silentRefresh();
      flushAndRefresh();
    }, 15_000);

    window.addEventListener('online', flushAndRefresh);
    flushAndRefresh();

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(pollTimer);
      window.removeEventListener('online', flushAndRefresh);
    };
  }, [token, loadWorkspace]);

  async function handleLanguageChange(nextLang: LangCode) {
    setLang(nextLang);
    persistLanguage(nextLang);
    await i18n.changeLanguage(nextLang);
    if (token) {
      try {
        await apiFetch(
          '/api/auth/language',
          {
            method: 'PATCH',
            body: JSON.stringify({ language: nextLang }),
          },
          token
        );
      } catch {
        // non-blocking preference sync
      }
    }
  }

  async function handleAuthenticated(newToken: string, user: PublicUser) {
    setToken(newToken);
    if (user.preferredLanguage && user.preferredLanguage !== lang) {
      setLang(user.preferredLanguage);
      persistLanguage(user.preferredLanguage);
      await i18n.changeLanguage(user.preferredLanguage);
    }
    await loadWorkspace(newToken);
  }

  async function handleDemoLogin(userId: string) {
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/demo', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      await handleAuthenticated(res.token, res.user);
    } catch {
      setView('auth');
    }
  }

  function handleSignOut() {
    setToken(null);
    setWorkspace(null);
    setNotifOpen(false);
    setToastNotif(null);
    setDetailNotif(null);
    setDeepLinkTarget(null);
    setView('landing');
    void loadSummary();
  }

  async function handleMarkAllRead() {
    if (!token) return;
    await apiFetch('/api/notifications/read-all', { method: 'POST' }, token);
    await loadWorkspace(token, true);
  }

  function handleOpenNotificationDetail(notif: AppNotification) {
    setToastNotif(null);
    setNotifOpen(false);
    setDetailNotif({ id: notif.id, initial: notif });
  }

  function handleNotificationMarkedRead(id: string) {
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            notifications: prev.notifications.map((n) =>
              n.id === id ? { ...n, read: true } : n
            ),
          }
        : prev
    );
  }

  function handleOpenRelated(type: NotificationRelatedType, id: string) {
    setDeepLinkTarget({ type, id, nonce: Date.now() });
  }

  if (view === 'landing') {
    return (
      <LandingPage
        summary={summary}
        lang={lang}
        onLanguageChange={handleLanguageChange}
        onOpenAuth={() => setView('auth')}
        onDemoLogin={handleDemoLogin}
      />
    );
  }

  if (view === 'auth') {
    return (
      <AuthPage
        summary={summary}
        lang={lang}
        onLanguageChange={handleLanguageChange}
        onBack={() => setView('landing')}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const unreadCount = workspace?.notifications.filter((n) => !n.read).length || 0;
  const userTrustEntityType =
    workspace?.user.role === 'fpo'
      ? 'fpo'
      : workspace?.user.role === 'farmer'
      ? 'farmer'
      : workspace?.user.role === 'buyer'
      ? 'buyer'
      : undefined;
  const userTrustEntityId =
    workspace?.user.role === 'fpo'
      ? workspace.user.fpoId
      : workspace?.user.role === 'farmer'
      ? workspace.user.farmerId
      : workspace?.user.id;
  const userTrustRecord =
    workspace && userTrustEntityType && userTrustEntityId
      ? workspace.trustScores.find(
          (r) => r.entityId === userTrustEntityId && r.entityType === userTrustEntityType
        )
      : undefined;

  return (
    <div className="min-h-screen bg-[#F7F6F2] text-[#1B241E] flex flex-col">
      {/* Persistent Top Header with Native Language Switcher visible on every screen */}
      <header className="no-print sticky top-0 z-30 border-b border-[#E2DFD7] bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 h-16">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleSignOut}
              className="font-display text-lg sm:text-xl font-bold text-[#1B5E3A] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('app.name')}
            </button>
            {workspace && (
              <div className="hidden md:flex items-center gap-2 min-w-0">
                <span className="text-xs font-medium text-[#536058] truncate">
                  {getLocalized(workspace.user, 'name', lang)} · {t(`roles.${workspace.user.role}`)}
                </span>
                {userTrustEntityType && userTrustEntityId && (
                  <TrustScoreBadge
                    score={userTrustRecord?.score ?? workspace.user.trustScore}
                    completedContracts={
                      userTrustRecord?.completedContracts ?? workspace.user.completedContracts
                    }
                    entityName={getLocalized(workspace.user, 'name', lang)}
                    entityId={userTrustEntityId}
                    entityType={userTrustEntityType}
                    record={userTrustRecord}
                    events={workspace.trustScoreEvents}
                    lang={lang}
                  />
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle currentLang={lang} onChange={handleLanguageChange} />

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label={t('nav.notifications')}
              className="relative inline-flex items-center justify-center rounded-lg border border-[#E2DFD7] bg-white p-2 text-[#1B241E] hover:bg-[#F7F6F2] min-h-[38px] min-w-[38px] cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 rounded-full bg-[#1B5E3A] px-1.5 text-[10px] font-semibold text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              aria-label={t('nav.signOut')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DFD7] bg-white px-3 py-2 text-xs font-medium text-[#536058] hover:text-[#1B241E] hover:bg-[#F7F6F2] min-h-[38px] whitespace-nowrap cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t('nav.signOut')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {loadingWorkspace && !workspace ? (
          <div className="py-16 text-center text-sm text-[#536058]">{t('auth.loading')}</div>
        ) : workspace && token ? (
          workspace.user.role === 'buyer' ? (
            <BuyerDashboard
              data={workspace}
              token={token}
              lang={lang}
              onLanguageChange={handleLanguageChange}
              onRefresh={() => loadWorkspace(token, true)}
              deepLinkTarget={deepLinkTarget}
            />
          ) : workspace.user.role === 'fpo' ? (
            <FpoDashboard
              data={workspace}
              token={token}
              lang={lang}
              onLanguageChange={handleLanguageChange}
              onRefresh={() => loadWorkspace(token, true)}
              deepLinkTarget={deepLinkTarget}
            />
          ) : workspace.user.role === 'farmer' ? (
            <FarmerDashboard
              data={workspace}
              token={token}
              lang={lang}
              onLanguageChange={handleLanguageChange}
              onRefresh={() => loadWorkspace(token, true)}
              deepLinkTarget={deepLinkTarget}
            />
          ) : (
            <AdminDashboard
              data={workspace}
              token={token}
              lang={lang}
              onRefresh={() => loadWorkspace(token, true)}
            />
          )
        ) : null}
      </main>

      <NotificationDrawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        notifications={workspace?.notifications || []}
        lang={lang}
        onMarkAllRead={handleMarkAllRead}
        onSelectNotification={handleOpenNotificationDetail}
      />

      <NotificationToast
        notification={toastNotif}
        lang={lang}
        onOpen={handleOpenNotificationDetail}
        onDismiss={() => setToastNotif(null)}
      />

      {token && (
        <NotificationDetailModal
          notificationId={detailNotif?.id || null}
          initialNotification={detailNotif?.initial}
          token={token}
          lang={lang}
          onClose={() => setDetailNotif(null)}
          onMarkedRead={handleNotificationMarkedRead}
          onOpenRelated={handleOpenRelated}
        />
      )}
    </div>
  );
}
