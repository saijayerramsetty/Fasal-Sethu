-- Fasal Setu — Representative Seed SQL (PostgreSQL / Supabase)
-- Mirrors the realistic seed dataset loaded automatically by server.ts.

INSERT INTO crops (slug, name_en, name_hi, name_te, default_variety, unit) VALUES
  ('rice', 'Rice (Paddy)', 'धान (चावल)', 'వరి (బియ్యం)', 'BPT 5204 Sona Masoori', 'tonne'),
  ('wheat', 'Wheat', 'गेहूँ', 'గోధుమ', 'Lokwan Sharbati', 'tonne'),
  ('tomato', 'Tomato', 'टमाटर', 'టమాటా', 'Arka Rakshak', 'tonne'),
  ('onion', 'Onion', 'प्याज', 'ఉల్లిపాయ', 'Nasik Red N-53', 'tonne'),
  ('chilli', 'Red Chilli', 'लाल मिर्च', 'ఎర్ర మిర్చి', 'Guntur Teja S-17', 'tonne')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO fpos (name, registration_number, district, state, trust_score, verified) VALUES
  ('Nalgonda Rythu Sangham FPO', 'TG-NAL-FPO-2021-014', 'Nalgonda', 'Telangana', 4.8, true),
  ('Guntur Krishi Mitra FPO', 'AP-GUN-FPO-2020-089', 'Guntur', 'Andhra Pradesh', 4.6, true),
  ('Warangal Harit FPO', 'TG-WAR-FPO-2022-042', 'Warangal', 'Telangana', 4.4, true)
ON CONFLICT (registration_number) DO NOTHING;
