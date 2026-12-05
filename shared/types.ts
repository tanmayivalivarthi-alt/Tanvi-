export type UserRole =
  | 'ADMIN'
  | 'ISSUER'
  | 'INSPECTOR'
  | 'RESTAURANT'
  | 'CONSUMER'
  | 'SUPPLIER';

export type CredentialType =
  | 'FOOD_BUSINESS_LICENCE'
  | 'HYGIENE_INSPECTION'
  | 'FOOD_SAFETY_TRAINING'
  | 'INSPECTION_OUTCOME'
  | 'FOOD_BATCH_COMPLIANCE';

export type CredentialStatusValue = 'ACTIVE' | 'REVOKED' | 'EXPIRED' | 'SUPERSEDED';

export type VerificationOutcome =
  | 'VALID'
  | 'EXPIRED'
  | 'REVOKED'
  | 'INVALID SIGNATURE'
  | 'UNTRUSTED ISSUER'
  | 'PREMISES MISMATCH'
  | 'STATUS UNAVAILABLE';

export type BatchEventType =
  | 'CREATED'
  | 'DISPATCHED'
  | 'RECEIVED'
  | 'STORED'
  | 'TEMPERATURE_ALERT'
  | 'USED'
  | 'DISCARDED';

export type SupportedLanguage = 'en' | 'hi' | 'kn' | 'ta' | 'te';

export type VerificationPurpose =
  | 'CONSUMER_DINING_CHECK'
  | 'DELIVERY_PLATFORM_ONBOARDING'
  | 'SUPPLIER_PROCUREMENT_AUDIT'
  | 'TRAINING_COMPLIANCE_CHECK';

export interface UserPublic {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  organisationId?: string | null;
  issuerId?: string | null;
  restaurantId?: string | null;
  status: 'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED';
  isDemoAccount: boolean;
  createdAt: string;
}

export interface Organisation {
  id: string;
  name: string;
  orgType: 'FOOD_AUTHORITY' | 'INSPECTION_AGENCY' | 'TRAINING_PROVIDER' | 'SUPPLIER' | 'RESTAURANT_GROUP';
  registrationCode: string;
  city: string;
  state: string;
  contactEmail: string;
  status: 'ACTIVE' | 'PENDING' | 'SUSPENDED';
  isDemoData: boolean;
  createdAt: string;
}

export interface IssuerPublic {
  id: string;
  organisationId: string;
  issuerDid: string;
  authorityName: string;
  authorityType: 'FOOD_AUTHORITY' | 'INSPECTION_AGENCY' | 'TRAINING_PROVIDER';
  allowedCredentialTypes: CredentialType[];
  publicKeyPem: string;
  keyId: string;
  approvalStatus: 'APPROVED' | 'PENDING' | 'REVOKED';
  approvedBy?: string | null;
  approvedAt?: string | null;
  trustMode: 'DEMO_CRYPTO_ADAPTER' | 'SETU_SANDBOX';
  isDemoData: boolean;
  createdAt: string;
}

export interface Restaurant {
  id: string;
  trustId: string;
  name: string;
  premisesRef: string;
  fssaiDemoRef: string;
  address: string;
  city: string;
  state: string;
  category: string;
  ownerDisplayName: string;
  status: 'ACTIVE' | 'SUSPENDED';
  isDemoData: boolean;
  createdBy: string;
  createdAt: string;
}

export interface CredentialClaims {
  summary: string;
  licenceCategory?: string;
  licenceNumberDemo?: string;
  hygieneRating?: string;
  schemeVersion?: string;
  inspectionDate?: string;
  inspectionOutcome?: string;
  inspectionScope?: string;
  courseName?: string;
  supervisorRef?: string;
  batchId?: string;
  conditions?: string;
  [key: string]: string | number | boolean | undefined;
}

