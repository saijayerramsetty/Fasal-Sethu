import { findNearestCoords, haversineKm } from '../src/shared/constants.ts';
import { MATCHING_WEIGHTS } from '../src/shared/matchingConfig.ts';
import type {
  DatabaseState,
  Demand,
  DemandMatchReason,
  DemandMatchResult,
  DemandMatchSuggestion,
  FPO,
  FpoDemandMatch,
} from '../src/shared/types.ts';

function getFpoAvailableTonnes(db: DatabaseState, fpo: FPO, demand: Demand, cropSlug: string): number {
  const declared = db.supplyEntries
    .filter((s) => s.fpoId === fpo.id && s.demandId === demand.id && s.status !== 'dropped')
    .reduce((sum, s) => sum + (s.declaredTonnes > 0 ? s.declaredTonnes : s.requestedTonnes), 0);
  const baseCap = fpo.capacityTonnesPerCrop?.[cropSlug] ?? 0;
  return Math.max(declared, baseCap);
}

function scoreFpoForDemand(
  db: DatabaseState,
  fpo: FPO,
  demand: Demand
): {
  score: number;
  availableTonnes: number;
  distanceKm: number;
  reasons: DemandMatchReason[];
} | null {
  const crop = db.crops.find((c) => c.id === demand.cropId);
  const cropSlug = crop?.slug || '';
  // Hard filter: FPO must handle this crop
  if (!fpo.supportedCrops.includes(cropSlug)) return null;

  const availableTonnes = getFpoAvailableTonnes(db, fpo, demand, cropSlug);
  const demandCoords = findNearestCoords(demand.deliveryLocation || demand.district || 'hyderabad');
  const fpoCoords = findNearestCoords(fpo.district);
  const distanceKm = haversineKm(fpoCoords, demandCoords);

  // Sub-scores (0..100)
  const capacityScore = Math.min(100, Math.round((availableTonnes / Math.max(1, demand.quantityTonnes)) * 100));
  const trackScore = Math.round(fpo.trustScore * 0.65 + fpo.onTimeDeliveryRate * 0.35);
  const distanceScore = Math.max(15, Math.min(100, Math.round(100 - (distanceKm / 400) * 85)));
  // Typical margin fit (lower visible margin fits buyer budget better)
  const priceFitScore = Math.max(50, Math.min(100, Math.round(100 - Math.max(0, fpo.typicalMarginPercent - 3) * 12)));

  const score = Math.round(
    capacityScore * MATCHING_WEIGHTS.capacity +
      trackScore * MATCHING_WEIGHTS.trackRecord +
      distanceScore * MATCHING_WEIGHTS.distance +
      priceFitScore * MATCHING_WEIGHTS.priceFit
  );

  const reasons: DemandMatchReason[] = [
    {
      key: 'canSupply',
      params: {
        avail: Math.min(availableTonnes, demand.quantityTonnes),
        total: demand.quantityTonnes,
      },
    },
    {
      key: 'distanceKm',
      params: { km: distanceKm },
    },
    {
      key: 'onTimeRecord',
      params: { pct: fpo.onTimeDeliveryRate },
    },
  ];

  return {
    score: Math.max(0, Math.min(100, score)),
    availableTonnes,
    distanceKm,
    reasons,
  };
}

export function computeDemandMatches(db: DatabaseState, demandId: string): DemandMatchResult | null {
  const demand = db.demands.find((d) => d.id === demandId);
  if (!demand) return null;

  const invitedSet = new Set(demand.invitedFpoIds || []);
  const suggestions: DemandMatchSuggestion[] = [];

  for (const fpo of db.fpos) {
    const scored = scoreFpoForDemand(db, fpo, demand);
    if (!scored) continue;
    suggestions.push({
      fpoId: fpo.id,
      fpoName: fpo.nameEn,
      fpoNameHi: fpo.nameHi,
      fpoNameTe: fpo.nameTe,
      district: fpo.district,
      districtHi: fpo.districtHi,
      districtTe: fpo.districtTe,
      state: fpo.state,
      stateHi: fpo.stateHi,
      stateTe: fpo.stateTe,
      matchScore: scored.score,
      availableTonnes: scored.availableTonnes,
      distanceKm: scored.distanceKm,
      trustScore: fpo.trustScore,
      completedContracts: fpo.completedContracts,
      onTimeRate: fpo.onTimeDeliveryRate,
      reasons: scored.reasons,
      invited: invitedSet.has(fpo.id),
    });
  }

  suggestions.sort((a, b) => b.matchScore - a.matchScore);

  // If no single FPO covers the full required quantity, suggest the best combination
  const singleCovers = suggestions.some((s) => s.availableTonnes >= demand.quantityTonnes);
  let comboSuggestion: DemandMatchResult['comboSuggestion'];
  if (!singleCovers && suggestions.length >= 2) {
    let remaining = demand.quantityTonnes;
    const items: NonNullable<DemandMatchResult['comboSuggestion']>['items'] = [];
    for (const s of suggestions) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, s.availableTonnes);
      if (take <= 0) continue;
      items.push({
        fpoId: s.fpoId,
        fpoName: s.fpoName,
        fpoNameHi: s.fpoNameHi,
        fpoNameTe: s.fpoNameTe,
        tonnes: take,
      });
      remaining -= take;
    }
    if (items.length >= 2) {
      comboSuggestion = {
        items,
        totalTonnes: items.reduce((sum, i) => sum + i.tonnes, 0),
      };
    }
  }

  return { demandId, suggestions, comboSuggestion };
}

export function computeFpoDemandMatches(db: DatabaseState, fpoId: string): FpoDemandMatch[] {
  const fpo = db.fpos.find((f) => f.id === fpoId);
  if (!fpo) return [];
  const results: FpoDemandMatch[] = [];
  for (const demand of db.demands) {
    const scored = scoreFpoForDemand(db, fpo, demand);
    if (!scored) continue;
    results.push({
      demandId: demand.id,
      matchScore: scored.score,
      isGoodMatch: scored.score >= 72,
      distanceKm: scored.distanceKm,
      availableTonnes: scored.availableTonnes,
      reasons: scored.reasons,
    });
  }
  results.sort((a, b) => b.matchScore - a.matchScore);
  return results;
}
