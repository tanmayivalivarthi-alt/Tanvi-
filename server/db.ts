import fs from 'node:fs';
import path from 'node:path';
import type {
  AllergenMenuItem,
  AuditLog,
  BatchEvent,
  ChecklistItem,
  Complaint,
  EvidenceLockerItem,
  FoodBatch,
  FoodRecallRecord,
  HygieneObservationInput,
  InspectionRecord,
  KitchenZoneTwin,
  Organisation,
  Restaurant,
  SecurityAlert,
  SensorEvent,
  SethuIntegrationState,
  StaffTask,
  StructuredHygieneRiskResult,
  TemperatureThreshold,
  TrainingModuleProgress,
  TrainingRecord,
  UserPublic,
  UserRole,
  VerifiableCredential,
  VerificationPurpose,
} from '../shared/types.ts';
import {
  computeAuditLogHash,
  computeBatchEventHash,
  generateId,
  hashPassword,
  verifyPassword,
} from './crypto.ts';
import {
  DemoCryptoSetuAdapter,
  type CredentialStatusRecord,
  type IssuerRecordInternal,
} from './setuAdapter.ts';

export interface UserInternal extends UserPublic {
  passwordHash: string;
  passwordSalt: string;
}

export interface SessionRecord {
  tokenHash: string;
  userId: string;
  role: UserRole;
  expiresAt: string;
  createdAt: string;
}

export interface VerificationRequestRecord {
  requestId: string;
  restaurantId: string;
  restaurantTrustId: string;
  verifierRole: string;
  purpose: VerificationPurpose;
  requestedClaims: string[];
  qrToken: string;
  createdAt: string;
}

export interface VerificationResultRecord {
  id: string;
  requestId: string;
  restaurantId: string;
  restaurantTrustId: string;
  restaurantName: string;
  overallOutcome: string;
  credentialsCheckedCount: number;
  verificationMode: string;
  trustSource: string;
  latencyMs: number;
  verifiedAt: string;
}

export interface HygieneObservationRecord extends HygieneObservationInput {
  id: string;
  submittedBy: string;
  createdAt: string;
}

export interface AiAssessmentRecord {
  id: string;
  restaurantId: string;
  observationId?: string | null;
  assessmentType: 'HYGIENE_RISK' | 'INSPECTION_PDF' | 'COMPLIANCE_ASSISTANT';
  result: StructuredHygieneRiskResult | Record<string, unknown>;
  language: string;
  modelUsed: string;
  createdBy: string;
  createdAt: string;
}

export interface DatabaseSchema {
  users: UserInternal[];
  sessions: SessionRecord[];
  organisations: Organisation[];
  issuers: IssuerRecordInternal[];
  restaurants: Restaurant[];
  credentials: VerifiableCredential[];
  credential_status: CredentialStatusRecord[];
  inspections: InspectionRecord[];
  training_records: TrainingRecord[];
  food_batches: FoodBatch[];
  batch_events: BatchEvent[];
  sensor_events: SensorEvent[];
  hygiene_observations: HygieneObservationRecord[];
  ai_assessments: AiAssessmentRecord[];
  verification_requests: VerificationRequestRecord[];
  verification_results: VerificationResultRecord[];
  security_alerts: SecurityAlert[];
  audit_logs: AuditLog[];
  complaints: Complaint[];
  hygiene_checklist_items: ChecklistItem[];
  temp_thresholds: TemperatureThreshold[];
  allergen_menu_items: AllergenMenuItem[];
  staff_tasks: StaffTask[];
  evidence_locker: EvidenceLockerItem[];
  food_recalls: FoodRecallRecord[];
  kitchen_zones: KitchenZoneTwin[];
  training_module_progress: TrainingModuleProgress[];
  sethu_state: SethuIntegrationState;
}

