import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { DatabaseState, Dispute, DisputeEvidence, User } from '../src/shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const PRIVATE_EVIDENCE_DIR = path.join(DATA_DIR, 'private_evidence');

const SIGNED_URL_TTL_MS = 15 * 60 * 1000; // 15 minutes
const SIGNING_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const ALLOWED_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function ensurePrivateEvidenceDir(): void {
  if (!fs.existsSync(PRIVATE_EVIDENCE_DIR)) {
    fs.mkdirSync(PRIVATE_EVIDENCE_DIR, { recursive: true });
  }
}

export function ensureEvidenceArrays(db: DatabaseState): void {
  if (!Array.isArray(db.disputeEvidence)) db.disputeEvidence = [];
  if (!Array.isArray(db.stagedEvidenceUploads)) db.stagedEvidenceUploads = [];
}

/**
 * Check whether a user is authorized to read a dispute and its evidence files.
 * Strictly allows: dispute's buyer, dispute's FPO, the farmer who raised it, or admin.
 */
export function canUserAccessDispute(
  db: DatabaseState,
  user: User,
  dispute: Dispute
): boolean {
  if (user.role === 'admin') return true;
  if (dispute.raisedByUserId === user.id) return true;
  const bc = db.buyerContracts.find((c) => c.id === dispute.buyerContractId);
  if (!bc) return false;
  if (user.role === 'buyer' && bc.buyerUserId === user.id) return true;
  if (user.role === 'fpo' && user.fpoId === bc.fpoId) return true;
  return false;
}

export function canUserUploadEvidence(
  db: DatabaseState,
  user: User,
  dispute: Dispute
): boolean {
  if (user.role === 'admin') return true;
  if (dispute.raisedByUserId === user.id) return true;
  const bc = db.buyerContracts.find((c) => c.id === dispute.buyerContractId);
  if (!bc) return false;
  if (user.role === 'buyer' && bc.buyerUserId === user.id) return true;
  if (user.role === 'fpo' && user.fpoId === bc.fpoId) return true;
  return false;
}

/**
 * Save a base64 image dataUrl into the private evidence store.
 * Returns normalized relative path (filePath), fileType, and fileSize.
 */
export function savePrivateEvidenceDataUrl(
  dataUrl: string,
  originalName?: string
): { filePath: string; fileName: string; fileType: string; fileSize: number } | null {
  ensurePrivateEvidenceDir();
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const fileType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const ext = ALLOWED_MIME[fileType];
  if (!ext) return null;
  const buf = Buffer.from(match[2], 'base64');
  // Limit compressed evidence image to 3 MB per file
  if (buf.length === 0 || buf.length > 3 * 1024 * 1024) return null;

  const storageName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const resolved = path.resolve(PRIVATE_EVIDENCE_DIR, storageName);
  if (!resolved.startsWith(PRIVATE_EVIDENCE_DIR + path.sep)) return null;
  fs.writeFileSync(resolved, buf);

  const safeOriginal = (originalName || `evidence${ext}`)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);

  return {
    filePath: `private_evidence/${storageName}`,
    fileName: safeOriginal.includes('.') ? safeOriginal : `${safeOriginal}${ext}`,
    fileType,
    fileSize: buf.length,
  };
}

/**
 * Resolve a stored evidence filePath safely inside permitted directories.
 */
export function resolveEvidenceDiskPath(filePath: string): string | null {
  if (!filePath) return null;

  if (filePath.startsWith('private_evidence/')) {
    const safeName = path.basename(filePath);
    const resolved = path.resolve(PRIVATE_EVIDENCE_DIR, safeName);
    if (!resolved.startsWith(PRIVATE_EVIDENCE_DIR + path.sep)) return null;
    return fs.existsSync(resolved) ? resolved : null;
  }

  // Legacy uploads directory support
  if (filePath.startsWith('/uploads/') || filePath.startsWith('uploads/')) {
    const uploadsDir = path.resolve(DATA_DIR, 'uploads');
    const safeName = path.basename(filePath);
    const resolved = path.resolve(uploadsDir, safeName);
    if (!resolved.startsWith(uploadsDir + path.sep)) return null;
    return fs.existsSync(resolved) ? resolved : null;
  }

  // Bundled seed image support (strictly confined to src/assets/images)
  if (filePath.startsWith('/src/assets/images/')) {
    const seedDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    const safeName = path.basename(filePath);
    const resolved = path.resolve(seedDir, safeName);
    if (!resolved.startsWith(seedDir + path.sep)) return null;
    return fs.existsSync(resolved) ? resolved : null;
  }

  return null;
}

/**
 * Create a short-lived HMAC-signed URL bound strictly to (evidenceId, viewerUserId, exp).
 */
export function createSignedEvidenceUrl(
  evidenceId: string,
  viewerUserId: string
): string {
  const exp = Date.now() + SIGNED_URL_TTL_MS;
  const payload = `${evidenceId}:${viewerUserId}:${exp}`;
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  return `/api/disputes/evidence/${encodeURIComponent(evidenceId)}/file?uid=${encodeURIComponent(viewerUserId)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
}

export function verifySignedEvidenceToken(
  evidenceId: string,
  uid: string,
  expStr: string,
  sig: string
): boolean {
  const exp = Number(expStr);
  if (!evidenceId || !uid || !sig || !Number.isFinite(exp)) return false;
  if (Date.now() > exp) return false;
  const payload = `${evidenceId}:${uid}:${exp}`;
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

export function attachSignedUrls(
  evidenceList: DisputeEvidence[],
  viewerUserId: string
): DisputeEvidence[] {
  return evidenceList.map((ev) => ({
    ...ev,
    signedUrl: createSignedEvidenceUrl(ev.id, viewerUserId),
  }));
}

/**
 * Migrate legacy single dispute.evidenceUrl entries into the disputeEvidence table cleanly.
 */
export function backfillDisputeEvidence(db: DatabaseState): boolean {
  ensureEvidenceArrays(db);
  let changed = false;
  for (const disp of db.disputes) {
    if (!disp.evidenceUrl) continue;
    const exists = db.disputeEvidence.some(
      (ev) => ev.disputeId === disp.id && ev.filePath === disp.evidenceUrl
    );
    if (!exists) {
      db.disputeEvidence.push({
        id: `ev-legacy-${disp.id}`,
        disputeId: disp.id,
        uploadedByUserId: disp.raisedByUserId,
        uploadedByName: disp.raisedByName,
        uploadedByNameHi: disp.raisedByNameHi,
        uploadedByNameTe: disp.raisedByNameTe,
        uploadedByRole: disp.raisedByRole,
        filePath: disp.evidenceUrl,
        fileName: path.basename(disp.evidenceUrl) || 'evidence.jpg',
        fileType: disp.evidenceUrl.toLowerCase().endsWith('.png')
          ? 'image/png'
          : disp.evidenceUrl.toLowerCase().endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg',
        fileSize: 0,
        createdAt: disp.createdAt,
      });
      changed = true;
    }
  }
  return changed;
}