export interface VerifiableCredential {
  id: string;
  credentialId: string;
  issuerId: string;
  issuerName: string;
  issuerDid: string;
  issuerAuthorityType: string;
  restaurantId: string;
  restaurantTrustId: string;
  restaurantName: string;
  premisesRef: string;
  credentialType: CredentialType;
  claims: CredentialClaims;
  issueDate: string;
  expiryDate: string;
  status: CredentialStatusValue;
  signatureB64: string;
  signatureAlgorithm: 'Ed25519';
  payloadHash: string;
  keyId: string;
  trustSource: 'DEMO_CRYPTO_ADAPTER' | 'SETU_SANDBOX';
  credentialVersion: number;
  supersededBy?: string | null;
  revokedAt?: string | null;
  revocationReason?: string | null;
  issuedAt: string;
  isDemoData: boolean;
}

export interface CredentialVerificationDetail {
  credentialId: string;
  credentialType: CredentialType;
  issuerId: string;
  issuerName: string;
  issuerDid: string;
  outcome: VerificationOutcome;
  checks: {
    issuerTrusted: boolean;
    signatureValid: boolean;
    integrityValid: boolean;
    notExpired: boolean;
    notRevoked: boolean;
    premisesMatched: boolean;
    statusServiceReachable: boolean;
  };
  issueDate: string;
  expiryDate: string;
  revocationReason?: string | null;
  disclosedClaims: Partial<CredentialClaims>;
  hiddenClaimCount: number;
  signatureAlgorithm: string;
  trustSource: string;
}

export interface RestaurantVerificationResponse {
  requestId: string;
  verifiedAt: string;
  latencyMs: number;
  verificationMode: 'DEMO_CRYPTO_ADAPTER' | 'SETU_SANDBOX';
  trustSourceLabel: string;
  purpose: VerificationPurpose;
  purposeDescription: string;
  overallOutcome: VerificationOutcome;
  restaurant: {
    id: string;
    trustId: string;
    name: string;
    premisesRef: string;
    address: string;
    city: string;
    state: string;
    category: string;
    isDemoData: boolean;
  };
  privacyNotice: string;
  claimsRequestedCount: number;
  claimsSharedCount: number;
  credentials: CredentialVerificationDetail[];
  disclaimer: string;
}

export interface InspectionRecord {
  id: string;
  restaurantId: string;
  restaurantName: string;
  inspectorId: string;
  issuerId: string;
  inspectionDate: string;
  schemeVersion: string;
  scoreSummary: string;
  outcome: 'PASSED' | 'CONDITIONAL_PASS' | 'REINSPECTION_REQUIRED' | 'FAILED';
  observations: string[];
  violations: string[];
  correctiveActions: string[];
  status: 'COMPLETED' | 'OPEN_ACTIONS';
  isDemoData: boolean;
  createdAt: string;
}

export interface TrainingRecord {
  id: string;
  restaurantId: string;
  providerIssuerId: string;
  providerName: string;
  courseName: string;
  supervisorRef: string;
  completionDate: string;
  expiryDate: string;
  trainedStaffCount: number;
  status: 'ACTIVE' | 'EXPIRED';
  isDemoData: boolean;
  createdAt: string;
}

export interface FoodBatch {
  id: string;
  batchId: string;
  supplierId: string;
  supplierName: string;
  foodCategory: 'DAIRY' | 'POULTRY' | 'SEAFOOD' | 'PRODUCE' | 'DRY_GOODS' | 'FROZEN';
  productName: string;
  quantity: string;
  productionDate: string;
  expiryDate: string;
  dispatchDate: string;
  receivingRestaurantId: string;
  receivingRestaurantName: string;
  storageConditions: string;
  minTempC: number;
  maxTempC: number;
  batchStatus: BatchEventType;
  isDemoData: boolean;
  createdAt: string;
}

export interface BatchEvent {
  id: string;
  batchId: string;
  eventType: BatchEventType;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  location: string;
  notes: string;
  metadata?: Record<string, string | number | boolean>;
  timestamp: string;
  previousHash: string;
  currentHash: string;
  chainType: 'LOCAL_SHA256_HASH_CHAIN';
}

