import express from 'express';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_FPO_MARGIN_PERCENT,
  MOCK_OTP_CODE,
  PLATFORM_FEE_PERCENT,
  calculatePriceSplit,
} from './src/shared/constants.ts';
import type { DatabaseState, PublicUser, User, WorkspacePayload } from './src/shared/types.ts';
import {
  type AuthedRequest,
  hashPassword,
  requireAuth,
  signToken,
  toPublicUser as baseToPublicUser,
  verifyPassword,
} from './server/auth.ts';
import {
  UPLOAD_DIR,
  getBackedTonnesForBuyerContract,
  getDb,
  getIdempotentResponse,
  nextId,
  pushNotification,
  refreshDemandStatus,
  resetDb,
  saveDb,
  saveIdempotentResponse,
  saveUploadedImage,
} from './server/store.ts';

function extractIdempotencyKey(req: express.Request): string | undefined {
  const headerKey = req.header('Idempotency-Key') || req.header('idempotency-key');
  if (headerKey && headerKey.trim().length > 0 && headerKey.trim().length <= 140) {
    return headerKey.trim();
  }
  const bodyKey =
    req.body && typeof req.body === 'object' && typeof (req.body as { clientRequestId?: unknown }).clientRequestId === 'string'
      ? (req.body as { clientRequestId: string }).clientRequestId.trim()
      : '';
  if (bodyKey.length > 0 && bodyKey.length <= 140) return bodyKey;
  return undefined;
}

function extractDeviceCreatedAt(req: express.Request): string | undefined {
  const raw =
    req.body && typeof req.body === 'object' && typeof (req.body as { deviceCreatedAt?: unknown }).deviceCreatedAt === 'string'
      ? (req.body as { deviceCreatedAt: string }).deviceCreatedAt
      : '';
  if (!raw || Number.isNaN(Date.parse(raw))) return undefined;
  return raw;
}
import { transliterateNameOrPlace } from './server/transliterate.ts';
import {
  recalculateBuyerTrust,
  recalculateFarmerTrust,
  recalculateFpoTrust,
} from './server/trustEngine.ts';
import { refreshMandiPricesIfNeeded } from './server/mandiService.ts';
import { computeDemandMatches, computeFpoDemandMatches } from './server/matchingEngine.ts';
import {
  canUserAccessNegotiation,
  ensureNegotiationArrays,
  ensureNegotiationForBid,
  getFarmerContractBaselineForBid,
  getNegotiationParticipants,
  notifyNegotiationParty,
  respondToNegotiationOffer,
  submitNegotiationOffer,
  sweepExpiredOffers,
  withNegotiationLock,
  appendAuditLog,
} from './server/negotiationEngine.ts';
import { emitToUsers, registerSseClient, sendHeartbeat } from './server/realtimeHub.ts';
import {
  attachSignedUrls,
  canUserAccessDispute,
  canUserUploadEvidence,
  createSignedEvidenceUrl,
  ensureEvidenceArrays,
  resolveEvidenceDiskPath,
  savePrivateEvidenceDataUrl,
  verifySignedEvidenceToken,
} from './server/evidenceService.ts';
import {
  attachSignedVoiceUrls,
  attachVoiceNoteToTarget,
  canUserAccessVoiceNote,
  canUserAccessVoiceTarget,
  ensureVoiceArrays,
  resolveVoiceDiskPath,
  savePrivateVoiceDataUrl,
  verifySignedVoiceToken,
} from './server/voiceService.ts';

function toPublicUser(u: DatabaseState['users'][number]): PublicUser {
  return {
    ...baseToPublicUser(u),
    nameEn: u.nameEn || u.fullName,
    nameHi: u.nameHi || u.fullName,
    nameTe: u.nameTe || u.fullName,
    organizationNameHi: u.organizationNameHi,
    organizationNameTe: u.organizationNameTe,
    districtHi: u.districtHi || u.district,
    districtTe: u.districtTe || u.district,
    stateHi: u.stateHi || u.state,
    stateTe: u.stateTe || u.state,
    village: u.village,
    villageHi: u.villageHi,
    villageTe: u.villageTe,
    avatarUrl: u.avatarUrl,
    isDemo: Boolean(u.isDemo),
    completedContracts: u.completedContracts ?? 0,
  };
}

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '8mb' }));

// Confined upload serving
app.get('/uploads/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename || '');
  const resolved = path.resolve(UPLOAD_DIR, safeName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.sendFile(resolved);
});

function buildWorkspaceForUser(db: DatabaseState, userId: string): WorkspacePayload | null {
  const user = db.users.find((u) => u.id === userId);
  if (!user) return null;

  const buyers = db.users
    .filter((u) => u.role === 'buyer')
    .map((u) => ({
      id: u.id,
      fullName: u.fullName,
      nameEn: u.nameEn || u.fullName,
      nameHi: u.nameHi || u.fullName,
      nameTe: u.nameTe || u.fullName,
      organizationName: u.organizationName,
      organizationNameHi: u.organizationNameHi,
      organizationNameTe: u.organizationNameTe,
      district: u.district,
      districtHi: u.districtHi || u.district,
      districtTe: u.districtTe || u.district,
      state: u.state,
      stateHi: u.stateHi || u.state,
      stateTe: u.stateTe || u.state,
      trustScore: u.trustScore,
      completedContracts: u.completedContracts ?? 0,
      verified: u.verified,
    }));

  const notifications = db.notifications
    .filter((n) => n.userId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const sharedTail = {
    trustScores: db.trustScores || [],
    trustScoreEvents: db.trustScoreEvents || [],
    mandiPrices: db.mandiPrices || [],
    buyers,
  };

  ensureNegotiationArrays(db);
  ensureEvidenceArrays(db);
  ensureVoiceArrays(db);
  sweepExpiredOffers(db);

  const voiceNotesForUser = attachSignedVoiceUrls(
    db.voiceNotes.filter((vn) => canUserAccessVoiceNote(db, user, vn)),
    user.id
  );

  if (user.role === 'admin') {
    return {
      user: toPublicUser(user),
      crops: db.crops,
      fpos: db.fpos,
      farmers: db.farmers,
      demands: db.demands,
      supplyEntries: db.supplyEntries,
      bids: db.bids,
      buyerContracts: db.buyerContracts,
      farmerContracts: db.farmerContracts,
      contractVersions: db.contractVersions,
      changeRequests: db.changeRequests,
      milestones: db.milestones,
      shipments: db.shipments,
      payments: db.payments,
      paymentSplits: db.paymentSplits,
      disputes: db.disputes,
      disputeEvidence: attachSignedUrls(db.disputeEvidence, user.id),
      voiceNotes: voiceNotesForUser,
      notifications,
      ratings: db.ratings,
      negotiations: db.negotiations,
      negotiationOffers: db.negotiationOffers,
      negotiationAuditLogs: db.negotiationAuditLogs,
      allUsers: db.users.map(toPublicUser),
      ...sharedTail,
    };
  }

  if (user.role === 'buyer') {
    const demands = db.demands.filter((d) => d.buyerUserId === user.id);
    const demandIds = new Set(demands.map((d) => d.id));
    const bids = db.bids.filter((b) => demandIds.has(b.demandId));
    const buyerContracts = db.buyerContracts.filter((bc) => bc.buyerUserId === user.id);
    const bcIds = new Set(buyerContracts.map((bc) => bc.id));
    const farmerContracts = db.farmerContracts.filter(
      (fc) => fc.buyerContractId && bcIds.has(fc.buyerContractId)
    );
    const fcIds = new Set(farmerContracts.map((fc) => fc.id));
    const bidIds = new Set(bids.map((b) => b.id));
    return {
      user: toPublicUser(user),
      crops: db.crops,
      fpos: db.fpos,
      farmers: [],
      demands,
      supplyEntries: [],
      bids,
      buyerContracts,
      farmerContracts,
      contractVersions: db.contractVersions.filter(
        (cv) => (cv.contractType === 'buyer' && bcIds.has(cv.contractId)) || (cv.contractType === 'farmer' && fcIds.has(cv.contractId))
      ),
      changeRequests: db.changeRequests.filter(
        (cr) => cr.contractType === 'buyer' && bcIds.has(cr.contractId)
      ),
      milestones: db.milestones.filter((m) => bcIds.has(m.buyerContractId)),
      shipments: db.shipments.filter((s) => bcIds.has(s.buyerContractId)),
      payments: db.payments.filter((p) => bcIds.has(p.buyerContractId)),
      paymentSplits: db.paymentSplits.filter((ps) => bcIds.has(ps.buyerContractId)),
      disputes: db.disputes.filter((d) => bcIds.has(d.buyerContractId)),
      disputeEvidence: (() => {
        const dispIds = new Set(db.disputes.filter((d) => bcIds.has(d.buyerContractId)).map((d) => d.id));
        return attachSignedUrls(db.disputeEvidence.filter((ev) => dispIds.has(ev.disputeId)), user.id);
      })(),
      voiceNotes: voiceNotesForUser,
      notifications,
      ratings: db.ratings,
      negotiations: db.negotiations.filter((n) => bidIds.has(n.bidId)),
      negotiationOffers: db.negotiationOffers.filter((o) => bidIds.has(o.bidId)),
      negotiationAuditLogs: db.negotiationAuditLogs.filter((a) => bidIds.has(a.bidId)),
      ...sharedTail,
    };
  }

  if (user.role === 'fpo') {
    const fpoId = user.fpoId || '';
    const farmers = db.farmers.filter((f) => f.fpoId === fpoId);
    const demands = db.demands;
    const bids = db.bids.filter((b) => b.fpoId === fpoId);
    const buyerContracts = db.buyerContracts.filter((bc) => bc.fpoId === fpoId);
    const bcIds = new Set(buyerContracts.map((bc) => bc.id));
    const farmerContracts = db.farmerContracts.filter((fc) => fc.fpoId === fpoId);
    const fcIds = new Set(farmerContracts.map((fc) => fc.id));
    const fpoBidIds = new Set(bids.map((b) => b.id));
    return {
      user: toPublicUser(user),
      crops: db.crops,
      fpos: db.fpos,
      farmers,
      demands,
      supplyEntries: db.supplyEntries.filter((s) => s.fpoId === fpoId),
      bids,
      buyerContracts,
      farmerContracts,
      contractVersions: db.contractVersions.filter(
        (cv) => (cv.contractType === 'buyer' && bcIds.has(cv.contractId)) || (cv.contractType === 'farmer' && fcIds.has(cv.contractId))
      ),
      changeRequests: db.changeRequests.filter(
        (cr) => (cr.contractType === 'buyer' && bcIds.has(cr.contractId)) || (cr.contractType === 'farmer' && fcIds.has(cr.contractId))
      ),
      milestones: db.milestones.filter((m) => bcIds.has(m.buyerContractId)),
      shipments: db.shipments.filter((s) => bcIds.has(s.buyerContractId)),
      payments: db.payments.filter((p) => bcIds.has(p.buyerContractId)),
      paymentSplits: db.paymentSplits.filter((ps) => bcIds.has(ps.buyerContractId)),
      disputes: db.disputes.filter((d) => bcIds.has(d.buyerContractId)),
      disputeEvidence: (() => {
        const dispIds = new Set(db.disputes.filter((d) => bcIds.has(d.buyerContractId)).map((d) => d.id));
        return attachSignedUrls(db.disputeEvidence.filter((ev) => dispIds.has(ev.disputeId)), user.id);
      })(),
      voiceNotes: voiceNotesForUser,
      notifications,
      ratings: db.ratings,
      negotiations: db.negotiations.filter((n) => fpoBidIds.has(n.bidId)),
      negotiationOffers: db.negotiationOffers.filter((o) => fpoBidIds.has(o.bidId)),
      negotiationAuditLogs: db.negotiationAuditLogs.filter((a) => fpoBidIds.has(a.bidId)),
      fpoDemandMatches: computeFpoDemandMatches(db, fpoId),
      ...sharedTail,
    };
  }

  // Farmer role
  const farmerId = user.farmerId || '';
  const fpoId = user.fpoId || '';
  const farmerContracts = db.farmerContracts.filter((fc) => fc.farmerId === farmerId);
  const fcIds = new Set(farmerContracts.map((fc) => fc.id));
  const bcIds = new Set(
    farmerContracts.map((fc) => fc.buyerContractId).filter((x): x is string => Boolean(x))
  );
  const buyerContracts = db.buyerContracts.filter((bc) => bcIds.has(bc.id));
  const demandIds = new Set([
    ...db.supplyEntries.filter((s) => s.farmerId === farmerId).map((s) => s.demandId),
    ...farmerContracts.map((fc) => fc.demandId),
  ]);

  return {
    user: toPublicUser(user),
    crops: db.crops,
    fpos: db.fpos.filter((f) => f.id === fpoId),
    farmers: db.farmers.filter((f) => f.id === farmerId),
    demands: db.demands.filter((d) => demandIds.has(d.id)),
    supplyEntries: db.supplyEntries.filter((s) => s.farmerId === farmerId),
    bids: [],
    buyerContracts,
    farmerContracts,
    contractVersions: db.contractVersions.filter(
      (cv) => cv.contractType === 'farmer' && fcIds.has(cv.contractId)
    ),
    changeRequests: db.changeRequests.filter(
      (cr) => cr.contractType === 'farmer' && fcIds.has(cr.contractId)
    ),
    milestones: db.milestones.filter((m) => bcIds.has(m.buyerContractId)),
    shipments: db.shipments.filter((s) => bcIds.has(s.buyerContractId)),
    payments: db.payments.filter((p) => bcIds.has(p.buyerContractId)),
    paymentSplits: db.paymentSplits.filter((ps) => ps.farmerId === farmerId),
    disputes: db.disputes.filter((d) => bcIds.has(d.buyerContractId) || d.raisedByUserId === user.id),
    disputeEvidence: (() => {
      const dispIds = new Set(
        db.disputes
          .filter((d) => bcIds.has(d.buyerContractId) || d.raisedByUserId === user.id)
          .map((d) => d.id)
      );
      return attachSignedUrls(db.disputeEvidence.filter((ev) => dispIds.has(ev.disputeId)), user.id);
    })(),
    voiceNotes: voiceNotesForUser,
    notifications,
    ratings: db.ratings,
    // Farmers must never see buyer–FPO negotiations
    negotiations: [],
    negotiationOffers: [],
    negotiationAuditLogs: [],
    ...sharedTail,
  };
}

// ---------- Public Health & Demo Summary (Dynamic from DB isDemo flag!) ----------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/public/summary', async (_req, res) => {
  const db = getDb();
  const changed = await refreshMandiPricesIfNeeded(db);
  if (changed) saveDb();

  const totalCommittedTonnes = db.buyerContracts.reduce((sum, bc) => sum + bc.quantityTonnes, 0);
  const completedPayments = db.payments
    .filter((p) => p.escrowStatus === 'released')
    .reduce((sum, p) => sum + p.farmerShareTotal, 0);

  const demoAccounts = db.users
    .filter((u) => u.isDemo)
    .map((u) => {
      const fpo = u.fpoId ? db.fpos.find((f) => f.id === u.fpoId) : undefined;
      return {
        id: u.id,
        role: u.role,
        nameEn: u.nameEn || u.fullName,
        nameHi: u.nameHi || u.fullName,
        nameTe: u.nameTe || u.fullName,
        orgEn: u.organizationName || fpo?.nameEn || '',
        orgHi: u.organizationNameHi || fpo?.nameHi || u.organizationName || '',
        orgTe: u.organizationNameTe || fpo?.nameTe || u.organizationName || '',
        villageEn: u.village || u.district,
        villageHi: u.villageHi || u.districtHi || u.village || u.district,
        villageTe: u.villageTe || u.districtTe || u.village || u.district,
        districtEn: u.district,
        districtHi: u.districtHi || u.district,
        districtTe: u.districtTe || u.district,
        stateEn: u.state,
        stateHi: u.stateHi || u.state,
        stateTe: u.stateTe || u.state,
        avatarUrl: u.avatarUrl,
        trustScore: u.trustScore,
        completedContracts: u.completedContracts ?? 0,
      };
    });

  res.json({
    fpoCount: db.fpos.length,
    farmerCount: db.farmers.length,
    cropCount: db.crops.length,
    committedTonnes: totalCommittedTonnes,
    paidToFarmersINR: completedPayments,
    demoAccounts,
    fpos: db.fpos.map((f) => ({
      id: f.id,
      nameEn: f.nameEn || f.name,
      nameHi: f.nameHi || f.name,
      nameTe: f.nameTe || f.name,
      districtEn: f.district,
      districtHi: f.districtHi || f.district,
      districtTe: f.districtTe || f.district,
      stateEn: f.state,
      stateHi: f.stateHi || f.state,
      stateTe: f.stateTe || f.state,
    })),
  });
});