export function createDefaultSethuState(): SethuIntegrationState {
  return {
    teamName: 'CHAINFORGE',
    baseUrl: 'https://api.13-126-76-180.sslip.io',
    lastSyncedAt: null,
    lastHealthOk: null,
    lastSyncError: null,
    existingIssuerDid: null,
    existingHumanHolderDid: null,
    allDids: [],
    schemas: [],
    approvedSchemas: [],
    issuerPermissions: [],
    foodSafeSchemaId: 'chainforge-foodsafe-licence-v1',
    foodSafeSchemaStatus: 'NOT_REGISTERED',
    foodSafeIssuerStatus: 'NOT_REQUESTED',
    restaurantDidMappings: [],
    issuedCredentials: [],
    heldCredentials: [],
    presentations: [],
    verificationHistory: [],
    revocationHistory: [],
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'bharat_foodsafe_db.json');

export const DEMO_ACCOUNT_DEFAULT_PASSWORD =
  (process.env.DEMO_ADMIN_PASS || process.env.DEMO_ADMIN_PASSWORD)?.trim() || 'FoodSafeDemo#2026';

export const DEFAULT_TEMP_THRESHOLDS: TemperatureThreshold[] = [
  {
    foodCategory: 'DAIRY',
    label: 'Dairy & Paneer',
    minTempC: 0,
    maxTempC: 4,
    guidance: 'FSSAI Schedule 4 chilled dairy storage: maintain 0°C to 4°C.',
  },
  {
    foodCategory: 'POULTRY',
    label: 'Chilled Poultry & Meat',
    minTempC: -2,
    maxTempC: 4,
    guidance: 'Keep raw poultry chilled below 4°C to prevent rapid bacterial growth.',
  },
  {
    foodCategory: 'SEAFOOD',
    label: 'Fresh Seafood',
    minTempC: -1,
    maxTempC: 2,
    guidance: 'Store on clean ice or refrigeration between -1°C and 2°C.',
  },
  {
    foodCategory: 'FROZEN',
    label: 'Deep Frozen Foods',
    minTempC: -24,
    maxTempC: -18,
    guidance: 'Maintain deep freezer at or below -18°C with zero thaw-refreeze cycles.',
  },
  {
    foodCategory: 'PRODUCE',
    label: 'Fresh Vegetables & Fruits',
    minTempC: 4,
    maxTempC: 10,
    guidance: 'Cool storage between 4°C and 10°C; wash and segregate from raw meats.',
  },
  {
    foodCategory: 'DRY_GOODS',
    label: 'Dry Grains & Spices',
    minTempC: 10,
    maxTempC: 25,
    guidance: 'Cool, dry, pest-proof storage off the floor (15cm clearance).',
  },
];

function createSeedDatabase(): DatabaseSchema {
  const adapter = new DemoCryptoSetuAdapter();
  const now = new Date().toISOString();

  // 1. Organisations (DEMO DATA)
  const orgFoodAuth: Organisation = {
    id: 'ORG-AUTH-01',
    name: 'Bharat Demo Food Authority (DEMO)',
    orgType: 'FOOD_AUTHORITY',
    registrationCode: 'DEMO-AUTH-TN-001',
    city: 'Chennai',
    state: 'Tamil Nadu',
    contactEmail: 'authority@foodsafe.demo',
    status: 'ACTIVE',
    isDemoData: true,
    createdAt: now,
  };

  const orgInspection: Organisation = {
    id: 'ORG-INSP-01',
    name: 'National Demo Hygiene Inspection Agency (DEMO)',
    orgType: 'INSPECTION_AGENCY',
    registrationCode: 'DEMO-INSP-IN-009',
    city: 'Chennai',
    state: 'Tamil Nadu',
    contactEmail: 'inspections@foodsafe.demo',
    status: 'ACTIVE',
    isDemoData: true,
    createdAt: now,
  };

  const orgTraining: Organisation = {
    id: 'ORG-TRN-01',
    name: 'India Demo Food Safety Training Council (DEMO)',
    orgType: 'TRAINING_PROVIDER',
    registrationCode: 'DEMO-TRN-IN-042',
    city: 'Bengaluru',
    state: 'Karnataka',
    contactEmail: 'training@foodsafe.demo',
    status: 'ACTIVE',
    isDemoData: true,
    createdAt: now,
  };

  const orgPending: Organisation = {
    id: 'ORG-PEND-01',
    name: 'Southern Regional Hygiene Audit Board (DEMO - Pending)',
    orgType: 'INSPECTION_AGENCY',
    registrationCode: 'DEMO-INSP-KA-112',
    city: 'Mysuru',
    state: 'Karnataka',
    contactEmail: 'southern.audit@foodsafe.demo',
    status: 'PENDING',
    isDemoData: true,
    createdAt: now,
  };

  const orgSupplier: Organisation = {
    id: 'ORG-SUP-01',
    name: 'Kaveri Cold Farms & Dairy Distributors (DEMO)',
    orgType: 'SUPPLIER',
    registrationCode: 'DEMO-SUP-TN-305',
    city: 'Coimbatore',
    state: 'Tamil Nadu',
    contactEmail: 'dispatch@kaverifarms.demo',
    status: 'ACTIVE',
    isDemoData: true,
    createdAt: now,
  };

  // 2. Issuers with real Ed25519 keypairs
  const issuerFoodAuth = {
    ...adapter.registerIssuer({
      organisationId: orgFoodAuth.id,
      authorityName: orgFoodAuth.name,
      authorityType: 'FOOD_AUTHORITY',
      allowedCredentialTypes: ['FOOD_BUSINESS_LICENCE', 'INSPECTION_OUTCOME'],
      approvalStatus: 'APPROVED',
      approvedBy: 'USR-ADMIN-01',
    }),
    id: 'ISS-AUTH-01',
  };

  const issuerInspector = {
    ...adapter.registerIssuer({
      organisationId: orgInspection.id,
      authorityName: orgInspection.name,
      authorityType: 'INSPECTION_AGENCY',
      allowedCredentialTypes: ['HYGIENE_INSPECTION', 'INSPECTION_OUTCOME', 'FOOD_BATCH_COMPLIANCE'],
      approvalStatus: 'APPROVED',
      approvedBy: 'USR-ADMIN-01',
    }),
    id: 'ISS-INSP-01',
  };

  const issuerTrainer = {
    ...adapter.registerIssuer({
      organisationId: orgTraining.id,
      authorityName: orgTraining.name,
      authorityType: 'TRAINING_PROVIDER',
      allowedCredentialTypes: ['FOOD_SAFETY_TRAINING'],
      approvalStatus: 'APPROVED',
      approvedBy: 'USR-ADMIN-01',
    }),
    id: 'ISS-TRN-01',
  };

  const issuerPending = {
    ...adapter.registerIssuer({
      organisationId: orgPending.id,
      authorityName: orgPending.name,
      authorityType: 'INSPECTION_AGENCY',
      allowedCredentialTypes: ['HYGIENE_INSPECTION'],
      approvalStatus: 'PENDING',
    }),
    id: 'ISS-PEND-01',
  };

  // 3. Demo Restaurants
  const sampleKitchen: Restaurant = {
    id: 'REST-001',
    trustId: 'BFS-001',
    name: 'Sample Kitchen',
    premisesRef: 'PREM-TN-CHN-ADYAR-001',
    fssaiDemoRef: 'DEMO-LIC-12426001000842',
    address: '42 Sardar Patel Road, Adyar',
    city: 'Chennai',
    state: 'Tamil Nadu',
    category: 'Full-Service Restaurant (DEMO)',
    ownerDisplayName: 'Sample Kitchen Hospitality Pvt. Ltd. (DEMO)',
    status: 'ACTIVE',
    isDemoData: true,
    createdBy: 'USR-ISSUER-01',
    createdAt: now,
  };

  const deccanSpice: Restaurant = {
    id: 'REST-002',
    trustId: 'BFS-002',
    name: 'Deccan Spice House (DEMO)',
    premisesRef: 'PREM-KA-BLR-INDIRA-002',
    fssaiDemoRef: 'DEMO-LIC-11226004000519',
    address: '100 Feet Road, Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    category: 'Regional Dining & Cloud Kitchen (DEMO)',
    ownerDisplayName: 'Deccan Culinary Ventures (DEMO)',
    status: 'ACTIVE',
    isDemoData: true,
    createdBy: 'USR-ISSUER-01',
    createdAt: now,
  };

  // 4. Demo Users (all scrypt-hashed)
  const makeUser = (
    id: string,
    email: string,
    fullName: string,
    role: UserRole,
    extras: Partial<UserInternal> = {}
  ): UserInternal => {
    const { hash, salt } = hashPassword(DEMO_ACCOUNT_DEFAULT_PASSWORD);
    return {
      id,
      email,
      fullName,
      role,
      passwordHash: hash,
      passwordSalt: salt,
      organisationId: null,
      issuerId: null,
      restaurantId: null,
      status: 'ACTIVE',
      isDemoAccount: true,
      createdAt: now,
      ...extras,
    };
  };

  const users: UserInternal[] = [
    makeUser('USR-ADMIN-01', 'admin@foodsafe.demo', 'Dr. Kavitha Raman (Demo Admin)', 'ADMIN'),
    makeUser('USR-ISSUER-01', 'issuer@foodsafe.demo', 'Rajesh Subramanian (Demo Food Authority)', 'ISSUER', {
      organisationId: orgFoodAuth.id,
      issuerId: issuerFoodAuth.id,
    }),
    makeUser('USR-INSPECTOR-01', 'inspector@foodsafe.demo', 'Meenakshi Iyer (Demo Hygiene Inspector)', 'INSPECTOR', {
      organisationId: orgInspection.id,
      issuerId: issuerInspector.id,
    }),
    makeUser('USR-TRAINER-01', 'trainer@foodsafe.demo', 'Suresh Nair (Demo Training Issuer)', 'ISSUER', {
      organisationId: orgTraining.id,
      issuerId: issuerTrainer.id,
    }),
    makeUser('USR-REST-01', 'kitchen@foodsafe.demo', 'Arjun Menon — Sample Kitchen (DEMO)', 'RESTAURANT', {
      restaurantId: sampleKitchen.id,
    }),
    makeUser('USR-CONSUMER-01', 'consumer@foodsafe.demo', 'Priya Sharma (Demo Consumer)', 'CONSUMER'),
    makeUser('USR-SUPPLIER-01', 'supplier@foodsafe.demo', 'Karthik Velu — Kaveri Cold Farms (DEMO)', 'SUPPLIER', {
      organisationId: orgSupplier.id,
    }),
  ];

  // 5. Cryptographically signed demo credentials for Sample Kitchen (BFS-001)
  // Includes: Valid Licence, Valid Hygiene Inspection (ready for live revocation demo),
  // Expired Training Credential, Revoked Historical Inspection Outcome, and Valid Active Training Credential.
  const credLicence = adapter.createCredential({
    credentialId: 'CRED-LIC-BFS001',
    issuer: issuerFoodAuth,
    restaurantId: sampleKitchen.id,
    restaurantTrustId: sampleKitchen.trustId,
    restaurantName: sampleKitchen.name,
    premisesRef: sampleKitchen.premisesRef,
    credentialType: 'FOOD_BUSINESS_LICENCE',
    claims: {
      summary: 'Active State Food Business Demo Licence for Sample Kitchen (Adyar Premises)',
      licenceCategory: 'State Licence — Restaurant & Catering (DEMO)',
      licenceNumberDemo: sampleKitchen.fssaiDemoRef,
      conditions: 'Subject to periodic Schedule 4 hygiene compliance',
    },
    issueDate: '2026-01-15',
    expiryDate: '2028-01-15',
  });

  const credHygiene = adapter.createCredential({
    credentialId: 'CRED-HYG-BFS001',
    issuer: issuerInspector,
    restaurantId: sampleKitchen.id,
    restaurantTrustId: sampleKitchen.trustId,
    restaurantName: sampleKitchen.name,
    premisesRef: sampleKitchen.premisesRef,
    credentialType: 'HYGIENE_INSPECTION',
    claims: {
      summary: 'Verified Demo Hygiene Inspection — 4.5 / 5 Rating (Schedule 4 Checklist)',
      hygieneRating: '4.5 / 5 (DEMO)',
      schemeVersion: 'Schedule-4-Demo-v2.1',
      inspectionDate: '2026-10-18',
      inspectionOutcome: 'PASSED',
      inspectionScope: 'Main Kitchen, Cold Room, Dishwashing & Food Storage',
    },
    issueDate: '2026-10-20',
    expiryDate: '2027-10-20',
  });

  const credTrainingExpired = adapter.createCredential({
    credentialId: 'CRED-TRN-EXP001',
    issuer: issuerTrainer,
    restaurantId: sampleKitchen.id,
    restaurantTrustId: sampleKitchen.trustId,
    restaurantName: sampleKitchen.name,
    premisesRef: sampleKitchen.premisesRef,
    credentialType: 'FOOD_SAFETY_TRAINING',
    claims: {
      summary: 'Food Safety Supervisor Basic Catering Training (DEMO — EXPIRED)',
      courseName: 'FoSTaC-Aligned Demo Catering Supervisor Level 1',
      supervisorRef: 'SUP-REF-BFS001-A',
    },
    issueDate: '2025-08-01',
    expiryDate: '2026-08-01',
  });
  credTrainingExpired.status = 'EXPIRED';

  const credInspectionRevoked = adapter.createCredential({
    credentialId: 'CRED-INSP-REV001',
    issuer: issuerInspector,
    restaurantId: sampleKitchen.id,
    restaurantTrustId: sampleKitchen.trustId,
    restaurantName: sampleKitchen.name,
    premisesRef: sampleKitchen.premisesRef,
    credentialType: 'INSPECTION_OUTCOME',
    claims: {
      summary: 'Prior Quarter Inspection Outcome (REVOKED — Superseded after Cold-Room Audit)',
      inspectionDate: '2026-05-12',
      inspectionOutcome: 'CONDITIONAL_PASS',
      inspectionScope: 'Dry Storage & Cold Chain Audit',
    },
    issueDate: '2026-05-14',
    expiryDate: '2027-05-14',
  });
  credInspectionRevoked.status = 'REVOKED';
  credInspectionRevoked.revokedAt = '2026-10-20T09:15:00.000Z';
  credInspectionRevoked.revocationReason = 'Superseded by October 2026 re-inspection and revised cold-room checklist.';

  const credTrainingValid = adapter.createCredential({
    credentialId: 'CRED-TRN-BFS001',
    issuer: issuerTrainer,
    restaurantId: sampleKitchen.id,
    restaurantTrustId: sampleKitchen.trustId,
    restaurantName: sampleKitchen.name,
    premisesRef: sampleKitchen.premisesRef,
    credentialType: 'FOOD_SAFETY_TRAINING',
    claims: {
      summary: 'Active Food Safety Supervisor Advance Catering Credential (DEMO)',
      courseName: 'Advance Catering & HACCP Demo Supervisor Course',
      supervisorRef: 'SUP-REF-BFS001-B',
    },
    issueDate: '2026-09-10',
    expiryDate: '2027-09-10',
  });

  // Credential for second demo restaurant (BFS-002)
  const credDeccanLicence = adapter.createCredential({
    credentialId: 'CRED-LIC-BFS002',
    issuer: issuerFoodAuth,
    restaurantId: deccanSpice.id,
    restaurantTrustId: deccanSpice.trustId,
    restaurantName: deccanSpice.name,
    premisesRef: deccanSpice.premisesRef,
    credentialType: 'FOOD_BUSINESS_LICENCE',
    claims: {
      summary: 'Active State Food Business Demo Licence for Deccan Spice House',
      licenceCategory: 'State Licence — Cloud Kitchen & Dining (DEMO)',
      licenceNumberDemo: deccanSpice.fssaiDemoRef,
    },
    issueDate: '2026-02-01',
    expiryDate: '2028-02-01',
  });

  const credentials = [
    credLicence,
    credHygiene,
    credTrainingValid,
    credTrainingExpired,
    credInspectionRevoked,
    credDeccanLicence,
  ];

  const credential_status: CredentialStatusRecord[] = credentials.map((c) => ({
    credentialId: c.credentialId,
    currentStatus: c.status,
    revokedAt: c.revokedAt ?? null,
    revokedBy: c.status === 'REVOKED' ? 'USR-INSPECTOR-01' : null,
    revocationReason: c.revocationReason ?? null,
    updatedAt: now,
  }));

  // 6. Inspections & Training records
  const inspections: InspectionRecord[] = [
    {
      id: 'INSP-2026-01',
      restaurantId: sampleKitchen.id,
      restaurantName: sampleKitchen.name,
      inspectorId: 'USR-INSPECTOR-01',
      issuerId: issuerInspector.id,
      inspectionDate: '2026-10-18',
      schemeVersion: 'Schedule-4-Demo-v2.1',
      scoreSummary: '91 / 100 (DEMO)',
      outcome: 'PASSED',
      observations: [
        'Stainless steel prep counters sanitised with food-grade chlorine solution.',
        'Colour-coded chopping boards separated for raw poultry and cooked items.',
        'Chiller thermometer calibration log maintained daily.',
      ],
      violations: [
        'One expired supervisor refresher certificate (CRED-TRN-EXP001) pending archival.',
      ],
      correctiveActions: [
        'Ensure all shift supervisors maintain active refresher certificates.',
        'Install automated temperature alert buzzer on dairy chiller door.',
      ],
      status: 'COMPLETED',
      isDemoData: true,
      createdAt: '2026-10-18T11:30:00.000Z',
    },
  ];

  const training_records: TrainingRecord[] = [
    {
      id: 'TRN-REC-01',
      restaurantId: sampleKitchen.id,
      providerIssuerId: issuerTrainer.id,
      providerName: issuerTrainer.authorityName,
      courseName: 'Advance Catering & HACCP Demo Supervisor Course',
      supervisorRef: 'SUP-REF-BFS001-B',
      completionDate: '2026-09-10',
      expiryDate: '2027-09-10',
      trainedStaffCount: 14,
      status: 'ACTIVE',
      isDemoData: true,
      createdAt: '2026-09-10T10:00:00.000Z',
    },
    {
      id: 'TRN-REC-02',
      restaurantId: sampleKitchen.id,
      providerIssuerId: issuerTrainer.id,
      providerName: issuerTrainer.authorityName,
      courseName: 'FoSTaC-Aligned Demo Catering Supervisor Level 1',
      supervisorRef: 'SUP-REF-BFS001-A',
      completionDate: '2025-08-01',
      expiryDate: '2026-08-01',
      trainedStaffCount: 8,
      status: 'EXPIRED',
      isDemoData: true,
      createdAt: '2025-08-01T10:00:00.000Z',
    },
  ];

  // 7. Food Batches & Tamper-Evident SHA-256 Hash-Chained Events
  const batchDairy: FoodBatch = {
    id: 'FB-001',
    batchId: 'BATCH-2026-DAIRY-01',
    supplierId: 'USR-SUPPLIER-01',
    supplierName: orgSupplier.name,
    foodCategory: 'DAIRY',
    productName: 'Fresh Malai Paneer & Pasteurised Cream (DEMO)',
    quantity: '25 kg (5 x 5kg vacuum packs)',
    productionDate: '2026-12-01',
    expiryDate: '2026-12-08',
    dispatchDate: '2026-12-02',
    receivingRestaurantId: sampleKitchen.id,
    receivingRestaurantName: sampleKitchen.name,
    storageConditions: 'Refrigerated 0°C – 4°C, sealed vacuum pack',
    minTempC: 0,
    maxTempC: 4,
    batchStatus: 'TEMPERATURE_ALERT',
    isDemoData: true,
    createdAt: '2026-12-01T06:00:00.000Z',
  };

  const batchPoultry: FoodBatch = {
    id: 'FB-002',
    batchId: 'BATCH-2026-POULTRY-02',
    supplierId: 'USR-SUPPLIER-01',
    supplierName: orgSupplier.name,
    foodCategory: 'POULTRY',
    productName: 'Chilled Boneless Chicken Breast Cuts (DEMO)',
    quantity: '40 kg (8 insulated crates)',
    productionDate: '2026-12-02',
    expiryDate: '2026-12-06',
    dispatchDate: '2026-12-03',
    receivingRestaurantId: sampleKitchen.id,
    receivingRestaurantName: sampleKitchen.name,
    storageConditions: 'Chilled -2°C – 4°C, segregated raw meat chiller',
    minTempC: -2,
    maxTempC: 4,
    batchStatus: 'STORED',
    isDemoData: true,
    createdAt: '2026-12-02T05:30:00.000Z',
  };

  const buildChain = (
    batchId: string,
    rawEvents: Array<{
      eventType: BatchEvent['eventType'];
      actorId: string;
      actorName: string;
      actorRole: UserRole;
      location: string;
      notes: string;
      timestamp: string;
      metadata?: Record<string, string | number | boolean>;
    }>
  ): BatchEvent[] => {
    let prevHash = 'GENESIS_LOCAL_HASH_CHAIN_0000000000000000';
    return rawEvents.map((ev, idx) => {
      const currentHash = computeBatchEventHash({
        batchId,
        eventType: ev.eventType,
        actorId: ev.actorId,
        location: ev.location,
        notes: ev.notes,
        timestamp: ev.timestamp,
        previousHash: prevHash,
      });
      const record: BatchEvent = {
        id: `BEV-${batchId.slice(-7)}-${idx + 1}`,
        batchId,
        eventType: ev.eventType,
        actorId: ev.actorId,
        actorName: ev.actorName,
        actorRole: ev.actorRole,
        location: ev.location,
        notes: ev.notes,
        metadata: ev.metadata,
        timestamp: ev.timestamp,
        previousHash: prevHash,
        currentHash,
        chainType: 'LOCAL_SHA256_HASH_CHAIN',
      };
      prevHash = currentHash;
      return record;
    });
  };

  const batch_events: BatchEvent[] = [
    ...buildChain(batchDairy.batchId, [
      {
        eventType: 'CREATED',
        actorId: 'USR-SUPPLIER-01',
        actorName: 'Karthik Velu (Kaveri Cold Farms)',
        actorRole: 'SUPPLIER',
        location: 'Coimbatore Dairy Processing Unit',
        notes: 'Batch pasteurised, vacuum-sealed, and pre-chilled to 2.4°C.',
        timestamp: '2026-12-01T06:15:00.000Z',
        metadata: { initialTempC: 2.4, dataSource: 'SIMULATED' },
      },
      {
        eventType: 'DISPATCHED',
        actorId: 'USR-SUPPLIER-01',
        actorName: 'Karthik Velu (Kaveri Cold Farms)',
        actorRole: 'SUPPLIER',
        location: 'Coimbatore Cold-Chain Dispatch Bay',
        notes: 'Loaded onto refrigerated van TN-38-DEMO-402 with sensor SNS-DAIRY-01.',
        timestamp: '2026-12-02T04:00:00.000Z',
        metadata: { vehicleRef: 'TN-38-DEMO-402' },
      },
      {
        eventType: 'RECEIVED',
        actorId: 'USR-REST-01',
        actorName: 'Arjun Menon (Sample Kitchen)',
        actorRole: 'RESTAURANT',
        location: 'Sample Kitchen Receiving Dock, Adyar',
        notes: 'Visual seal intact on arrival; probe reading 3.6°C.',
        timestamp: '2026-12-02T11:20:00.000Z',
        metadata: { arrivalTempC: 3.6 },
      },
      {
        eventType: 'STORED',
        actorId: 'USR-REST-01',
        actorName: 'Arjun Menon (Sample Kitchen)',
        actorRole: 'RESTAURANT',
        location: 'Sample Kitchen Walk-In Dairy Chiller #2',
        notes: 'Stored on stainless rack B2 away from raw meat shelves.',
        timestamp: '2026-12-02T11:45:00.000Z',
      },
      {
        eventType: 'TEMPERATURE_ALERT',
        actorId: 'SYSTEM_IOT_SIM',
        actorName: 'Cold-Chain Sensor Monitor (SIMULATED)',
        actorRole: 'RESTAURANT',
        location: 'Sample Kitchen Walk-In Dairy Chiller #2',
        notes: 'SIMULATED ALERT: Sensor SNS-DAIRY-01 recorded 8.7°C (above 4.0°C dairy threshold) during peak lunch door-open period.',
        timestamp: '2026-12-03T13:15:00.000Z',
        metadata: { temperatureC: 8.7, thresholdMaxC: 4.0, dataSource: 'SIMULATED' },
      },
    ]),
    ...buildChain(batchPoultry.batchId, [
      {
        eventType: 'CREATED',
        actorId: 'USR-SUPPLIER-01',
        actorName: 'Karthik Velu (Kaveri Cold Farms)',
        actorRole: 'SUPPLIER',
        location: 'Coimbatore Cold Processing Hub',
        notes: 'Chilled poultry packed at 1.4°C in sealed food-grade crates.',
        timestamp: '2026-12-02T05:45:00.000Z',
      },
      {
        eventType: 'DISPATCHED',
        actorId: 'USR-SUPPLIER-01',
        actorName: 'Karthik Velu (Kaveri Cold Farms)',
        actorRole: 'SUPPLIER',
        location: 'Coimbatore Cold-Chain Dispatch Bay',
        notes: 'Dispatched with simulated sensor SNS-POULTRY-02.',
        timestamp: '2026-12-03T03:30:00.000Z',
      },
      {
        eventType: 'RECEIVED',
        actorId: 'USR-REST-01',
        actorName: 'Arjun Menon (Sample Kitchen)',
        actorRole: 'RESTAURANT',
        location: 'Sample Kitchen Receiving Dock, Adyar',
        notes: 'Core temperature 2.0°C on receipt. Seal verified.',
        timestamp: '2026-12-03T09:10:00.000Z',
      },
      {
        eventType: 'STORED',
        actorId: 'USR-REST-01',
        actorName: 'Arjun Menon (Sample Kitchen)',
        actorRole: 'RESTAURANT',
        location: 'Sample Kitchen Raw Meat Chiller #1',
        notes: 'Placed in dedicated bottom-shelf drip-tray zone.',
        timestamp: '2026-12-03T09:25:00.000Z',
      },
    ]),
  ];

  // 8. Simulated IoT Sensor Events (all explicitly labelled SIMULATED)
  const sensor_events: SensorEvent[] = [
    {
      id: 'SENS-EV-01',
      sensorId: 'SNS-DAIRY-01',
      batchId: batchDairy.batchId,
      productName: batchDairy.productName,
      foodCategory: 'DAIRY',
      temperature: 2.4,
      unit: 'C',
      thresholdMin: 0,
      thresholdMax: 4,
      isAnomaly: false,
      dataSource: 'SIMULATED',
      sensorHealth: 'NOMINAL',
      recordedAt: '2026-12-02T12:00:00.000Z',
    },
    {
      id: 'SENS-EV-02',
      sensorId: 'SNS-DAIRY-01',
      batchId: batchDairy.batchId,
      productName: batchDairy.productName,
      foodCategory: 'DAIRY',
      temperature: 3.1,
      unit: 'C',
      thresholdMin: 0,
      thresholdMax: 4,
      isAnomaly: false,
      dataSource: 'SIMULATED',
      sensorHealth: 'NOMINAL',
      recordedAt: '2026-12-03T06:00:00.000Z',
    },
    {
      id: 'SENS-EV-03',
      sensorId: 'SNS-DAIRY-01',
      batchId: batchDairy.batchId,
      productName: batchDairy.productName,
      foodCategory: 'DAIRY',
      temperature: 4.9,
      unit: 'C',
      thresholdMin: 0,
      thresholdMax: 4,
      isAnomaly: true,
      dataSource: 'SIMULATED',
      sensorHealth: 'NOMINAL',
      recordedAt: '2026-12-03T12:30:00.000Z',
    },
    {
      id: 'SENS-EV-04',
      sensorId: 'SNS-DAIRY-01',
      batchId: batchDairy.batchId,
      productName: batchDairy.productName,
      foodCategory: 'DAIRY',
      temperature: 8.7,
      unit: 'C',
      thresholdMin: 0,
      thresholdMax: 4,
      isAnomaly: true,
      dataSource: 'SIMULATED',
      sensorHealth: 'NOMINAL',
      recordedAt: '2026-12-03T13:15:00.000Z',
    },
    {
      id: 'SENS-EV-05',
      sensorId: 'SNS-POULTRY-02',
      batchId: batchPoultry.batchId,
      productName: batchPoultry.productName,
      foodCategory: 'POULTRY',
      temperature: 1.8,
      unit: 'C',
      thresholdMin: -2,
      thresholdMax: 4,
      isAnomaly: false,
      dataSource: 'SIMULATED',
      sensorHealth: 'NOMINAL',
      recordedAt: '2026-12-03T10:00:00.000Z',
    },
    {
      id: 'SENS-EV-06',
      sensorId: 'SNS-POULTRY-02',
      batchId: batchPoultry.batchId,
      productName: batchPoultry.productName,
      foodCategory: 'POULTRY',
      temperature: 2.2,
      unit: 'C',
      thresholdMin: -2,
      thresholdMax: 4,
      isAnomaly: false,
      dataSource: 'SIMULATED',
      sensorHealth: 'NOMINAL',
      recordedAt: '2026-12-03T13:00:00.000Z',
    },
  ];

  // 9. Hygiene Checklist Items (FSSAI Schedule 4 reference)
  const hygiene_checklist_items: ChecklistItem[] = [
    {
      id: 'CHK-01',
      restaurantId: sampleKitchen.id,
      category: 'Temperature Control',
      scheduleRef: 'Schedule 4 — Part V (Cold Storage)',
      itemText: 'Chillers verified between 0°C and 4°C and deep freezers at or below -18°C.',
      completed: false,
      checkedBy: null,
      checkedAt: null,
    },
    {
      id: 'CHK-02',
      restaurantId: sampleKitchen.id,
      category: 'Cross-Contamination Prevention',
      scheduleRef: 'Schedule 4 — Part V (Food Preparation)',
      itemText: 'Raw poultry/seafood segregated from ready-to-eat items with colour-coded boards.',
      completed: true,
      checkedBy: 'Arjun Menon',
      checkedAt: '2026-12-03T08:30:00.000Z',
    },
    {
      id: 'CHK-03',
      restaurantId: sampleKitchen.id,
      category: 'Personal Hygiene',
      scheduleRef: 'Schedule 4 — Part V (Food Handlers)',
      itemText: 'All kitchen staff wearing clean aprons, hairnets, trimmed nails, and no open wounds.',
      completed: true,
      checkedBy: 'Arjun Menon',
      checkedAt: '2026-12-03T08:35:00.000Z',
    },
    {
      id: 'CHK-04',
      restaurantId: sampleKitchen.id,
      category: 'Stock & FIFO Discipline',
      scheduleRef: 'Schedule 4 — Part V (Storage)',
      itemText: 'FIFO/FEFO date labels checked; zero expired stock in dry store or chiller.',
      completed: true,
      checkedBy: 'Arjun Menon',
      checkedAt: '2026-12-03T08:40:00.000Z',
    },
    {
      id: 'CHK-05',
      restaurantId: sampleKitchen.id,
      category: 'Pest Control & Waste',
      scheduleRef: 'Schedule 4 — Part V (Sanitation)',
      itemText: 'Foot-operated covered waste bins emptied; pest traps inspected with zero activity.',
      completed: false,
      checkedBy: null,
      checkedAt: null,
    },
    {
      id: 'CHK-06',
      restaurantId: sampleKitchen.id,
      category: 'Water & Cleaning Logs',
      scheduleRef: 'Schedule 4 — Part V (Potable Water)',
      itemText: 'Potable water TDS/chlorine log and surface sanitisation sheet signed for morning shift.',
      completed: true,
      checkedBy: 'Arjun Menon',
      checkedAt: '2026-12-03T08:50:00.000Z',
    },
  ];

  // 10. Initial Demo Security Alerts
  const security_alerts: SecurityAlert[] = [
    {
      id: 'ALRT-01',
      eventId: 'SEC-EVT-2026-001',
      riskCategory: 'MEDIUM',
      alertType: 'EXPIRED_PRESENTATION',
      detectedReason: 'Demo consumer verification detected expired training credential CRED-TRN-EXP001 for Sample Kitchen.',
      relatedCredentialId: 'CRED-TRN-EXP001',
      relatedRestaurantId: sampleKitchen.id,
      suggestedInvestigation: 'Confirm restaurant has active replacement supervisor training credential (CRED-TRN-BFS001) and archive expired entry.',
      status: 'OPEN',
      resolvedBy: null,
      createdAt: '2026-12-03T10:15:00.000Z',
    },
    {
      id: 'ALRT-02',
      eventId: 'SEC-EVT-2026-002',
      riskCategory: 'HIGH',
      alertType: 'REVOKED_PRESENTATION',
      detectedReason: 'Historical inspection credential CRED-INSP-REV001 was evaluated in revoked state during status check.',
      relatedCredentialId: 'CRED-INSP-REV001',
      relatedRestaurantId: sampleKitchen.id,
      suggestedInvestigation: 'Verify that superseded QR posters or printed PDFs referencing CRED-INSP-REV001 are no longer displayed.',
      status: 'INVESTIGATING',
      resolvedBy: null,
      createdAt: '2026-12-03T11:40:00.000Z',
    },
  ];

  // 11. Initial Tamper-Evident Audit Logs
  const seedAuditEntries: Array<{
    actorId: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string;
    details: Record<string, unknown>;
    createdAt: string;
  }> = [
    {
      actorId: 'USR-ADMIN-01',
      actorRole: 'ADMIN',
      action: 'ISSUER_APPROVED',
      targetType: 'ISSUER',
      targetId: issuerFoodAuth.id,
      details: { authorityName: issuerFoodAuth.authorityName, keyId: issuerFoodAuth.keyId, demo: true },
      createdAt: '2026-12-01T08:00:00.000Z',
    },
    {
      actorId: 'USR-ISSUER-01',
      actorRole: 'ISSUER',
      action: 'CREDENTIAL_ISSUED',
      targetType: 'CREDENTIAL',
      targetId: credLicence.credentialId,
      details: { restaurantTrustId: sampleKitchen.trustId, type: credLicence.credentialType, algorithm: 'Ed25519' },
      createdAt: '2026-12-01T08:15:00.000Z',
    },
    {
      actorId: 'USR-INSPECTOR-01',
      actorRole: 'INSPECTOR',
      action: 'CREDENTIAL_ISSUED',
      targetType: 'CREDENTIAL',
      targetId: credHygiene.credentialId,
      details: { restaurantTrustId: sampleKitchen.trustId, type: credHygiene.credentialType, algorithm: 'Ed25519' },
      createdAt: '2026-12-01T08:30:00.000Z',
    },
    {
      actorId: 'USR-INSPECTOR-01',
      actorRole: 'INSPECTOR',
      action: 'CREDENTIAL_REVOKED',
      targetType: 'CREDENTIAL',
      targetId: credInspectionRevoked.credentialId,
      details: { reason: credInspectionRevoked.revocationReason },
      createdAt: '2026-12-01T08:45:00.000Z',
    },
  ];

  let prevAuditHash = 'GENESIS_AUDIT_CHAIN_0000000000000000';
  const audit_logs: AuditLog[] = seedAuditEntries.map((entry, idx) => {
    const logHash = computeAuditLogHash({
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      details: entry.details,
      createdAt: entry.createdAt,
      prevLogHash: prevAuditHash,
    });
    const log: AuditLog = {
      id: `AUD-SEED-0${idx + 1}`,
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      details: entry.details,
      ipAddress: '127.0.0.1',
      prevLogHash: prevAuditHash,
      logHash,
      createdAt: entry.createdAt,
    };
    prevAuditHash = logHash;
    return log;
  });

  const verification_results: VerificationResultRecord[] = [
    {
      id: 'VRES-SEED-01',
      requestId: 'VREQ-SEED-01',
      restaurantId: sampleKitchen.id,
      restaurantTrustId: sampleKitchen.trustId,
      restaurantName: sampleKitchen.name,
      overallOutcome: 'VALID',
      credentialsCheckedCount: 5,
      verificationMode: 'DEMO_CRYPTO_ADAPTER',
      trustSource: 'DEMO_CRYPTO_ADAPTER',
      latencyMs: 14,
      verifiedAt: '2026-12-03T12:10:00.000Z',
    },
  ];

  return {
    users,
    sessions: [],
    organisations: [orgFoodAuth, orgInspection, orgTraining, orgPending, orgSupplier],
    issuers: [issuerFoodAuth, issuerInspector, issuerTrainer, issuerPending],
    restaurants: [sampleKitchen, deccanSpice],
    credentials,
    credential_status,
    inspections,
    training_records,
    food_batches: [batchDairy, batchPoultry],
    batch_events,
    sensor_events,
    hygiene_observations: [],
    ai_assessments: [],
    verification_requests: [
      {
        requestId: 'VREQ-SEED-01',
        restaurantId: sampleKitchen.id,
        restaurantTrustId: sampleKitchen.trustId,
        verifierRole: 'CONSUMER',
        purpose: 'CONSUMER_DINING_CHECK',
        requestedClaims: ['licenceCategory', 'hygieneRating', 'inspectionOutcome', 'courseName'],
        qrToken: 'BFS-001',
        createdAt: '2026-12-03T12:10:00.000Z',
      },
    ],
    verification_results,
    security_alerts,
    audit_logs,
    complaints: [
      {
        id: 'CMP-SEED-01',
        restaurantId: sampleKitchen.id,
        submittedBy: 'Consumer (Public)',
        category: 'Food Temperature / Freshness',
        description: 'Paneer starter tasted slightly warm at serving; requested temperature verification of dairy chiller.',
        batchId: batchDairy.batchId,
        credentialId: credHygiene.credentialId,
        aiUrgency: 'HIGH',
        aiRoutingCategory: 'Cold-Chain & Chiller Storage Review',
        status: 'UNDER_REVIEW',
        createdAt: '2026-12-03T13:15:00.000Z',
      },
    ],
    hygiene_checklist_items,
    temp_thresholds: DEFAULT_TEMP_THRESHOLDS,
    allergen_menu_items: createDefaultAllergenMenu(sampleKitchen.id, deccanSpice.id),
    staff_tasks: createDefaultStaffTasks(sampleKitchen.id, deccanSpice.id),
    evidence_locker: createDefaultEvidenceLocker(sampleKitchen.id, credLicence.credentialId, batchDairy.batchId),
    food_recalls: createDefaultFoodRecalls(sampleKitchen.id, sampleKitchen.name, deccanSpice.id, deccanSpice.name, orgSupplier.id, orgSupplier.name),
    kitchen_zones: createDefaultKitchenZones(sampleKitchen.id, deccanSpice.id),
    training_module_progress: createDefaultTrainingProgress(sampleKitchen.id),
    sethu_state: createDefaultSethuState(),
  };
}

function createDefaultAllergenMenu(rest1Id: string, rest2Id: string): AllergenMenuItem[] {
  return [
    {
      id: 'MENU-001',
      restaurantId: rest1Id,
      dishName: 'Paneer Tikka Masala',
      category: 'Main Course (Vegetarian)',
      ingredients: ['Fresh Malai Paneer (Dairy)', 'Tomato Puree', 'Cashew Paste', 'Butter', 'Garam Masala', 'Ginger-Garlic'],
      allergens: ['Dairy / Milk', 'Tree Nuts (Cashew)'],
      crossContactWarnings: ['Prepared on tandoor/griddle shared with wheat flatbreads (Gluten cross-contact possible).'],
      linkedBatchIds: ['BATCH-2026-DAIRY-01'],
      confirmedByRestaurant: true,
      lastUpdatedAt: '2026-12-03T07:30:00.000Z',
      evidenceClass: 'D_RESTAURANT_SUBMITTED',
    },
    {
      id: 'MENU-002',
      restaurantId: rest1Id,
      dishName: 'Chettinad Pepper Chicken',
      category: 'Main Course (Non-Vegetarian)',
      ingredients: ['Chilled Boneless Chicken', 'Black Peppercorns', 'Shallots', 'Curry Leaves', 'Cold-Pressed Groundnut Oil'],
      allergens: ['Peanuts / Groundnut Oil'],
      crossContactWarnings: ['Kitchen also handles dairy and sesame in adjacent prep zones.'],
      linkedBatchIds: ['BATCH-2026-PLTY-02'],
      confirmedByRestaurant: true,
      lastUpdatedAt: '2026-12-03T07:35:00.000Z',
      evidenceClass: 'D_RESTAURANT_SUBMITTED',
    },
    {
      id: 'MENU-003',
      restaurantId: rest1Id,
      dishName: 'Millet Vegetable Khichdi',
      category: 'Wholesome Bowls',
      ingredients: ['Foxtail Millet', 'Moong Dal', 'Carrots', 'Green Peas', 'Cumin', 'Cold-Pressed Gingelly Oil'],
      allergens: ['Sesame'],
      crossContactWarnings: ['Free of added dairy/nuts by recipe; prepared in a shared vegetarian line.'],
      linkedBatchIds: [],
      confirmedByRestaurant: true,
      lastUpdatedAt: '2026-12-03T07:40:00.000Z',
      evidenceClass: 'D_RESTAURANT_SUBMITTED',
    },
    {
      id: 'MENU-004',
      restaurantId: rest2Id,
      dishName: 'Hyderabadi Subz Dum Biryani',
      category: 'Rice & Biryani',
      ingredients: ['Basmati Rice', 'Curd / Yogurt', 'Ghee', 'Fried Onions', 'Almonds', 'Saffron'],
      allergens: ['Dairy / Milk', 'Tree Nuts (Almonds)'],
      crossContactWarnings: ['Shared spice-grinding unit with cashews and sesame.'],
      linkedBatchIds: ['BATCH-2026-DAIRY-01'],
      confirmedByRestaurant: true,
      lastUpdatedAt: '2026-12-02T10:00:00.000Z',
      evidenceClass: 'D_RESTAURANT_SUBMITTED',
    },
  ];
}

function createDefaultStaffTasks(rest1Id: string, rest2Id: string): StaffTask[] {
  return [
    {
      id: 'TSK-001',
      restaurantId: rest1Id,
      title: 'Inspect Chiller 1 door seal & re-log dairy batch temperature (excursion 8.7°C)',
      category: 'CORRECTIVE_ACTION',
      fboProfileType: 'RESTAURANT',
      scheduleRef: 'Schedule 4 Part V §4(c)',
      assignedToName: 'Ramesh Nair',
      assignedRole: 'Kitchen Manager',
      priority: 'IMMEDIATE',
      status: 'OVERDUE',
      dueAt: '2026-12-04T09:00:00.000Z',
      escalatedTo: 'Food Safety Supervisor (Meera Sundaram)',
      sourceRule: 'PREDICTIVE_COLD_CHAIN_BREACH',
      completedAt: null,
      createdAt: '2026-12-03T11:20:00.000Z',
    },
    {
      id: 'TSK-002',
      restaurantId: rest1Id,
      title: 'Morning food-grade sanitisation of raw meat chopping boards & prep sinks',
      category: 'SANITATION',
      fboProfileType: 'RESTAURANT',
      scheduleRef: 'Schedule 4 Part V §6',
      assignedToName: 'Kavitha M.',
      assignedRole: 'Cleaning Staff',
      priority: 'HIGH',
      status: 'COMPLETED',
      dueAt: '2026-12-04T07:30:00.000Z',
      escalatedTo: null,
      sourceRule: 'DAILY_MORNING_PLAN',
      completedAt: '2026-12-04T07:18:00.000Z',
      createdAt: '2026-12-04T06:00:00.000Z',
    },
    {
      id: 'TSK-003',
      restaurantId: rest1Id,
      title: 'Verify FIFO/FEFO expiry labels on dairy & chilled poultry deliveries',
      category: 'STOCK_EXPIRY',
      fboProfileType: 'RESTAURANT',
      scheduleRef: 'Schedule 4 Part V §5',
      assignedToName: 'Suresh Babu',
      assignedRole: 'Store Manager',
      priority: 'HIGH',
      status: 'PENDING',
      dueAt: '2026-12-04T14:00:00.000Z',
      escalatedTo: null,
      sourceRule: 'DAILY_MORNING_PLAN',
      completedAt: null,
      createdAt: '2026-12-04T06:00:00.000Z',
    },
    {
      id: 'TSK-004',
      restaurantId: rest1Id,
      title: 'Schedule FoSTaC refresher enrolment before supervisor certificate renewal window',
      category: 'TRAINING',
      fboProfileType: 'RESTAURANT',
      scheduleRef: 'FSSAI FoSTaC Guidelines',
      assignedToName: 'Meera Sundaram',
      assignedRole: 'Food Safety Supervisor',
      priority: 'MEDIUM',
      status: 'IN_PROGRESS',
      dueAt: '2026-12-12T18:00:00.000Z',
      escalatedTo: null,
      sourceRule: 'PREDICTIVE_CERT_RENEWAL',
      completedAt: null,
      createdAt: '2026-12-02T09:00:00.000Z',
    },
    {
      id: 'TSK-005',
      restaurantId: rest2Id,
      title: 'Verify deep freezer defrost cycle and log -18°C probe reading',
      category: 'TEMPERATURE',
      fboProfileType: 'RESTAURANT',
      scheduleRef: 'Schedule 4 Part V §4(c)',
      assignedToName: 'Arjun Reddy',
      assignedRole: 'Kitchen Manager',
      priority: 'HIGH',
      status: 'PENDING',
      dueAt: '2026-12-04T16:00:00.000Z',
      escalatedTo: null,
      sourceRule: 'DAILY_MORNING_PLAN',
      completedAt: null,
      createdAt: '2026-12-04T06:30:00.000Z',
    },
  ];
}

function createDefaultEvidenceLocker(
  rest1Id: string,
  licenceCredId: string,
  dairyBatchId: string
): EvidenceLockerItem[] {
  return [
    {
      id: 'EVL-001',
      restaurantId: rest1Id,
      title: 'Food Business Licence Credential Snapshot (DEMO)',
      documentCategory: 'OFFICIAL_CREDENTIAL',
      evidenceClass: 'A_CRYPTO_VERIFIED_CREDENTIAL',
      fileName: 'sample-kitchen-licence-vc.json',
      mimeType: 'application/json',
      fileSizeBytes: 2480,
      sha256Hash: 'a94d8f21e8c45b720f9e1a30b8c9d4e5f61234567890abcdef1234567890abcd',
      uploadedBy: 'Bharat Demo Food Authority (DEMO)',
      uploadedByRole: 'ISSUER',
      relatedEntityId: licenceCredId,
      retentionPolicy: '5 years (Regulatory Audit Retention)',
      verificationStatus: 'ISSUER_SIGNED',
      notes: 'Linked directly to Ed25519 signed licence credential in SETU demo wallet.',
      uploadedAt: '2026-12-01T08:16:00.000Z',
    },
    {
      id: 'EVL-002',
      restaurantId: rest1Id,
      title: 'Potable Water Lab Test Report — Q4 2026 (IS:10500)',
      documentCategory: 'CALIBRATION_REPORT',
      evidenceClass: 'C_OFFICIAL_DOCUMENT_DERIVED',
      fileName: 'adyar-potable-water-q4-2026.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 184320,
      sha256Hash: '4f1c9a77e2d31b568a0c2e4f6b8d0a1c3e5f7a9b1d3e5f7a9b1c3d5e7f9a1b3c',
      uploadedBy: 'Sample Kitchen Manager',
      uploadedByRole: 'RESTAURANT',
      relatedEntityId: 'REST-001',
      retentionPolicy: '3 years (Schedule 4 Compliance)',
      verificationStatus: 'HASH_VERIFIED',
      notes: 'NABL-format sample lab record uploaded for inspection readiness pack.',
      uploadedAt: '2026-11-22T10:15:00.000Z',
    },
    {
      id: 'EVL-003',
      restaurantId: rest1Id,
      title: 'Cold-Chain Delivery Invoice & Dispatch Temperature Log',
      documentCategory: 'SUPPLIER_DOCUMENT',
      evidenceClass: 'D_RESTAURANT_SUBMITTED',
      fileName: 'kaveri-farms-dairy-invoice-01.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 94210,
      sha256Hash: '7c3e5b91a4f62d801c3e5a7b9d1f3a5c7e9b1d3f5a7c9e1b3d5f7a9c1e3b5d7f',
      uploadedBy: 'Kaveri Cold Farms Dispatch',
      uploadedByRole: 'SUPPLIER',
      relatedEntityId: dairyBatchId,
      retentionPolicy: '2 years (Supply Chain Traceability)',
      verificationStatus: 'HASH_VERIFIED',
      notes: 'Matches BATCH-2026-DAIRY-01 dispatch receipt.',
      uploadedAt: '2026-12-02T05:45:00.000Z',
    },
  ];
}

function createDefaultFoodRecalls(
  rest1Id: string,
  rest1Name: string,
  rest2Id: string,
  rest2Name: string,
  supplierId: string,
  supplierName: string
): FoodRecallRecord[] {
  return [
    {
      id: 'RCL-SEED-01',
      recallCode: 'RCL-2026-DAIRY-001',
      rootBatchId: 'BATCH-2026-DAIRY-01',
      supplierId,
      supplierName,
      productName: 'Fresh Malai Paneer (5 kg Vacuum Packs)',
      reason: 'Precautionary cold-chain excursion check: simulated chiller reading reached 8.7°C during storage window.',
      severity: 'PRECAUTIONARY',
      affectedBatchIds: ['BATCH-2026-DAIRY-01'],
      affectedRestaurantIds: [rest1Id, rest2Id],
      affectedRestaurantNames: [rest1Name, rest2Name],
      status: 'INVESTIGATING',
      correctiveActions: [
        {
          id: 'RCA-01',
          restaurantId: rest1Id,
          action: 'Quarantined remaining 2 packs in Chiller 1 pending organoleptic & supervisor verification.',
          loggedBy: 'Sample Kitchen Manager',
          loggedAt: '2026-12-03T12:00:00.000Z',
        },
      ],
      aiInvestigatorSummary:
        'Traceability graph linked 1 supplier (Kaveri Cold Farms) → 1 dairy batch (BATCH-2026-DAIRY-01) → 2 recipient premises. Recommend verifying receiver temperature logs at both outlets before clearing remaining stock.',
      initiatedBy: 'Demo Inspector (DEMO)',
      createdAt: '2026-12-03T11:30:00.000Z',
      updatedAt: '2026-12-03T12:00:00.000Z',
    },
  ];
}

function createDefaultKitchenZones(rest1Id: string, rest2Id: string): KitchenZoneTwin[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'ZONE-R1-CHILL1',
      restaurantId: rest1Id,
      zoneName: 'Refrigerator 1 (Dairy & Veg)',
      zoneType: 'REFRIGERATOR',
      status: 'CRITICAL',
      temperatureC: 8.7,
      humidityPct: 72,
      doorOpenMinutes: 14,
      targetMinC: 0,
      targetMaxC: 4,
      assignedStaff: 'Ramesh Nair (Kitchen Manager)',
      sensorId: 'SENS-CHN-CHILLER-01',
      lastCalibratedAt: '2026-11-01',
      linkedBatchIds: ['BATCH-2026-DAIRY-01'],
      pendingTaskCount: 1,
      isSimulated: true,
      updatedAt: now,
    },
    {
      id: 'ZONE-R1-CHILL2',
      restaurantId: rest1Id,
      zoneName: 'Refrigerator 2 (Raw Poultry)',
      zoneType: 'REFRIGERATOR',
      status: 'NOMINAL',
      temperatureC: 2.1,
      humidityPct: 68,
      doorOpenMinutes: 1,
      targetMinC: -2,
      targetMaxC: 4,
      assignedStaff: 'Ramesh Nair (Kitchen Manager)',
      sensorId: 'SENS-CHN-CHILLER-02',
      lastCalibratedAt: '2026-11-01',
      linkedBatchIds: ['BATCH-2026-PLTY-02'],
      pendingTaskCount: 0,
      isSimulated: true,
      updatedAt: now,
    },
    {
      id: 'ZONE-R1-FREEZER',
      restaurantId: rest1Id,
      zoneName: 'Deep Freezer Unit',
      zoneType: 'FREEZER',
      status: 'NOMINAL',
      temperatureC: -19.4,
      humidityPct: 55,
      doorOpenMinutes: 0,
      targetMinC: -24,
      targetMaxC: -18,
      assignedStaff: 'Suresh Babu (Store Manager)',
      sensorId: 'SENS-CHN-FREEZER-01',
      lastCalibratedAt: '2026-10-15',
      linkedBatchIds: [],
      pendingTaskCount: 0,
      isSimulated: true,
      updatedAt: now,
    },
    {
      id: 'ZONE-R1-DRY',
      restaurantId: rest1Id,
      zoneName: 'Dry Storage Pantry',
      zoneType: 'DRY_STORAGE',
      status: 'WARNING',
      temperatureC: 23.5,
      humidityPct: 64,
      doorOpenMinutes: 0,
      targetMinC: 10,
      targetMaxC: 25,
      assignedStaff: 'Suresh Babu (Store Manager)',
      sensorId: 'SENS-CHN-DRY-01',
      lastCalibratedAt: '2026-09-20',
      linkedBatchIds: [],
      pendingTaskCount: 1,
      isSimulated: true,
      updatedAt: now,
    },
    {
      id: 'ZONE-R1-PREP',
      restaurantId: rest1Id,
      zoneName: 'Food Preparation & Cooking Line',
      zoneType: 'PREP_ZONE',
      status: 'NOMINAL',
      temperatureC: 26.0,
      humidityPct: 58,
      assignedStaff: 'Meera Sundaram (Food Safety Supervisor)',
      linkedBatchIds: ['BATCH-2026-DAIRY-01', 'BATCH-2026-PLTY-02'],
      pendingTaskCount: 1,
      isSimulated: true,
      updatedAt: now,
    },
    {
      id: 'ZONE-R1-CLEAN',
      restaurantId: rest1Id,
      zoneName: 'Dishwash & Waste Segregation Zone',
      zoneType: 'CLEANING_ZONE',
      status: 'NOMINAL',
      temperatureC: 25.0,
      humidityPct: 66,
      assignedStaff: 'Kavitha M. (Cleaning Staff)',
      linkedBatchIds: [],
      pendingTaskCount: 0,
      isSimulated: true,
      updatedAt: now,
    },
    {
      id: 'ZONE-R2-CHILL1',
      restaurantId: rest2Id,
      zoneName: 'Main Chiller (Dairy & Gravies)',
      zoneType: 'REFRIGERATOR',
      status: 'NOMINAL',
      temperatureC: 3.2,
      humidityPct: 69,
      doorOpenMinutes: 2,
      targetMinC: 0,
      targetMaxC: 4,
      assignedStaff: 'Arjun Reddy (Kitchen Manager)',
      sensorId: 'SENS-BLR-CHILLER-01',
      lastCalibratedAt: '2026-11-12',
      linkedBatchIds: ['BATCH-2026-DAIRY-01'],
      pendingTaskCount: 1,
      isSimulated: true,
      updatedAt: now,
    },
  ];
}

