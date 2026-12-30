import {
  AGMARKNET_COMMODITY_MAP,
  CROP_MSP_PER_QUINTAL,
  MANDI_CACHE_TTL_MS,
} from '../src/shared/matchingConfig.ts';
import type { DatabaseState, MandiPriceRecord } from '../src/shared/types.ts';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function createDemoMandiPrices(): MandiPriceRecord[] {
  const dateStr = todayIso();
  const now = new Date().toISOString();
  return [
    {
      id: 'mandi-rice-miryalaguda',
      cropSlug: 'rice',
      commodity: 'Paddy (Sona Masoori / Common)',
      state: 'Telangana',
      stateHi: 'तेलंगाना',
      stateTe: 'తెలంగాణ',
      district: 'Nalgonda',
      districtHi: 'नलगोंडा',
      districtTe: 'నల్గొండ',
      mandiName: 'Miryalaguda Market Yard',
      mandiNameHi: 'मिर्यालगुडा मंडी यार्ड',
      mandiNameTe: 'మిర్యాలగూడ మార్కెట్ యార్డ్',
      minPricePerQuintal: 2780,
      maxPricePerQuintal: 3250,
      modalPricePerQuintal: 3050,
      mspPerQuintal: CROP_MSP_PER_QUINTAL.rice,
      priceDate: dateStr,
      fetchedAt: now,
      source: 'demo',
    },
    {
      id: 'mandi-rice-guntur',
      cropSlug: 'rice',
      commodity: 'Paddy (Sona Masoori / Common)',
      state: 'Andhra Pradesh',
      stateHi: 'आंध्र प्रदेश',
      stateTe: 'ఆంధ్రప్రదేశ్',
      district: 'Guntur',
      districtHi: 'गुंटूर',
      districtTe: 'గుంటూరు',
      mandiName: 'Tenali Rice Mandi',
      mandiNameHi: 'तेनाली चावल मंडी',
      mandiNameTe: 'తెనాలి వరి మార్కెట్',
      minPricePerQuintal: 2740,
      maxPricePerQuintal: 3180,
      modalPricePerQuintal: 2980,
      mspPerQuintal: CROP_MSP_PER_QUINTAL.rice,
      priceDate: dateStr,
      fetchedAt: now,
      source: 'demo',
    },
    {
      id: 'mandi-chilli-guntur',
      cropSlug: 'chilli',
      commodity: 'Dry Chillies (Teja S-17)',
      state: 'Andhra Pradesh',
      stateHi: 'आंध्र प्रदेश',
      stateTe: 'ఆంధ్రప్రదేశ్',
      district: 'Guntur',
      districtHi: 'गुंटूर',
      districtTe: 'గుంటూరు',
      mandiName: 'Guntur Mirchi Yard',
      mandiNameHi: 'गुंटूर मिर्ची यार्ड',
      mandiNameTe: 'గుంటూరు మిర్చి యార్డ్',
      minPricePerQuintal: 14800,
      maxPricePerQuintal: 17600,
      modalPricePerQuintal: 16800,
      priceDate: dateStr,
      fetchedAt: now,
      source: 'demo',
    },
    {
      id: 'mandi-tomato-hyderabad',
      cropSlug: 'tomato',
      commodity: 'Tomato',
      state: 'Telangana',
      stateHi: 'तेलंगाना',
      stateTe: 'తెలంగాణ',
      district: 'Hyderabad',
      districtHi: 'हैदराबाद',
      districtTe: 'హైదరాబాద్',
      mandiName: 'Bowenpally Market Yard',
      mandiNameHi: 'बोवेनपल्ली मंडी यार्ड',
      mandiNameTe: 'బోయిన్‌పల్లి మార్కెట్ యార్డ్',
      minPricePerQuintal: 1450,
      maxPricePerQuintal: 2100,
      modalPricePerQuintal: 1780,
      priceDate: dateStr,
      fetchedAt: now,
      source: 'demo',
    },
    {
      id: 'mandi-wheat-warangal',
      cropSlug: 'wheat',
      commodity: 'Wheat (Lokwan)',
      state: 'Telangana',
      stateHi: 'तेलंगाना',
      stateTe: 'తెలంగాణ',
      district: 'Warangal',
      districtHi: 'वारंगल',
      districtTe: 'వరంగల్',
      mandiName: 'Warangal Enamamula Mandi',
      mandiNameHi: 'वारंगल एनामामुला मंडी',
      mandiNameTe: 'వరంగల్ ఎనుమాముల మార్కెట్',
      minPricePerQuintal: 2450,
      maxPricePerQuintal: 2820,
      modalPricePerQuintal: 2660,
      mspPerQuintal: CROP_MSP_PER_QUINTAL.wheat,
      priceDate: dateStr,
      fetchedAt: now,
      source: 'demo',
    },
    {
      id: 'mandi-onion-kurnool',
      cropSlug: 'onion',
      commodity: 'Onion (Red)',
      state: 'Telangana',
      stateHi: 'तेलंगाना',
      stateTe: 'తెలంగాణ',
      district: 'Hyderabad',
      districtHi: 'हैदराबाद',
      districtTe: 'హైదరాబాద్',
      mandiName: 'Malakpet Onion Market',
      mandiNameHi: 'मलकपेट प्याज मंडी',
      mandiNameTe: 'మలక్‌పేట్ ఉల్లి మార్కెట్',
      minPricePerQuintal: 1950,
      maxPricePerQuintal: 2550,
      modalPricePerQuintal: 2290,
      priceDate: dateStr,
      fetchedAt: now,
      source: 'demo',
    },
  ];
}

