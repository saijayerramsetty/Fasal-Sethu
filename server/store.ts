import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { AppNotification, DatabaseState } from '../src/shared/types.ts';
import { createSeedDatabase } from './seedData.ts';

import { backfillAllNegotiations, ensureNegotiationArrays } from './negotiationEngine.ts';
import { backfillDisputeEvidence, ensureEvidenceArrays } from './evidenceService.ts';
import { ensureVoiceArrays } from './voiceService.ts';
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
        ensureVoiceArrays(parsed);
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
  ensureVoiceArrays(cachedDb);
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
  ensureVoiceArrays(cachedDb);
  backfillAllNegotiations(cachedDb);
  backfillDisputeEvidence(cachedDb);
  saveDb();
  return cachedDb;
}

export function nextId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

export function ensureIdempotencyStore(db: DatabaseState): NonNullable<DatabaseState['idempotencyLog']> {
  if (!db.idempotencyLog || typeof db.idempotencyLog !== 'object') {
    db.idempotencyLog = {};
  }
  return db.idempotencyLog;
}

export function getIdempotentResponse(
  db: DatabaseState,
  userId: string,
  key?: string | null
): { status: number; body: Record<string, unknown>; serverTimestamp: string; userId: string } | null {
  if (!key || typeof key !== 'string' || key.length > 140) return null;
  const store = ensureIdempotencyStore(db);
  const scoped = `${userId}:${key}`;
  const hit = store[scoped];
  if (!hit || hit.userId !== userId) return null;
  return hit;
}

export function saveIdempotentResponse(
  db: DatabaseState,
  userId: string,
  key: string | null | undefined,
  status: number,
  body: Record<string, unknown>,
  serverTimestamp: string
): void {
  if (!key || typeof key !== 'string' || key.length > 140) return;
  const store = ensureIdempotencyStore(db);
  const scoped = `${userId}:${key}`;
  store[scoped] = { status, body, serverTimestamp, userId };
  const keys = Object.keys(store);
  if (keys.length > 500) {
    const excess = keys.length - 500;
    for (let i = 0; i < excess; i++) {
      delete store[keys[i]];
    }
  }
}

const SMS_BACKUP_EVENTS = new Set<AppNotification['eventType']>([
  'contract_sent',
  'contract_signed',
  'escrow_funded',
  'payment_released',
  'dispute_raised',
  'dispute_resolved',
  'milestone_updated',
]);

function buildBackupSmsText(
  lang: 'en' | 'hi' | 'te',
  eventType: AppNotification['eventType'],
  params: Record<string, string | number>
): string {
  const c = String(params.contract || '');
  const s = String(params.stage || '');
  const amt = params.amount ? `₹${params.amount}` : '';
  if (lang === 'hi') {
    switch (eventType) {
      case 'contract_sent':
        return `फ़सल सेतु: नया अनुबंध ${c} भेजा गया। कृपया ऐप खोलें।`;
      case 'contract_signed':
        return `फ़सल सेतु: अनुबंध ${c} पक्का हो गया है।`;
      case 'escrow_funded':
        return `फ़सल सेतु: अनुबंध ${c} के लिए एस्क्रो जमा हुआ ${amt}।`;
      case 'payment_released':
        return `फ़सल सेतु: अनुबंध ${c} का भुगतान जारी किया गया।`;
      case 'dispute_raised':
        return `फ़सल सेतु: अनुबंध ${c} पर नई शिकायत दर्ज हुई।`;
      case 'dispute_resolved':
        return `फ़सल सेतु: अनुबंध ${c} की शिकायत सुलझ गई।`;
      case 'milestone_updated':
        return `फ़सल सेतु: अनुबंध ${c} का चरण अपडेट (${s})।`;
      default:
        return `फ़सल सेतु: नया अपडेट ${c}`;
    }
  }
  if (lang === 'te') {
    switch (eventType) {
      case 'contract_sent':
        return `ఫసల్ సేతు: కొత్త ఒప్పందం ${c} పంపబడింది. దయచేసి యాప్ తెరవండి.`;
      case 'contract_signed':
        return `ఫసల్ సేతు: ఒప్పందం ${c} నిర్ధారించబడింది.`;
      case 'escrow_funded':
        return `ఫసల్ సేతు: ఒప్పందం ${c} కోసం ఎస్క్రో జమ అయింది ${amt}.`;
      case 'payment_released':
        return `ఫసల్ సేతు: ఒప్పందం ${c} చెల్లింపు విడుదలైంది.`;
      case 'dispute_raised':
        return `ఫసల్ సేతు: ఒప్పందం ${c} పై కొత్త ఫిర్యాదు నమోదైంది.`;
      case 'dispute_resolved':
        return `ఫసల్ సేతు: ఒప్పందం ${c} ఫిర్యాదు పరిష్కరించబడింది.`;
      case 'milestone_updated':
        return `ఫసల్ సేతు: ఒప్పందం ${c} దశ అప్‌డేట్ (${s}).`;
      default:
        return `ఫసల్ సేతు: కొత్త అప్‌డేట్ ${c}`;
    }
  }
  switch (eventType) {
    case 'contract_sent':
      return `Fasal Setu: Contract ${c} sent for your confirmation.`;
    case 'contract_signed':
      return `Fasal Setu: Contract ${c} is now confirmed.`;
    case 'escrow_funded':
      return `Fasal Setu: Escrow funded for ${c} ${amt}.`;
    case 'payment_released':
      return `Fasal Setu: Payment released for contract ${c}.`;
    case 'dispute_raised':
      return `Fasal Setu: Dispute update raised on ${c}.`;
    case 'dispute_resolved':
      return `Fasal Setu: Dispute resolved on ${c}.`;
    case 'milestone_updated':
      return `Fasal Setu: Contract ${c} milestone updated (${s}).`;
    default:
      return `Fasal Setu: Update on ${c}.`;
  }
}

export function pushNotification(
  db: DatabaseState,
  userId: string,
  eventType: AppNotification['eventType'],
  params: Record<string, string | number>,
  related?: { relatedType: NonNullable<AppNotification['relatedType']>; relatedId: string }
): AppNotification {
  const nowIso = new Date().toISOString();
  const notif: AppNotification = {
    id: nextId('not'),
    userId,
    eventType,
    relatedType: related?.relatedType,
    relatedId: related?.relatedId,
    params,
    read: false,
    createdAt: nowIso,
  };
  db.notifications.unshift(notif);
  if (db.notifications.length > 250) {
    db.notifications = db.notifications.slice(0, 250);
  }
  // Backup SMS/WhatsApp log for critical events so users with poor internet still stay informed
  if (SMS_BACKUP_EVENTS.has(eventType)) {
    const recipient = db.users.find((u) => u.id === userId);
    if (recipient?.phone) {
      if (!Array.isArray(db.smsDeliveryLog)) db.smsDeliveryLog = [];
      const lang = recipient.preferredLanguage || 'en';
      db.smsDeliveryLog.unshift({
        id: nextId('sms'),
        userId: recipient.id,
        phone: recipient.phone,
        language: lang,
        eventType,
        message: buildBackupSmsText(lang, eventType, params),
        status: 'simulated_queued',
        createdAt: nowIso,
      });
      if (db.smsDeliveryLog.length > 200) {
        db.smsDeliveryLog = db.smsDeliveryLog.slice(0, 200);
      }
    }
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
