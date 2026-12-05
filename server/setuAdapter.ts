import type {
  CredentialClaims,
  CredentialStatusValue,
  CredentialType,
  CredentialVerificationDetail,
  VerificationOutcome,
  VerificationPurpose,
  VerifiableCredential,
} from '../shared/types.ts';
import {
  generateEd25519KeyPair,
  generateId,
  signCanonicalPayload,
  verifyCanonicalSignature,
} from './crypto.ts';

export interface IssuerRecordInternal {
  id: string;
  organisationId: string;
  issuerDid: string;
  authorityName: string;
  authorityType: 'FOOD_AUTHORITY' | 'INSPECTION_AGENCY' | 'TRAINING_PROVIDER';
  allowedCredentialTypes: CredentialType[];
  publicKeyPem: string;
  privateKeyPem: string;
  keyId: string;
  approvalStatus: 'APPROVED' | 'PENDING' | 'REVOKED';
  approvedBy?: string | null;
  approvedAt?: string | null;
  trustMode: 'DEMO_CRYPTO_ADAPTER' | 'SETU_SANDBOX';
  isDemoData: boolean;
  createdAt: string;
}

export interface CredentialStatusRecord {
  credentialId: string;
  currentStatus: CredentialStatusValue;
  revokedAt?: string | null;
  revokedBy?: string | null;
  revocationReason?: string | null;
  updatedAt: string;
}

export interface CreateCredentialRequest {
  issuer: IssuerRecordInternal;
  restaurantId: string;
  restaurantTrustId: string;
  restaurantName: string;
  premisesRef: string;
  credentialType: CredentialType;
  claims: CredentialClaims;
  issueDate: string;
  expiryDate: string;
  credentialVersion?: number;
  credentialId?: string;
}

export interface VerifyCredentialOptions {
  credential: VerifiableCredential;
  issuer: IssuerRecordInternal | undefined;
  statusRecord: CredentialStatusRecord | undefined;
  expectedRestaurantId: string;
  expectedPremisesRef: string;
  purpose: VerificationPurpose;
  simulateStatusServiceDown?: boolean;
  overrideSignatureB64?: string;
  overrideClaims?: CredentialClaims;
  overridePremisesRef?: string;
}

export interface SetuTrustAdapter {
  readonly mode: 'DEMO_CRYPTO_ADAPTER' | 'SETU_SANDBOX';
  readonly label: string;
  registerIssuer(params: {
    organisationId: string;
    authorityName: string;
    authorityType: 'FOOD_AUTHORITY' | 'INSPECTION_AGENCY' | 'TRAINING_PROVIDER';
    allowedCredentialTypes: CredentialType[];
    approvalStatus: 'APPROVED' | 'PENDING' | 'REVOKED';
    approvedBy?: string | null;
  }): IssuerRecordInternal;
  createCredential(req: CreateCredentialRequest): VerifiableCredential;
  deliverCredential(credential: VerifiableCredential): { delivered: boolean; deliveryRef: string; deliveredAt: string };
  checkCredentialStatus(
    credentialId: string,
    statusRecord: CredentialStatusRecord | undefined,
    simulateOutage?: boolean
  ): { reachable: boolean; status?: CredentialStatusValue; revocationReason?: string | null };
  verifyCredential(options: VerifyCredentialOptions): CredentialVerificationDetail;
  revokeCredential(
    statusRecord: CredentialStatusRecord,
    revokedBy: string,
    reason: string
  ): CredentialStatusRecord;
}

/**
 * Canonical signing envelope — binds issuer identity, subject restaurant, premises reference,
 * credential type, version, validity dates, and claims into the Ed25519 signature.
 */
export function buildSignableEnvelope(cred: {
  credentialId: string;
  issuerId: string;
  issuerDid: string;
  restaurantId: string;
  restaurantTrustId: string;
  premisesRef: string;
  credentialType: CredentialType;
  claims: CredentialClaims;
  issueDate: string;
  expiryDate: string;
  credentialVersion: number;
  issuedAt: string;
}): Record<string, unknown> {
  return {
    credentialId: cred.credentialId,
    issuerId: cred.issuerId,
    issuerDid: cred.issuerDid,
    restaurantId: cred.restaurantId,
    restaurantTrustId: cred.restaurantTrustId,
    premisesRef: cred.premisesRef,
    credentialType: cred.credentialType,
    claims: cred.claims,
    issueDate: cred.issueDate,
    expiryDate: cred.expiryDate,
    credentialVersion: cred.credentialVersion,
    issuedAt: cred.issuedAt,
  };
}

