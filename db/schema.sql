-- Fasal Setu — PostgreSQL / Supabase Relational Schema (v2)
-- Supports full EN/HI/TE localization, demo flags, 0–100 trust scores + event log, and cached Agmarknet mandi prices.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TYPE user_role AS ENUM ('buyer', 'fpo', 'farmer', 'admin');
CREATE TYPE lang_code AS ENUM ('en', 'hi', 'te');
CREATE TYPE demand_status AS ENUM ('open', 'partially_filled', 'fulfilled', 'closed', 'cancelled');
CREATE TYPE bid_status AS ENUM ('submitted', 'negotiating', 'accepted', 'rejected');
CREATE TYPE contract_status AS ENUM ('draft', 'sent', 'accepted', 'active', 'completed', 'disputed');
CREATE TYPE milestone_stage AS ENUM (
  'contract_signed',
  'stock_ready',
  'harvest',
  'grading',
  'collected',
  'in_transit',
  'delivered'
);
CREATE TYPE escrow_status AS ENUM ('pending', 'funded', 'released', 'disputed');
CREATE TYPE dispute_status AS ENUM ('open', 'in_review', 'resolved');

CREATE TABLE fpos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name_en TEXT NOT NULL,
  name_hi TEXT NOT NULL,
  name_te TEXT NOT NULL,
  registration_number TEXT UNIQUE,
  district_en TEXT NOT NULL,
  district_hi TEXT NOT NULL,
  district_te TEXT NOT NULL,
  state_en TEXT NOT NULL,
  state_hi TEXT NOT NULL,
  state_te TEXT NOT NULL,
  contact_name_en TEXT,
  contact_name_hi TEXT,
  contact_name_te TEXT,
  supported_crops TEXT[] NOT NULL DEFAULT '{}',
  typical_margin_percent NUMERIC(5,2) NOT NULL DEFAULT 4.0,
  on_time_delivery_rate NUMERIC(5,2) NOT NULL DEFAULT 92.0,
  completed_contracts INTEGER NOT NULL DEFAULT 0,
  trust_score NUMERIC(5,2) NOT NULL DEFAULT 80,
  verified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  phone TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name_en TEXT NOT NULL,
  name_hi TEXT NOT NULL,
  name_te TEXT NOT NULL,
  organization_name_en TEXT,
  organization_name_hi TEXT,
  organization_name_te TEXT,
  district_en TEXT,
  district_hi TEXT,
  district_te TEXT,
  state_en TEXT,
  state_hi TEXT,
  state_te TEXT,
  village_en TEXT,
  village_hi TEXT,
  village_te TEXT,
  role user_role NOT NULL,
  preferred_language lang_code NOT NULL DEFAULT 'en',
  fpo_id UUID REFERENCES fpos(id),
  avatar_url TEXT,
  verified BOOLEAN NOT NULL DEFAULT false,
  completed_contracts INTEGER NOT NULL DEFAULT 0,
  trust_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE farmers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  fpo_id UUID NOT NULL REFERENCES fpos(id) ON DELETE CASCADE,
  name_en TEXT NOT NULL,
  name_hi TEXT NOT NULL,
  name_te TEXT NOT NULL,
  village_en TEXT NOT NULL,
  village_hi TEXT NOT NULL,
  village_te TEXT NOT NULL,
  district_en TEXT NOT NULL,
  district_hi TEXT NOT NULL,
  district_te TEXT NOT NULL,
  state_en TEXT NOT NULL,
  state_hi TEXT NOT NULL,
  state_te TEXT NOT NULL,
  phone TEXT,
  land_acres NUMERIC(6,2) NOT NULL CHECK (land_acres > 0),
  primary_crops TEXT[] NOT NULL DEFAULT '{}',
  preferred_language lang_code NOT NULL DEFAULT 'te',
  completed_contracts INTEGER NOT NULL DEFAULT 0,
  trust_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE crops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name_en TEXT NOT NULL,
  name_hi TEXT NOT NULL,
  name_te TEXT NOT NULL,
  default_variety_en TEXT,
  default_variety_hi TEXT,
  default_variety_te TEXT,
  unit TEXT NOT NULL DEFAULT 'tonne'
);

CREATE TABLE demands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  buyer_user_id UUID NOT NULL REFERENCES users(id),
  crop_id UUID NOT NULL REFERENCES crops(id),
  variety_en TEXT NOT NULL,
  variety_hi TEXT NOT NULL,
  variety_te TEXT NOT NULL,
  quantity_tonnes NUMERIC(10,2) NOT NULL CHECK (quantity_tonnes > 0),
  min_partial_tonnes NUMERIC(10,2) NOT NULL CHECK (min_partial_tonnes > 0),
  grade TEXT NOT NULL,
  offered_price_per_tonne NUMERIC(12,2) NOT NULL CHECK (offered_price_per_tonne > 0),
  delivery_location_en TEXT NOT NULL,
  delivery_location_hi TEXT NOT NULL,
  delivery_location_te TEXT NOT NULL,
  delivery_date DATE NOT NULL,
  bid_deadline DATE NOT NULL,
  notes TEXT DEFAULT '',
  status demand_status NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE trust_scores (
  entity_id TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('fpo', 'buyer', 'farmer')),
  score NUMERIC(5,2) NOT NULL CHECK (score BETWEEN 0 AND 100),
  completed_contracts INTEGER NOT NULL DEFAULT 0,
  breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_id, entity_type)
);