// ---------- Phonetic Transliteration Helper Endpoint ----------
app.post('/api/transliterate', async (req, res) => {
  const schema = z.object({ text: z.string().min(1).max(160) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter text to transliterate' });
    return;
  }
  const result = await transliterateNameOrPlace(parsed.data.text);
  res.json(result);
});

// ---------- Mandi Prices (Cached Server-Side) ----------
app.get('/api/mandi-prices', async (_req, res) => {
  const db = getDb();
  const changed = await refreshMandiPricesIfNeeded(db);
  if (changed) saveDb();
  res.json({ mandiPrices: db.mandiPrices });
});

app.post('/api/mandi-prices/refresh', requireAuth, async (_req, res) => {
  const db = getDb();
  const changed = await refreshMandiPricesIfNeeded(db, true);
  if (changed) saveDb();
  res.json({ mandiPrices: db.mandiPrices });
});

// ---------- Authentication ----------
app.post('/api/auth/demo', (req, res) => {
  const schema = z.object({
    userId: z.string().optional(),
    accountKey: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid demo login request' });
    return;
  }
  const db = getDb();
  let user = parsed.data.userId
    ? db.users.find((u) => u.id === parsed.data.userId && u.isDemo)
    : undefined;

  if (!user && parsed.data.accountKey) {
    const keyMap: Record<string, string> = {
      buyer: 'user-buyer-1',
      fpo: 'user-fpo-1',
      farmer: 'user-farmer-1',
      admin: 'user-admin',
    };
    const mappedId = keyMap[parsed.data.accountKey];
    user = db.users.find((u) => u.id === mappedId && u.isDemo);
  }

  if (!user) {
    res.status(404).json({ error: 'Demo account not found' });
    return;
  }
  const token = signToken(user);
  res.json({ token, user: toPublicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    password: z.string().min(4),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase());
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }
  const token = signToken(user);
  res.json({ token, user: toPublicUser(user) });
});

app.post('/api/auth/register', async (req, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(100),
    nameHi: z.string().max(120).optional(),
    nameTe: z.string().max(120).optional(),
    email: z.string().email(),
    phone: z.string().min(8).max(15),
    password: z.string().min(6).max(100),
    role: z.enum(['buyer', 'fpo', 'farmer']),
    preferredLanguage: z.enum(['en', 'hi', 'te']).default('en'),
    organizationName: z.string().max(120).optional(),
    district: z.string().min(2).max(80),
    state: z.string().min(2).max(80),
    fpoId: z.string().optional(),
    landAcres: z.number().positive().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required registration fields' });
    return;
  }
  const db = getDb();
  if (db.users.some((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase())) {
    res.status(409).json({ error: 'An account with this email already exists' });
    return;
  }

  // Auto-generate phonetic Hindi & Telugu transliterations if user didn't edit them
  const nameTr = await transliterateNameOrPlace(parsed.data.fullName);
  const distTr = await transliterateNameOrPlace(parsed.data.district);
  const stateTr = await transliterateNameOrPlace(parsed.data.state);
  const orgTr = parsed.data.organizationName
    ? await transliterateNameOrPlace(parsed.data.organizationName)
    : undefined;

  const finalNameHi = parsed.data.nameHi?.trim() || nameTr.hi;
  const finalNameTe = parsed.data.nameTe?.trim() || nameTr.te;

  const userId = nextId('user');
  let assignedFpoId = parsed.data.fpoId;
  let assignedFarmerId: string | undefined;

  if (parsed.data.role === 'fpo') {
    const newFpoId = nextId('fpo');
    const orgEn = parsed.data.organizationName || `${parsed.data.fullName} FPO`;
    db.fpos.push({
      id: newFpoId,
      name: orgEn,
      nameEn: orgEn,
      nameHi: orgTr?.hi || `${finalNameHi} एफपीओ`,
      nameTe: orgTr?.te || `${finalNameTe} ఎఫ్‌పీఓ`,
      registrationNumber: `FS-FPO-${Date.now().toString().slice(-5)}`,
      district: parsed.data.district,
      districtHi: distTr.hi,
      districtTe: distTr.te,
      state: parsed.data.state,
      stateHi: stateTr.hi,
      stateTe: stateTr.te,
      contactName: parsed.data.fullName,
      contactNameHi: finalNameHi,
      contactNameTe: finalNameTe,
      phone: parsed.data.phone,
      memberCount: 1,
      supportedCrops: ['rice', 'tomato', 'onion', 'wheat', 'chilli'],
      capacityTonnesPerCrop: { rice: 15, tomato: 10, onion: 10, wheat: 10, chilli: 5 },
      typicalMarginPercent: DEFAULT_FPO_MARGIN_PERCENT,
      verified: false,
      onTimeDeliveryRate: 90,
      completedContracts: 0,
      avgQualityRating: 4.5,
      trustScore: 80,
    });
    assignedFpoId = newFpoId;
  }

  if (parsed.data.role === 'farmer') {
    const targetFpo = db.fpos.find((f) => f.id === parsed.data.fpoId) || db.fpos[0];
    assignedFpoId = targetFpo.id;
    assignedFarmerId = nextId('farmer');
    db.farmers.push({
      id: assignedFarmerId,
      userId,
      fpoId: targetFpo.id,
      fullName: parsed.data.fullName,
      nameEn: parsed.data.fullName,
      nameHi: finalNameHi,
      nameTe: finalNameTe,
      village: parsed.data.district,
      villageHi: distTr.hi,
      villageTe: distTr.te,
      district: parsed.data.district,
      districtHi: distTr.hi,
      districtTe: distTr.te,
      state: parsed.data.state,
      stateHi: stateTr.hi,
      stateTe: stateTr.te,
      phone: parsed.data.phone,
      landAcres: parsed.data.landAcres || 3,
      primaryCrops: ['rice'],
      preferredLanguage: parsed.data.preferredLanguage,
      completedContracts: 0,
      trustScore: 80,
      active: true,
    });
    targetFpo.memberCount += 1;
  }

  const newUser = {
    id: userId,
    email: parsed.data.email.toLowerCase(),
    phone: parsed.data.phone,
    passwordHash: hashPassword(parsed.data.password),
    fullName: parsed.data.fullName,
    nameEn: parsed.data.fullName,
    nameHi: finalNameHi,
    nameTe: finalNameTe,
    role: parsed.data.role,
    preferredLanguage: parsed.data.preferredLanguage,
    organizationName: parsed.data.organizationName,
    organizationNameHi: orgTr?.hi,
    organizationNameTe: orgTr?.te,
    district: parsed.data.district,
    districtHi: distTr.hi,
    districtTe: distTr.te,
    state: parsed.data.state,
    stateHi: stateTr.hi,
    stateTe: stateTr.te,
    fpoId: assignedFpoId,
    farmerId: assignedFarmerId,
    isDemo: false,
    verified: false,
    completedContracts: 0,
    trustScore: 80,
    createdAt: new Date().toISOString(),
  };
  db.users.push(newUser);
  saveDb();
  const token = signToken(newUser);
  res.status(201).json({ token, user: toPublicUser(newUser) });
});

app.post('/api/auth/otp/request', (req, res) => {
  const schema = z.object({ phone: z.string().min(8).max(15) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid mobile number' });
    return;
  }
  res.json({ sent: true, demoHint: MOCK_OTP_CODE });
});

app.post('/api/auth/otp/verify', (req, res) => {
  const schema = z.object({ phone: z.string().min(8).max(15), otp: z.string().length(6) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || parsed.data.otp !== MOCK_OTP_CODE) {
    res.status(400).json({ error: 'Invalid OTP code. Use 123456 for demo verification.' });
    return;
  }
  const db = getDb();
  const user =
    db.users.find((u) => u.phone === parsed.data.phone.trim()) ||
    db.users.find((u) => u.id === 'user-farmer-1');
  if (!user) {
    res.status(404).json({ error: 'No account linked to this phone' });
    return;
  }
  const token = signToken(user);
  res.json({ token, user: toPublicUser(user) });
});

app.patch('/api/auth/language', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({ language: z.enum(['en', 'hi', 'te']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !req.auth) {
    res.status(400).json({ error: 'Invalid language code' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  user.preferredLanguage = parsed.data.language;
  if (user.farmerId) {
    const farmer = db.farmers.find((f) => f.id === user.farmerId);
    if (farmer) farmer.preferredLanguage = parsed.data.language;
  }
  saveDb();
  res.json({ user: toPublicUser(user) });
});

// ---------- Workspace Snapshot ----------
app.get('/api/workspace', requireAuth, async (req: AuthedRequest, res) => {
  const db = getDb();
  const changed = await refreshMandiPricesIfNeeded(db);
  if (changed) saveDb();
  const payload = buildWorkspaceForUser(db, req.auth!.userId);
  if (!payload) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json(payload);
});

// ---------- Smart Matching Endpoints ----------
app.get('/api/demands/:id/matches', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const result = computeDemandMatches(db, req.params.id);
  if (!result) {
    res.status(404).json({ error: 'Demand not found' });
    return;
  }
  res.json(result);
});

app.post('/api/demands/:id/invite', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'buyer' && req.auth!.role !== 'admin') {
    res.status(403).json({ error: 'Only buyers can invite FPOs to bid' });
    return;
  }
  const schema = z.object({ fpoIds: z.array(z.string()).min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select at least one FPO to invite' });
    return;
  }
  const db = getDb();
  const demand = db.demands.find((d) => d.id === req.params.id);
  if (!demand) {
    res.status(404).json({ error: 'Demand not found' });
    return;
  }
  const invitedSet = new Set(demand.invitedFpoIds || []);
  const crop = db.crops.find((c) => c.id === demand.cropId);
  for (const fpoId of parsed.data.fpoIds) {
    invitedSet.add(fpoId);
    const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === fpoId);
    if (fpoUser) {
      pushNotification(db, fpoUser.id, 'bid_invited', {
        demand: demand.code,
        crop: crop?.nameEn || '',
        qty: demand.quantityTonnes,
      }, { relatedType: 'demand', relatedId: demand.id });
    }
  }
  demand.invitedFpoIds = Array.from(invitedSet);
  saveDb();
  res.json({ invitedFpoIds: demand.invitedFpoIds });
});

// ---------- Safe Image Upload ----------
app.post('/api/uploads', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({ dataUrl: z.string().min(20) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid image upload payload' });
    return;
  }
  const url = saveUploadedImage(parsed.data.dataUrl);
  if (!url) {
    res.status(400).json({ error: 'Upload must be a PNG, JPEG, or WebP image under 4 MB.' });
    return;
  }
  res.status(201).json({ url });
});

// ---------- Demands (Buyer) ----------
app.post('/api/demands', requireAuth, async (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'buyer' && req.auth!.role !== 'admin') {
    res.status(403).json({ error: 'Only buyers can post new requirements' });
    return;
  }
  const schema = z.object({
    cropId: z.string().min(1),
    variety: z.string().min(2).max(80),
    varietyHi: z.string().max(120).optional(),
    varietyTe: z.string().max(120).optional(),
    quantityTonnes: z.number().positive().max(10000),
    minPartialTonnes: z.number().positive().max(10000),
    grade: z.string().min(2).max(40),
    offeredPricePerTonne: z.number().positive().max(2000000),
    deliveryLocation: z.string().min(3).max(160),
    deliveryLocationHi: z.string().max(180).optional(),
    deliveryLocationTe: z.string().max(180).optional(),
    deliveryDate: z.string().min(8),
    bidDeadline: z.string().min(8),
    notes: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter valid requirement details' });
    return;
  }
  if (parsed.data.minPartialTonnes > parsed.data.quantityTonnes) {
    res.status(400).json({ error: 'Minimum partial quantity cannot exceed total quantity' });
    return;
  }
  const db = getDb();
  const buyer = db.users.find((u) => u.id === req.auth!.userId);
  const crop = db.crops.find((c) => c.id === parsed.data.cropId);
  if (!buyer || !crop) {
    res.status(400).json({ error: 'Invalid crop or buyer account' });
    return;
  }
  const varTr = await transliterateNameOrPlace(parsed.data.variety);
  const locTr = await transliterateNameOrPlace(parsed.data.deliveryLocation);
  const code = `DEM-2026-${String(db.demands.length + 1).padStart(3, '0')}`;
  const demand = {
    id: nextId('dem'),
    code,
    buyerUserId: buyer.id,
    buyerName: buyer.organizationName || buyer.fullName,
    buyerNameHi: buyer.organizationNameHi || buyer.nameHi,
    buyerNameTe: buyer.organizationNameTe || buyer.nameTe,
    cropId: crop.id,
    variety: parsed.data.variety,
    varietyHi: parsed.data.varietyHi?.trim() || varTr.hi,
    varietyTe: parsed.data.varietyTe?.trim() || varTr.te,
    quantityTonnes: parsed.data.quantityTonnes,
    minPartialTonnes: parsed.data.minPartialTonnes,
    grade: parsed.data.grade,
    offeredPricePerTonne: parsed.data.offeredPricePerTonne,
    deliveryLocation: parsed.data.deliveryLocation,
    deliveryLocationHi: parsed.data.deliveryLocationHi?.trim() || locTr.hi,
    deliveryLocationTe: parsed.data.deliveryLocationTe?.trim() || locTr.te,
    deliveryDate: parsed.data.deliveryDate,
    bidDeadline: parsed.data.bidDeadline,
    notes: parsed.data.notes || '',
    status: 'open' as const,
    createdAt: new Date().toISOString(),
  };
  db.demands.unshift(demand);

  for (const fpoUser of db.users.filter((u) => u.role === 'fpo')) {
    pushNotification(db, fpoUser.id, 'new_demand', {
      demand: code,
      crop: crop.slug,
      qty: demand.quantityTonnes,
    }, { relatedType: 'demand', relatedId: demand.id });
  }
  saveDb();
  res.status(201).json({ demand });
});

// ---------- FPO Member Farmers (with auto transliteration!) ----------
app.post('/api/farmers', requireAuth, async (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'fpo' && req.auth!.role !== 'admin') {
    res.status(403).json({ error: 'Only FPOs can manage member farmers' });
    return;
  }
  const schema = z.object({
    fullName: z.string().min(2).max(100),
    nameHi: z.string().max(120).optional(),
    nameTe: z.string().max(120).optional(),
    village: z.string().min(2).max(80),
    villageHi: z.string().max(100).optional(),
    villageTe: z.string().max(100).optional(),
    district: z.string().min(2).max(80),
    state: z.string().min(2).max(80),
    phone: z.string().min(8).max(15),
    landAcres: z.number().positive().max(500),
    primaryCrops: z.array(z.string()).min(1),
    preferredLanguage: z.enum(['en', 'hi', 'te']).default('te'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid farmer details' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const fpoId = user?.fpoId || db.fpos[0]?.id;
  if (!fpoId) {
    res.status(400).json({ error: 'FPO organization missing' });
    return;
  }
  const nameTr = await transliterateNameOrPlace(parsed.data.fullName);
  const vilTr = await transliterateNameOrPlace(parsed.data.village);
  const distTr = await transliterateNameOrPlace(parsed.data.district);
  const stTr = await transliterateNameOrPlace(parsed.data.state);

  const farmer = {
    id: nextId('farmer'),
    fpoId,
    fullName: parsed.data.fullName,
    nameEn: parsed.data.fullName,
    nameHi: parsed.data.nameHi?.trim() || nameTr.hi,
    nameTe: parsed.data.nameTe?.trim() || nameTr.te,
    village: parsed.data.village,
    villageHi: parsed.data.villageHi?.trim() || vilTr.hi,
    villageTe: parsed.data.villageTe?.trim() || vilTr.te,
    district: parsed.data.district,
    districtHi: distTr.hi,
    districtTe: distTr.te,
    state: parsed.data.state,
    stateHi: stTr.hi,
    stateTe: stTr.te,
    phone: parsed.data.phone,
    landAcres: parsed.data.landAcres,
    primaryCrops: parsed.data.primaryCrops,
    preferredLanguage: parsed.data.preferredLanguage,
    completedContracts: 0,
    trustScore: 80,
    active: true,
  };
  db.farmers.push(farmer);
  const fpo = db.fpos.find((f) => f.id === fpoId);
  if (fpo) fpo.memberCount += 1;
  saveDb();
  res.status(201).json({ farmer });
});

app.patch('/api/farmers/:id', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'fpo' && req.auth!.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const farmer = db.farmers.find((f) => f.id === req.params.id);
  if (!farmer) {
    res.status(404).json({ error: 'Farmer not found' });
    return;
  }
  if (req.auth!.role === 'fpo' && farmer.fpoId !== user?.fpoId) {
    res.status(403).json({ error: 'Cannot edit farmers from another FPO' });
    return;
  }
  const schema = z.object({
    fullName: z.string().min(2).max(100).optional(),
    village: z.string().min(2).max(80).optional(),
    phone: z.string().min(8).max(15).optional(),
    landAcres: z.number().positive().max(500).optional(),
    primaryCrops: z.array(z.string()).min(1).optional(),
    preferredLanguage: z.enum(['en', 'hi', 'te']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid farmer update' });
    return;
  }
  Object.assign(farmer, parsed.data);
  saveDb();
  res.json({ farmer });
});

// ---------- Supply Roll-up ----------
app.post('/api/supply/request', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'fpo') {
    res.status(403).json({ error: 'Only FPOs can request farmer supply' });
    return;
  }
  const schema = z.object({
    demandId: z.string().min(1),
    farmerId: z.string().min(1),
    requestedTonnes: z.number().positive().max(500),
    grade: z.string().min(2).max(40),
    readyDate: z.string().min(8),
    notes: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid supply request' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const farmer = db.farmers.find((f) => f.id === parsed.data.farmerId && f.fpoId === user?.fpoId);
  if (!user?.fpoId || !farmer) {
    res.status(403).json({ error: 'Farmer does not belong to your FPO' });
    return;
  }
  const existing = db.supplyEntries.find(
    (s) => s.demandId === parsed.data.demandId && s.fpoId === user.fpoId && s.farmerId === farmer.id
  );
  if (existing) {
    existing.requestedTonnes = parsed.data.requestedTonnes;
    existing.grade = parsed.data.grade;
    existing.readyDate = parsed.data.readyDate;
    existing.notes = parsed.data.notes || existing.notes;
    existing.updatedAt = new Date().toISOString();
    saveDb();
    res.json({ entry: existing });
    return;
  }
  const entry = {
    id: nextId('sup'),
    demandId: parsed.data.demandId,
    fpoId: user.fpoId,
    farmerId: farmer.id,
    requestedTonnes: parsed.data.requestedTonnes,
    declaredTonnes: 0,
    grade: parsed.data.grade,
    readyDate: parsed.data.readyDate,
    status: 'requested' as const,
    notes: parsed.data.notes || '',
    updatedAt: new Date().toISOString(),
  };
  db.supplyEntries.push(entry);
  saveDb();
  res.status(201).json({ entry });
});

app.post('/api/supply/declare', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'farmer' && req.auth!.role !== 'fpo') {
    res.status(403).json({ error: 'Only farmers or their FPO can declare produce' });
    return;
  }
  const schema = z.object({
    demandId: z.string().min(1),
    farmerId: z.string().optional(),
    declaredTonnes: z.number().positive().max(500),
    grade: z.string().min(2).max(40),
    readyDate: z.string().min(8),
    notes: z.string().max(300).optional(),
    stagedVoiceNoteId: z.string().optional(),
    voiceNoteDataUrl: z.string().optional(),
    voiceNoteFileName: z.string().max(120).optional(),
    voiceNoteDurationSec: z.number().min(0).max(125).optional(),
    clientRequestId: z.string().max(140).optional(),
    deviceCreatedAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid available quantity, grade, and ready date' });
    return;
  }
  const db = getDb();
  const idemKey = extractIdempotencyKey(req);
  const cached = getIdempotentResponse(db, req.auth!.userId, idemKey);
  if (cached) {
    res.status(cached.status).json(cached.body);
    return;
  }
  const serverTimestamp = new Date().toISOString();
  const deviceCreatedAt = extractDeviceCreatedAt(req);
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const farmerId = req.auth!.role === 'farmer' ? user?.farmerId : parsed.data.farmerId;
  const farmer = db.farmers.find((f) => f.id === farmerId);
  if (!farmer) {
    res.status(404).json({ error: 'Farmer record not found' });
    return;
  }
  if (req.auth!.role === 'fpo' && farmer.fpoId !== user?.fpoId) {
    res.status(403).json({ error: 'Cannot declare for another FPO member' });
    return;
  }
  let entry = db.supplyEntries.find(
    (s) => s.demandId === parsed.data.demandId && s.farmerId === farmer.id
  );
  if (entry) {
    entry.declaredTonnes = parsed.data.declaredTonnes;
    entry.grade = parsed.data.grade;
    entry.readyDate = parsed.data.readyDate;
    entry.status = 'declared';
    entry.notes = parsed.data.notes || '';
    entry.deviceCreatedAt = deviceCreatedAt;
    entry.serverTimestamp = serverTimestamp;
    entry.updatedAt = serverTimestamp;
  } else {
    entry = {
      id: nextId('sup'),
      demandId: parsed.data.demandId,
      fpoId: farmer.fpoId,
      farmerId: farmer.id,
      requestedTonnes: parsed.data.declaredTonnes,
      declaredTonnes: parsed.data.declaredTonnes,
      grade: parsed.data.grade,
      readyDate: parsed.data.readyDate,
      status: 'declared',
      notes: parsed.data.notes || '',
      deviceCreatedAt,
      serverTimestamp,
      updatedAt: serverTimestamp,
    };
    db.supplyEntries.push(entry);
  }
  let voiceNote = null;
  if (user && (parsed.data.stagedVoiceNoteId || parsed.data.voiceNoteDataUrl)) {
    voiceNote = attachVoiceNoteToTarget(
      db,
      user,
      'supply_entry',
      entry.id,
      {
        stagedVoiceNoteId: parsed.data.stagedVoiceNoteId,
        voiceNoteDataUrl: parsed.data.voiceNoteDataUrl,
        voiceNoteFileName: parsed.data.voiceNoteFileName,
        voiceNoteDurationSec: parsed.data.voiceNoteDurationSec,
        clientRequestId: idemKey ? `vn-${idemKey}` : undefined,
      },
      nextId
    );
    const fpoUsers = db.users.filter((u) => u.role === 'fpo' && u.fpoId === farmer.fpoId).map((u) => u.id);
    emitToUsers(fpoUsers, 'voice_note:updated', { targetType: 'supply_entry', targetId: entry.id });
  }
  const body = {
    entry,
    voiceNote: voiceNote ? attachSignedVoiceUrls([voiceNote], req.auth!.userId)[0] : undefined,
    serverTimestamp,
  };
  saveIdempotentResponse(db, req.auth!.userId, idemKey, 200, body, serverTimestamp);
  saveDb();
  res.json(body);
});

// ---------- Farmer Contracts ----------
app.post('/api/farmer-contracts', requireAuth, async (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'fpo') {
    res.status(403).json({ error: 'Only FPOs can issue farmer contracts' });
    return;
  }
  const schema = z.object({
    demandId: z.string().min(1),
    farmerId: z.string().min(1),
    buyerContractId: z.string().optional(),
    quantityTonnes: z.number().positive().max(500),
    pricePerTonne: z.number().positive().max(2000000),
    grade: z.string().min(2).max(40),
    collectionDate: z.string().min(8),
    collectionTime: z.string().default('08:00 AM'),
    collectionPlace: z.string().min(2).max(120),
    advanceAmount: z.number().min(0).default(0),
    penaltyNote: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all farmer contract fields' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const demand = db.demands.find((d) => d.id === parsed.data.demandId);
  const farmer = db.farmers.find((f) => f.id === parsed.data.farmerId && f.fpoId === user?.fpoId);
  if (!user?.fpoId || !demand || !farmer) {
    res.status(400).json({ error: 'Invalid demand or member farmer' });
    return;
  }
  const placeTr = await transliterateNameOrPlace(parsed.data.collectionPlace);
  const contractCode = `FS-FC-2026-${Math.floor(700 + Math.random() * 290)}`;
  const fc = {
    id: nextId('fc'),
    contractCode,
    buyerContractId: parsed.data.buyerContractId,
    demandId: demand.id,
    fpoId: user.fpoId,
    farmerId: farmer.id,
    cropId: demand.cropId,
    variety: demand.variety,
    varietyHi: demand.varietyHi,
    varietyTe: demand.varietyTe,
    quantityTonnes: parsed.data.quantityTonnes,
    pricePerTonne: parsed.data.pricePerTonne,
    grade: parsed.data.grade,
    collectionDate: parsed.data.collectionDate,
    collectionTime: parsed.data.collectionTime,
    collectionPlace: parsed.data.collectionPlace,
    collectionPlaceHi: placeTr.hi,
    collectionPlaceTe: placeTr.te,
    advanceAmount: parsed.data.advanceAmount,
    penaltyNote: parsed.data.penaltyNote || 'Standard delay or moisture penalty up to 2%.',
    penaltyNoteHi: 'मानक देरी या नमी कटौती 2% तक।',
    penaltyNoteTe: 'ప్రామాణిక ఆలస్యం లేదా తేమ తగ్గింపు 2% వరకు.',
    status: 'sent' as const,
    version: 1,
    createdAt: new Date().toISOString(),
  };
  db.farmerContracts.unshift(fc);
  const sup = db.supplyEntries.find(
    (s) => s.demandId === demand.id && s.fpoId === user.fpoId && s.farmerId === farmer.id
  );
  if (sup) sup.status = 'contracted';

  db.contractVersions.unshift({
    id: nextId('cv'),
    contractType: 'farmer',
    contractId: fc.id,
    version: 1,
    changedByUserId: user.id,
    changedByName: user.fullName,
    changedByNameHi: user.nameHi,
    changedByNameTe: user.nameTe,
    changeSummary: `Issued farmer contract for ${fc.quantityTonnes} t.`,
    snapshot: { quantityTonnes: fc.quantityTonnes, pricePerTonne: fc.pricePerTonne, collectionDate: fc.collectionDate },
    createdAt: new Date().toISOString(),
  });

  if (farmer.userId) {
    pushNotification(db, farmer.userId, 'contract_sent', {
      contract: fc.contractCode,
      qty: fc.quantityTonnes,
    }, { relatedType: 'farmer_contract', relatedId: fc.id });
  }
  saveDb();
  res.status(201).json({ farmerContract: fc });
});

app.post('/api/farmer-contracts/:id/accept', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    otp: z.string().length(6),
    expectedVersion: z.number().int().positive().optional(),
    clientRequestId: z.string().max(140).optional(),
    deviceCreatedAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || parsed.data.otp !== MOCK_OTP_CODE) {
    res.status(400).json({ error: 'Invalid OTP code. Use 123456 for demo acceptance.' });
    return;
  }
  const db = getDb();
  const idemKey = extractIdempotencyKey(req);
  const cached = getIdempotentResponse(db, req.auth!.userId, idemKey);
  if (cached) {
    res.status(cached.status).json(cached.body);
    return;
  }
  const serverTimestamp = new Date().toISOString();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const fc = db.farmerContracts.find((c) => c.id === req.params.id);
  if (!fc || !user) {
    res.status(404).json({ error: 'Contract not found' });
    return;
  }
  if (user.role === 'farmer' && fc.farmerId !== user.farmerId) {
    res.status(403).json({ error: 'Not your contract' });
    return;
  }
  if (parsed.data.expectedVersion !== undefined && fc.version !== parsed.data.expectedVersion) {
    res.status(409).json({
      error: `This contract was updated to version ${fc.version} while you were offline. Review the latest terms before confirming.`,
    });
    return;
  }
  if (fc.status === 'accepted' || fc.status === 'completed' || fc.status === 'disputed') {
    res.status(409).json({
      error: `This contract is already ${fc.status} and cannot be re-accepted.`,
    });
    return;
  }
  fc.status = 'accepted';
  fc.farmerAcceptedAt = serverTimestamp;
  fc.version += 1;
  db.contractVersions.unshift({
    id: nextId('cv'),
    contractType: 'farmer',
    contractId: fc.id,
    version: fc.version,
    changedByUserId: user.id,
    changedByName: user.fullName,
    changedByNameHi: user.nameHi,
    changedByNameTe: user.nameTe,
    changeSummary: 'Accepted digitally via OTP verification.',
    snapshot: { status: fc.status, acceptedAt: fc.farmerAcceptedAt },
    createdAt: serverTimestamp,
  });
  const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === fc.fpoId);
  if (fpoUser) {
    pushNotification(db, fpoUser.id, 'contract_signed', { contract: fc.contractCode }, { relatedType: 'farmer_contract', relatedId: fc.id });
  }
  const body = { farmerContract: fc, serverTimestamp };
  saveIdempotentResponse(db, req.auth!.userId, idemKey, 200, body, serverTimestamp);
  saveDb();
  res.json(body);
});

app.post('/api/farmer-contracts/:id/drop', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'fpo' && req.auth!.role !== 'farmer') {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const fc = db.farmerContracts.find((c) => c.id === req.params.id);
  if (!fc || !user) {
    res.status(404).json({ error: 'Contract not found' });
    return;
  }
  if (user.role === 'fpo' && fc.fpoId !== user.fpoId) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  if (user.role === 'farmer' && fc.farmerId !== user.farmerId) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  fc.status = 'disputed';
  fc.version += 1;
  db.contractVersions.unshift({
    id: nextId('cv'),
    contractType: 'farmer',
    contractId: fc.id,
    version: fc.version,
    changedByUserId: user.id,
    changedByName: user.fullName,
    changedByNameHi: user.nameHi,
    changedByNameTe: user.nameTe,
    changeSummary: 'Marked farmer dropout — quantity gap opened on linked buyer contract.',
    snapshot: { status: fc.status, quantityTonnes: fc.quantityTonnes },
    createdAt: new Date().toISOString(),
  });
  saveDb();
  res.json({ farmerContract: fc });
});

app.patch('/api/farmer-contracts/:id/reassign', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'fpo') {
    res.status(403).json({ error: 'Only FPOs can reassign farmer contracts' });
    return;
  }
  const schema = z.object({ newFarmerId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Choose a replacement farmer' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const fc = db.farmerContracts.find((c) => c.id === req.params.id && c.fpoId === user?.fpoId);
  const replacement = db.farmers.find((f) => f.id === parsed.data.newFarmerId && f.fpoId === user?.fpoId);
  if (!fc || !replacement || !user) {
    res.status(404).json({ error: 'Contract or replacement farmer not found' });
    return;
  }
  fc.farmerId = replacement.id;
  fc.status = 'sent';
  fc.version += 1;
  db.contractVersions.unshift({
    id: nextId('cv'),
    contractType: 'farmer',
    contractId: fc.id,
    version: fc.version,
    changedByUserId: user.id,
    changedByName: user.fullName,
    changedByNameHi: user.nameHi,
    changedByNameTe: user.nameTe,
    changeSummary: `Reassigned ${fc.quantityTonnes} t commitment to ${replacement.fullName}.`,
    snapshot: { farmerId: replacement.id, status: fc.status },
    createdAt: new Date().toISOString(),
  });
  saveDb();
  res.json({ farmerContract: fc });
});

// ---------- Buyer Contracts & Bids ----------
app.post('/api/bids', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'fpo') {
    res.status(403).json({ error: 'Only FPOs can submit bids' });
    return;
  }
  const schema = z.object({
    demandId: z.string().min(1),
    quantityTonnes: z.number().positive().max(10000),
    pricePerTonne: z.number().positive().max(2000000),
    fpoMarginPercent: z.number().min(0).max(20).default(DEFAULT_FPO_MARGIN_PERCENT),
    farmerContractIds: z.array(z.string()).min(1),
    notes: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Link at least one farmer contract and fill bid fields' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const fpo = db.fpos.find((f) => f.id === user?.fpoId);
  const demand = db.demands.find((d) => d.id === parsed.data.demandId);
  if (!user || !fpo || !demand) {
    res.status(400).json({ error: 'Invalid demand or FPO' });
    return;
  }

  const selectedContracts = db.farmerContracts.filter(
    (fc) =>
      parsed.data.farmerContractIds.includes(fc.id) &&
      fc.fpoId === fpo.id &&
      fc.demandId === demand.id &&
      fc.status !== 'disputed'
  );
  const backedTotal = selectedContracts.reduce((sum, fc) => sum + fc.quantityTonnes, 0);
  if (backedTotal < parsed.data.quantityTonnes) {
    res.status(400).json({
      error: `Linked farmer contracts total ${backedTotal} t, which is less than your bid of ${parsed.data.quantityTonnes} t. Add farmer contracts first.`,
    });
    return;
  }

  const bcId = nextId('bc');
  const contractCode = `FS-BC-2026-${Math.floor(200 + Math.random() * 790)}`;
  const buyerContract = {
    id: bcId,
    contractCode,
    demandId: demand.id,
    buyerUserId: demand.buyerUserId,
    fpoId: fpo.id,
    cropId: demand.cropId,
    variety: demand.variety,
    varietyHi: demand.varietyHi,
    varietyTe: demand.varietyTe,
    quantityTonnes: parsed.data.quantityTonnes,
    buyerPricePerTonne: parsed.data.pricePerTonne,
    fpoMarginPercent: parsed.data.fpoMarginPercent,
    platformFeePercent: PLATFORM_FEE_PERCENT,
    grade: demand.grade,
    deliveryLocation: demand.deliveryLocation,
    deliveryLocationHi: demand.deliveryLocationHi,
    deliveryLocationTe: demand.deliveryLocationTe,
    deliveryDate: demand.deliveryDate,
    penaltyDelayPerDayPct: 0.5,
    qualityPenaltyPct: 2.0,
    status: 'sent' as const,
    fpoAcceptedAt: new Date().toISOString(),
    version: 1,
    notes: parsed.data.notes || '',
    createdAt: new Date().toISOString(),
  };
  db.buyerContracts.unshift(buyerContract);

  for (const fc of selectedContracts) {
    fc.buyerContractId = bcId;
  }

  const split = calculatePriceSplit(
    buyerContract.quantityTonnes,
    buyerContract.buyerPricePerTonne,
    buyerContract.fpoMarginPercent,
    buyerContract.platformFeePercent
  );
  db.payments.push({
    id: nextId('pay'),
    buyerContractId: bcId,
    totalAmount: split.total,
    farmerShareTotal: split.farmerShare,
    fpoMarginTotal: split.fpoMargin,
    platformFeeTotal: split.platformFee,
    escrowStatus: 'pending',
    receiptRef: `FS-ESC-2026-${Math.floor(300 + Math.random() * 690)}`,
  });

  const bid = {
    id: nextId('bid'),
    demandId: demand.id,
    fpoId: fpo.id,
    quantityTonnes: parsed.data.quantityTonnes,
    pricePerTonne: parsed.data.pricePerTonne,
    fpoMarginPercent: parsed.data.fpoMarginPercent,
    location: `${fpo.district}, ${fpo.state}`,
    locationHi: `${fpo.districtHi}, ${fpo.stateHi}`,
    locationTe: `${fpo.districtTe}, ${fpo.stateTe}`,
    deliveryDate: demand.deliveryDate,
    notes: parsed.data.notes || '',
    status: 'submitted' as const,
    buyerContractId: bcId,
    createdAt: new Date().toISOString(),
  };
  db.bids.unshift(bid);
  const negotiation = ensureNegotiationForBid(db, bid, demand);

  db.contractVersions.unshift({
    id: nextId('cv'),
    contractType: 'buyer',
    contractId: bcId,
    version: 1,
    changedByUserId: user.id,
    changedByName: user.fullName,
    changedByNameHi: user.nameHi,
    changedByNameTe: user.nameTe,
    changeSummary: `Created buyer contract for ${buyerContract.quantityTonnes} t backed by ${selectedContracts.length} farmer contracts.`,
    summaryKey: 'version_initial_linked',
    summaryParams: { qty: buyerContract.quantityTonnes, count: selectedContracts.length },
    snapshot: { quantityTonnes: buyerContract.quantityTonnes, buyerPricePerTonne: buyerContract.buyerPricePerTonne, backedTotal },
    createdAt: new Date().toISOString(),
  });

  pushNotification(db, demand.buyerUserId, 'new_bid', {
    demand: demand.code,
    fpo: fpo.nameEn,
    fpoHi: fpo.nameHi,
    fpoTe: fpo.nameTe,
    qty: bid.quantityTonnes,
  }, { relatedType: 'negotiation', relatedId: bid.id });

  saveDb();
  emitToUsers(getNegotiationParticipants(db, bid, demand), 'negotiation:updated', {
    bidId: bid.id,
    negotiationId: negotiation.id,
    action: 'created',
  });
  res.status(201).json({ bid, buyerContract, negotiation });
});

// Legacy /api/bids/:id/action now delegates strictly to the two-way negotiation engine
app.post('/api/bids/:id/action', requireAuth, async (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'buyer') {
    res.status(403).json({ error: 'Only buyers can respond to incoming bids' });
    return;
  }
  const schema = z.object({
    action: z.enum(['accept', 'reject', 'negotiate']),
    counterPricePerTonne: z.number().positive().optional(),
    quantityTonnes: z.number().positive().optional(),
    deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    reasonCode: z
      .enum(['market_lower', 'quality_concern', 'quantity_change', 'delivery_timing', 'transport_cost', 'farmer_price', 'other'])
      .optional(),
    note: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid bid action' });
    return;
  }
  await withNegotiationLock(() => {
    const db = getDb();
    sweepExpiredOffers(db);
    const user = db.users.find((u) => u.id === req.auth!.userId);
    const bid = db.bids.find((b) => b.id === req.params.id);
    if (!user || !bid) {
      res.status(404).json({ error: 'Bid not found' });
      return;
    }
    const demand = db.demands.find((d) => d.id === bid.demandId);
    if (!demand || demand.buyerUserId !== user.id) {
      res.status(403).json({ error: 'Not your demand' });
      return;
    }
    const result =
      parsed.data.action === 'negotiate'
        ? submitNegotiationOffer(db, user, bid.id, {
            pricePerTonne: parsed.data.counterPricePerTonne || bid.pricePerTonne,
            quantityTonnes: parsed.data.quantityTonnes || bid.quantityTonnes,
            deliveryDate: parsed.data.deliveryDate || bid.deliveryDate || demand.deliveryDate,
            reasonCode: parsed.data.reasonCode || 'market_lower',
            note: parsed.data.note,
          })
        : respondToNegotiationOffer(db, user, bid.id, parsed.data.action, parsed.data.note);

    if (!result.ok) {
      res.status(result.status || 400).json({ error: result.error });
      return;
    }
    saveDb();
    res.json({ bid: result.bid, negotiation: result.negotiation, offer: result.offer });
  });
});

// ---------- Live SSE Stream (Header Bearer Auth — never puts token in URL) ----------
app.get('/api/events', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  if (!user) {
    res.status(401).end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('event: connected\ndata: {"ok":true}\n\n');
  const unregister = registerSseClient({
    userId: user.id,
    role: user.role,
    fpoId: user.fpoId,
    res,
  });
  req.on('close', unregister);
});

// ---------- Two-Way Bid Negotiation Gateway ----------
app.get('/api/bids/:id/negotiation', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const bid = db.bids.find((b) => b.id === req.params.id);
  if (!user || !bid) {
    res.status(404).json({ error: 'Bid not found' });
    return;
  }
  const access = canUserAccessNegotiation(db, user, bid);
  if (!access.allowed || !access.demand) {
    res.status(403).json({ error: 'Not authorized to view this negotiation' });
    return;
  }
  const neg = ensureNegotiationForBid(db, bid, access.demand);
  const swept = sweepExpiredOffers(db);
  if (swept) saveDb();
  const offers = db.negotiationOffers
    .filter((o) => o.negotiationId === neg.id)
    .sort((a, b) => a.round - b.round || a.createdAt.localeCompare(b.createdAt));
  const auditLogs = db.negotiationAuditLogs
    .filter((a) => a.negotiationId === neg.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const baseline = user.role === 'fpo' || user.role === 'admin'
    ? getFarmerContractBaselineForBid(db, bid)
    : undefined;
  res.json({ negotiation: neg, offers, auditLogs, farmerBaseline: baseline });
});

app.post('/api/bids/:id/negotiation/offers', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    pricePerTonne: z.number().positive().max(2000000),
    quantityTonnes: z.number().positive().max(10000),
    deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reasonCode: z.enum([
      'market_lower',
      'quality_concern',
      'quantity_change',
      'delivery_timing',
      'transport_cost',
      'farmer_price',
      'other',
    ]),
    note: z.string().max(400).optional(),
    clientRequestId: z.string().max(140).optional(),
    deviceCreatedAt: z.string().optional(),
    stagedVoiceNoteId: z.string().optional(),
    voiceNoteDataUrl: z.string().optional(),
    voiceNoteFileName: z.string().max(120).optional(),
    voiceNoteDurationSec: z.number().min(0).max(125).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid positive price, quantity, date, and reason' });
    return;
  }
  await withNegotiationLock(() => {
    const db = getDb();
    const idemKey = extractIdempotencyKey(req);
    const cached = getIdempotentResponse(db, req.auth!.userId, idemKey);
    if (cached) {
      res.status(cached.status).json(cached.body);
      return;
    }
    sweepExpiredOffers(db);
    const user = db.users.find((u) => u.id === req.auth!.userId);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const result = submitNegotiationOffer(db, user, req.params.id, {
      ...parsed.data,
      clientRequestId: idemKey || parsed.data.clientRequestId,
    });
    if (!result.ok) {
      if (result.negotiation?.status === 'closed') saveDb();
      res.status(result.status || 400).json({ error: result.error });
      return;
    }
    const serverTimestamp = new Date().toISOString();
    if (result.offer) {
      result.offer.deviceCreatedAt = extractDeviceCreatedAt(req);
      result.offer.serverTimestamp = serverTimestamp;
    }
    let voiceNote = null;
    if (result.offer && (parsed.data.stagedVoiceNoteId || parsed.data.voiceNoteDataUrl)) {
      voiceNote = attachVoiceNoteToTarget(
        db,
        user,
        'negotiation_offer',
        result.offer.id,
        {
          stagedVoiceNoteId: parsed.data.stagedVoiceNoteId,
          voiceNoteDataUrl: parsed.data.voiceNoteDataUrl,
          voiceNoteFileName: parsed.data.voiceNoteFileName,
          voiceNoteDurationSec: parsed.data.voiceNoteDurationSec,
          clientRequestId: idemKey ? `vn-${idemKey}` : undefined,
        },
        nextId
      );
    }
    const body = {
      negotiation: result.negotiation,
      offer: result.offer,
      bid: result.bid,
      voiceNote: voiceNote ? attachSignedVoiceUrls([voiceNote], user.id)[0] : undefined,
      serverTimestamp,
    };
    saveIdempotentResponse(db, user.id, idemKey, 201, body, serverTimestamp);
    saveDb();
    res.status(201).json(body);
  });
});

app.post('/api/bids/:id/negotiation/respond', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    action: z.enum(['accept', 'reject', 'withdraw']),
    note: z.string().max(400).optional(),
    expectedOfferId: z.string().optional(),
    clientRequestId: z.string().max(140).optional(),
    deviceCreatedAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid response action' });
    return;
  }
  await withNegotiationLock(() => {
    const db = getDb();
    const idemKey = extractIdempotencyKey(req);
    const cached = getIdempotentResponse(db, req.auth!.userId, idemKey);
    if (cached) {
      res.status(cached.status).json(cached.body);
      return;
    }
    sweepExpiredOffers(db);
    const user = db.users.find((u) => u.id === req.auth!.userId);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const result = respondToNegotiationOffer(
      db,
      user,
      req.params.id,
      parsed.data.action,
      parsed.data.note,
      parsed.data.expectedOfferId
    );
    if (!result.ok) {
      res.status(result.status || 400).json({ error: result.error });
      return;
    }
    const serverTimestamp = new Date().toISOString();
    const body = {
      negotiation: result.negotiation,
      offer: result.offer,
      bid: result.bid,
      serverTimestamp,
    };
    saveIdempotentResponse(db, user.id, idemKey, 200, body, serverTimestamp);
    saveDb();
    res.json(body);
  });
});