/**
 * Purpose-bound claim minimisation (clearly noted as application-layer selective field presentation,
 * NOT zero-knowledge proofs).
 */
export function filterClaimsForPurpose(
  credentialType: CredentialType,
  claims: CredentialClaims,
  purpose: VerificationPurpose
): { disclosedClaims: Partial<CredentialClaims>; hiddenClaimCount: number } {
  const allKeys = Object.keys(claims).filter((k) => claims[k] !== undefined);
  let allowedKeys: string[];

  if (purpose === 'CONSUMER_DINING_CHECK') {
    allowedKeys = [
      'summary',
      'licenceCategory',
      'hygieneRating',
      'schemeVersion',
      'inspectionDate',
      'inspectionOutcome',
      'courseName',
    ];
  } else if (purpose === 'TRAINING_COMPLIANCE_CHECK') {
    allowedKeys = ['summary', 'courseName', 'supervisorRef'];
  } else if (purpose === 'SUPPLIER_PROCUREMENT_AUDIT') {
    allowedKeys = ['summary', 'licenceCategory', 'licenceNumberDemo', 'batchId', 'inspectionOutcome', 'conditions'];
  } else {
    // DELIVERY_PLATFORM_ONBOARDING
    allowedKeys = [
      'summary',
      'licenceCategory',
      'licenceNumberDemo',
      'hygieneRating',
      'schemeVersion',
      'inspectionDate',
      'inspectionOutcome',
      'courseName',
    ];
  }

  // Never disclose raw personal IDs even if somehow present
  const forbiddenPattern = /(aadhaar|pan|phone|mobile|personal_id|home_address)/i;
  const disclosedClaims: Partial<CredentialClaims> = {};
  let disclosedCount = 0;

  for (const key of allKeys) {
    if (allowedKeys.includes(key) && !forbiddenPattern.test(key)) {
      disclosedClaims[key] = claims[key];
      disclosedCount += 1;
    }
  }

  // Always preserve at least summary for readability
  if (disclosedCount === 0 && claims.summary) {
    disclosedClaims.summary = claims.summary;
    disclosedCount = 1;
  }

  return {
    disclosedClaims,
    hiddenClaimCount: Math.max(0, allKeys.length - disclosedCount),
  };
}

/**
 * LOCAL SIMULATION SETHU ADAPTER
 * Uses genuine server-side Ed25519 asymmetric cryptography and local status registry.
 * Never claims live Sethu network verification.
 */
export class DemoCryptoSetuAdapter implements SetuTrustAdapter {
  readonly mode = 'DEMO_CRYPTO_ADAPTER' as const;
  readonly label = 'Local Ed25519 Cryptographic Simulation (Sethu Adapter Interface)';