CREATE TABLE trust_score_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('fpo', 'buyer', 'farmer')),
  delta NUMERIC(5,2) NOT NULL,
  event_key TEXT NOT NULL,
  params JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE mandi_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crop_slug TEXT NOT NULL,
  commodity TEXT NOT NULL,
  state_en TEXT NOT NULL,
  state_hi TEXT NOT NULL,
  state_te TEXT NOT NULL,
  district_en TEXT NOT NULL,
  district_hi TEXT NOT NULL,
  district_te TEXT NOT NULL,
  mandi_name_en TEXT NOT NULL,
  mandi_name_hi TEXT NOT NULL,
  mandi_name_te TEXT NOT NULL,
  min_price_per_quintal NUMERIC(10,2) NOT NULL,
  max_price_per_quintal NUMERIC(10,2) NOT NULL,
  modal_price_per_quintal NUMERIC(10,2) NOT NULL,
  msp_per_quintal NUMERIC(10,2),
  price_date DATE NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source TEXT NOT NULL DEFAULT 'demo' CHECK (source IN ('agmarknet', 'demo'))
);

CREATE TABLE buyer_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_code TEXT UNIQUE NOT NULL,
  demand_id UUID NOT NULL REFERENCES demands(id),
  buyer_user_id UUID NOT NULL REFERENCES users(id),
  fpo_id UUID NOT NULL REFERENCES fpos(id),
  quantity_tonnes NUMERIC(10,2) NOT NULL CHECK (quantity_tonnes > 0),
  buyer_price_per_tonne NUMERIC(12,2) NOT NULL,
  fpo_margin_percent NUMERIC(5,2) NOT NULL DEFAULT 4.0,
  platform_fee_percent NUMERIC(5,2) NOT NULL DEFAULT 1.5,
  grade TEXT NOT NULL,
  delivery_location_en TEXT NOT NULL,
  delivery_location_hi TEXT NOT NULL,
  delivery_location_te TEXT NOT NULL,
  delivery_date DATE NOT NULL,
  status contract_status NOT NULL DEFAULT 'draft',
  buyer_accepted_at TIMESTAMPTZ,
  fpo_accepted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE farmer_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_code TEXT UNIQUE NOT NULL,
  buyer_contract_id UUID REFERENCES buyer_contracts(id) ON DELETE SET NULL,
  demand_id UUID NOT NULL REFERENCES demands(id),
  fpo_id UUID NOT NULL REFERENCES fpos(id),
  farmer_id UUID NOT NULL REFERENCES farmers(id),
  quantity_tonnes NUMERIC(10,2) NOT NULL CHECK (quantity_tonnes > 0),
  price_per_tonne NUMERIC(12,2) NOT NULL CHECK (price_per_tonne > 0),
  grade TEXT NOT NULL,
  collection_date DATE NOT NULL,
  collection_time TEXT DEFAULT '08:00 AM',
  collection_place_en TEXT,
  collection_place_hi TEXT,
  collection_place_te TEXT,
  advance_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status contract_status NOT NULL DEFAULT 'sent',
  farmer_accepted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- Two-way Bid Negotiation Gateway (Single Source of Truth)
-- ============================================================
CREATE TYPE negotiation_status AS ENUM ('open', 'agreed', 'closed', 'expired');
CREATE TYPE negotiation_offer_status AS ENUM ('pending', 'countered', 'accepted', 'rejected', 'withdrawn', 'expired');

