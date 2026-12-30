// Configurable weights for Trust Score (0–100) and Smart FPO–Demand Matching.

export const TRUST_SCORE_MIN_CONTRACTS = 3;

export const TRUST_WEIGHTS = {
  fpo: {
    onTimeDelivery: 0.4,
    qualityMatch: 0.3,
    quantityFulfilled: 0.2,
    disputeRecord: 0.1,
  },
  buyer: {
    onTimePayment: 0.5,
    fairQualityAcceptance: 0.25,
    disputeRecord: 0.15,
    contractCompletion: 0.1,
  },
  farmer: {
    quantityDelivered: 0.4,
    qualityMatch: 0.3,
    onTimeReadiness: 0.2,
    noSideSelling: 0.1,
  },
} as const;

export const MATCHING_WEIGHTS = {
  capacity: 0.3,
  trackRecord: 0.3,
  distance: 0.25,
  priceFit: 0.15,
} as const;

export const MANDI_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // Refresh daily

// Configurable two-way bid negotiation defaults
export const NEGOTIATION_MAX_ROUNDS = 5;
export const NEGOTIATION_OFFER_EXPIRY_HOURS = 48;
export const NEGOTIATION_EXPIRY_WARNING_HOURS = 6;
export const DEFAULT_MIN_FPO_MARGIN_PERCENT = 3.0;

// Reference coordinates (lat, lng) for Telangana & Andhra Pradesh locations
export const LOCATION_COORDS: Record<string, { lat: number; lng: number }> = {
  hyderabad: { lat: 17.385, lng: 78.4867 },
  nacharam: { lat: 17.433, lng: 78.567 },
  patancheru: { lat: 17.5326, lng: 78.2648 },
  bowenpally: { lat: 17.4685, lng: 78.4748 },
  nalgonda: { lat: 17.0575, lng: 79.2684 },
  miryalaguda: { lat: 16.8741, lng: 79.5625 },
  suryapet: { lat: 17.1313, lng: 79.6236 },
  devarakonda: { lat: 16.696, lng: 78.9325 },
  haliya: { lat: 16.759, lng: 79.318 },
  choutuppal: { lat: 17.251, lng: 78.898 },
  guntur: { lat: 16.3067, lng: 80.4365 },
  tenali: { lat: 16.2428, lng: 80.64 },
  warangal: { lat: 17.9689, lng: 79.5941 },
  jangaon: { lat: 17.7219, lng: 79.1528 },
  vijayawada: { lat: 16.5062, lng: 80.648 },
  khammam: { lat: 17.2473, lng: 80.1514 },
  kurnool: { lat: 15.8281, lng: 78.0373 },
};

// Government of India MSP reference prices (₹ per quintal, Kharif/Rabi indicative benchmark)
export const CROP_MSP_PER_QUINTAL: Record<string, number> = {
  rice: 2300,
  wheat: 2275,
  tomato: 0, // No notified MSP for perishables
  onion: 0,
  chilli: 0,
};

export const AGMARKNET_COMMODITY_MAP: Record<string, string> = {
  rice: 'Paddy(Dhan)(Common)',
  wheat: 'Wheat',
  tomato: 'Tomato',
  onion: 'Onion',
  chilli: 'Dry Chillies',
};