export interface SensorEvent {
  id: string;
  sensorId: string;
  batchId: string;
  productName?: string;
  foodCategory?: string;
  temperature: number;
  unit: 'C';
  thresholdMin: number;
  thresholdMax: number;
  isAnomaly: boolean;
  dataSource: 'SIMULATED';
  sensorHealth: 'NOMINAL' | 'CALIBRATION_DUE' | 'DEGRADED';
  recordedAt: string;
}

export interface TemperatureThreshold {
  foodCategory: FoodBatch['foodCategory'];
  label: string;
  minTempC: number;
  maxTempC: number;
  guidance: string;
}

export interface HygieneObservationInput {
  restaurantId: string;
  fridgeTempC: number | null;
  freezerTempC: number | null;
  kitchenCleanliness: 'EXCELLENT' | 'SATISFACTORY' | 'NEEDS_ATTENTION' | 'POOR' | 'UNKNOWN';
  foodStoragePractice: 'SEGREGATED_LABELLED' | 'PARTIAL' | 'UNSEGREGATED' | 'UNKNOWN';
  pestObservations: 'NONE' | 'MINOR_SIGNS' | 'ACTIVE_INFESTATION' | 'UNKNOWN';
  staffHygiene: 'COMPLIANT' | 'MINOR_GAPS' | 'NON_COMPLIANT' | 'UNKNOWN';
  cleaningRecordsComplete: 'COMPLETE' | 'INCOMPLETE' | 'MISSING' | 'UNKNOWN';
  trainingStatus: 'ALL_CERTIFIED' | 'PARTIAL_OR_EXPIRING' | 'NONE' | 'UNKNOWN';
  wasteManagement: 'COVERED_SEGREGATED' | 'OVERFLOWING_OR_OPEN' | 'UNKNOWN';
  expiredStockFound: 'NONE' | 'NEAR_EXPIRY' | 'EXPIRED_PRESENT' | 'UNKNOWN';
  notes?: string;
  language?: SupportedLanguage;
}

export interface StructuredHygieneRiskResult {
  risk_index: number;
  risk_category: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' | 'INSUFFICIENT_DATA';
  confidence: 'LOW' | 'MEDIUM' | 'HIGH';
  observations: string[];
  risk_factors: Array<{
    factor: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    rule_triggered: string;
    points: number;
    evidence: string;
  }>;
  recommendations: string[];
  priority_actions: Array<{
    priority: 'IMMEDIATE' | 'HIGH' | 'MEDIUM';
    action: string;
    evidence: string;
    rationale: string;
  }>;
  evidence: string[];
  limitations: string[];
  deterministic_summary: string;
  ai_narrative?: string;
  ai_status: 'GEMINI_ENHANCED' | 'DETERMINISTIC_ONLY_AI_ERROR';
  ai_error?: string;
  disclaimer: string;
  language: SupportedLanguage;
}

export interface SecurityAlert {
  id: string;
  eventId: string;
  riskCategory: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  alertType:
    | 'FAILED_SIGNATURE'
    | 'REVOKED_PRESENTATION'
    | 'EXPIRED_PRESENTATION'
    | 'PREMISES_MISMATCH'
    | 'SUSPICIOUS_ISSUER'
    | 'RATE_ANOMALY'
    | 'BATCH_HASH_MISMATCH'
    | 'UNAUTHORIZED_ACCESS_ATTEMPT';
  detectedReason: string;
  relatedCredentialId?: string | null;
  relatedRestaurantId?: string | null;
  suggestedInvestigation: string;
  status: 'OPEN' | 'INVESTIGATING' | 'RESOLVED';
  resolvedBy?: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  ipAddress: string;
  prevLogHash: string;
  logHash: string;
  createdAt: string;
}

export interface ChecklistItem {
  id: string;
  restaurantId: string;
  category: string;
  scheduleRef: string;
  itemText: string;
  completed: boolean;
  checkedBy?: string | null;
  checkedAt?: string | null;
}

