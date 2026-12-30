import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Plus, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api.ts';
import {
  MILESTONE_ORDER,
  formatDate,
  formatINR,
  getCropName,
  getLocalized,
  localizeGrade,
} from '../shared/constants.ts';
import type {
  BuyerContract,
  FarmerContract,
  LangCode,
  MilestoneStage,
  NotificationRelatedType,
  TrustEntityType,
  WorkspacePayload,
} from '../shared/types.ts';
import { FillProgressBar, StatusLabel } from '../components/StatusText.tsx';
import { MilestoneTimeline } from '../components/MilestoneTimeline.tsx';
import { PriceBreakdown } from '../components/PriceBreakdown.tsx';
import { PhotoUploader } from '../components/PhotoUploader.tsx';
import { ContractViewerModal } from '../components/ContractViewerModal.tsx';
import { TrustScoreBadge } from '../components/TrustScoreBadge.tsx';
import { MandiPriceCard } from '../components/MandiPriceCard.tsx';
import { NegotiationPanel } from '../components/NegotiationPanel.tsx';
import { EvidenceGallery } from '../components/EvidenceGallery.tsx';
import { VoiceNoteRecorder, type RecordedVoiceNote } from '../components/VoiceNoteRecorder.tsx';
import { VoiceNoteList } from '../components/VoiceNotePlayer.tsx';
import { VoiceInputButton } from '../components/VoiceInputButton.tsx';
import { enqueueVoiceNote } from '../lib/voiceQueue.ts';
import { formatSyncClock } from '../components/OfflineBanner.tsx';
import type { OutboxAttachment, OutboxItem } from '../lib/offlineDb.ts';
import { enqueueOutboxAction } from '../lib/syncEngine.ts';