function createDefaultTrainingProgress(rest1Id: string): TrainingModuleProgress[] {
  return [
    {
      id: 'TRN-MOD-01',
      restaurantId: rest1Id,
      moduleId: 'MOD-HANDWASH',
      moduleTitle: 'WHO 6-Step Handwashing & Personal Hygiene',
      targetRole: 'All Food Handlers',
      completedBy: 'Kavitha M.',
      scorePct: 100,
      passed: true,
      completedAt: '2026-12-01T09:10:00.000Z',
    },
    {
      id: 'TRN-MOD-02',
      restaurantId: rest1Id,
      moduleId: 'MOD-COLDCHAIN',
      moduleTitle: 'Temperature Danger Zone (5°C–60°C) & Cold-Chain Control',
      targetRole: 'Kitchen Manager',
      completedBy: 'Ramesh Nair',
      scorePct: 85,
      passed: true,
      completedAt: '2026-12-02T14:25:00.000Z',
    },
  ];
}

let cachedDb: DatabaseSchema | null = null;

export function getDb(): DatabaseSchema {
  if (cachedDb) return cachedDb;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.credentials)) {
        // Hydrate Bharat FoodSafe 3.0 collections seamlessly on existing snapshots
        const rest1 = parsed.restaurants[0];
        const rest2 = parsed.restaurants[1] ?? rest1;
        const sup = parsed.organisations.find((o) => o.orgType === 'SUPPLIER');
        let migrated = false;
        if (!Array.isArray(parsed.allergen_menu_items) && rest1) {
          parsed.allergen_menu_items = createDefaultAllergenMenu(rest1.id, rest2.id);
          migrated = true;
        }
        if (!Array.isArray(parsed.staff_tasks) && rest1) {
          parsed.staff_tasks = createDefaultStaffTasks(rest1.id, rest2.id);
          migrated = true;
        }
        if (!Array.isArray(parsed.evidence_locker) && rest1) {
          parsed.evidence_locker = createDefaultEvidenceLocker(
            rest1.id,
            parsed.credentials[0]?.credentialId ?? 'CRED-LIC-BFS001',
            parsed.food_batches[0]?.batchId ?? 'BATCH-2026-DAIRY-01'
          );
          migrated = true;
        }
        if (!Array.isArray(parsed.food_recalls) && rest1) {
          parsed.food_recalls = createDefaultFoodRecalls(
            rest1.id,
            rest1.name,
            rest2.id,
            rest2.name,
            sup?.id ?? 'ORG-SUP-01',
            sup?.name ?? 'Kaveri Cold Farms & Dairy Distributors (DEMO)'
          );
          migrated = true;
        }
        if (!Array.isArray(parsed.kitchen_zones) && rest1) {
          parsed.kitchen_zones = createDefaultKitchenZones(rest1.id, rest2.id);
          migrated = true;
        }
        if (!Array.isArray(parsed.training_module_progress) && rest1) {
          parsed.training_module_progress = createDefaultTrainingProgress(rest1.id);
          migrated = true;
        }
        if (!parsed.sethu_state || typeof parsed.sethu_state !== 'object') {
          parsed.sethu_state = createDefaultSethuState();
          migrated = true;
        }
        for (const demoUser of parsed.users) {
          if (
            demoUser.isDemoAccount &&
            (!demoUser.passwordSalt ||
              !demoUser.passwordHash ||
              !verifyPassword(DEMO_ACCOUNT_DEFAULT_PASSWORD, demoUser.passwordSalt, demoUser.passwordHash))
          ) {
            const { hash, salt } = hashPassword(DEMO_ACCOUNT_DEFAULT_PASSWORD);
            demoUser.passwordHash = hash;
            demoUser.passwordSalt = salt;
            migrated = true;
          }
        }
        cachedDb = parsed;
        if (migrated) saveDb();
        return cachedDb;
      }
    } catch {
      // Fall through to re-seed cleanly
    }
  }
  cachedDb = createSeedDatabase();
  saveDb();
  return cachedDb;
}