/**
 * Refresh cached mandi prices server-side via data.gov.in Agmarknet API when DATA_GOV_IN_API_KEY is configured.
 * Never calls external API from the browser.
 */
export async function refreshMandiPricesIfNeeded(db: DatabaseState, force = false): Promise<boolean> {
  if (!db.mandiPrices || db.mandiPrices.length === 0) {
    db.mandiPrices = createDemoMandiPrices();
  }

  const apiKey = process.env.DATA_GOV_IN_API_KEY;
  if (!apiKey) {
    return false;
  }

  const newestFetch = db.mandiPrices.reduce(
    (max, r) => Math.max(max, new Date(r.fetchedAt).getTime() || 0),
    0
  );
  if (!force && Date.now() - newestFetch < MANDI_CACHE_TTL_MS) {
    return false;
  }

  const updated: MandiPriceRecord[] = [];
  const datasetId = '9ef84268-d588-465a-a308-a864a43d0b70';

  for (const [cropSlug, commodityName] of Object.entries(AGMARKNET_COMMODITY_MAP)) {
    try {
      const url = new URL(`https://api.data.gov.in/resource/${datasetId}`);
      url.searchParams.set('api-key', apiKey);
      url.searchParams.set('format', 'json');
      url.searchParams.set('limit', '5');
      url.searchParams.set('filters[commodity]', commodityName);
      url.searchParams.set('filters[state]', 'Telangana');

      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(6000) });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        records?: Array<{
          state?: string;
          district?: string;
          market?: string;
          commodity?: string;
          arrival_date?: string;
          min_price?: string;
          max_price?: string;
          modal_price?: string;
        }>;
      };
      const first = json.records?.[0];
      if (!first || !first.modal_price) continue;

      const modal = Number(first.modal_price);
      if (!Number.isFinite(modal) || modal <= 0) continue;

      updated.push({
        id: `agm-${cropSlug}-${first.market || 'yard'}`.toLowerCase().replace(/[^a-z0-9-]/g, '-'),
        cropSlug,
        commodity: first.commodity || commodityName,
        state: first.state || 'Telangana',
        stateHi: first.state === 'Andhra Pradesh' ? 'आंध्र प्रदेश' : 'तेलंगाना',
        stateTe: first.state === 'Andhra Pradesh' ? 'ఆంధ్రప్రదేశ్' : 'తెలంగాణ',
        district: first.district || 'Hyderabad',
        districtHi: first.district || 'हैदराबाद',
        districtTe: first.district || 'హైదరాబాద్',
        mandiName: first.market || 'Market Yard',
        mandiNameHi: first.market || 'मंडी यार्ड',
        mandiNameTe: first.market || 'మార్కెట్ యార్డ్',
        minPricePerQuintal: Number(first.min_price || modal),
        maxPricePerQuintal: Number(first.max_price || modal),
        modalPricePerQuintal: modal,
        mspPerQuintal: CROP_MSP_PER_QUINTAL[cropSlug] || undefined,
        priceDate: first.arrival_date || todayIso(),
        fetchedAt: new Date().toISOString(),
        source: 'agmarknet',
      });
    } catch {
      // Keep last cached row and mark stale
    }
  }

  if (updated.length > 0) {
    // Merge updated records with fallback for any crop missing from upstream response
    const bySlug = new Map<string, MandiPriceRecord>(
      db.mandiPrices.map((p) => [p.cropSlug, { ...p, isStale: true }]),
    );
    for (const u of updated) {
      bySlug.set(u.cropSlug, u);
    }
    db.mandiPrices = Array.from(bySlug.values());
    return true;
  }

  // Mark existing cache as stale when upstream failed
  db.mandiPrices = db.mandiPrices.map((p) => ({ ...p, isStale: true }));
  return true;
}
