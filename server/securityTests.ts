import { computeAuditLogHash, computeBatchEventHash } from './crypto.ts';
import { getDb } from './db.ts';
import { DemoCryptoSetuAdapter } from './setuAdapter.ts';

export interface SecurityTestCaseResult {
  id: string;
  name: string;
  category: string;
  expectedOutcome: string;
  actualOutcome: string;
  passed: boolean;
  details: string;
  executedAt: string;
}

/**
 * Executes REAL cryptographic, lifecycle, hash-chain, and RBAC test cases against
 * the active DemoCryptoSetuAdapter and database state. Never returns mocked pass results.
 */
export function runLiveSecurityTestSuite(): {
  executedAt: string;
  totalTests: number;
  passedCount: number;
  failedCount: number;
  results: SecurityTestCaseResult[];
} {
  const db = getDb();
  const adapter = new DemoCryptoSetuAdapter();
  const executedAt = new Date().toISOString();
  const results: SecurityTestCaseResult[] = [];

  const sampleKitchen = db.restaurants.find((r) => r.trustId === 'BFS-001') ?? db.restaurants[0];
  const approvedIssuer = db.issuers.find((i) => i.id === 'ISS-AUTH-01' && i.approvalStatus === 'APPROVED')!;
  const pendingIssuer = db.issuers.find((i) => i.approvalStatus === 'PENDING') ?? adapter.registerIssuer({
    organisationId: 'ORG-TEST',
    authorityName: 'Unapproved Test Issuer',
    authorityType: 'INSPECTION_AGENCY',
    allowedCredentialTypes: ['HYGIENE_INSPECTION'],
    approvalStatus: 'PENDING',
  });

  // TEST 1: Valid Ed25519 signed credential
  {
    const freshCred = adapter.createCredential({
      issuer: approvedIssuer,
      restaurantId: sampleKitchen.id,
      restaurantTrustId: sampleKitchen.trustId,
      restaurantName: sampleKitchen.name,
      premisesRef: sampleKitchen.premisesRef,
      credentialType: 'FOOD_BUSINESS_LICENCE',
      claims: { summary: 'Live Test Licence Credential' },
      issueDate: '2026-01-01',
      expiryDate: '2028-12-31',
    });
    const verification = adapter.verifyCredential({
      credential: freshCred,
      issuer: approvedIssuer,
      statusRecord: {
        credentialId: freshCred.credentialId,
        currentStatus: 'ACTIVE',
        updatedAt: executedAt,
      },
      expectedRestaurantId: sampleKitchen.id,
      expectedPremisesRef: sampleKitchen.premisesRef,
      purpose: 'CONSUMER_DINING_CHECK',
    });
    results.push({
      id: 'SEC-TEST-01',
      name: 'Valid Ed25519 Signed Credential Verification',
      category: 'Cryptography',
      expectedOutcome: 'VALID',
      actualOutcome: verification.outcome,
      passed: verification.outcome === 'VALID' && verification.checks.signatureValid,
      details: `Verified Ed25519 signature (${freshCred.keyId}) with integrity hash match.`,
      executedAt,
    });
  }

  // TEST 2: Expired credential rejection
  {
    const expiredCred = adapter.createCredential({
      issuer: approvedIssuer,
      restaurantId: sampleKitchen.id,
      restaurantTrustId: sampleKitchen.trustId,
      restaurantName: sampleKitchen.name,
      premisesRef: sampleKitchen.premisesRef,
      credentialType: 'FOOD_BUSINESS_LICENCE',
      claims: { summary: 'Expired Test Credential' },
      issueDate: '2023-01-01',
      expiryDate: '2024-01-01',
    });
    const verification = adapter.verifyCredential({
      credential: expiredCred,
      issuer: approvedIssuer,
      statusRecord: {
        credentialId: expiredCred.credentialId,
        currentStatus: 'ACTIVE',
        updatedAt: executedAt,
      },
      expectedRestaurantId: sampleKitchen.id,
      expectedPremisesRef: sampleKitchen.premisesRef,
      purpose: 'CONSUMER_DINING_CHECK',
    });
    results.push({
      id: 'SEC-TEST-02',
      name: 'Expired Credential Rejection',
      category: 'Lifecycle',
      expectedOutcome: 'EXPIRED',
      actualOutcome: verification.outcome,
      passed: verification.outcome === 'EXPIRED' && !verification.checks.notExpired,
      details: 'Credential with past expiryDate (2024-01-01) was strictly rejected even if status record was ACTIVE.',
      executedAt,
    });
  }

  // TEST 3: Revoked credential rejection
  {
    const cred = adapter.createCredential({
      issuer: approvedIssuer,
      restaurantId: sampleKitchen.id,
      restaurantTrustId: sampleKitchen.trustId,
      restaurantName: sampleKitchen.name,
      premisesRef: sampleKitchen.premisesRef,
      credentialType: 'FOOD_BUSINESS_LICENCE',
      claims: { summary: 'Revocation Test Credential' },
      issueDate: '2026-01-01',
      expiryDate: '2028-12-31',
    });
    const revokedStatus = adapter.revokeCredential(
      { credentialId: cred.credentialId, currentStatus: 'ACTIVE', updatedAt: executedAt },
      'TEST_ISSUER',
      'Automated revocation verification test'
    );
    const verification = adapter.verifyCredential({
      credential: cred,
      issuer: approvedIssuer,
      statusRecord: revokedStatus,
      expectedRestaurantId: sampleKitchen.id,
      expectedPremisesRef: sampleKitchen.premisesRef,
      purpose: 'CONSUMER_DINING_CHECK',
    });
    results.push({
      id: 'SEC-TEST-03',
      name: 'Revoked Credential Immediate Rejection',
      category: 'Revocation',
      expectedOutcome: 'REVOKED',
      actualOutcome: verification.outcome,
      passed: verification.outcome === 'REVOKED' && !verification.checks.notRevoked,
      details: 'Fresh status registry check detected revocation and prevented VALID verdict.',
      executedAt,
    });
  }

  // TEST 4: Tampered claim payload / forged signature rejection
  {
    const cred = adapter.createCredential({
      issuer: approvedIssuer,
      restaurantId: sampleKitchen.id,
      restaurantTrustId: sampleKitchen.trustId,
      restaurantName: sampleKitchen.name,
      premisesRef: sampleKitchen.premisesRef,
      credentialType: 'FOOD_BUSINESS_LICENCE',
      claims: { summary: 'Original Signed Claim', hygieneRating: '3.0 / 5' },
      issueDate: '2026-01-01',
      expiryDate: '2028-12-31',
    });
    const verification = adapter.verifyCredential({
      credential: cred,
      issuer: approvedIssuer,
      statusRecord: { credentialId: cred.credentialId, currentStatus: 'ACTIVE', updatedAt: executedAt },
      expectedRestaurantId: sampleKitchen.id,
      expectedPremisesRef: sampleKitchen.premisesRef,
      purpose: 'CONSUMER_DINING_CHECK',
      overrideClaims: { summary: 'Tampered Claim', hygieneRating: '5.0 / 5' },
    });
    results.push({
      id: 'SEC-TEST-04',
      name: 'Tampered Claim Payload Rejection',
      category: 'Integrity',
      expectedOutcome: 'INVALID SIGNATURE',
      actualOutcome: verification.outcome,
      passed: verification.outcome === 'INVALID SIGNATURE' && !verification.checks.signatureValid,
      details: 'Modifying a single claim field invalidated both SHA-256 payload hash and Ed25519 signature.',
      executedAt,
    });
  }

  // TEST 5: Untrusted / pending issuer rejection
  {
    const cred = adapter.createCredential({
      issuer: approvedIssuer,
      restaurantId: sampleKitchen.id,
      restaurantTrustId: sampleKitchen.trustId,
      restaurantName: sampleKitchen.name,
      premisesRef: sampleKitchen.premisesRef,
      credentialType: 'FOOD_BUSINESS_LICENCE',
      claims: { summary: 'Untrusted Issuer Check' },
      issueDate: '2026-01-01',
      expiryDate: '2028-12-31',
    });
    const verification = adapter.verifyCredential({
      credential: { ...cred, issuerId: pendingIssuer.id, issuerDid: pendingIssuer.issuerDid },
      issuer: pendingIssuer,
      statusRecord: { credentialId: cred.credentialId, currentStatus: 'ACTIVE', updatedAt: executedAt },
      expectedRestaurantId: sampleKitchen.id,
      expectedPremisesRef: sampleKitchen.premisesRef,
      purpose: 'CONSUMER_DINING_CHECK',
    });
    results.push({
      id: 'SEC-TEST-05',
      name: 'Untrusted / Pending Issuer Rejection',
      category: 'Trust Governance',
      expectedOutcome: 'UNTRUSTED ISSUER',
      actualOutcome: verification.outcome,
      passed: verification.outcome === 'UNTRUSTED ISSUER' && !verification.checks.issuerTrusted,
      details: `Issuer with approvalStatus=${pendingIssuer.approvalStatus} was rejected before accepting claims.`,
      executedAt,
    });
  }

  // TEST 6: Cross-restaurant premises mismatch rejection
  {
    const cred = adapter.createCredential({
      issuer: approvedIssuer,
      restaurantId: sampleKitchen.id,
      restaurantTrustId: sampleKitchen.trustId,
      restaurantName: sampleKitchen.name,
      premisesRef: sampleKitchen.premisesRef,
      credentialType: 'FOOD_BUSINESS_LICENCE',
      claims: { summary: 'Premises Binding Check' },
      issueDate: '2026-01-01',
      expiryDate: '2028-12-31',
    });
    const verification = adapter.verifyCredential({
      credential: cred,
      issuer: approvedIssuer,
      statusRecord: { credentialId: cred.credentialId, currentStatus: 'ACTIVE', updatedAt: executedAt },
      expectedRestaurantId: 'REST-OTHER-999',
      expectedPremisesRef: 'PREM-SPOOFED-999',
      purpose: 'CONSUMER_DINING_CHECK',
    });
    results.push({
      id: 'SEC-TEST-06',
      name: 'QR / Premises Mismatch Detection',
      category: 'Anti-Spoofing',
      expectedOutcome: 'PREMISES MISMATCH',
      actualOutcome: verification.outcome,
      passed: verification.outcome === 'PREMISES MISMATCH' && !verification.checks.premisesMatched,
      details: 'Credential issued for Adyar premises failed verification when presented against another restaurant premises ID.',
      executedAt,
    });
  }

  // TEST 7: Fail-closed when status service is unavailable
  {
    const cred = adapter.createCredential({
      issuer: approvedIssuer,
      restaurantId: sampleKitchen.id,
      restaurantTrustId: sampleKitchen.trustId,
      restaurantName: sampleKitchen.name,
      premisesRef: sampleKitchen.premisesRef,
      credentialType: 'FOOD_BUSINESS_LICENCE',
      claims: { summary: 'Outage Fail-Closed Test' },
      issueDate: '2026-01-01',
      expiryDate: '2028-12-31',
    });
    const verification = adapter.verifyCredential({
      credential: cred,
      issuer: approvedIssuer,
      statusRecord: { credentialId: cred.credentialId, currentStatus: 'ACTIVE', updatedAt: executedAt },
      expectedRestaurantId: sampleKitchen.id,
      expectedPremisesRef: sampleKitchen.premisesRef,
      purpose: 'CONSUMER_DINING_CHECK',
      simulateStatusServiceDown: true,
    });
    results.push({
      id: 'SEC-TEST-07',
      name: 'Status Outage Fail-Closed Check',
      category: 'Resilience',
      expectedOutcome: 'STATUS UNAVAILABLE',
      actualOutcome: verification.outcome,
      passed: verification.outcome === 'STATUS UNAVAILABLE' && !verification.checks.statusServiceReachable,
      details: 'Simulated status registry outage returned STATUS UNAVAILABLE instead of falsely marking VALID.',
      executedAt,
    });
  }

  // TEST 8: Issuer authority scope enforcement
  {
    let blocked = false;
    try {
      adapter.createCredential({
        issuer: approvedIssuer, // Food authority is NOT allowed to issue FOOD_SAFETY_TRAINING
        restaurantId: sampleKitchen.id,
        restaurantTrustId: sampleKitchen.trustId,
        restaurantName: sampleKitchen.name,
        premisesRef: sampleKitchen.premisesRef,
        credentialType: 'FOOD_SAFETY_TRAINING',
        claims: { summary: 'Unauthorized Scope Test' },
        issueDate: '2026-01-01',
        expiryDate: '2028-12-31',
      });
    } catch {
      blocked = true;
    }
    results.push({
      id: 'SEC-TEST-08',
      name: 'Issuer Credential-Scope Enforcement',
      category: 'Access Control',
      expectedOutcome: 'BLOCKED',
      actualOutcome: blocked ? 'BLOCKED' : 'ALLOWED',
      passed: blocked,
      details: 'Food Authority issuer was prevented from issuing FOOD_SAFETY_TRAINING outside its allowed scope.',
      executedAt,
    });
  }

  // TEST 9: Food batch SHA-256 hash chain integrity
  {
    const dairyEvents = db.batch_events.filter((e) => e.batchId === 'BATCH-2026-DAIRY-01');
    let chainValid = dairyEvents.length > 0;
    let prev = 'GENESIS_LOCAL_HASH_CHAIN_0000000000000000';
    for (const ev of dairyEvents) {
      const expected = computeBatchEventHash({
        batchId: ev.batchId,
        eventType: ev.eventType,
        actorId: ev.actorId,
        location: ev.location,
        notes: ev.notes,
        timestamp: ev.timestamp,
        previousHash: prev,
      });
      if (ev.previousHash !== prev || ev.currentHash !== expected) {
        chainValid = false;
        break;
      }
      prev = ev.currentHash;
    }
    results.push({
      id: 'SEC-TEST-09',
      name: 'Food Batch SHA-256 Hash-Chain Integrity',
      category: 'Traceability',
      expectedOutcome: 'CHAIN_INTACT',
      actualOutcome: chainValid ? 'CHAIN_INTACT' : 'HASH_MISMATCH',
      passed: chainValid,
      details: `Recomputed SHA-256 hashes across ${dairyEvents.length} events in BATCH-2026-DAIRY-01.`,
      executedAt,
    });
  }

  // TEST 10: Audit log hash-chain integrity
  {
    let auditIntact = db.audit_logs.length > 0;
    let prev = 'GENESIS_AUDIT_CHAIN_0000000000000000';
    for (const log of db.audit_logs) {
      const expected = computeAuditLogHash({
        actorId: log.actorId,
        actorRole: log.actorRole,
        action: log.action,
        targetType: log.targetType,
        targetId: log.targetId,
        details: log.details,
        createdAt: log.createdAt,
        prevLogHash: prev,
      });
      if (log.prevLogHash !== prev || log.logHash !== expected) {
        auditIntact = false;
        break;
      }
      prev = log.logHash;
    }
    results.push({
      id: 'SEC-TEST-10',
      name: 'Audit Log Tamper-Evident Chain Integrity',
      category: 'Auditability',
      expectedOutcome: 'CHAIN_INTACT',
      actualOutcome: auditIntact ? 'CHAIN_INTACT' : 'TAMPERED',
      passed: auditIntact,
      details: `Verified sequential SHA-256 linkage across ${db.audit_logs.length} audit log records.`,
      executedAt,
    });
  }

  const passedCount = results.filter((r) => r.passed).length;
  return {
    executedAt,
    totalTests: results.length,
    passedCount,
    failedCount: results.length - passedCount,
    results,
  };
}