app.post('/api/bids/:id/negotiation/farmer-review-ack', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'fpo' && req.auth!.role !== 'admin') {
    res.status(403).json({ error: 'Only the FPO can acknowledge farmer contract review' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const bid = db.bids.find((b) => b.id === req.params.id);
  if (!user || !bid) {
    res.status(404).json({ error: 'Bid not found' });
    return;
  }
  const access = canUserAccessNegotiation(db, user, bid);
  if (!access.allowed) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const neg = db.negotiations.find((n) => n.bidId === bid.id);
  if (!neg) {
    res.status(404).json({ error: 'Negotiation not found' });
    return;
  }
  neg.requiresFarmerReview = false;
  neg.farmerReviewAcknowledgedAt = new Date().toISOString();
  neg.updatedAt = new Date().toISOString();
  appendAuditLog(db, {
    negotiationId: neg.id,
    bidId: bid.id,
    actorUserId: user.id,
    actorRole: user.role,
    actorName: user.fullName,
    actorNameHi: user.nameHi,
    actorNameTe: user.nameTe,
    action: 'farmer_review_acknowledged',
    summaryKey: 'audit_farmer_review_ack',
    params: {},
  });
  saveDb();
  res.json({ negotiation: neg });
});

app.patch('/api/fpos/:id/margin-setting', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({ minMarginPercent: z.number().min(0).max(25) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Minimum margin must be between 0% and 25%' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const fpo = db.fpos.find((f) => f.id === req.params.id);
  if (!user || !fpo) {
    res.status(404).json({ error: 'FPO not found' });
    return;
  }
  if (user.role !== 'admin' && (user.role !== 'fpo' || user.fpoId !== fpo.id)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  fpo.minMarginPercent = Number(parsed.data.minMarginPercent.toFixed(1));
  saveDb();
  res.json({ fpo });
});

app.post('/api/buyer-contracts/:id/accept', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    otp: z.string().length(6),
    expectedVersion: z.number().int().positive().optional(),
    clientRequestId: z.string().max(140).optional(),
    deviceCreatedAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || parsed.data.otp !== MOCK_OTP_CODE) {
    res.status(400).json({ error: 'Invalid OTP code. Use 123456 for demo verification.' });
    return;
  }
  const db = getDb();
  const idemKey = extractIdempotencyKey(req);
  const cached = getIdempotentResponse(db, req.auth!.userId, idemKey);
  if (cached) {
    res.status(cached.status).json(cached.body);
    return;
  }
  const serverTimestamp = new Date().toISOString();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const bc = db.buyerContracts.find((c) => c.id === req.params.id);
  if (!bc || !user) {
    res.status(404).json({ error: 'Contract not found' });
    return;
  }
  if (user.role === 'buyer' && bc.buyerUserId !== user.id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  if (user.role === 'fpo' && bc.fpoId !== user.fpoId) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  if (parsed.data.expectedVersion !== undefined && bc.version !== parsed.data.expectedVersion) {
    res.status(409).json({
      error: `This contract changed to version ${bc.version} while you were offline. Review the latest version before accepting.`,
    });
    return;
  }
  if ((user.role === 'buyer' && bc.buyerAcceptedAt) || (user.role === 'fpo' && bc.fpoAcceptedAt)) {
    res.status(409).json({
      error: 'You have already accepted this contract version.',
    });
    return;
  }
  const backed = getBackedTonnesForBuyerContract(db, bc.id);
  if (backed < bc.quantityTonnes) {
    res.status(400).json({
      error: `Linked farmer contracts total ${backed} t, short of ${bc.quantityTonnes} t. Reassign dropout farmer first.`,
    });
    return;
  }
  if (user.role === 'buyer') bc.buyerAcceptedAt = serverTimestamp;
  if (user.role === 'fpo') bc.fpoAcceptedAt = serverTimestamp;
  bc.status = bc.buyerAcceptedAt && bc.fpoAcceptedAt ? 'active' : 'accepted';
  bc.version += 1;

  db.contractVersions.unshift({
    id: nextId('cv'),
    contractType: 'buyer',
    contractId: bc.id,
    version: bc.version,
    changedByUserId: user.id,
    changedByName: user.fullName,
    changedByNameHi: user.nameHi,
    changedByNameTe: user.nameTe,
    changeSummary: `Digitally accepted via OTP by ${user.fullName}.`,
    snapshot: { status: bc.status },
    createdAt: serverTimestamp,
  });

  if (!db.milestones.some((m) => m.buyerContractId === bc.id && m.stage === 'contract_signed')) {
    db.milestones.push({
      id: nextId('ms'),
      buyerContractId: bc.id,
      stage: 'contract_signed',
      updatedByUserId: user.id,
      updatedByName: user.fullName,
      updatedByNameHi: user.nameHi,
      updatedByNameTe: user.nameTe,
      updatedByRole: user.role,
      notes: 'Contract signed by both parties via OTP.',
      serverTimestamp,
      recordedAt: serverTimestamp,
    });
  }

  // Trigger backup SMS/WhatsApp notification for the counterparty
  const otherBuyer = user.role !== 'buyer' ? db.users.find((u) => u.id === bc.buyerUserId) : undefined;
  const otherFpo = user.role !== 'fpo' ? db.users.find((u) => u.role === 'fpo' && u.fpoId === bc.fpoId) : undefined;
  if (otherBuyer) {
    pushNotification(db, otherBuyer.id, 'contract_signed', { contract: bc.contractCode }, { relatedType: 'buyer_contract', relatedId: bc.id });
  }
  if (otherFpo) {
    pushNotification(db, otherFpo.id, 'contract_signed', { contract: bc.contractCode }, { relatedType: 'buyer_contract', relatedId: bc.id });
  }

  refreshDemandStatus(db, bc.demandId);
  const body = { buyerContract: bc, serverTimestamp };
  saveIdempotentResponse(db, req.auth!.userId, idemKey, 200, body, serverTimestamp);
  saveDb();
  res.json(body);
});

// ---------- Contract Change Requests ----------
app.post('/api/contracts/change-requests', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    contractType: z.enum(['buyer', 'farmer']),
    contractId: z.string().min(1),
    fieldName: z.string().min(2).max(50),
    proposedValue: z.string().min(1).max(160),
    reason: z.string().min(3).max(400),
    stagedVoiceNoteId: z.string().optional(),
    voiceNoteDataUrl: z.string().optional(),
    voiceNoteFileName: z.string().max(120).optional(),
    voiceNoteDurationSec: z.number().min(0).max(125).optional(),
    clientRequestId: z.string().max(140).optional(),
    deviceCreatedAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide the field, proposed value, and reason.' });
    return;
  }
  const db = getDb();
  const idemKey = extractIdempotencyKey(req);
  const cached = getIdempotentResponse(db, req.auth!.userId, idemKey);
  if (cached) {
    res.status(cached.status).json(cached.body);
    return;
  }
  const serverTimestamp = new Date().toISOString();
  const deviceCreatedAt = extractDeviceCreatedAt(req);
  const user = db.users.find((u) => u.id === req.auth!.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const oldVal = (() => {
    if (parsed.data.contractType === 'buyer') {
      const bc = db.buyerContracts.find((c) => c.id === parsed.data.contractId);
      return bc ? String((bc as unknown as Record<string, unknown>)[parsed.data.fieldName] ?? '') : '';
    }
    const fc = db.farmerContracts.find((c) => c.id === parsed.data.contractId);
    return fc ? String((fc as unknown as Record<string, unknown>)[parsed.data.fieldName] ?? '') : '';
  })();

  const cr = {
    id: nextId('cr'),
    contractType: parsed.data.contractType,
    contractId: parsed.data.contractId,
    requestedByUserId: user.id,
    requestedByName: user.fullName,
    requestedByNameHi: user.nameHi,
    requestedByNameTe: user.nameTe,
    requestedByRole: user.role,
    fieldName: parsed.data.fieldName,
    oldValue: oldVal || '—',
    proposedValue: parsed.data.proposedValue,
    reason: parsed.data.reason,
    status: 'pending' as const,
    deviceCreatedAt,
    serverTimestamp,
    createdAt: serverTimestamp,
  };
  db.changeRequests.unshift(cr);
  let voiceNote = null;
  if (parsed.data.stagedVoiceNoteId || parsed.data.voiceNoteDataUrl) {
    voiceNote = attachVoiceNoteToTarget(
      db,
      user,
      'change_request',
      cr.id,
      {
        stagedVoiceNoteId: parsed.data.stagedVoiceNoteId,
        voiceNoteDataUrl: parsed.data.voiceNoteDataUrl,
        voiceNoteFileName: parsed.data.voiceNoteFileName,
        voiceNoteDurationSec: parsed.data.voiceNoteDurationSec,
        clientRequestId: idemKey ? `vn-${idemKey}` : undefined,
      },
      nextId
    );
  }
  const body = {
    changeRequest: cr,
    voiceNote: voiceNote ? attachSignedVoiceUrls([voiceNote], user.id)[0] : undefined,
    serverTimestamp,
  };
  saveIdempotentResponse(db, user.id, idemKey, 201, body, serverTimestamp);
  saveDb();
  res.status(201).json(body);
});

app.post('/api/contracts/change-requests/:id/respond', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({ decision: z.enum(['accepted', 'rejected']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid decision' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const cr = db.changeRequests.find((c) => c.id === req.params.id);
  if (!cr || !user) {
    res.status(404).json({ error: 'Change request not found' });
    return;
  }
  cr.status = parsed.data.decision;
  if (parsed.data.decision === 'accepted') {
    if (cr.contractType === 'farmer') {
      const fc = db.farmerContracts.find((c) => c.id === cr.contractId);
      if (fc) {
        if (cr.fieldName === 'collectionDate') fc.collectionDate = cr.proposedValue;
        if (cr.fieldName === 'collectionTime') fc.collectionTime = cr.proposedValue;
        if (cr.fieldName === 'pricePerTonne' && Number(cr.proposedValue) > 0) fc.pricePerTonne = Number(cr.proposedValue);
        fc.version += 1;
        db.contractVersions.unshift({
          id: nextId('cv'),
          contractType: 'farmer',
          contractId: fc.id,
          version: fc.version,
          changedByUserId: user.id,
          changedByName: user.fullName,
          changedByNameHi: user.nameHi,
          changedByNameTe: user.nameTe,
          changeSummary: `Accepted change request: ${cr.fieldName} → ${cr.proposedValue}.`,
          snapshot: { [cr.fieldName]: cr.proposedValue },
          createdAt: new Date().toISOString(),
        });
      }
    } else {
      const bc = db.buyerContracts.find((c) => c.id === cr.contractId);
      if (bc) {
        if (cr.fieldName === 'deliveryDate') bc.deliveryDate = cr.proposedValue;
        if (cr.fieldName === 'buyerPricePerTonne' && Number(cr.proposedValue) > 0) bc.buyerPricePerTonne = Number(cr.proposedValue);
        bc.version += 1;
        db.contractVersions.unshift({
          id: nextId('cv'),
          contractType: 'buyer',
          contractId: bc.id,
          version: bc.version,
          changedByUserId: user.id,
          changedByName: user.fullName,
          changedByNameHi: user.nameHi,
          changedByNameTe: user.nameTe,
          changeSummary: `Accepted change request: ${cr.fieldName} → ${cr.proposedValue}.`,
          snapshot: { [cr.fieldName]: cr.proposedValue },
          createdAt: new Date().toISOString(),
        });
      }
    }
  }
  saveDb();
  res.json({ changeRequest: cr });
});

// ---------- Milestones & Logistics ----------
app.post('/api/milestones', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    buyerContractId: z.string().min(1),
    stage: z.enum([
      'contract_signed',
      'stock_ready',
      'harvest',
      'grading',
      'collected',
      'in_transit',
      'delivered',
    ]),
    notes: z.string().max(400).optional(),
    photoDataUrl: z.string().optional(),
    qualityGradeRecorded: z.string().max(40).optional(),
    stagedVoiceNoteId: z.string().optional(),
    voiceNoteDataUrl: z.string().optional(),
    voiceNoteFileName: z.string().max(120).optional(),
    voiceNoteDurationSec: z.number().min(0).max(125).optional(),
    clientRequestId: z.string().max(140).optional(),
    deviceCreatedAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid milestone update' });
    return;
  }
  const db = getDb();
  const idemKey = extractIdempotencyKey(req);
  const cached = getIdempotentResponse(db, req.auth!.userId, idemKey);
  if (cached) {
    res.status(cached.status).json(cached.body);
    return;
  }
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const bc = db.buyerContracts.find((c) => c.id === parsed.data.buyerContractId);
  if (!user || !bc) {
    res.status(404).json({ error: 'Contract not found' });
    return;
  }
  const isLinkedFarmer =
    user.role === 'farmer' &&
    db.farmerContracts.some((fc) => fc.buyerContractId === bc.id && fc.farmerId === user.farmerId);
  if (
    user.role !== 'admin' &&
    bc.buyerUserId !== user.id &&
    !(user.role === 'fpo' && user.fpoId === bc.fpoId) &&
    !isLinkedFarmer
  ) {
    res.status(403).json({ error: 'Not authorized to update milestones on this contract' });
    return;
  }
  let photoUrl: string | undefined;
  if (parsed.data.photoDataUrl) {
    const saved = saveUploadedImage(parsed.data.photoDataUrl);
    if (!saved) {
      res.status(400).json({ error: 'Photo must be a PNG, JPEG, or WebP under 4 MB.' });
      return;
    }
    photoUrl = saved;
  }
  const serverTimestamp = new Date().toISOString();
  const deviceCreatedAt = extractDeviceCreatedAt(req);
  const milestone = {
    id: nextId('ms'),
    buyerContractId: bc.id,
    stage: parsed.data.stage,
    updatedByUserId: user.id,
    updatedByName: user.fullName,
    updatedByNameHi: user.nameHi,
    updatedByNameTe: user.nameTe,
    updatedByRole: user.role,
    notes: parsed.data.notes || '',
    photoUrl,
    qualityGradeRecorded: parsed.data.qualityGradeRecorded,
    deviceCreatedAt,
    serverTimestamp,
    recordedAt: serverTimestamp,
  };
  db.milestones.push(milestone);
  let voiceNote = null;
  if (parsed.data.stagedVoiceNoteId || parsed.data.voiceNoteDataUrl) {
    voiceNote = attachVoiceNoteToTarget(
      db,
      user,
      'milestone',
      milestone.id,
      {
        stagedVoiceNoteId: parsed.data.stagedVoiceNoteId,
        voiceNoteDataUrl: parsed.data.voiceNoteDataUrl,
        voiceNoteFileName: parsed.data.voiceNoteFileName,
        voiceNoteDurationSec: parsed.data.voiceNoteDurationSec,
        clientRequestId: idemKey ? `vn-${idemKey}` : undefined,
      },
      nextId
    );
  }
  if (bc.status === 'accepted') bc.status = 'active';
  if (parsed.data.stage === 'collected' || parsed.data.stage === 'in_transit') {
    recalculateFpoTrust(db, bc.fpoId, {
      delta: 1,
      eventKey: 'on_time_dispatch',
      params: { contract: bc.contractCode },
    });
  }
  pushNotification(db, bc.buyerUserId, 'milestone_updated', {
    contract: bc.contractCode,
    stage: milestone.stage,
  }, { relatedType: 'milestone', relatedId: bc.id });
  const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bc.fpoId);
  if (fpoUser && fpoUser.id !== user.id) {
    pushNotification(db, fpoUser.id, 'milestone_updated', {
      contract: bc.contractCode,
      stage: milestone.stage,
    }, { relatedType: 'milestone', relatedId: bc.id });
  }
  const body = {
    milestone,
    voiceNote: voiceNote ? attachSignedVoiceUrls([voiceNote], user.id)[0] : undefined,
    serverTimestamp,
  };
  saveIdempotentResponse(db, user.id, idemKey, 201, body, serverTimestamp);
  saveDb();
  res.status(201).json(body);
});

