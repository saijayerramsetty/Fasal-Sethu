import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  getSpeechLocale,
  getSpeechRecognitionCtor,
  isSpeechRecognitionSupported,
  parseSpokenNumber,
  type SpeechRecognitionLike,
} from '../lib/speechUtils.ts';
import type { LangCode } from '../shared/types.ts';

/**
 * Small inline browser Web Speech API microphone shortcut for short fields (quantity, price, crop, notes).
 * - Uses en-IN / hi-IN / te-IN matching the active app language.
 * - Never auto-submits; places recognized value directly into the input so the user can check & edit.
 * - Feature-detects support & online status; hides mic button when unsupported or offline with a friendly hint.
 */
export function VoiceInputButton({
  lang,
  mode = 'text',
  onResult,
  className = '',
}: {
  lang: LangCode;
  mode?: 'text' | 'number';
  onResult: (value: string) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const [supported] = useState(() => isSpeechRecognitionSupported());
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [listening, setListening] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      setFeedback(null);
    };
    const onOffline = () => {
      setOnline(false);
      if (recRef.current) {
        try {
          recRef.current.abort();
        } catch {
          // ignore
        }
      }
      setListening(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (recRef.current) {
        try {
          recRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  if (!supported) return null;

  if (!online) {
    return (
      <span className="inline-flex items-center text-[10px] text-[#9A5B13] leading-tight">
        {t('voice.dictateHintOffline')}
      </span>
    );
  }

  const toggleListen = () => {
    setFeedback(null);
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = getSpeechLocale(lang);
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() || '';
      if (!transcript) {
        setFeedback({ kind: 'error', text: t('voice.dictateNoSpeech') });
        return;
      }
      if (mode === 'number') {
        const parsed = parseSpokenNumber(transcript);
        if (!parsed) {
          setFeedback({
            kind: 'error',
            text: t('voice.dictateInvalidNumber', { text: transcript }),
          });
          return;
        }
        onResult(parsed);
        setFeedback({ kind: 'info', text: t('voice.dictateCheckBeforeSave') });
      } else {
        onResult(transcript);
        setFeedback({ kind: 'info', text: t('voice.dictateCheckBeforeSave') });
      }
    };

    rec.onerror = (ev) => {
      setListening(false);
      const code = ev?.error || '';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setFeedback({ kind: 'error', text: t('voice.permissionDenied') });
      } else if (code === 'no-speech') {
        setFeedback({ kind: 'error', text: t('voice.dictateNoSpeech') });
      } else if (code === 'network') {
        setFeedback({ kind: 'error', text: t('voice.dictateNetworkError') });
      } else {
        setFeedback({ kind: 'error', text: t('voice.dictateNoSpeech') });
      }
    };

    rec.onend = () => {
      setListening(false);
    };

    recRef.current = rec;
    try {
      setListening(true);
      setFeedback({ kind: 'info', text: t('voice.listening') });
      rec.start();
    } catch {
      setListening(false);
      setFeedback({ kind: 'error', text: t('voice.permissionDenied') });
    }
  };

  return (
    <span className={`inline-flex flex-col items-end gap-0.5 ${className}`}>
      <button
        type="button"
        onClick={toggleListen}
        aria-label={listening ? t('voice.dictateStop') : t('voice.dictateLabel')}
        title={listening ? t('voice.dictateStop') : t('voice.dictateLabel')}
        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition cursor-pointer ${
          listening
            ? 'border-[#DC2626] bg-[#FEF2F2] text-[#991B1B] animate-pulse'
            : 'border-[#D4D0C5] bg-white text-[#1B5E3A] hover:bg-[#E8F1EC]'
        }`}
      >
        {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </button>
      {feedback && (
        <span
          className={`max-w-[220px] text-right text-[10px] leading-tight ${
            feedback.kind === 'error' ? 'text-[#991B1B]' : 'text-[#1B5E3A]'
          }`}
        >
          {feedback.text}
        </span>
      )}
    </span>
  );
}
