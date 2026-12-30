import React from 'react';
import { useTranslation } from 'react-i18next';
import { calculatePriceSplit, formatINR } from '../shared/constants.ts';

export function PriceBreakdown({
  quantityTonnes,
  buyerPricePerTonne,
  fpoMarginPercent,
  platformFeePercent = 1.5,
  compact = false,
}: {
  quantityTonnes: number;
  buyerPricePerTonne: number;
  fpoMarginPercent: number;
  platformFeePercent?: number;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const split = calculatePriceSplit(
    quantityTonnes,
    buyerPricePerTonne,
    fpoMarginPercent,
    platformFeePercent
  );
  const fpoPct = fpoMarginPercent;
  const platPct = platformFeePercent;
  const farmerPct = Math.max(0, Number((100 - fpoPct - platPct).toFixed(1)));

  return (
    <div className="space-y-3">
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#E6E3DB]">
        <div className="bg-[#1B5E3A]" style={{ width: `${farmerPct}%` }} title={t('common.farmerShare')} />
        <div className="bg-[#B47A1E]" style={{ width: `${fpoPct}%` }} title={t('common.fpoMargin')} />
        <div className="bg-[#4B5E6D]" style={{ width: `${platPct}%` }} title={t('common.platformFee')} />
      </div>

      <div className={`grid gap-3 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'}`}>
        <div>
          <div className="text-xs text-[#536058]">{t('common.farmerShare')} ({farmerPct}%)</div>
          <div className="text-sm font-semibold text-[#1B5E3A] tabular-nums">{formatINR(split.farmerShare)}</div>
          <div className="text-[11px] text-[#536058] tabular-nums">
            {formatINR(split.farmerPricePerTonne)} {t('common.perTonne')}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#536058]">{t('common.fpoMargin')} ({fpoPct}%)</div>
          <div className="text-sm font-semibold text-[#9A5B13] tabular-nums">{formatINR(split.fpoMargin)}</div>
        </div>
        <div>
          <div className="text-xs text-[#536058]">{t('common.platformFee')} ({platPct}%)</div>
          <div className="text-sm font-semibold text-[#334155] tabular-nums">{formatINR(split.platformFee)}</div>
        </div>
        <div>
          <div className="text-xs text-[#536058]">{t('common.totalValue')}</div>
          <div className="text-sm font-semibold text-[#1B241E] tabular-nums">{formatINR(split.total)}</div>
          <div className="text-[11px] text-[#536058] tabular-nums">
            {quantityTonnes} {t('common.tonnes')} × {formatINR(buyerPricePerTonne)}
          </div>
        </div>
      </div>
    </div>
  );
}
