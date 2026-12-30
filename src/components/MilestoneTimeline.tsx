import React from 'react';
import { Check, Circle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MILESTONE_ORDER, formatDate, getLocalized, localizeGrade } from '../shared/constants.ts';
import type { LangCode, Milestone, VoiceNote } from '../shared/types.ts';
import { ImageWithFallback } from './StatusText.tsx';
import { VoiceNoteList } from './VoiceNotePlayer.tsx';

export function MilestoneTimeline({
  milestones,
  lang,
  voiceNotes = [],
  token,
}: {
  milestones: Milestone[];
  lang: LangCode;
  voiceNotes?: VoiceNote[];
  token?: string;
}) {
  const { t } = useTranslation();
  const byStage = new Map<string, Milestone>();
  for (const m of milestones) {
    byStage.set(m.stage, m);
  }
  const latestIdx = MILESTONE_ORDER.reduce(
    (acc, stage, idx) => (byStage.has(stage) ? idx : acc),
    -1
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {MILESTONE_ORDER.map((stage, idx) => {
          const entry = byStage.get(stage);
          const done = Boolean(entry) || idx < latestIdx;
          return (
            <div
              key={stage}
              className={`rounded-lg border p-2.5 text-left transition-colors ${
                done
                  ? 'border-[#1B5E3A]/30 bg-[#E8F1EC]/60'
                  : 'border-[#E2DFD7] bg-[#F7F6F2]'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                {done ? (
                  <Check className="h-3.5 w-3.5 text-[#1B5E3A] shrink-0" />
                ) : (
                  <Circle className="h-3 w-3 text-[#8C968F] shrink-0" />
                )}
                <span className="text-[11px] font-medium text-[#536058] font-mono tabular-nums">
                  0{idx + 1}
                </span>
              </div>
              <div className="text-xs font-medium text-[#1B241E] leading-snug">
                {t(`stages.${stage}`)}
              </div>
              {entry && (
                <div className="text-[11px] text-[#536058] mt-1 tabular-nums">
                  {formatDate(entry.recordedAt, lang)}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {milestones.length > 0 && (
        <div className="divide-y divide-[#E2DFD7] border-t border-[#E2DFD7]">
          {[...milestones]
            .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
            .map((m) => (
              <div key={m.id} className="py-3 flex flex-col sm:flex-row gap-3 items-start">
                {m.photoUrl && (
                  <ImageWithFallback
                    src={m.photoUrl}
                    alt={t(`stages.${m.stage}`)}
                    className="w-full sm:w-28 h-20 rounded-md object-cover shrink-0 border border-[#E2DFD7]"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                    <span className="font-semibold text-[#1B241E]">{t(`stages.${m.stage}`)}</span>
                    <span className="text-[#8C968F]" aria-hidden="true">·</span>
                    <span className="text-xs text-[#536058]">{getLocalized(m, 'updatedByName', lang)}</span>
                    <span className="text-[#8C968F]" aria-hidden="true">·</span>
                    <span className="text-xs text-[#536058] tabular-nums">{formatDate(m.recordedAt, lang)}</span>
                  </div>
                  {m.notes && <p className="text-sm text-[#3F4A43]">{m.notes}</p>}
                  {m.qualityGradeRecorded && (
                    <p className="text-xs font-medium text-[#1B5E3A]">
                      {t('common.grade')}: {localizeGrade(m.qualityGradeRecorded, lang)}
                    </p>
                  )}
                  {token && (
                    <VoiceNoteList
                      notes={voiceNotes.filter(
                        (v) => v.targetType === 'milestone' && v.targetId === m.id
                      )}
                      targetType="milestone"
                      targetId={m.id}
                      token={token}
                      lang={lang}
                    />
                  )}
                </div>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
