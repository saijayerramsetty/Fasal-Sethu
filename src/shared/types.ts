export type LangCode = 'en' | 'hi' | 'te';

export type UserRole = 'buyer' | 'fpo' | 'farmer' | 'admin';

export type DemandStatus = 'open' | 'partially_filled' | 'fulfilled' | 'closed' | 'cancelled';

export type BidStatus = 'submitted' | 'negotiating' | 'accepted' | 'rejected';

export type ContractStatus = 'draft' | 'sent' | 'accepted' | 'active' | 'completed' | 'disputed';

export type MilestoneStage =
  | 'contract_signed'
  | 'stock_ready'
  | 'harvest'
  | 'grading'
  | 'collected'
  | 'in_transit'
  | 'delivered';

export type EscrowStatus = 'pending' | 'funded' | 'released' | 'disputed';

export type DisputeStatus = 'open' | 'in_review' | 'resolved';

export type TrustTier = 'excellent' | 'good' | 'fair' | 'needs_attention' | 'new';

export type TrustEntityType = 'fpo' | 'buyer' | 'farmer';

export type NegotiationStatus = 'open' | 'agreed' | 'closed' | 'expired';

export type NegotiationOfferStatus =
  | 'pending'
  | 'countered'
  | 'accepted'
  | 'rejected'
  | 'withdrawn'
  | 'expired';

export type NegotiationReasonCode =
  | 'market_lower'
  | 'quality_concern'
  | 'quantity_change'
  | 'delivery_timing'
  | 'transport_cost'
  | 'farmer_price'
  | 'other';

export interface TrustBreakdownItem {
  key: string;
  weight: number; // 0..1
  score: number; // 0..100
}

export interface TrustScoreEvent {
  id: string;
  entityId: string;
  entityType: TrustEntityType;
  delta: number;
  eventKey: string;
  params: Record<string, string | number>;
  createdAt: string;
}

export interface TrustScoreRecord {
  entityId: string;
  entityType: TrustEntityType;
  score: number; // 0..100
  completedContracts: number;
  breakdown: TrustBreakdownItem[];
  updatedAt: string;
}

export interface MandiPriceRecord {
  id: string;
  cropSlug: string;
  commodity: string;
  state: string;
  stateHi: string;
  stateTe: string;
  district: string;
  districtHi: string;
  districtTe: string;
  mandiName: string;
  mandiNameHi: string;
  mandiNameTe: string;
  minPricePerQuintal: number;
  maxPricePerQuintal: number;
  modalPricePerQuintal: number;
  mspPerQuintal?: number;
  priceDate: string; // YYYY-MM-DD
  fetchedAt: string;
  source: 'agmarknet' | 'demo';
  isStale?: boolean;
}

export interface DemandMatchReason {
  key: string;
  params: Record<string, string | number>;
}

export interface DemandMatchSuggestion {
  fpoId: string;
  fpoName: string;
  fpoNameHi?: string;
  fpoNameTe?: string;
  district: string;
  districtHi?: string;
  districtTe?: string;
  state: string;
  stateHi?: string;
  stateTe?: string;
  matchScore: number; // 0..100
  availableTonnes: number;
  distanceKm: number;
  trustScore: number;
  completedContracts: number;
  onTimeRate: number;
  reasons: DemandMatchReason[];
  invited?: boolean;
}

export interface DemandMatchResult {
  demandId: string;
  suggestions: DemandMatchSuggestion[];
  comboSuggestion?: {
    items: Array<{
      fpoId: string;
      fpoName: string;
      fpoNameHi?: string;
      fpoNameTe?: string;
      tonnes: number;
    }>;
    totalTonnes: number;
  };
}

export interface FpoDemandMatch {
  demandId: string;
  matchScore: number;
  isGoodMatch: boolean;
  distanceKm: number;
  availableTonnes: number;
  reasons: DemandMatchReason[];
}

