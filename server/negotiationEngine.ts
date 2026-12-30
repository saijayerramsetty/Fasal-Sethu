import { calculatePriceSplit, formatDate, formatINR } from '../src/shared/constants.ts';
import {
  DEFAULT_MIN_FPO_MARGIN_PERCENT,
  NEGOTIATION_EXPIRY_WARNING_HOURS,
  NEGOTIATION_MAX_ROUNDS,
  NEGOTIATION_OFFER_EXPIRY_HOURS,
} from '../src/shared/matchingConfig.ts';
import type {
  AppNotification,
  Bid,
  DatabaseState,
  Demand,
  LangCode,
  Negotiation,
  NegotiationAuditEntry,
  NegotiationOffer,
  NegotiationReasonCode,
  User,
} from '../src/shared/types.ts';
import { nextId, pushNotification, refreshDemandStatus, getBackedTonnesForBuyerContract } from './store.ts';
import { emitToUsers } from './realtimeHub.ts';

// Process-level serialized mutex to behave like a database transaction for concurrent negotiation actions
let negotiationMutex: Promise<unknown> = Promise.resolve();

export function withNegotiationLock<T>(fn: () => T | Promise<T>): Promise<T> {
  const run = negotiationMutex.then(() => fn(), () => fn());
  negotiationMutex = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

const LOCALIZED_SMS_TEMPLATES: Record<LangCode, Record<string, (p: Record<string, string | number>) => string>> = {
  en: {
    negotiation_offer: (p) =>
      `Fasal Setu: New offer on ${p.demand} — Rs ${p.price}/t for ${p.qty} t (delivery ${p.date}). Open app to respond.`,
    negotiation_counter: (p) =>
      `Fasal Setu: Counter-offer on ${p.demand} (Round ${p.round}) — Rs ${p.price}/t for ${p.qty} t. Open app to reply.`,
    negotiation_accepted: (p) =>
      `Fasal Setu: Negotiation agreed on ${p.demand} at Rs ${p.price}/t (${p.qty} t). Contract updated to v${p.version}.`,
    negotiation_rejected: (p) =>
      `Fasal Setu: Offer on ${p.demand} was declined. Open app to review.`,
    negotiation_withdrawn: (p) =>
      `Fasal Setu: Last offer on ${p.demand} was withdrawn.`,
    negotiation_expiring: (p) =>
      `Fasal Setu: Reminder — offer on ${p.demand} expires in under 6 hours.`,
    negotiation_expired: (p) =>
      `Fasal Setu: Offer on ${p.demand} expired without response.`,
    negotiation_closed: (p) =>
      `Fasal Setu: Negotiation on ${p.demand} closed after ${p.maxRounds} rounds.`,
    farmer_review_needed: (p) =>
      `Fasal Setu: Buyer price changed on ${p.demand}. Review linked farmer contracts before dispatching.`,
    evidence_added: (p) =>
      `Fasal Setu: ${p.party} added ${p.count} new evidence photo(s) to dispute on ${p.contract}.`,
  },
  hi: {
    negotiation_offer: (p) =>
      `फसल सेतु: ${p.demand} पर नया प्रस्ताव — ₹${p.price}/टन, ${p.qty} टन (डिलीवरी ${p.date})। जवाब देने के लिए ऐप खोलें।`,
    negotiation_counter: (p) =>
      `फसल सेतु: ${p.demand} पर प्रति-प्रस्ताव (दौर ${p.round}) — ₹${p.price}/टन, ${p.qty} टन।`,
    negotiation_accepted: (p) =>
      `फसल सेतु: ${p.demand} पर ₹${p.price}/टन (${p.qty} टन) पर सहमति बनी। अनुबंध v${p.version} में अपडेट हुआ।`,
    negotiation_rejected: (p) =>
      `फसल सेतु: ${p.demand} पर प्रस्ताव अस्वीकार कर दिया गया।`,
    negotiation_withdrawn: (p) =>
      `फसल सेतु: ${p.demand} का पिछला प्रस्ताव वापस ले लिया गया।`,
    negotiation_expiring: (p) =>
      `फसल सेतु: अनुस्मारक — ${p.demand} का प्रस्ताव 6 घंटे से कम में समाप्त होगा।`,
    negotiation_expired: (p) =>
      `फसल सेतु: ${p.demand} का प्रस्ताव बिना जवाब के समाप्त हो गया।`,
    negotiation_closed: (p) =>
      `फसल सेतु: ${p.maxRounds} दौर पूरे होने के बाद ${p.demand} की बातचीत बंद हुई।`,
    farmer_review_needed: (p) =>
      `फसल सेतु: ${p.demand} का खरीदार मूल्य बदला है। कृपया जुड़े किसान अनुबंधों की समीक्षा करें।`,
    evidence_added: (p) =>
      `फसल सेतु: ${p.party} ने ${p.contract} की शिकायत में ${p.count} नए सबूत फ़ोटो जोड़े हैं।`,
  },
  te: {
    negotiation_offer: (p) =>
      `ఫసల్ సేతు: ${p.demand} పై కొత్త ప్రతిపాదన — ₹${p.price}/టన్ను, ${p.qty} టన్నులు (డెలివరీ ${p.date}). స్పందించడానికి యాప్ తెరవండి.`,
    negotiation_counter: (p) =>
      `ఫసల్ సేతు: ${p.demand} పై ప్రతి-ప్రతిపాదన (రౌండ్ ${p.round}) — ₹${p.price}/టన్ను, ${p.qty} టన్నులు.`,
    negotiation_accepted: (p) =>
      `ఫసల్ సేతు: ${p.demand} పై ₹${p.price}/టన్ను (${p.qty} టన్నులు) వద్ద ఒప్పందం కుదిరింది. కాంట్రాక్ట్ v${p.version} కు అప్‌డేట్ అయింది.`,
    negotiation_rejected: (p) =>
      `ఫసల్ సేతు: ${p.demand} పై ప్రతిపాదన తిరస్కరించబడింది.`,
    negotiation_withdrawn: (p) =>
      `ఫసల్ సేతు: ${p.demand} పై చివరి ప్రతిపాదన ఉపసంహరించబడింది.`,
    negotiation_expiring: (p) =>
      `ఫసల్ సేతు: రిమైండర్ — ${p.demand} ప్రతిపాదన 6 గంటల్లో గడువు ముగుస్తుంది.`,
    negotiation_expired: (p) =>
      `ఫసల్ సేతు: ${p.demand} ప్రతిపాదనకు స్పందన లేకపోవడంతో గడువు ముగిసింది.`,
    negotiation_closed: (p) =>
      `ఫసల్ సేతు: ${p.maxRounds} రౌండ్ల తర్వాత ${p.demand} చర్చ ముగిసింది.`,
    farmer_review_needed: (p) =>
      `ఫసల్ సేతు: ${p.demand} కొనుగోలుదారు ధర మారింది. దయచేసి లింక్ చేసిన రైతు ఒప్పందాలను సమీక్షించండి.`,
    evidence_added: (p) =>
      `ఫసల్ సేతు: ${p.party}, ${p.contract} ఫిర్యాదులో ${p.count} కొత్త సాక్ష్యం ఫోటోలను జోడించారు.`,
  },
};

export function notifyNegotiationParty(
  db: DatabaseState,
  recipient: User | undefined,
  eventType: AppNotification['eventType'],
  params: Record<string, string | number>,
  related?: { relatedType: NonNullable<AppNotification['relatedType']>; relatedId: string }
): void {
  if (!recipient) return;
  pushNotification(db, recipient.id, eventType, params, related);

  // Queue simulated SMS / WhatsApp message in receiver's preferred language
  const lang: LangCode = recipient.preferredLanguage || 'en';
  const formatter = LOCALIZED_SMS_TEMPLATES[lang]?.[eventType] || LOCALIZED_SMS_TEMPLATES.en[eventType];
  if (formatter) {
    if (!Array.isArray(db.smsDeliveryLog)) db.smsDeliveryLog = [];
    db.smsDeliveryLog.unshift({
      id: nextId('sms'),
      userId: recipient.id,
      phone: recipient.phone,
      language: lang,
      eventType,
      message: formatter(params),
      status: 'simulated_queued',
      createdAt: new Date().toISOString(),
    });
    if (db.smsDeliveryLog.length > 200) {
      db.smsDeliveryLog = db.smsDeliveryLog.slice(0, 200);
    }
  }
}

export function getNegotiationParticipants(
  db: DatabaseState,
  bid: Bid,
  demand: Demand | undefined
): string[] {
  const ids = new Set<string>();
  if (demand?.buyerUserId) ids.add(demand.buyerUserId);
  for (const u of db.users) {
    if (u.role === 'fpo' && u.fpoId === bid.fpoId) {
      ids.add(u.id);
    }
  }
  return Array.from(ids);
}

export function canUserAccessNegotiation(
  db: DatabaseState,
  user: User,
  bid: Bid
): { allowed: boolean; demand?: Demand } {
  const demand = db.demands.find((d) => d.id === bid.demandId);
  if (!demand) return { allowed: false };
  if (user.role === 'admin') return { allowed: true, demand };
  if (user.role === 'buyer' && demand.buyerUserId === user.id) return { allowed: true, demand };
  if (user.role === 'fpo' && user.fpoId === bid.fpoId) return { allowed: true, demand };
  // Farmers and unrelated buyers/FPOs are strictly denied
  return { allowed: false, demand };
}

export function appendAuditLog(
  db: DatabaseState,
  entry: Omit<NegotiationAuditEntry, 'id' | 'createdAt'>
): void {
  if (!Array.isArray(db.negotiationAuditLogs)) db.negotiationAuditLogs = [];
  db.negotiationAuditLogs.unshift({
    id: nextId('naud'),
    ...entry,
    createdAt: new Date().toISOString(),
  });
}

function addHoursIso(baseIso: string, hours: number): string {
  const d = new Date(baseIso);
  d.setHours(d.getHours() + hours);
  return d.toISOString();
}

export function ensureNegotiationArrays(db: DatabaseState): void {
  if (!Array.isArray(db.negotiations)) db.negotiations = [];
  if (!Array.isArray(db.negotiationOffers)) db.negotiationOffers = [];
  if (!Array.isArray(db.negotiationAuditLogs)) db.negotiationAuditLogs = [];
  if (!Array.isArray(db.smsDeliveryLog)) db.smsDeliveryLog = [];
}

/**
 * Backfill negotiation threads & initial offers for all existing bids so no legacy bid is stranded.
 */
export function ensureNegotiationForBid(
  db: DatabaseState,
  bid: Bid,
  demand: Demand
): Negotiation {
  ensureNegotiationArrays(db);
  let neg = db.negotiations.find((n) => n.bidId === bid.id);
  if (neg) {
    if (!bid.negotiationId) bid.negotiationId = neg.id;
    return neg;
  }

  const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bid.fpoId);
  const buyerUser = db.users.find((u) => u.id === demand.buyerUserId);
  const createdAt = bid.createdAt || new Date().toISOString();
  const expiryHours = NEGOTIATION_OFFER_EXPIRY_HOURS;
  const negId = nextId('neg');
  const initialOfferId = nextId('noff');
  const deliveryDate = bid.deliveryDate || demand.deliveryDate;

  const hasBuyerCounter = Boolean(bid.counterPricePerTonne && bid.status === 'negotiating');
  const openBaseMs = Math.max(new Date(createdAt).getTime() || Date.now(), Date.now());
  const openExpiresAt = addHoursIso(new Date(openBaseMs).toISOString(), expiryHours);

  const initialOffer: NegotiationOffer = {
    id: initialOfferId,
    negotiationId: negId,
    bidId: bid.id,
    round: 1,
    fromRole: 'fpo',
    fromUserId: fpoUser?.id || 'system',
    fromName: fpoUser?.fullName || 'FPO',
    fromNameHi: fpoUser?.nameHi,
    fromNameTe: fpoUser?.nameTe,
    pricePerTonne: bid.pricePerTonne,
    quantityTonnes: bid.quantityTonnes,
    deliveryDate,
    reasonCode: 'other',
    note: bid.notes || '',
    status:
      bid.status === 'accepted'
        ? 'accepted'
        : bid.status === 'rejected'
        ? 'rejected'
        : hasBuyerCounter
        ? 'countered'
        : 'pending',
    expiresAt: bid.status === 'submitted' ? openExpiresAt : addHoursIso(createdAt, expiryHours),
    createdAt,
  };
  db.negotiationOffers.push(initialOffer);

  let lastOfferId = initialOfferId;
  let currentRound = 1;
  let awaitingRole: 'buyer' | 'fpo' | undefined = bid.status === 'submitted' ? 'buyer' : undefined;

  if (hasBuyerCounter && buyerUser && bid.counterPricePerTonne) {
    const counterId = nextId('noff');
    const counterCreated = new Date().toISOString();
    const counterOffer: NegotiationOffer = {
      id: counterId,
      negotiationId: negId,
      bidId: bid.id,
      round: 2,
      fromRole: 'buyer',
      fromUserId: buyerUser.id,
      fromName: buyerUser.fullName,
      fromNameHi: buyerUser.nameHi,
      fromNameTe: buyerUser.nameTe,
      pricePerTonne: bid.counterPricePerTonne,
      quantityTonnes: bid.quantityTonnes,
      deliveryDate,
      reasonCode: 'market_lower',
      note: '',
      status: 'pending',
      expiresAt: addHoursIso(counterCreated, expiryHours),
      createdAt: counterCreated,
    };
    db.negotiationOffers.push(counterOffer);
    lastOfferId = counterId;
    currentRound = 2;
    awaitingRole = 'fpo';
  }

  neg = {
    id: negId,
    bidId: bid.id,
    status:
      bid.status === 'accepted'
        ? 'agreed'
        : bid.status === 'rejected'
        ? 'closed'
        : 'open',
    currentRound,
    maxRounds: NEGOTIATION_MAX_ROUNDS,
    offerExpiryHours: expiryHours,
    awaitingRole,
    lastOfferId,
    agreedOfferId: bid.status === 'accepted' ? initialOfferId : undefined,
    createdAt,
    updatedAt: new Date().toISOString(),
  };
  db.negotiations.push(neg);
  bid.negotiationId = negId;
  if (!bid.deliveryDate) bid.deliveryDate = deliveryDate;

  appendAuditLog(db, {
    negotiationId: negId,
    bidId: bid.id,
    offerId: initialOfferId,
    actorUserId: fpoUser?.id || 'system',
    actorRole: 'fpo',
    actorName: fpoUser?.fullName || 'FPO',
    actorNameHi: fpoUser?.nameHi,
    actorNameTe: fpoUser?.nameTe,
    action: 'opened',
    summaryKey: 'audit_opened',
    params: { price: bid.pricePerTonne, qty: bid.quantityTonnes, date: deliveryDate },
  });

  if (hasBuyerCounter && buyerUser && bid.counterPricePerTonne) {
    appendAuditLog(db, {
      negotiationId: negId,
      bidId: bid.id,
      offerId: lastOfferId,
      actorUserId: buyerUser.id,
      actorRole: 'buyer',
      actorName: buyerUser.fullName,
      actorNameHi: buyerUser.nameHi,
      actorNameTe: buyerUser.nameTe,
      action: 'countered',
      summaryKey: 'audit_countered',
      params: { round: 2, price: bid.counterPricePerTonne, qty: bid.quantityTonnes },
    });
  }

  return neg;
}

