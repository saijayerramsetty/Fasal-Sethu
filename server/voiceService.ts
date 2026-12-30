import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  DatabaseState,
  User,
  VoiceNote,
  VoiceNoteTargetType,
} from '../src/shared/types.ts';
import { canUserAccessDispute } from './evidenceService.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const PRIVATE_VOICE_DIR = path.join(DATA_DIR, 'private_voice');

const SIGNED_URL_TTL_MS = 15 * 60 * 1000; // 15 minutes
const SIGNING_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const MAX_AUDIO_BYTES = 2.5 * 1024 * 1024; // 2.5 MB hard cap (2 min opus/webm is ~350–500 KB)

const ALLOWED_AUDIO_MIME: Record<string, string> = {
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
};

export function ensurePrivateVoiceDir(): void {
  if (!fs.existsSync(PRIVATE_VOICE_DIR)) {
    fs.mkdirSync(PRIVATE_VOICE_DIR, { recursive: true });
  }
}

export function ensureVoiceArrays(db: DatabaseState): void {
  if (!Array.isArray(db.voiceNotes)) db.voiceNotes = [];
  if (!Array.isArray(db.stagedVoiceNotes)) db.stagedVoiceNotes = [];
}

/**
 * Normalize audio MIME type (strips codec params such as ";codecs=opus").
 */
export function normalizeAudioMime(rawMime: string): string {
  return (rawMime || '').split(';')[0].trim().toLowerCase();
}

/**
 * Save a base64 audio dataUrl into private server storage (`data/private_voice/`).
 * Enforces strict MIME allowlist, size limit, and path-traversal confinement.
 */
export function savePrivateVoiceDataUrl(
  dataUrl: string,
  originalName?: string
): { filePath: string; fileName: string; fileType: string; fileSize: number } | null {
  ensurePrivateVoiceDir();
  const match = /^data:([a-zA-Z0-9/+._-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const fileType = normalizeAudioMime(match[1]);
  const ext = ALLOWED_AUDIO_MIME[fileType];
  if (!ext) return null;
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length === 0 || buf.length > MAX_AUDIO_BYTES) return null;

  const storageName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const resolved = path.resolve(PRIVATE_VOICE_DIR, storageName);
  if (!resolved.startsWith(PRIVATE_VOICE_DIR + path.sep)) return null;
  fs.writeFileSync(resolved, buf);

  const safeOriginal = (originalName || `voice_note${ext}`)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);

  return {
    filePath: `private_voice/${storageName}`,
    fileName: safeOriginal.includes('.') ? safeOriginal : `${safeOriginal}${ext}`,
    fileType,
    fileSize: buf.length,
  };
}

export function resolveVoiceDiskPath(filePath: string): string | null {
  if (!filePath || !filePath.startsWith('private_voice/')) return null;
  const safeName = path.basename(filePath);
  const resolved = path.resolve(PRIVATE_VOICE_DIR, safeName);
  if (!resolved.startsWith(PRIVATE_VOICE_DIR + path.sep)) return null;
  return fs.existsSync(resolved) ? resolved : null;
}

/**
 * Strict RBAC for reading/playing a voice note, matching target ownership rules.
 * - dispute: buyer, FPO, farmer who raised it, or admin
 * - supply_entry: owning farmer, their FPO, or admin
 * - change_request: parties to the buyer/farmer contract, or admin
 * - negotiation_offer: ONLY buyer & FPO of the bid (or admin) — never farmers
 * - milestone: buyer, FPO, linked farmer, or admin
 */
export function canUserAccessVoiceTarget(
  db: DatabaseState,
  user: User,
  targetType: VoiceNoteTargetType,
  targetId: string
): boolean {
  if (user.role === 'admin') return true;
  switch (targetType) {
    case 'dispute': {
      const disp = db.disputes.find((d) => d.id === targetId);
      return Boolean(disp && canUserAccessDispute(db, user, disp));
    }
    case 'supply_entry': {
      const entry = db.supplyEntries.find((s) => s.id === targetId);
      if (!entry) return false;
      if (user.role === 'farmer' && user.farmerId === entry.farmerId) return true;
      if (user.role === 'fpo' && user.fpoId === entry.fpoId) return true;
      return false;
    }
    case 'change_request': {
      const cr = db.changeRequests.find((c) => c.id === targetId);
      if (!cr) return false;
      if (cr.contractType === 'buyer') {
        const bc = db.buyerContracts.find((c) => c.id === cr.contractId);
        if (!bc) return false;
        return bc.buyerUserId === user.id || (user.role === 'fpo' && user.fpoId === bc.fpoId);
      }
      const fc = db.farmerContracts.find((c) => c.id === cr.contractId);
      if (!fc) return false;
      return fc.farmerId === user.farmerId || (user.role === 'fpo' && user.fpoId === fc.fpoId);
    }
    case 'negotiation_offer': {
      if (user.role === 'farmer') return false;
      const offer = db.negotiationOffers.find((o) => o.id === targetId);
      if (!offer) return false;
      const bid = db.bids.find((b) => b.id === offer.bidId);
      if (!bid) return false;
      const demand = db.demands.find((d) => d.id === bid.demandId);
      if (!demand) return false;
      return demand.buyerUserId === user.id || (user.role === 'fpo' && user.fpoId === bid.fpoId);
    }
    case 'milestone': {
      const ms = db.milestones.find((m) => m.id === targetId);
      if (!ms) return false;
      const bc = db.buyerContracts.find((c) => c.id === ms.buyerContractId);
      if (!bc) return false;
      if (bc.buyerUserId === user.id || (user.role === 'fpo' && user.fpoId === bc.fpoId)) {
        return true;
      }
      return (
        user.role === 'farmer' &&
        db.farmerContracts.some((fc) => fc.buyerContractId === bc.id && fc.farmerId === user.farmerId)
      );
    }
    default:
      return false;
  }
}

