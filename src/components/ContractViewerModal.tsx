import React, { useEffect, useRef, useState } from 'react';
import { Download, Printer, Square, Volume2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  LANGUAGES,
  calculatePriceSplit,
  formatDate,
  formatINR,
  getCropName,
  getLocalized,
  localizeGrade,
  localizeTimeOfDay,
} from '../shared/constants.ts';
import type {
  BuyerContract,
  BuyerSummary,
  ChangeRequest,
  ContractVersion,
  Crop,
  FPO,
  Farmer,
  FarmerContract,
  LangCode,
  TrustScoreEvent,
  TrustScoreRecord,
  VoiceNote,
} from '../shared/types.ts';
import { StatusLabel } from './StatusText.tsx';
import { PriceBreakdown } from './PriceBreakdown.tsx';
import { LanguageToggle } from './LanguageToggle.tsx';
import { TrustScoreBadge } from './TrustScoreBadge.tsx';
import { VoiceNoteRecorder, type RecordedVoiceNote } from './VoiceNoteRecorder.tsx';
import { VoiceNoteList } from './VoiceNotePlayer.tsx';
import { VoiceInputButton } from './VoiceInputButton.tsx';
import { SyncBadge } from './SyncBadge.tsx';
import type { OutboxItem } from '../lib/offlineDb.ts';

export interface VoiceNoteSubmitPayload {
  stagedVoiceNoteId?: string;
  voiceNoteDataUrl?: string;
  voiceNoteFileName?: string;
  voiceNoteDurationSec?: number;
}

interface ContractViewerModalProps {
  open: boolean;
  onClose: () => void;
  contractType: 'buyer' | 'farmer';
  buyerContract?: BuyerContract;
  farmerContract?: FarmerContract;
  crop?: Crop;
  buyerName?: string;
  buyer?: BuyerSummary;
  fpo?: FPO;
  farmer?: Farmer;
  versions: ContractVersion[];
  changeRequests: ChangeRequest[];
  trustScores?: TrustScoreRecord[];
  trustScoreEvents?: TrustScoreEvent[];
  voiceNotes?: VoiceNote[];
  token?: string;
  lang: LangCode;
  onLanguageChange: (lang: LangCode) => void;
  canAccept?: boolean;
  onAcceptWithOtp?: (otp: string) => Promise<void>;
  onProposeChange?: (
    field: string,
    value: string,
    reason: string,
    voiceNote?: VoiceNoteSubmitPayload
  ) => Promise<void>;
  onRespondChange?: (id: string, decision: 'accepted' | 'rejected') => Promise<void>;
  isOnline?: boolean;
  pendingConfirmItem?: OutboxItem;
}

