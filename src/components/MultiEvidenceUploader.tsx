import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { processEvidenceImage } from '../lib/imageProcessor.ts';
import type { QueuedEvidenceFile } from '../lib/disputeQueue.ts';

export type UploadItemStatus = 'processing' | 'uploading' | 'done' | 'failed' | 'queued_offline';

export interface EvidenceUploadItem {
  localId: string;
  file: File;
  fileName: string;
  fileType: string;
  previewDataUrl?: string;
  status: UploadItemStatus;
  stageLabel?: 'converting_heic' | 'compressing';
  progress: number;
  stagedUploadId?: string;
  error?: string;
  sizeBytes?: number;
}

export interface MultiEvidenceState {
  count: number;
  uploading: boolean;
  hasFailed: boolean;
  stagedUploadIds: string[];
  offlineFiles: QueuedEvidenceFile[];
  ready: boolean;
}

function uploadStagedWithProgress(
  token: string,
  dataUrl: string,
  fileName: string,
  onProgress: (pct: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/disputes/evidence/stage');
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.timeout = 45_000;

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(96, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as { staged?: { id?: string } };
          if (parsed.staged?.id) {
            onProgress(100);
            resolve(parsed.staged.id);
            return;
          }
          reject(new Error('Upload confirmation missing.'));
        } catch {
          reject(new Error('Invalid server response.'));
        }
      } else {
        try {
          const errJson = JSON.parse(xhr.responseText) as { error?: string };
          reject(new Error(errJson.error || `Upload failed (${xhr.status})`));
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`));
        }
      }
    };
    xhr.onerror = () => reject(new Error('Network error while uploading photo.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out. Please retry.'));
    xhr.send(JSON.stringify({ dataUrl, fileName }));
  });
}

function formatSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function computeEvidenceState(items: EvidenceUploadItem[]): MultiEvidenceState {
  const uploading = items.some((x) => x.status === 'processing' || x.status === 'uploading');
  const hasFailed = items.some((x) => x.status === 'failed');
  const stagedUploadIds = items
    .filter((x) => x.status === 'done' && Boolean(x.stagedUploadId))
    .map((x) => x.stagedUploadId as string);
  const offlineFiles: QueuedEvidenceFile[] = items
    .filter((x) => Boolean(x.previewDataUrl) && (x.status === 'queued_offline' || x.status === 'done'))
    .map((x) => ({
      dataUrl: x.previewDataUrl as string,
      fileName: x.fileName,
      fileType: x.fileType || 'image/jpeg',
    }));
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const ready =
    !uploading &&
    !hasFailed &&
    (items.length === 0 || (isOffline ? offlineFiles.length === items.length : stagedUploadIds.length === items.length));
  return {
    count: items.length,
    uploading,
    hasFailed,
    stagedUploadIds,
    offlineFiles,
    ready,
  };
}

export function MultiEvidenceUploader({
  token,
  items,
  onChange,
  maxFiles = 5,
  disabled = false,
  compact = false,
}: {
  token: string;
  items: EvidenceUploadItem[];
  onChange: (updater: (prev: EvidenceUploadItem[]) => EvidenceUploadItem[]) => void;
  maxFiles?: number;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);

  const runItemPipeline = async (localId: string, file: File) => {
    try {
      const processed = await processEvidenceImage(file, (stage) => {
        onChange((prev) =>
          prev.map((it) =>
            it.localId === localId ? { ...it, status: 'processing', stageLabel: stage, error: undefined } : it
          )
        );
      });

      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (isOffline) {
        onChange((prev) =>
          prev.map((it) =>
            it.localId === localId
              ? {
                  ...it,
                  previewDataUrl: processed.dataUrl,
                  fileName: processed.fileName,
                  fileType: processed.mimeType,
                  sizeBytes: processed.sizeBytes,
                  status: 'queued_offline',
                  progress: 100,
                  error: undefined,
                }
              : it
          )
        );
        return;
      }

      onChange((prev) =>
        prev.map((it) =>
          it.localId === localId
            ? {
                ...it,
                previewDataUrl: processed.dataUrl,
                fileName: processed.fileName,
                fileType: processed.mimeType,
                sizeBytes: processed.sizeBytes,
                status: 'uploading',
                progress: 8,
                error: undefined,
              }
            : it
        )
      );

      const stagedUploadId = await uploadStagedWithProgress(
        token,
        processed.dataUrl,
        processed.fileName,
        (pct) => {
          onChange((prev) =>
            prev.map((it) => (it.localId === localId ? { ...it, progress: pct } : it))
          );
        }
      );

      onChange((prev) =>
        prev.map((it) =>
          it.localId === localId
            ? { ...it, status: 'done', progress: 100, stagedUploadId, error: undefined }
            : it
        )
      );
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const friendly =
        rawMsg === 'UNSUPPORTED_FORMAT'
          ? t('evidence.invalidFormat')
          : rawMsg || t('evidence.uploadFailed');
      onChange((prev) =>
        prev.map((it) =>
          it.localId === localId ? { ...it, status: 'failed', error: friendly, progress: 0 } : it
        )
      );
    }
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPickerError(null);
    const chosen = Array.from(e.target.files || []);
    e.target.value = '';
    if (chosen.length === 0) return;

    const remaining = maxFiles - items.length;
    if (remaining <= 0) {
      setPickerError(t('evidence.maxPhotos'));
      return;
    }

    const slice = chosen.slice(0, remaining);
    if (chosen.length > remaining) {
      setPickerError(t('evidence.maxPhotos'));
    }

    const newEntries: EvidenceUploadItem[] = slice.map((file, idx) => ({
      localId: `up_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      file,
      fileName: file.name || `photo_${idx + 1}.jpg`,
      fileType: file.type || 'image/jpeg',
      status: 'processing',
      stageLabel: 'compressing',
      progress: 0,
    }));

    onChange((prev) => [...prev, ...newEntries]);
    for (const entry of newEntries) {
      void runItemPipeline(entry.localId, entry.file);
    }
  };

  const handleRetry = (item: EvidenceUploadItem) => {
    if (item.previewDataUrl) {
      // Retry upload directly if image was already converted & compressed
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (isOffline) {
        onChange((prev) =>
          prev.map((it) =>
            it.localId === item.localId
              ? { ...it, status: 'queued_offline', progress: 100, error: undefined }
              : it
          )
        );
        return;
      }
      onChange((prev) =>
        prev.map((it) =>
          it.localId === item.localId ? { ...it, status: 'uploading', progress: 10, error: undefined } : it
        )
      );
      void uploadStagedWithProgress(token, item.previewDataUrl, item.fileName, (pct) => {
        onChange((prev) =>
          prev.map((it) => (it.localId === item.localId ? { ...it, progress: pct } : it))
        );
      })
        .then((stagedUploadId) => {
          onChange((prev) =>
            prev.map((it) =>
              it.localId === item.localId
                ? { ...it, status: 'done', progress: 100, stagedUploadId, error: undefined }
                : it
            )
          );
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : t('evidence.uploadFailed');
          onChange((prev) =>
            prev.map((it) =>
              it.localId === item.localId ? { ...it, status: 'failed', error: msg, progress: 0 } : it
            )
          );
        });
    } else {
      void runItemPipeline(item.localId, item.file);
    }
  };

  const handleRemove = (localId: string) => {
    onChange((prev) => prev.filter((it) => it.localId !== localId));
  };

  const state = computeEvidenceState(items);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={disabled || items.length >= maxFiles}
          onClick={() => inputRef.current?.click()}
          className={`inline-flex items-center gap-2 rounded-lg border border-dashed border-[#1B5E3A]/50 bg-[#E8F1EC]/30 px-3.5 py-2 text-xs font-medium text-[#1B5E3A] hover:bg-[#E8F1EC]/60 disabled:opacity-50 cursor-pointer ${
            compact ? 'min-h-[38px]' : 'min-h-[42px]'
          }`}
        >
          <Camera className="h-4 w-4 shrink-0" />
          <span>{t('evidence.addPhotos')}</span>
        </button>
        <span className="text-xs text-[#536058] tabular-nums">
          {t('evidence.photoCount', { count: items.length })}
        </span>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        onChange={handleFilesSelected}
        className="sr-only"
      />

      <p className="text-[11px] text-[#536058]">{t('evidence.formatHint')}</p>

      {pickerError && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-[#991B1B]">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {pickerError}
        </p>
      )}

      {items.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {items.map((item) => (
            <div
              key={item.localId}
              className={`relative flex items-start gap-2.5 rounded-lg border p-2 ${
                item.status === 'failed'
                  ? 'border-[#DC2626]/40 bg-[#FEF2F2]/60'
                  : item.status === 'done'
                  ? 'border-[#1B5E3A]/30 bg-[#ECFDF5]/40'
                  : 'border-[#E2DFD7] bg-white'
              }`}
            >
              <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md border border-[#E2DFD7] bg-[#F3F2EE] flex items-center justify-center">
                {item.previewDataUrl ? (
                  <img
                    src={item.previewDataUrl}
                    alt={item.fileName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Loader2 className="h-5 w-5 animate-spin text-[#1B5E3A]" />
                )}
              </div>

              <div className="min-w-0 flex-1 pr-5">
                <p className="truncate text-xs font-medium text-[#1B241E]">{item.fileName}</p>
                {item.sizeBytes ? (
                  <p className="text-[11px] text-[#536058] tabular-nums">{formatSize(item.sizeBytes)}</p>
                ) : null}

                {item.status === 'processing' && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-[#1B5E3A]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {item.stageLabel === 'converting_heic'
                      ? t('evidence.convertingHeic')
                      : t('evidence.compressing')}
                  </p>
                )}

                {item.status === 'uploading' && (
                  <div className="mt-1.5 space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2DFD7]">
                      <div
                        className="h-full rounded-full bg-[#1B5E3A] transition-all duration-150"
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                    <p className="text-[11px] font-medium text-[#1B5E3A] tabular-nums">
                      {t('evidence.uploading', { pct: item.progress })}
                    </p>
                  </div>
                )}

                {item.status === 'done' && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[#166534]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    {t('evidence.uploaded')}
                  </p>
                )}

                {item.status === 'queued_offline' && (
                  <p className="mt-1 text-[11px] font-medium text-[#9A5B13]">
                    {t('evidence.waitingToSend')}
                  </p>
                )}

                {item.status === 'failed' && (
                  <div className="mt-1 space-y-1">
                    <p className="text-[11px] text-[#991B1B] leading-snug">
                      {item.error || t('evidence.uploadFailed')}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleRetry(item)}
                      className="inline-flex items-center gap-1 rounded bg-[#991B1B] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-[#7F1D1D] cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      {t('evidence.retry')}
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label={t('evidence.remove')}
                onClick={() => handleRemove(item.localId)}
                className="absolute top-1.5 right-1.5 rounded p-0.5 text-[#536058] hover:bg-[#F3F2EE] hover:text-[#1B241E] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {state.uploading && (
        <p className="text-[11px] font-medium text-[#9A5B13]">{t('evidence.waitUploading')}</p>
      )}
      {state.hasFailed && (
        <p className="text-[11px] font-medium text-[#991B1B]">{t('evidence.blockedFailed')}</p>
      )}
    </div>
  );
}
