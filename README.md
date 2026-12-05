# Bharat FoodSafe — AI-Powered Food Safety, Compliance and Digital Trust Platform

Bharat FoodSafe is a digital platform designed to strengthen food safety, regulatory compliance and transparency across the food ecosystem. It combines AI-assisted compliance tools, verifiable digital credentials, secure identity infrastructure and traceability capabilities to help food businesses manage compliance evidence and enable consumers to access trustworthy information.

> **Regulatory Boundary Notice:** Bharat FoodSafe is an independent digital trust and compliance platform designed to complement existing FSSAI infrastructure. It is not an official FSSAI portal or government-authorised certification system, and AI-assisted assessments do not replace official inspections or regulatory decisions.

---

## 1. Architecture Overview

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, React Router, Recharts, Lucide Icons, `qrcode`, `jsQR`.
- **Backend:** Express.js full-stack server (`server.ts`) with Vite middleware in development, strict server-side RBAC, `express-rate-limit`, `multer` file validation, and server-side Gemini API calls (`@google/genai` using `gemini-4-hydrogen`).
- **Sethu Trust Infrastructure (`server/sethuLiveService.ts`, `server/sethuRoutes.ts`, `server/setuAdapter.ts`, `server/crypto.ts`):**
  - **Live Sethu Integration:** Connects directly to the Sethu Decentralised Identity & Verifiable Credential platform (`SETHU_API_BASE_URL`, `SETHU_API_KEY`) for organization DID provisioning, JSON Schema registration (`chainforge-foodsafe-licence-v1`), `vc+sd-jwt` selective-disclosure credential issuance, single-use nonce presentations, live 9-point `/v1/verify` validation, and issuer revocation.
  - **Local Cryptographic Simulation Adapter (`DemoCryptoSetuAdapter`):** Modular `SetuTrustAdapter` implementation using server-side **Ed25519** asymmetric keypairs per enrolled authority, canonical sorted-key JSON serialization, SHA-256 payload hashes, and local status/revocation checks. Local simulation results are always explicitly distinguished from credentials verified through Sethu.
- **Database (`server/db.ts` + `server/postgres_schema.sql`):**
  - 18 structured entities persisted atomically on the server (`users`, `organisations`, `issuers`, `restaurants`, `credentials`, `credential_status`, `inspections`, `training_records`, `food_batches`, `batch_events`, `sensor_events`, `hygiene_observations`, `ai_assessments`, `verification_requests`, `verification_results`, `security_alerts`, `audit_logs`, `complaints`).
  - Complete PostgreSQL 16 migration schema included in `server/postgres_schema.sql`.

---

## 2. Sandbox Role Accounts (Evaluation Only)

> **Warning:** All pre-seeded accounts below are **illustrative sandbox accounts** for platform evaluation only. Never use default sandbox passwords in production. Set a custom password via `DEMO_ADMIN_PASSWORD` when deploying.

| Role | Email | Authority / Entity |
|---|---|---|
| `ADMIN` | `admin@foodsafe.demo` | Platform Administrator (Sandbox) |
| `ISSUER` | `issuer@foodsafe.demo` | Bharat Food Authority (Licence Issuer) |
| `INSPECTOR` | `inspector@foodsafe.demo` | Hygiene Inspection Agency (Inspection Issuer) |
| `ISSUER` | `trainer@foodsafe.demo` | Food Safety Training Council (Training Issuer) |
| `RESTAURANT` | `kitchen@foodsafe.demo` | Sample Kitchen (`BFS-001`, Adyar, Chennai) |
| `CONSUMER` | `consumer@foodsafe.demo` | Public Consumer (Verifier) |
| `SUPPLIER` | `supplier@foodsafe.demo` | Kaveri Cold Farms & Dairy Distributors |

---

## 3. Environment Variables

Defined in `.env.example`:

- `GEMINI_API_KEY` — Required for server-side Gemini AI features (Safety Copilot, Hygiene Risk explanation, Inspection PDF/Image extraction, Compliance briefing, Multilingual consumer summaries).
- `SETHU_API_KEY` — Server-side Bearer secret for live Sethu Integration operations.
- `SETHU_API_BASE_URL` — Sethu API base URL (`https://api.13-126-76-180.sslip.io`).
- `SETHU_MODE` — Operational mode indicator (`LIVE` when configured with live Sethu).
- `APP_URL` — Base URL used when generating restaurant QR verification URLs.
- `DEMO_ADMIN_PASSWORD` — Optional override for sandbox role sign-in accounts.

---

## 4. Running the Platform

```bash
npm install
npm run dev
```

Open the application on port `3000`. Use **Explore Guided Tour** on the landing page (or **Platform Guide** in the workspace header) to walk through:

1. **Sethu Trust Infrastructure:** Inspect live Sethu connectivity, organization DIDs, approved FoodSafe credential schema, and held `vc+sd-jwt` credentials on `/sethu`.
2. **Restaurant Wallet & Safe QR:** Open `/restaurant/wallet` to generate single-use selective-disclosure QR presentations and purpose-bound verification URLs (zero personal identity data in QR codes).
3. **Consumer Verification:** Open `/verify` or `/verify/BFS-001` to scan QR codes via camera or image upload, verify credentials through Sethu, inspect local 8-point Ed25519 trust passports, and view multilingual summaries.
4. **Live Issuance & Revocation:** Open `/issuer/issue` and `/issuer/credentials` to issue and revoke credentials and confirm real-time revocation checks.
5. **AI Compliance & Operations:** Use `/ai/hygiene`, `/ai/copilot`, `/ai/inspector-report`, and `/ai/vision` for Evidence Class F AI-assisted analysis grounded in deterministic rules and FSSAI Schedule 4 / HACCP references.
6. **Batch Traceability & Cold Chain:** Open `/supply-chain/batches` and `/supply-chain/cold-chain` to inspect SHA-256 hash-chained batch events, run tamper detection, and evaluate cold-chain threshold alerts.
7. **Security Analytics & Audit Logs:** Open `/admin`, `/admin/audit`, and `/admin/security` as an Administrator to manage issuer approvals, verify audit log hash chains, and execute live security tests.

---

## 5. Clear Distinction of Evidence & Simulation Modes

- **Verified through Sethu vs. Local Simulation:** Live Sethu `/v1/verify` checks (`vc+sd-jwt` / `vp+jwt`) are explicitly separated from local Ed25519 adapter verifications.
- **IoT Cold-Chain Sensors:** Seeded and interactive sensor readings are explicitly labelled **`SIMULATED`** and structured for future MQTT/HTTP sensor ingestion.
- **Batch Traceability:** Uses a **local SHA-256 cryptographic hash chain** for tamper-evidence, explicitly distinguished from a public blockchain.
- **Purpose-Bound Verification:** Uses application-layer claim minimisation (explicitly documented as **not** zero-knowledge proofs).

## 6. Operational Notes

- Application state persists to `data/bharat_foodsafe_db.json` for single-node deployments; use `server/postgres_schema.sql` to migrate to PostgreSQL for multi-instance production deployments.
- Browser camera QR scanning requires camera permission; QR image upload and direct ID/presentation verification are provided as universal fallbacks.
- Gemini AI responses require a valid server-side `GEMINI_API_KEY`; deterministic compliance rules continue to operate even if the AI key is unavailable.
