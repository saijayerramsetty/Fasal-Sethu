import React, { useEffect, useState } from 'react';
import { Calendar, Camera, MapPin, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api.ts';
import {
  calculatePriceSplit,
  formatDate,
  formatINR,
  getCropName,
  getLocalized,
  localizeGrade,
  localizeTimeOfDay,
} from '../shared/constants.ts';
import type {
  FarmerContract,
  LangCode,
  NotificationRelatedType,
  WorkspacePayload,
} from '../shared/types.ts';
import { ImageWithFallback, StatusLabel } from '../components/StatusText.tsx';
import { PhotoUploader } from '../components/PhotoUploader.tsx';
import { ContractViewerModal } from '../components/ContractViewerModal.tsx';
import { TrustScoreBadge } from '../components/TrustScoreBadge.tsx';
import { MandiPriceCard } from '../components/MandiPriceCard.tsx';
import { EvidenceGallery } from '../components/EvidenceGallery.tsx';

const FARMER_AVATAR = '/src/assets/images/farmer_portrait_field_1797655898413.jpg';

export function FarmerDashboard({
  data,
  token,
  lang,
  onLanguageChange,
  onRefresh,
  deepLinkTarget,
}: {
  data: WorkspacePayload;
  token: string;
  lang: LangCode;
  onLanguageChange: (lang: LangCode) => void;
  onRefresh: () => Promise<void>;
  deepLinkTarget?: { type: NotificationRelatedType; id: string; nonce: number } | null;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [viewingContract, setViewingContract] = useState<FarmerContract | null>(null);

  useEffect(() => {
    if (!deepLinkTarget) return;
    if (deepLinkTarget.type === 'farmer_contract') {
      const match = data.farmerContracts.find((c) => c.id === deepLinkTarget.id);
      if (match) setViewingContract(match);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkTarget?.nonce]);

  const [declareDemandId, setDeclareDemandId] = useState(
    data.supplyEntries[0]?.demandId || data.demands[0]?.id || ''
  );
  const [declareQty, setDeclareQty] = useState('5');
  const [declareGrade, setDeclareGrade] = useState('Grade A');
  const [declareDate, setDeclareDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 8);
    return d.toISOString().slice(0, 10);
  });

  const [photoStage, setPhotoStage] = useState<'stock_ready' | 'harvest'>('harvest');
  const [photoNotes, setPhotoNotes] = useState('');
  const [cropPhoto, setCropPhoto] = useState<string | undefined>();

  const [issueDesc, setIssueDesc] = useState('');
  const [issueCat, setIssueCat] = useState('schedule');

  const fpo = data.fpos[0];
  const farmerRec = data.farmers[0];
  const primaryContract = data.farmerContracts[0];
  const linkedBuyerContract = primaryContract
    ? data.buyerContracts.find((bc) => bc.id === primaryContract.buyerContractId)
    : undefined;
  const priceSplit = linkedBuyerContract
    ? calculatePriceSplit(
        linkedBuyerContract.quantityTonnes,
        linkedBuyerContract.buyerPricePerTonne,
        linkedBuyerContract.fpoMarginPercent,
        linkedBuyerContract.platformFeePercent
      )
    : null;

  const farmerTrustRec = farmerRec
    ? data.trustScores.find((r) => r.entityId === farmerRec.id && r.entityType === 'farmer')
    : undefined;

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  }

  async function handleDeclareSupply(e: React.FormEvent) {
    e.preventDefault();
    if (!declareDemandId) return;
    setError('');
    setBusy(true);
    try {
      await apiFetch(
        '/api/supply/declare',
        {
          method: 'POST',
          body: JSON.stringify({
            demandId: declareDemandId,
            declaredTonnes: Number(declareQty),
            grade: declareGrade,
            readyDate: declareDate,
          }),
        },
        token
      );
      await onRefresh();
      flash(t('farmer.declareBtn'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadHarvestPhoto(e: React.FormEvent) {
    e.preventDefault();
    if (!linkedBuyerContract) return;
    setError('');
    setBusy(true);
    try {
      await apiFetch(
        '/api/milestones',
        {
          method: 'POST',
          body: JSON.stringify({
            buyerContractId: linkedBuyerContract.id,
            stage: photoStage,
            notes: photoNotes || 'Harvest update from farm.',
            photoDataUrl: cropPhoto,
          }),
        },
        token
      );
      setPhotoNotes('');
      setCropPhoto(undefined);
      await onRefresh();
      flash(t('common.photoSelected'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleRaiseIssue(e: React.FormEvent) {
    e.preventDefault();
    if (!linkedBuyerContract) return;
    setError('');
    setBusy(true);
    try {
      await apiFetch(
        '/api/disputes',
        {
          method: 'POST',
          body: JSON.stringify({
            buyerContractId: linkedBuyerContract.id,
            category: issueCat,
            description: issueDesc,
          }),
        },
        token
      );
      setIssueDesc('');
      await onRefresh();
      flash(t('status.open'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  const totalAgreed = data.farmerContracts.reduce(
    (sum, fc) => sum + fc.quantityTonnes * fc.pricePerTonne,
    0
  );
  const totalAdvance = data.farmerContracts.reduce((sum, fc) => sum + fc.advanceAmount, 0);
  const balanceDue = Math.max(0, totalAgreed - totalAdvance);
  const displayName = getLocalized(data.user, 'name', lang);
  const fpoLabel = fpo ? getLocalized(fpo, 'name', lang) : getLocalized(data.user, 'organizationName', lang);

  return (
    <div className="space-y-6 pb-8">
      {/* Simple Friendly Header with Trust Score */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2DFD7] bg-white p-5">
        <div className="flex items-center gap-4 min-w-0">
          <ImageWithFallback
            src={data.user.avatarUrl || farmerRec?.avatarUrl || FARMER_AVATAR}
            alt={displayName}
            className="h-16 w-16 rounded-full object-cover border border-[#E2DFD7] shrink-0"
          />
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-[#1B241E] truncate">{displayName}</h1>
            <p className="text-sm text-[#536058]">
              {t('farmer.belongTo')} <strong className="text-[#1B241E]">{fpoLabel}</strong>
              {farmerRec ? ` · ${getLocalized(farmerRec, 'village', lang)}` : ''}
            </p>
          </div>
        </div>
        {farmerRec && (
          <TrustScoreBadge
            score={farmerRec.trustScore}
            completedContracts={farmerRec.completedContracts}
            entityName={displayName}
            entityId={farmerRec.id}
            entityType="farmer"
            record={farmerTrustRec}
            events={data.trustScoreEvents}
            lang={lang}
            size="md"
          />
        )}
      </div>

      {toast && (
        <div className="rounded-lg bg-[#ECFDF5] border border-[#166534]/20 px-4 py-3 text-base font-medium text-[#166534]">
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-lg bg-[#FEF2F2] border border-[#991B1B]/20 px-4 py-3 text-base text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Primary Section: My Contracts with Mandi Comparison & Listen Aloud */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold text-[#1B241E]">{t('farmer.myContracts')}</h2>
        {data.farmerContracts.length === 0 ? (
          <p className="text-base text-[#536058]">{t('common.noData')}</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {data.farmerContracts.map((fc) => {
              const crop = data.crops.find((c) => c.id === fc.cropId);
              return (
                <div key={fc.id} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono text-[#536058]">
                        {fc.contractCode} · {localizeGrade(fc.grade, lang)}
                      </div>
                      <h3 className="text-xl font-bold text-[#1B241E] mt-0.5">
                        {getCropName(crop, lang)} — {fc.quantityTonnes} {t('common.tonnesFull')}
                      </h3>
                      <p className="text-xs text-[#536058]">{getLocalized(fc, 'variety', lang)}</p>
                    </div>
                    <StatusLabel status={fc.status} />
                  </div>

                  <div className="grid grid-cols-2 gap-3 rounded-lg bg-[#F7F6F2] p-3.5 text-sm">
                    <div>
                      <div className="text-xs text-[#536058]">{t('common.price')}</div>
                      <div className="text-lg font-bold text-[#1B5E3A] font-mono tabular-nums">
                        {formatINR(fc.pricePerTonne)}
                      </div>
                      <div className="text-[11px] text-[#536058]">{t('common.perTonne')}</div>
                    </div>
                    <div>
                      <div className="text-xs text-[#536058]">{t('farmer.totalAgreed')}</div>
                      <div className="text-lg font-bold text-[#1B241E] font-mono tabular-nums">
                        {formatINR(fc.quantityTonnes * fc.pricePerTonne)}
                      </div>
                    </div>
                  </div>

                  {crop && (
                    <MandiPriceCard
                      cropSlug={crop.slug}
                      contractPricePerTonne={fc.pricePerTonne}
                      mandiPrices={data.mandiPrices}
                      preferredDistrict={farmerRec?.district}
                      lang={lang}
                      compact
                    />
                  )}

                  {/* Collection Notice */}
                  <div className="space-y-1.5 text-sm text-[#3F4A43]">
                    <div className="font-semibold text-[#1B241E]">{t('farmer.collectionNotice')}</div>
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-[#1B5E3A] shrink-0" />
                      <span className="tabular-nums">
                        {formatDate(fc.collectionDate, lang)} · {localizeTimeOfDay(fc.collectionTime, lang)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-[#1B5E3A] shrink-0" />
                      <span>{getLocalized(fc, 'collectionPlace', lang)}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewingContract(fc)}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#E8F1EC] px-4 py-3.5 text-base font-semibold text-[#1B5E3A] hover:bg-[#D5E6DC] min-h-[50px] cursor-pointer"
                    >
                      <Volume2 className="h-5 w-5" />
                      <span>{t('farmer.listenContract')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewingContract(fc)}
                      className="inline-flex items-center justify-center rounded-lg bg-[#1B5E3A] px-4 py-3.5 text-base font-semibold text-white hover:bg-[#14482C] min-h-[50px] cursor-pointer"
                    >
                      {fc.farmerAcceptedAt ? t('common.viewContract') : t('farmer.acceptContract')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Payments & Price Transparency */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
          <h2 className="text-xl font-bold text-[#1B241E]">{t('farmer.myPayments')}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg bg-[#F7F6F2] p-3.5">
              <div className="text-xs text-[#536058]">{t('farmer.totalAgreed')}</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#1B241E]">{formatINR(totalAgreed)}</div>
            </div>
            <div className="rounded-lg bg-[#E8F1EC] p-3.5">
              <div className="text-xs text-[#14482C]">{t('farmer.advancePaid')}</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#1B5E3A]">{formatINR(totalAdvance)}</div>
            </div>
            <div className="rounded-lg bg-[#FEF7EC] p-3.5">
              <div className="text-xs text-[#9A5B13]">{t('farmer.balanceDue')}</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#9A5B13]">{formatINR(balanceDue)}</div>
            </div>
          </div>

          {data.paymentSplits.length > 0 && (
            <div className="divide-y divide-[#E2DFD7] border-t border-[#E2DFD7] text-sm">
              {data.paymentSplits.map((ps) => (
                <div key={ps.id} className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[#1B241E]">{getLocalized(ps, 'recipientName', lang)}</span>
                  <div className="flex items-center gap-3">
                    <span className="font-mono tabular-nums font-medium">{formatINR(ps.amount)}</span>
                    <StatusLabel status={ps.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
          <h2 className="text-xl font-bold text-[#1B241E]">{t('farmer.transparencyTitle')}</h2>
          {linkedBuyerContract && priceSplit ? (
            <div className="space-y-3 text-base">
              <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-2">
                <span className="text-[#536058]">{t('farmer.buyerPaid')}</span>
                <strong className="font-mono tabular-nums">{formatINR(linkedBuyerContract.buyerPricePerTonne)}</strong>
              </div>
              <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-2">
                <span className="text-[#1B5E3A] font-semibold">{t('farmer.youReceive')}</span>
                <strong className="font-mono tabular-nums text-lg text-[#1B5E3A]">
                  {formatINR(primaryContract?.pricePerTonne || priceSplit.farmerPricePerTonne)}
                </strong>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#536058]">{t('farmer.fpoKeeps')}</span>
                <span className="font-mono tabular-nums">{linkedBuyerContract.fpoMarginPercent}%</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#536058]">{t('farmer.platformKeeps')}</span>
                <span className="font-mono tabular-nums">{linkedBuyerContract.platformFeePercent}%</span>
              </div>
            </div>
          ) : (
            <p className="text-sm text-[#536058]">{t('common.noData')}</p>
          )}
        </section>
      </div>

      {/* Declare Produce & Offers from FPO */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
          <h2 className="text-xl font-bold text-[#1B241E]">{t('farmer.declareTitle')}</h2>
          {data.supplyEntries.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-[#536058]">{t('farmer.offersTitle')}</div>
              {data.supplyEntries.map((s) => {
                const dem = data.demands.find((d) => d.id === s.demandId);
                const crop = data.crops.find((c) => c.id === dem?.cropId);
                return (
                  <div key={s.id} className="flex items-center justify-between rounded-lg bg-[#F7F6F2] p-3 text-sm">
                    <span>
                      <strong>{getCropName(crop, lang)}</strong> · {s.requestedTonnes} {t('common.tonnes')} · {formatDate(s.readyDate, lang)}
                    </span>
                    <StatusLabel status={s.status} />
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleDeclareSupply} className="space-y-3 pt-2">
            <select
              value={declareDemandId}
              onChange={(e) => setDeclareDemandId(e.target.value)}
              className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-3 text-base min-h-[48px]"
            >
              {data.demands.map((d) => (
                <option key={d.id} value={d.id}>
                  {getCropName(data.crops.find((c) => c.id === d.cropId), lang)} — {d.code}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">{t('farmer.availableQty')}</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  required
                  value={declareQty}
                  onChange={(e) => setDeclareQty(e.target.value)}
                  className="w-full rounded-lg border border-[#D4D0C5] px-3 py-3 text-base min-h-[48px]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{t('farmer.readyDate')}</label>
                <input
                  type="date"
                  lang={lang}
                  required
                  value={declareDate}
                  onChange={(e) => setDeclareDate(e.target.value)}
                  className="w-full rounded-lg border border-[#D4D0C5] px-3 py-3 text-base min-h-[48px]"
                />
              </div>
            </div>
            <select
              value={declareGrade}
              onChange={(e) => setDeclareGrade(e.target.value)}
              className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-3 text-base min-h-[48px]"
            >
              <option value="Grade A">{localizeGrade('Grade A', lang)}</option>
              <option value="Grade B">{localizeGrade('Grade B', lang)}</option>
              <option value="Export Grade">{localizeGrade('Export Grade', lang)}</option>
            </select>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-[#1B5E3A] py-3.5 text-base font-semibold text-white hover:bg-[#14482C] min-h-[52px] cursor-pointer"
            >
              {t('farmer.declareBtn')}
            </button>
          </form>
        </section>

        {/* Harvest Photo & Raise Issue */}
        <div className="space-y-5">
          {linkedBuyerContract && (
            <form onSubmit={handleUploadHarvestPhoto} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-3">
              <h2 className="text-lg font-bold text-[#1B241E] flex items-center gap-2">
                <Camera className="h-5 w-5 text-[#1B5E3A]" />
                <span>{t('farmer.addHarvestPhoto')}</span>
              </h2>
              <select
                value={photoStage}
                onChange={(e) => setPhotoStage(e.target.value as 'stock_ready' | 'harvest')}
                className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2.5 text-base min-h-[46px]"
              >
                <option value="stock_ready">{t('stages.stock_ready')}</option>
                <option value="harvest">{t('stages.harvest')}</option>
              </select>
              <input
                type="text"
                placeholder={t('common.notes')}
                value={photoNotes}
                onChange={(e) => setPhotoNotes(e.target.value)}
                className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2.5 text-base min-h-[46px]"
              />
              <PhotoUploader label={t('common.uploadPhoto')} value={cropPhoto} onChange={setCropPhoto} />
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-[#1B5E3A] py-3 text-base font-medium text-white min-h-[48px] cursor-pointer"
              >
                {t('common.submit')}
              </button>
            </form>
          )}

          {linkedBuyerContract && (
            <form onSubmit={handleRaiseIssue} className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-3">
              <h2 className="text-lg font-bold text-[#1B241E]">{t('farmer.raiseIssue')}</h2>
              <select
                value={issueCat}
                onChange={(e) => setIssueCat(e.target.value)}
                className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2.5 text-base min-h-[46px]"
              >
                {(['quality', 'weight', 'schedule', 'payment', 'other'] as const).map((cat) => (
                  <option key={cat} value={cat}>{t(`disputeCategories.${cat}`)}</option>
                ))}
              </select>
              <textarea
                rows={2}
                required
                placeholder={t('common.description')}
                value={issueDesc}
                onChange={(e) => setIssueDesc(e.target.value)}
                className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2.5 text-base"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg border border-[#1B5E3A] py-3 text-base font-medium text-[#1B5E3A] hover:bg-[#E8F1EC] min-h-[48px] cursor-pointer"
              >
                {t('common.submit')}
              </button>
            </form>
          )}

          {data.disputes.length > 0 && (
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-3">
              <h2 className="text-lg font-bold text-[#1B241E]">{t('nav.disputes')}</h2>
              {data.disputes.map((d) => (
                <div key={d.id} className="rounded-lg border border-[#E2DFD7] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#1B241E]">
                      {t(`disputeCategories.${d.category}`, { defaultValue: d.category })}
                    </span>
                    <StatusLabel status={d.status} />
                  </div>
                  <p className="text-sm text-[#3F4A43]">{d.description}</p>
                  <EvidenceGallery
                    disputeId={d.id}
                    initialEvidence={(data.disputeEvidence || []).filter((e) => e.disputeId === d.id)}
                    token={token}
                    lang={lang}
                    canUpload={d.raisedByUserId === data.user.id}
                    onUploaded={onRefresh}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {viewingContract && (
        <ContractViewerModal
          open={Boolean(viewingContract)}
          onClose={() => setViewingContract(null)}
          contractType="farmer"
          farmerContract={viewingContract}
          crop={data.crops.find((c) => c.id === viewingContract.cropId)}
          fpo={fpo}
          farmer={data.farmers.find((f) => f.id === viewingContract.farmerId)}
          versions={data.contractVersions.filter((v) => v.contractType === 'farmer' && v.contractId === viewingContract.id)}
          changeRequests={data.changeRequests.filter((cr) => cr.contractType === 'farmer' && cr.contractId === viewingContract.id)}
          trustScores={data.trustScores}
          trustScoreEvents={data.trustScoreEvents}
          lang={lang}
          onLanguageChange={onLanguageChange}
          canAccept={!viewingContract.farmerAcceptedAt}
          onAcceptWithOtp={async (otp) => {
            await apiFetch(`/api/farmer-contracts/${viewingContract.id}/accept`, {
              method: 'POST',
              body: JSON.stringify({ otp }),
            }, token);
            await onRefresh();
            setViewingContract(null);
            flash(t('status.accepted'));
          }}
          onProposeChange={async (fieldName, proposedValue, reason) => {
            await apiFetch('/api/contracts/change-requests', {
              method: 'POST',
              body: JSON.stringify({
                contractType: 'farmer',
                contractId: viewingContract.id,
                fieldName,
                proposedValue,
                reason,
              }),
            }, token);
            await onRefresh();
          }}
        />
      )}
    </div>
  );
}
