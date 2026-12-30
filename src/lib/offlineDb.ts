import Dexie, { type Table } from 'dexie';
import type { PublicUser, WorkspacePayload } from '../shared/types.ts';

export type OutboxActionType =
  | 'declare_supply'
  | 'milestone_update'
  | 'dispute_create'
  | 'contract_change_request'
  | 'negotiation_offer'
  | 'negotiation_accept'
  | 'contract_accept_farmer'
  | 'contract_accept_buyer'
  | 'evidence_upload'
  | 'voice_note_upload';

export type OutboxStatus =
  | 'pending'
  | 'sending'
  | 'pending_confirmation'
  | 'synced'
  | 'failed'
  | 'rejected';

export interface OutboxAttachment {
  id: string;
  kind: 'photo' | 'audio';
  fileName: string;
  mimeType: string;
  dataUrl: string;
  durationSec?: number;
  caption?: string;
  isCounterEvidence?: boolean;
  progress: number;
  status: 'pending' | 'uploading' | 'uploaded' | 'failed';
  lastError?: string;
}

export interface OutboxItem {
  id: string; // Client-generated UUID (idempotency key)
  userId: string;
  order: number;
  actionType: OutboxActionType;
  endpoint: string;
  method: 'POST' | 'PATCH';
  payload: Record<string, unknown>;
  attachments?: OutboxAttachment[];
  targetId?: string; // e.g., contractId, bidId, disputeId
  parentRecordCreatedId?: string; // Filled once parent POST succeeds so files upload last
  labelKey: string;
  labelParams?: Record<string, string | number>;
  createdAt: string; // Device ISO time
  serverTimestamp?: string; // Official server ISO time once synced
  status: OutboxStatus;
  retryCount: number;
  nextRetryAt?: number;
  lastError?: string;
  serverNote?: string;
  updatedAt: string;
}

export interface CachedProfile {
  userId: string;
  profile: PublicUser;
  lastSyncedAt: string;
}

export interface CachedRecord<T = unknown> {
  id: string;
  ownerUserId: string;
  kind: string;
  data: T;
  lastSyncedAt: string;
}

export interface CachedWorkspace {
  userId: string;
  workspace: WorkspacePayload;
  lastSyncedAt: string;
}

export interface MetaRecord {
  key: string;
  value: string;
}

const SYNCED_RETENTION_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const CACHE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

class FasalSetuOfflineDB extends Dexie {
  profiles!: Table<CachedProfile, string>;
  contracts!: Table<CachedRecord, string>;
  offers!: Table<CachedRecord, string>;
  milestones!: Table<CachedRecord, string>;
  notifications!: Table<CachedRecord, string>;
  disputes!: Table<CachedRecord, string>;
  mandiPrices!: Table<CachedRecord, string>;
  workspaces!: Table<CachedWorkspace, string>;
  meta!: Table<MetaRecord, string>;
  outbox!: Table<OutboxItem, string>;

  constructor() {
    super('fasal_setu_offline_v1');
    this.version(1).stores({
      profiles: 'userId, lastSyncedAt',
      contracts: 'id, ownerUserId, kind, lastSyncedAt',
      offers: 'id, ownerUserId, kind, lastSyncedAt',
      milestones: 'id, ownerUserId, kind, lastSyncedAt',
      notifications: 'id, ownerUserId, lastSyncedAt',
      disputes: 'id, ownerUserId, kind, lastSyncedAt',
      mandiPrices: 'id, lastSyncedAt',
      workspaces: 'userId, lastSyncedAt',
      meta: 'key',
      outbox: 'id, userId, status, order, createdAt, targetId, actionType',
    });
  }
}

export const offlineDb = new FasalSetuOfflineDB();

export function emitSyncChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fasal-setu-sync-change'));
  }
}

