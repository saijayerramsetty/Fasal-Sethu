import { ApiError, apiFetch } from './api.ts';
import {
  emitSyncChange,
  generateIdempotencyId,
  offlineDb,
  setMeta,
  type OutboxActionType,
  type OutboxAttachment,
  type OutboxItem,
} from './offlineDb.ts';

export const MAX_SYNC_RETRIES = 5;
const BASE_BACKOFF_MS = 2000;
const MAX_BACKOFF_MS = 60_000;

export interface EnqueueOptions {
  id?: string;
  userId: string;
  actionType: OutboxActionType;
  endpoint: string;
  method?: 'POST' | 'PATCH';
  payload: Record<string, unknown>;
  attachments?: Array<Omit<OutboxAttachment, 'progress' | 'status'>>;
  targetId?: string;
  labelKey: string;
  labelParams?: Record<string, string | number>;
  isConfirmationAction?: boolean; // Accept contract / accept offer → 'pending_confirmation'
}

export async function enqueueOutboxAction(opts: EnqueueOptions): Promise<OutboxItem> {
  const id = opts.id || generateIdempotencyId();
  const now = new Date().toISOString();
  const item: OutboxItem = {
    id,
    userId: opts.userId,
    order: Date.now(),
    actionType: opts.actionType,
    endpoint: opts.endpoint,
    method: opts.method || 'POST',
    payload: {
      ...opts.payload,
      clientRequestId: id,
      deviceCreatedAt: now,
    },
    attachments: opts.attachments?.map((a) => ({
      ...a,
      progress: 0,
      status: 'pending',
    })),
    targetId: opts.targetId,
    labelKey: opts.labelKey,
    labelParams: opts.labelParams,
    createdAt: now,
    status: opts.isConfirmationAction ? 'pending_confirmation' : 'pending',
    retryCount: 0,
    updatedAt: now,
  };
  await offlineDb.outbox.put(item);
  emitSyncChange();
  return item;
}

export async function getOutboxItemsForUser(userId: string): Promise<OutboxItem[]> {
  try {
    const items = await offlineDb.outbox.where('userId').equals(userId).toArray();
    return items.sort((a, b) => a.order - b.order);
  } catch {
    return [];
  }
}

export async function retryOutboxItem(id: string): Promise<void> {
  const existing = await offlineDb.outbox.get(id);
  if (!existing) return;
  const resetStatus =
    existing.actionType === 'contract_accept_farmer' ||
    existing.actionType === 'contract_accept_buyer' ||
    existing.actionType === 'negotiation_accept'
      ? 'pending_confirmation'
      : 'pending';
  await offlineDb.outbox.update(id, {
    status: resetStatus,
    retryCount: 0,
    nextRetryAt: undefined,
    lastError: undefined,
    updatedAt: new Date().toISOString(),
  });
  emitSyncChange();
}

export async function retryAllFailedOutbox(userId: string): Promise<void> {
  const items = await getOutboxItemsForUser(userId);
  for (const item of items) {
    if (item.status === 'failed') {
      await retryOutboxItem(item.id);
    }
  }
}

export async function removeOutboxItem(id: string): Promise<void> {
  await offlineDb.outbox.delete(id);
  emitSyncChange();
}

let isFlushing = false;
let authExpiredDetected = false;

export function hasSyncAuthExpired(): boolean {
  return authExpiredDetected;
}

export function clearSyncAuthExpired(): void {
  authExpiredDetected = false;
  emitSyncChange();
}

export function isSyncRunning(): boolean {
  return isFlushing;
}

function getBackoffMs(retryCount: number): number {
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.max(0, retryCount - 1)));
}

function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (err instanceof ApiError) return err.status >= 500 || err.status === 0;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message : '';
  return /failed to fetch|network|offline|timeout|econn|load failed/i.test(msg);
}

function extractCreatedRecordId(actionType: OutboxActionType, res: Record<string, unknown>): string | undefined {
  if (actionType === 'milestone_update' && res.milestone && typeof res.milestone === 'object') {
    return String((res.milestone as { id?: string }).id || '');
  }
  if (actionType === 'dispute_create' && res.dispute && typeof res.dispute === 'object') {
    return String((res.dispute as { id?: string }).id || '');
  }
  if (actionType === 'declare_supply' && res.entry && typeof res.entry === 'object') {
    return String((res.entry as { id?: string }).id || '');
  }
  if (actionType === 'contract_change_request' && res.changeRequest && typeof res.changeRequest === 'object') {
    return String((res.changeRequest as { id?: string }).id || '');
  }
  if (actionType === 'negotiation_offer' && res.offer && typeof res.offer === 'object') {
    return String((res.offer as { id?: string }).id || '');
  }
  return undefined;
}