app.post('/api/shipments', requireAuth, async (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'fpo') {
    res.status(403).json({ error: 'Only FPOs can record shipment and weighbridge details' });
    return;
  }
  const schema = z.object({
    buyerContractId: z.string().min(1),
    pickupDate: z.string().min(8),
    pickupTime: z.string().min(2),
    pickupLocation: z.string().min(2).max(160),
    vehicleNumber: z.string().min(4).max(30),
    driverName: z.string().min(2).max(80),
    grossWeightTonnes: z.number().positive(),
    tareWeightTonnes: z.number().min(0),
    netWeightTonnes: z.number().positive(),
    qualityGrade: z.string().min(2).max(40),
    moisturePercent: z.number().min(0).max(50),
    weighbridgeDataUrl: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Complete all shipment and weight fields' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const bc = db.buyerContracts.find((c) => c.id === parsed.data.buyerContractId && c.fpoId === user?.fpoId);
  if (!bc) {
    res.status(404).json({ error: 'Buyer contract not found' });
    return;
  }
  let weighbridgeSlipUrl: string | undefined;
  if (parsed.data.weighbridgeDataUrl) {
    const saved = saveUploadedImage(parsed.data.weighbridgeDataUrl);
    if (!saved) {
      res.status(400).json({ error: 'Weighbridge slip must be PNG, JPEG, or WebP under 4 MB.' });
      return;
    }
    weighbridgeSlipUrl = saved;
  }
  const locTr = await transliterateNameOrPlace(parsed.data.pickupLocation);
  const drvTr = await transliterateNameOrPlace(parsed.data.driverName);
  const existing = db.shipments.find((s) => s.buyerContractId === bc.id);
  const shipment = {
    id: existing?.id || nextId('ship'),
    buyerContractId: bc.id,
    pickupDate: parsed.data.pickupDate,
    pickupTime: parsed.data.pickupTime,
    pickupLocation: parsed.data.pickupLocation,
    pickupLocationHi: locTr.hi,
    pickupLocationTe: locTr.te,
    vehicleNumber: parsed.data.vehicleNumber,
    driverName: parsed.data.driverName,
    driverNameHi: drvTr.hi,
    driverNameTe: drvTr.te,
    grossWeightTonnes: parsed.data.grossWeightTonnes,
    tareWeightTonnes: parsed.data.tareWeightTonnes,
    netWeightTonnes: parsed.data.netWeightTonnes,
    weighbridgeSlipUrl: weighbridgeSlipUrl || existing?.weighbridgeSlipUrl,
    qualityGrade: parsed.data.qualityGrade,
    moisturePercent: parsed.data.moisturePercent,
    updatedAt: new Date().toISOString(),
  };
  if (existing) {
    Object.assign(existing, shipment);
  } else {
    db.shipments.push(shipment);
  }
  saveDb();
  res.status(201).json({ shipment });
});

// ---------- Simulated Escrow & Automatic Split ----------
app.post('/api/payments/:buyerContractId/fund', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'buyer') {
    res.status(403).json({ error: 'Only buyers can fund escrow' });
    return;
  }
  const db = getDb();
  const bc = db.buyerContracts.find(
    (c) => c.id === req.params.buyerContractId && c.buyerUserId === req.auth!.userId
  );
  if (!bc) {
    res.status(404).json({ error: 'Contract not found' });
    return;
  }
  let payment = db.payments.find((p) => p.buyerContractId === bc.id);
  const split = calculatePriceSplit(
    bc.quantityTonnes,
    bc.buyerPricePerTonne,
    bc.fpoMarginPercent,
    bc.platformFeePercent
  );
  if (!payment) {
    payment = {
      id: nextId('pay'),
      buyerContractId: bc.id,
      totalAmount: split.total,
      farmerShareTotal: split.farmerShare,
      fpoMarginTotal: split.fpoMargin,
      platformFeeTotal: split.platformFee,
      escrowStatus: 'funded',
      fundedAt: new Date().toISOString(),
      receiptRef: `FS-ESC-2026-${Math.floor(400 + Math.random() * 590)}`,
    };
    db.payments.push(payment);
  } else {
    payment.totalAmount = split.total;
    payment.farmerShareTotal = split.farmerShare;
    payment.fpoMarginTotal = split.fpoMargin;
    payment.platformFeeTotal = split.platformFee;
    payment.escrowStatus = 'funded';
    payment.fundedAt = new Date().toISOString();
  }
  db.paymentSplits = db.paymentSplits.filter((ps) => ps.paymentId !== payment!.id);
  const linkedFcs = db.farmerContracts.filter((fc) => fc.buyerContractId === bc.id && fc.status !== 'disputed');
  const totalFarmerQty = linkedFcs.reduce((sum, fc) => sum + fc.quantityTonnes, 0) || bc.quantityTonnes;
  for (const fc of linkedFcs) {
    const farmer = db.farmers.find((f) => f.id === fc.farmerId);
    const amount = Math.round((split.farmerShare * fc.quantityTonnes) / totalFarmerQty);
    db.paymentSplits.push({
      id: nextId('ps'),
      paymentId: payment.id,
      buyerContractId: bc.id,
      recipientType: 'farmer',
      recipientName: farmer?.fullName || 'Member Farmer',
      recipientNameHi: farmer?.nameHi,
      recipientNameTe: farmer?.nameTe,
      farmerId: fc.farmerId,
      amount,
      advancePaid: fc.advanceAmount,
      status: 'pending',
    });
  }
  const fpo = db.fpos.find((f) => f.id === bc.fpoId);
  db.paymentSplits.push({
    id: nextId('ps'),
    paymentId: payment.id,
    buyerContractId: bc.id,
    recipientType: 'fpo',
    recipientName: fpo?.name || 'FPO',
    recipientNameHi: fpo?.nameHi,
    recipientNameTe: fpo?.nameTe,
    fpoId: bc.fpoId,
    amount: split.fpoMargin,
    advancePaid: 0,
    status: 'pending',
  });
  db.paymentSplits.push({
    id: nextId('ps'),
    paymentId: payment.id,
    buyerContractId: bc.id,
    recipientType: 'platform',
    recipientName: 'Fasal Setu Platform Fee',
    recipientNameHi: 'फ़सल सेतु मंच शुल्क',
    recipientNameTe: 'ఫసల్ సేతు వేదిక రుసుము',
    amount: split.platformFee,
    advancePaid: 0,
    status: 'pending',
  });

  recalculateBuyerTrust(db, bc.buyerUserId, {
    delta: 2,
    eventKey: 'escrow_funded_on_time',
    params: { contract: bc.contractCode },
  });

  const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bc.fpoId);
  if (fpoUser) {
    pushNotification(db, fpoUser.id, 'escrow_funded', {
      contract: bc.contractCode,
      amount: payment.totalAmount,
    }, { relatedType: 'payment', relatedId: bc.id });
  }
  saveDb();
  res.json({ payment });
});