export function canUserAccessVoiceNote(
  db: DatabaseState,
  user: User,
  note: VoiceNote
): boolean {
  if (user.role === 'admin') return true;
  if (note.uploadedByUserId === user.id) return true;
  return canUserAccessVoiceTarget(db, user, note.targetType, note.targetId);
}

/**
 * Create a short-lived HMAC-signed URL bound strictly to (voiceNoteId, viewerUserId, exp).
 */
export function createSignedVoiceUrl(voiceNoteId: string, viewerUserId: string): string {
  const exp = Date.now() + SIGNED_URL_TTL_MS;
  const payload = `voice:${voiceNoteId}:${viewerUserId}:${exp}`;
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  return `/api/voice-notes/${encodeURIComponent(voiceNoteId)}/file?uid=${encodeURIComponent(viewerUserId)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
}

export function verifySignedVoiceToken(
  voiceNoteId: string,
  uid: string,
  expStr: string,
  sig: string
): boolean {
  const exp = Number(expStr);
  if (!voiceNoteId || !uid || !sig || !Number.isFinite(exp)) return false;
  if (Date.now() > exp) return false;
  const payload = `voice:${voiceNoteId}:${uid}:${exp}`;
  const expected = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function attachSignedVoiceUrls(notes: VoiceNote[], viewerUserId: string): VoiceNote[] {
  return notes.map((n) => ({
    ...n,
    signedUrl: createSignedVoiceUrl(n.id, viewerUserId),
  }));
}

/**
 * Consume a staged voice note or direct base64 audio payload and persist it attached to a target record.
 */
export function attachVoiceNoteToTarget(
  db: DatabaseState,
  user: User,
  targetType: VoiceNoteTargetType,
  targetId: string,
  input: {
    stagedVoiceNoteId?: string;
    voiceNoteDataUrl?: string;
    voiceNoteFileName?: string;
    voiceNoteDurationSec?: number;
    clientRequestId?: string;
  },
  idGenerator: (prefix: string) => string
): VoiceNote | null {
  ensureVoiceArrays(db);

  // Deduplicate offline retries by clientRequestId
  if (input.clientRequestId) {
    const existing = db.voiceNotes.find(
      (v) => v.clientRequestId === input.clientRequestId && v.uploadedByUserId === user.id
    );
    if (existing) return existing;
  }

  let stored: { filePath: string; fileName: string; fileType: string; fileSize: number } | null =
    null;
  let durationSec = Math.min(125, Math.max(0, Number(input.voiceNoteDurationSec) || 0));

  if (input.stagedVoiceNoteId) {
    const idx = db.stagedVoiceNotes.findIndex(
      (s) => s.id === input.stagedVoiceNoteId && s.uploadedByUserId === user.id
    );
    if (idx !== -1) {
      const stg = db.stagedVoiceNotes[idx];
      db.stagedVoiceNotes.splice(idx, 1);
      stored = {
        filePath: stg.filePath,
        fileName: stg.fileName,
        fileType: stg.fileType,
        fileSize: stg.fileSize,
      };
      if (stg.durationSec > 0) durationSec = Math.min(125, stg.durationSec);
    }
  } else if (input.voiceNoteDataUrl) {
    stored = savePrivateVoiceDataUrl(input.voiceNoteDataUrl, input.voiceNoteFileName);
  }

  if (!stored) return null;

  const note: VoiceNote = {
    id: idGenerator('vn'),
    targetType,
    targetId,
    uploadedByUserId: user.id,
    uploadedByName: user.fullName,
    uploadedByNameHi: user.nameHi,
    uploadedByNameTe: user.nameTe,
    uploadedByRole: user.role,
    filePath: stored.filePath,
    fileName: stored.fileName,
    fileType: stored.fileType,
    fileSize: stored.fileSize,
    durationSec: Number(durationSec.toFixed(1)),
    clientRequestId: input.clientRequestId,
    createdAt: new Date().toISOString(),
  };
  db.voiceNotes.push(note);
  return note;
}
