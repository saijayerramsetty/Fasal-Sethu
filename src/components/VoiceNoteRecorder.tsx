import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatAudioDuration } from '../lib/speechUtils.ts';

export const MAX_VOICE_DURATION_SEC = 120; // 2 minutes max

export interface RecordedVoiceNote {
  dataUrl: string;
  fileName: string;
  mimeType: string;
  durationSec: number;
  sizeBytes: number;
  stagedVoiceNoteId?: string;
  status: 'uploading' | 'ready' | 'offline_ready' | 'failed';
  error?: string;
}

function pickSupportedAudioMime(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
    'audio/mp4',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function mimeToExt(mime: string): string {
  const base = (mime || '').split(';')[0].toLowerCase();
  if (base.includes('ogg')) return '.ogg';
  if (base.includes('mp4') || base.includes('m4a')) return '.m4a';
  if (base.includes('aac')) return '.aac';
  if (base.includes('wav')) return '.wav';
  return '.webm';
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read audio recording.'));
    reader.readAsDataURL(blob);
  });
}

async function uploadStagedVoiceNote(
  token: string,
  dataUrl: string,
  fileName: string,
  durationSec: number
): Promise<string> {
  const res = await fetch('/api/voice-notes/stage', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ dataUrl, fileName, durationSec }),
  });
  const json = (await res.json().catch(() => ({}))) as { staged?: { id?: string }; error?: string };
  if (!res.ok || !json.staged?.id) {
    throw new Error(json.error || `Upload failed (${res.status})`);
  }
  return json.staged.id;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function VoiceNoteRecorder({
  token,
  value,
  onChange,
  stageImmediately = true,
  compact = false,
}: {
  token: string;
  value: RecordedVoiceNote | null;
  onChange: (note: RecordedVoiceNote | null) => void;
  stageImmediately?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [permError, setPermError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startMsRef = useRef<number>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  const cleanupStream = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupStream();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const uploadRecording = async (note: RecordedVoiceNote) => {
    if (!stageImmediately) {
      onChange({ ...note, status: 'ready', error: undefined });
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      onChange({ ...note, status: 'offline_ready', error: undefined });
      return;
    }
    onChange({ ...note, status: 'uploading', error: undefined });
    try {
      const stagedVoiceNoteId = await uploadStagedVoiceNote(
        token,
        note.dataUrl,
        note.fileName,
        note.durationSec
      );
      onChange({ ...note, status: 'ready', stagedVoiceNoteId, error: undefined });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/failed to fetch|network|offline/i.test(msg)) {
        onChange({ ...note, status: 'offline_ready', error: undefined });
      } else {
        onChange({ ...note, status: 'failed', error: msg || t('voice.uploadFailed') });
      }
    }
  };

  const startRecording = async () => {
    setPermError(null);
    if (!isSupported) {
      setPermError(t('voice.unsupportedRecorder'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickSupportedAudioMime();
      const options: MediaRecorderOptions = mimeType
        ? { mimeType, audioBitsPerSecond: 24_000 }
        : { audioBitsPerSecond: 24_000 };

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, options);
      } catch {
        // iOS Safari / Firefox fallback without explicit bitrate
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const finalDuration = Math.min(
          MAX_VOICE_DURATION_SEC,
          Math.max(1, (Date.now() - startMsRef.current) / 1000)
        );
        cleanupStream();
        setRecording(false);
        const actualMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: actualMime });
        if (blob.size === 0) return;

        void blobToDataUrl(blob).then((dataUrl) => {
          const ext = mimeToExt(actualMime);
          const note: RecordedVoiceNote = {
            dataUrl,
            fileName: `voice_note_${Date.now()}${ext}`,
            mimeType: actualMime.split(';')[0],
            durationSec: Number(finalDuration.toFixed(1)),
            sizeBytes: blob.size,
            status: 'uploading',
          };
          void uploadRecording(note);
        });
      };

      recorderRef.current = recorder;
      startMsRef.current = Date.now();
      setElapsedSec(0);
      setRecording(true);
      recorder.start(500);

      timerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - startMsRef.current) / 1000);
        setElapsedSec(Math.min(MAX_VOICE_DURATION_SEC, sec));
        if (sec >= MAX_VOICE_DURATION_SEC && recorder.state === 'recording') {
          recorder.stop();
        }
      }, 250);
    } catch (err) {
      cleanupStream();
      setRecording(false);
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: string }).name) : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setPermError(t('voice.permissionDenied'));
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setPermError(t('voice.noMicFound'));
      } else {
        setPermError(t('voice.unsupportedRecorder'));
      }
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const togglePlayPreview = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      void el.play().catch(() => setPlaying(false));
    }
  };

  const handleDelete = () => {
    if (audioRef.current) audioRef.current.pause();
    setPlaying(false);
    setPreviewTime(0);
    setPermError(null);
    onChange(null);
  };

  if (!isSupported && !value) {
    return (
      <div className="rounded-lg border border-[#D4D0C5] bg-[#EFEDE7]/70 p-3 text-xs text-[#536058] flex items-start gap-2">
        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#9A5B13]" />
        <span>{t('voice.unsupportedRecorder')}</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* Idle: Large friendly Record button */}
      {!recording && !value && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => void startRecording()}
            className={`inline-flex w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl border-2 border-[#1B5E3A] bg-[#E8F1EC]/60 px-5 text-sm font-semibold text-[#1B5E3A] hover:bg-[#E8F1EC] active:scale-[0.99] transition cursor-pointer ${
              compact ? 'min-h-[44px] py-2' : 'min-h-[52px] py-3'
            }`}
          >
            <Mic className="h-5 w-5 shrink-0" />
            <span>{t('voice.recordBtn')}</span>
          </button>
          <p className="text-[11px] text-[#536058]">{t('voice.permissionHint')}</p>
        </div>
      )}

      {/* Recording active */}
      {recording && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-[#DC2626]/50 bg-[#FEF2F2] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="h-3.5 w-3.5 rounded-full bg-[#DC2626] animate-pulse shrink-0" />
            <div>
              <p className="text-sm font-semibold text-[#991B1B]">{t('voice.recording')}</p>
              <p className="text-xs font-mono text-[#7F1D1D] tabular-nums">
                {formatAudioDuration(elapsedSec)} / {formatAudioDuration(MAX_VOICE_DURATION_SEC)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex items-center gap-2 rounded-lg bg-[#991B1B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#7F1D1D] min-h-[44px] cursor-pointer"
          >
            <Square className="h-4 w-4 fill-current" />
            <span>{t('voice.stopBtn')}</span>
          </button>
        </div>
      )}

      {/* Preview before send */}
      {!recording && value && (
        <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-3 space-y-2.5">
          <audio
            ref={audioRef}
            src={value.dataUrl}
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              setPreviewTime(0);
            }}
            onTimeUpdate={(e) => setPreviewTime(e.currentTarget.currentTime)}
            className="sr-only"
          />
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label={playing ? t('voice.pause') : t('voice.play')}
              onClick={togglePlayPreview}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1B5E3A] text-white hover:bg-[#14472B] cursor-pointer"
            >
              {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5" />}
            </button>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1B241E] truncate">
                  {t('voice.previewLabel')}
                </span>
                <span className="font-mono text-[#536058] tabular-nums shrink-0">
                  {formatAudioDuration(previewTime)} / {formatAudioDuration(value.durationSec)} ·{' '}
                  {formatSize(value.sizeBytes)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#D4D0C5]">
                <div
                  className="h-full rounded-full bg-[#1B5E3A] transition-all duration-150"
                  style={{
                    width: `${
                      value.durationSec > 0
                        ? Math.min(100, (previewTime / value.durationSec) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium">
              {value.status === 'uploading' && (
                <span className="inline-flex items-center gap-1 text-[#1B5E3A]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t('voice.uploading')}
                </span>
              )}
              {value.status === 'ready' && (
                <span className="inline-flex items-center gap-1 text-[#166534]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('voice.readyToSend')}
                </span>
              )}
              {value.status === 'offline_ready' && (
                <span className="inline-flex items-center gap-1 text-[#9A5B13]">
                  <WifiOff className="h-3.5 w-3.5" />
                  {t('voice.waitingToSend')} — {t('voice.offlineSaved')}
                </span>
              )}
              {value.status === 'failed' && (
                <span className="inline-flex items-center gap-1 text-[#991B1B]">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {value.error || t('voice.uploadFailed')}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {value.status === 'failed' && (
                <button
                  type="button"
                  onClick={() => void uploadRecording(value)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#991B1B] px-2.5 py-1.5 text-xs font-medium text-white cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t('voice.retry')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  handleDelete();
                  void startRecording();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1B241E] hover:bg-[#F3F2EE] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t('voice.reRecord')}
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex items-center gap-1 rounded-lg border border-[#DC2626]/30 bg-white px-2.5 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEF2F2] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('voice.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {permError && (
        <div className="flex items-start gap-2 rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] p-3 text-xs text-[#991B1B] leading-snug">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{permError}</span>
        </div>
      )}
    </div>
  );
}
