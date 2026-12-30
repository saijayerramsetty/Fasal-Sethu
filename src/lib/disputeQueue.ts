import { apiFetch } from './api.ts';

export interface QueuedEvidenceFile {
  dataUrl: string;
  fileName: string;
  fileType: string;
  caption?: string;
}

export interface QueuedVoiceAttachment {
  dataUrl: string;
  fileName: string;
  durationSec: number;
}

export interface QueuedDispute {
  clientRequestId: string;
  buyerContractId: string;
  contractCode?: string;
  category: string;
  description: string;
  evidenceFiles: QueuedEvidenceFile[];
  voiceNote?: QueuedVoiceAttachment;
  createdAt: string;
  lastError?: string;
}

const STORAGE_KEY = 'fasal_setu_dispute_queue_v1';

export function getQueuedDisputes(contractId?: string): QueuedDispute[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueuedDispute[];
    if (!Array.isArray(parsed)) return [];
    return contractId ? parsed.filter((d) => d.buyerContractId === contractId) : parsed;
  } catch {
    return [];
  }
}

function saveQueue(items: QueuedDispute[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function enqueueDispute(item: QueuedDispute): { saved: boolean; error?: string } {
  try {
    const existing = getQueuedDisputes().filter((q) => q.clientRequestId !== item.clientRequestId);
    const next = [...existing, item];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return { saved: true };
  } catch {
    return { saved: false, error: 'Storage limit reached on device. Please remove a photo or retry online.' };
  }
}

export function removeQueuedDispute(clientRequestId: string): void {
  saveQueue(getQueuedDisputes().filter((q) => q.clientRequestId !== clientRequestId));
}

let flushing = false;

export async function flushDisputeQueue(
  token: string,
  onSynced?: (sentCount: number) => void
): Promise<number> {
  if (flushing || !navigator.onLine) return 0;
  const queue = getQueuedDisputes();
  if (queue.length === 0) return 0;

  flushing = true;
  let sentCount = 0;
  try {
    const remaining: QueuedDispute[] = [];
    for (const item of queue) {
      try {
        await apiFetch(
          '/api/disputes',
          {
            method: 'POST',
            body: JSON.stringify({
              buyerContractId: item.buyerContractId,
              category: item.category,
              description: item.description,
              evidenceFiles: item.evidenceFiles,
              clientRequestId: item.clientRequestId,
              ...(item.voiceNote
                ? {
                    voiceNoteDataUrl: item.voiceNote.dataUrl,
                    voiceNoteFileName: item.voiceNote.fileName,
                    voiceNoteDurationSec: item.voiceNote.durationSec,
                  }
                : {}),
            }),
          },
          token
        );
        sentCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error';
        const isRetryable =
          typeof navigator !== 'undefined' && !navigator.onLine
            ? true
            : /failed to fetch|network|offline|timeout|5\d\d|econn/i.test(msg);
        if (isRetryable) {
          remaining.push({ ...item, lastError: msg });
        }
      }
    }
    saveQueue(remaining);
    if (sentCount > 0) {
      onSynced?.(sentCount);
    }
  } finally {
    flushing = false;
  }
  return sentCount;
}