  registerIssuer(params: {
    organisationId: string;
    authorityName: string;
    authorityType: 'FOOD_AUTHORITY' | 'INSPECTION_AGENCY' | 'TRAINING_PROVIDER';
    allowedCredentialTypes: CredentialType[];
    approvalStatus: 'APPROVED' | 'PENDING' | 'REVOKED';
    approvedBy?: string | null;
  }): IssuerRecordInternal {
    const id = generateId('ISS');
    const kp = generateEd25519KeyPair();
    const slug = params.authorityName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 28);
    const now = new Date().toISOString();
    return {
      id,
      organisationId: params.organisationId,
      issuerDid: `did:foodsafe-demo:${slug}-${id.slice(-6).toLowerCase()}`,
      authorityName: params.authorityName,
      authorityType: params.authorityType,
      allowedCredentialTypes: params.allowedCredentialTypes,
      publicKeyPem: kp.publicKeyPem,
      privateKeyPem: kp.privateKeyPem,
      keyId: kp.keyId,
      approvalStatus: params.approvalStatus,
      approvedBy: params.approvalStatus === 'APPROVED' ? (params.approvedBy ?? 'SYSTEM_DEMO_SEED') : null,
      approvedAt: params.approvalStatus === 'APPROVED' ? now : null,
      trustMode: 'DEMO_CRYPTO_ADAPTER',
      isDemoData: true,
      createdAt: now,
    };
  }

  createCredential(req: CreateCredentialRequest): VerifiableCredential {
    if (req.issuer.approvalStatus !== 'APPROVED') {
      throw new Error('Issuer is not approved to issue credentials.');
    }
    if (!req.issuer.allowedCredentialTypes.includes(req.credentialType)) {
      throw new Error(
        `Issuer authority (${req.issuer.authorityName}) is not authorised for credential type ${req.credentialType}.`
      );
    }

    const credentialId = req.credentialId ?? generateId('CRED');
    const issuedAt = new Date().toISOString();
    const credentialVersion = req.credentialVersion ?? 1;

    const envelope = buildSignableEnvelope({
      credentialId,
      issuerId: req.issuer.id,
      issuerDid: req.issuer.issuerDid,
      restaurantId: req.restaurantId,
      restaurantTrustId: req.restaurantTrustId,
      premisesRef: req.premisesRef,
      credentialType: req.credentialType,
      claims: req.claims,
      issueDate: req.issueDate,
      expiryDate: req.expiryDate,
      credentialVersion,
      issuedAt,
    });

    const { signatureB64, payloadHash } = signCanonicalPayload(envelope, req.issuer.privateKeyPem);

    return {
      id: generateId('VC'),
      credentialId,
      issuerId: req.issuer.id,
      issuerName: req.issuer.authorityName,
      issuerDid: req.issuer.issuerDid,
      issuerAuthorityType: req.issuer.authorityType,
      restaurantId: req.restaurantId,
      restaurantTrustId: req.restaurantTrustId,
      restaurantName: req.restaurantName,
      premisesRef: req.premisesRef,
      credentialType: req.credentialType,
      claims: req.claims,
      issueDate: req.issueDate,
      expiryDate: req.expiryDate,
      status: 'ACTIVE',
      signatureB64,
      signatureAlgorithm: 'Ed25519',
      payloadHash,
      keyId: req.issuer.keyId,
      trustSource: 'DEMO_CRYPTO_ADAPTER',
      credentialVersion,
      supersededBy: null,
      revokedAt: null,
      revocationReason: null,
      issuedAt,
      isDemoData: true,
    };
  }

  deliverCredential(credential: VerifiableCredential) {
    return {
      delivered: true,
      deliveryRef: `DELIV-${credential.credentialId}`,
      deliveredAt: new Date().toISOString(),
    };
  }

  checkCredentialStatus(
    _credentialId: string,
    statusRecord: CredentialStatusRecord | undefined,
    simulateOutage = false
  ) {
    if (simulateOutage || !statusRecord) {
      return { reachable: false };
    }
    return {
      reachable: true,
      status: statusRecord.currentStatus,
      revocationReason: statusRecord.revocationReason ?? null,
    };
  }

  verifyCredential(options: VerifyCredentialOptions): CredentialVerificationDetail {
    const {
      credential,
      issuer,
      statusRecord,
      expectedRestaurantId,
      expectedPremisesRef,
      purpose,
      simulateStatusServiceDown = false,
      overrideSignatureB64,
      overrideClaims,
      overridePremisesRef,
    } = options;

    const effectiveClaims = overrideClaims ?? credential.claims;
    const effectiveSignature = overrideSignatureB64 ?? credential.signatureB64;
    const effectivePremisesRef = overridePremisesRef ?? credential.premisesRef;

    // 1. Issuer trust check
    const issuerTrusted = Boolean(
      issuer &&
        issuer.approvalStatus === 'APPROVED' &&
        issuer.allowedCredentialTypes.includes(credential.credentialType) &&
        issuer.issuerDid === credential.issuerDid
    );

    // 2. Cryptographic signature & payload integrity check
    const envelope = buildSignableEnvelope({
      credentialId: credential.credentialId,
      issuerId: credential.issuerId,
      issuerDid: credential.issuerDid,
      restaurantId: credential.restaurantId,
      restaurantTrustId: credential.restaurantTrustId,
      premisesRef: effectivePremisesRef,
      credentialType: credential.credentialType,
      claims: effectiveClaims,
      issueDate: credential.issueDate,
      expiryDate: credential.expiryDate,
      credentialVersion: credential.credentialVersion,
      issuedAt: credential.issuedAt,
    });

    const sigCheck = issuer
      ? verifyCanonicalSignature(envelope, effectiveSignature, issuer.publicKeyPem)
      : { signatureValid: false, payloadHash: '' };

    const integrityValid = sigCheck.payloadHash === credential.payloadHash && sigCheck.signatureValid;

    // 3. Premises & restaurant identity match
    const premisesMatched =
      credential.restaurantId === expectedRestaurantId &&
      effectivePremisesRef === expectedPremisesRef;

    // 4. Expiry check (comparing YYYY-MM-DD / ISO against current UTC date)
    const expiryMs = Date.parse(credential.expiryDate);
    const notExpired = !Number.isNaN(expiryMs) && expiryMs >= Date.now();

    // 5. Fresh status & revocation check (never treat unreachable status as valid!)
    const statusCheck = this.checkCredentialStatus(
      credential.credentialId,
      statusRecord,
      simulateStatusServiceDown
    );
    const statusServiceReachable = statusCheck.reachable;
    const notRevoked = statusServiceReachable && statusCheck.status !== 'REVOKED';

    // Strict priority ordering of verification outcomes:
    let outcome: VerificationOutcome = 'VALID';
    if (!statusServiceReachable) {
      outcome = 'STATUS UNAVAILABLE';
    } else if (!issuerTrusted) {
      outcome = 'UNTRUSTED ISSUER';
    } else if (!sigCheck.signatureValid || !integrityValid) {
      outcome = 'INVALID SIGNATURE';
    } else if (!premisesMatched) {
      outcome = 'PREMISES MISMATCH';
    } else if (!notRevoked) {
      outcome = 'REVOKED';
    } else if (!notExpired || statusCheck.status === 'EXPIRED') {
      outcome = 'EXPIRED';
    }

    const { disclosedClaims, hiddenClaimCount } = filterClaimsForPurpose(
      credential.credentialType,
      effectiveClaims,
      purpose
    );

    return {
      credentialId: credential.credentialId,
      credentialType: credential.credentialType,
      issuerId: credential.issuerId,
      issuerName: credential.issuerName,
      issuerDid: credential.issuerDid,
      outcome,
      checks: {
        issuerTrusted,
        signatureValid: sigCheck.signatureValid,
        integrityValid,
        notExpired,
        notRevoked,
        premisesMatched,
        statusServiceReachable,
      },
      issueDate: credential.issueDate,
      expiryDate: credential.expiryDate,
      revocationReason: statusCheck.revocationReason ?? credential.revocationReason ?? null,
      disclosedClaims,
      hiddenClaimCount,
      signatureAlgorithm: credential.signatureAlgorithm,
      trustSource: this.mode,
    };
  }

  revokeCredential(
    statusRecord: CredentialStatusRecord,
    revokedBy: string,
    reason: string
  ): CredentialStatusRecord {
    const now = new Date().toISOString();
    return {
      ...statusRecord,
      currentStatus: 'REVOKED',
      revokedAt: now,
      revokedBy,
      revocationReason: reason,
      updatedAt: now,
    };
  }
}

