-- Bharat FoodSafe — PostgreSQL 16 Relational Schema (Migration Blueprint)
-- Matches the 18 entities persisted in the Node.js runtime store.

CREATE TABLE organisations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  org_type TEXT NOT NULL CHECK (org_type IN ('FOOD_AUTHORITY','INSPECTION_AGENCY','TRAINING_PROVIDER','SUPPLIER','RESTAURANT_GROUP')),
  registration_code TEXT UNIQUE NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE restaurants (
  id TEXT PRIMARY KEY,
  trust_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  premises_ref TEXT UNIQUE NOT NULL,
  fssai_demo_ref TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  category TEXT NOT NULL,
  owner_display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE issuers (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id),
  issuer_did TEXT UNIQUE NOT NULL,
  authority_name TEXT NOT NULL,
  authority_type TEXT NOT NULL,
  allowed_credential_types JSONB NOT NULL,
  public_key_pem TEXT NOT NULL,
  private_key_encrypted TEXT NOT NULL,
  key_id TEXT NOT NULL,
  approval_status TEXT NOT NULL CHECK (approval_status IN ('APPROVED','PENDING','REVOKED')),
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  trust_mode TEXT NOT NULL DEFAULT 'DEMO_CRYPTO_ADAPTER',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN','ISSUER','INSPECTOR','RESTAURANT','CONSUMER','SUPPLIER')),
  organisation_id TEXT REFERENCES organisations(id),
  issuer_id TEXT REFERENCES issuers(id),
  restaurant_id TEXT REFERENCES restaurants(id),
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE credentials (
  id TEXT PRIMARY KEY,
  credential_id TEXT UNIQUE NOT NULL,
  issuer_id TEXT NOT NULL REFERENCES issuers(id),
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  premises_ref TEXT NOT NULL,
  credential_type TEXT NOT NULL,
  claims_json JSONB NOT NULL,
  issue_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  status TEXT NOT NULL,
  signature_b64 TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  key_id TEXT NOT NULL,
  trust_source TEXT NOT NULL,
  credential_version INTEGER NOT NULL DEFAULT 1,
  superseded_by TEXT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE credential_status (
  credential_id TEXT PRIMARY KEY REFERENCES credentials(credential_id),
  current_status TEXT NOT NULL CHECK (current_status IN ('ACTIVE','REVOKED','EXPIRED','SUPERSEDED')),
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT REFERENCES users(id),
  revocation_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE inspections (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  inspector_id TEXT NOT NULL REFERENCES users(id),
  issuer_id TEXT NOT NULL REFERENCES issuers(id),
  inspection_date DATE NOT NULL,
  scheme_version TEXT NOT NULL,
  score_summary TEXT NOT NULL,
  outcome TEXT NOT NULL,
  observations_json JSONB NOT NULL,
  violations_json JSONB NOT NULL,
  corrective_actions_json JSONB NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE training_records (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  provider_issuer_id TEXT NOT NULL REFERENCES issuers(id),
  course_name TEXT NOT NULL,
  supervisor_ref TEXT NOT NULL,
  completion_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  trained_staff_count INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE food_batches (
  id TEXT PRIMARY KEY,
  batch_id TEXT UNIQUE NOT NULL,
  supplier_id TEXT NOT NULL REFERENCES users(id),
  food_category TEXT NOT NULL,
  product_name TEXT NOT NULL,
  quantity TEXT NOT NULL,
  production_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  dispatch_date DATE NOT NULL,
  receiving_restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  storage_conditions TEXT NOT NULL,
  min_temp_c NUMERIC(5,2) NOT NULL,
  max_temp_c NUMERIC(5,2) NOT NULL,
  batch_status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE batch_events (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES food_batches(batch_id),
  event_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  location TEXT NOT NULL,
  notes TEXT NOT NULL,
  metadata_json JSONB,
  timestamp TIMESTAMPTZ NOT NULL,
  previous_hash TEXT NOT NULL,
  current_hash TEXT NOT NULL,
  chain_type TEXT NOT NULL DEFAULT 'LOCAL_SHA256_HASH_CHAIN'
);

CREATE TABLE sensor_events (
  id TEXT PRIMARY KEY,
  sensor_id TEXT NOT NULL,
  batch_id TEXT NOT NULL REFERENCES food_batches(batch_id),
  temperature NUMERIC(5,2) NOT NULL,
  unit TEXT NOT NULL DEFAULT 'C',
  threshold_min NUMERIC(5,2) NOT NULL,
  threshold_max NUMERIC(5,2) NOT NULL,
  is_anomaly BOOLEAN NOT NULL DEFAULT FALSE,
  data_source TEXT NOT NULL DEFAULT 'SIMULATED',
  sensor_health TEXT NOT NULL DEFAULT 'NOMINAL',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE hygiene_observations (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  submitted_by TEXT NOT NULL REFERENCES users(id),
  fridge_temp_c NUMERIC(5,2),
  freezer_temp_c NUMERIC(5,2),
  kitchen_cleanliness TEXT NOT NULL,
  food_storage_practice TEXT NOT NULL,
  pest_observations TEXT NOT NULL,
  staff_hygiene TEXT NOT NULL,
  cleaning_records_complete TEXT NOT NULL,
  training_status TEXT NOT NULL,
  waste_management TEXT NOT NULL,
  expired_stock_found TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ai_assessments (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  observation_id TEXT REFERENCES hygiene_observations(id),
  assessment_type TEXT NOT NULL,
  result_json JSONB NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  model_used TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE verification_requests (
  request_id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  verifier_role TEXT NOT NULL,
  purpose TEXT NOT NULL,
  requested_claims_json JSONB NOT NULL,
  qr_token TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE verification_results (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES verification_requests(request_id),
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  overall_outcome TEXT NOT NULL,
  credentials_checked_json JSONB NOT NULL,
  verification_mode TEXT NOT NULL,
  trust_source TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE security_alerts (
  id TEXT PRIMARY KEY,
  event_id TEXT UNIQUE NOT NULL,
  risk_category TEXT NOT NULL,
  alert_type TEXT NOT NULL,
  detected_reason TEXT NOT NULL,
  related_credential_id TEXT,
  related_restaurant_id TEXT,
  suggested_investigation TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  resolved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details_json JSONB NOT NULL,
  ip_address TEXT NOT NULL,
  prev_log_hash TEXT NOT NULL,
  log_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE complaints (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  submitted_by TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