function mapActionToVoiceTarget(actionType: OutboxActionType): string | null {
  switch (actionType) {
    case 'milestone_update':
      return 'milestone';
    case 'dispute_create':
      return 'dispute';
    case 'declare_supply':
      return 'supply_entry';
    case 'contract_change_request':
      return 'change_request';
    case 'negotiation_offer':
      return 'negotiation_offer';
    default:
      return null;
  }
}

async function uploadAttachmentsForItem(
  item: OutboxItem,
  token: string,
  parentId: string
): Promise<{ allDone: boolean; failedError?: string; authExpired?: boolean }> {
  if (!item.attachments || item.attachments.length === 0) {
    return { allDone: true };
  }
  const updatedAttachments = [...item.attachments];
  for (let i = 0; i < updatedAttachments.length; i++) {
    const att = updatedAttachments[i];
    if (att.status === 'uploaded') continue;

    updatedAttachments[i] = { ...att, status: 'uploading', progress: 25 };
    await offlineDb.outbox.update(item.id, {
      attachments: updatedAttachments,
      updatedAt: new Date().toISOString(),
    });
    emitSyncChange();

    try {
      if (att.kind === 'audio') {
        const targetType = mapActionToVoiceTarget(item.actionType);
        if (targetType) {
          await apiFetch(
            '/api/voice-notes',
            {
              method: 'POST',
              body: JSON.stringify({
                targetType,
                targetId: parentId,
                dataUrl: att.dataUrl,
                fileName: att.fileName,
                durationSec: att.durationSec || 1,
                clientRequestId: `${item.id}:att:${att.id}`,
                deviceCreatedAt: item.createdAt,
              }),
            },
            token
          );
        }
      } else if (att.kind === 'photo' && item.actionType === 'dispute_create') {
        const attKey = `${item.id}:att:${att.id}`;
        await apiFetch(
          `/api/disputes/${encodeURIComponent(parentId)}/evidence`,
          {
            method: 'POST',
            headers: { 'Idempotency-Key': attKey },
            body: JSON.stringify({
              files: [{ dataUrl: att.dataUrl, fileName: att.fileName }],
              caption: att.caption,
              clientRequestId: attKey,
              deviceCreatedAt: item.createdAt,
            }),
          },
          token
        );
      }

      updatedAttachments[i] = { ...att, status: 'uploaded', progress: 100, lastError: undefined };
      await offlineDb.outbox.update(item.id, {
        attachments: updatedAttachments,
        updatedAt: new Date().toISOString(),
      });
      emitSyncChange();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        updatedAttachments[i] = { ...att, status: 'pending', progress: 0 };
        await offlineDb.outbox.update(item.id, { attachments: updatedAttachments });
        return { allDone: false, authExpired: true };
      }
      const msg = err instanceof Error ? err.message : 'Upload failed';
      updatedAttachments[i] = { ...att, status: 'failed', progress: 0, lastError: msg };
      await offlineDb.outbox.update(item.id, {
        attachments: updatedAttachments,
        updatedAt: new Date().toISOString(),
      });
      emitSyncChange();
      return { allDone: false, failedError: msg };
    }
  }
  return { allDone: true };
}

export interface FlushResult {
  syncedCount: number;
  failedCount: number;
  rejectedCount: number;
  authExpired: boolean;
}

/**
 * Flush queued outbox items in strict FIFO order with exponential backoff and file-uploads-last.
 */