export function ContractViewerModal({
  open,
  onClose,
  contractType,
  buyerContract,
  farmerContract,
  crop,
  buyerName,
  buyer,
  fpo,
  farmer,
  versions,
  changeRequests,
  trustScores = [],
  trustScoreEvents = [],
  voiceNotes = [],
  token,
  lang,
  onLanguageChange,
  canAccept,
  onAcceptWithOtp,
  onProposeChange,
  onRespondChange,
  isOnline = true,
  pendingConfirmItem,
}: ContractViewerModalProps) {
  const { t } = useTranslation();
  const [speaking, setSpeaking] = useState(false);
  const [voiceWarning, setVoiceWarning] = useState(false);
  const [otp, setOtp] = useState('');
  const [acceptBusy, setAcceptBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showChangeForm, setShowChangeForm] = useState(false);
  const [changeField, setChangeField] = useState(
    contractType === 'farmer' ? 'collectionDate' : 'deliveryDate'
  );
  const [changeValue, setChangeValue] = useState('');
  const [changeReason, setChangeReason] = useState('');
  const [changeVoice, setChangeVoice] = useState<RecordedVoiceNote | null>(null);
  const docRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVoiceWarning(false);
    setErrorMsg('');
    if (!open && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [open, lang]);

  if (!open) return null;
  const record = contractType === 'buyer' ? buyerContract : farmerContract;
  if (!record) return null;

  const cropLabel = getCropName(crop, lang);
  const buyerLabel = buyer
    ? getLocalized(buyer, 'organizationName', lang) !== '—'
      ? getLocalized(buyer, 'organizationName', lang)
      : getLocalized(buyer, 'name', lang)
    : buyerName || t('contractTemplate.buyerLabel');
  const fpoLabel = fpo ? getLocalized(fpo, 'name', lang) : t('contractTemplate.fpoLabel');
  const farmerLabel = farmer ? getLocalized(farmer, 'name', lang) : t('contractTemplate.farmerLabel');

  const split = buyerContract
    ? calculatePriceSplit(
        buyerContract.quantityTonnes,
        buyerContract.buyerPricePerTonne,
        buyerContract.fpoMarginPercent,
        buyerContract.platformFeePercent
      )
    : null;

  const plainSummaryText =
    contractType === 'buyer' && buyerContract && split
      ? [
          t('contractTemplate.buyerTitle'),
          t('contractTemplate.buyerSummary', {
            fpo: fpoLabel,
            buyer: buyerLabel,
            qty: buyerContract.quantityTonnes,
            crop: cropLabel,
            variety: getLocalized(buyerContract, 'variety', lang),
            grade: localizeGrade(buyerContract.grade, lang),
            price: formatINR(buyerContract.buyerPricePerTonne),
            date: formatDate(buyerContract.deliveryDate, lang),
            location: getLocalized(buyerContract, 'deliveryLocation', lang),
          }),
          t('contractTemplate.buyerSplitClause', {
            farmerPct: split.farmerSharePercent,
            farmerAmt: formatINR(split.farmerShare),
            fpoPct: buyerContract.fpoMarginPercent,
            fpoAmt: formatINR(split.fpoMargin),
            platPct: buyerContract.platformFeePercent,
            platAmt: formatINR(split.platformFee),
            total: formatINR(split.total),
          }),
          t('contractTemplate.buyerPenaltyClause', {
            delayPct: buyerContract.penaltyDelayPerDayPct,
            qualityPct: buyerContract.qualityPenaltyPct,
          }),
        ]
      : farmerContract
      ? [
          t('contractTemplate.farmerTitle'),
          t('contractTemplate.farmerSummary', {
            farmer: farmerLabel,
            fpo: fpoLabel,
            qty: farmerContract.quantityTonnes,
            crop: cropLabel,
            variety: getLocalized(farmerContract, 'variety', lang),
            grade: localizeGrade(farmerContract.grade, lang),
            price: formatINR(farmerContract.pricePerTonne),
            total: formatINR(farmerContract.quantityTonnes * farmerContract.pricePerTonne),
          }),
          t('contractTemplate.farmerCollectionClause', {
            date: formatDate(farmerContract.collectionDate, lang),
            time: localizeTimeOfDay(farmerContract.collectionTime, lang),
            place: getLocalized(farmerContract, 'collectionPlace', lang),
            advance: formatINR(farmerContract.advanceAmount),
          }),
          t('contractTemplate.farmerPenaltyClause', {
            note: getLocalized(farmerContract, 'penaltyNote', lang),
          }),
        ]
      : [];

  function handleReadAloud() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setVoiceWarning(true);
      return;
    }
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    const targetLocale =
      LANGUAGES.find((l) => l.code === lang)?.speechLocale || 'en-IN';
    const voices = synth.getVoices();
    const langPrefix = lang.toLowerCase();
    const matchingVoice = voices.find(
      (v) =>
        v.lang.toLowerCase() === targetLocale.toLowerCase() ||
        v.lang.toLowerCase().startsWith(langPrefix)
    );

    if (!matchingVoice && lang !== 'en') {
      setVoiceWarning(true);
      return;
    }
    setVoiceWarning(false);
    const utterance = new SpeechSynthesisUtterance(plainSummaryText.join('. '));
    utterance.lang = targetLocale;
    if (matchingVoice) utterance.voice = matchingVoice;
    utterance.rate = 0.92;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => {
      setSpeaking(false);
      setVoiceWarning(true);
    };
    synth.cancel();
    synth.speak(utterance);
    setSpeaking(true);
  }

  function handlePrintPdf() {
    window.print();
  }

  function handleDownloadCopy() {
    const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="UTF-8" />
<title>${record!.contractCode} — ${t('app.name')}</title>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;600;700&family=Noto+Sans+Telugu:wght@400;600;700&family=Public+Sans:wght@400;600;700&display=swap" rel="stylesheet" />
<style>
  body { font-family: "Public Sans", "Noto Sans Telugu", "Noto Sans Devanagari", sans-serif; max-width: 780px; margin: 40px auto; padding: 0 24px; color: #1B241E; line-height: 1.7; }
  h1 { font-size: 22px; margin-bottom: 4px; color: #1B5E3A; }
  .meta { font-size: 13px; color: #536058; border-bottom: 1px solid #E2DFD7; padding-bottom: 12px; margin-bottom: 20px; }
  .box { background: #F7F6F2; border: 1px solid #E2DFD7; border-radius: 8px; padding: 16px; margin-bottom: 16px; }
  p { margin: 8px 0; font-size: 15px; }
</style>
</head>
<body>
  <h1>${t('app.name')} — ${plainSummaryText[0]}</h1>
  <div class="meta">${t('contractTemplate.codeLabel')}: ${record!.contractCode} · ${t('contractTemplate.dateLabel')}: ${formatDate(record!.createdAt, lang)}</div>
  <div class="box">
    ${plainSummaryText.slice(1).map((line) => `<p>${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`).join('\n')}
  </div>
  <p style="font-size:12px;color:#536058;">${t('common.simulatedEscrowNote')}</p>
</body>
</html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${record!.contractCode}-${lang}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function submitAccept(e: React.FormEvent) {
    e.preventDefault();
    if (!onAcceptWithOtp) return;
    setErrorMsg('');
    setAcceptBusy(true);
    try {
      await onAcceptWithOtp(otp.trim());
      setOtp('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setAcceptBusy(false);
    }
  }

  async function submitChangeRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!onProposeChange) return;
    if (changeVoice?.status === 'uploading') return;
    setErrorMsg('');
    const voicePayload: VoiceNoteSubmitPayload | undefined = changeVoice
      ? changeVoice.stagedVoiceNoteId
        ? { stagedVoiceNoteId: changeVoice.stagedVoiceNoteId }
        : {
            voiceNoteDataUrl: changeVoice.dataUrl,
            voiceNoteFileName: changeVoice.fileName,
            voiceNoteDurationSec: changeVoice.durationSec,
          }
      : undefined;
    try {
      await onProposeChange(changeField, changeValue, changeReason, voicePayload);
      setChangeValue('');
      setChangeReason('');
      setChangeVoice(null);
      setShowChangeForm(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('errors.generic'));
    }
  }

  const buyerTrustRec = buyer ? trustScores.find((r) => r.entityId === buyer.id && r.entityType === 'buyer') : undefined;
  const fpoTrustRec = fpo ? trustScores.find((r) => r.entityId === fpo.id && r.entityType === 'fpo') : undefined;
  const farmerTrustRec = farmer ? trustScores.find((r) => r.entityId === farmer.id && r.entityType === 'farmer') : undefined;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-3 sm:p-6">
      <div
        ref={docRef}
        className="print-only-contract relative my-auto w-full max-w-3xl rounded-xl border border-[#E2DFD7] bg-white shadow-xl"
      >
        {/* Top Action Bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] px-5 py-3.5">
          <LanguageToggle currentLang={lang} onChange={onLanguageChange} />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleReadAloud}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium min-h-[40px] cursor-pointer ${
                speaking
                  ? 'bg-[#991B1B] text-white'
                  : 'bg-[#E8F1EC] text-[#1B5E3A] hover:bg-[#D5E6DC]'
              }`}
            >
              {speaking ? <Square className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              <span>{speaking ? t('common.stopReading') : t('common.readAloud')}</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm font-medium text-[#1B241E] hover:bg-[#F7F6F2] min-h-[40px] cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              <span>{t('common.downloadPdf')}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm font-medium text-[#1B241E] hover:bg-[#F7F6F2] min-h-[40px] cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>{t('common.downloadHtml')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="rounded-lg p-2 text-[#536058] hover:bg-[#F3F2EE] min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div className="p-6 space-y-6">
          {voiceWarning && (
            <div className="no-print rounded-lg border border-[#F59E0B]/40 bg-[#FEF7EC] px-4 py-3 text-sm text-[#9A5B13]">
              {t('common.voiceMissing')}
            </div>
          )}

          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2DFD7] pb-4">
            <div>
              <div className="text-xs font-medium text-[#1B5E3A]">{t('app.name')}</div>
              <h2 className="text-xl sm:text-2xl font-bold text-[#1B241E] mt-1">
                {plainSummaryText[0]}
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-[#536058] tabular-nums">
                <span>
                  {t('contractTemplate.codeLabel')}: <strong className="font-mono text-[#1B241E]">{record.contractCode}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('contractTemplate.dateLabel')}: {formatDate(record.createdAt, lang)}
                </span>
                <span aria-hidden="true">·</span>
                <span>v{record.version}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {pendingConfirmItem && <SyncBadge status={pendingConfirmItem.status} compact />}
              <StatusLabel status={record.status} />
            </div>
          </div>

          {/* Parties with Trust Scores */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-lg bg-[#F7F6F2] p-4 border border-[#E2DFD7]">
            {contractType === 'buyer' ? (
              <>
                <div className="space-y-1.5">
                  <div className="text-xs text-[#536058]">{t('contractTemplate.buyerLabel')}</div>
                  <div className="text-sm font-semibold text-[#1B241E]">{buyerLabel}</div>
                  {buyer && (
                    <TrustScoreBadge
                      score={buyer.trustScore}
                      completedContracts={buyer.completedContracts}
                      entityName={buyerLabel}
                      entityId={buyer.id}
                      entityType="buyer"
                      record={buyerTrustRec}
                      events={trustScoreEvents}
                      lang={lang}
                    />
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs text-[#536058]">{t('contractTemplate.fpoLabel')}</div>
                  <div className="text-sm font-semibold text-[#1B241E]">
                    {fpoLabel}
                    {fpo ? ` (${getLocalized(fpo, 'district', lang)}, ${getLocalized(fpo, 'state', lang)})` : ''}
                  </div>
                  {fpo && (
                    <TrustScoreBadge
                      score={fpo.trustScore}
                      completedContracts={fpo.completedContracts}
                      entityName={fpoLabel}
                      entityId={fpo.id}
                      entityType="fpo"
                      record={fpoTrustRec}
                      events={trustScoreEvents}
                      lang={lang}
                    />
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <div className="text-xs text-[#536058]">{t('contractTemplate.farmerLabel')}</div>
                  <div className="text-sm font-semibold text-[#1B241E]">
                    {farmerLabel}
                    {farmer ? ` (${getLocalized(farmer, 'village', lang)}, ${getLocalized(farmer, 'district', lang)})` : ''}
                  </div>
                  {farmer && (
                    <TrustScoreBadge
                      score={farmer.trustScore}
                      completedContracts={farmer.completedContracts}
                      entityName={farmerLabel}
                      entityId={farmer.id}
                      entityType="farmer"
                      record={farmerTrustRec}
                      events={trustScoreEvents}
                      lang={lang}
                    />
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs text-[#536058]">{t('contractTemplate.fpoLabel')}</div>
                  <div className="text-sm font-semibold text-[#1B241E]">{fpoLabel}</div>
                  {fpo && (
                    <TrustScoreBadge
                      score={fpo.trustScore}
                      completedContracts={fpo.completedContracts}
                      entityName={fpoLabel}
                      entityId={fpo.id}
                      entityType="fpo"
                      record={fpoTrustRec}
                      events={trustScoreEvents}
                      lang={lang}
                    />
                  )}
                </div>
              </>
            )}
          </div>

          {/* Plain-language clauses */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[#1B241E]">
              {t('contractTemplate.termsHeading')}
            </h3>
            <div className="space-y-3 rounded-lg border border-[#E2DFD7] p-4 text-[15px] leading-relaxed text-[#1B241E]">
              {plainSummaryText.slice(1).map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
          </div>

          {buyerContract && (
            <div className="space-y-2 rounded-lg border border-[#E2DFD7] p-4">
              <h3 className="text-sm font-semibold text-[#1B241E]">{t('buyer.breakdownTitle')}</h3>
              <PriceBreakdown
                quantityTonnes={buyerContract.quantityTonnes}
                buyerPricePerTonne={buyerContract.buyerPricePerTonne}
                fpoMarginPercent={buyerContract.fpoMarginPercent}
                platformFeePercent={buyerContract.platformFeePercent}
              />
            </div>
          )}

          {/* Signatures */}
          <div className="space-y-2 border-t border-[#E2DFD7] pt-4 text-sm text-[#3F4A43]">
            <h3 className="text-sm font-semibold text-[#1B241E]">
              {t('contractTemplate.signaturesHeading')}
            </h3>
            {contractType === 'buyer' && buyerContract ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <p>
                  {buyerContract.buyerAcceptedAt
                    ? t('contractTemplate.buyerSigned', { date: formatDate(buyerContract.buyerAcceptedAt, lang) })
                    : `${t('contractTemplate.buyerLabel')}: ${t('contractTemplate.awaitingSignature')}`}
                </p>
                <p>
                  {buyerContract.fpoAcceptedAt
                    ? t('contractTemplate.fpoSigned', { date: formatDate(buyerContract.fpoAcceptedAt, lang) })
                    : `${t('contractTemplate.fpoLabel')}: ${t('contractTemplate.awaitingSignature')}`}
                </p>
              </div>
            ) : farmerContract ? (
              <p>
                {farmerContract.farmerAcceptedAt
                  ? t('contractTemplate.farmerSigned', { date: formatDate(farmerContract.farmerAcceptedAt, lang) })
                  : `${t('contractTemplate.farmerLabel')}: ${t('contractTemplate.awaitingSignature')}`}
              </p>
            ) : null}
          </div>

          {/* Interactive OTP Acceptance */}
          {canAccept && onAcceptWithOtp && (
            <form
              onSubmit={submitAccept}
              className="no-print rounded-lg border border-[#1B5E3A]/30 bg-[#E8F1EC]/50 p-4 space-y-3"
            >
              <label className="block text-sm font-medium text-[#1B241E]">
                {t('common.otpPrompt')}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="123456"
                  className="w-36 rounded-lg border border-[#C9C4B8] bg-white px-3 py-2 text-base font-mono tracking-widest text-[#1B241E]"
                  required
                />
                <button
                  type="submit"
                  disabled={acceptBusy}
                  className="rounded-lg bg-[#1B5E3A] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#14482C] disabled:opacity-60 min-h-[42px] cursor-pointer"
                >
                  {acceptBusy ? t('auth.loading') : t('common.accept')}
                </button>
              </div>
              {!isOnline && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  {t('offline.offlineAcceptHint')}
                </p>
              )}
              {pendingConfirmItem?.serverNote && pendingConfirmItem.status === 'rejected' && (
                <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {pendingConfirmItem.serverNote}
                </p>
              )}
              {errorMsg && <p className="text-sm text-[#991B1B]">{errorMsg}</p>}
            </form>
          )}

          {/* Change Requests */}
          <div className="no-print space-y-3 border-t border-[#E2DFD7] pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#1B241E]">
                {t('common.changeRequests')} ({changeRequests.length})
              </h3>
              {onProposeChange && (
                <button
                  type="button"
                  onClick={() => setShowChangeForm((v) => !v)}
                  className="text-sm font-medium text-[#1B5E3A] underline cursor-pointer"
                >
                  {t('common.proposeChange')}
                </button>
              )}
            </div>

            {showChangeForm && onProposeChange && (
              <form onSubmit={submitChangeRequest} className="rounded-lg bg-[#F7F6F2] p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#536058] mb-1">{t('common.field')}</label>
                    <select
                      value={changeField}
                      onChange={(e) => setChangeField(e.target.value)}
                      className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm"
                    >
                      {contractType === 'farmer' ? (
                        <>
                          <option value="collectionDate">{t('contractFields.collectionDate')}</option>
                          <option value="collectionTime">{t('contractFields.collectionTime')}</option>
                          <option value="pricePerTonne">{t('contractFields.pricePerTonne')}</option>
                        </>
                      ) : (
                        <>
                          <option value="deliveryDate">{t('contractFields.deliveryDate')}</option>
                          <option value="buyerPricePerTonne">{t('contractFields.buyerPricePerTonne')}</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#536058] mb-1">{t('common.proposedValue')}</label>
                    <div className="flex items-start gap-1.5">
                      <input
                        type="text"
                        required
                        value={changeValue}
                        onChange={(e) => setChangeValue(e.target.value)}
                        className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm min-h-[38px]"
                      />
                      <VoiceInputButton
                        lang={lang}
                        mode={
                          changeField === 'pricePerTonne' || changeField === 'buyerPricePerTonne'
                            ? 'number'
                            : 'text'
                        }
                        onResult={(v) => setChangeValue(v)}
                      />
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-[#536058] mb-1">{t('common.reason')}</label>
                  <div className="flex items-start gap-1.5">
                    <input
                      type="text"
                      required
                      value={changeReason}
                      onChange={(e) => setChangeReason(e.target.value)}
                      className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm min-h-[38px]"
                    />
                    <VoiceInputButton lang={lang} mode="text" onResult={(v) => setChangeReason(v)} />
                  </div>
                </div>
                {token && (
                  <div>
                    <label className="block text-xs text-[#536058] mb-1.5">
                      {t('voice.voiceNoteLabel')}
                    </label>
                    <VoiceNoteRecorder
                      token={token}
                      value={changeVoice}
                      onChange={setChangeVoice}
                      compact
                    />
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={changeVoice?.status === 'uploading'}
                    className="rounded-lg bg-[#1B5E3A] px-4 py-2 text-sm font-medium text-white disabled:opacity-60 cursor-pointer"
                  >
                    {t('common.submit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChangeVoice(null);
                      setShowChangeForm(false);
                    }}
                    className="rounded-lg border border-[#D4D0C5] px-4 py-2 text-sm cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </form>
            )}

            {changeRequests.length > 0 && (
              <div className="divide-y divide-[#E2DFD7]">
                {changeRequests.map((cr) => (
                  <div key={cr.id} className="py-2.5 space-y-2 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-medium text-[#1B241E]">
                          {getLocalized(cr, 'requestedByName', lang)}
                        </span>
                        <span className="text-[#536058]">
                          {' '}· {t(`contractFields.${cr.fieldName}`, { defaultValue: cr.fieldName })}: {cr.oldValue} → <strong>{cr.proposedValue}</strong>
                        </span>
                        <p className="text-xs text-[#536058] mt-0.5">{cr.reason}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusLabel status={cr.status} />
                        {cr.status === 'pending' && onRespondChange && (
                          <>
                            <button
                              type="button"
                              onClick={() => onRespondChange(cr.id, 'accepted')}
                              className="rounded bg-[#1B5E3A] px-2.5 py-1 text-xs font-medium text-white cursor-pointer"
                            >
                              {t('common.accept')}
                            </button>
                            <button
                              type="button"
                              onClick={() => onRespondChange(cr.id, 'rejected')}
                              className="rounded border border-[#D4D0C5] px-2.5 py-1 text-xs font-medium cursor-pointer"
                            >
                              {t('common.reject')}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {token && (
                      <VoiceNoteList
                        notes={voiceNotes.filter(
                          (v) => v.targetType === 'change_request' && v.targetId === cr.id
                        )}
                        targetType="change_request"
                        targetId={cr.id}
                        token={token}
                        lang={lang}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Version History */}
          {versions.length > 0 && (
            <div className="no-print space-y-2 border-t border-[#E2DFD7] pt-4">
              <h3 className="text-sm font-semibold text-[#1B241E]">
                {t('common.versionHistory')}
              </h3>
              <ul className="space-y-1.5 text-xs text-[#536058]">
                {[...versions]
                  .sort((a, b) => b.version - a.version)
                  .map((v) => {
                    const localizedParams = v.summaryParams
                      ? {
                          ...v.summaryParams,
                          role:
                            typeof v.summaryParams.role === 'string'
                              ? t(`roles.${v.summaryParams.role}`, { defaultValue: v.summaryParams.role })
                              : v.summaryParams.role,
                        }
                      : {};
                    const summaryText = v.summaryKey
                      ? t(`contractVersions.${v.summaryKey}`, { ...localizedParams, defaultValue: v.changeSummary })
                      : v.changeSummary;
                    return (
                      <li key={v.id} className="flex flex-wrap gap-x-2">
                        <span className="font-mono font-semibold text-[#1B241E]">v{v.version}</span>
                        <span className="text-[#1B241E]">{summaryText}</span>
                        <span>· {getLocalized(v, 'changedByName', lang)}</span>
                        <span className="tabular-nums">· {formatDate(v.createdAt, lang)}</span>
                      </li>
                    );
                  })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
