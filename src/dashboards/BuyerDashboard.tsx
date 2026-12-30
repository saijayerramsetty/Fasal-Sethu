import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Sparkles, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api.ts';
import {
  enqueueDispute,
  getQueuedDisputes,
  removeQueuedDispute,
  type QueuedDispute,
} from '../lib/disputeQueue.ts';
import {
  formatDate,
  formatINR,
  getCropName,
  getLocalized,
  localizeGrade,
} from '../shared/constants.ts';
import type {
  BuyerContract,
  LangCode,
  NotificationRelatedType,
  WorkspacePayload,
} from '../shared/types.ts';
import { FillProgressBar, StatusLabel } from '../components/StatusText.tsx';
import { MilestoneTimeline } from '../components/MilestoneTimeline.tsx';
import { PriceBreakdown } from '../components/PriceBreakdown.tsx';
import { ContractViewerModal } from '../components/ContractViewerModal.tsx';
import { TrustScoreBadge } from '../components/TrustScoreBadge.tsx';
import { MandiPriceCard } from '../components/MandiPriceCard.tsx';
import { SmartMatchPanel } from '../components/SmartMatchPanel.tsx';
import { NegotiationPanel } from '../components/NegotiationPanel.tsx';
import {
  MultiEvidenceUploader,
  computeEvidenceState,
  type EvidenceUploadItem,
} from '../components/MultiEvidenceUploader.tsx';
import { EvidenceGallery } from '../components/EvidenceGallery.tsx';
import { VoiceNoteRecorder, type RecordedVoiceNote } from '../components/VoiceNoteRecorder.tsx';
import { VoiceNoteList } from '../components/VoiceNotePlayer.tsx';
import { VoiceInputButton } from '../components/VoiceInputButton.tsx';
import { SyncBadge } from '../components/SyncBadge.tsx';
import { formatSyncClock } from '../components/OfflineBanner.tsx';
import type { OutboxAttachment, OutboxItem } from '../lib/offlineDb.ts';
import { enqueueOutboxAction } from '../lib/syncEngine.ts';