export function backfillAllNegotiations(db: DatabaseState): boolean {
  ensureNegotiationArrays(db);
  let changed = false;
  for (const bid of db.bids) {
    const demand = db.demands.find((d) => d.id === bid.demandId);
    if (!demand) continue;
    const existed = db.negotiations.some((n) => n.bidId === bid.id);
    if (!existed) {
      ensureNegotiationForBid(db, bid, demand);
      changed = true;
    }
  }
  return changed;
}

/**
 * Mark overdue pending offers as expired and send 6-hour expiring warnings.
 */
export function sweepExpiredOffers(db: DatabaseState): boolean {
  ensureNegotiationArrays(db);
  const now = Date.now();
  const warnMs = NEGOTIATION_EXPIRY_WARNING_HOURS * 60 * 60 * 1000;
  let changed = false;

  for (const neg of db.negotiations) {
    if (neg.status !== 'open') continue;
    const pending = db.negotiationOffers.find(
      (o) => o.negotiationId === neg.id && o.status === 'pending'
    );
    if (!pending) continue;
    const expMs = new Date(pending.expiresAt).getTime();
    if (Number.isNaN(expMs)) continue;

    const bid = db.bids.find((b) => b.id === neg.bidId);
    const demand = bid ? db.demands.find((d) => d.id === bid.demandId) : undefined;
    if (!bid || !demand) continue;

    const buyerUser = db.users.find((u) => u.id === demand.buyerUserId);
    const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bid.fpoId);
    const recipient = pending.fromRole === 'buyer' ? fpoUser : buyerUser;

    if (now >= expMs) {
      pending.status = 'expired';
      neg.status = 'expired';
      neg.awaitingRole = undefined;
      neg.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        negotiationId: neg.id,
        bidId: bid.id,
        offerId: pending.id,
        actorUserId: 'system',
        actorRole: 'admin',
        actorName: 'Fasal Setu',
        actorNameHi: 'फसल सेतु',
        actorNameTe: 'ఫసల్ సేతు',
        action: 'expired',
        summaryKey: 'audit_expired',
        params: { round: pending.round, price: pending.pricePerTonne },
      });
      notifyNegotiationParty(db, buyerUser, 'negotiation_expired', { demand: demand.code, price: pending.pricePerTonne }, { relatedType: 'negotiation', relatedId: bid.id });
      notifyNegotiationParty(db, fpoUser, 'negotiation_expired', { demand: demand.code, price: pending.pricePerTonne }, { relatedType: 'negotiation', relatedId: bid.id });
      emitToUsers(getNegotiationParticipants(db, bid, demand), 'negotiation:updated', {
        bidId: bid.id,
        negotiationId: neg.id,
        status: neg.status,
      });
      changed = true;
    } else if (!pending.expiryWarningSent && expMs - now <= warnMs) {
      pending.expiryWarningSent = true;
      notifyNegotiationParty(db, recipient, 'negotiation_expiring', {
        demand: demand.code,
        hours: Math.max(1, Math.ceil((expMs - now) / (60 * 60 * 1000))),
      }, { relatedType: 'negotiation', relatedId: bid.id });
      emitToUsers(recipient ? [recipient.id] : [], 'notification:new', {
        bidId: bid.id,
        eventType: 'negotiation_expiring',
      }, false);
      changed = true;
    }
  }

  return changed;
}

