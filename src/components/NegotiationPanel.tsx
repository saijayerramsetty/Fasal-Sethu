import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api.ts';
import {
  compareContractToMandi,
  formatDate,
  formatINR,
  getLocalized,
} from '../shared/constants.ts';
import { DEFAULT_MIN_FPO_MARGIN_PERCENT } from '../shared/matchingConfig.ts';
import type {
  Bid,
  Crop,
  Demand,
  FPO,
  FarmerContract,
  LangCode,
  MandiPriceRecord,
  Negotiation,
  NegotiationAuditEntry,
  NegotiationOffer,
  NegotiationReasonCode,
  VoiceNote,
} from '../shared/types.ts';
import {
  enqueueNegotiationOffer,
  getQueuedOffersForBid,
  type QueuedNegotiationOffer,
} from '../lib/negotiationQueue.ts';
import { StatusLabel } from './StatusText.tsx';
import { VoiceNoteRecorder, type RecordedVoiceNote } from './VoiceNoteRecorder.tsx';
import { VoiceNoteList } from './VoiceNotePlayer.tsx';
import { VoiceInputButton } from './VoiceInputButton.tsx';
import { SyncBadge } from './SyncBadge.tsx';
import type { OutboxItem } from '../lib/offlineDb.ts';
import { enqueueOutboxAction } from '../lib/syncEngine.ts';

const REASON_OPTIONS: NegotiationReasonCode[] = [
  'market_lower',
  'quality_concern',
  'quantity_change',
  'delivery_timing',
  'transport_cost',
  'farmer_price',
  'other',
];

function computeHoursLeft(expiresAt: string | undefined): number {
  if (!expiresAt) return 0;
  const diff = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / (60 * 60 * 1000)));
}