export type EvidenceClassification =
  | 'A_CRYPTO_VERIFIED_CREDENTIAL'
  | 'B_AUTHORITATIVE_EXTERNAL_RECORD'
  | 'C_OFFICIAL_DOCUMENT_DERIVED'
  | 'D_RESTAURANT_SUBMITTED'
  | 'E_SENSOR_GENERATED'
  | 'F_AI_INFERENCE'
  | 'G_UNVERIFIED_USER_REPORT';

export interface EvidenceTag {
  classification: EvidenceClassification;
  label: string;
  source: string;
  referenceId?: string;
  verificationStatus: string;
  timestamp: string;
}

export interface AllergenMenuItem {
  id: string;
  restaurantId: string;
  dishName: string;
  category: string;
  ingredients: string[];
  allergens: string[];
  crossContactWarnings: string[];
  linkedBatchIds: string[];
  confirmedByRestaurant: boolean;
  lastUpdatedAt: string;
  evidenceClass: 'D_RESTAURANT_SUBMITTED';
}

export interface StaffTask {
  id: string;
  restaurantId: string;
  title: string;
  category: 'TEMPERATURE' | 'SANITATION' | 'STOCK_EXPIRY' | 'PEST_CONTROL' | 'TRAINING' | 'CORRECTIVE_ACTION';
  fboProfileType: 'RESTAURANT' | 'BAKERY' | 'CLOUD_KITCHEN' | 'DAIRY' | 'STREET_FOOD' | 'CATERING';
  scheduleRef: string;
  assignedToName: string;
  assignedRole: 'Kitchen Manager' | 'Cleaning Staff' | 'Store Manager' | 'Food Safety Supervisor';
  priority: 'IMMEDIATE' | 'HIGH' | 'MEDIUM' | 'LOW';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE';
  dueAt: string;
  escalatedTo?: string | null;
  sourceRule?: string;
  completedAt?: string | null;
  createdAt: string;
}

export interface EvidenceLockerItem {
  id: string;
  restaurantId: string;
  title: string;
  documentCategory:
    | 'OFFICIAL_CREDENTIAL'
    | 'INSPECTION_RECORD'
    | 'CALIBRATION_REPORT'
    | 'CLEANING_RECORD'
    | 'TRAINING_EVIDENCE'
    | 'SUPPLIER_DOCUMENT'
    | 'CORRECTIVE_ACTION_EVIDENCE';
  evidenceClass: EvidenceClassification;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hash: string;
  uploadedBy: string;
  uploadedByRole: UserRole;
  relatedEntityId?: string | null;
  retentionPolicy: string;
  verificationStatus: 'HASH_VERIFIED' | 'ISSUER_SIGNED' | 'SELF_SUBMITTED' | 'PENDING_REVIEW';
  notes?: string;
  uploadedAt: string;
}

export interface FoodRecallRecord {
  id: string;
  recallCode: string;
  rootBatchId: string;
  supplierId: string;
  supplierName: string;
  productName: string;
  reason: string;
  severity: 'CLASS_I_HIGH' | 'CLASS_II_MODERATE' | 'PRECAUTIONARY';
  affectedBatchIds: string[];
  affectedRestaurantIds: string[];
  affectedRestaurantNames: string[];
  status: 'ACTIVE' | 'INVESTIGATING' | 'CONTAINED' | 'CLOSED';
  correctiveActions: Array<{
    id: string;
    restaurantId: string;
    action: string;
    loggedBy: string;
    loggedAt: string;
  }>;
  aiInvestigatorSummary?: string;
  initiatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface KitchenZoneTwin {
  id: string;
  restaurantId: string;
  zoneName: string;
  zoneType: 'REFRIGERATOR' | 'FREEZER' | 'DRY_STORAGE' | 'PREP_ZONE' | 'CLEANING_ZONE';
  status: 'NOMINAL' | 'WARNING' | 'CRITICAL';
  temperatureC?: number | null;
  humidityPct?: number | null;
  doorOpenMinutes?: number;
  targetMinC?: number;
  targetMaxC?: number;
  assignedStaff: string;
  sensorId?: string;
  lastCalibratedAt?: string;
  linkedBatchIds: string[];
  pendingTaskCount: number;
  isSimulated: true;
  updatedAt: string;
}

export interface TrustGraphNode {
  id: string;
  type: 'SUPPLIER' | 'BATCH' | 'RESTAURANT' | 'CREDENTIAL' | 'ISSUER' | 'SENSOR' | 'INSPECTION' | 'RECALL';
  label: string;
  sublabel: string;
  status: 'OK' | 'WARNING' | 'CRITICAL' | 'INFO';
  evidenceClass: EvidenceClassification;
  metadata: Record<string, string | number | boolean | undefined>;
}

export interface TrustGraphEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  critical?: boolean;
}