export interface User {
  id: string;
  email: string;
  phone: string;
  passwordHash: string;
  fullName: string;
  nameEn: string;
  nameHi: string;
  nameTe: string;
  role: UserRole;
  preferredLanguage: LangCode;
  organizationName?: string;
  organizationNameHi?: string;
  organizationNameTe?: string;
  district: string;
  districtHi: string;
  districtTe: string;
  state: string;
  stateHi: string;
  stateTe: string;
  village?: string;
  villageHi?: string;
  villageTe?: string;
  fpoId?: string;
  farmerId?: string;
  avatarUrl?: string;
  isDemo: boolean;
  verified: boolean;
  completedContracts: number;
  trustScore: number; // 0..100
  createdAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  phone: string;
  fullName: string;
  nameEn: string;
  nameHi: string;
  nameTe: string;
  role: UserRole;
  preferredLanguage: LangCode;
  organizationName?: string;
  organizationNameHi?: string;
  organizationNameTe?: string;
  district: string;
  districtHi: string;
  districtTe: string;
  state: string;
  stateHi: string;
  stateTe: string;
  village?: string;
  villageHi?: string;
  villageTe?: string;
  fpoId?: string;
  farmerId?: string;
  avatarUrl?: string;
  isDemo: boolean;
  verified: boolean;
  completedContracts: number;
  trustScore: number; // 0..100
  createdAt: string;
}

export interface FPO {
  id: string;
  name: string;
  nameEn: string;
  nameHi: string;
  nameTe: string;
  registrationNumber: string;
  district: string;
  districtHi: string;
  districtTe: string;
  state: string;
  stateHi: string;
  stateTe: string;
  contactName: string;
  contactNameHi: string;
  contactNameTe: string;
  phone: string;
  memberCount: number;
  supportedCrops: string[];
  capacityTonnesPerCrop: Record<string, number>;
  typicalMarginPercent: number;
  minMarginPercent?: number;
  verified: boolean;
  onTimeDeliveryRate: number;
  completedContracts: number;
  avgQualityRating: number;
  trustScore: number; // 0..100
}

export interface Farmer {
  id: string;
  userId?: string;
  fpoId: string;
  fullName: string;
  nameEn: string;
  nameHi: string;
  nameTe: string;
  village: string;
  villageHi: string;
  villageTe: string;
  district: string;
  districtHi: string;
  districtTe: string;
  state: string;
  stateHi: string;
  stateTe: string;
  phone: string;
  landAcres: number;
  primaryCrops: string[];
  preferredLanguage: LangCode;
  avatarUrl?: string;
  completedContracts: number;
  trustScore: number; // 0..100
  active: boolean;
}

export interface Crop {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string;
  nameTe: string;
  defaultVariety: string;
  defaultVarietyHi: string;
  defaultVarietyTe: string;
  unit: string;
}

export interface Demand {
  id: string;
  code: string;
  buyerUserId: string;
  buyerName: string;
  buyerNameHi: string;
  buyerNameTe: string;
  cropId: string;
  variety: string;
  varietyHi: string;
  varietyTe: string;
  quantityTonnes: number;
  minPartialTonnes: number;
  grade: string;
  offeredPricePerTonne: number;
  deliveryLocation: string;
  deliveryLocationHi: string;
  deliveryLocationTe: string;
  district?: string;
  state?: string;
  deliveryDate: string;
  bidDeadline: string;
  notes: string;
  invitedFpoIds?: string[];
  status: DemandStatus;
  createdAt: string;
}

export interface FarmerSupplyEntry {
  id: string;
  demandId: string;
  fpoId: string;
  farmerId: string;
  requestedTonnes: number;
  declaredTonnes: number;
  grade: string;
  readyDate: string;
  status: 'requested' | 'declared' | 'contracted' | 'dropped';
  notes: string;
  deviceCreatedAt?: string;
  serverTimestamp?: string;
  updatedAt: string;
}

export interface Bid {
  id: string;
  demandId: string;
  fpoId: string;
  quantityTonnes: number;
  pricePerTonne: number;
  fpoMarginPercent: number;
  location: string;
  locationHi: string;
  locationTe: string;
  deliveryDate?: string;
  notes: string;
  counterPricePerTonne?: number;
  status: BidStatus;
  buyerContractId?: string;
  negotiationId?: string;
  createdAt: string;
}

