import React, { useEffect, useState } from 'react';
import { Check, Send, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api.ts';
import { getLocalized } from '../shared/constants.ts';
import type {
  DemandMatchResult,
  LangCode,
  TrustScoreEvent,
  TrustScoreRecord,
} from '../shared/types.ts';
import { TrustScoreBadge } from './TrustScoreBadge.tsx';

interface SmartMatchPanelProps {
  demandId: string;
  token: string;
  lang: LangCode;
  trustScores: TrustScoreRecord[];
  trustScoreEvents: TrustScoreEvent[];
  onInvited: () => void;
}

export function SmartMatchPanel({
  demandId,
  token,
  lang,
  trustScores,
  trustScoreEvents,
  onInvited,
}: SmartMatchPanelProps) {
  const { t } = useTranslation();
  const [data, setData] = useState<DemandMatchResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [invitingId, setInvitingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<DemandMatchResult>(`/api/demands/${demandId}/matches`, {}, token)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        if (active) setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [demandId, token]);

  async function handleInvite(fpoIds: string[], key: string) {
    setInvitingId(key);
    try {
      const res = await apiFetch<{ invitedFpoIds: string[] }>(
        `/api/demands/${demandId}/invite`,
        {
          method: 'POST',
          body: JSON.stringify({ fpoIds }),
        },
        token
      );
      const set = new Set(res.invitedFpoIds);
      setData((prev) =>
        prev
          ? {
              ...prev,
              suggestions: prev.suggestions.map((s) => ({ ...s, invited: set.has(s.fpoId) })),
            }
          : prev
      );
      onInvited();
    } finally {
      setInvitingId(null);
    }
  }

  if (loading) {
    return <p className="py-3 text-xs text-[#536058]">{t('auth.loading')}</p>;
  }

  if (!data || data.suggestions.length === 0) {
    return <p className="py-3 text-xs text-[#536058]">{t('matching.noMatches')}</p>;
  }

  return (
    <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-sm font-semibold text-[#1B241E]">
          <Sparkles className="h-4 w-4 text-[#1B5E3A]" />
          {t('matching.recommendedFpos')}
        </h4>
      </div>

      {data.comboSuggestion && (
        <div className="rounded-lg border border-[#1B5E3A]/25 bg-[#ECFDF5] p-3 space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#166534]">{t('matching.comboTitle')}</p>
              <p className="text-xs text-[#1B241E]">
                {t('matching.comboNote', { total: data.comboSuggestion.totalTonnes })}
              </p>
            </div>
            <button
              type="button"
              disabled={invitingId === 'combo'}
              onClick={() =>
                handleInvite(
                  data.comboSuggestion!.items.map((i) => i.fpoId),
                  'combo'
                )
              }
              className="inline-flex items-center gap-1 rounded-lg bg-[#1B5E3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#154A2E] disabled:opacity-60 cursor-pointer"
            >
              <Send className="h-3 w-3" />
              {t('matching.inviteSelected')}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.comboSuggestion.items.map((item) => {
              const name =
                lang === 'hi'
                  ? item.fpoNameHi || item.fpoName
                  : lang === 'te'
                  ? item.fpoNameTe || item.fpoName
                  : item.fpoName;
              return (
                <span
                  key={item.fpoId}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#1B5E3A]/20 bg-white px-2.5 py-1 text-xs font-medium text-[#1B241E]"
                >
                  <span>{name}</span>
                  <span className="font-mono font-semibold text-[#1B5E3A] tabular-nums">
                    {item.tonnes} {t('common.tonnes')}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-2.5">
        {data.suggestions.map((s) => {
          const fpoName =
            lang === 'hi'
              ? s.fpoNameHi || s.fpoName
              : lang === 'te'
              ? s.fpoNameTe || s.fpoName
              : s.fpoName;
          const district = getLocalized(s, 'district', lang);
          const state = getLocalized(s, 'state', lang);
          const trustRec = trustScores.find((r) => r.entityId === s.fpoId && r.entityType === 'fpo');

          return (
            <div
              key={s.fpoId}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[#E2DFD7] bg-white p-3.5"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-[#1B241E]">{fpoName}</span>
                  <span className="rounded-md border border-[#1B5E3A]/20 bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#166534] tabular-nums">
                    {t('matching.matchScore', { score: s.matchScore })}
                  </span>
                  <TrustScoreBadge
                    score={s.trustScore}
                    completedContracts={s.completedContracts}
                    entityName={fpoName}
                    entityId={s.fpoId}
                    entityType="fpo"
                    record={trustRec}
                    events={trustScoreEvents}
                    lang={lang}
                  />
                </div>
                <p className="text-xs text-[#536058]">
                  {district}, {state}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {s.reasons.map((r) => (
                    <span
                      key={r.key}
                      className="rounded-md border border-[#E2DFD7] bg-[#F7F6F2] px-2 py-0.5 text-[11px] text-[#536058] tabular-nums"
                    >
                      {t(`matching.${r.key}`, r.params)}
                    </span>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={s.invited || invitingId === s.fpoId}
                onClick={() => handleInvite([s.fpoId], s.fpoId)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  s.invited
                    ? 'border border-[#166534]/20 bg-[#ECFDF5] text-[#166534]'
                    : 'bg-[#1B5E3A] text-white hover:bg-[#154A2E] disabled:opacity-60'
                }`}
              >
                {s.invited ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    {t('matching.invited')}
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    {t('matching.inviteToBid')}
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
