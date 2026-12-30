import crypto from 'crypto';
import { TRUST_WEIGHTS } from '../src/shared/matchingConfig.ts';
import type {
  DatabaseState,
  TrustBreakdownItem,
  TrustEntityType,
  TrustScoreRecord,
} from '../src/shared/types.ts';

function clampScore(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

function makeEventId(): string {
  return `te-${crypto.randomBytes(4).toString('hex')}`;
}

export function upsertTrustScore(
  db: DatabaseState,
  entityId: string,
  entityType: TrustEntityType,
  completedContracts: number,
  breakdown: TrustBreakdownItem[],
  event?: { delta: number; eventKey: string; params: Record<string, string | number> }
): TrustScoreRecord {
  const score = clampScore(
    breakdown.reduce((sum, item) => sum + item.score * item.weight, 0)
  );
  const now = new Date().toISOString();
  let rec = db.trustScores.find((r) => r.entityId === entityId && r.entityType === entityType);
  if (rec) {
    rec.score = score;
    rec.completedContracts = completedContracts;
    rec.breakdown = breakdown;
    rec.updatedAt = now;
  } else {
    rec = { entityId, entityType, score, completedContracts, breakdown, updatedAt: now };
    db.trustScores.push(rec);
  }

  // Sync summary fields on the entity
  if (entityType === 'fpo') {
    const fpo = db.fpos.find((f) => f.id === entityId);
    if (fpo) {
      fpo.trustScore = score;
      fpo.completedContracts = completedContracts;
    }
  } else if (entityType === 'buyer') {
    const user = db.users.find((u) => u.id === entityId);
    if (user) {
      user.trustScore = score;
      user.completedContracts = completedContracts;
    }
  } else if (entityType === 'farmer') {
    const farmer = db.farmers.find((f) => f.id === entityId);
    if (farmer) {
      farmer.trustScore = score;
      farmer.completedContracts = completedContracts;
      if (farmer.userId) {
        const u = db.users.find((user) => user.id === farmer.userId);
        if (u) {
          u.trustScore = score;
          u.completedContracts = completedContracts;
        }
      }
    }
  }

  if (event) {
    db.trustScoreEvents.unshift({
      id: makeEventId(),
      entityId,
      entityType,
      delta: event.delta,
      eventKey: event.eventKey,
      params: event.params,
      createdAt: now,
    });
    if (db.trustScoreEvents.length > 300) {
      db.trustScoreEvents = db.trustScoreEvents.slice(0, 300);
    }
  }

  return rec;
}

export function recalculateFpoTrust(
  db: DatabaseState,
  fpoId: string,
  event?: { delta: number; eventKey: string; params: Record<string, string | number> }
): TrustScoreRecord | null {
  const fpo = db.fpos.find((f) => f.id === fpoId);
  if (!fpo) return null;

  const existing = db.trustScores.find((r) => r.entityId === fpoId && r.entityType === 'fpo');
  const prevOnTime = existing?.breakdown.find((b) => b.key === 'onTimeDelivery')?.score ?? fpo.onTimeDeliveryRate;
  const prevQuality = existing?.breakdown.find((b) => b.key === 'qualityMatch')?.score ?? Math.round((fpo.avgQualityRating / 5) * 100);
  const prevQty = existing?.breakdown.find((b) => b.key === 'quantityFulfilled')?.score ?? 94;

  const ratings = db.ratings.filter((r) => r.targetFpoId === fpoId);
  const onTimeScore = ratings.length
    ? clampScore((prevOnTime * 0.5 + (ratings.reduce((s, r) => s + r.onTimeScore, 0) / ratings.length) * 20 * 0.5))
    : clampScore(prevOnTime);
  const qualityScore = ratings.length
    ? clampScore((prevQuality * 0.5 + (ratings.reduce((s, r) => s + r.qualityScore, 0) / ratings.length) * 20 * 0.5))
    : clampScore(prevQuality);

  const disputesAgainst = db.disputes.filter(
    (d) => d.status === 'resolved' && d.resolvedAgainstEntityId === fpoId && d.resolvedAgainstType === 'fpo'
  ).length;
  const disputeRecord = clampScore(100 - disputesAgainst * 20);

  const breakdown: TrustBreakdownItem[] = [
    { key: 'onTimeDelivery', weight: TRUST_WEIGHTS.fpo.onTimeDelivery, score: onTimeScore },
    { key: 'qualityMatch', weight: TRUST_WEIGHTS.fpo.qualityMatch, score: qualityScore },
    { key: 'quantityFulfilled', weight: TRUST_WEIGHTS.fpo.quantityFulfilled, score: clampScore(prevQty) },
    { key: 'disputeRecord', weight: TRUST_WEIGHTS.fpo.disputeRecord, score: disputeRecord },
  ];

  fpo.onTimeDeliveryRate = onTimeScore;
  fpo.avgQualityRating = Number((qualityScore / 20).toFixed(1));
  return upsertTrustScore(db, fpoId, 'fpo', fpo.completedContracts, breakdown, event);
}

export function recalculateBuyerTrust(
  db: DatabaseState,
  buyerUserId: string,
  event?: { delta: number; eventKey: string; params: Record<string, string | number> }
): TrustScoreRecord | null {
  const buyer = db.users.find((u) => u.id === buyerUserId && u.role === 'buyer');
  if (!buyer) return null;

  const existing = db.trustScores.find((r) => r.entityId === buyerUserId && r.entityType === 'buyer');
  const prevPayment = existing?.breakdown.find((b) => b.key === 'onTimePayment')?.score ?? 92;
  const prevFairness = existing?.breakdown.find((b) => b.key === 'fairQualityAcceptance')?.score ?? 88;
  const prevCompletion = existing?.breakdown.find((b) => b.key === 'contractCompletion')?.score ?? 90;

  const disputesAgainst = db.disputes.filter(
    (d) => d.status === 'resolved' && d.resolvedAgainstEntityId === buyerUserId && d.resolvedAgainstType === 'buyer'
  ).length;
  const disputeRecord = clampScore(100 - disputesAgainst * 22);

  const breakdown: TrustBreakdownItem[] = [
    { key: 'onTimePayment', weight: TRUST_WEIGHTS.buyer.onTimePayment, score: clampScore(prevPayment + (event?.eventKey === 'escrow_released_promptly' ? 2 : 0)) },
    { key: 'fairQualityAcceptance', weight: TRUST_WEIGHTS.buyer.fairQualityAcceptance, score: clampScore(prevFairness) },
    { key: 'disputeRecord', weight: TRUST_WEIGHTS.buyer.disputeRecord, score: disputeRecord },
    { key: 'contractCompletion', weight: TRUST_WEIGHTS.buyer.contractCompletion, score: clampScore(prevCompletion) },
  ];

  return upsertTrustScore(db, buyerUserId, 'buyer', buyer.completedContracts, breakdown, event);
}

export function recalculateFarmerTrust(
  db: DatabaseState,
  farmerId: string,
  event?: { delta: number; eventKey: string; params: Record<string, string | number> }
): TrustScoreRecord | null {
  const farmer = db.farmers.find((f) => f.id === farmerId);
  if (!farmer) return null;

  const existing = db.trustScores.find((r) => r.entityId === farmerId && r.entityType === 'farmer');
  const prevQty = existing?.breakdown.find((b) => b.key === 'quantityDelivered')?.score ?? 90;
  const prevQuality = existing?.breakdown.find((b) => b.key === 'qualityMatch')?.score ?? 88;
  const prevReady = existing?.breakdown.find((b) => b.key === 'onTimeReadiness')?.score ?? 85;
  const prevNoSide = existing?.breakdown.find((b) => b.key === 'noSideSelling')?.score ?? 100;

  const disputesAgainst = db.disputes.filter(
    (d) => d.status === 'resolved' && d.resolvedAgainstEntityId === farmerId && d.resolvedAgainstType === 'farmer'
  ).length;

  const breakdown: TrustBreakdownItem[] = [
    { key: 'quantityDelivered', weight: TRUST_WEIGHTS.farmer.quantityDelivered, score: clampScore(prevQty) },
    { key: 'qualityMatch', weight: TRUST_WEIGHTS.farmer.qualityMatch, score: clampScore(prevQuality) },
    { key: 'onTimeReadiness', weight: TRUST_WEIGHTS.farmer.onTimeReadiness, score: clampScore(prevReady) },
    { key: 'noSideSelling', weight: TRUST_WEIGHTS.farmer.noSideSelling, score: clampScore(prevNoSide - disputesAgainst * 25) },
  ];

  return upsertTrustScore(db, farmerId, 'farmer', farmer.completedContracts, breakdown, event);
}