app.post('/api/payments/:buyerContractId/release', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'buyer') {
    res.status(403).json({ error: 'Only buyers can confirm delivery and release escrow' });
    return;
  }
  const schema = z.object({
    qualityScore: z.number().int().min(1).max(5).default(5),
    onTimeScore: z.number().int().min(1).max(5).default(5),
    comment: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quality rating' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const bc = db.buyerContracts.find(
    (c) => c.id === req.params.buyerContractId && c.buyerUserId === req.auth!.userId
  );
  const payment = db.payments.find((p) => p.buyerContractId === bc?.id);
  if (!bc || !payment || !user) {
    res.status(404).json({ error: 'Contract or escrow record not found' });
    return;
  }
  if (payment.escrowStatus !== 'funded') {
    res.status(400).json({ error: 'Fund escrow before releasing payment.' });
    return;
  }
  const now = new Date().toISOString();
  payment.escrowStatus = 'released';
  payment.releasedAt = now;
  bc.status = 'completed';

  for (const fc of db.farmerContracts.filter((c) => c.buyerContractId === bc.id)) {
    fc.status = 'completed';
    const farmer = db.farmers.find((f) => f.id === fc.farmerId);
    if (farmer) {
      farmer.completedContracts = (farmer.completedContracts || 0) + 1;
      recalculateFarmerTrust(db, farmer.id, {
        delta: 2,
        eventKey: 'full_qty_delivered',
        params: { contract: fc.contractCode },
      });
      if (farmer.userId) {
        pushNotification(db, farmer.userId, 'payment_released', { contract: fc.contractCode }, { relatedType: 'payment', relatedId: bc.id });
      }
    }
  }
  for (const ps of db.paymentSplits.filter((s) => s.paymentId === payment.id)) {
    ps.status = 'paid';
    ps.paidAt = now;
  }
  if (!db.milestones.some((m) => m.buyerContractId === bc.id && m.stage === 'delivered')) {
    db.milestones.push({
      id: nextId('ms'),
      buyerContractId: bc.id,
      stage: 'delivered',
      updatedByUserId: user.id,
      updatedByName: user.fullName,
      updatedByNameHi: user.nameHi,
      updatedByNameTe: user.nameTe,
      updatedByRole: user.role,
      notes: 'Delivery confirmed and quality approved. Escrow released to farmers and FPO.',
      qualityGradeRecorded: bc.grade,
      recordedAt: now,
    });
  }
  db.ratings.push({
    id: nextId('rat'),
    buyerContractId: bc.id,
    raterUserId: user.id,
    targetFpoId: bc.fpoId,
    qualityScore: parsed.data.qualityScore,
    onTimeScore: parsed.data.onTimeScore,
    paymentScore: 5,
    comment: parsed.data.comment || 'Delivery confirmed and escrow released.',
    createdAt: now,
  });

  const fpo = db.fpos.find((f) => f.id === bc.fpoId);
  if (fpo) fpo.completedContracts += 1;
  user.completedContracts = (user.completedContracts || 0) + 1;

  recalculateFpoTrust(db, bc.fpoId, {
    delta: parsed.data.qualityScore >= 4 ? 3 : -2,
    eventKey: 'contract_completed',
    params: { contract: bc.contractCode },
  });
  recalculateBuyerTrust(db, user.id, {
    delta: 2,
    eventKey: 'escrow_released_promptly',
    params: { contract: bc.contractCode },
  });

  const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bc.fpoId);
  if (fpoUser) pushNotification(db, fpoUser.id, 'payment_released', { contract: bc.contractCode }, { relatedType: 'payment', relatedId: bc.id });

  saveDb();
  res.json({ payment });
});