export function getFarmerContractBaselineForBid(db: DatabaseState, bid: Bid): {
  avgFarmerPricePerTonne: number;
  totalFarmerTonnes: number;
  contractCount: number;
  minMarginPercent: number;
} {
  const fpo = db.fpos.find((f) => f.id === bid.fpoId);
  const linked = bid.buyerContractId
    ? db.farmerContracts.filter((fc) => fc.buyerContractId === bid.buyerContractId && fc.status !== 'disputed')
    : db.farmerContracts.filter((fc) => fc.fpoId === bid.fpoId && fc.demandId === bid.demandId && fc.status !== 'disputed');
  const totalFarmerTonnes = linked.reduce((s, fc) => s + fc.quantityTonnes, 0);
  const weightedValue = linked.reduce((s, fc) => s + fc.quantityTonnes * fc.pricePerTonne, 0);
  const avgFarmerPricePerTonne =
    totalFarmerTonnes > 0
      ? Math.round(weightedValue / totalFarmerTonnes)
      : Math.round(bid.pricePerTonne * (1 - (bid.fpoMarginPercent + 1.5) / 100));
  return {
    avgFarmerPricePerTonne,
    totalFarmerTonnes,
    contractCount: linked.length,
    minMarginPercent: fpo?.minMarginPercent ?? DEFAULT_MIN_FPO_MARGIN_PERCENT,
  };
}