export function saveDb(): void {
  if (!cachedDb) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cachedDb, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function resetDemoDb(): DatabaseSchema {
  cachedDb = createSeedDatabase();
  saveDb();
  return cachedDb;
}

export function appendAuditLog(params: {
  actorId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  ipAddress?: string;
}): AuditLog {
  const db = getDb();
  const prevLogHash =
    db.audit_logs.length > 0
      ? db.audit_logs[db.audit_logs.length - 1].logHash
      : 'GENESIS_AUDIT_CHAIN_0000000000000000';
  const createdAt = new Date().toISOString();
  const logHash = computeAuditLogHash({
    actorId: params.actorId,
    actorRole: params.actorRole,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    details: params.details,
    createdAt,
    prevLogHash,
  });
  const entry: AuditLog = {
    id: generateId('AUD'),
    actorId: params.actorId,
    actorRole: params.actorRole,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    details: params.details,
    ipAddress: params.ipAddress ?? '127.0.0.1',
    prevLogHash,
    logHash,
    createdAt,
  };
  db.audit_logs.push(entry);
  saveDb();
  return entry;
}

export function appendSecurityAlert(params: {
  riskCategory: SecurityAlert['riskCategory'];
  alertType: SecurityAlert['alertType'];
  detectedReason: string;
  relatedCredentialId?: string | null;
  relatedRestaurantId?: string | null;
  suggestedInvestigation: string;
}): SecurityAlert {
  const db = getDb();
  const alert: SecurityAlert = {
    id: generateId('ALRT'),
    eventId: generateId('SEC-EVT'),
    riskCategory: params.riskCategory,
    alertType: params.alertType,
    detectedReason: params.detectedReason,
    relatedCredentialId: params.relatedCredentialId ?? null,
    relatedRestaurantId: params.relatedRestaurantId ?? null,
    suggestedInvestigation: params.suggestedInvestigation,
    status: 'OPEN',
    resolvedBy: null,
    createdAt: new Date().toISOString(),
  };
  db.security_alerts.unshift(alert);
  saveDb();
  return alert;
}

export function sanitizeUser(user: UserInternal): UserPublic {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    organisationId: user.organisationId ?? null,
    issuerId: user.issuerId ?? null,
    restaurantId: user.restaurantId ?? null,
    status: user.status,
    isDemoAccount: user.isDemoAccount,
    createdAt: user.createdAt,
  };
}

export function sanitizeIssuer(issuer: IssuerRecordInternal) {
  const { privateKeyPem: _omit, ...pub } = issuer;
  return pub;
}