export function BuyerDashboard({
  data,
  token,
  lang,
  onLanguageChange,
  onRefresh,
  deepLinkTarget,
  isOnline = true,
  lastSyncedAt,
  outboxItems = [],
  onOpenSync,
}: {
  data: WorkspacePayload;
  token: string;
  lang: LangCode;
  onLanguageChange: (lang: LangCode) => void;
  onRefresh: () => Promise<void>;
  deepLinkTarget?: { type: NotificationRelatedType; id: string; nonce: number } | null;
  isOnline?: boolean;
  lastSyncedAt?: string | null;
  outboxItems?: OutboxItem[];
  onOpenSync?: () => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'requirements' | 'bids' | 'contracts' | 'tracking' | 'payments' | 'disputes'>('requirements');
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshingMandi, setRefreshingMandi] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [showPostForm, setShowPostForm] = useState(false);
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(data.demands[0]?.id || null);
  const [viewingContract, setViewingContract] = useState<BuyerContract | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<string | null>(null);
  const [qualityScore, setQualityScore] = useState(5);
  const [onTimeScore, setOnTimeScore] = useState(5);
  const [ratingComment, setRatingComment] = useState('');

  // Post requirement form state + transliteration preview
  const [cropId, setCropId] = useState(data.crops[0]?.id || 'crop-rice');
  const [variety, setVariety] = useState(data.crops[0]?.defaultVariety || '');
  const [varietyHi, setVarietyHi] = useState('');
  const [varietyTe, setVarietyTe] = useState('');
  const [quantityTonnes, setQuantityTonnes] = useState('50');
  const [minPartialTonnes, setMinPartialTonnes] = useState('15');
  const [grade, setGrade] = useState('Grade A');
  const [offeredPrice, setOfferedPrice] = useState('32000');
  const [deliveryLocation, setDeliveryLocation] = useState('Nacharam Mill Hub, Hyderabad');
  const [deliveryLocationHi, setDeliveryLocationHi] = useState('');
  const [deliveryLocationTe, setDeliveryLocationTe] = useState('');
  const [translitBusy, setTranslitBusy] = useState(false);
  const [deliveryDate, setDeliveryDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 20);
    return d.toISOString().slice(0, 10);
  });
  const [bidDeadline, setBidDeadline] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const [notes, setNotes] = useState('');

  // Dispute form state
  const [disputeContractId, setDisputeContractId] = useState(data.buyerContracts[0]?.id || '');
  const [disputeCategory, setDisputeCategory] = useState('quality');
  const [disputeDesc, setDisputeDesc] = useState('');
  const [disputeUploadItems, setDisputeUploadItems] = useState<EvidenceUploadItem[]>([]);
  const [disputeVoice, setDisputeVoice] = useState<RecordedVoiceNote | null>(null);
  const [queuedDisputes, setQueuedDisputes] = useState<QueuedDispute[]>(() => getQueuedDisputes());

  useEffect(() => {
    setQueuedDisputes(getQueuedDisputes());
  }, [data.disputes.length]);

  useEffect(() => {
    if (!deepLinkTarget) return;
    setHighlightId(deepLinkTarget.id);
    switch (deepLinkTarget.type) {
      case 'demand':
        setTab('requirements');
        break;
      case 'bid':
      case 'negotiation':
        setTab('bids');
        break;
      case 'buyer_contract': {
        setTab('contracts');
        const match = data.buyerContracts.find((c) => c.id === deepLinkTarget.id);
        if (match) setViewingContract(match);
        break;
      }
      case 'milestone':
        setTab('tracking');
        break;
      case 'payment':
        setTab('payments');
        break;
      case 'dispute':
        setTab('disputes');
        break;
      default:
        break;
    }
    const timer = window.setTimeout(() => setHighlightId(null), 5000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkTarget?.nonce]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  }

  async function handleRefreshMandi() {
    setRefreshingMandi(true);
    try {
      await apiFetch('/api/mandi-prices/refresh', { method: 'POST' }, token);
      await onRefresh();
    } finally {
      setRefreshingMandi(false);
    }
  }

  async function handleAutoTransliterate() {
    setTranslitBusy(true);
    try {
      const [varRes, locRes] = await Promise.all([
        variety.trim()
          ? apiFetch<{ hi: string; te: string }>('/api/transliterate', {
              method: 'POST',
              body: JSON.stringify({ text: variety.trim() }),
            })
          : Promise.resolve({ hi: '', te: '' }),
        deliveryLocation.trim()
          ? apiFetch<{ hi: string; te: string }>('/api/transliterate', {
              method: 'POST',
              body: JSON.stringify({ text: deliveryLocation.trim() }),
            })
          : Promise.resolve({ hi: '', te: '' }),
      ]);
      setVarietyHi(varRes.hi);
      setVarietyTe(varRes.te);
      setDeliveryLocationHi(locRes.hi);
      setDeliveryLocationTe(locRes.te);
    } finally {
      setTranslitBusy(false);
    }
  }

  async function handlePostRequirement(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiFetch(
        '/api/demands',
        {
          method: 'POST',
          body: JSON.stringify({
            cropId,
            variety,
            varietyHi: varietyHi.trim() || undefined,
            varietyTe: varietyTe.trim() || undefined,
            quantityTonnes: Number(quantityTonnes),
            minPartialTonnes: Number(minPartialTonnes),
            grade,
            offeredPricePerTonne: Number(offeredPrice),
            deliveryLocation,
            deliveryLocationHi: deliveryLocationHi.trim() || undefined,
            deliveryLocationTe: deliveryLocationTe.trim() || undefined,
            deliveryDate,
            bidDeadline,
            notes,
          }),
        },
        token
      );
      setShowPostForm(false);
      setNotes('');
      setVarietyHi('');
      setVarietyTe('');
      setDeliveryLocationHi('');
      setDeliveryLocationTe('');
      await onRefresh();
      flash(t('buyer.postReq'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }



  async function handleFundEscrow(bcId: string) {
    setError('');
    setBusy(true);
    try {
      await apiFetch(`/api/payments/${bcId}/fund`, { method: 'POST' }, token);
      await onRefresh();
      flash(t('status.funded'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleReleaseEscrow(e: React.FormEvent) {
    e.preventDefault();
    if (!releaseTarget) return;
    setError('');
    setBusy(true);
    try {
      await apiFetch(
        `/api/payments/${releaseTarget}/release`,
        {
          method: 'POST',
          body: JSON.stringify({ qualityScore, onTimeScore, comment: ratingComment }),
        },
        token
      );
      setReleaseTarget(null);
      setRatingComment('');
      await onRefresh();
      flash(t('status.released'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDispute(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const evState = computeEvidenceState(disputeUploadItems);
    if (evState.uploading) {
      setError(t('evidence.waitUploading'));
      return;
    }
    if (evState.hasFailed) {
      setError(t('evidence.blockedFailed'));
      return;
    }

    if (disputeVoice?.status === 'uploading') {
      setError(t('voice.uploading'));
      return;
    }

    const contractId = disputeContractId || data.buyerContracts[0]?.id;
    const contractCode = data.buyerContracts.find((bc) => bc.id === contractId)?.contractCode;
    const queueVoice = disputeVoice
      ? {
          dataUrl: disputeVoice.dataUrl,
          fileName: disputeVoice.fileName,
          durationSec: disputeVoice.durationSec,
        }
      : undefined;
    const apiVoiceFields = disputeVoice
      ? disputeVoice.stagedVoiceNoteId
        ? { stagedVoiceNoteId: disputeVoice.stagedVoiceNoteId }
        : {
            voiceNoteDataUrl: disputeVoice.dataUrl,
            voiceNoteFileName: disputeVoice.fileName,
            voiceNoteDurationSec: disputeVoice.durationSec,
          }
      : {};

    const queueAttachments: Array<Omit<OutboxAttachment, 'progress' | 'status'>> = [
      ...evState.offlineFiles.map((f, idx) => ({
        id: `photo-${idx}-${Date.now()}`,
        kind: 'photo' as const,
        fileName: f.fileName || `evidence-${idx + 1}.jpg`,
        mimeType: 'image/jpeg',
        dataUrl: f.dataUrl,
      })),
      ...(disputeVoice
        ? [
            {
              id: `audio-${Date.now()}`,
              kind: 'audio' as const,
              fileName: disputeVoice.fileName || 'dispute-voice.webm',
              mimeType: disputeVoice.mimeType || 'audio/webm',
              dataUrl: disputeVoice.dataUrl,
              durationSec: disputeVoice.durationSec,
            },
          ]
        : []),
    ];

    // If offline (or no live session token), save dispute + attachments locally in Dexie outbox (files upload last)
    if (!isOnline || !token || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      await enqueueOutboxAction({
        userId: data.user.id,
        actionType: 'dispute_create',
        endpoint: '/api/disputes',
        payload: {
          buyerContractId: contractId,
          category: disputeCategory,
          description: disputeDesc,
        },
        attachments: queueAttachments,
        targetId: contractId,
        labelKey: 'offline.actionLabels.dispute_create',
      });
      setDisputeDesc('');
      setDisputeUploadItems([]);
      setDisputeVoice(null);
      flash(t('offline.savedOfflineToast'));
      return;
    }

    setBusy(true);
    try {
      await apiFetch(
        '/api/disputes',
        {
          method: 'POST',
          body: JSON.stringify({
            buyerContractId: contractId,
            category: disputeCategory,
            description: disputeDesc,
            stagedUploadIds: evState.stagedUploadIds,
            ...apiVoiceFields,
          }),
        },
        token
      );
      setDisputeDesc('');
      setDisputeUploadItems([]);
      setDisputeVoice(null);
      await onRefresh();
      flash(t('status.open'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('errors.generic');
      if (err instanceof TypeError || /failed to fetch|network|offline/i.test(msg)) {
        await enqueueOutboxAction({
          userId: data.user.id,
          actionType: 'dispute_create',
          endpoint: '/api/disputes',
          payload: {
            buyerContractId: contractId,
            category: disputeCategory,
            description: disputeDesc,
          },
          attachments: queueAttachments,
          targetId: contractId,
          labelKey: 'offline.actionLabels.dispute_create',
        });
        setDisputeDesc('');
        setDisputeUploadItems([]);
        setDisputeVoice(null);
        flash(t('offline.savedOfflineToast'));
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  }

  const buyerNeedsResponseCount = data.bids.filter((b) => {
    const neg = data.negotiations.find((n) => n.bidId === b.id);
    return neg ? neg.status === 'open' && neg.awaitingRole === 'buyer' : b.status === 'submitted';
  }).length;

  const sortedBids = [...data.bids].sort((a, b) => {
    const na = data.negotiations.find((n) => n.bidId === a.id);
    const nb = data.negotiations.find((n) => n.bidId === b.id);
    const aNeeds = na ? (na.status === 'open' && na.awaitingRole === 'buyer' ? 1 : 0) : a.status === 'submitted' ? 1 : 0;
    const bNeeds = nb ? (nb.status === 'open' && nb.awaitingRole === 'buyer' ? 1 : 0) : b.status === 'submitted' ? 1 : 0;
    if (bNeeds !== aNeeds) return bNeeds - aNeeds;
    return (nb?.updatedAt || b.createdAt).localeCompare(na?.updatedAt || a.createdAt);
  });

  const tabs: Array<{ key: typeof tab; label: string }> = [
    { key: 'requirements', label: t('buyer.myReqs') },
    { key: 'bids', label: `${t('buyer.incomingBids')} (${buyerNeedsResponseCount})` },
    { key: 'contracts', label: t('nav.contracts') },
    { key: 'tracking', label: t('nav.tracking') },
    { key: 'payments', label: t('nav.payments') },
    { key: 'disputes', label: t('nav.disputes') },
  ];

  const totalEscrowValue = data.payments.reduce((sum, p) => sum + p.totalAmount, 0);
  const releasedCount = data.payments.filter((p) => p.escrowStatus === 'released').length;
  const selectedCrop = data.crops.find((c) => c.id === cropId);
  const buyerOrgLabel =
    getLocalized(data.user, 'organizationName', lang) !== '—'
      ? getLocalized(data.user, 'organizationName', lang)
      : getLocalized(data.user, 'name', lang);
  const buyerSummary = data.buyers.find((b) => b.id === data.user.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#1B241E]">{t('buyer.title')}</h1>
          <p className="text-sm text-[#536058] mt-1 flex flex-wrap items-center gap-2">
            <span>{buyerOrgLabel} · {t('buyer.subtitle')}</span>
            {lastSyncedAt && (
              <span className="text-xs text-[#1B5E3A] bg-[#EEF5F0] border border-[#D4E6DA] rounded-full px-2 py-0.5">
                {t('offline.lastUpdated', { time: formatSyncClock(lastSyncedAt) })}
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowPostForm((v) => !v);
            setTab('requirements');
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1B5E3A] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#14482C] min-h-[42px] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>{t('buyer.postReq')}</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-y border-[#E2DFD7] py-4">
        <div>
          <div className="text-xs text-[#536058]">{t('buyer.myReqs')}</div>
          <div className="font-mono text-2xl font-semibold tabular-nums">{data.demands.length}</div>
        </div>
        <div>
          <div className="text-xs text-[#536058]">{t('buyer.incomingBids')}</div>
          <div className="font-mono text-2xl font-semibold tabular-nums">{data.bids.length}</div>
        </div>
        <div>
          <div className="text-xs text-[#536058]">{t('nav.contracts')}</div>
          <div className="font-mono text-2xl font-semibold tabular-nums">{data.buyerContracts.length}</div>
        </div>
        <div>
          <div className="text-xs text-[#536058]">{t('common.totalValue')}</div>
          <div className="font-mono text-2xl font-semibold text-[#1B5E3A] tabular-nums">{formatINR(totalEscrowValue)}</div>
          <div className="text-[11px] text-[#536058]">{releasedCount} {t('status.released')}</div>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-[#E2DFD7]">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`whitespace-nowrap shrink-0 rounded-t-lg px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              tab === item.key
                ? 'border-[#1B5E3A] text-[#1B5E3A]'
                : 'border-transparent text-[#536058] hover:text-[#1B241E]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {toast && (
        <div className="rounded-lg bg-[#ECFDF5] border border-[#166534]/20 px-4 py-2.5 text-sm text-[#166534]">
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-lg bg-[#FEF2F2] border border-[#991B1B]/20 px-4 py-2.5 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Requirements Tab */}
      {tab === 'requirements' && (
        <div className="space-y-5">
          {showPostForm && (
            <form onSubmit={handlePostRequirement} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
              <h2 className="text-lg font-semibold text-[#1B241E]">{t('buyer.postReq')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#536058] mb-1">{t('common.crop')}</label>
                  <select
                    value={cropId}
                    onChange={(e) => {
                      const next = data.crops.find((c) => c.id === e.target.value);
                      setCropId(e.target.value);
                      if (next) setVariety(next.defaultVariety);
                    }}
                    className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm min-h-[42px]"
                  >
                    {data.crops.map((c) => (
                      <option key={c.id} value={c.id}>{getCropName(c, lang)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#536058] mb-1">{t('common.variety')}</label>
                  <div className="flex items-start gap-1.5">
                    <input type="text" required value={variety} onChange={(e) => setVariety(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm min-h-[42px]" />
                    <VoiceInputButton lang={lang} mode="text" onResult={(v) => setVariety(v)} />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#536058] mb-1">{t('common.grade')}</label>
                  <select value={grade} onChange={(e) => setGrade(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm min-h-[42px]">
                    <option value="Grade A">{localizeGrade('Grade A', lang)}</option>
                    <option value="Grade B">{localizeGrade('Grade B', lang)}</option>
                    <option value="Export Grade">{localizeGrade('Export Grade', lang)}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#536058] mb-1">{t('common.quantity')} ({t('common.tonnesFull')})</label>
                  <div className="flex items-start gap-1.5">
                    <input type="number" min="1" step="0.5" required value={quantityTonnes} onChange={(e) => setQuantityTonnes(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm min-h-[42px]" />
                    <VoiceInputButton lang={lang} mode="number" onResult={(v) => setQuantityTonnes(v)} />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#536058] mb-1">{t('buyer.minPartial')}</label>
                  <input type="number" min="1" step="0.5" required value={minPartialTonnes} onChange={(e) => setMinPartialTonnes(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm min-h-[42px]" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#536058] mb-1">{t('buyer.offeredPrice')}</label>
                  <div className="flex items-start gap-1.5">
                    <input type="number" min="100" required value={offeredPrice} onChange={(e) => setOfferedPrice(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm min-h-[42px]" />
                    <VoiceInputButton lang={lang} mode="number" onResult={(v) => setOfferedPrice(v)} />
                  </div>
                  <span className="text-[11px] text-[#536058] tabular-nums">
                    ≈ {formatINR(Math.round(Number(offeredPrice || 0) / 10))} {t('common.perQuintal')}
                  </span>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#536058] mb-1">{t('buyer.deliveryLoc')}</label>
                  <input type="text" required value={deliveryLocation} onChange={(e) => setDeliveryLocation(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm min-h-[42px]" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#536058] mb-1">{t('common.deliveryDate')}</label>
                  <input type="date" lang={lang} required value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm min-h-[42px]" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#536058] mb-1">{t('buyer.bidDeadline')}</label>
                  <input type="date" lang={lang} required value={bidDeadline} onChange={(e) => setBidDeadline(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm min-h-[42px]" />
                </div>
              </div>

              {/* Mandi Price Reference on Post Requirement */}
              {selectedCrop && (
                <MandiPriceCard
                  cropSlug={selectedCrop.slug}
                  contractPricePerTonne={Number(offeredPrice || 0)}
                  mandiPrices={data.mandiPrices}
                  preferredDistrict={deliveryLocation}
                  lang={lang}
                  onRefresh={handleRefreshMandi}
                  refreshing={refreshingMandi}
                />
              )}

              {/* Editable Hindi & Telugu Transliteration Preview */}
              <div className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1B241E]">{t('translit.previewTitle')}</span>
                  <button
                    type="button"
                    disabled={translitBusy}
                    onClick={handleAutoTransliterate}
                    className="inline-flex items-center gap-1 rounded-md border border-[#1B5E3A]/30 bg-white px-2.5 py-1 text-xs font-medium text-[#1B5E3A] hover:bg-[#E8F1EC] cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    {translitBusy ? t('translit.transliterating') : t('translit.autoBtn')}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input type="text" placeholder={`${t('common.variety')} (${t('translit.hiLabel')})`} value={varietyHi} onChange={(e) => setVarietyHi(e.target.value)} className="rounded-md border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs" />
                  <input type="text" placeholder={`${t('common.variety')} (${t('translit.teLabel')})`} value={varietyTe} onChange={(e) => setVarietyTe(e.target.value)} className="rounded-md border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs" />
                  <input type="text" placeholder={`${t('buyer.deliveryLoc')} (${t('translit.hiLabel')})`} value={deliveryLocationHi} onChange={(e) => setDeliveryLocationHi(e.target.value)} className="rounded-md border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs" />
                  <input type="text" placeholder={`${t('buyer.deliveryLoc')} (${t('translit.teLabel')})`} value={deliveryLocationTe} onChange={(e) => setDeliveryLocationTe(e.target.value)} className="rounded-md border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#536058] mb-1">{t('common.notes')}</label>
                <div className="flex items-start gap-1.5">
                  <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                  <VoiceInputButton lang={lang} mode="text" onResult={(v) => setNotes((prev) => (prev ? `${prev} ${v}` : v))} />
                </div>
              </div>
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="rounded-lg bg-[#1B5E3A] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#14482C] cursor-pointer">
                  {t('common.submit')}
                </button>
                <button type="button" onClick={() => setShowPostForm(false)} className="rounded-lg border border-[#D4D0C5] px-4 py-2.5 text-sm cursor-pointer">
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          )}

          {data.demands.length === 0 ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-8 text-center text-sm text-[#536058]">
              {t('buyer.emptyReqs')}
            </div>
          ) : (
            <div className="space-y-4">
              {data.demands.map((d) => {
                const crop = data.crops.find((c) => c.id === d.cropId);
                const committed = data.bids
                  .filter((b) => b.demandId === d.id && b.status === 'accepted')
                  .reduce((sum, b) => sum + b.quantityTonnes, 0);
                const isExpanded = expandedMatchId === d.id;
                return (
                  <div key={d.id} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-xs text-[#536058] font-mono">
                          {d.code} · {localizeGrade(d.grade, lang)} · {getLocalized(d, 'variety', lang)}
                        </div>
                        <h3 className="text-lg font-semibold text-[#1B241E] mt-0.5">
                          {getCropName(crop, lang)} — {d.quantityTonnes} {t('common.tonnesFull')}
                        </h3>
                        <p className="text-xs text-[#536058] mt-1">
                          {getLocalized(d, 'deliveryLocation', lang)} · {t('common.deliveryDate')}: {formatDate(d.deliveryDate, lang)} · {t('common.deadline')}: {formatDate(d.bidDeadline, lang)}
                        </p>
                      </div>
                      <div className="text-right space-y-1">
                        <StatusLabel status={d.status} />
                        <div className="font-mono text-sm font-semibold text-[#1B241E] tabular-nums">
                          {formatINR(d.offeredPricePerTonne)} {t('common.perTonne')}
                        </div>
                      </div>
                    </div>
                    <FillProgressBar
                      committed={committed}
                      total={d.quantityTonnes}
                      label={t('common.committedOf', { committed, total: d.quantityTonnes })}
                    />

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setExpandedMatchId(isExpanded ? null : d.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B5E3A]/30 bg-[#E8F1EC]/60 px-3 py-1.5 text-xs font-semibold text-[#1B5E3A] hover:bg-[#E8F1EC] cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{isExpanded ? t('matching.hideMatches') : t('matching.viewMatches')}</span>
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                    </div>

                    {isExpanded && (
                      <SmartMatchPanel
                        demandId={d.id}
                        token={token}
                        lang={lang}
                        trustScores={data.trustScores}
                        trustScoreEvents={data.trustScoreEvents}
                        onInvited={() => {
                          void onRefresh();
                          flash(t('matching.invited'));
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Incoming Bids Tab */}
      {tab === 'bids' && (
        <div className="space-y-4">
          {data.bids.length === 0 ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-8 text-center text-sm text-[#536058]">
              {t('buyer.noBids')}
            </div>
          ) : (
            sortedBids.map((b) => {
              const demand = data.demands.find((d) => d.id === b.demandId);
              const fpo = data.fpos.find((f) => f.id === b.fpoId);
              const crop = data.crops.find((c) => c.id === demand?.cropId);
              const fpoName = fpo ? getLocalized(fpo, 'name', lang) : '—';
              const trustRec = fpo
                ? data.trustScores.find((r) => r.entityId === fpo.id && r.entityType === 'fpo')
                : undefined;
              const neg = data.negotiations.find((n) => n.bidId === b.id);
              const offers = data.negotiationOffers.filter((o) => o.bidId === b.id);
              const auditLogs = data.negotiationAuditLogs.filter((a) => a.bidId === b.id);
              const needsMyResponse = neg
                ? neg.status === 'open' && neg.awaitingRole === 'buyer'
                : b.status === 'submitted';
              return (
                <div
                  key={b.id}
                  className={`rounded-xl border bg-white p-5 space-y-4 ${
                    needsMyResponse ? 'border-[#1B5E3A]/50' : 'border-[#E2DFD7]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#536058] font-mono">
                        <span>{demand?.code} · {getCropName(crop, lang)}</span>
                        {needsMyResponse && (
                          <span className="rounded bg-[#E8F1EC] px-2 py-0.5 font-sans font-semibold text-[#1B5E3A]">
                            {t('negotiation.newOffer')}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold text-[#1B241E]">{fpoName}</h3>
                        {fpo && (
                          <TrustScoreBadge
                            score={fpo.trustScore}
                            completedContracts={fpo.completedContracts}
                            entityName={fpoName}
                            entityId={fpo.id}
                            entityType="fpo"
                            record={trustRec}
                            events={data.trustScoreEvents}
                            lang={lang}
                          />
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#536058]">
                        <span>{getLocalized(b, 'location', lang)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{fpo?.onTimeDeliveryRate ?? 92}% {t('common.onTime')}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{fpo?.completedContracts ?? 0} {t('common.completedDeals')}</span>
                      </div>
                    </div>
                    <div className="text-right space-y-1">
                      <StatusLabel status={b.status} />
                      <div className="font-mono text-sm font-semibold tabular-nums">
                        {b.quantityTonnes} {t('common.tonnes')} · {formatINR(b.pricePerTonne)} {t('common.perTonne')}
                      </div>
                    </div>
                  </div>
                  {b.notes && <p className="text-sm text-[#3F4A43]">{b.notes}</p>}

                  {crop && (
                    <MandiPriceCard
                      cropSlug={crop.slug}
                      contractPricePerTonne={b.pricePerTonne}
                      mandiPrices={data.mandiPrices}
                      preferredDistrict={fpo?.district}
                      lang={lang}
                      compact
                    />
                  )}

                  <PriceBreakdown
                    quantityTonnes={b.quantityTonnes}
                    buyerPricePerTonne={b.pricePerTonne}
                    fpoMarginPercent={b.fpoMarginPercent}
                  />

                  <NegotiationPanel
                    bid={b}
                    demand={demand}
                    crop={crop}
                    fpo={fpo}
                    negotiation={neg}
                    offers={offers}
                    auditLogs={auditLogs}
                    voiceNotes={data.voiceNotes || []}
                    mandiPrices={data.mandiPrices}
                    userRole="buyer"
                    token={token}
                    lang={lang}
                    onRefresh={onRefresh}
                    onFlash={flash}
                    userId={data.user.id}
                    outboxItems={outboxItems}
                  />
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Contracts Tab */}
      {tab === 'contracts' && (
        <div className="rounded-xl border border-[#E2DFD7] bg-white overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2DFD7] bg-[#F7F6F2] text-xs font-medium text-[#536058]">
              <tr>
                <th className="px-4 py-3">{t('contractTemplate.codeLabel')}</th>
                <th className="px-4 py-3">{t('common.crop')}</th>
                <th className="px-4 py-3">{t('roles.fpo')}</th>
                <th className="px-4 py-3 text-right">{t('common.quantity')}</th>
                <th className="px-4 py-3 text-right">{t('common.totalValue')}</th>
                <th className="px-4 py-3">{t('common.status')}</th>
                <th className="px-4 py-3 text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2DFD7]">
              {data.buyerContracts.map((bc) => {
                const crop = data.crops.find((c) => c.id === bc.cropId);
                const fpo = data.fpos.find((f) => f.id === bc.fpoId);
                return (
                  <tr key={bc.id} className="hover:bg-[#F7F6F2]/60">
                    <td className="px-4 py-3 font-mono text-xs">{bc.contractCode}</td>
                    <td className="px-4 py-3">{getCropName(crop, lang)}</td>
                    <td className="px-4 py-3">{fpo ? getLocalized(fpo, 'name', lang) : '—'}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{bc.quantityTonnes} {t('common.tonnes')}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(bc.quantityTonnes * bc.buyerPricePerTonne)}</td>
                    <td className="px-4 py-3"><StatusLabel status={bc.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setViewingContract(bc)}
                        className="text-sm font-medium text-[#1B5E3A] underline cursor-pointer whitespace-nowrap"
                      >
                        {t('common.viewContract')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Tracking Tab */}
      {tab === 'tracking' && (
        <div className="space-y-5">
          {data.buyerContracts.map((bc) => {
            const crop = data.crops.find((c) => c.id === bc.cropId);
            const fpo = data.fpos.find((f) => f.id === bc.fpoId);
            const ms = data.milestones.filter((m) => m.buyerContractId === bc.id);
            const shipment = data.shipments.find((s) => s.buyerContractId === bc.id);
            return (
              <div key={bc.id} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-semibold text-[#1B241E]">
                      {bc.contractCode} · {getCropName(crop, lang)} ({bc.quantityTonnes} {t('common.tonnes')})
                    </h3>
                    <p className="text-xs text-[#536058]">
                      {fpo ? getLocalized(fpo, 'name', lang) : ''} · {getLocalized(bc, 'deliveryLocation', lang)}
                    </p>
                  </div>
                  <StatusLabel status={bc.status} />
                </div>
                {shipment && (
                  <div className="rounded-lg bg-[#F7F6F2] p-3.5 text-xs text-[#3F4A43] flex flex-wrap gap-x-4 gap-y-1">
                    <span><strong>{t('fpo.vehicleNo')}:</strong> <span className="font-mono">{shipment.vehicleNumber}</span></span>
                    <span><strong>{t('fpo.driverName')}:</strong> {getLocalized(shipment, 'driverName', lang)}</span>
                    <span><strong>{t('fpo.netWeight')}:</strong> <span className="font-mono tabular-nums">{shipment.netWeightTonnes} {t('common.tonnes')}</span></span>
                    <span><strong>{t('fpo.moisturePct')}:</strong> <span className="font-mono tabular-nums">{shipment.moisturePercent}%</span></span>
                  </div>
                )}
                <MilestoneTimeline
                  milestones={ms}
                  lang={lang}
                  voiceNotes={data.voiceNotes || []}
                  token={token}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Payments / Simulated Escrow Tab */}
      {tab === 'payments' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-4 py-2.5 text-xs text-[#536058]">
            {t('common.simulatedEscrowNote')}
          </div>
          {data.buyerContracts.map((bc) => {
            const payment = data.payments.find((p) => p.buyerContractId === bc.id);
            const crop = data.crops.find((c) => c.id === bc.cropId);
            const fpo = data.fpos.find((f) => f.id === bc.fpoId);
            const splits = data.paymentSplits.filter((ps) => ps.buyerContractId === bc.id);
            return (
              <div key={bc.id} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono text-[#536058]">
                      {bc.contractCode} · {t('buyer.receiptRef')}: {payment?.receiptRef || '—'}
                    </div>
                    <h3 className="text-lg font-semibold text-[#1B241E]">
                      {getCropName(crop, lang)} · {fpo ? getLocalized(fpo, 'name', lang) : ''}
                    </h3>
                  </div>
                  <StatusLabel status={payment?.escrowStatus || 'pending'} />
                </div>

                <PriceBreakdown
                  quantityTonnes={bc.quantityTonnes}
                  buyerPricePerTonne={bc.buyerPricePerTonne}
                  fpoMarginPercent={bc.fpoMarginPercent}
                  platformFeePercent={bc.platformFeePercent}
                />

                {splits.length > 0 && (
                  <div className="border-t border-[#E2DFD7] pt-3">
                    <div className="divide-y divide-[#E2DFD7] text-xs">
                      {splits.map((s) => (
                        <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                          <span className="text-[#1B241E]">
                            {getLocalized(s, 'recipientName', lang)}{' '}
                            <span className="text-[#536058]">
                              ({s.recipientType === 'platform' ? t('app.name') : t(`roles.${s.recipientType}`)})
                            </span>
                          </span>
                          <div className="flex items-center gap-3">
                            <span className="font-mono tabular-nums font-medium">{formatINR(s.amount)}</span>
                            <StatusLabel status={s.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-[#E2DFD7] pt-3">
                  {(!payment || payment.escrowStatus === 'pending') && (
                    <button
                      type="button"
                      disabled={busy || !isOnline || !token}
                      onClick={() => handleFundEscrow(bc.id)}
                      className="rounded-lg bg-[#1B5E3A] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#14482C] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {t('buyer.fundEscrow')}
                    </button>
                  )}
                  {payment?.escrowStatus === 'funded' && (
                    <button
                      type="button"
                      disabled={busy || !isOnline || !token}
                      onClick={() => setReleaseTarget(bc.id)}
                      className="rounded-lg bg-[#1B5E3A] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#14482C] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {t('buyer.confirmRelease')}
                    </button>
                  )}
                  {(!isOnline || !token) && (
                    <span className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      {t('offline.paymentOnlineOnly')}
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {releaseTarget && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
              <form onSubmit={handleReleaseEscrow} className="w-full max-w-md rounded-xl bg-white p-6 space-y-4 border border-[#E2DFD7]">
                <h3 className="text-lg font-bold text-[#1B241E]">{t('buyer.rateDelivery')}</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#536058] mb-1">{t('common.quality')} (1–5)</label>
                    <input type="number" min={1} max={5} value={qualityScore} onChange={(e) => setQualityScore(Number(e.target.value))} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-[#536058] mb-1">{t('common.onTime')} (1–5)</label>
                    <input type="number" min={1} max={5} value={onTimeScore} onChange={(e) => setOnTimeScore(Number(e.target.value))} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-[#536058] mb-1">{t('common.notes')}</label>
                  <input type="text" value={ratingComment} onChange={(e) => setRatingComment(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                </div>
                <div className="flex gap-2 pt-2">
                  <button type="submit" disabled={busy} className="flex-1 rounded-lg bg-[#1B5E3A] py-2.5 text-sm font-medium text-white cursor-pointer">
                    {t('common.confirm')}
                  </button>
                  <button type="button" onClick={() => setReleaseTarget(null)} className="rounded-lg border border-[#D4D0C5] px-4 py-2.5 text-sm cursor-pointer">
                    {t('common.cancel')}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Disputes Tab */}
      {tab === 'disputes' && (
        <div className="space-y-5">
          {queuedDisputes.length > 0 && (
            <div className="rounded-xl border border-[#9A5B13]/40 bg-[#FEF7EC] p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#9A5B13]">
                <WifiOff className="h-4 w-4" />
                {t('evidence.offlineQueuedTitle')} ({queuedDisputes.length})
              </div>
              <p className="text-xs text-[#78450E]">{t('evidence.offlineQueuedNote')}</p>
              <div className="space-y-2">
                {queuedDisputes.map((qd) => (
                  <div
                    key={qd.clientRequestId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#9A5B13]/25 bg-white p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1B241E]">
                        {qd.contractCode || qd.buyerContractId} · {t(`disputeCategories.${qd.category}`, { defaultValue: qd.category })}
                      </p>
                      <p className="text-xs text-[#536058] truncate">{qd.description}</p>
                      <p className="text-[11px] text-[#9A5B13] font-medium">
                        {t('evidence.waitingToSend')} · {qd.evidenceFiles.length} {t('evidence.title')}
                        {qd.voiceNote ? ` · 1 ${t('voice.voiceNoteLabel')}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        removeQueuedDispute(qd.clientRequestId);
                        setQueuedDisputes(getQueuedDisputes());
                      }}
                      className="rounded border border-[#D4D0C5] px-2.5 py-1 text-[11px] text-[#536058] hover:bg-[#F3F2EE] cursor-pointer"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleCreateDispute} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#1B241E]">{t('common.raiseDispute')}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#536058] mb-1">{t('contractTemplate.codeLabel')}</label>
                <select value={disputeContractId} onChange={(e) => setDisputeContractId(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm min-h-[42px]">
                  {data.buyerContracts.map((bc) => (
                    <option key={bc.id} value={bc.id}>{bc.contractCode}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#536058] mb-1">{t('common.category')}</label>
                <select value={disputeCategory} onChange={(e) => setDisputeCategory(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm min-h-[42px]">
                  {(['quality', 'weight', 'schedule', 'payment', 'other'] as const).map((cat) => (
                    <option key={cat} value={cat}>{t(`disputeCategories.${cat}`)}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-[#536058] mb-1">{t('common.description')}</label>
              <div className="flex items-start gap-1.5">
                <textarea required rows={3} value={disputeDesc} onChange={(e) => setDisputeDesc(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                <VoiceInputButton lang={lang} mode="text" onResult={(v) => setDisputeDesc((prev) => (prev ? `${prev} ${v}` : v))} />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs text-[#536058]">{t('voice.voiceNoteLabel')}</label>
              <VoiceNoteRecorder
                token={token}
                value={disputeVoice}
                onChange={setDisputeVoice}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs text-[#536058]">{t('evidence.title')}</label>
              <MultiEvidenceUploader
                token={token}
                items={disputeUploadItems}
                onChange={setDisputeUploadItems}
              />
            </div>
            {(() => {
              const evState = computeEvidenceState(disputeUploadItems);
              const blocked = busy || evState.uploading || evState.hasFailed || disputeVoice?.status === 'uploading';
              return (
                <button
                  type="submit"
                  disabled={blocked}
                  className="rounded-lg bg-[#1B5E3A] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {busy ? t('auth.loading') : t('common.submit')}
                </button>
              );
            })()}
          </form>

          <div className="space-y-3">
            {data.disputes.map((d) => {
              const linkedBid = data.bids.find((b) => b.buyerContractId === d.buyerContractId);
              const auditHistory = linkedBid
                ? data.negotiationAuditLogs.filter((a) => a.bidId === linkedBid.id)
                : [];
              const disputeEv = (data.disputeEvidence || []).filter((e) => e.disputeId === d.id);
              const isHighlighted = highlightId === d.id;
              return (
                <div
                  key={d.id}
                  className={`rounded-xl border bg-white p-4 space-y-2.5 transition-colors ${
                    isHighlighted ? 'border-[#1B5E3A] ring-2 ring-[#1B5E3A]/30' : 'border-[#E2DFD7]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#1B241E]">
                      {t(`disputeCategories.${d.category}`, { defaultValue: d.category })} · {getLocalized(d, 'raisedByName', lang)}
                    </span>
                    <StatusLabel status={d.status} />
                  </div>
                  <p className="text-sm text-[#3F4A43]">{d.description}</p>
                  <VoiceNoteList
                    notes={(data.voiceNotes || []).filter(
                      (v) => v.targetType === 'dispute' && v.targetId === d.id
                    )}
                    targetType="dispute"
                    targetId={d.id}
                    token={token}
                    lang={lang}
                  />
                  <EvidenceGallery
                    disputeId={d.id}
                    initialEvidence={disputeEv}
                    token={token}
                    lang={lang}
                    canUpload
                    onUploaded={onRefresh}
                  />
                  {auditHistory.length > 0 && (
                    <div className="rounded-lg bg-[#F7F6F2] p-3 space-y-1">
                      <div className="text-xs font-semibold text-[#1B241E]">{t('negotiation.auditTitle')}</div>
                      <ul className="space-y-1 text-[11px] text-[#536058]">
                        {auditHistory.map((a) => (
                          <li key={a.id} className="flex flex-wrap gap-x-2">
                            <span className="font-medium text-[#1B241E]">
                              {getLocalized(a, 'actorName', lang)} ({t(`roles.${a.actorRole}`)})
                            </span>
                            <span>{t(`negotiation.audit.${a.summaryKey}`, { ...a.params, defaultValue: a.action })}</span>
                            <span className="tabular-nums">· {formatDate(a.createdAt, lang)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Multilingual Contract Modal */}
      {viewingContract && (
        <ContractViewerModal
          open={Boolean(viewingContract)}
          onClose={() => setViewingContract(null)}
          contractType="buyer"
          buyerContract={viewingContract}
          crop={data.crops.find((c) => c.id === viewingContract.cropId)}
          buyer={buyerSummary}
          buyerName={buyerOrgLabel}
          fpo={data.fpos.find((f) => f.id === viewingContract.fpoId)}
          versions={data.contractVersions.filter((v) => v.contractType === 'buyer' && v.contractId === viewingContract.id)}
          changeRequests={data.changeRequests.filter((cr) => cr.contractType === 'buyer' && cr.contractId === viewingContract.id)}
          trustScores={data.trustScores}
          trustScoreEvents={data.trustScoreEvents}
          voiceNotes={data.voiceNotes || []}
          token={token}
          lang={lang}
          onLanguageChange={onLanguageChange}
          canAccept={!viewingContract.buyerAcceptedAt}
          isOnline={isOnline && Boolean(token)}
          pendingConfirmItem={outboxItems.find(
            (i) =>
              i.actionType === 'contract_accept_buyer' &&
              i.targetId === viewingContract.id &&
              i.status !== 'synced'
          )}
          onAcceptWithOtp={async (otp) => {
            if (!isOnline || !token) {
              await enqueueOutboxAction({
                userId: data.user.id,
                actionType: 'contract_accept_buyer',
                endpoint: `/api/buyer-contracts/${viewingContract.id}/accept`,
                payload: { otp, expectedVersion: viewingContract.version },
                targetId: viewingContract.id,
                labelKey: 'offline.actionLabels.contract_accept_buyer',
                isConfirmationAction: true,
              });
              setViewingContract(null);
              flash(t('offline.pendingConfirmToast'));
              onOpenSync?.();
              return;
            }
            try {
              await apiFetch(`/api/buyer-contracts/${viewingContract.id}/accept`, {
                method: 'POST',
                body: JSON.stringify({ otp, expectedVersion: viewingContract.version }),
              }, token);
              await onRefresh();
              setViewingContract(null);
              flash(t('status.accepted'));
            } catch (err) {
              if (err instanceof TypeError) {
                await enqueueOutboxAction({
                  userId: data.user.id,
                  actionType: 'contract_accept_buyer',
                  endpoint: `/api/buyer-contracts/${viewingContract.id}/accept`,
                  payload: { otp, expectedVersion: viewingContract.version },
                  targetId: viewingContract.id,
                  labelKey: 'offline.actionLabels.contract_accept_buyer',
                  isConfirmationAction: true,
                });
                setViewingContract(null);
                flash(t('offline.pendingConfirmToast'));
              } else {
                throw err;
              }
            }
          }}
          onProposeChange={async (fieldName, proposedValue, reason, voiceNote) => {
            const voiceAtt: Array<Omit<OutboxAttachment, 'progress' | 'status'>> =
              voiceNote?.voiceNoteDataUrl
                ? [
                    {
                      id: `vn-${Date.now()}`,
                      kind: 'audio',
                      fileName: voiceNote.voiceNoteFileName || 'change-voice.webm',
                      mimeType: 'audio/webm',
                      dataUrl: voiceNote.voiceNoteDataUrl,
                      durationSec: voiceNote.voiceNoteDurationSec,
                    },
                  ]
                : [];
            if (!isOnline || !token) {
              await enqueueOutboxAction({
                userId: data.user.id,
                actionType: 'contract_change_request',
                endpoint: '/api/contracts/change-requests',
                payload: { contractType: 'buyer', contractId: viewingContract.id, fieldName, proposedValue, reason },
                attachments: voiceAtt,
                targetId: viewingContract.id,
                labelKey: 'offline.actionLabels.contract_change_request',
              });
              flash(t('offline.savedOfflineToast'));
              return;
            }
            await apiFetch('/api/contracts/change-requests', {
              method: 'POST',
              body: JSON.stringify({
                contractType: 'buyer',
                contractId: viewingContract.id,
                fieldName,
                proposedValue,
                reason,
                ...(voiceNote || {}),
              }),
            }, token);
            await onRefresh();
          }}
          onRespondChange={async (id, decision) => {
            await apiFetch(`/api/contracts/change-requests/${id}/respond`, {
              method: 'POST',
              body: JSON.stringify({ decision }),
            }, token);
            await onRefresh();
          }}
        />
      )}
    </div>
  );
}