export function generateIdempotencyId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `fs-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export async function getMeta(key: string): Promise<string | null> {
  try {
    const rec = await offlineDb.meta.get(key);
    return rec ? rec.value : null;
  } catch {
    return null;
  }
}

export async function setMeta(key: string, value: string): Promise<void> {
  try {
    await offlineDb.meta.put({ key, value });
  } catch {
    // ignore storage errors
  }
}

export async function removeMeta(key: string): Promise<void> {
  try {
    await offlineDb.meta.delete(key);
  } catch {
    // ignore
  }
}

/**
 * Persist only what the authenticated user is allowed to see.
 * Never stores passwords or session tokens.
 */
export async function cacheWorkspaceForUser(workspace: WorkspacePayload): Promise<string> {
  const now = new Date().toISOString();
  const uid = workspace.user.id;
  try {
    await offlineDb.transaction(
      'rw',
      [
        offlineDb.profiles,
        offlineDb.contracts,
        offlineDb.offers,
        offlineDb.milestones,
        offlineDb.notifications,
        offlineDb.disputes,
        offlineDb.mandiPrices,
        offlineDb.workspaces,
        offlineDb.meta,
      ],
      async () => {
        await offlineDb.profiles.put({
          userId: uid,
          profile: workspace.user,
          lastSyncedAt: now,
        });
        await offlineDb.workspaces.put({
          userId: uid,
          workspace,
          lastSyncedAt: now,
        });

        // Replace user-scoped tables atomically so revoked records disappear
        await offlineDb.contracts.where('ownerUserId').equals(uid).delete();
        await offlineDb.contracts.bulkPut([
          ...workspace.buyerContracts.map((c) => ({
            id: `buyer:${uid}:${c.id}`,
            ownerUserId: uid,
            kind: 'buyer_contract',
            data: c,
            lastSyncedAt: now,
          })),
          ...workspace.farmerContracts.map((c) => ({
            id: `farmer:${uid}:${c.id}`,
            ownerUserId: uid,
            kind: 'farmer_contract',
            data: c,
            lastSyncedAt: now,
          })),
        ]);

        await offlineDb.offers.where('ownerUserId').equals(uid).delete();
        await offlineDb.offers.bulkPut([
          ...workspace.bids.map((b) => ({
            id: `bid:${uid}:${b.id}`,
            ownerUserId: uid,
            kind: 'bid',
            data: b,
            lastSyncedAt: now,
          })),
          ...workspace.negotiations.map((n) => ({
            id: `neg:${uid}:${n.id}`,
            ownerUserId: uid,
            kind: 'negotiation',
            data: n,
            lastSyncedAt: now,
          })),
          ...workspace.negotiationOffers.map((o) => ({
            id: `offer:${uid}:${o.id}`,
            ownerUserId: uid,
            kind: 'negotiation_offer',
            data: o,
            lastSyncedAt: now,
          })),
        ]);

        await offlineDb.milestones.where('ownerUserId').equals(uid).delete();
        await offlineDb.milestones.bulkPut([
          ...workspace.milestones.map((m) => ({
            id: `ms:${uid}:${m.id}`,
            ownerUserId: uid,
            kind: 'milestone',
            data: m,
            lastSyncedAt: now,
          })),
          ...workspace.shipments.map((s) => ({
            id: `sh:${uid}:${s.id}`,
            ownerUserId: uid,
            kind: 'shipment',
            data: s,
            lastSyncedAt: now,
          })),
        ]);

        await offlineDb.notifications.where('ownerUserId').equals(uid).delete();
        await offlineDb.notifications.bulkPut(
          workspace.notifications.map((n) => ({
            id: `not:${uid}:${n.id}`,
            ownerUserId: uid,
            kind: 'notification',
            data: n,
            lastSyncedAt: now,
          }))
        );

        await offlineDb.disputes.where('ownerUserId').equals(uid).delete();
        await offlineDb.disputes.bulkPut([
          ...workspace.disputes.map((d) => ({
            id: `disp:${uid}:${d.id}`,
            ownerUserId: uid,
            kind: 'dispute',
            data: d,
            lastSyncedAt: now,
          })),
          ...(workspace.disputeEvidence || []).map((ev) => ({
            id: `ev:${uid}:${ev.id}`,
            ownerUserId: uid,
            kind: 'dispute_evidence',
            data: ev,
            lastSyncedAt: now,
          })),
          ...(workspace.voiceNotes || []).map((vn) => ({
            id: `vn:${uid}:${vn.id}`,
            ownerUserId: uid,
            kind: 'voice_note',
            data: vn,
            lastSyncedAt: now,
          })),
        ]);

        await offlineDb.mandiPrices.clear();
        await offlineDb.mandiPrices.bulkPut(
          workspace.mandiPrices.map((mp) => ({
            id: mp.id,
            ownerUserId: uid,
            kind: 'mandi_price',
            data: mp,
            lastSyncedAt: now,
          }))
        );

        await offlineDb.meta.put({ key: 'activeUserId', value: uid });
        await offlineDb.meta.put({ key: `lastSyncedAt:${uid}`, value: now });
        await offlineDb.meta.put({ key: 'lastSuccessfulSyncAt', value: now });
      }
    );
  } catch {
    // Graceful fallback if IndexedDB is blocked in private mode
  }
  emitSyncChange();
  return now;
}

export async function getCachedWorkspace(userId?: string): Promise<CachedWorkspace | null> {
  try {
    const uid = userId || (await getMeta('activeUserId'));
    if (!uid) return null;
    const rec = await offlineDb.workspaces.get(uid);
    return rec || null;
  } catch {
    return null;
  }
}

export async function getActiveCachedProfile(): Promise<CachedProfile | null> {
  try {
    const uid = await getMeta('activeUserId');
    if (!uid) return null;
    return (await offlineDb.profiles.get(uid)) || null;
  } catch {
    return null;
  }
}

export async function countUnsentOutbox(userId?: string): Promise<number> {
  try {
    const uid = userId || (await getMeta('activeUserId'));
    const all = uid
      ? await offlineDb.outbox.where('userId').equals(uid).toArray()
      : await offlineDb.outbox.toArray();
    return all.filter(
      (i) =>
        i.status === 'pending' ||
        i.status === 'sending' ||
        i.status === 'pending_confirmation' ||
        i.status === 'failed'
    ).length;
  } catch {
    return 0;
  }
}

/**
 * Logout data hygiene: always clears cached user data, and optionally preserves unsent outbox items.
 */
export async function clearUserLocalData(
  userId?: string,
  options: { keepUnsentQueue: boolean } = { keepUnsentQueue: false }
): Promise<void> {
  try {
    await offlineDb.transaction(
      'rw',
      [
        offlineDb.profiles,
        offlineDb.contracts,
        offlineDb.offers,
        offlineDb.milestones,
        offlineDb.notifications,
        offlineDb.disputes,
        offlineDb.mandiPrices,
        offlineDb.workspaces,
        offlineDb.meta,
        offlineDb.outbox,
      ],
      async () => {
        if (userId) {
          await offlineDb.profiles.delete(userId);
          await offlineDb.workspaces.delete(userId);
          await offlineDb.contracts.where('ownerUserId').equals(userId).delete();
          await offlineDb.offers.where('ownerUserId').equals(userId).delete();
          await offlineDb.milestones.where('ownerUserId').equals(userId).delete();
          await offlineDb.notifications.where('ownerUserId').equals(userId).delete();
          await offlineDb.disputes.where('ownerUserId').equals(userId).delete();
          await offlineDb.meta.delete(`lastSyncedAt:${userId}`);
          if (!options.keepUnsentQueue) {
            await offlineDb.outbox.where('userId').equals(userId).delete();
          }
        } else {
          await offlineDb.profiles.clear();
          await offlineDb.workspaces.clear();
          await offlineDb.contracts.clear();
          await offlineDb.offers.clear();
          await offlineDb.milestones.clear();
          await offlineDb.notifications.clear();
          await offlineDb.disputes.clear();
          await offlineDb.mandiPrices.clear();
          if (!options.keepUnsentQueue) {
            await offlineDb.outbox.clear();
          }
        }
        await offlineDb.meta.delete('activeUserId');
        if (!options.keepUnsentQueue) {
          await offlineDb.meta.delete('lastSuccessfulSyncAt');
        }
      }
    );
  } catch {
    // ignore
  }
  emitSyncChange();
}

/**
 * Automatic data retention: removes synced outbox entries older than 14 days
 * and stale cached snapshots older than 30 days.
 */
export async function runDataRetention(): Promise<void> {
  try {
    const now = Date.now();
    const allOutbox = await offlineDb.outbox.toArray();
    const expiredOutboxIds = allOutbox
      .filter((item) => {
        if (item.status !== 'synced' && item.status !== 'rejected') return false;
        const ts = new Date(item.updatedAt || item.createdAt).getTime();
        return Number.isFinite(ts) && now - ts > SYNCED_RETENTION_MS;
      })
      .map((i) => i.id);
    if (expiredOutboxIds.length > 0) {
      await offlineDb.outbox.bulkDelete(expiredOutboxIds);
    }

    const activeUid = await getMeta('activeUserId');
    const allWs = await offlineDb.workspaces.toArray();
    for (const ws of allWs) {
      if (ws.userId === activeUid) continue;
      const ts = new Date(ws.lastSyncedAt).getTime();
      if (Number.isFinite(ts) && now - ts > CACHE_RETENTION_MS) {
        await offlineDb.workspaces.delete(ws.userId);
        await offlineDb.profiles.delete(ws.userId);
      }
    }
    await setMeta('retentionLastRunAt', new Date().toISOString());
  } catch {
    // ignore
  }
}