export function FpoDashboard({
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
  const [tab, setTab] = useState<'demands' | 'bids' | 'farmers' | 'rollup' | 'contracts' | 'logistics' | 'payments' | 'disputes'>('demands');
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  // Filters on demand board
  const [cropFilter, setCropFilter] = useState('all');
  const [searchLoc, setSearchLoc] = useState('');
  const [minQtyFilter, setMinQtyFilter] = useState('');

  // Selected demand for supply roll-up and bid builder
  const [activeDemandId, setActiveDemandId] = useState(data.demands[0]?.id || '');

  // Add farmer state + editable transliteration
  const [showAddFarmer, setShowAddFarmer] = useState(false);
  const [fName, setFName] = useState('');
  const [fNameHi, setFNameHi] = useState('');
  const [fNameTe, setFNameTe] = useState('');
  const [fVillage, setFVillage] = useState('');
  const [fVillageHi, setFVillageHi] = useState('');
  const [fVillageTe, setFVillageTe] = useState('');
  const [translitBusy, setTranslitBusy] = useState(false);
  const [fPhone, setFPhone] = useState('');
  const [fAcres, setFAcres] = useState('4');
  const [fCrop, setFCrop] = useState('rice');
  const [fLang, setFLang] = useState<LangCode>('te');

  // Request supply & farmer contract creation
  const [reqFarmerId, setReqFarmerId] = useState(data.farmers[0]?.id || '');
  const [reqQty, setReqQty] = useState('5');
  const [reqDate, setReqDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 10);
    return d.toISOString().slice(0, 10);
  });
  const [fcPrice, setFcPrice] = useState('30000');
  const [fcPlace, setFcPlace] = useState('Miryalaguda FPO Weighbridge Yard');
  const [fcAdvance, setFcAdvance] = useState('25000');

  // Bid builder
  const [selectedFcIds, setSelectedFcIds] = useState<string[]>([]);
  const [bidQty, setBidQty] = useState('');
  const [bidPrice, setBidPrice] = useState('');
  const [bidMargin, setBidMargin] = useState('4');
  const [bidNotes, setBidNotes] = useState('');

  // Logistics & milestones
  const [activeBcId, setActiveBcId] = useState(data.buyerContracts[0]?.id || '');
  const [msStage, setMsStage] = useState<MilestoneStage>('grading');
  const [msNotes, setMsNotes] = useState('');
  const [msGrade, setMsGrade] = useState('Grade A');
  const [msPhoto, setMsPhoto] = useState<string | undefined>();
  const [msVoice, setMsVoice] = useState<RecordedVoiceNote | null>(null);
  const [disputeReplyVoice, setDisputeReplyVoice] = useState<Record<string, RecordedVoiceNote | null>>({});
  const [disputeReplyBusy, setDisputeReplyBusy] = useState<string | null>(null);

  const [vehicleNo, setVehicleNo] = useState('TS-05-UB-4821');
  const [driverName, setDriverName] = useState('K. Ravi Kumar');
  const [pickupDate, setPickupDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [pickupTime, setPickupTime] = useState('07:30 AM');
  const [pickupLocation, setPickupLocation] = useState('Miryalaguda FPO Centre');
  const [grossWeight, setGrossWeight] = useState('41.2');
  const [tareWeight, setTareWeight] = useState('11.2');
  const [moisturePct, setMoisturePct] = useState('13.4');
  const [slipPhoto, setSlipPhoto] = useState<string | undefined>();

  // Contract modal, reassign & dispute resolution
  const [viewingBuyerContract, setViewingBuyerContract] = useState<BuyerContract | null>(null);
  const [viewingFarmerContract, setViewingFarmerContract] = useState<FarmerContract | null>(null);
  const [reassignChoice, setReassignChoice] = useState<Record<string, string>>({});
  const [resolveTargetId, setResolveTargetId] = useState<string | null>(null);
  const [resolveFault, setResolveFault] = useState<string>('none');
  const [resolveNote, setResolveNote] = useState('');

  useEffect(() => {
    if (!deepLinkTarget) return;
    setHighlightId(deepLinkTarget.id);
    switch (deepLinkTarget.type) {
      case 'demand':
        setTab('demands');
        setActiveDemandId(deepLinkTarget.id);
        break;
      case 'bid':
      case 'negotiation':
        setTab('bids');
        break;
      case 'buyer_contract': {
        setTab('contracts');
        const bcMatch = data.buyerContracts.find((c) => c.id === deepLinkTarget.id);
        if (bcMatch) setViewingBuyerContract(bcMatch);
        break;
      }
      case 'farmer_contract': {
        setTab('contracts');
        const fcMatch = data.farmerContracts.find((c) => c.id === deepLinkTarget.id);
        if (fcMatch) setViewingFarmerContract(fcMatch);
        break;
      }
      case 'milestone':
        setTab('logistics');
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

  const matchMap = useMemo(() => {
    const map = new Map<string, NonNullable<WorkspacePayload['fpoDemandMatches']>[number]>();
    for (const m of data.fpoDemandMatches || []) {
      map.set(m.demandId, m);
    }
    return map;
  }, [data.fpoDemandMatches]);

  // Sort matching demands first!
  const filteredDemands = useMemo(() => {
    const list = data.demands.filter((d) => {
      if (cropFilter !== 'all' && d.cropId !== cropFilter) return false;
      if (searchLoc) {
        const q = searchLoc.toLowerCase();
        const loc = `${d.deliveryLocation} ${d.deliveryLocationHi || ''} ${d.deliveryLocationTe || ''}`.toLowerCase();
        if (!loc.includes(q)) return false;
      }
      if (minQtyFilter && d.quantityTonnes < Number(minQtyFilter)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const ma = matchMap.get(a.id)?.matchScore ?? -1;
      const mb = matchMap.get(b.id)?.matchScore ?? -1;
      return mb - ma;
    });
  }, [data.demands, cropFilter, searchLoc, minQtyFilter, matchMap]);

  const activeDemand = data.demands.find((d) => d.id === activeDemandId) || data.demands[0];
  const activeCrop = data.crops.find((c) => c.id === activeDemand?.cropId);
  const activeDemandSupply = data.supplyEntries.filter((s) => s.demandId === activeDemand?.id);
  const activeDemandDeclaredTotal = activeDemandSupply.reduce((sum, s) => sum + s.declaredTonnes, 0);
  const unlinkedFarmerContracts = data.farmerContracts.filter(
    (fc) => fc.demandId === activeDemand?.id && !fc.buyerContractId && fc.status !== 'disputed'
  );
  const selectedBackingTotal = unlinkedFarmerContracts
    .filter((fc) => selectedFcIds.includes(fc.id))
    .reduce((sum, fc) => sum + fc.quantityTonnes, 0);

  async function handleAutoTransliterateFarmer() {
    setTranslitBusy(true);
    try {
      const [nRes, vRes] = await Promise.all([
        fName.trim()
          ? apiFetch<{ hi: string; te: string }>('/api/transliterate', {
              method: 'POST',
              body: JSON.stringify({ text: fName.trim() }),
            })
          : Promise.resolve({ hi: '', te: '' }),
        fVillage.trim()
          ? apiFetch<{ hi: string; te: string }>('/api/transliterate', {
              method: 'POST',
              body: JSON.stringify({ text: fVillage.trim() }),
            })
          : Promise.resolve({ hi: '', te: '' }),
      ]);
      setFNameHi(nRes.hi);
      setFNameTe(nRes.te);
      setFVillageHi(vRes.hi);
      setFVillageTe(vRes.te);
    } finally {
      setTranslitBusy(false);
    }
  }

  async function handleAddFarmer(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiFetch(
        '/api/farmers',
        {
          method: 'POST',
          body: JSON.stringify({
            fullName: fName,
            nameHi: fNameHi.trim() || undefined,
            nameTe: fNameTe.trim() || undefined,
            village: fVillage,
            villageHi: fVillageHi.trim() || undefined,
            villageTe: fVillageTe.trim() || undefined,
            district: data.user.district,
            state: data.user.state,
            phone: fPhone,
            landAcres: Number(fAcres),
            primaryCrops: [fCrop],
            preferredLanguage: fLang,
          }),
        },
        token
      );
      setShowAddFarmer(false);
      setFName('');
      setFNameHi('');
      setFNameTe('');
      setFVillage('');
      setFVillageHi('');
      setFVillageTe('');
      setFPhone('');
      await onRefresh();
      flash(t('fpo.addFarmer'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestSupply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeDemand) return;
    setError('');
    setBusy(true);
    try {
      await apiFetch(
        '/api/supply/request',
        {
          method: 'POST',
          body: JSON.stringify({
            demandId: activeDemand.id,
            farmerId: reqFarmerId || data.farmers[0]?.id,
            requestedTonnes: Number(reqQty),
            grade: activeDemand.grade,
            readyDate: reqDate,
          }),
        },
        token
      );
      await onRefresh();
      flash(t('fpo.requestSupply'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateFarmerContract(farmerId: string, qty: number) {
    if (!activeDemand) return;
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{ farmerContract: FarmerContract }>(
        '/api/farmer-contracts',
        {
          method: 'POST',
          body: JSON.stringify({
            demandId: activeDemand.id,
            farmerId,
            quantityTonnes: qty,
            pricePerTonne: Number(fcPrice) || Math.round(activeDemand.offeredPricePerTonne * 0.945),
            grade: activeDemand.grade,
            collectionDate: reqDate,
            collectionTime: '08:00 AM',
            collectionPlace: fcPlace,
            advanceAmount: Number(fcAdvance) || 0,
          }),
        },
        token
      );
      await onRefresh();
      setSelectedFcIds((prev) => [...prev, res.farmerContract.id]);
      flash(t('fpo.createFarmerContract'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitBid(e: React.FormEvent) {
    e.preventDefault();
    if (!activeDemand) return;
    setError('');
    setBusy(true);
    try {
      await apiFetch(
        '/api/bids',
        {
          method: 'POST',
          body: JSON.stringify({
            demandId: activeDemand.id,
            quantityTonnes: Number(bidQty),
            pricePerTonne: Number(bidPrice),
            fpoMarginPercent: Number(bidMargin),
            farmerContractIds: selectedFcIds,
            notes: bidNotes,
          }),
        },
        token
      );
      setSelectedFcIds([]);
      setBidQty('');
      setBidNotes('');
      await onRefresh();
      setTab('contracts');
      flash(t('status.submitted'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleDropFarmer(fcId: string) {
    setError('');
    setBusy(true);
    try {
      await apiFetch(`/api/farmer-contracts/${fcId}/drop`, { method: 'POST' }, token);
      await onRefresh();
      flash(t('status.disputed'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleReassign(fcId: string) {
    const newFarmerId = reassignChoice[fcId];
    if (!newFarmerId) return;
    setError('');
    setBusy(true);
    try {
      await apiFetch(
        `/api/farmer-contracts/${fcId}/reassign`,
        {
          method: 'PATCH',
          body: JSON.stringify({ newFarmerId }),
        },
        token
      );
      await onRefresh();
      flash(t('fpo.reassign'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMilestone(e: React.FormEvent) {
    e.preventDefault();
    const targetId = activeBcId || data.buyerContracts[0]?.id;
    if (!targetId) return;
    if (msVoice?.status === 'uploading') return;
    setError('');
    const voiceApiFields = msVoice
      ? msVoice.stagedVoiceNoteId
        ? { stagedVoiceNoteId: msVoice.stagedVoiceNoteId }
        : {
            voiceNoteDataUrl: msVoice.dataUrl,
            voiceNoteFileName: msVoice.fileName,
            voiceNoteDurationSec: msVoice.durationSec,
          }
      : {};
    const voiceAttachments: Array<Omit<OutboxAttachment, 'progress' | 'status'>> = msVoice
      ? [
          {
            id: `audio-${Date.now()}`,
            kind: 'audio',
            fileName: msVoice.fileName || 'milestone-voice.webm',
            mimeType: msVoice.mimeType || 'audio/webm',
            dataUrl: msVoice.dataUrl,
            durationSec: msVoice.durationSec,
          },
        ]
      : [];

    if (!isOnline || !token || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      await enqueueOutboxAction({
        userId: data.user.id,
        actionType: 'milestone_update',
        endpoint: '/api/milestones',
        payload: {
          buyerContractId: targetId,
          stage: msStage,
          notes: msNotes,
          qualityGradeRecorded: msStage === 'grading' ? msGrade : undefined,
          photoDataUrl: msPhoto,
        },
        attachments: voiceAttachments,
        targetId,
        labelKey: 'offline.actionLabels.milestone_update',
      });
      setMsNotes('');
      setMsPhoto(undefined);
      setMsVoice(null);
      flash(t('offline.savedOfflineToast'));
      return;
    }

    setBusy(true);
    try {
      await apiFetch(
        '/api/milestones',
        {
          method: 'POST',
          body: JSON.stringify({
            buyerContractId: targetId,
            stage: msStage,
            notes: msNotes,
            qualityGradeRecorded: msStage === 'grading' ? msGrade : undefined,
            photoDataUrl: msPhoto,
            ...voiceApiFields,
          }),
        },
        token
      );
      setMsNotes('');
      setMsPhoto(undefined);
      setMsVoice(null);
      await onRefresh();
      flash(t('fpo.recordMilestone'));
    } catch (err) {
      if (err instanceof TypeError) {
        await enqueueOutboxAction({
          userId: data.user.id,
          actionType: 'milestone_update',
          endpoint: '/api/milestones',
          payload: {
            buyerContractId: targetId,
            stage: msStage,
            notes: msNotes,
            qualityGradeRecorded: msStage === 'grading' ? msGrade : undefined,
            photoDataUrl: msPhoto,
          },
          attachments: voiceAttachments,
          targetId,
          labelKey: 'offline.actionLabels.milestone_update',
        });
        setMsNotes('');
        setMsPhoto(undefined);
        setMsVoice(null);
        flash(t('offline.savedOfflineToast'));
      } else {
        setError(err instanceof Error ? err.message : t('errors.generic'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSendDisputeVoiceNote(disputeId: string) {
    const note = disputeReplyVoice[disputeId];
    if (!note || note.status === 'uploading') return;
    const clientRequestId = `vn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await enqueueVoiceNote({
        clientRequestId,
        targetType: 'dispute',
        targetId: disputeId,
        dataUrl: note.dataUrl,
        fileName: note.fileName,
        mimeType: note.mimeType,
        durationSec: note.durationSec,
        createdAt: new Date().toISOString(),
      });
      setDisputeReplyVoice((prev) => ({ ...prev, [disputeId]: null }));
      flash(t('voice.waitingToSend'));
      return;
    }
    setDisputeReplyBusy(disputeId);
    try {
      await apiFetch(
        '/api/voice-notes',
        {
          method: 'POST',
          body: JSON.stringify({
            targetType: 'dispute',
            targetId: disputeId,
            stagedVoiceNoteId: note.stagedVoiceNoteId,
            dataUrl: note.stagedVoiceNoteId ? undefined : note.dataUrl,
            fileName: note.fileName,
            durationSec: note.durationSec,
            clientRequestId,
          }),
        },
        token
      );
      setDisputeReplyVoice((prev) => ({ ...prev, [disputeId]: null }));
      await onRefresh();
      flash(t('voice.voiceNoteLabel'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/failed to fetch|network|offline/i.test(msg)) {
        await enqueueVoiceNote({
          clientRequestId,
          targetType: 'dispute',
          targetId: disputeId,
          dataUrl: note.dataUrl,
          fileName: note.fileName,
          mimeType: note.mimeType,
          durationSec: note.durationSec,
          createdAt: new Date().toISOString(),
        });
        setDisputeReplyVoice((prev) => ({ ...prev, [disputeId]: null }));
        flash(t('voice.waitingToSend'));
      } else {
        setError(msg || t('errors.generic'));
      }
    } finally {
      setDisputeReplyBusy(null);
    }
  }

  async function handleSaveShipment(e: React.FormEvent) {
    e.preventDefault();
    const targetId = activeBcId || data.buyerContracts[0]?.id;
    if (!targetId) return;
    setError('');
    setBusy(true);
    const net = Math.max(0.1, Number((Number(grossWeight) - Number(tareWeight)).toFixed(2)));
    try {
      await apiFetch(
        '/api/shipments',
        {
          method: 'POST',
          body: JSON.stringify({
            buyerContractId: targetId,
            pickupDate,
            pickupTime,
            pickupLocation,
            vehicleNumber: vehicleNo,
            driverName,
            grossWeightTonnes: Number(grossWeight),
            tareWeightTonnes: Number(tareWeight),
            netWeightTonnes: net,
            qualityGrade: msGrade,
            moisturePercent: Number(moisturePct),
            weighbridgeDataUrl: slipPhoto,
          }),
        },
        token
      );
      setSlipPhoto(undefined);
      await onRefresh();
      flash(t('fpo.saveLogistics'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisputeStatus(
    id: string,
    status: 'in_review' | 'resolved',
    fault?: { entityId: string; entityType: TrustEntityType },
    resolutionNote?: string
  ) {
    setError('');
    try {
      await apiFetch(
        `/api/disputes/${id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status,
            resolutionNote: resolutionNote || undefined,
            resolvedAgainstEntityId: fault?.entityId,
            resolvedAgainstType: fault?.entityType,
          }),
        },
        token
      );
      setResolveTargetId(null);
      setResolveFault('none');
      setResolveNote('');
      await onRefresh();
      flash(t(`status.${status}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    }
  }

  const totalReceivedFromBuyer = data.payments
    .filter((p) => p.escrowStatus === 'released')
    .reduce((sum, p) => sum + p.totalAmount, 0);
  const totalFarmerPayouts = data.payments.reduce((sum, p) => sum + p.farmerShareTotal, 0);
  const totalFpoMargin = data.payments.reduce((sum, p) => sum + p.fpoMarginTotal, 0);

  const fpoNeedsResponseCount = data.bids.filter((b) => {
    const neg = data.negotiations.find((n) => n.bidId === b.id);
    return neg && neg.status === 'open' && (neg.awaitingRole === 'fpo' || neg.requiresFarmerReview);
  }).length;

  const sortedFpoBids = [...data.bids].sort((a, b) => {
    const na = data.negotiations.find((n) => n.bidId === a.id);
    const nb = data.negotiations.find((n) => n.bidId === b.id);
    const aScore = na && na.status === 'open' && na.awaitingRole === 'fpo' ? 2 : na?.requiresFarmerReview ? 1 : 0;
    const bScore = nb && nb.status === 'open' && nb.awaitingRole === 'fpo' ? 2 : nb?.requiresFarmerReview ? 1 : 0;
    if (bScore !== aScore) return bScore - aScore;
    return (nb?.updatedAt || b.createdAt).localeCompare(na?.updatedAt || a.createdAt);
  });

  const tabs: Array<{ key: typeof tab; label: string }> = [
    { key: 'demands', label: t('fpo.demandBoard') },
    {
      key: 'bids',
      label:
        fpoNeedsResponseCount > 0
          ? `${t('negotiation.bidsTab')} (${fpoNeedsResponseCount})`
          : `${t('negotiation.bidsTab')} (${data.bids.length})`,
    },
    { key: 'farmers', label: `${t('fpo.memberFarmers')} (${data.farmers.length})` },
    { key: 'rollup', label: t('fpo.supplyRollup') },
    { key: 'contracts', label: t('nav.contracts') },
    { key: 'logistics', label: t('fpo.logisticsTitle') },
    { key: 'payments', label: t('nav.payments') },
    { key: 'disputes', label: t('nav.disputes') },
  ];

  const myFpo = data.fpos.find((f) => f.id === data.user.fpoId);
  const myFpoName = myFpo
    ? getLocalized(myFpo, 'name', lang)
    : getLocalized(data.user, 'organizationName', lang);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#1B241E]">{t('fpo.title')}</h1>
        <p className="text-sm text-[#536058] mt-1 flex flex-wrap items-center gap-2">
          <span>{myFpoName} · {t('fpo.subtitle')}</span>
          {lastSyncedAt && (
            <span className="text-xs text-[#1B5E3A] bg-[#EEF5F0] border border-[#D4E6DA] rounded-full px-2 py-0.5">
              {t('offline.lastUpdated', { time: formatSyncClock(lastSyncedAt) })}
            </span>
          )}
        </p>
      </div>

      {/* Sub-navigation */}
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

      {/* Demand Board (sorted by smart match!) */}
      {tab === 'demands' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={cropFilter}
              onChange={(e) => setCropFilter(e.target.value)}
              className="rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="all">{t('common.allCrops')}</option>
              {data.crops.map((c) => (
                <option key={c.id} value={c.id}>{getCropName(c, lang)}</option>
              ))}
            </select>
            <input
              type="text"
              placeholder={t('common.location')}
              value={searchLoc}
              onChange={(e) => setSearchLoc(e.target.value)}
              className="rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm min-h-[42px]"
            />
            <input
              type="number"
              placeholder={t('common.minQty')}
              value={minQtyFilter}
              onChange={(e) => setMinQtyFilter(e.target.value)}
              className="rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm min-h-[42px]"
            />
          </div>

          <p className="text-xs text-[#536058]">{t('fpo.demandMatched')}</p>

          <div className="space-y-4">
            {filteredDemands.map((d) => {
              const crop = data.crops.find((c) => c.id === d.cropId);
              const mySupplied = data.supplyEntries
                .filter((s) => s.demandId === d.id)
                .reduce((sum, s) => sum + s.declaredTonnes, 0);
              const match = matchMap.get(d.id);
              return (
                <div key={d.id} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#536058]">
                        <span>{d.code}</span>
                        <span>·</span>
                        <span>{getLocalized(d, 'buyerName', lang)}</span>
                        <span>·</span>
                        <span>{localizeGrade(d.grade, lang)}</span>
                        {match?.isGoodMatch && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#1B5E3A]/25 bg-[#ECFDF5] px-2 py-0.5 font-sans text-[11px] font-semibold text-[#166534]">
                            <Sparkles className="h-3 w-3" />
                            {t('matching.goodMatch')} ({match.matchScore}%)
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg font-semibold text-[#1B241E]">
                        {getCropName(crop, lang)} — {d.quantityTonnes} {t('common.tonnesFull')}
                      </h3>
                      <p className="text-xs text-[#536058]">
                        {getLocalized(d, 'deliveryLocation', lang)} · {t('common.deliveryDate')}: {formatDate(d.deliveryDate, lang)}
                      </p>
                      {match && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {match.reasons.map((r) => (
                            <span
                              key={r.key}
                              className="rounded-md border border-[#E2DFD7] bg-[#F7F6F2] px-2 py-0.5 text-[11px] text-[#536058] tabular-nums"
                            >
                              {t(`matching.${r.key}`, r.params)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="text-right space-y-1">
                      <StatusLabel status={d.status} />
                      <div className="font-mono text-sm font-semibold tabular-nums">
                        {formatINR(d.offeredPricePerTonne)} {t('common.perTonne')}
                      </div>
                    </div>
                  </div>
                  <FillProgressBar
                    committed={mySupplied}
                    total={d.quantityTonnes}
                    label={`${t('fpo.runningTotal')}: ${mySupplied} / ${d.quantityTonnes} ${t('common.tonnes')}`}
                  />
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveDemandId(d.id);
                        setBidPrice(String(d.offeredPricePerTonne));
                        setFcPrice(String(Math.round(d.offeredPricePerTonne * 0.945)));
                        setTab('rollup');
                      }}
                      className="rounded-lg bg-[#1B5E3A] px-4 py-2 text-sm font-medium text-white hover:bg-[#14482C] cursor-pointer"
                    >
                      {t('fpo.supplyRollup')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Member Farmers with Trust Score */}
      {tab === 'farmers' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowAddFarmer((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1B5E3A] px-4 py-2.5 text-sm font-medium text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{t('fpo.addFarmer')}</span>
            </button>
          </div>
          {showAddFarmer && (
            <form onSubmit={handleAddFarmer} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder={t('auth.fullName')}
                  value={fName}
                  onChange={(e) => setFName(e.target.value)}
                  onBlur={() => {
                    if (fName.trim() && !fNameHi && !fNameTe) void handleAutoTransliterateFarmer();
                  }}
                  className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder={t('common.location')}
                  value={fVillage}
                  onChange={(e) => setFVillage(e.target.value)}
                  onBlur={() => {
                    if (fVillage.trim() && !fVillageHi && !fVillageTe) void handleAutoTransliterateFarmer();
                  }}
                  className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm"
                />
                <input type="tel" required placeholder={t('auth.phone')} value={fPhone} onChange={(e) => setFPhone(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm font-mono" />
                <input type="number" step="0.5" min="0.5" required placeholder={t('auth.landAcres')} value={fAcres} onChange={(e) => setFAcres(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                <select value={fCrop} onChange={(e) => setFCrop(e.target.value)} className="rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm">
                  {data.crops.map((c) => <option key={c.slug} value={c.slug}>{getCropName(c, lang)}</option>)}
                </select>
                <select value={fLang} onChange={(e) => setFLang(e.target.value as LangCode)} className="rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm">
                  <option value="te">తెలుగు</option>
                  <option value="hi">हिन्दी</option>
                  <option value="en">English</option>
                </select>
              </div>

              <div className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1B241E]">{t('translit.previewTitle')}</span>
                  <button
                    type="button"
                    disabled={translitBusy}
                    onClick={handleAutoTransliterateFarmer}
                    className="inline-flex items-center gap-1 rounded-md border border-[#1B5E3A]/30 bg-white px-2.5 py-1 text-xs font-medium text-[#1B5E3A] cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    {translitBusy ? t('translit.transliterating') : t('translit.autoBtn')}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input type="text" placeholder={`${t('auth.fullName')} (${t('translit.hiLabel')})`} value={fNameHi} onChange={(e) => setFNameHi(e.target.value)} className="rounded border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs" />
                  <input type="text" placeholder={`${t('auth.fullName')} (${t('translit.teLabel')})`} value={fNameTe} onChange={(e) => setFNameTe(e.target.value)} className="rounded border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs" />
                  <input type="text" placeholder={`${t('common.location')} (${t('translit.hiLabel')})`} value={fVillageHi} onChange={(e) => setFVillageHi(e.target.value)} className="rounded border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs" />
                  <input type="text" placeholder={`${t('common.location')} (${t('translit.teLabel')})`} value={fVillageTe} onChange={(e) => setFVillageTe(e.target.value)} className="rounded border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs" />
                </div>
              </div>

              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="rounded-lg bg-[#1B5E3A] px-4 py-2 text-sm font-medium text-white cursor-pointer">{t('common.save')}</button>
                <button type="button" onClick={() => setShowAddFarmer(false)} className="rounded-lg border border-[#D4D0C5] px-4 py-2 text-sm cursor-pointer">{t('common.cancel')}</button>
              </div>
            </form>
          )}
          <div className="rounded-xl border border-[#E2DFD7] bg-white overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2DFD7] bg-[#F7F6F2] text-xs font-medium text-[#536058]">
                <tr>
                  <th className="px-4 py-3">{t('auth.fullName')}</th>
                  <th className="px-4 py-3">{t('common.location')}</th>
                  <th className="px-4 py-3">{t('common.trustScore')}</th>
                  <th className="px-4 py-3">{t('auth.phone')}</th>
                  <th className="px-4 py-3 text-right">{t('common.acres')}</th>
                  <th className="px-4 py-3">{t('common.crop')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2DFD7]">
                {data.farmers.map((f) => {
                  const farmerName = getLocalized(f, 'name', lang);
                  const trustRec = data.trustScores.find((r) => r.entityId === f.id && r.entityType === 'farmer');
                  return (
                    <tr key={f.id}>
                      <td className="px-4 py-3 font-medium">{farmerName}</td>
                      <td className="px-4 py-3 text-[#536058]">
                        {getLocalized(f, 'village', lang)}, {getLocalized(f, 'district', lang)}
                      </td>
                      <td className="px-4 py-3">
                        <TrustScoreBadge
                          score={f.trustScore}
                          completedContracts={f.completedContracts}
                          entityName={farmerName}
                          entityId={f.id}
                          entityType="farmer"
                          record={trustRec}
                          events={data.trustScoreEvents}
                          lang={lang}
                        />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{f.phone}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{f.landAcres}</td>
                      <td className="px-4 py-3 text-xs">
                        {f.primaryCrops.map((slug) => t(`crops.${slug}`, { defaultValue: slug })).join(', ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Supply Roll-up & Bid Builder with Mandi Price Comparison */}
      {tab === 'rollup' && activeDemand && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <label className="block text-xs text-[#536058] mb-1">{t('buyer.myReqs')}</label>
                <select
                  value={activeDemand.id}
                  onChange={(e) => {
                    setActiveDemandId(e.target.value);
                    setSelectedFcIds([]);
                  }}
                  className="rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm font-medium min-h-[40px]"
                >
                  {data.demands.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {getCropName(data.crops.find((c) => c.id === d.cropId), lang)} ({d.quantityTonnes} {t('common.tonnes')})
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-right font-mono text-sm">
                <div className="text-xs text-[#536058]">{t('fpo.runningTotal')}</div>
                <strong className="text-lg text-[#1B5E3A] tabular-nums">
                  {activeDemandDeclaredTotal} / {activeDemand.quantityTonnes} {t('common.tonnes')}
                </strong>
              </div>
            </div>
            <FillProgressBar
              committed={activeDemandDeclaredTotal}
              total={activeDemand.quantityTonnes}
              label={t('common.committedOf', { committed: activeDemandDeclaredTotal, total: activeDemand.quantityTonnes })}
            />

            {activeCrop && (
              <MandiPriceCard
                cropSlug={activeCrop.slug}
                contractPricePerTonne={Number(fcPrice || activeDemand.offeredPricePerTonne * 0.945)}
                mandiPrices={data.mandiPrices}
                preferredDistrict={myFpo?.district}
                lang={lang}
                compact
              />
            )}

            {/* Request supply from member farmer (localized dropdown!) */}
            <form onSubmit={handleRequestSupply} className="grid grid-cols-1 sm:grid-cols-4 gap-3 border-t border-[#E2DFD7] pt-4">
              <select value={reqFarmerId} onChange={(e) => setReqFarmerId(e.target.value)} className="rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm">
                {data.farmers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {getLocalized(f, 'name', lang)} ({getLocalized(f, 'village', lang)})
                  </option>
                ))}
              </select>
              <input type="number" step="0.5" min="0.5" value={reqQty} onChange={(e) => setReqQty(e.target.value)} placeholder={t('common.tonnesFull')} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
              <input type="date" lang={lang} value={reqDate} onChange={(e) => setReqDate(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
              <button type="submit" disabled={busy} className="rounded-lg bg-[#1B5E3A] px-4 py-2 text-sm font-medium text-white cursor-pointer">
                {t('fpo.requestSupply')}
              </button>
            </form>

            {/* Member declarations table */}
            <div className="overflow-x-auto border-t border-[#E2DFD7] pt-3">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-[#536058] border-b border-[#E2DFD7]">
                  <tr>
                    <th className="py-2 pr-3">{t('roles.farmer')}</th>
                    <th className="py-2 pr-3 text-right">{t('status.requested')}</th>
                    <th className="py-2 pr-3 text-right">{t('status.declared')}</th>
                    <th className="py-2 pr-3">{t('common.date')}</th>
                    <th className="py-2 pr-3">{t('common.status')}</th>
                    <th className="py-2 text-right">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2DFD7]">
                  {activeDemandSupply.map((s) => {
                    const farmer = data.farmers.find((f) => f.id === s.farmerId);
                    const qtyForContract = s.declaredTonnes > 0 ? s.declaredTonnes : s.requestedTonnes;
                    return (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-3 font-medium">
                          <div>{farmer ? getLocalized(farmer, 'name', lang) : '—'}</div>
                          <VoiceNoteList
                            notes={(data.voiceNotes || []).filter(
                              (v) => v.targetType === 'supply_entry' && v.targetId === s.id
                            )}
                            targetType="supply_entry"
                            targetId={s.id}
                            token={token}
                            lang={lang}
                          />
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{s.requestedTonnes} {t('common.tonnes')}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums font-semibold text-[#1B5E3A]">{s.declaredTonnes} {t('common.tonnes')}</td>
                        <td className="py-2.5 pr-3 text-xs text-[#536058] tabular-nums">{formatDate(s.readyDate, lang)}</td>
                        <td className="py-2.5 pr-3"><StatusLabel status={s.status} /></td>
                        <td className="py-2.5 text-right">
                          {s.status !== 'contracted' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleCreateFarmerContract(s.farmerId, qtyForContract)}
                              className="text-xs font-medium text-[#1B5E3A] underline cursor-pointer whitespace-nowrap"
                            >
                              {t('fpo.createFarmerContract')}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bid Builder enforcing linked quantity rule + mandi comparison */}
          <form onSubmit={handleSubmitBid} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
            <h2 className="text-lg font-semibold text-[#1B241E]">{t('fpo.buildBid')}</h2>
            <div className="space-y-2">
              <div className="text-xs font-medium text-[#536058]">{t('fpo.selectContracts')}</div>
              {unlinkedFarmerContracts.length === 0 ? (
                <p className="text-sm text-[#536058]">{t('common.noData')}</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {unlinkedFarmerContracts.map((fc) => {
                    const farmer = data.farmers.find((f) => f.id === fc.farmerId);
                    const checked = selectedFcIds.includes(fc.id);
                    return (
                      <label
                        key={fc.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border p-3 text-sm cursor-pointer ${
                          checked ? 'border-[#1B5E3A] bg-[#E8F1EC]/60' : 'border-[#E2DFD7]'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedFcIds((prev) =>
                                checked ? prev.filter((id) => id !== fc.id) : [...prev, fc.id]
                              )
                            }
                          />
                          <span>{farmer ? getLocalized(farmer, 'name', lang) : fc.contractCode}</span>
                        </div>
                        <span className="font-mono tabular-nums font-medium">{fc.quantityTonnes} {t('common.tonnes')}</span>
                      </label>
                    );
                  })}
                </div>
              )}
              <div className="text-xs font-medium flex items-center gap-2 pt-1">
                <span>
                  {t('fpo.selectedTotal')}: <strong className="font-mono">{selectedBackingTotal} {t('common.tonnes')}</strong>
                </span>
                {Number(bidQty || 0) > 0 && (
                  selectedBackingTotal >= Number(bidQty) ? (
                    <span className="inline-flex items-center gap-1 text-[#166534]">
                      <Check className="h-3.5 w-3.5" /> {t('fpo.backingOk')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#991B1B]">
                      <AlertTriangle className="h-3.5 w-3.5" /> {t('fpo.backingShort')}
                    </span>
                  )
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[#536058] mb-1">{t('fpo.bidQty')}</label>
                <input type="number" step="0.5" min="1" required value={bidQty} onChange={(e) => setBidQty(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs text-[#536058] mb-1">{t('fpo.bidPrice')}</label>
                <input type="number" min="100" required value={bidPrice} onChange={(e) => setBidPrice(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs text-[#536058] mb-1">{t('fpo.marginPct')}</label>
                <input type="number" step="0.5" min="0" max="15" required value={bidMargin} onChange={(e) => setBidMargin(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
              </div>
            </div>

            {activeCrop && Number(bidPrice || 0) > 0 && (
              <MandiPriceCard
                cropSlug={activeCrop.slug}
                contractPricePerTonne={Number(bidPrice)}
                mandiPrices={data.mandiPrices}
                preferredDistrict={myFpo?.district}
                lang={lang}
                compact
              />
            )}

            <input type="text" placeholder={t('common.notes')} value={bidNotes} onChange={(e) => setBidNotes(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
            <button
              type="submit"
              disabled={busy || selectedFcIds.length === 0 || selectedBackingTotal < Number(bidQty || 0)}
              className="rounded-lg bg-[#1B5E3A] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#14482C] disabled:opacity-50 cursor-pointer"
            >
              {t('common.submit')}
            </button>
          </form>
        </div>
      )}

      {/* Two-Way Bids & Negotiation Tab (needs-response sorted first!) */}
      {tab === 'bids' && (
        <div className="space-y-4">
          {sortedFpoBids.length === 0 ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-6 text-sm text-[#536058]">
              {t('negotiation.emptyBids')}
            </div>
          ) : (
            sortedFpoBids.map((b) => {
              const demand = data.demands.find((d) => d.id === b.demandId);
              const crop = data.crops.find((c) => c.id === demand?.cropId);
              const buyer = demand ? data.buyers.find((u) => u.id === demand.buyerUserId) : undefined;
              const neg = data.negotiations.find((n) => n.bidId === b.id);
              const offers = data.negotiationOffers.filter((o) => o.bidId === b.id);
              const auditLogs = data.negotiationAuditLogs.filter((a) => a.bidId === b.id);
              const needsResponse = Boolean(neg && neg.status === 'open' && neg.awaitingRole === 'fpo');
              return (
                <div
                  key={b.id}
                  className={`rounded-xl border bg-white p-5 space-y-4 ${
                    needsResponse ? 'border-[#1B5E3A]/50' : 'border-[#E2DFD7]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#536058] font-mono">
                        <span>{demand?.code} · {getCropName(crop, lang)}</span>
                        {needsResponse && (
                          <span className="rounded bg-[#FEF7EC] px-2 py-0.5 font-sans font-semibold text-[#9A5B13]">
                            {t('negotiation.needsResponse')}
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg font-semibold text-[#1B241E]">
                        {buyer ? getLocalized(buyer, 'organizationName', lang) !== '—' ? getLocalized(buyer, 'organizationName', lang) : getLocalized(buyer, 'name', lang) : '—'}
                      </h3>
                      <div className="text-xs text-[#536058]">
                        {demand ? getLocalized(demand, 'deliveryLocation', lang) : getLocalized(b, 'location', lang)}
                      </div>
                    </div>
                    <div className="text-right space-y-1">
                      <StatusLabel status={b.status} />
                      <div className="font-mono text-sm font-semibold tabular-nums">
                        {b.quantityTonnes} {t('common.tonnes')} · {formatINR(b.pricePerTonne)} {t('common.perTonne')}
                      </div>
                    </div>
                  </div>

                  {crop && (
                    <MandiPriceCard
                      cropSlug={crop.slug}
                      contractPricePerTonne={offers[offers.length - 1]?.pricePerTonne ?? b.pricePerTonne}
                      mandiPrices={data.mandiPrices}
                      preferredDistrict={myFpo?.district}
                      lang={lang}
                      compact
                    />
                  )}

                  <NegotiationPanel
                    bid={b}
                    demand={demand}
                    crop={crop}
                    fpo={myFpo}
                    farmerContracts={data.farmerContracts}
                    negotiation={neg}
                    offers={offers}
                    auditLogs={auditLogs}
                    voiceNotes={data.voiceNotes || []}
                    mandiPrices={data.mandiPrices}
                    userRole="fpo"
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

      {/* Two-Level Contract Manager */}
      {tab === 'contracts' && (
        <div className="space-y-5">
          {data.buyerContracts.map((bc) => {
            const linked = data.farmerContracts.filter((fc) => fc.buyerContractId === bc.id);
            const activeBacked = linked
              .filter((fc) => fc.status !== 'disputed')
              .reduce((sum, fc) => sum + fc.quantityTonnes, 0);
            const gap = Math.max(0, Number((bc.quantityTonnes - activeBacked).toFixed(2)));
            const crop = data.crops.find((c) => c.id === bc.cropId);
            return (
              <div key={bc.id} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono text-[#536058]">{bc.contractCode} · {getCropName(crop, lang)}</div>
                    <h3 className="text-lg font-semibold text-[#1B241E]">
                      {bc.quantityTonnes} {t('common.tonnes')} · {formatINR(bc.buyerPricePerTonne)} {t('common.perTonne')}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusLabel status={bc.status} />
                    <button
                      type="button"
                      onClick={() => setViewingBuyerContract(bc)}
                      className="text-sm font-medium text-[#1B5E3A] underline cursor-pointer"
                    >
                      {t('common.viewContract')}
                    </button>
                  </div>
                </div>

                {gap > 0 ? (
                  <div className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B] flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{t('common.gapWarning', { backed: activeBacked, required: bc.quantityTonnes, gap })}</span>
                  </div>
                ) : (
                  <div className="text-xs font-medium text-[#166534] flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5" /> {t('common.fullyBacked', { backed: activeBacked })}
                  </div>
                )}

                <div className="divide-y divide-[#E2DFD7] border-t border-[#E2DFD7]">
                  {linked.map((fc) => {
                    const farmer = data.farmers.find((f) => f.id === fc.farmerId);
                    return (
                      <div key={fc.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <span className="font-mono text-xs text-[#536058]">{fc.contractCode}</span>
                          <span className="font-medium text-[#1B241E]">
                            {farmer ? getLocalized(farmer, 'name', lang) : '—'}
                          </span>
                          <span className="font-mono tabular-nums">{fc.quantityTonnes} {t('common.tonnes')}</span>
                          <StatusLabel status={fc.status} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button type="button" onClick={() => setViewingFarmerContract(fc)} className="text-xs text-[#1B5E3A] underline cursor-pointer">
                            {t('common.viewContract')}
                          </button>
                          {fc.status !== 'disputed' && fc.status !== 'completed' && (
                            <button type="button" onClick={() => handleDropFarmer(fc.id)} className="text-xs text-[#991B1B] underline cursor-pointer">
                              {t('fpo.simulateDropout')}
                            </button>
                          )}
                          {fc.status === 'disputed' && (
                            <div className="flex items-center gap-1.5">
                              <select
                                value={reassignChoice[fc.id] || ''}
                                onChange={(e) => setReassignChoice((prev) => ({ ...prev, [fc.id]: e.target.value }))}
                                className="rounded border border-[#D4D0C5] bg-white px-2 py-1 text-xs"
                              >
                                <option value="">{t('fpo.reassign')}</option>
                                {data.farmers.filter((f) => f.id !== fc.farmerId).map((f) => (
                                  <option key={f.id} value={f.id}>{getLocalized(f, 'name', lang)}</option>
                                ))}
                              </select>
                              <button type="button" onClick={() => handleReassign(fc.id)} className="rounded bg-[#1B5E3A] px-2.5 py-1 text-xs text-white cursor-pointer">
                                {t('common.save')}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Collection, Weighbridge & Milestones */}
      {tab === 'logistics' && (
        <div className="space-y-5">
          <div className="flex items-center gap-3">
            <select
              value={activeBcId}
              onChange={(e) => setActiveBcId(e.target.value)}
              className="rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm font-medium min-h-[42px]"
            >
              {data.buyerContracts.map((bc) => (
                <option key={bc.id} value={bc.id}>
                  {bc.contractCode} ({bc.quantityTonnes} {t('common.tonnes')})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form onSubmit={handleAddMilestone} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
              <h2 className="text-base font-semibold">{t('fpo.recordMilestone')}</h2>
              <div className="grid grid-cols-2 gap-3">
                <select value={msStage} onChange={(e) => setMsStage(e.target.value as MilestoneStage)} className="rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm">
                  {MILESTONE_ORDER.map((s) => <option key={s} value={s}>{t(`stages.${s}`)}</option>)}
                </select>
                <select value={msGrade} onChange={(e) => setMsGrade(e.target.value)} className="rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm">
                  <option value="Grade A">{localizeGrade('Grade A', lang)}</option>
                  <option value="Grade B">{localizeGrade('Grade B', lang)}</option>
                  <option value="Export Grade">{localizeGrade('Export Grade', lang)}</option>
                </select>
              </div>
              <div className="flex items-start gap-1.5">
                <textarea rows={2} placeholder={t('common.notes')} value={msNotes} onChange={(e) => setMsNotes(e.target.value)} className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                <VoiceInputButton lang={lang} mode="text" onResult={(v) => setMsNotes((prev) => (prev ? `${prev} ${v}` : v))} />
              </div>
              <div className="space-y-1">
                <label className="block text-xs text-[#536058]">{t('voice.voiceNoteLabel')}</label>
                <VoiceNoteRecorder token={token} value={msVoice} onChange={setMsVoice} compact />
              </div>
              <PhotoUploader value={msPhoto} onChange={setMsPhoto} />
              <button type="submit" disabled={busy || msVoice?.status === 'uploading'} className="rounded-lg bg-[#1B5E3A] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50 cursor-pointer">
                {t('common.save')}
              </button>
            </form>

            <form onSubmit={handleSaveShipment} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold">{t('fpo.logisticsTitle')}</h2>
              <div className="grid grid-cols-2 gap-3">
                <input type="text" placeholder={t('fpo.vehicleNo')} value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm font-mono" />
                <input type="text" placeholder={t('fpo.driverName')} value={driverName} onChange={(e) => setDriverName(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                <input type="date" lang={lang} value={pickupDate} onChange={(e) => setPickupDate(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                <input type="text" placeholder={t('fpo.pickupTime')} value={pickupTime} onChange={(e) => setPickupTime(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                <input type="number" step="0.01" placeholder={t('fpo.grossWeight')} value={grossWeight} onChange={(e) => setGrossWeight(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                <input type="number" step="0.01" placeholder={t('fpo.tareWeight')} value={tareWeight} onChange={(e) => setTareWeight(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                <input type="text" placeholder={t('fpo.pickupPlace')} value={pickupLocation} onChange={(e) => setPickupLocation(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
                <input type="number" step="0.1" placeholder={t('fpo.moisturePct')} value={moisturePct} onChange={(e) => setMoisturePct(e.target.value)} className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm" />
              </div>
              <PhotoUploader label={t('fpo.weighbridgeSlip')} value={slipPhoto} onChange={setSlipPhoto} />
              <button type="submit" disabled={busy} className="rounded-lg bg-[#1B5E3A] px-5 py-2.5 text-sm font-medium text-white cursor-pointer">
                {t('fpo.saveLogistics')}
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-[#E2DFD7] bg-white p-5">
            <MilestoneTimeline
              milestones={data.milestones.filter((m) => m.buyerContractId === (activeBcId || data.buyerContracts[0]?.id))}
              lang={lang}
              voiceNotes={data.voiceNotes || []}
              token={token}
            />
          </div>
        </div>
      )}

      {/* Open Payments Ledger */}
      {tab === 'payments' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-y border-[#E2DFD7] py-4">
            <div>
              <div className="text-xs text-[#536058]">{t('fpo.receivedFromBuyer')}</div>
              <div className="font-mono text-2xl font-semibold tabular-nums">{formatINR(totalReceivedFromBuyer)}</div>
            </div>
            <div>
              <div className="text-xs text-[#536058]">{t('fpo.paidToFarmers')}</div>
              <div className="font-mono text-2xl font-semibold text-[#1B5E3A] tabular-nums">{formatINR(totalFarmerPayouts)}</div>
            </div>
            <div>
              <div className="text-xs text-[#536058]">{t('fpo.visibleMargin')}</div>
              <div className="font-mono text-2xl font-semibold text-[#9A5B13] tabular-nums">{formatINR(totalFpoMargin)}</div>
            </div>
          </div>

          {data.buyerContracts.map((bc) => {
            const pay = data.payments.find((p) => p.buyerContractId === bc.id);
            const splits = data.paymentSplits.filter((s) => s.buyerContractId === bc.id);
            return (
              <div key={bc.id} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-[#1B241E]">{bc.contractCode}</h3>
                  <StatusLabel status={pay?.escrowStatus || 'pending'} />
                </div>
                <PriceBreakdown
                  quantityTonnes={bc.quantityTonnes}
                  buyerPricePerTonne={bc.buyerPricePerTonne}
                  fpoMarginPercent={bc.fpoMarginPercent}
                  platformFeePercent={bc.platformFeePercent}
                />
                {splits.length > 0 && (
                  <div className="divide-y divide-[#E2DFD7] border-t border-[#E2DFD7] text-xs">
                    {splits.map((s) => (
                      <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                        <span>
                          {getLocalized(s, 'recipientName', lang)}{' '}
                          <span className="text-[#536058]">
                            ({s.recipientType === 'platform' ? t('app.name') : t(`roles.${s.recipientType}`)})
                          </span>
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="font-mono tabular-nums">{formatINR(s.amount)}</span>
                          <StatusLabel status={s.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Disputes with private evidence gallery, counter-evidence upload & trust scoring */}
      {tab === 'disputes' && (
        <div className="space-y-3">
          {data.disputes.length === 0 ? (
            <p className="text-sm text-[#536058]">{t('common.noData')}</p>
          ) : (
            data.disputes.map((d) => {
              const bc = data.buyerContracts.find((c) => c.id === d.buyerContractId);
              const buyer = bc ? data.buyers.find((b) => b.id === bc.buyerUserId) : undefined;
              const fpo = bc ? data.fpos.find((f) => f.id === bc.fpoId) : undefined;
              const disputeEv = (data.disputeEvidence || []).filter((e) => e.disputeId === d.id);
              const isHighlighted = highlightId === d.id;
              return (
                <div
                  key={d.id}
                  className={`rounded-xl border bg-white p-4 space-y-2.5 transition-colors ${
                    isHighlighted ? 'border-[#1B5E3A] ring-2 ring-[#1B5E3A]/30' : 'border-[#E2DFD7]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-sm">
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
                  <div className="space-y-2 rounded-lg border border-[#E2DFD7] bg-[#FBFAF7] p-2.5">
                    <VoiceNoteRecorder
                      token={token}
                      compact
                      value={disputeReplyVoice[d.id] || null}
                      onChange={(note) =>
                        setDisputeReplyVoice((prev) => ({ ...prev, [d.id]: note }))
                      }
                    />
                    {disputeReplyVoice[d.id] && (
                      <button
                        type="button"
                        disabled={
                          disputeReplyBusy === d.id ||
                          disputeReplyVoice[d.id]?.status === 'uploading'
                        }
                        onClick={() => void handleSendDisputeVoiceNote(d.id)}
                        className="rounded-lg bg-[#1B5E3A] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
                      >
                        {disputeReplyBusy === d.id ? t('voice.uploading') : t('voice.sendVoiceNote')}
                      </button>
                    )}
                  </div>
                  <EvidenceGallery
                    disputeId={d.id}
                    initialEvidence={disputeEv}
                    token={token}
                    lang={lang}
                    canUpload
                    isCounterEvidence
                    onUploaded={onRefresh}
                  />
                  {(() => {
                    const linkedBid = data.bids.find((b) => b.buyerContractId === d.buyerContractId);
                    const auditHistory = linkedBid
                      ? data.negotiationAuditLogs.filter((a) => a.bidId === linkedBid.id)
                      : [];
                    if (auditHistory.length === 0) return null;
                    return (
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
                    );
                  })()}
                  {d.resolutionNote && (
                    <p className="text-xs text-[#536058] bg-[#F7F6F2] rounded px-3 py-1.5">
                      {t('fpo.resolveNote')}: {d.resolutionNote}
                    </p>
                  )}
                  <div className="flex gap-2 pt-1">
                    {d.status === 'open' && (
                      <button type="button" onClick={() => handleDisputeStatus(d.id, 'in_review')} className="rounded border border-[#D4D0C5] px-3 py-1 text-xs cursor-pointer">
                        {t('status.in_review')}
                      </button>
                    )}
                    {d.status !== 'resolved' && resolveTargetId !== d.id && (
                      <button type="button" onClick={() => setResolveTargetId(d.id)} className="rounded bg-[#1B5E3A] px-3 py-1 text-xs text-white cursor-pointer">
                        {t('fpo.resolveTitle')}
                      </button>
                    )}
                  </div>

                  {resolveTargetId === d.id && (
                    <div className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3.5 space-y-2.5">
                      <label className="block text-xs font-medium text-[#1B241E]">{t('fpo.resolveAgainst')}</label>
                      <select
                        value={resolveFault}
                        onChange={(e) => setResolveFault(e.target.value)}
                        className="w-full rounded-md border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="none">{t('fpo.noFault')}</option>
                        {fpo && (
                          <option value={`fpo:${fpo.id}`}>{t('roles.fpo')}: {getLocalized(fpo, 'name', lang)}</option>
                        )}
                        {buyer && (
                          <option value={`buyer:${buyer.id}`}>{t('roles.buyer')}: {getLocalized(buyer, 'name', lang)}</option>
                        )}
                      </select>
                      <input
                        type="text"
                        placeholder={t('fpo.resolveNote')}
                        value={resolveNote}
                        onChange={(e) => setResolveNote(e.target.value)}
                        className="w-full rounded-md border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const fault =
                              resolveFault === 'none'
                                ? undefined
                                : {
                                    entityType: resolveFault.split(':')[0] as TrustEntityType,
                                    entityId: resolveFault.split(':')[1],
                                  };
                            void handleDisputeStatus(d.id, 'resolved', fault, resolveNote);
                          }}
                          className="rounded bg-[#1B5E3A] px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                        >
                          {t('fpo.markResolved')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setResolveTargetId(null)}
                          className="rounded border border-[#D4D0C5] px-3 py-1.5 text-xs cursor-pointer"
                        >
                          {t('common.cancel')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {viewingBuyerContract && (
        <ContractViewerModal
          open={Boolean(viewingBuyerContract)}
          onClose={() => setViewingBuyerContract(null)}
          contractType="buyer"
          buyerContract={viewingBuyerContract}
          crop={data.crops.find((c) => c.id === viewingBuyerContract.cropId)}
          buyer={data.buyers.find((b) => b.id === viewingBuyerContract.buyerUserId)}
          fpo={data.fpos.find((f) => f.id === viewingBuyerContract.fpoId)}
          versions={data.contractVersions.filter((v) => v.contractType === 'buyer' && v.contractId === viewingBuyerContract.id)}
          changeRequests={data.changeRequests.filter((cr) => cr.contractType === 'buyer' && cr.contractId === viewingBuyerContract.id)}
          trustScores={data.trustScores}
          trustScoreEvents={data.trustScoreEvents}
          voiceNotes={data.voiceNotes || []}
          token={token}
          lang={lang}
          onLanguageChange={onLanguageChange}
          canAccept={!viewingBuyerContract.fpoAcceptedAt}
          isOnline={isOnline && Boolean(token)}
          pendingConfirmItem={outboxItems.find(
            (i) =>
              i.actionType === 'contract_accept_buyer' &&
              i.targetId === viewingBuyerContract.id &&
              i.status !== 'synced'
          )}
          onAcceptWithOtp={async (otp) => {
            if (!isOnline || !token) {
              await enqueueOutboxAction({
                userId: data.user.id,
                actionType: 'contract_accept_buyer',
                endpoint: `/api/buyer-contracts/${viewingBuyerContract.id}/accept`,
                payload: { otp, expectedVersion: viewingBuyerContract.version },
                targetId: viewingBuyerContract.id,
                labelKey: 'offline.actionLabels.contract_accept_buyer',
                isConfirmationAction: true,
              });
              setViewingBuyerContract(null);
              flash(t('offline.pendingConfirmToast'));
              onOpenSync?.();
              return;
            }
            try {
              await apiFetch(`/api/buyer-contracts/${viewingBuyerContract.id}/accept`, {
                method: 'POST',
                body: JSON.stringify({ otp, expectedVersion: viewingBuyerContract.version }),
              }, token);
              await onRefresh();
              setViewingBuyerContract(null);
            } catch (err) {
              if (err instanceof TypeError) {
                await enqueueOutboxAction({
                  userId: data.user.id,
                  actionType: 'contract_accept_buyer',
                  endpoint: `/api/buyer-contracts/${viewingBuyerContract.id}/accept`,
                  payload: { otp, expectedVersion: viewingBuyerContract.version },
                  targetId: viewingBuyerContract.id,
                  labelKey: 'offline.actionLabels.contract_accept_buyer',
                  isConfirmationAction: true,
                });
                setViewingBuyerContract(null);
                flash(t('offline.pendingConfirmToast'));
              } else {
                throw err;
              }
            }
          }}
        />
      )}

      {viewingFarmerContract && (
        <ContractViewerModal
          open={Boolean(viewingFarmerContract)}
          onClose={() => setViewingFarmerContract(null)}
          contractType="farmer"
          farmerContract={viewingFarmerContract}
          crop={data.crops.find((c) => c.id === viewingFarmerContract.cropId)}
          fpo={data.fpos.find((f) => f.id === viewingFarmerContract.fpoId)}
          farmer={data.farmers.find((f) => f.id === viewingFarmerContract.farmerId)}
          versions={data.contractVersions.filter((v) => v.contractType === 'farmer' && v.contractId === viewingFarmerContract.id)}
          changeRequests={data.changeRequests.filter((cr) => cr.contractType === 'farmer' && cr.contractId === viewingFarmerContract.id)}
          trustScores={data.trustScores}
          trustScoreEvents={data.trustScoreEvents}
          voiceNotes={data.voiceNotes || []}
          token={token}
          lang={lang}
          onLanguageChange={onLanguageChange}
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
