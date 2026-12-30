import React, { useState } from 'react';
import { Info, ShieldCheck, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, getTrustTier, getTrustTone } from '../shared/constants.ts';
import type {
  LangCode,
  TrustEntityType,
  TrustScoreEvent,
  TrustScoreRecord,
} from '../shared/types.ts';

interface TrustScoreBadgeProps {
  score: number;
  completedContracts: number;
  entityName?: string;
  entityId?: string;
  entityType?: TrustEntityType;
  record?: TrustScoreRecord;
  events?: TrustScoreEvent[];
  lang: LangCode;
  size?: 'sm' | 'md';
  interactive?: boolean;
}

export function TrustScoreBadge({
  score,
  completedContracts,
  entityName,
  entityId,
  entityType,
  record,
  events,
  lang,
  size = 'sm',
  interactive = true,
}: TrustScoreBadgeProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const tier = getTrustTier(score, completedContracts);
  const tone = getTrustTone(tier);
  const isNew = tier === 'new';

  const canOpen = interactive && (Boolean(record) || Boolean(entityName) || Boolean(events));

  const badgeText = isNew
    ? t('trust.tiers.new')
    : `${Math.round(score)} · ${t(`trust.tiers.${tier}`)}`;

  const badgeContent = (
    <>
      <ShieldCheck className={size === 'sm' ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} />
      <span className="tabular-nums whitespace-nowrap">{badgeText}</span>
      {canOpen && <Info className={size === 'sm' ? 'h-3 w-3 opacity-70 shrink-0' : 'h-3.5 w-3.5 opacity-70 shrink-0'} />}
    </>
  );

  const sizeClasses =
    size === 'sm'
      ? 'px-2 py-0.5 text-[11px] gap-1'
      : 'px-2.5 py-1 text-xs gap-1.5';

  const filteredEvents = (events || []).filter(
    (e) =>
      (!entityId || e.entityId === entityId) &&
      (!entityType || e.entityType === entityType)
  );

  return (
    <>
      {canOpen ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
          title={t('trust.whyTitle')}
          className={`inline-flex items-center rounded-md border font-medium transition hover:opacity-90 cursor-pointer ${tone} ${sizeClasses}`}
        >
          {badgeContent}
        </button>
      ) : (
        <span
          className={`inline-flex items-center rounded-md border font-medium ${tone} ${sizeClasses}`}
        >
          {badgeContent}
        </span>
      )}

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[#E2DFD7] bg-white shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E2DFD7] px-5 py-4">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#536058]">{t('trust.whyTitle')}</p>
                <h3 className="font-display text-lg font-bold text-[#1B241E] truncate">
                  {entityName || t('trust.title')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t('common.close')}
                className="rounded-lg border border-[#E2DFD7] p-1.5 text-[#536058] hover:text-[#1B241E] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              <div className="flex items-center justify-between gap-4 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                <div>
                  <p className="text-xs text-[#536058]">{t('trust.scoreLabel')}</p>
                  <p className="font-display text-3xl font-bold text-[#1B241E] tabular-nums">
                    {isNew ? t('trust.tiers.new') : Math.round(score)}
                    {!isNew && <span className="text-sm font-normal text-[#536058]"> / 100</span>}
                  </p>
                </div>
                <div className="text-right">
                  <span className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-semibold ${tone}`}>
                    {t(`trust.tiers.${tier}`)}
                  </span>
                  <p className="mt-1.5 text-xs text-[#536058] tabular-nums">
                    {t('trust.completedCount', { count: completedContracts })}
                  </p>
                </div>
              </div>

              {isNew && (
                <p className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3.5 py-2.5 text-xs text-[#536058]">
                  {t('trust.newHint')}
                </p>
              )}

              {record && record.breakdown.length > 0 && (
                <div className="space-y-3">
                  {record.breakdown.map((item) => (
                    <div key={item.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#1B241E]">
                          {t(`trust.breakdown.${item.key}`)}
                          <span className="ml-1.5 text-[#536058] tabular-nums">
                            ({Math.round(item.weight * 100)}%)
                          </span>
                        </span>
                        <span className="font-mono font-semibold text-[#1B241E] tabular-nums">
                          {Math.round(item.score)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2DFD7]">
                        <div
                          className="h-full rounded-full bg-[#1B5E3A] transition-all"
                          style={{ width: `${Math.max(4, Math.min(100, item.score))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <h4 className="mb-2 text-xs font-semibold text-[#536058]">
                  {t('trust.events.recentTitle')}
                </h4>
                {filteredEvents.length === 0 ? (
                  <p className="text-xs text-[#536058]">{t('trust.events.noEvents')}</p>
                ) : (
                  <ul className="divide-y divide-[#E2DFD7] rounded-lg border border-[#E2DFD7]">
                    {filteredEvents.slice(0, 6).map((ev) => (
                      <li key={ev.id} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="text-[#1B241E]">
                            {t(`trust.events.${ev.eventKey}`, ev.params)}
                          </p>
                          <p className="text-[11px] text-[#536058] tabular-nums">
                            {formatDate(ev.createdAt, lang)}
                          </p>
                        </div>
                        <span
                          className={`font-mono font-semibold tabular-nums shrink-0 ${
                            ev.delta >= 0 ? 'text-[#166534]' : 'text-[#991B1B]'
                          }`}
                        >
                          {ev.delta >= 0 ? `+${ev.delta}` : ev.delta}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