export interface NegotiationMutationResult {
  ok: boolean;
  status?: number;
  error?: string;
  negotiation?: Negotiation;
  offer?: NegotiationOffer;
  bid?: Bid;
}

export function submitNegotiationOffer(
  db: DatabaseState,
  user: User,
  bidId: string,
  payload: {
    pricePerTonne: number;
    quantityTonnes: number;
    deliveryDate: string;
    reasonCode: NegotiationReasonCode;
    note?: string;
    clientRequestId?: string;
  }
): NegotiationMutationResult {
  if (user.role !== 'buyer' && user.role !== 'fpo') {
    return { ok: false, status: 403, error: 'Only the buyer or FPO can negotiate this bid' };
  }
  const bid = db.bids.find((b) => b.id === bidId);
  if (!bid) return { ok: false, status: 404, error: 'Bid not found' };
  const access = canUserAccessNegotiation(db, user, bid);
  if (!access.allowed || !access.demand) {
    return { ok: false, status: 403, error: 'Not authorized for this negotiation' };
  }
  const demand = access.demand;
  const neg = ensureNegotiationForBid(db, bid, demand);

  // Idempotency check for offline queue retries
  if (payload.clientRequestId) {
    const dup = db.negotiationOffers.find(
      (o) => o.negotiationId === neg.id && o.clientRequestId === payload.clientRequestId
    );
    if (dup) {
      return { ok: true, negotiation: neg, offer: dup, bid };
    }
  }

  if (neg.status !== 'open') {
    return { ok: false, status: 409, error: `Negotiation is ${neg.status} and cannot accept new offers` };
  }

  const pending = db.negotiationOffers.find(
    (o) => o.negotiationId === neg.id && o.status === 'pending'
  );

  // Turn-based check: only one pending offer at a time, sender cannot send twice consecutively
  if (pending && pending.fromRole === user.role) {
    return {
      ok: false,
      status: 409,
      error: 'Awaiting the other party response. Withdraw your last offer if you want to revise it.',
    };
  }

  const nextRound = pending ? pending.round + 1 : neg.currentRound === 0 ? 1 : neg.currentRound + 1;

  // Max round enforcement
  if (pending && pending.round >= neg.maxRounds) {
    pending.status = 'rejected';
    neg.status = 'closed';
    neg.awaitingRole = undefined;
    neg.updatedAt = new Date().toISOString();
    bid.status = 'rejected';
    appendAuditLog(db, {
      negotiationId: neg.id,
      bidId: bid.id,
      offerId: pending.id,
      actorUserId: user.id,
      actorRole: user.role,
      actorName: user.fullName,
      actorNameHi: user.nameHi,
      actorNameTe: user.nameTe,
      action: 'closed_max_rounds',
      summaryKey: 'audit_closed_max_rounds',
      params: { maxRounds: neg.maxRounds },
    });
    const buyerUser = db.users.find((u) => u.id === demand.buyerUserId);
    const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bid.fpoId);
    notifyNegotiationParty(db, buyerUser, 'negotiation_closed', { demand: demand.code, maxRounds: neg.maxRounds }, { relatedType: 'negotiation', relatedId: bid.id });
    notifyNegotiationParty(db, fpoUser, 'negotiation_closed', { demand: demand.code, maxRounds: neg.maxRounds }, { relatedType: 'negotiation', relatedId: bid.id });
    emitToUsers(getNegotiationParticipants(db, bid, demand), 'negotiation:updated', {
      bidId: bid.id,
      negotiationId: neg.id,
      status: neg.status,
    });
    return {
      ok: false,
      status: 409,
      error: `Maximum ${neg.maxRounds} rounds reached. Negotiation closed.`,
      negotiation: neg,
      bid,
    };
  }

  if (pending) {
    pending.status = 'countered';
  }

  const nowIso = new Date().toISOString();
  const offer: NegotiationOffer = {
    id: nextId('noff'),
    negotiationId: neg.id,
    bidId: bid.id,
    round: nextRound,
    fromRole: user.role,
    fromUserId: user.id,
    fromName: user.fullName,
    fromNameHi: user.nameHi,
    fromNameTe: user.nameTe,
    pricePerTonne: Math.round(payload.pricePerTonne),
    quantityTonnes: Number(payload.quantityTonnes.toFixed(2)),
    deliveryDate: payload.deliveryDate,
    reasonCode: payload.reasonCode,
    note: (payload.note || '').trim().slice(0, 400),
    status: 'pending',
    expiresAt: addHoursIso(nowIso, neg.offerExpiryHours || NEGOTIATION_OFFER_EXPIRY_HOURS),
    clientRequestId: payload.clientRequestId,
    createdAt: nowIso,
  };
  db.negotiationOffers.push(offer);

  neg.currentRound = nextRound;
  neg.lastOfferId = offer.id;
  neg.awaitingRole = user.role === 'buyer' ? 'fpo' : 'buyer';
  neg.updatedAt = nowIso;

  bid.status = 'negotiating';
  bid.counterPricePerTonne = offer.pricePerTonne;

  appendAuditLog(db, {
    negotiationId: neg.id,
    bidId: bid.id,
    offerId: offer.id,
    actorUserId: user.id,
    actorRole: user.role,
    actorName: user.fullName,
    actorNameHi: user.nameHi,
    actorNameTe: user.nameTe,
    action: pending ? 'countered' : 'offer_sent',
    summaryKey: pending ? 'audit_countered' : 'audit_offer_sent',
    params: {
      round: nextRound,
      price: offer.pricePerTonne,
      qty: offer.quantityTonnes,
      date: offer.deliveryDate,
      reason: offer.reasonCode,
    },
  });

  const buyerUser = db.users.find((u) => u.id === demand.buyerUserId);
  const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bid.fpoId);
  const recipient = user.role === 'buyer' ? fpoUser : buyerUser;
  const fpo = db.fpos.find((f) => f.id === bid.fpoId);

  notifyNegotiationParty(db, recipient, pending ? 'negotiation_counter' : 'negotiation_offer', {
    demand: demand.code,
    round: nextRound,
    price: offer.pricePerTonne,
    qty: offer.quantityTonnes,
    date: offer.deliveryDate,
    party: user.fullName,
    partyHi: user.nameHi,
    partyTe: user.nameTe,
    fpo: fpo?.nameEn || '',
    fpoHi: fpo?.nameHi || '',
    fpoTe: fpo?.nameTe || '',
  }, { relatedType: 'negotiation', relatedId: bid.id });

  emitToUsers(getNegotiationParticipants(db, bid, demand), 'negotiation:updated', {
    bidId: bid.id,
    negotiationId: neg.id,
    offerId: offer.id,
    fromRole: offer.fromRole,
    round: nextRound,
  });

  return { ok: true, negotiation: neg, offer, bid };
}