export interface TrainingModuleProgress {
  id: string;
  restaurantId: string;
  moduleId: string;
  moduleTitle: string;
  targetRole: string;
  completedBy: string;
  scorePct: number;
  passed: boolean;
  completedAt: string;
}

export type DocumentIntelligenceType =
  | 'INSPECTION_REPORT'
  | 'FOOD_LICENCE'
  | 'FOOD_HANDLER_CERT'
  | 'SUPPLIER_DOC'
  | 'CALIBRATION_CERT'
  | 'FOOD_INVOICE_OCR'
  | 'FOOD_LABEL_OCR';

export interface DocumentExtractionResult {
  document_type: DocumentIntelligenceType;
  organisation_name: string;
  relevant_identifier: string;
  dates: string[];
  expiry_date: string;
  product_or_batch_details: string[];
  observations: string[];
  violations: string[];
  corrective_actions: string[];
  compliance_deadlines: string[];
  source_pages: string[];
  summary: string;
  extraction_confidence: 'LOW' | 'MEDIUM' | 'HIGH';
  limitations: string[];
  evidence_classification: EvidenceClassification;
  file_sha256: string;
  requires_human_confirmation: true;
  disclaimer: string;
  model: string;
}

export interface KitchenVisionObservationResult {
  prototype_mode: true;
  image_reference: string;
  file_sha256: string;
  evidence_classification: 'F_AI_INFERENCE';
  overall_observation_summary: string;
  detections: Array<{
    category: string;
    observation: string;
    confidence: 'LOW' | 'MEDIUM' | 'HIGH';
    potential_concern: string;
    suggested_human_inspection: string;
  }>;
  limitations: string[];
  disclaimer: string;
  model: string;
}

export interface Complaint {
  id: string;
  restaurantId: string;
  submittedBy: string;
  category: string;
  description: string;
  batchId?: string | null;
  credentialId?: string | null;
  aiUrgency?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  aiRoutingCategory?: string;
  status: 'OPEN' | 'UNDER_REVIEW' | 'CLOSED';
  createdAt: string;
}

// ==================== CHAINFORGE LIVE SETHU PLATFORM INTEGRATION TYPES ====================

export type SethuSchemaRawStatus = 'pending' | 'active' | 'rejected' | 'revoked';
export type SethuSchemaDisplayStatus = 'NOT_REGISTERED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';
export type SethuIssuerRawStatus = 'Requested' | 'Approved' | 'Revoked';
export type SethuIssuerDisplayStatus = 'NOT_REQUESTED' | 'PENDING' | 'APPROVED' | 'REVOKED';

export interface SethuDidRecord {
  did: string;
  subject_type: string;
  label: string | null;
  role: string | null;
  deactivated: boolean;
  document?: Record<string, unknown>;
}

export interface SethuSchemaRecord {
  schema_id: string;
  author_did: string;
  name: string;
  version: string;
  schema_hash: string;
  schema_uri: string;
  created_event_hash?: string;
  created_at?: number;
  document_url: string;
  status?: SethuSchemaRawStatus;
  credential_type?: string;
  disclosable?: string[];
  team_name?: string;
}