/**
 * Placeholder adapter for additional Sethu Sandbox integration once sandbox
 * credentials and endpoint configuration are supplied.
 */
export class SetuSandboxAdapter implements SetuTrustAdapter {
  readonly mode = 'SETU_SANDBOX' as const;
  readonly label = 'Sethu Sandbox Adapter (Requires Additional Sethu Sandbox Credentials)';

  private ensureConfigured(): never {
    throw new Error(
      'Additional Sethu Sandbox API endpoints and credentials are not configured. Set SETU_MODE=DEMO to use the local Ed25519 simulation adapter, or configure official sandbox endpoints.'
    );
  }

  registerIssuer(): IssuerRecordInternal {
    this.ensureConfigured();
  }
  createCredential(): VerifiableCredential {
    this.ensureConfigured();
  }
  deliverCredential(): { delivered: boolean; deliveryRef: string; deliveredAt: string } {
    this.ensureConfigured();
  }
  checkCredentialStatus(): { reachable: boolean } {
    return { reachable: false };
  }
  verifyCredential(): CredentialVerificationDetail {
    this.ensureConfigured();
  }
  revokeCredential(): CredentialStatusRecord {
    this.ensureConfigured();
  }
}

export function getActiveTrustAdapter(): SetuTrustAdapter {
  const mode = (process.env.SETU_MODE || 'DEMO').toUpperCase();
  if (mode === 'SETU_SANDBOX' && process.env.SETU_API_BASE_URL && process.env.SETU_API_KEY) {
    return new SetuSandboxAdapter();
  }
  return new DemoCryptoSetuAdapter();
}
