import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { AppNotification, DatabaseState } from '../src/shared/types.ts';
import { createSeedDatabase } from './seedData.ts';

import { backfillAllNegotiations, ensureNegotiationArrays } from './negotiationEngine.ts';
import { backfillDisputeEvidence, ensureEvidenceArrays } from './evidenceService.ts';
import { emitToUsers } from './realtimeHub.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'fasal_setu_db.json');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

const CURRENT_SCHEMA_VERSION = 3;

let cachedDb: DatabaseState | null = null;

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
}

export function getDb(): DatabaseState {
  if (cachedDb) return cachedDb;
  ensureDirs();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      // Preserve existing v2/v3 data and seamlessly upgrade with negotiation & evidence tables
      if ((parsed.schemaVersion === 2 || parsed.schemaVersion === CURRENT_SCHEMA_VERSION) && Array.isArray(parsed.trustScores)) {
        ensureNegotiationArrays(parsed);
        ensureEvidenceArrays(parsed);
        const backfilledNeg = backfillAllNegotiations(parsed);
        const backfilledEv = backfillDisputeEvidence(parsed);
        const bumped = parsed.schemaVersion !== CURRENT_SCHEMA_VERSION;
        parsed.schemaVersion = CURRENT_SCHEMA_VERSION;
        cachedDb = parsed;
        if (backfilledNeg || backfilledEv || bumped) {
          saveDb();
        }
        return cachedDb;
      }
    } catch {
      // Fallback to fresh v3 seed
    }
  }
  cachedDb = createSeedDatabase();
  backfillAllNegotiations(cachedDb);
  backfillDisputeEvidence(cachedDb);
  saveDb();
  return cachedDb;
}

export function saveDb(): void {
  ensureDirs();
  if (!cachedDb) return;
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(cachedDb, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function resetDb(): DatabaseState {
  cachedDb = createSeedDatabase();
  backfillAllNegotiations(cachedDb);
  backfillDisputeEvidence(cachedDb);
  saveDb();
  return cachedDb;
}

export function nextId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

export function pushNotification(
  db: DatabaseState,
  userId: string,
  eventType: AppNotification['eventType'],
  params: Record<string, string | number>,
  related?: { relatedType: NonNullable<AppNotification['relatedType']>; relatedId: string }
): AppNotification {
  const notif: AppNotification = {
    id: nextId('not'),
    userId,
    eventType,
    relatedType: related?.relatedType,
    relatedId: related?.relatedId,
    params,
    read: false,
    createdAt: new Date().toISOString(),
  };
  db.notifications.unshift(notif);
  if (db.notifications.length > 250) {
    db.notifications = db.notifications.slice(0, 250);
  }
  // Push exact stored notification record live to recipient so pop-ups always match DB
  emitToUsers([userId], 'notification:new', { notification: notif }, false);
  return notif;
}

export function getBackedTonnesForBuyerContract(
  db: DatabaseState,
  buyerContractId: string
): number {
  return Number(
    db.farmerContracts
      .filter((fc) => fc.buyerContractId === buyerContractId && fc.status !== 'disputed')
      .reduce((sum, fc) => sum + fc.quantityTonnes, 0)
      .toFixed(2)
  );
}

export function refreshDemandStatus(db: DatabaseState, demandId: string): void {
  const demand = db.demands.find((d) => d.id === demandId);
  if (!demand) return;
  const committed = db.bids
    .filter((b) => b.demandId === demandId && b.status === 'accepted')
    .reduce((sum, b) => sum + b.quantityTonnes, 0);
  if (committed >= demand.quantityTonnes) {
    demand.status = 'fulfilled';
  } else if (committed > 0) {
    demand.status = 'partially_filled';
  } else if (demand.status !== 'closed' && demand.status !== 'cancelled') {
    demand.status = 'open';
  }
}

const ALLOWED_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function saveUploadedImage(dataUrl: string): string | null {
  ensureDirs();
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const mime = match[1];
  const ext = ALLOWED_MIME[mime];
  if (!ext) return null;
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length === 0 || buf.length > 4 * 1024 * 1024) return null;
  const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const resolved = path.resolve(UPLOAD_DIR, filename);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) return null;
  fs.writeFileSync(resolved, buf);
  return `/uploads/${filename}`;
}