export function respondToNegotiationOffer(
  db: DatabaseState,
  user: User,
  bidId: string,
  action: 'accept' | 'reject' | 'withdraw',
  note?: string,
  expectedOfferId?: string
): NegotiationMutationResult {
  if (user.role !== 'buyer' && user.role !== 'fpo') {
    return { ok: false, status: 403, error: 'Only the buyer or FPO can respond to this negotiation' };
  }
  const bid = db.bids.find((b) => b.id === bidId);
  if (!bid) return { ok: false, status: 404, error: 'Bid not found' };
  const access = canUserAccessNegotiation(db, user, bid);
  if (!access.allowed || !access.demand) {
    return { ok: false, status: 403, error: 'Not authorized for this negotiation' };
  }
  const demand = access.demand;
  const neg = ensureNegotiationForBid(db, bid, demand);

  if (neg.status !== 'open') {
    return { ok: false, status: 409, error: `Negotiation is already ${neg.status}` };
  }

  const pending = db.negotiationOffers.find(
    (o) => o.negotiationId === neg.id && o.status === 'pending'
  );
  if (!pending) {
    return { ok: false, status: 409, error: 'No pending offer to respond to' };
  }
  if (expectedOfferId && pending.id !== expectedOfferId) {
    return {
      ok: false,
      status: 409,
      error: 'This offer was changed, withdrawn, or replaced while you were offline. Review the latest offer.',
    };
  }

  const nowIso = new Date().toISOString();
  const buyerUser = db.users.find((u) => u.id === demand.buyerUserId);
  const fpoUser = db.users.find((u) => u.role === 'fpo' && u.fpoId === bid.fpoId);
  const otherParty = user.role === 'buyer' ? fpoUser : buyerUser;

  if (action === 'withdraw') {
    if (pending.fromRole !== user.role) {
      return { ok: false, status: 403, error: 'You can only withdraw your own pending offer' };
    }
    pending.status = 'withdrawn';
    // Restore previous countered offer as active turn for the other party? No — allow the withdrawing party to re-send!
    neg.awaitingRole = user.role;
    neg.updatedAt = nowIso;
    appendAuditLog(db, {
      negotiationId: neg.id,
      bidId: bid.id,
      offerId: pending.id,
      actorUserId: user.id,
      actorRole: user.role,
      actorName: user.fullName,
      actorNameHi: user.nameHi,
      actorNameTe: user.nameTe,
      action: 'withdrawn',
      summaryKey: 'audit_withdrawn',
      params: { round: pending.round, price: pending.pricePerTonne },
    });
    notifyNegotiationParty(db, otherParty, 'negotiation_withdrawn', { demand: demand.code }, { relatedType: 'negotiation', relatedId: bid.id });
    emitToUsers(getNegotiationParticipants(db, bid, demand), 'negotiation:updated', {
      bidId: bid.id,
      negotiationId: neg.id,
      action: 'withdraw',
    });
    return { ok: true, negotiation: neg, offer: pending, bid };
  }

  // Accept / Reject must come from the OTHER party whose turn it is
  if (pending.fromRole === user.role) {
    return { ok: false, status: 409, error: 'Cannot accept or reject your own offer. Await the other party.' };
  }

  if (action === 'reject') {
    pending.status = 'rejected';
    neg.status = 'closed';
    neg.awaitingRole = undefined;
    neg.updatedAt = nowIso;
    bid.status = 'rejected';
    appendAuditLog(db, {
      negotiationId: neg.id,
      bidId: bid.id,
      offerId: pending.id,
      actorUserId: user.id,
      actorRole: user.role,
      actorName: user.fullName,
      actorNameHi: user.nameHi,
      actorNameTe: user.nameTe,
      action: 'rejected',
      summaryKey: 'audit_rejected',
      params: { round: pending.round, price: pending.pricePerTonne, note: note || '' },
    });
    notifyNegotiationParty(db, otherParty, 'negotiation_rejected', { demand: demand.code, price: pending.pricePerTonne }, { relatedType: 'negotiation', relatedId: bid.id });
    emitToUsers(getNegotiationParticipants(db, bid, demand), 'negotiation:updated', {
      bidId: bid.id,
      negotiationId: neg.id,
      status: neg.status,
      action: 'reject',
    });
    return { ok: true, negotiation: neg, offer: pending, bid };
  }

  // ACCEPT — finalize atomically, update bid & create new contract version (never silent edit!)
  if (bid.buyerContractId) {
    const backed = getBackedTonnesForBuyerContract(db, bid.buyerContractId);
    if (backed < pending.quantityTonnes) {
      return {
        ok: false,
        status: 400,
        error: `Cannot accept ${pending.quantityTonnes} t: linked farmer contracts total ${backed} t.`,
      };
    }
  }

  const oldPrice = bid.pricePerTonne;
  const oldQty = bid.quantityTonnes;
  const oldDate = bid.deliveryDate || demand.deliveryDate;

  pending.status = 'accepted';
  neg.status = 'agreed';
  neg.awaitingRole = undefined;
  neg.agreedOfferId = pending.id;
  neg.updatedAt = nowIso;

  bid.pricePerTonne = pending.pricePerTonne;
  bid.quantityTonnes = pending.quantityTonnes;
  bid.deliveryDate = pending.deliveryDate;
  bid.status = 'accepted';
  bid.counterPricePerTonne = undefined;

  let contractVersionNum = 1;
  const baseline = getFarmerContractBaselineForBid(db, bid);

  if (bid.buyerContractId) {
    const bc = db.buyerContracts.find((c) => c.id === bid.buyerContractId);
    if (bc) {
      const prevPrice = bc.buyerPricePerTonne;
      const prevQty = bc.quantityTonnes;
      const prevDate = bc.deliveryDate;
      bc.buyerPricePerTonne = pending.pricePerTonne;
      bc.quantityTonnes = pending.quantityTonnes;
      bc.deliveryDate = pending.deliveryDate;
      bc.status = 'accepted';
      bc.version += 1;
      contractVersionNum = bc.version;
      if (user.role === 'buyer') bc.buyerAcceptedAt = nowIso;
      if (user.role === 'fpo') bc.fpoAcceptedAt = nowIso;

      // Update payment totals to match newly agreed contract price/quantity
      const payment = db.payments.find((p) => p.buyerContractId === bc.id);
      if (payment) {
        const split = calculatePriceSplit(
          bc.quantityTonnes,
          bc.buyerPricePerTonne,
          bc.fpoMarginPercent,
          bc.platformFeePercent
        );
        payment.totalAmount = split.total;
        payment.farmerShareTotal = split.farmerShare;
        payment.fpoMarginTotal = split.fpoMargin;
        payment.platformFeeTotal = split.platformFee;
      }

      const acceptorLabel = user.role === 'fpo' ? 'FPO' : 'Buyer';
      db.contractVersions.unshift({
        id: nextId('cv'),
        contractType: 'buyer',
        contractId: bc.id,
        version: bc.version,
        changedByUserId: user.id,
        changedByName: user.fullName,
        changedByNameHi: user.nameHi,
        changedByNameTe: user.nameTe,
        changeSummary: `Price changed from ${formatINR(prevPrice)} to ${formatINR(pending.pricePerTonne)}, qty ${prevQty} t → ${pending.quantityTonnes} t, accepted by ${acceptorLabel} on ${formatDate(nowIso, 'en')}.`,
        summaryKey: 'version_negotiation_agreed',
        summaryParams: {
          oldPrice: formatINR(prevPrice),
          newPrice: formatINR(pending.pricePerTonne),
          oldQty: prevQty,
          newQty: pending.quantityTonnes,
          oldDate: prevDate,
          newDate: pending.deliveryDate,
          role: user.role,
          date: nowIso.slice(0, 10),
        },
        snapshot: {
          oldPrice: prevPrice,
          buyerPricePerTonne: pending.pricePerTonne,
          oldQty: prevQty,
          quantityTonnes: pending.quantityTonnes,
          oldDate: prevDate,
          deliveryDate: pending.deliveryDate,
          negotiationId: neg.id,
          offerId: pending.id,
        },
        createdAt: nowIso,
      });

      // Check FPO margin protection — DO NOT modify farmer contracts automatically!
      const marginPerTonne = pending.pricePerTonne - baseline.avgFarmerPricePerTonne;
      const marginPct = pending.pricePerTonne > 0 ? (marginPerTonne / pending.pricePerTonne) * 100 : 0;
      const priceChanged = prevPrice !== pending.pricePerTonne;
      const qtyChanged = prevQty !== pending.quantityTonnes;
      if (
        baseline.contractCount > 0 &&
        (priceChanged || qtyChanged) &&
        (marginPerTonne < 0 || marginPct < baseline.minMarginPercent || qtyChanged)
      ) {
        neg.requiresFarmerReview = true;
        neg.farmerReviewNote = `Agreed price ${formatINR(pending.pricePerTonne)}/t vs farmer contract avg ${formatINR(baseline.avgFarmerPricePerTonne)}/t`;
        notifyNegotiationParty(db, fpoUser, 'farmer_review_needed', {
          demand: demand.code,
          price: pending.pricePerTonne,
          farmerPrice: baseline.avgFarmerPricePerTonne,
        }, { relatedType: 'negotiation', relatedId: bid.id });
      }
    }
  }

  refreshDemandStatus(db, demand.id);

  appendAuditLog(db, {
    negotiationId: neg.id,
    bidId: bid.id,
    offerId: pending.id,
    actorUserId: user.id,
    actorRole: user.role,
    actorName: user.fullName,
    actorNameHi: user.nameHi,
    actorNameTe: user.nameTe,
    action: 'accepted',
    summaryKey: 'audit_accepted',
    params: {
      oldPrice,
      newPrice: pending.pricePerTonne,
      oldQty,
      newQty: pending.quantityTonnes,
      oldDate,
      newDate: pending.deliveryDate,
      version: contractVersionNum,
    },
  });

  const notifyParams = {
    demand: demand.code,
    price: pending.pricePerTonne,
    qty: pending.quantityTonnes,
    version: contractVersionNum,
  };
  notifyNegotiationParty(db, buyerUser, 'negotiation_accepted', notifyParams, { relatedType: 'negotiation', relatedId: bid.id });
  notifyNegotiationParty(db, fpoUser, 'negotiation_accepted', notifyParams, { relatedType: 'negotiation', relatedId: bid.id });

  emitToUsers(getNegotiationParticipants(db, bid, demand), 'negotiation:updated', {
    bidId: bid.id,
    negotiationId: neg.id,
    status: neg.status,
    action: 'accept',
  });

  return { ok: true, negotiation: neg, offer: pending, bid };
}