CREATE TABLE negotiations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bid_id UUID UNIQUE NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  status negotiation_status NOT NULL DEFAULT 'open',
  current_round INTEGER NOT NULL DEFAULT 1,
  max_rounds INTEGER NOT NULL DEFAULT 5,
  offer_expiry_hours INTEGER NOT NULL DEFAULT 48,
  awaiting_role TEXT CHECK (awaiting_role IN ('buyer', 'fpo')),
  last_offer_id UUID,
  agreed_offer_id UUID,
  requires_farmer_review BOOLEAN NOT NULL DEFAULT false,
  farmer_review_acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE negotiation_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  negotiation_id UUID NOT NULL REFERENCES negotiations(id) ON DELETE CASCADE,
  bid_id UUID NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  round INTEGER NOT NULL CHECK (round >= 1),
  from_role TEXT NOT NULL CHECK (from_role IN ('buyer', 'fpo')),
  from_user_id UUID NOT NULL REFERENCES users(id),
  price_per_tonne NUMERIC(12,2) NOT NULL CHECK (price_per_tonne > 0),
  quantity_tonnes NUMERIC(10,2) NOT NULL CHECK (quantity_tonnes > 0),
  delivery_date DATE NOT NULL,
  reason_code TEXT NOT NULL,
  note TEXT DEFAULT '',
  status negotiation_offer_status NOT NULL DEFAULT 'pending',
  expires_at TIMESTAMPTZ NOT NULL,
  expiry_warning_sent BOOLEAN NOT NULL DEFAULT false,
  client_request_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE negotiation_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  negotiation_id UUID NOT NULL REFERENCES negotiations(id) ON DELETE CASCADE,
  bid_id UUID NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  offer_id UUID REFERENCES negotiation_offers(id),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  actor_role user_role NOT NULL,
  action TEXT NOT NULL,
  summary_key TEXT NOT NULL,
  params JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enforce only one pending offer per negotiation at the DB level
CREATE UNIQUE INDEX idx_negotiation_single_pending
  ON negotiation_offers(negotiation_id)
  WHERE status = 'pending';

-- Row-Level Security: only the bid's buyer, the bid's FPO, and admins can access
ALTER TABLE negotiations ENABLE ROW LEVEL SECURITY;
ALTER TABLE negotiation_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE negotiation_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY negotiations_participant_read ON negotiations FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM bids b
      JOIN demands d ON d.id = b.demand_id
      JOIN users u ON u.id = auth.uid()
      WHERE b.id = negotiations.bid_id
        AND (u.role = 'admin' OR d.buyer_user_id = u.id OR (u.role = 'fpo' AND u.fpo_id = b.fpo_id))
    )
  );

CREATE POLICY negotiation_offers_participant_read ON negotiation_offers FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM bids b
      JOIN demands d ON d.id = b.demand_id
      JOIN users u ON u.id = auth.uid()
      WHERE b.id = negotiation_offers.bid_id
        AND (u.role = 'admin' OR d.buyer_user_id = u.id OR (u.role = 'fpo' AND u.fpo_id = b.fpo_id))
    )
  );

-- ============================================================
-- Dispute Evidence Table (private storage paths + signed URLs)
-- ============================================================
CREATE TABLE dispute_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id UUID NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  file_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  caption TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE dispute_evidence ENABLE ROW LEVEL SECURITY;

CREATE POLICY dispute_evidence_participant_read ON dispute_evidence FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM disputes disp
      JOIN buyer_contracts bc ON bc.id = disp.buyer_contract_id
      JOIN users u ON u.id = auth.uid()
      WHERE disp.id = dispute_evidence.dispute_id
        AND (
          u.role = 'admin'
          OR bc.buyer_user_id = u.id
          OR (u.role = 'fpo' AND u.fpo_id = bc.fpo_id)
          OR disp.raised_by_user_id = u.id
        )
    )
  );

CREATE POLICY dispute_evidence_participant_insert ON dispute_evidence FOR INSERT
  WITH CHECK (
    uploaded_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM disputes disp
      JOIN buyer_contracts bc ON bc.id = disp.buyer_contract_id
      JOIN users u ON u.id = auth.uid()
      WHERE disp.id = dispute_evidence.dispute_id
        AND (bc.buyer_user_id = u.id OR (u.role = 'fpo' AND u.fpo_id = bc.fpo_id))
    )
  );

-- Private storage bucket policy reference (dispute-evidence bucket must be private)
-- CREATE POLICY "dispute_evidence_storage_read" ON storage.objects FOR SELECT
--   USING (bucket_id = 'dispute-evidence' AND EXISTS (
--     SELECT 1 FROM dispute_evidence de WHERE de.file_path = storage.objects.name
--   ));

-- Structured Notification Center fields
-- ALTER TABLE notifications ADD COLUMN IF NOT EXISTS related_type TEXT;
-- ALTER TABLE notifications ADD COLUMN IF NOT EXISTS related_id TEXT;
-- ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT false;

-- ============================================================
-- Private Voice Notes Table (private storage paths + signed URLs)
-- ============================================================
CREATE TABLE voice_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL CHECK (target_type IN ('dispute', 'supply_entry', 'change_request', 'negotiation_offer', 'milestone')),
  target_id TEXT NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  file_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  duration_sec NUMERIC(6,2) NOT NULL DEFAULT 0,
  client_request_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_voice_notes_target ON voice_notes(target_type, target_id);
ALTER TABLE voice_notes ENABLE ROW LEVEL SECURITY;

-- Private storage bucket policy reference (voice-notes bucket must be private; access via viewer-bound signed URLs)
-- CREATE POLICY "voice_notes_owner_insert" ON voice_notes FOR INSERT WITH CHECK (uploaded_by = auth.uid());