// ---------- Disputes & Private Evidence Storage (Signed URLs + Multi-Photo + Counter-Evidence) ----------
app.post('/api/disputes/evidence/stage', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    dataUrl: z.string().min(30),
    fileName: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid image payload' });
    return;
  }
  const saved = savePrivateEvidenceDataUrl(parsed.data.dataUrl, parsed.data.fileName);
  if (!saved) {
    res.status(400).json({ error: 'Evidence photo must be JPEG, PNG, or WebP under 3 MB after compression.' });
    return;
  }
  const db = getDb();
  ensureEvidenceArrays(db);
  const staged = {
    id: nextId('stg'),
    uploadedByUserId: req.auth!.userId,
    filePath: saved.filePath,
    fileName: saved.fileName,
    fileType: saved.fileType,
    fileSize: saved.fileSize,
    createdAt: new Date().toISOString(),
  };
  db.stagedEvidenceUploads.push(staged);
  saveDb();
  res.status(201).json({ staged });
});

// Serves private dispute evidence files strictly via short-lived HMAC signed URLs bound to authorized viewer
app.get('/api/disputes/evidence/:evidenceId/file', (req, res) => {
  const evidenceId = String(req.params.evidenceId || '');
  const uid = String(req.query.uid || '');
  const exp = String(req.query.exp || '');
  const sig = String(req.query.sig || '');
  const download = req.query.download === '1';

  if (!verifySignedEvidenceToken(evidenceId, uid, exp, sig)) {
    res.status(403).json({ error: 'Signed link invalid or expired' });
    return;
  }
  const db = getDb();
  ensureEvidenceArrays(db);
  const ev = db.disputeEvidence.find((x) => x.id === evidenceId);
  if (!ev) {
    res.status(404).json({ error: 'Evidence not found' });
    return;
  }
  const user = db.users.find((u) => u.id === uid);
  const dispute = db.disputes.find((d) => d.id === ev.disputeId);
  if (!user || !dispute || !canUserAccessDispute(db, user, dispute)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const diskPath = resolveEvidenceDiskPath(ev.filePath);
  if (!diskPath) {
    res.status(404).json({ error: 'Evidence file missing' });
    return;
  }
  res.setHeader('Content-Type', ev.fileType || 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=300');
  if (download) {
    res.setHeader('Content-Disposition', `attachment; filename="${ev.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
  }
  res.sendFile(diskPath);
});

app.get('/api/disputes/:id/evidence', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  ensureEvidenceArrays(db);
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const dispute = db.disputes.find((d) => d.id === req.params.id);
  if (!user || !dispute) {
    res.status(404).json({ error: 'Dispute not found' });
    return;
  }
  if (!canUserAccessDispute(db, user, dispute)) {
    res.status(403).json({ error: 'Not authorized to view this dispute evidence' });
    return;
  }
  const list = db.disputeEvidence
    .filter((ev) => ev.disputeId === dispute.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  res.json({ evidence: attachSignedUrls(list, user.id) });
});

app.post('/api/disputes/:id/evidence', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    stagedUploadIds: z.array(z.string().min(1)).max(5).optional(),
    files: z
      .array(
        z.object({
          dataUrl: z.string().min(30),
          fileName: z.string().max(120).optional(),
        })
      )
      .max(5)
      .optional(),
    dataUrl: z.string().min(30).optional(),
    fileName: z.string().max(120).optional(),
    caption: z.string().max(240).optional(),
    clientRequestId: z.string().max(140).optional(),
    deviceCreatedAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide 1 to 5 valid photos.' });
    return;
  }
  const db = getDb();
  ensureEvidenceArrays(db);
  const idemKey = extractIdempotencyKey(req);
  const cached = getIdempotentResponse(db, req.auth!.userId, idemKey);
  if (cached) {
    res.status(cached.status).json(cached.body);
    return;
  }
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const dispute = db.disputes.find((d) => d.id === req.params.id);
  if (!user || !dispute) {
    res.status(404).json({ error: 'Dispute not found' });
    return;
  }
  if (!canUserUploadEvidence(db, user, dispute)) {
    res.status(403).json({ error: 'Not authorized to add evidence to this dispute' });
    return;
  }
  const bc = db.buyerContracts.find((c) => c.id === dispute.buyerContractId);
  const existingCount = db.disputeEvidence.filter((e) => e.disputeId === dispute.id).length;
  const added: typeof db.disputeEvidence = [];
  const now = new Date().toISOString();

  for (const stgId of parsed.data.stagedUploadIds || []) {
    if (existingCount + added.length >= 10) break;
    const idx = db.stagedEvidenceUploads.findIndex(
      (s) => s.id === stgId && s.uploadedByUserId === user.id
    );
    if (idx === -1) continue;
    const stg = db.stagedEvidenceUploads[idx];
    db.stagedEvidenceUploads.splice(idx, 1);
    added.push({
      id: nextId('ev'),
      disputeId: dispute.id,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedByNameHi: user.nameHi,
      uploadedByNameTe: user.nameTe,
      uploadedByRole: user.role,
      filePath: stg.filePath,
      fileName: stg.fileName,
      fileType: stg.fileType,
      fileSize: stg.fileSize,
      caption: parsed.data.caption || '',
      createdAt: now,
    });
  }

  const incomingFiles = [
    ...(parsed.data.files || []),
    ...(parsed.data.dataUrl ? [{ dataUrl: parsed.data.dataUrl, fileName: parsed.data.fileName }] : []),
  ];
  for (const f of incomingFiles) {
    if (existingCount + added.length >= 10) break;
    const saved = savePrivateEvidenceDataUrl(f.dataUrl, f.fileName);
    if (!saved) {
      res.status(400).json({ error: 'One or more evidence photos were invalid or over 3 MB.' });
      return;
    }
    added.push({
      id: nextId('ev'),
      disputeId: dispute.id,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedByNameHi: user.nameHi,
      uploadedByNameTe: user.nameTe,
      uploadedByRole: user.role,
      filePath: saved.filePath,
      fileName: saved.fileName,
      fileType: saved.fileType,
      fileSize: saved.fileSize,
      caption: parsed.data.caption || '',
      createdAt: now,
    });
  }

  if (added.length === 0) {
    res.status(400).json({ error: 'No valid photos were attached.' });
    return;
  }

  db.disputeEvidence.push(...added);
  if (!dispute.evidenceUrl && added[0]) {
    dispute.evidenceUrl = createSignedEvidenceUrl(added[0].id, user.id);
  }

  // Notify the other party (in-app + simulated SMS in receiver's preferred language)
  if (bc) {
    const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bc.fpoId);
    const buyerUser = db.users.find((u) => u.id === bc.buyerUserId);
    const notifyParams = {
      contract: bc.contractCode,
      count: added.length,
      party: user.fullName,
      partyHi: user.nameHi,
      partyTe: user.nameTe,
    };
    if (user.id !== bc.buyerUserId) {
      notifyNegotiationParty(db, buyerUser, 'evidence_added', notifyParams, {
        relatedType: 'dispute',
        relatedId: dispute.id,
      });
    }
    if (fpoUser && fpoUser.id !== user.id) {
      notifyNegotiationParty(db, fpoUser, 'evidence_added', notifyParams, {
        relatedType: 'dispute',
        relatedId: dispute.id,
      });
    }
    const targetIds = [bc.buyerUserId, fpoUser?.id || ''].filter(Boolean);
    emitToUsers(targetIds, 'dispute:updated', { disputeId: dispute.id, addedCount: added.length });
  }

  const body = { evidence: attachSignedUrls(added, user.id), serverTimestamp: now };
  saveIdempotentResponse(db, user.id, idemKey, 201, body, now);
  saveDb();
  res.status(201).json(body);
});

app.post('/api/disputes', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    buyerContractId: z.string().min(1),
    category: z.string().min(2).max(50),
    description: z.string().min(5).max(800),
    stagedUploadIds: z.array(z.string().min(1)).max(5).optional(),
    evidenceDataUrl: z.string().optional(),
    evidenceFiles: z
      .array(z.object({ dataUrl: z.string().min(30), fileName: z.string().max(120).optional() }))
      .max(5)
      .optional(),
    stagedVoiceNoteId: z.string().optional(),
    voiceNoteDataUrl: z.string().optional(),
    voiceNoteFileName: z.string().max(120).optional(),
    voiceNoteDurationSec: z.number().min(0).max(125).optional(),
    clientRequestId: z.string().max(140).optional(),
    deviceCreatedAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Describe the issue clearly (at least 5 characters).' });
    return;
  }
  const db = getDb();
  ensureEvidenceArrays(db);
  ensureVoiceArrays(db);
  const idemKey = extractIdempotencyKey(req);
  const cached = getIdempotentResponse(db, req.auth!.userId, idemKey);
  if (cached) {
    res.status(cached.status).json(cached.body);
    return;
  }
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const bc = db.buyerContracts.find((c) => c.id === parsed.data.buyerContractId);
  if (!user || !bc) {
    res.status(404).json({ error: 'Contract not found' });
    return;
  }
  // Ownership check: only contract buyer, FPO, linked farmer, or admin can raise dispute
  const farmerLinked =
    user.role === 'farmer' &&
    db.farmerContracts.some((fc) => fc.buyerContractId === bc.id && fc.farmerId === user.farmerId);
  if (
    user.role !== 'admin' &&
    bc.buyerUserId !== user.id &&
    !(user.role === 'fpo' && user.fpoId === bc.fpoId) &&
    !farmerLinked
  ) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const disputeId = nextId('disp');
  const now = new Date().toISOString();
  const deviceCreatedAt = extractDeviceCreatedAt(req);
  const createdEvidence: typeof db.disputeEvidence = [];

  for (const stgId of parsed.data.stagedUploadIds || []) {
    const idx = db.stagedEvidenceUploads.findIndex(
      (s) => s.id === stgId && s.uploadedByUserId === user.id
    );
    if (idx === -1) {
      res.status(400).json({ error: 'Uploaded photo expired or missing. Please re-upload and try again.' });
      return;
    }
    const stg = db.stagedEvidenceUploads[idx];
    db.stagedEvidenceUploads.splice(idx, 1);
    createdEvidence.push({
      id: nextId('ev'),
      disputeId,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedByNameHi: user.nameHi,
      uploadedByNameTe: user.nameTe,
      uploadedByRole: user.role,
      filePath: stg.filePath,
      fileName: stg.fileName,
      fileType: stg.fileType,
      fileSize: stg.fileSize,
      createdAt: now,
    });
  }

  // Backward-compatible direct upload / offline queue delivery
  const directList = [
    ...(parsed.data.evidenceFiles || []),
    ...(parsed.data.evidenceDataUrl ? [{ dataUrl: parsed.data.evidenceDataUrl, fileName: 'evidence.jpg' }] : []),
  ].slice(0, 5);
  for (const df of directList) {
    const saved = savePrivateEvidenceDataUrl(df.dataUrl, df.fileName);
    if (!saved) {
      res.status(400).json({ error: 'Evidence must be PNG, JPEG, or WebP under 3 MB.' });
      return;
    }
    createdEvidence.push({
      id: nextId('ev'),
      disputeId,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedByNameHi: user.nameHi,
      uploadedByNameTe: user.nameTe,
      uploadedByRole: user.role,
      filePath: saved.filePath,
      fileName: saved.fileName,
      fileType: saved.fileType,
      fileSize: saved.fileSize,
      createdAt: now,
    });
  }

  const dispute = {
    id: disputeId,
    buyerContractId: bc.id,
    raisedByUserId: user.id,
    raisedByName: user.fullName,
    raisedByNameHi: user.nameHi,
    raisedByNameTe: user.nameTe,
    raisedByRole: user.role,
    category: parsed.data.category,
    description: parsed.data.description,
    evidenceUrl: createdEvidence[0]?.filePath,
    status: 'open' as const,
    deviceCreatedAt,
    serverTimestamp: now,
    createdAt: now,
  };
  db.disputes.unshift(dispute);
  db.disputeEvidence.push(...createdEvidence);
  bc.status = 'disputed';

  let voiceNote = null;
  if (parsed.data.stagedVoiceNoteId || parsed.data.voiceNoteDataUrl) {
    voiceNote = attachVoiceNoteToTarget(
      db,
      user,
      'dispute',
      dispute.id,
      {
        stagedVoiceNoteId: parsed.data.stagedVoiceNoteId,
        voiceNoteDataUrl: parsed.data.voiceNoteDataUrl,
        voiceNoteFileName: parsed.data.voiceNoteFileName,
        voiceNoteDurationSec: parsed.data.voiceNoteDurationSec,
        clientRequestId: idemKey ? `vn-${idemKey}` : undefined,
      },
      nextId
    );
  }

  pushNotification(
    db,
    bc.buyerUserId,
    'dispute_raised',
    { contract: bc.contractCode },
    { relatedType: 'dispute', relatedId: dispute.id }
  );
  const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bc.fpoId);
  if (fpoUser) {
    pushNotification(
      db,
      fpoUser.id,
      'dispute_raised',
      { contract: bc.contractCode },
      { relatedType: 'dispute', relatedId: dispute.id }
    );
  }
  emitToUsers([bc.buyerUserId, fpoUser?.id || ''].filter(Boolean), 'dispute:updated', {
    disputeId: dispute.id,
    evidenceCount: createdEvidence.length,
  });

  const body = {
    dispute,
    evidence: attachSignedUrls(createdEvidence, user.id),
    voiceNote: voiceNote ? attachSignedVoiceUrls([voiceNote], user.id)[0] : undefined,
    serverTimestamp: now,
  };
  saveIdempotentResponse(db, user.id, idemKey, 201, body, now);
  saveDb();
  res.status(201).json(body);
});

// ---------- Private Voice Notes (Browser MediaRecorder, Signed URLs + Range streaming) ----------
app.post('/api/voice-notes/stage', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    dataUrl: z.string().min(30),
    fileName: z.string().max(120).optional(),
    durationSec: z.number().min(0).max(125).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid audio payload' });
    return;
  }
  const saved = savePrivateVoiceDataUrl(parsed.data.dataUrl, parsed.data.fileName);
  if (!saved) {
    res.status(400).json({ error: 'Voice note must be WebM, OGG, MP4/M4A, AAC, MP3, or WAV under 2.5 MB.' });
    return;
  }
  const db = getDb();
  ensureVoiceArrays(db);
  const staged = {
    id: nextId('vns'),
    uploadedByUserId: req.auth!.userId,
    filePath: saved.filePath,
    fileName: saved.fileName,
    fileType: saved.fileType,
    fileSize: saved.fileSize,
    durationSec: Number((parsed.data.durationSec || 0).toFixed(1)),
    createdAt: new Date().toISOString(),
  };
  db.stagedVoiceNotes.push(staged);
  saveDb();
  res.status(201).json({ staged });
});

app.post('/api/voice-notes', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    targetType: z.enum(['dispute', 'supply_entry', 'change_request', 'negotiation_offer', 'milestone']),
    targetId: z.string().min(1),
    stagedVoiceNoteId: z.string().optional(),
    dataUrl: z.string().optional(),
    fileName: z.string().max(120).optional(),
    durationSec: z.number().min(0).max(125).optional(),
    clientRequestId: z.string().max(140).optional(),
    deviceCreatedAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid voice note request' });
    return;
  }
  const db = getDb();
  ensureVoiceArrays(db);
  const idemKey = extractIdempotencyKey(req);
  const cached = getIdempotentResponse(db, req.auth!.userId, idemKey);
  if (cached) {
    res.status(cached.status).json(cached.body);
    return;
  }
  const user = db.users.find((u) => u.id === req.auth!.userId);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (!canUserAccessVoiceTarget(db, user, parsed.data.targetType, parsed.data.targetId)) {
    res.status(403).json({ error: 'Not authorized to attach a voice note to this record' });
    return;
  }
  const note = attachVoiceNoteToTarget(
    db,
    user,
    parsed.data.targetType,
    parsed.data.targetId,
    {
      stagedVoiceNoteId: parsed.data.stagedVoiceNoteId,
      voiceNoteDataUrl: parsed.data.dataUrl,
      voiceNoteFileName: parsed.data.fileName,
      voiceNoteDurationSec: parsed.data.durationSec,
      clientRequestId: idemKey || parsed.data.clientRequestId,
    },
    nextId
  );
  if (!note) {
    res.status(400).json({ error: 'Audio file invalid or over 2.5 MB.' });
    return;
  }
  const serverTimestamp = new Date().toISOString();
  const body = { voiceNote: attachSignedVoiceUrls([note], user.id)[0], serverTimestamp };
  saveIdempotentResponse(db, user.id, idemKey, 201, body, serverTimestamp);
  saveDb();
  emitToUsers(
    db.users.filter((u) => canUserAccessVoiceNote(db, u, note)).map((u) => u.id),
    'voice_note:updated',
    { targetType: note.targetType, targetId: note.targetId, voiceNoteId: note.id }
  );
  res.status(201).json(body);
});

app.get('/api/voice-notes/target/:targetType/:targetId', requireAuth, (req: AuthedRequest, res) => {
  const targetType = String(req.params.targetType);
  const validTypes = ['dispute', 'supply_entry', 'change_request', 'negotiation_offer', 'milestone'];
  if (!validTypes.includes(targetType)) {
    res.status(400).json({ error: 'Invalid voice note target type' });
    return;
  }
  const db = getDb();
  ensureVoiceArrays(db);
  const user = db.users.find((u) => u.id === req.auth!.userId);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (
    !canUserAccessVoiceTarget(
      db,
      user,
      targetType as 'dispute' | 'supply_entry' | 'change_request' | 'negotiation_offer' | 'milestone',
      req.params.targetId
    )
  ) {
    res.status(403).json({ error: 'Not authorized to access voice notes for this record' });
    return;
  }
  const list = db.voiceNotes
    .filter((vn) => vn.targetType === targetType && vn.targetId === req.params.targetId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  res.json({ voiceNotes: attachSignedVoiceUrls(list, user.id) });
});

app.get('/api/voice-notes/:id/file', (req, res) => {
  const voiceNoteId = String(req.params.id || '');
  const uid = String(req.query.uid || '');
  const exp = String(req.query.exp || '');
  const sig = String(req.query.sig || '');

  if (!verifySignedVoiceToken(voiceNoteId, uid, exp, sig)) {
    res.status(403).json({ error: 'Signed link invalid or expired' });
    return;
  }
  const db = getDb();
  ensureVoiceArrays(db);
  const note = db.voiceNotes.find((vn) => vn.id === voiceNoteId);
  if (!note) {
    res.status(404).json({ error: 'Voice note not found' });
    return;
  }
  const user = db.users.find((u) => u.id === uid);
  if (!user || !canUserAccessVoiceNote(db, user, note)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const diskPath = resolveVoiceDiskPath(note.filePath);
  if (!diskPath) {
    res.status(404).json({ error: 'Audio file missing' });
    return;
  }

  const stat = fs.statSync(diskPath);
  const fileSize = stat.size;
  const contentType = note.fileType || 'audio/webm';
  const range = req.headers.range;

  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=300');

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(fileSize - 1, parseInt(match[2], 10)) : fileSize - 1;
      if (start >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(diskPath, { start, end }).pipe(res);
      return;
    }
  }

  res.setHeader('Content-Length', String(fileSize));
  fs.createReadStream(diskPath).pipe(res);
});

app.patch('/api/disputes/:id', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'fpo' && req.auth!.role !== 'admin' && req.auth!.role !== 'buyer') {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const schema = z.object({
    status: z.enum(['open', 'in_review', 'resolved']),
    resolutionNote: z.string().max(400).optional(),
    resolvedAgainstEntityId: z.string().optional(),
    resolvedAgainstType: z.enum(['fpo', 'buyer', 'farmer']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status update' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const dispute = db.disputes.find((d) => d.id === req.params.id);
  if (!user || !dispute) {
    res.status(404).json({ error: 'Dispute not found' });
    return;
  }
  if (!canUserAccessDispute(db, user, dispute)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  dispute.status = parsed.data.status;
  if (parsed.data.resolutionNote) dispute.resolutionNote = parsed.data.resolutionNote;
  if (parsed.data.resolvedAgainstEntityId && parsed.data.resolvedAgainstType) {
    dispute.resolvedAgainstEntityId = parsed.data.resolvedAgainstEntityId;
    dispute.resolvedAgainstType = parsed.data.resolvedAgainstType;
  }
  const bc = db.buyerContracts.find((c) => c.id === dispute.buyerContractId);
  if (parsed.data.status === 'resolved') {
    if (bc && bc.status === 'disputed') bc.status = 'active';
    // Only penalize trust score when resolved AGAINST a specific party
    if (dispute.resolvedAgainstEntityId && dispute.resolvedAgainstType === 'fpo') {
      recalculateFpoTrust(db, dispute.resolvedAgainstEntityId, {
        delta: -5,
        eventKey: 'dispute_resolved_against',
        params: { contract: bc?.contractCode || '' },
      });
    } else if (dispute.resolvedAgainstEntityId && dispute.resolvedAgainstType === 'buyer') {
      recalculateBuyerTrust(db, dispute.resolvedAgainstEntityId, {
        delta: -5,
        eventKey: 'dispute_resolved_against',
        params: { contract: bc?.contractCode || '' },
      });
    } else if (dispute.resolvedAgainstEntityId && dispute.resolvedAgainstType === 'farmer') {
      recalculateFarmerTrust(db, dispute.resolvedAgainstEntityId, {
        delta: -5,
        eventKey: 'dispute_resolved_against',
        params: { contract: bc?.contractCode || '' },
      });
    }
    if (bc) {
      pushNotification(db, bc.buyerUserId, 'dispute_resolved', { contract: bc.contractCode }, { relatedType: 'dispute', relatedId: dispute.id });
      const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bc.fpoId);
      if (fpoUser) pushNotification(db, fpoUser.id, 'dispute_resolved', { contract: bc.contractCode }, { relatedType: 'dispute', relatedId: dispute.id });
    }
  }
  saveDb();
  res.json({ dispute });
});

// ---------- Notification Center (All/Unread, Detail, Mark Read, Deep-Link Availability) ----------
function isRelatedAvailableForUser(
  db: DatabaseState,
  user: User,
  relatedType?: string,
  relatedId?: string
): boolean {
  if (!relatedType || !relatedId) return false;
  if (user.role === 'admin') return true;
  switch (relatedType) {
    case 'demand':
      return db.demands.some((d) => d.id === relatedId);
    case 'negotiation':
    case 'bid': {
      const bid = db.bids.find((b) => b.id === relatedId);
      if (!bid) return false;
      const d = db.demands.find((x) => x.id === bid.demandId);
      return Boolean(
        d && (d.buyerUserId === user.id || (user.role === 'fpo' && user.fpoId === bid.fpoId))
      );
    }
    case 'buyer_contract':
    case 'milestone':
    case 'payment': {
      const bc = db.buyerContracts.find((c) => c.id === relatedId);
      if (!bc) return false;
      if (bc.buyerUserId === user.id || (user.role === 'fpo' && user.fpoId === bc.fpoId)) return true;
      return (
        user.role === 'farmer' &&
        db.farmerContracts.some((fc) => fc.buyerContractId === bc.id && fc.farmerId === user.farmerId)
      );
    }
    case 'farmer_contract': {
      const fc = db.farmerContracts.find((c) => c.id === relatedId);
      if (!fc) return false;
      return fc.farmerId === user.farmerId || (user.role === 'fpo' && user.fpoId === fc.fpoId);
    }
    case 'dispute': {
      const disp = db.disputes.find((d) => d.id === relatedId);
      return Boolean(disp && canUserAccessDispute(db, user, disp));
    }
    default:
      return false;
  }
}

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const filter = req.query.filter === 'unread' ? 'unread' : 'all';
  const items = db.notifications
    .filter((n) => n.userId === req.auth!.userId && (filter === 'all' || !n.read))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ notifications: items });
});

app.get('/api/notifications/:id', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.userId);
  const notif = db.notifications.find(
    (n) => n.id === req.params.id && n.userId === req.auth!.userId
  );
  if (!user || !notif) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }
  const relatedAvailable = isRelatedAvailableForUser(db, user, notif.relatedType, notif.relatedId);
  res.json({ notification: notif, relatedAvailable });
});

app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const notif = db.notifications.find(
    (n) => n.id === req.params.id && n.userId === req.auth!.userId
  );
  if (!notif) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }
  notif.read = true;
  saveDb();
  res.json({ notification: notif });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  for (const n of db.notifications) {
    if (n.userId === req.auth!.userId) n.read = true;
  }
  saveDb();
  res.json({ ok: true });
});

// ---------- Admin Verification ----------
app.patch('/api/admin/users/:id/verify', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  user.verified = !user.verified;
  saveDb();
  res.json({ user: toPublicUser(user) });
});

app.patch('/api/admin/fpos/:id/verify', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  const db = getDb();
  const fpo = db.fpos.find((f) => f.id === req.params.id);
  if (!fpo) {
    res.status(404).json({ error: 'FPO not found' });
    return;
  }
  fpo.verified = !fpo.verified;
  saveDb();
  res.json({ fpo });
});

app.post('/api/admin/reset-demo', requireAuth, (req: AuthedRequest, res) => {
  if (req.auth!.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  resetDb();
  res.json({ ok: true });
});

// ---------- Vite Dev / Static Prod Server ----------
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Keep live SSE streams healthy and sweep expired offers once per minute
  setInterval(() => {
    sendHeartbeat();
  }, 20_000).unref();

  setInterval(() => {
    try {
      const db = getDb();
      if (sweepExpiredOffers(db)) saveDb();
    } catch {
      // non-fatal background sweep
    }
  }, 60_000).unref();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fasal Setu server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
