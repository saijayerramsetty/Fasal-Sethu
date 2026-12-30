import { LOCATION_COORDS, TRUST_SCORE_MIN_CONTRACTS } from './matchingConfig.ts';
import type { Crop, LangCode, MandiPriceRecord, MilestoneStage, TrustTier } from './types.ts';

export const PLATFORM_FEE_PERCENT = 1.5;
export const DEFAULT_FPO_MARGIN_PERCENT = 4.0;
export const MOCK_OTP_CODE = '123456';

export const MILESTONE_ORDER: MilestoneStage[] = [
  'contract_signed',
  'stock_ready',
  'harvest',
  'grading',
  'collected',
  'in_transit',
  'delivered',
];

export const LANGUAGES: Array<{ code: LangCode; nativeLabel: string; speechLocale: string }> = [
  { code: 'en', nativeLabel: 'English', speechLocale: 'en-IN' },
  { code: 'hi', nativeLabel: 'हिन्दी', speechLocale: 'hi-IN' },
  { code: 'te', nativeLabel: 'తెలుగు', speechLocale: 'te-IN' },
];

/**
 * Retrieve localized field value (e.g. `nameHi` / `nameTe` / `nameEn`) with clean English fallback.
 */
export function getLocalized(
  entity: unknown,
  field: string,
  lang: LangCode
): string {
  if (!entity || typeof entity !== 'object') return '—';
  const rec = entity as Record<string, unknown>;
  const cap = lang === 'hi' ? 'Hi' : lang === 'te' ? 'Te' : 'En';
  const localizedVal = rec[`${field}${cap}`];
  if (typeof localizedVal === 'string' && localizedVal.trim().length > 0) {
    return localizedVal;
  }
  const enVal = rec[`${field}En`];
  if (typeof enVal === 'string' && enVal.trim().length > 0) return enVal;
  const baseVal = rec[field];
  if (typeof baseVal === 'string' && baseVal.trim().length > 0) return baseVal;
  return '—';
}

export function getCropName(crop: Crop | undefined, lang: LangCode): string {
  if (!crop) return '—';
  return getLocalized(crop, 'name', lang);
}

export function localizeGrade(grade: string, lang: LangCode): string {
  const map: Record<string, Record<LangCode, string>> = {
    'Grade A': { en: 'Grade A', hi: 'ग्रेड A', te: 'గ్రేడ్ A' },
    'Grade B': { en: 'Grade B', hi: 'ग्रेड B', te: 'గ్రేడ్ B' },
    'Export Grade': { en: 'Export Grade', hi: 'निर्यात ग्रेड', te: 'ఎగుమతి గ్రేడ్' },
  };
  return map[grade]?.[lang] || grade;
}

export function localizeTimeOfDay(timeStr: string, lang: LangCode): string {
  if (!timeStr) return '—';
  if (lang === 'en') return timeStr;
  if (lang === 'hi') {
    return timeStr.replace(/\bAM\b/gi, 'सुबह').replace(/\bPM\b/gi, 'दोपहर');
  }
  return timeStr.replace(/\bAM\b/gi, 'ఉదయం').replace(/\bPM\b/gi, 'సాయంత్రం');
}

export function calculatePriceSplit(
  quantityTonnes: number,
  buyerPricePerTonne: number,
  fpoMarginPercent: number,
  platformFeePercent: number = PLATFORM_FEE_PERCENT
) {
  const total = Math.round(quantityTonnes * buyerPricePerTonne);
  const platformFee = Math.round((total * platformFeePercent) / 100);
  const fpoMargin = Math.round((total * fpoMarginPercent) / 100);
  const farmerShare = Math.max(0, total - platformFee - fpoMargin);
  const farmerPricePerTonne = quantityTonnes > 0 ? Math.round(farmerShare / quantityTonnes) : 0;
  return {
    total,
    platformFee,
    fpoMargin,
    farmerShare,
    farmerPricePerTonne,
    farmerSharePercent: total > 0 ? Number(((farmerShare / total) * 100).toFixed(1)) : 0,
  };
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

// Always keep Latin digits (0–9) while translating month names into Hindi/Telugu!
export function formatDate(dateStr: string | undefined, lang: LangCode = 'en'): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const locale = lang === 'hi' ? 'hi-IN-u-nu-latn' : lang === 'te' ? 'te-IN-u-nu-latn' : 'en-IN';
  try {
    return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }
}

export function getTrustTier(score: number, completedContracts: number): TrustTier {
  if (completedContracts < TRUST_SCORE_MIN_CONTRACTS) return 'new';
  if (score >= 85) return 'excellent';
  if (score >= 70) return 'good';
  if (score >= 50) return 'fair';
  return 'needs_attention';
}

export function getTrustTone(tier: TrustTier): string {
  switch (tier) {
    case 'excellent':
      return 'bg-[#ECFDF5] text-[#166534] border-[#166534]/20';
    case 'good':
      return 'bg-[#EFF6FF] text-[#1E4E79] border-[#1E4E79]/20';
    case 'fair':
      return 'bg-[#FEF7EC] text-[#9A5B13] border-[#9A5B13]/20';
    case 'needs_attention':
      return 'bg-[#FEF2F2] text-[#991B1B] border-[#991B1B]/20';
    default:
      return 'bg-[#EFEDE7] text-[#536058] border-[#D4D0C5]';
  }
}

export function quintalToTonne(pricePerQuintal: number): number {
  return Math.round(pricePerQuintal * 10);
}

export function compareContractToMandi(
  contractPricePerTonne: number,
  mandi: MandiPriceRecord | undefined
): {
  status: 'above' | 'near' | 'below';
  diffPercent: number;
  mandiPerTonne: number;
  mandiPerQuintal: number;
} | null {
  if (!mandi || mandi.modalPricePerQuintal <= 0) return null;
  const mandiPerTonne = quintalToTonne(mandi.modalPricePerQuintal);
  const diffPercent = Number((((contractPricePerTonne - mandiPerTonne) / mandiPerTonne) * 100).toFixed(1));
  const status = diffPercent > 3 ? 'above' : diffPercent < -3 ? 'below' : 'near';
  return {
    status,
    diffPercent,
    mandiPerTonne,
    mandiPerQuintal: mandi.modalPricePerQuintal,
  };
}

export function findNearestCoords(text: string): { lat: number; lng: number } {
  const lower = (text || '').toLowerCase();
  for (const [key, coords] of Object.entries(LOCATION_COORDS)) {
    if (lower.includes(key)) return coords;
  }
  return LOCATION_COORDS.hyderabad;
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h =
    s1 * s1 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * s2 * s2;
  return Math.max(5, Math.round(R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))));
}
