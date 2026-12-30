import React from 'react';
import { RefreshCw, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  compareContractToMandi,
  formatDate,
  formatINR,
  getLocalized,
  quintalToTonne,
} from '../shared/constants.ts';
import type { LangCode, MandiPriceRecord } from '../shared/types.ts';

interface MandiPriceCardProps {
  cropSlug: string;
  contractPricePerTonne: number;
  mandiPrices: MandiPriceRecord[];
  preferredDistrict?: string;
  lang: LangCode;
  compact?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
}

export function MandiPriceCard({
  cropSlug,
  contractPricePerTonne,
  mandiPrices,
  preferredDistrict,
  lang,
  compact = false,
  onRefresh,
  refreshing = false,
}: MandiPriceCardProps) {
  const { t } = useTranslation();

  const candidates = mandiPrices.filter((m) => m.cropSlug === cropSlug);
  const mandi =
    (preferredDistrict
      ? candidates.find((m) =>
          m.district.toLowerCase().includes(preferredDistrict.toLowerCase()) ||
          m.mandiName.toLowerCase().includes(preferredDistrict.toLowerCase())
        )
      : undefined) || candidates[0];

  if (!mandi) {
    return null;
  }

  const cmp = compareContractToMandi(contractPricePerTonne, mandi);
  if (!cmp) return null;

  const statusTone =
    cmp.status === 'above'
      ? 'bg-[#ECFDF5] text-[#166534] border-[#166534]/20'
      : cmp.status === 'below'
      ? 'bg-[#FEF2F2] text-[#991B1B] border-[#991B1B]/20'
      : 'bg-[#FEF7EC] text-[#9A5B13] border-[#9A5B13]/20';

  const statusLabel =
    cmp.status === 'above'
      ? t('mandi.aboveMarket')
      : cmp.status === 'below'
      ? t('mandi.belowMarket')
      : t('mandi.nearMarket');

  const StatusIcon =
    cmp.status === 'above' ? TrendingUp : cmp.status === 'below' ? TrendingDown : Minus;

  const mandiLabel = getLocalized(mandi, 'mandiName', lang);
  const districtLabel = getLocalized(mandi, 'district', lang);
  const diffStr = `${cmp.diffPercent > 0 ? '+' : ''}${cmp.diffPercent}%`;

  if (compact) {
    return (
      <div className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2.5 text-xs space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-semibold text-[#1B241E]">{mandiLabel}</span>
            <span className="mx-1.5 text-[#536058]">·</span>
            <span className="text-[#536058] tabular-nums">
              {formatINR(cmp.mandiPerTonne)} {t('common.perTonne')} ({formatINR(cmp.mandiPerQuintal)} {t('common.perQuintal')})
            </span>
          </div>
          <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${statusTone}`}>
            <StatusIcon className="h-3 w-3 shrink-0" />
            {statusLabel}
            <span className="font-mono tabular-nums">({diffStr})</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#536058]">
          <span className="tabular-nums">
            {t('mandi.updatedOn', { date: formatDate(mandi.priceDate, lang) })}
          </span>
          {mandi.mspPerQuintal ? (
            <span className="tabular-nums">
              {t('mandi.mspRef')}: {formatINR(quintalToTonne(mandi.mspPerQuintal))} {t('common.perTonne')}
            </span>
          ) : null}
        </div>
        {mandi.source === 'demo' && (
          <p className="text-[11px] text-[#9A5B13]">{t('mandi.demoNote')}</p>
        )}
        {mandi.isStale && (
          <p className="text-[11px] text-[#991B1B]">{t('mandi.staleNote')}</p>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#E2DFD7] bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#536058]">{t('mandi.title')}</p>
          <p className="font-semibold text-sm text-[#1B241E]">
            {mandiLabel} · {districtLabel}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${statusTone}`}>
            <StatusIcon className="h-3.5 w-3.5 shrink-0" />
            {statusLabel}
            <span className="font-mono tabular-nums">({diffStr})</span>
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              title={t('mandi.refresh')}
              className="rounded-lg border border-[#E2DFD7] p-1.5 text-[#536058] hover:text-[#1B241E] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-[#F7F6F2] p-2">
          <p className="text-[11px] text-[#536058]">{t('mandi.minLabel')}</p>
          <p className="font-mono text-xs font-semibold text-[#1B241E] tabular-nums">
            {formatINR(quintalToTonne(mandi.minPricePerQuintal))}
          </p>
          <p className="text-[10px] text-[#536058] tabular-nums">
            {formatINR(mandi.minPricePerQuintal)} {t('common.perQuintal')}
          </p>
        </div>
        <div className="rounded-lg border border-[#1B5E3A]/20 bg-[#ECFDF5]/60 p-2">
          <p className="text-[11px] text-[#166534] font-medium">{t('mandi.modalLabel')}</p>
          <p className="font-mono text-xs font-bold text-[#1B241E] tabular-nums">
            {formatINR(cmp.mandiPerTonne)}
          </p>
          <p className="text-[10px] text-[#536058] tabular-nums">
            {formatINR(cmp.mandiPerQuintal)} {t('common.perQuintal')}
          </p>
        </div>
        <div className="rounded-lg bg-[#F7F6F2] p-2">
          <p className="text-[11px] text-[#536058]">{t('mandi.maxLabel')}</p>
          <p className="font-mono text-xs font-semibold text-[#1B241E] tabular-nums">
            {formatINR(quintalToTonne(mandi.maxPricePerQuintal))}
          </p>
          <p className="text-[10px] text-[#536058] tabular-nums">
            {formatINR(mandi.maxPricePerQuintal)} {t('common.perQuintal')}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DFD7] pt-2.5 text-[11px] text-[#536058]">
        <span className="tabular-nums">
          {t('mandi.updatedOn', { date: formatDate(mandi.priceDate, lang) })}
        </span>
        {mandi.mspPerQuintal ? (
          <span className="font-medium text-[#1B241E] tabular-nums">
            {t('mandi.mspRef')}: {formatINR(mandi.mspPerQuintal)} {t('common.perQuintal')} · {formatINR(quintalToTonne(mandi.mspPerQuintal))} {t('common.perTonne')}
          </span>
        ) : null}
      </div>

      {mandi.source === 'demo' && (
        <p className="text-[11px] text-[#9A5B13]">{t('mandi.demoNote')}</p>
      )}
      {mandi.isStale && (
        <p className="text-[11px] text-[#991B1B]">{t('mandi.staleNote')}</p>
      )}
    </div>
  );
}
