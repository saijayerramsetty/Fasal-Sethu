import React, { useEffect, useState } from 'react';
import {
  Camera,
  Download,
  ImageOff,
  Lock,
  RefreshCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api.ts';
import { formatDateTime } from '../lib/notificationFormat.ts';
import { getLocalized } from '../shared/constants.ts';
import type { DisputeEvidence, LangCode } from '../shared/types.ts';
import {
  MultiEvidenceUploader,
  computeEvidenceState,
  type EvidenceUploadItem,
} from './MultiEvidenceUploader.tsx';

function appendDownloadFlag(url: string): string {
  return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
}

export function EvidenceGallery({
  disputeId,
  initialEvidence,
  token,
  lang,
  canUpload = false,
  isCounterEvidence = false,
  onUploaded,
}: {
  disputeId: string;
  initialEvidence: DisputeEvidence[];
  token: string;
  lang: LangCode;
  canUpload?: boolean;
  isCounterEvidence?: boolean;
  onUploaded?: () => Promise<void> | void;
}) {
  const { t } = useTranslation();
  const [evidence, setEvidence] = useState<DisputeEvidence[]>(initialEvidence);
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<DisputeEvidence | null>(null);
  const [zoom, setZoom] = useState(1);

  const [uploaderOpen, setUploaderOpen] = useState(false);
  const [uploadItems, setUploadItems] = useState<EvidenceUploadItem[]>([]);
  const [caption, setCaption] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    setEvidence(initialEvidence);
  }, [initialEvidence]);

  useEffect(() => {
    if (!lightboxItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxItem(null);
        setZoom(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxItem]);

  const refreshSignedUrls = async () => {
    setRefreshing(true);
    try {
      const res = await apiFetch<{ evidence: DisputeEvidence[] }>(
        `/api/disputes/${disputeId}/evidence`,
        {},
        token
      );
      setEvidence(res.evidence || []);
      setFailedIds({});
    } catch {
      // Leave retry button visible
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveEvidence = async () => {
    const state = computeEvidenceState(uploadItems);
    if (uploadItems.length === 0) {
      setUploadError(t('evidence.minOnePhoto'));
      return;
    }
    if (!state.ready) {
      setUploadError(state.hasFailed ? t('evidence.blockedFailed') : t('evidence.waitUploading'));
      return;
    }
    setSaving(true);
    setUploadError(null);
    try {
      const res = await apiFetch<{ evidence: DisputeEvidence[] }>(
        `/api/disputes/${disputeId}/evidence`,
        {
          method: 'POST',
          body: JSON.stringify({
            stagedUploadIds: state.stagedUploadIds,
            caption: caption.trim() || undefined,
          }),
        },
        token
      );
      setEvidence((prev) => [...prev, ...(res.evidence || [])]);
      setUploadItems([]);
      setCaption('');
      setUploaderOpen(false);
      if (onUploaded) await onUploaded();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setSaving(false);
    }
  };

  const uploadState = computeEvidenceState(uploadItems);

  return (
    <div className="mt-3 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2]/70 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5 text-[#1B5E3A]" />
          <span className="text-xs font-semibold text-[#1B241E]">
            {t('evidence.title')} ({evidence.length})
          </span>
        </div>
        {canUpload && (
          <button
            type="button"
            onClick={() => setUploaderOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B5E3A]/40 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1B5E3A] hover:bg-[#E8F1EC] cursor-pointer"
          >
            <Camera className="h-3.5 w-3.5" />
            {isCounterEvidence ? t('evidence.addCounterEvidence') : t('evidence.addMoreEvidence')}
          </button>
        )}
      </div>

      {evidence.length === 0 ? (
        <p className="text-xs text-[#536058]">{t('evidence.noEvidence')}</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {evidence.map((ev) => {
            const uploaderName = getLocalized(
              {
                nameEn: ev.uploadedByName,
                nameHi: ev.uploadedByNameHi,
                nameTe: ev.uploadedByNameTe,
              },
              'name',
              lang
            );
            const roleLabel = t(`roles.${ev.uploadedByRole}`, { defaultValue: ev.uploadedByRole });
            const hasFailed = Boolean(failedIds[ev.id]) || !ev.signedUrl;

            return (
              <div
                key={ev.id}
                className="flex flex-col overflow-hidden rounded-lg border border-[#E2DFD7] bg-white"
              >
                <div className="relative aspect-square w-full overflow-hidden bg-[#EFEDE7]">
                  {hasFailed ? (
                    <button
                      type="button"
                      disabled={refreshing}
                      onClick={() => void refreshSignedUrls()}
                      className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-2 text-center text-[11px] text-[#991B1B] hover:bg-[#FEF2F2] cursor-pointer"
                    >
                      {refreshing ? (
                        <RefreshCw className="h-5 w-5 animate-spin" />
                      ) : (
                        <ImageOff className="h-5 w-5" />
                      )}
                      <span className="leading-tight">{t('evidence.imageErrorTapRetry')}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setLightboxItem(ev);
                        setZoom(1);
                      }}
                      className="h-full w-full cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]"
                    >
                      <img
                        src={ev.signedUrl}
                        alt={ev.caption || uploaderName}
                        onError={() =>
                          setFailedIds((prev) => ({
                            ...prev,
                            [ev.id]: true,
                          }))
                        }
                        className="h-full w-full object-cover transition-transform duration-200 hover:scale-105"
                      />
                    </button>
                  )}
                  <span
                    className={`pointer-events-none absolute top-1.5 left-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      ev.uploadedByRole === 'buyer'
                        ? 'bg-[#1E4E79]/90 text-white'
                        : ev.uploadedByRole === 'fpo'
                        ? 'bg-[#1B5E3A]/90 text-white'
                        : 'bg-[#9A5B13]/90 text-white'
                    }`}
                  >
                    {roleLabel}
                  </span>
                </div>
                <div className="p-2 space-y-0.5">
                  <p className="truncate text-[11px] font-medium text-[#1B241E]">{uploaderName}</p>
                  <p className="text-[10px] text-[#536058] tabular-nums">
                    {formatDateTime(ev.createdAt, lang)}
                  </p>
                  {ev.caption && (
                    <p className="line-clamp-2 text-[10px] text-[#536058] italic">{ev.caption}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[10px] text-[#536058]">{t('evidence.privateNote')}</p>

      {canUpload && uploaderOpen && (
        <div className="mt-2 rounded-lg border border-[#1B5E3A]/30 bg-white p-3 space-y-2.5">
          <p className="text-xs font-semibold text-[#1B241E]">{t('evidence.counterTitle')}</p>
          <MultiEvidenceUploader
            token={token}
            items={uploadItems}
            onChange={setUploadItems}
            compact
          />
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            maxLength={240}
            placeholder={t('evidence.captionPlaceholder')}
            className="w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs text-[#1B241E] focus:border-[#1B5E3A] focus:outline-none"
          />
          {uploadError && <p className="text-xs font-medium text-[#991B1B]">{uploadError}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving || uploadItems.length === 0 || !uploadState.ready}
              onClick={() => void handleSaveEvidence()}
              className="rounded-lg bg-[#1B5E3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#14472B] disabled:opacity-50 cursor-pointer"
            >
              {saving ? t('auth.loading') : t('evidence.submitEvidence')}
            </button>
            <button
              type="button"
              onClick={() => {
                setUploaderOpen(false);
                setUploadItems([]);
                setCaption('');
                setUploadError(null);
              }}
              className="rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs text-[#536058] hover:bg-[#F7F6F2] cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Full-size Lightbox with Zoom & Download */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-[70] flex flex-col bg-black/90 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 text-white">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {t('evidence.uploadedBy', {
                  name: getLocalized(
                    {
                      nameEn: lightboxItem.uploadedByName,
                      nameHi: lightboxItem.uploadedByNameHi,
                      nameTe: lightboxItem.uploadedByNameTe,
                    },
                    'name',
                    lang
                  ),
                  role: t(`roles.${lightboxItem.uploadedByRole}`, {
                    defaultValue: lightboxItem.uploadedByRole,
                  }),
                })}
              </p>
              <p className="text-xs text-white/75 tabular-nums">
                {formatDateTime(lightboxItem.createdAt, lang)}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                aria-label={t('evidence.zoomOut')}
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                className="rounded-lg bg-white/15 p-2 text-white hover:bg-white/25 cursor-pointer"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-medium text-white tabular-nums hover:bg-white/25 cursor-pointer"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label={t('evidence.zoomIn')}
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                className="rounded-lg bg-white/15 p-2 text-white hover:bg-white/25 cursor-pointer"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              {lightboxItem.signedUrl && (
                <a
                  href={appendDownloadFlag(lightboxItem.signedUrl)}
                  download={lightboxItem.fileName}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs font-medium text-white hover:bg-[#14472B]"
                >
                  <Download className="h-4 w-4" />
                  <span className="hidden sm:inline">{t('evidence.download')}</span>
                </a>
              )}
              <button
                type="button"
                aria-label={t('evidence.closeLightbox')}
                onClick={() => {
                  setLightboxItem(null);
                  setZoom(1);
                }}
                className="rounded-lg bg-white/15 p-2 text-white hover:bg-white/25 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="flex flex-1 items-center justify-center overflow-auto">
            {lightboxItem.signedUrl ? (
              <img
                src={lightboxItem.signedUrl}
                alt={lightboxItem.caption || lightboxItem.fileName}
                style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
                className="max-h-full max-w-full rounded object-contain transition-transform duration-150"
              />
            ) : (
              <p className="text-sm text-white/80">{t('evidence.imageErrorTapRetry')}</p>
            )}
          </div>
          {lightboxItem.caption && (
            <p className="pt-3 text-center text-xs text-white/85">{lightboxItem.caption}</p>
          )}
        </div>
      )}
    </div>
  );
}
