import React, { useCallback, useEffect, useState } from 'react';
import { Bell, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getSavedLanguage, persistLanguage } from './i18n/index.ts';
import { apiFetch } from './lib/api.ts';
import { flushNegotiationQueue } from './lib/negotiationQueue.ts';
import { flushDisputeQueue } from './lib/disputeQueue.ts';
import { flushVoiceNoteQueue } from './lib/voiceQueue.ts';
import {
  cacheWorkspaceForUser,
  clearUserLocalData,
  countUnsentOutbox,
  getActiveCachedProfile,
  getCachedWorkspace,
  getMeta,
  runDataRetention,
  type OutboxItem,
} from './lib/offlineDb.ts';
import {
  clearSyncAuthExpired,
  flushOutbox,
  getOutboxItemsForUser,
  hasSyncAuthExpired,
  isSyncRunning,
  removeOutboxItem,
  retryAllFailedOutbox,
  retryOutboxItem,
} from './lib/syncEngine.ts';
import { getLocalized } from './shared/constants.ts';
import type {
  AppNotification,
  LangCode,
  NotificationRelatedType,
  PublicUser,
  WorkspacePayload,
} from './shared/types.ts';
import { LanguageToggle } from './components/LanguageToggle.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { OfflineBanner } from './components/OfflineBanner.tsx';
import { SyncScreen } from './components/SyncScreen.tsx';
import { LogoutConfirmModal } from './components/LogoutConfirmModal.tsx';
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

  // Offline-first PWA & outbox state
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSuccessfulSyncAt, setLastSuccessfulSyncAt] = useState<string | null>(null);
  const [outboxItems, setOutboxItems] = useState<OutboxItem[]>([]);
  const [syncOpen, setSyncOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [authExpired, setAuthExpired] = useState(false);
  const [offlineResumeProfile, setOfflineResumeProfile] = useState<PublicUser | null>(null);
  const [offlineReadOnly, setOfflineReadOnly] = useState(false);
  const [logoutModalCount, setLogoutModalCount] = useState<number | null>(null);

  // Refresh outbox list & sync metadata whenever Dexie changes
  const refreshOutboxState = useCallback(async (uid?: string) => {
    const activeUid = uid || workspace?.user.id || offlineResumeProfile?.id;
    if (activeUid) {
      const items = await getOutboxItemsForUser(activeUid);
      setOutboxItems(items);
    } else {
      setOutboxItems([]);
    }
    setIsSyncing(isSyncRunning());
    setAuthExpired(hasSyncAuthExpired());
    const lastOk = await getMeta('lastSuccessfulSyncAt');
    if (lastOk) setLastSuccessfulSyncAt(lastOk);
  }, [workspace?.user.id, offlineResumeProfile?.id]);

  // Initial data retention + cached profile discovery (for offline reopen without storing tokens)
  useEffect(() => {
    void (async () => {
      await runDataRetention();
      const cachedProf = await getActiveCachedProfile();
      if (cachedProf) {
        setOfflineResumeProfile(cachedProf.profile);
        setLastSyncedAt(cachedProf.lastSyncedAt);
      }
      const lastOk = await getMeta('lastSuccessfulSyncAt');
      if (lastOk) setLastSuccessfulSyncAt(lastOk);
    })();
  }, []);

  // Track online/offline status + custom sync change events
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onSyncChange = () => void refreshOutboxState();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('fasal-setu-sync-change', onSyncChange);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('fasal-setu-sync-change', onSyncChange);
    };
  }, [refreshOutboxState]);

  useEffect(() => {
    void refreshOutboxState();
  }, [workspace?.user.id, refreshOutboxState]);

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

  const loadWorkspace = useCallback(async (authToken: string, silent = false, userIdHint?: string) => {
    if (!silent) setLoadingWorkspace(true);
    // Local-first hydration: show cached snapshot immediately before network finishes
    if (!silent && userIdHint) {
      const cached = await getCachedWorkspace(userIdHint);
      if (cached) {
        setWorkspace(cached.workspace);
        setLastSyncedAt(cached.lastSyncedAt);
        setView('dashboard');
      }
    }
    try {
      const data = await apiFetch<WorkspacePayload>('/api/workspace', {}, authToken);
      setWorkspace(data);
      setOfflineReadOnly(false);
      setOfflineResumeProfile(data.user);
      const syncedAt = await cacheWorkspaceForUser(data);
      setLastSyncedAt(syncedAt);
      setLastSuccessfulSyncAt(syncedAt);
      if (!silent) setView('dashboard');
    } catch {
      if (!silent) {
        // If offline and cached workspace exists, stay in offline mode instead of losing access
        const cached = await getCachedWorkspace(userIdHint);
        if (cached) {
          setWorkspace(cached.workspace);
          setLastSyncedAt(cached.lastSyncedAt);
          setOfflineReadOnly(true);
          setView('dashboard');
        } else {
          setToken(null);
          setWorkspace(null);
          setView('auth');
        }
      }
    } finally {
      if (!silent) setLoadingWorkspace(false);
    }
  }, []);

  // Real-time SSE updates (Bearer header auth) + 45s outbox auto-sync + 15s polling fallback
  useEffect(() => {
    if (!token) return;
    let active = true;
    const controller = new AbortController();
    const uid = workspace?.user.id;

    const silentRefresh = () => {
      if (active) void loadWorkspace(token, true, uid);
    };

    const flushAndRefresh = (force = false) => {
      if (!active) return;
      if (uid) {
        void flushOutbox(token, uid, {
          force,
          onAfterSync: () => {
            silentRefresh();
            void refreshOutboxState(uid);
          },
        }).then(() => {
          void refreshOutboxState(uid);
        });
      }
      void flushNegotiationQueue(token, silentRefresh);
      void flushDisputeQueue(token, () => {
        silentRefresh();
      });
      void flushVoiceNoteQueue(token, () => {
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
                eventName === 'dispute:updated' ||
                eventName === 'voice_note:updated'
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

    // 45s outbox sync interval (meets 30-60s spec) + 15s SSE-fallback refresh when online
    const pollTimer = window.setInterval(() => {
      if (navigator.onLine) silentRefresh();
    }, 15_000);
    const outboxTimer = window.setInterval(() => {
      if (navigator.onLine) flushAndRefresh(false);
    }, 45_000);

    const onOnlineFlush = () => flushAndRefresh(true);
    window.addEventListener('online', onOnlineFlush);
    flushAndRefresh(false);

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(pollTimer);
      window.clearInterval(outboxTimer);
      window.removeEventListener('online', onOnlineFlush);
    };
  }, [token, workspace?.user.id, loadWorkspace, refreshOutboxState]);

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
    clearSyncAuthExpired();
    setAuthExpired(false);
    setOfflineReadOnly(false);
    setToken(newToken);
    setOfflineResumeProfile(user);
    if (user.preferredLanguage && user.preferredLanguage !== lang) {
      setLang(user.preferredLanguage);
      persistLanguage(user.preferredLanguage);
      await i18n.changeLanguage(user.preferredLanguage);
    }
    await loadWorkspace(newToken, false, user.id);
    void flushOutbox(newToken, user.id, {
      force: true,
      onAfterSync: () => {
        void loadWorkspace(newToken, true, user.id);
        void refreshOutboxState(user.id);
      },
    });
  }

  async function handleResumeOffline() {
    const cached = await getCachedWorkspace(offlineResumeProfile?.id);
    if (!cached) {
      setView('auth');
      return;
    }
    setWorkspace(cached.workspace);
    setLastSyncedAt(cached.lastSyncedAt);
    setOfflineReadOnly(true);
    setToken(null);
    setView('dashboard');
    await refreshOutboxState(cached.userId);
  }

  async function handleManualSyncNow() {
    if (!token || !workspace?.user.id) {
      if (offlineReadOnly) setView('auth');
      return;
    }
    await flushOutbox(token, workspace.user.id, {
      force: true,
      onAfterSync: () => {
        void loadWorkspace(token, true, workspace.user.id);
        void refreshOutboxState(workspace.user.id);
      },
    });
    await refreshOutboxState(workspace.user.id);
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

  async function finalizeSignOut(keepUnsentQueue: boolean) {
    const uid = workspace?.user.id || offlineResumeProfile?.id;
    await clearUserLocalData(uid, { keepUnsentQueue });
    setLogoutModalCount(null);
    setToken(null);
    setWorkspace(null);
    setOfflineReadOnly(false);
    if (!keepUnsentQueue) {
      setOfflineResumeProfile(null);
      setOutboxItems([]);
      setLastSyncedAt(null);
    }
    setNotifOpen(false);
    setToastNotif(null);
    setDetailNotif(null);
    setDeepLinkTarget(null);
    setView('landing');
    void loadSummary();
  }

  async function handleSignOut() {
    const uid = workspace?.user.id;
    const unsent = uid ? await countUnsentOutbox(uid) : 0;
    if (unsent > 0) {
      setLogoutModalCount(unsent);
      return;
    }
    await finalizeSignOut(false);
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

  const waitingCount = outboxItems.filter(
    (i) => i.status === 'pending' || i.status === 'sending' || i.status === 'pending_confirmation'
  ).length;
  const failedCount = outboxItems.filter((i) => i.status === 'failed').length;
  const rejectedCount = outboxItems.filter((i) => i.status === 'rejected').length;

  if (view === 'landing') {
    return (
      <>
        {!isOnline && (
          <OfflineBanner
            isOnline={isOnline}
            waitingCount={waitingCount}
            failedCount={failedCount}
            rejectedCount={rejectedCount}
            isSyncing={isSyncing}
            authExpired={authExpired}
            lastSyncedAt={lastSyncedAt}
            onOpenSync={offlineResumeProfile ? () => setSyncOpen(true) : undefined}
          />
        )}
        <LandingPage
          summary={summary}
          lang={lang}
          onLanguageChange={handleLanguageChange}
          onOpenAuth={() => setView('auth')}
          onDemoLogin={handleDemoLogin}
          offlineResumeProfile={offlineResumeProfile}
          onResumeOffline={() => void handleResumeOffline()}
        />
      </>
    );
  }

  if (view === 'auth') {
    return (
      <>
        {(!isOnline || authExpired) && (
          <OfflineBanner
            isOnline={isOnline}
            waitingCount={waitingCount}
            failedCount={failedCount}
            rejectedCount={rejectedCount}
            isSyncing={isSyncing}
            authExpired={authExpired}
            lastSyncedAt={lastSyncedAt}
          />
        )}
        <AuthPage
          summary={summary}
          lang={lang}
          onLanguageChange={handleLanguageChange}
          onBack={() => setView('landing')}
          onAuthenticated={handleAuthenticated}
        />
      </>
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
            <PWAInstallButton />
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
              onClick={() => void handleSignOut()}
              aria-label={t('nav.signOut')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DFD7] bg-white px-3 py-2 text-xs font-medium text-[#536058] hover:text-[#1B241E] hover:bg-[#F7F6F2] min-h-[38px] whitespace-nowrap cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t('nav.signOut')}</span>
            </button>
          </div>
        </div>
      </header>

      <OfflineBanner
        isOnline={isOnline}
        waitingCount={waitingCount}
        failedCount={failedCount}
        rejectedCount={rejectedCount}
        isSyncing={isSyncing}
        authExpired={authExpired || (offlineReadOnly && isOnline)}
        offlineReadOnly={offlineReadOnly}
        lastSyncedAt={lastSyncedAt}
        onSyncNow={() => void handleManualSyncNow()}
        onOpenSync={() => setSyncOpen(true)}
        onRelogin={() => setView('auth')}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {loadingWorkspace && !workspace ? (
          <div className="py-16 text-center text-sm text-[#536058]">{t('auth.loading')}</div>
        ) : workspace ? (
          workspace.user.role === 'buyer' ? (
            <BuyerDashboard
              data={workspace}
              token={token || ''}
              lang={lang}
              onLanguageChange={handleLanguageChange}
              onRefresh={() => (token ? loadWorkspace(token, true, workspace.user.id) : Promise.resolve())}
              deepLinkTarget={deepLinkTarget}
              isOnline={isOnline}
              lastSyncedAt={lastSyncedAt}
              outboxItems={outboxItems}
              onOpenSync={() => setSyncOpen(true)}
            />
          ) : workspace.user.role === 'fpo' ? (
            <FpoDashboard
              data={workspace}
              token={token || ''}
              lang={lang}
              onLanguageChange={handleLanguageChange}
              onRefresh={() => (token ? loadWorkspace(token, true, workspace.user.id) : Promise.resolve())}
              deepLinkTarget={deepLinkTarget}
              isOnline={isOnline}
              lastSyncedAt={lastSyncedAt}
              outboxItems={outboxItems}
              onOpenSync={() => setSyncOpen(true)}
            />
          ) : workspace.user.role === 'farmer' ? (
            <FarmerDashboard
              data={workspace}
              token={token || ''}
              lang={lang}
              onLanguageChange={handleLanguageChange}
              onRefresh={() => (token ? loadWorkspace(token, true, workspace.user.id) : Promise.resolve())}
              deepLinkTarget={deepLinkTarget}
              isOnline={isOnline}
              lastSyncedAt={lastSyncedAt}
              outboxItems={outboxItems}
              onOpenSync={() => setSyncOpen(true)}
            />
          ) : (
            <AdminDashboard
              data={workspace}
              token={token || ''}
              lang={lang}
              onRefresh={() => (token ? loadWorkspace(token, true, workspace.user.id) : Promise.resolve())}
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

      <SyncScreen
        open={syncOpen}
        onClose={() => setSyncOpen(false)}
        items={outboxItems}
        isOnline={isOnline}
        isSyncing={isSyncing}
        authExpired={authExpired || (offlineReadOnly && isOnline)}
        lastSuccessfulSyncAt={lastSuccessfulSyncAt}
        onSyncNow={() => void handleManualSyncNow()}
        onRetryItem={(id) => {
          void retryOutboxItem(id).then(() => handleManualSyncNow());
        }}
        onRetryAllFailed={() => {
          if (workspace?.user.id) {
            void retryAllFailedOutbox(workspace.user.id).then(() => handleManualSyncNow());
          }
        }}
        onDiscardItem={(id) => {
          void removeOutboxItem(id);
        }}
        onRelogin={() => setView('auth')}
      />

      <LogoutConfirmModal
        open={logoutModalCount !== null}
        unsentCount={logoutModalCount || 0}
        onCancel={() => setLogoutModalCount(null)}
        onLogoutKeepQueue={() => void finalizeSignOut(true)}
        onLogoutClearAll={() => void finalizeSignOut(false)}
      />
    </div>
  );
}
