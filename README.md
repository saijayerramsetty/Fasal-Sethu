# Fasal Setu

> **The farmer's word, finally on record.**

Fasal Setu is an assured contract farming platform connecting bulk buyers, FPOs (Farmer Producer Organisations), and individual farmers in **English**, **Hindi (हिन्दी)**, and **Telugu (తెలుగు)**.

## Quick Start

```bash
npm install
npm run dev
```

The Express backend and Vite frontend run together on **http://localhost:3000**. Demo seed data is created automatically in `data/fasal_setu_db.json`.

For PostgreSQL / Supabase deployment, apply `db/schema.sql` and `db/seed.sql`.

## Demo Logins (One-Click on Landing & Login Page)

| Role | Name | Organization | Notes |
| --- | --- | --- | --- |
| Buyer | Ananya Reddy | Deccan Grain Foods Pvt Ltd (Hyderabad) | Manages 50 t Rice demand (`DEM-2026-001`) |
| FPO | Venkat Reddy Gaddam | Nalgonda Rythu Sangham FPO | Fulfilling 30 t backed by 5 member farmers |
| Farmer | Srinivas Reddy Talla | Miryalaguda, Nalgonda | Telugu-preferred mobile view with read-aloud contract |
| Admin | Meera Nair | Fasal Setu Verification Team | Verify FPOs/users, view all contracts, reset demo |

**Demo OTP code** (phone sign-in and digital contract acceptance): `123456`

## Adding Another Language

1. Copy `src/i18n/locales/en.json` to `src/i18n/locales/<code>.json` (e.g., `mr.json`, `kn.json`, `ta.json`) and translate the strings.
2. Register the new locale resource in `src/i18n/index.ts`.
3. Add the language entry (`{ code, nativeLabel, speechLocale }`) to `LANGUAGES` in `src/shared/constants.ts`.
4. Add a matching Google Font for that script in `index.html` and `src/index.css`.

## Core Workflow Walkthrough

1. **Buyer** posts a bulk requirement (e.g. 50 t Sona Masoori Rice).
2. **FPO** views open demands, requests supply from member farmers, and sees a live running total.
3. **Farmer** declares available produce and views their plain-language offer in English, Hindi, or Telugu.
4. **FPO** issues linked farmer contracts first, then builds a bid & buyer contract. The server rejects any bid/contract where linked farmer totals are less than the buyer contract quantity.
5. **Dropout safety**: Simulating a farmer dropout opens a live gap warning so the FPO can reassign quantity.
6. **Milestones & logistics**: Crop readiness, harvest photos, grading, vehicle details, and weighbridge slips are logged along the 7-stage timeline.
7. **Simulated escrow**: Buyer funds escrow, confirms delivery with a quality rating, and payment automatically splits to each farmer, the visible FPO margin, and the 1.5% platform fee.

## Security & Demo Scope

- Passwords are hashed server-side using `scrypt` with per-user salts; session tokens are HMAC-signed and kept in memory.
- Payments and escrow states are **simulated** — no real payment gateway is connected.
- All personal details, phones, and deals in the seed dataset are fictional.