export function NegotiationPanel({
  bid,
  demand,
  crop,
  fpo,
  farmerContracts = [],
  negotiation,
  offers,
  auditLogs = [],
  voiceNotes = [],
  mandiPrices,
  userRole,
  token,
  lang,
  onRefresh,
  onFlash,
  userId,
  outboxItems = [],
}: {
  bid: Bid;
  demand?: Demand;
  crop?: Crop;
  fpo?: FPO;
  farmerContracts?: FarmerContract[];
  negotiation?: Negotiation;
  offers: NegotiationOffer[];
  auditLogs?: NegotiationAuditEntry[];
  voiceNotes?: VoiceNote[];
  mandiPrices: MandiPriceRecord[];
  userRole: 'buyer' | 'fpo' | 'admin';
  token: string;
  lang: LangCode;
  onRefresh: () => Promise<void>;
  onFlash?: (msg: string) => void;
  userId?: string;
  outboxItems?: OutboxItem[];
}) {
  const { t } = useTranslation();
  const sortedOffers = useMemo(
    () =>
      [...offers].sort(
        (a, b) => a.round - b.round || a.createdAt.localeCompare(b.createdAt)
      ),
    [offers]
  );
  const pendingOffer = sortedOffers.find((o) => o.status === 'pending');
  const latestOffer = sortedOffers[sortedOffers.length - 1];

  const [showCounter, setShowCounter] = useState(false);
  const [priceDraft, setPriceDraft] = useState(
    String(pendingOffer?.pricePerTonne ?? bid.pricePerTonne)
  );
  const [qtyDraft, setQtyDraft] = useState(
    String(pendingOffer?.quantityTonnes ?? bid.quantityTonnes)
  );
  const [dateDraft, setDateDraft] = useState(
    pendingOffer?.deliveryDate || bid.deliveryDate || demand?.deliveryDate || new Date().toISOString().slice(0, 10)
  );
  const [reasonCode, setReasonCode] = useState<NegotiationReasonCode>(
    userRole === 'buyer' ? 'market_lower' : 'farmer_price'
  );
  const [note, setNote] = useState('');
  const [offerVoice, setOfferVoice] = useState<RecordedVoiceNote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showAudit, setShowAudit] = useState(false);
  const [queued, setQueued] = useState<QueuedNegotiationOffer[]>(() =>
    getQueuedOffersForBid(bid.id)
  );
  const [minMarginDraft, setMinMarginDraft] = useState(
    String(fpo?.minMarginPercent ?? DEFAULT_MIN_FPO_MARGIN_PERCENT)
  );
  const [savingMargin, setSavingMargin] = useState(false);

  useEffect(() => {
    setPriceDraft(String(pendingOffer?.pricePerTonne ?? latestOffer?.pricePerTonne ?? bid.pricePerTonne));
    setQtyDraft(String(pendingOffer?.quantityTonnes ?? latestOffer?.quantityTonnes ?? bid.quantityTonnes));
    setDateDraft(
      pendingOffer?.deliveryDate || latestOffer?.deliveryDate || bid.deliveryDate || demand?.deliveryDate || ''
    );
  }, [pendingOffer?.id, latestOffer?.id, bid.id]);

  useEffect(() => {
    setMinMarginDraft(String(fpo?.minMarginPercent ?? DEFAULT_MIN_FPO_MARGIN_PERCENT));
  }, [fpo?.minMarginPercent]);

  useEffect(() => {
    const syncQueue = () => setQueued(getQueuedOffersForBid(bid.id));
    syncQueue();
    window.addEventListener('fasal-setu-queue-change', syncQueue);
    window.addEventListener('online', syncQueue);
    return () => {
      window.removeEventListener('fasal-setu-queue-change', syncQueue);
      window.removeEventListener('online', syncQueue);
    };
  }, [bid.id]);

  const maxRounds = negotiation?.maxRounds ?? 5;
  const currentRound = negotiation?.currentRound ?? (sortedOffers.length || 1);
  const isOpen = !negotiation || negotiation.status === 'open';
  const isMyTurn =
    (userRole === 'buyer' || userRole === 'fpo') &&
    isOpen &&
    queued.length === 0 &&
    ((pendingOffer && pendingOffer.fromRole !== userRole) ||
      (!pendingOffer && negotiation?.awaitingRole === userRole));
  const iSentPending =
    (userRole === 'buyer' || userRole === 'fpo') &&
    isOpen &&
    pendingOffer?.fromRole === userRole;
  const isFinalRound = Boolean(pendingOffer && pendingOffer.round >= maxRounds && isOpen);
  const hoursLeft = computeHoursLeft(pendingOffer?.expiresAt);

  // Mandi comparison for current form / offer
  const mandiRecord = useMemo(() => {
    if (!crop) return undefined;
    return (
      mandiPrices.find(
        (m) => m.cropSlug === crop.slug && fpo && m.district.toLowerCase() === fpo.district.toLowerCase()
      ) || mandiPrices.find((m) => m.cropSlug === crop.slug)
    );
  }, [crop, mandiPrices, fpo]);

  const formPriceNum = Number(priceDraft) || 0;
  const formQtyNum = Number(qtyDraft) || 0;
  const mandiCmp = compareContractToMandi(formPriceNum, mandiRecord);
  const bidDiffPct =
    bid.pricePerTonne > 0
      ? Number((((formPriceNum - bid.pricePerTonne) / bid.pricePerTonne) * 100).toFixed(1))
      : 0;

  // FPO margin protection calculations based on linked farmer contracts
  const linkedFarmerContracts = useMemo(() => {
    if (bid.buyerContractId) {
      return farmerContracts.filter(
        (fc) => fc.buyerContractId === bid.buyerContractId && fc.status !== 'disputed'
      );
    }
    return farmerContracts.filter(
      (fc) => fc.fpoId === bid.fpoId && fc.demandId === bid.demandId && fc.status !== 'disputed'
    );
  }, [farmerContracts, bid]);

  const refPrice = pendingOffer?.pricePerTonne ?? latestOffer?.pricePerTonne ?? bid.pricePerTonne;
  const refQty = pendingOffer?.quantityTonnes ?? latestOffer?.quantityTonnes ?? bid.quantityTonnes;
  const totalFarmerTonnes = linkedFarmerContracts.reduce((s, fc) => s + fc.quantityTonnes, 0);
  const avgFarmerPrice =
    totalFarmerTonnes > 0
      ? Math.round(
          linkedFarmerContracts.reduce((s, fc) => s + fc.quantityTonnes * fc.pricePerTonne, 0) /
            totalFarmerTonnes
        )
      : Math.round(bid.pricePerTonne * (1 - (bid.fpoMarginPercent + 1.5) / 100));
  const marginPerTonne = refPrice - avgFarmerPrice;
  const marginTotal = Math.round(marginPerTonne * refQty);
  const marginPct = refPrice > 0 ? Number(((marginPerTonne / refPrice) * 100).toFixed(1)) : 0;
  const minMarginTarget = fpo?.minMarginPercent ?? DEFAULT_MIN_FPO_MARGIN_PERCENT;
  const belowFarmerPrice = marginPerTonne < 0;
  const belowMinMargin = !belowFarmerPrice && marginPct < minMarginTarget;

  async function handleSendCounter(e: React.FormEvent) {
    e.preventDefault();
    if (userRole !== 'buyer' && userRole !== 'fpo') return;
    setError('');
    if (!(formPriceNum > 0) || !(formQtyNum > 0) || !dateDraft) {
      setError(t('errors.generic'));
      return;
    }

    if (offerVoice?.status === 'uploading') return;

    const clientRequestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const basePayload = {
      pricePerTonne: formPriceNum,
      quantityTonnes: formQtyNum,
      deliveryDate: dateDraft,
      reasonCode,
      note: note.trim(),
      clientRequestId,
    };
    const voiceApiFields = offerVoice
      ? offerVoice.stagedVoiceNoteId
        ? { stagedVoiceNoteId: offerVoice.stagedVoiceNoteId }
        : {
            voiceNoteDataUrl: offerVoice.dataUrl,
            voiceNoteFileName: offerVoice.fileName,
            voiceNoteDurationSec: offerVoice.durationSec,
          }
      : {};
    const voiceQueueField = offerVoice
      ? {
          voiceNote: {
            dataUrl: offerVoice.dataUrl,
            fileName: offerVoice.fileName,
            durationSec: offerVoice.durationSec,
          },
        }
      : {};

    // Offline-friendly: queue locally if browser reports offline
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueNegotiationOffer({
        ...basePayload,
        ...voiceQueueField,
        bidId: bid.id,
        createdAt: new Date().toISOString(),
        fromRole: userRole,
      });
      setNote('');
      setOfferVoice(null);
      setShowCounter(false);
      onFlash?.(t('negotiation.offlineBanner'));
      return;
    }

    setBusy(true);
    try {
      await apiFetch(
        `/api/bids/${bid.id}/negotiation/offers`,
        {
          method: 'POST',
          body: JSON.stringify({ ...basePayload, ...voiceApiFields }),
        },
        token
      );
      setNote('');
      setOfferVoice(null);
      setShowCounter(false);
      await onRefresh();
      onFlash?.(t('negotiation.sendCounter'));
    } catch (err) {
      // If fetch failed due to connectivity loss, safely queue locally instead of losing offer
      if (err instanceof TypeError) {
        enqueueNegotiationOffer({
          ...basePayload,
          ...voiceQueueField,
          bidId: bid.id,
          createdAt: new Date().toISOString(),
          fromRole: userRole,
        });
        setNote('');
        setOfferVoice(null);
        setShowCounter(false);
        onFlash?.(t('negotiation.offlineBanner'));
      } else {
        setError(err instanceof Error ? err.message : t('errors.generic'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRespond(action: 'accept' | 'reject' | 'withdraw') {
    setError('');
    const offlineNow = (typeof navigator !== 'undefined' && navigator.onLine === false) || !token;
    if (offlineNow && userId && action === 'accept') {
      await enqueueOutboxAction({
        userId,
        actionType: 'negotiation_accept',
        endpoint: `/api/bids/${bid.id}/negotiation/respond`,
        payload: {
          action: 'accept',
          expectedOfferId: pendingOffer?.id,
        },
        targetId: bid.id,
        labelKey: 'offline.actionLabels.negotiation_accept',
        isConfirmationAction: true,
      });
      onFlash?.(t('offline.pendingConfirmToast'));
      return;
    }
    setBusy(true);
    try {
      await apiFetch(
        `/api/bids/${bid.id}/negotiation/respond`,
        {
          method: 'POST',
          body: JSON.stringify({
            action,
            expectedOfferId: action === 'accept' ? pendingOffer?.id : undefined,
          }),
        },
        token
      );
      await onRefresh();
      onFlash?.(
        action === 'accept'
          ? t('status.accepted')
          : action === 'reject'
          ? t('status.rejected')
          : t('status.withdrawn')
      );
    } catch (err) {
      if (err instanceof TypeError && userId && action === 'accept') {
        await enqueueOutboxAction({
          userId,
          actionType: 'negotiation_accept',
          endpoint: `/api/bids/${bid.id}/negotiation/respond`,
          payload: {
            action: 'accept',
            expectedOfferId: pendingOffer?.id,
          },
          targetId: bid.id,
          labelKey: 'offline.actionLabels.negotiation_accept',
          isConfirmationAction: true,
        });
        onFlash?.(t('offline.pendingConfirmToast'));
      } else {
        setError(err instanceof Error ? err.message : t('errors.generic'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleAckFarmerReview() {
    setBusy(true);
    try {
      await apiFetch(`/api/bids/${bid.id}/negotiation/farmer-review-ack`, { method: 'POST' }, token);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMinMargin() {
    if (!fpo) return;
    setSavingMargin(true);
    try {
      await apiFetch(
        `/api/fpos/${fpo.id}/margin-setting`,
        {
          method: 'PATCH',
          body: JSON.stringify({ minMarginPercent: Number(minMarginDraft) || 0 }),
        },
        token
      );
      await onRefresh();
      onFlash?.(t('common.save'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setSavingMargin(false);
    }
  }

  return (
    <div className="rounded-xl border border-[#E2DFD7] bg-[#FBFAF7] p-4 space-y-4">
      {/* Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DFD7] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#1B5E3A]" />
          <span className="text-sm font-semibold text-[#1B241E]">{t('negotiation.title')}</span>
          <span className="rounded bg-white border border-[#E2DFD7] px-2 py-0.5 text-xs font-mono text-[#1B241E] tabular-nums">
            {t('negotiation.roundLabel', { current: currentRound, max: maxRounds })}
          </span>
          {isFinalRound && (
            <span className="rounded bg-[#FEF2F2] border border-[#991B1B]/20 px-2 py-0.5 text-xs font-semibold text-[#991B1B]">
              {t('negotiation.finalRound')}
            </span>
          )}
          {(() => {
            const pendingNeg = outboxItems.find(
              (i) => i.targetId === bid.id && (i.status === 'pending_confirmation' || i.status === 'pending' || i.status === 'sending' || i.status === 'failed' || i.status === 'rejected')
            );
            return pendingNeg ? <SyncBadge status={pendingNeg.status} compact /> : null;
          })()}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingOffer && isOpen && (
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium tabular-nums ${
                hoursLeft <= 6
                  ? 'bg-[#FEF2F2] text-[#991B1B]'
                  : 'bg-[#FEF7EC] text-[#9A5B13]'
              }`}
            >
              <Clock className="h-3 w-3" />
              {hoursLeft <= 1
                ? t('negotiation.timeLeftSoon')
                : t('negotiation.timeLeftHours', { hours: hoursLeft })}
            </span>
          )}

          {isOpen && negotiation?.awaitingRole === 'fpo' && (
            <span className="rounded bg-[#FEF7EC] px-2 py-0.5 text-xs font-medium text-[#9A5B13]">
              {t('negotiation.awaitingFpo')}
            </span>
          )}
          {isOpen && negotiation?.awaitingRole === 'buyer' && (
            <span className="rounded bg-[#EFF6FF] px-2 py-0.5 text-xs font-medium text-[#1E4E79]">
              {t('negotiation.awaitingBuyer')}
            </span>
          )}
          {negotiation && negotiation.status !== 'open' && (
            <StatusLabel status={negotiation.status} />
          )}
        </div>
      </div>

      {/* Status notices for closed / agreed / expired */}
      {negotiation?.status === 'agreed' && (
        <div className="rounded-lg bg-[#ECFDF5] border border-[#166534]/20 px-3.5 py-2.5 text-xs font-medium text-[#166534] flex items-center gap-2">
          <Check className="h-4 w-4 shrink-0" />
          <span>{t('negotiation.agreedLabel')}</span>
        </div>
      )}
      {negotiation?.status === 'closed' && (
        <div className="rounded-lg bg-[#F3F2EE] border border-[#D4D0C5] px-3.5 py-2.5 text-xs text-[#3F4A43]">
          {t('negotiation.closedLabel')}
        </div>
      )}
      {negotiation?.status === 'expired' && (
        <div className="rounded-lg bg-[#FEF2F2] border border-[#991B1B]/20 px-3.5 py-2.5 text-xs text-[#991B1B]">
          {t('negotiation.expiredLabel')}
        </div>
      )}

      {/* Farmer review alert after agreed price change (never auto-edits farmer contracts!) */}
      {userRole === 'fpo' && negotiation?.requiresFarmerReview && (
        <div className="rounded-lg border border-[#991B1B]/30 bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2 max-w-2xl">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{t('negotiation.farmerReviewBanner')}</span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleAckFarmerReview}
            className="rounded-md bg-[#991B1B] px-3 py-1.5 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
          >
            {t('negotiation.ackFarmerReview')}
          </button>
        </div>
      )}

      {/* FPO Margin Protection Summary */}
      {(userRole === 'fpo' || userRole === 'admin') && (
        <div
          className={`rounded-lg border p-3.5 space-y-2.5 ${
            belowFarmerPrice
              ? 'border-[#DC2626]/40 bg-[#FEF2F2]'
              : belowMinMargin
              ? 'border-[#D97706]/40 bg-[#FEF7EC]'
              : 'border-[#E2DFD7] bg-white'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1B241E]">
              <ShieldAlert className={`h-4 w-4 ${belowFarmerPrice ? 'text-[#991B1B]' : 'text-[#1B5E3A]'}`} />
              <span>{t('negotiation.marginTitle')}</span>
            </div>
            {userRole === 'fpo' && fpo && (
              <div className="flex items-center gap-1.5 text-xs">
                <label className="text-[#536058]">{t('negotiation.minMarginSetting')}</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="25"
                  value={minMarginDraft}
                  onChange={(e) => setMinMarginDraft(e.target.value)}
                  className="w-16 rounded border border-[#D4D0C5] bg-white px-1.5 py-0.5 text-xs font-mono tabular-nums"
                />
                <button
                  type="button"
                  disabled={savingMargin}
                  onClick={handleSaveMinMargin}
                  className="rounded bg-[#1B5E3A] px-2 py-0.5 text-xs text-white cursor-pointer"
                >
                  {t('negotiation.saveMargin')}
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div>
              <div className="text-[#536058]">{t('negotiation.offeredBuyerPrice')}</div>
              <div className="font-mono font-semibold text-[#1B241E] tabular-nums">{formatINR(refPrice)}/t</div>
            </div>
            <div>
              <div className="text-[#536058]">{t('negotiation.farmerContractAvg')}</div>
              <div className="font-mono font-semibold text-[#1B241E] tabular-nums">{formatINR(avgFarmerPrice)}/t</div>
            </div>
            <div>
              <div className="text-[#536058]">{t('negotiation.marginPerTonne')}</div>
              <div
                className={`font-mono font-semibold tabular-nums ${
                  belowFarmerPrice ? 'text-[#991B1B]' : belowMinMargin ? 'text-[#9A5B13]' : 'text-[#166534]'
                }`}
              >
                {formatINR(marginPerTonne)} ({marginPct}%)
              </div>
            </div>
            <div>
              <div className="text-[#536058]">{t('negotiation.marginTotal')}</div>
              <div
                className={`font-mono font-semibold tabular-nums ${
                  belowFarmerPrice ? 'text-[#991B1B]' : 'text-[#1B241E]'
                }`}
              >
                {formatINR(marginTotal)}
              </div>
            </div>
          </div>

          {belowFarmerPrice && (
            <div className="flex items-start gap-1.5 text-xs font-medium text-[#991B1B]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{t('negotiation.warnBelowFarmer')}</span>
            </div>
          )}
          {belowMinMargin && (
            <div className="flex items-start gap-1.5 text-xs font-medium text-[#9A5B13]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                {t('negotiation.warnBelowMinMargin', { pct: marginPct, min: minMarginTarget })}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Chronological Thread History */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-[#536058]">{t('negotiation.threadTitle')}</div>
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {sortedOffers.map((offer) => {
            const mine = offer.fromRole === userRole;
            return (
              <div
                key={offer.id}
                className={`rounded-lg border p-3 text-xs space-y-1.5 ${
                  offer.status === 'pending'
                    ? 'border-[#1B5E3A]/40 bg-[#E8F1EC]/50'
                    : mine
                    ? 'border-[#E2DFD7] bg-white'
                    : 'border-[#E2DFD7] bg-[#F7F6F2]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-semibold text-[#1B241E]">
                      {t('negotiation.roundShort', { round: offer.round })}
                    </span>
                    <span className="text-[#536058]">·</span>
                    <span className="font-medium text-[#1B241E]">
                      {getLocalized(offer, 'fromName', lang)} ({t(`roles.${offer.fromRole}`)})
                    </span>
                  </div>
                  <StatusLabel status={offer.status} />
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-sm font-semibold text-[#1B241E] tabular-nums">
                  <span>{formatINR(offer.pricePerTonne)} {t('common.perTonne')}</span>
                  <span className="text-[#536058] font-normal">·</span>
                  <span>{offer.quantityTonnes} {t('common.tonnes')}</span>
                  <span className="text-[#536058] font-normal">·</span>
                  <span className="font-sans text-xs font-normal text-[#536058]">
                    {t('negotiation.deliveryDate')}: {formatDate(offer.deliveryDate, lang)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#536058]">
                  <span>
                    {t(`negotiation.reasons.${offer.reasonCode}`, { defaultValue: offer.reasonCode })}
                    {offer.note ? ` — ${offer.note}` : ''}
                  </span>
                  <span className="tabular-nums">{formatDate(offer.createdAt, lang)}</span>
                </div>
                <VoiceNoteList
                  notes={voiceNotes.filter(
                    (v) => v.targetType === 'negotiation_offer' && v.targetId === offer.id
                  )}
                  targetType="negotiation_offer"
                  targetId={offer.id}
                  token={token}
                  lang={lang}
                />
              </div>
            );
          })}

          {/* Offline-queued optimistic offers */}
          {queued.map((q) => (
            <div
              key={q.clientRequestId}
              className="rounded-lg border border-dashed border-[#D97706] bg-[#FEF7EC] p-3 text-xs space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#9A5B13]">
                  <WifiOff className="h-3.5 w-3.5" />
                  {t('negotiation.sendingQueued')}
                </span>
                <span className="font-mono font-semibold text-[#1B241E] tabular-nums">
                  {formatINR(q.pricePerTonne)}/t · {q.quantityTonnes} t
                </span>
              </div>
              <div className="text-[11px] text-[#9A5B13]">
                {t(`negotiation.reasons.${q.reasonCode}`)}
                {q.note ? ` — ${q.note}` : ''}
                {q.voiceNote ? ` · ${t('voice.waitingToSend')}` : ''}
              </div>
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-[#FEF2F2] border border-[#991B1B]/20 px-3 py-2 text-xs text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Turn-based Controls */}
      {isOpen && (userRole === 'buyer' || userRole === 'fpo') && (
        <div className="border-t border-[#E2DFD7] pt-3 space-y-3">
          {iSentPending && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#536058]">
              <span>{t('negotiation.otherTurn')}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleRespond('withdraw')}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D4D0C5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEF2F2] cursor-pointer min-h-[36px]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t('negotiation.withdraw')}
              </button>
            </div>
          )}

          {isMyTurn && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRespond('accept')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B5E3A] px-4 py-2 text-sm font-medium text-white hover:bg-[#14482C] disabled:opacity-50 cursor-pointer min-h-[42px]"
                >
                  <Check className="h-4 w-4" />
                  {t('common.accept')}
                </button>
                {!isFinalRound && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowCounter((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B5E3A] bg-white px-4 py-2 text-sm font-medium text-[#1B5E3A] hover:bg-[#E8F1EC] cursor-pointer min-h-[42px]"
                  >
                    <MessageSquare className="h-4 w-4" />
                    {t('negotiation.counter')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRespond('reject')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D0C5] bg-white px-4 py-2 text-sm font-medium text-[#991B1B] hover:bg-[#FEF2F2] cursor-pointer min-h-[42px]"
                >
                  <X className="h-4 w-4" />
                  {t('common.reject')}
                </button>
                <span className="ml-auto text-xs font-medium text-[#1B5E3A]">
                  {t('negotiation.yourTurn')}
                </span>
              </div>

              {showCounter && !isFinalRound && (
                <form
                  onSubmit={handleSendCounter}
                  className="rounded-lg border border-[#D4D0C5] bg-white p-4 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-[#536058] mb-1">
                        {t('negotiation.pricePerTonne')}
                      </label>
                      <div className="flex items-start gap-1.5">
                        <input
                          type="number"
                          min="1"
                          required
                          value={priceDraft}
                          onChange={(e) => setPriceDraft(e.target.value)}
                          className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm font-mono tabular-nums min-h-[40px]"
                        />
                        <VoiceInputButton lang={lang} mode="number" onResult={(v) => setPriceDraft(v)} />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-[#536058] mb-1">
                        {t('negotiation.quantityTonnes')}
                      </label>
                      <div className="flex items-start gap-1.5">
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          required
                          value={qtyDraft}
                          onChange={(e) => setQtyDraft(e.target.value)}
                          className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm font-mono tabular-nums min-h-[40px]"
                        />
                        <VoiceInputButton lang={lang} mode="number" onResult={(v) => setQtyDraft(v)} />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-[#536058] mb-1">
                        {t('negotiation.deliveryDate')}
                      </label>
                      <input
                        type="date"
                        lang={lang}
                        required
                        value={dateDraft}
                        onChange={(e) => setDateDraft(e.target.value)}
                        className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm min-h-[40px]"
                      />
                    </div>
                  </div>

                  {/* Live mandi price + original bid price + % diff on the form */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-[#F7F6F2] px-3 py-2 text-xs text-[#3F4A43] tabular-nums">
                    <span>
                      {t('negotiation.currentBidPrice')}: <strong className="font-mono">{formatINR(bid.pricePerTonne)}/t</strong>{' '}
                      <span className={bidDiffPct < 0 ? 'text-[#991B1B]' : bidDiffPct > 0 ? 'text-[#166534]' : ''}>
                        ({bidDiffPct > 0 ? `+${bidDiffPct}` : bidDiffPct}%)
                      </span>
                    </span>
                    {mandiCmp && (
                      <span>
                        {t('mandi.modalLabel')}: <strong className="font-mono">{formatINR(mandiCmp.mandiPerTonne)}/t</strong>{' '}
                        <span
                          className={
                            mandiCmp.status === 'below'
                              ? 'text-[#991B1B]'
                              : mandiCmp.status === 'above'
                              ? 'text-[#166534]'
                              : 'text-[#9A5B13]'
                          }
                        >
                          ({mandiCmp.diffPercent > 0 ? `+${mandiCmp.diffPercent}` : mandiCmp.diffPercent}% {t('negotiation.mandiDiff')})
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[#536058] mb-1">
                        {t('negotiation.reasonLabel')}
                      </label>
                      <select
                        value={reasonCode}
                        onChange={(e) => setReasonCode(e.target.value as NegotiationReasonCode)}
                        className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm min-h-[40px]"
                      >
                        {REASON_OPTIONS.map((rc) => (
                          <option key={rc} value={rc}>
                            {t(`negotiation.reasons.${rc}`)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[#536058] mb-1">
                        {t('common.notes')}
                      </label>
                      <div className="flex items-start gap-1.5">
                        <input
                          type="text"
                          maxLength={400}
                          placeholder={t('negotiation.notePlaceholder')}
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm min-h-[40px]"
                        />
                        <VoiceInputButton lang={lang} mode="text" onResult={(v) => setNote(v)} />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-[#536058] mb-1.5">
                      {t('voice.voiceNoteLabel')}
                    </label>
                    <VoiceNoteRecorder
                      token={token}
                      value={offerVoice}
                      onChange={setOfferVoice}
                      compact
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={busy || offerVoice?.status === 'uploading'}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B5E3A] px-4 py-2 text-sm font-medium text-white hover:bg-[#14482C] disabled:opacity-50 cursor-pointer min-h-[40px]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {t('negotiation.sendCounter')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOfferVoice(null);
                        setShowCounter(false);
                      }}
                      className="rounded-lg border border-[#D4D0C5] px-4 py-2 text-sm cursor-pointer min-h-[40px]"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* Permanent audit log toggle */}
      {auditLogs.length > 0 && (
        <div className="border-t border-[#E2DFD7] pt-2.5">
          <button
            type="button"
            onClick={() => setShowAudit((v) => !v)}
            className="text-xs font-medium text-[#536058] underline cursor-pointer"
          >
            {t('negotiation.auditTitle')} ({auditLogs.length})
          </button>
          {showAudit && (
            <ul className="mt-2 space-y-1 text-[11px] text-[#536058]">
              {auditLogs.map((a) => (
                <li key={a.id} className="flex flex-wrap gap-x-2">
                  <span className="font-medium text-[#1B241E]">
                    {getLocalized(a, 'actorName', lang)} ({t(`roles.${a.actorRole}`)})
                  </span>
                  <span>
                    {t(`negotiation.audit.${a.summaryKey}`, { ...a.params, defaultValue: a.action })}
                  </span>
                  <span className="tabular-nums">· {formatDate(a.createdAt, lang)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
