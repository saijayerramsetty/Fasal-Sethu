import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Lock, Pause, Play, RefreshCw, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api.ts';
import { formatAudioDuration } from '../lib/speechUtils.ts';
import { formatDateTime } from '../lib/notificationFormat.ts';
import { getLocalized } from '../shared/constants.ts';
import type { LangCode, VoiceNote, VoiceNoteTargetType } from '../shared/types.ts';

function SingleVoiceNoteRow({
  note,
  token,
  lang,
  onRefreshUrl,
}: {
  note: VoiceNote;
  token: string;
  lang: LangCode;
  onRefreshUrl: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(note.durationSec || 0);
  const [loadError, setLoadError] = useState(false);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    setLoadError(false);
  }, [note.signedUrl]);

  const uploaderName = getLocalized(
    {
      nameEn: note.uploadedByName,
      nameHi: note.uploadedByNameHi,
      nameTe: note.uploadedByNameTe,
    },
    'name',
    lang
  );
  const roleLabel = t(`roles.${note.uploadedByRole}`, { defaultValue: note.uploadedByRole });

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !note.signedUrl) return;
    if (playing) {
      el.pause();
    } else {
      setLoadError(false);
      void el.play().catch(() => setLoadError(true));
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (audioRef.current && Number.isFinite(val)) {
      audioRef.current.currentTime = val;
      setCurrentTime(val);
    }
  };

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await onRefreshUrl();
      setLoadError(false);
    } finally {
      setRetrying(false);
    }
  };

  if (!token) return null;

  return (
    <div className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-2.5 space-y-1.5">
      {note.signedUrl && (
        <audio
          ref={audioRef}
          src={note.signedUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onError={() => {
            setPlaying(false);
            setLoadError(true);
          }}
          className="sr-only"
        />
      )}

      <div className="flex items-center gap-2.5">
        {loadError || !note.signedUrl ? (
          <button
            type="button"
            disabled={retrying}
            onClick={() => void handleRetry()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FEF2F2] text-[#991B1B] border border-[#DC2626]/30 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${retrying ? 'animate-spin' : ''}`} />
          </button>
        ) : (
          <button
            type="button"
            aria-label={playing ? t('voice.pause') : t('voice.play')}
            onClick={togglePlay}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1B5E3A] text-white hover:bg-[#14472B] cursor-pointer"
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
          </button>
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-[11px]">
            <span className="inline-flex items-center gap-1 font-semibold text-[#1B241E] truncate">
              <Volume2 className="h-3.5 w-3.5 text-[#1B5E3A] shrink-0" />
              {t('voice.voiceNoteLabel')} · {uploaderName} ({roleLabel})
            </span>
            <span className="font-mono text-[#536058] tabular-nums shrink-0">
              {formatAudioDuration(currentTime)} / {formatAudioDuration(duration)}
            </span>
          </div>

          {loadError || !note.signedUrl ? (
            <button
              type="button"
              onClick={() => void handleRetry()}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#991B1B] underline cursor-pointer"
            >
              <AlertCircle className="h-3 w-3" />
              {t('voice.playbackError')}
            </button>
          ) : (
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.1}
              value={Math.min(currentTime, duration > 0 ? duration : 1)}
              onChange={handleSeek}
              aria-label={t('voice.voiceNoteLabel')}
              className="w-full h-1.5 accent-[#1B5E3A] cursor-pointer"
            />
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-[10px] text-[#536058]">
        <span className="inline-flex items-center gap-1">
          <Lock className="h-3 w-3 text-[#1B5E3A]" />
          {t('voice.privateNote')}
        </span>
        <span className="tabular-nums">{formatDateTime(note.createdAt, lang)}</span>
      </div>
    </div>
  );
}

export function VoiceNoteList({
  notes,
  targetType,
  targetId,
  token,
  lang,
}: {
  notes: VoiceNote[];
  targetType: VoiceNoteTargetType;
  targetId: string;
  token: string;
  lang: LangCode;
}) {
  const [items, setItems] = useState<VoiceNote[]>(notes);

  useEffect(() => {
    setItems(notes);
  }, [notes]);

  const refreshTargetNotes = async () => {
    try {
      const res = await apiFetch<{ voiceNotes: VoiceNote[] }>(
        `/api/voice-notes/target/${targetType}/${encodeURIComponent(targetId)}`,
        {},
        token
      );
      if (res.voiceNotes) setItems(res.voiceNotes);
    } catch {
      // Leave retry visible
    }
  };

  if (items.length === 0) return null;

  return (
    <div className="space-y-2 mt-2">
      {items.map((n) => (
        <SingleVoiceNoteRow
          key={n.id}
          note={n}
          token={token}
          lang={lang}
          onRefreshUrl={refreshTargetNotes}
        />
      ))}
    </div>
  );
}