export interface SethuIssuerPermissionRecord {
  issuer_did: string;
  schema_id: string;
  status: SethuIssuerRawStatus;
  decided_by: string | null;
  latest_event_hash?: string;
  requested_at?: number;
  updated_at?: number;
}

export interface SethuCredentialRecord {
  credential_id: string;
  format: string;
  issuer_did: string;
  holder_did: string;
  schema_id: string;
  credential: string;
  status?: Record<string, unknown> | null;
  created_at?: number;
  valid_until?: string | null;
  claims?: Record<string, unknown>;
  restaurantId?: string | null;
  restaurantName?: string | null;
  revoked?: boolean;
  suspended?: boolean;
}

export interface SethuRestaurantDidMapping {
  restaurantId: string;
  restaurantTrustId: string;
  restaurantName: string;
  holderDid: string;
  label: string;
  subjectType: 'Organization';
  role: 'holder';
  createdAt: string;
}

export interface SethuPresentationRecord {
  id: string;
  credentialId: string;
  restaurantId: string;
  restaurantTrustId: string;
  restaurantName: string;
  holderDid: string;
  issuerDid: string;
  schemaId: string;
  format: 'vc+sd-jwt' | 'vp+jwt' | string;
  presentation: string;
  disclosedClaims: string[];
  nonce: string;
  audience: string;
  expiresAt: string;
  nonceUsed: boolean;
  nonceUsedAt?: string | null;
  createdAt: string;
}

export interface SethuVerifyCheck {
  name:
    | 'format'
    | 'signature'
    | 'issuer_did_active'
    | 'issuer_approved'
    | 'schema_match'
    | 'validity_period'
    | 'revocation_status'
    | 'suspension_status'
    | 'holder_binding'
    | string;
  passed: boolean;
  detail: string;
}

export interface SethuVerificationHistoryRecord {
  id: string;
  presentationId?: string | null;
  credentialId?: string | null;
  restaurantId?: string | null;
  restaurantName?: string | null;
  nonce?: string | null;
  audience?: string | null;
  valid: boolean;
  verdict: 'VERIFIED' | 'REVOKED' | 'SUSPENDED' | 'NONCE_REPLAYED' | 'NONCE_EXPIRED' | 'FAILED' | 'NETWORK_ERROR';
  format: string | null;
  issuer: string | null;
  holder: string | null;
  schema_id: string | null;
  claims: Record<string, unknown> | null;
  checks: SethuVerifyCheck[];
  errorMessage?: string | null;
  verifiedAt: string;
}

export interface SethuRevocationHistoryRecord {
  id: string;
  credentialId: string;
  schemaId: string;
  restaurantId?: string | null;
  restaurantName?: string | null;
  revoked: boolean;
  suspended: boolean;
  revokedBy: string;
  reason: string;
  revokedAt: string;
}

export interface SethuIntegrationState {
  teamName: 'CHAINFORGE';
  baseUrl: string;
  lastSyncedAt: string | null;
  lastHealthOk: boolean | null;
  lastSyncError: string | null;
  existingIssuerDid: SethuDidRecord | null;
  existingHumanHolderDid: SethuDidRecord | null;
  allDids: SethuDidRecord[];
  schemas: SethuSchemaRecord[];
  approvedSchemas: SethuSchemaRecord[];
  issuerPermissions: SethuIssuerPermissionRecord[];
  foodSafeSchemaId: string;
  foodSafeSchemaStatus: SethuSchemaDisplayStatus;
  foodSafeIssuerStatus: SethuIssuerDisplayStatus;
  restaurantDidMappings: SethuRestaurantDidMapping[];
  issuedCredentials: SethuCredentialRecord[];
  heldCredentials: SethuCredentialRecord[];
  presentations: SethuPresentationRecord[];
  verificationHistory: SethuVerificationHistoryRecord[];
  revocationHistory: SethuRevocationHistoryRecord[];
}