export interface Negotiation {
  id: string;
  bidId: string;
  status: NegotiationStatus;
  currentRound: number;
  maxRounds: number;
  offerExpiryHours: number;
  awaitingRole?: 'buyer' | 'fpo';
  lastOfferId?: string;
  agreedOfferId?: string;
  requiresFarmerReview?: boolean;
  farmerReviewNote?: string;
  farmerReviewAcknowledgedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NegotiationOffer {
  id: string;
  negotiationId: string;
  bidId: string;
  round: number;
  fromRole: 'buyer' | 'fpo';
  fromUserId: string;
  fromName: string;
  fromNameHi?: string;
  fromNameTe?: string;
  pricePerTonne: number;
  quantityTonnes: number;
  deliveryDate: string;
  reasonCode: NegotiationReasonCode;
  note: string;
  status: NegotiationOfferStatus;
  expiresAt: string;
  expiryWarningSent?: boolean;
  clientRequestId?: string;
  deviceCreatedAt?: string;
  serverTimestamp?: string;
  createdAt: string;
}

export interface NegotiationAuditEntry {
  id: string;
  negotiationId: string;
  bidId: string;
  offerId?: string;
  actorUserId: string;
  actorRole: UserRole;
  actorName: string;
  actorNameHi?: string;
  actorNameTe?: string;
  action:
    | 'opened'
    | 'offer_sent'
    | 'countered'
    | 'accepted'
    | 'rejected'
    | 'withdrawn'
    | 'expired'
    | 'closed_max_rounds'
    | 'farmer_review_acknowledged';
  summaryKey: string;
  params: Record<string, string | number>;
  createdAt: string;
}

export interface SmsNotificationLog {
  id: string;
  userId: string;
  phone: string;
  language: LangCode;
  eventType: string;
  message: string;
  status: 'simulated_queued';
  createdAt: string;
}

export interface BuyerContract {
  id: string;
  contractCode: string;
  demandId: string;
  buyerUserId: string;
  fpoId: string;
  cropId: string;
  variety: string;
  varietyHi: string;
  varietyTe: string;
  quantityTonnes: number;
  buyerPricePerTonne: number;
  fpoMarginPercent: number;
  platformFeePercent: number;
  grade: string;
  deliveryLocation: string;
  deliveryLocationHi: string;
  deliveryLocationTe: string;
  deliveryDate: string;
  penaltyDelayPerDayPct: number;
  qualityPenaltyPct: number;
  status: ContractStatus;
  buyerAcceptedAt?: string;
  fpoAcceptedAt?: string;
  version: number;
  notes: string;
  createdAt: string;
}

export interface FarmerContract {
  id: string;
  contractCode: string;
  buyerContractId?: string;
  demandId: string;
  fpoId: string;
  farmerId: string;
  cropId: string;
  variety: string;
  varietyHi: string;
  varietyTe: string;
  quantityTonnes: number;
  pricePerTonne: number;
  grade: string;
  collectionDate: string;
  collectionTime: string;
  collectionPlace: string;
  collectionPlaceHi: string;
  collectionPlaceTe: string;
  advanceAmount: number;
  penaltyNote: string;
  penaltyNoteHi?: string;
  penaltyNoteTe?: string;
  status: ContractStatus;
  farmerAcceptedAt?: string;
  version: number;
  createdAt: string;
}

export interface ContractVersion {
  id: string;
  contractType: 'buyer' | 'farmer';
  contractId: string;
  version: number;
  changedByUserId: string;
  changedByName: string;
  changedByNameHi?: string;
  changedByNameTe?: string;
  changeSummary: string;
  summaryKey?: string;
  summaryParams?: Record<string, string | number>;
  snapshot: Record<string, unknown>;
  createdAt: string;
}

export interface ChangeRequest {
  id: string;
  contractType: 'buyer' | 'farmer';
  contractId: string;
  requestedByUserId: string;
  requestedByName: string;
  requestedByNameHi?: string;
  requestedByNameTe?: string;
  requestedByRole: UserRole;
  fieldName: string;
  oldValue: string;
  proposedValue: string;
  reason: string;
  status: 'pending' | 'accepted' | 'rejected';
  deviceCreatedAt?: string;
  serverTimestamp?: string;
  createdAt: string;
}

export interface Milestone {
  id: string;
  buyerContractId: string;
  stage: MilestoneStage;
  updatedByUserId: string;
  updatedByName: string;
  updatedByNameHi?: string;
  updatedByNameTe?: string;
  updatedByRole: UserRole;
  notes: string;
  photoUrl?: string;
  qualityGradeRecorded?: string;
  deviceCreatedAt?: string;
  serverTimestamp?: string;
  recordedAt: string;
}

export interface Shipment {
  id: string;
  buyerContractId: string;
  pickupDate: string;
  pickupTime: string;
  pickupLocation: string;
  pickupLocationHi?: string;
  pickupLocationTe?: string;
  vehicleNumber: string;
  driverName: string;
  driverNameHi?: string;
  driverNameTe?: string;
  grossWeightTonnes: number;
  tareWeightTonnes: number;
  netWeightTonnes: number;
  weighbridgeSlipUrl?: string;
  qualityGrade: string;
  moisturePercent: number;
  updatedAt: string;
}

export interface Payment {
  id: string;
  buyerContractId: string;
  totalAmount: number;
  farmerShareTotal: number;
  fpoMarginTotal: number;
  platformFeeTotal: number;
  escrowStatus: EscrowStatus;
  fundedAt?: string;
  releasedAt?: string;
  receiptRef: string;
}

export interface PaymentSplit {
  id: string;
  paymentId: string;
  buyerContractId: string;
  recipientType: 'farmer' | 'fpo' | 'platform';
  recipientName: string;
  recipientNameHi?: string;
  recipientNameTe?: string;
  farmerId?: string;
  fpoId?: string;
  amount: number;
  advancePaid: number;
  status: 'pending' | 'paid';
  paidAt?: string;
}

export interface Dispute {
  id: string;
  buyerContractId: string;
  raisedByUserId: string;
  raisedByName: string;
  raisedByNameHi?: string;
  raisedByNameTe?: string;
  raisedByRole: UserRole;
  category: string;
  description: string;
  evidenceUrl?: string;
  status: DisputeStatus;
  resolvedAgainstEntityId?: string;
  resolvedAgainstType?: TrustEntityType;
  resolutionNote?: string;
  deviceCreatedAt?: string;
  serverTimestamp?: string;
  createdAt: string;
}

export interface DisputeEvidence {
  id: string;
  disputeId: string;
  uploadedByUserId: string;
  uploadedByName: string;
  uploadedByNameHi?: string;
  uploadedByNameTe?: string;
  uploadedByRole: UserRole;
  filePath: string; // Private server storage path (never a raw public URL)
  fileName: string;
  fileType: string;
  fileSize: number;
  caption?: string;
  signedUrl?: string; // Generated at display time with short expiry, bound to viewer
  createdAt: string;
}

export interface StagedEvidenceUpload {
  id: string;
  uploadedByUserId: string;
  filePath: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  createdAt: string;
}

export type VoiceNoteTargetType =
  | 'dispute'
  | 'supply_entry'
  | 'change_request'
  | 'negotiation_offer'
  | 'milestone';

export interface VoiceNote {
  id: string;
  targetType: VoiceNoteTargetType;
  targetId: string;
  uploadedByUserId: string;
  uploadedByName: string;
  uploadedByNameHi?: string;
  uploadedByNameTe?: string;
  uploadedByRole: UserRole;
  filePath: string; // Private server storage path (never raw public URL)
  fileName: string;
  fileType: string;
  fileSize: number;
  durationSec: number;
  clientRequestId?: string;
  signedUrl?: string; // Generated at display time with short expiry, bound to viewer
  createdAt: string;
}

export interface StagedVoiceNote {
  id: string;
  uploadedByUserId: string;
  filePath: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  durationSec: number;
  createdAt: string;
}

export type NotificationRelatedType =
  | 'demand'
  | 'bid'
  | 'negotiation'
  | 'buyer_contract'
  | 'farmer_contract'
  | 'milestone'
  | 'payment'
  | 'dispute';

export interface AppNotification {
  id: string;
  userId: string;
  eventType:
    | 'new_demand'
    | 'new_bid'
    | 'bid_invited'
    | 'bid_accepted'
    | 'bid_rejected'
    | 'bid_countered'
    | 'contract_sent'
    | 'contract_signed'
    | 'milestone_updated'
    | 'escrow_funded'
    | 'payment_released'
    | 'dispute_raised'
    | 'dispute_resolved'
    | 'evidence_added'
    | 'change_requested'
    | 'negotiation_offer'
    | 'negotiation_counter'
    | 'negotiation_accepted'
    | 'negotiation_rejected'
    | 'negotiation_withdrawn'
    | 'negotiation_expiring'
    | 'negotiation_expired'
    | 'negotiation_closed'
    | 'farmer_review_needed';
  relatedType?: NotificationRelatedType;
  relatedId?: string;
  params: Record<string, string | number>;
  read: boolean;
  createdAt: string;
}

export interface Rating {
  id: string;
  buyerContractId: string;
  raterUserId: string;
  targetFpoId?: string;
  targetBuyerUserId?: string;
  qualityScore: number;
  onTimeScore: number;
  paymentScore: number;
  comment: string;
  createdAt: string;
}

export interface DatabaseState {
  schemaVersion: number;
  users: User[];
  fpos: FPO[];
  farmers: Farmer[];
  crops: Crop[];
  demands: Demand[];
  supplyEntries: FarmerSupplyEntry[];
  bids: Bid[];
  buyerContracts: BuyerContract[];
  farmerContracts: FarmerContract[];
  contractVersions: ContractVersion[];
  changeRequests: ChangeRequest[];
  milestones: Milestone[];
  shipments: Shipment[];
  payments: Payment[];
  paymentSplits: PaymentSplit[];
  disputes: Dispute[];
  disputeEvidence: DisputeEvidence[];
  stagedEvidenceUploads: StagedEvidenceUpload[];
  voiceNotes: VoiceNote[];
  stagedVoiceNotes: StagedVoiceNote[];
  notifications: AppNotification[];
  ratings: Rating[];
  trustScores: TrustScoreRecord[];
  trustScoreEvents: TrustScoreEvent[];
  mandiPrices: MandiPriceRecord[];
  negotiations: Negotiation[];
  negotiationOffers: NegotiationOffer[];
  negotiationAuditLogs: NegotiationAuditEntry[];
  smsDeliveryLog: SmsNotificationLog[];
  idempotencyLog?: Record<
    string,
    {
      status: number;
      body: Record<string, unknown>;
      serverTimestamp: string;
      userId: string;
    }
  >;
}

export interface BuyerSummary {
  id: string;
  fullName: string;
  nameEn: string;
  nameHi: string;
  nameTe: string;
  organizationName?: string;
  organizationNameHi?: string;
  organizationNameTe?: string;
  district: string;
  districtHi: string;
  districtTe: string;
  state: string;
  stateHi: string;
  stateTe: string;
  trustScore: number;
  completedContracts: number;
  verified: boolean;
}

export interface WorkspacePayload {
  user: PublicUser;
  crops: Crop[];
  fpos: FPO[];
  farmers: Farmer[];
  demands: Demand[];
  supplyEntries: FarmerSupplyEntry[];
  bids: Bid[];
  buyerContracts: BuyerContract[];
  farmerContracts: FarmerContract[];
  contractVersions: ContractVersion[];
  changeRequests: ChangeRequest[];
  milestones: Milestone[];
  shipments: Shipment[];
  payments: Payment[];
  paymentSplits: PaymentSplit[];
  disputes: Dispute[];
  disputeEvidence: DisputeEvidence[];
  voiceNotes: VoiceNote[];
  notifications: AppNotification[];
  ratings: Rating[];
  trustScores: TrustScoreRecord[];
  trustScoreEvents: TrustScoreEvent[];
  mandiPrices: MandiPriceRecord[];
  negotiations: Negotiation[];
  negotiationOffers: NegotiationOffer[];
  negotiationAuditLogs: NegotiationAuditEntry[];
  fpoDemandMatches?: FpoDemandMatch[];
  buyers: BuyerSummary[];
  allUsers?: PublicUser[];
}