export async function flushOutbox(
  token: string,
  userId: string,
  options: { force?: boolean; onAfterSync?: () => Promise<void> | void } = {}
): Promise<FlushResult> {
  const empty: FlushResult = { syncedCount: 0, failedCount: 0, rejectedCount: 0, authExpired: false };
  if (isFlushing || !token || !userId) return empty;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return empty;

  const items = await getOutboxItemsForUser(userId);
  const nowMs = Date.now();
  const candidates = items.filter((item) => {
    if (item.status !== 'pending' && item.status !== 'pending_confirmation' && item.status !== 'sending') {
      return false;
    }
    if (!options.force && item.nextRetryAt && item.nextRetryAt > nowMs) {
      return false;
    }
    return true;
  });

  if (candidates.length === 0) return empty;

  isFlushing = true;
  authExpiredDetected = false;
  emitSyncChange();

  let syncedCount = 0;
  let failedCount = 0;
  let rejectedCount = 0;
  let authExpired = false;

  try {
    for (const item of candidates) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;

      await offlineDb.outbox.update(item.id, {
        status: 'sending',
        updatedAt: new Date().toISOString(),
      });
      emitSyncChange();

      try {
        let parentId = item.parentRecordCreatedId || item.targetId;
        let serverTimestamp = item.serverTimestamp;

        // Step 1: Send the core record first (idempotent via Idempotency-Key + clientRequestId)
        if (!item.parentRecordCreatedId) {
          const response = await apiFetch<Record<string, unknown>>(
            item.endpoint,
            {
              method: item.method,
              headers: { 'Idempotency-Key': item.id },
              body: JSON.stringify({
                ...item.payload,
                clientRequestId: item.id,
                deviceCreatedAt: item.createdAt,
              }),
            },
            token
          );

          const extracted = extractCreatedRecordId(item.actionType, response);
          if (extracted) parentId = extracted;
          serverTimestamp =
            (typeof response.serverTimestamp === 'string' && response.serverTimestamp) ||
            new Date().toISOString();

          // Persist parent ID immediately so a mid-sync crash/interruption never duplicates the parent record
          await offlineDb.outbox.update(item.id, {
            parentRecordCreatedId: parentId || item.id,
            serverTimestamp,
            updatedAt: new Date().toISOString(),
          });
        }

        // Step 2: Upload any compressed photos / voice notes LAST with individual progress & retry
        if (item.attachments && item.attachments.length > 0 && parentId) {
          const fresh = (await offlineDb.outbox.get(item.id)) || item;
          const attResult = await uploadAttachmentsForItem(fresh, token, parentId);
          if (attResult.authExpired) {
            authExpired = true;
            authExpiredDetected = true;
            await offlineDb.outbox.update(item.id, {
              status: 'pending',
              updatedAt: new Date().toISOString(),
            });
            break;
          }
          if (!attResult.allDone) {
            const nextRetries = item.retryCount + 1;
            await offlineDb.outbox.update(item.id, {
              status: nextRetries >= MAX_SYNC_RETRIES ? 'failed' : 'pending',
              retryCount: nextRetries,
              nextRetryAt:
                nextRetries >= MAX_SYNC_RETRIES
                  ? undefined
                  : Date.now() + getBackoffMs(nextRetries),
              lastError: attResult.failedError || 'File upload failed',
              updatedAt: new Date().toISOString(),
            });
            if (nextRetries >= MAX_SYNC_RETRIES) failedCount += 1;
            emitSyncChange();
            continue;
          }
        }

        await offlineDb.outbox.update(item.id, {
          status: 'synced',
          serverTimestamp: serverTimestamp || new Date().toISOString(),
          lastError: undefined,
          nextRetryAt: undefined,
          updatedAt: new Date().toISOString(),
        });
        syncedCount += 1;
        await setMeta('lastSuccessfulSyncAt', new Date().toISOString());
        emitSyncChange();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          // Session expired: preserve ALL queued items and ask user to sign in again!
          authExpired = true;
          authExpiredDetected = true;
          const restoreStatus =
            item.actionType === 'contract_accept_farmer' ||
            item.actionType === 'contract_accept_buyer' ||
            item.actionType === 'negotiation_accept'
              ? 'pending_confirmation'
              : 'pending';
          await offlineDb.outbox.update(item.id, {
            status: restoreStatus,
            updatedAt: new Date().toISOString(),
          });
          break;
        }

        if (err instanceof ApiError && (err.status === 409 || (err.status >= 400 && err.status < 500))) {
          // Conflict or server rejection (e.g., offer withdrawn/changed while offline)
          await offlineDb.outbox.update(item.id, {
            status: 'rejected',
            serverNote: err.message,
            lastError: err.message,
            nextRetryAt: undefined,
            updatedAt: new Date().toISOString(),
          });
          rejectedCount += 1;
          emitSyncChange();
          continue;
        }

        // Retryable network / 5xx error with exponential backoff
        const nextRetries = item.retryCount + 1;
        const msg = err instanceof Error ? err.message : 'Network error';
        const exhausted = nextRetries >= MAX_SYNC_RETRIES;
        const pendingStatus =
          item.actionType === 'contract_accept_farmer' ||
          item.actionType === 'contract_accept_buyer' ||
          item.actionType === 'negotiation_accept'
            ? 'pending_confirmation'
            : 'pending';

        await offlineDb.outbox.update(item.id, {
          status: exhausted ? 'failed' : pendingStatus,
          retryCount: nextRetries,
          nextRetryAt: exhausted ? undefined : Date.now() + getBackoffMs(nextRetries),
          lastError: msg,
          updatedAt: new Date().toISOString(),
        });
        if (exhausted) {
          failedCount += 1;
          // Stop FIFO queue on repeated failure so dependent items don't run out of order
          if (isNetworkFailure(err)) break;
        }
        emitSyncChange();
        if (isNetworkFailure(err)) break;
      }
    }

    if ((syncedCount > 0 || rejectedCount > 0) && options.onAfterSync) {
      await options.onAfterSync();
    }
  } finally {
    isFlushing = false;
    emitSyncChange();
  }

  return { syncedCount, failedCount, rejectedCount, authExpired };
}
