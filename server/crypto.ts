import crypto from 'node:crypto';

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/**
 * Deterministic recursive key-sorted canonical JSON serialization
 * so cryptographic signatures and SHA-256 hashes remain verifiable across runs.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort();
  const entries = sortedKeys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(record[k])}`);
  return `{${entries.join(',')}}`;
}

export function generateEd25519KeyPair(): {
  publicKeyPem: string;
  privateKeyPem: string;
  keyId: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const keyId = `key-${sha256Hex(publicKey).slice(0, 16)}`;
  return {
    publicKeyPem: publicKey,
    privateKeyPem: privateKey,
    keyId,
  };
}

export function signCanonicalPayload(payload: Record<string, unknown>, privateKeyPem: string): {
  signatureB64: string;
  payloadHash: string;
  canonicalPayload: string;
} {
  const canonicalPayload = canonicalizeJson(payload);
  const payloadHash = sha256Hex(canonicalPayload);
  const signature = crypto.sign(null, Buffer.from(canonicalPayload, 'utf8'), privateKeyPem);
  return {
    signatureB64: signature.toString('base64'),
    payloadHash,
    canonicalPayload,
  };
}

export function verifyCanonicalSignature(
  payload: Record<string, unknown>,
  signatureB64: string,
  publicKeyPem: string
): { signatureValid: boolean; payloadHash: string } {
  const canonicalPayload = canonicalizeJson(payload);
  const payloadHash = sha256Hex(canonicalPayload);
  try {
    const signatureBuf = Buffer.from(signatureB64, 'base64');
    const signatureValid = crypto.verify(
      null,
      Buffer.from(canonicalPayload, 'utf8'),
      publicKeyPem,
      signatureBuf
    );
    return { signatureValid, payloadHash };
  } catch {
    return { signatureValid: false, payloadHash };
  }
}

export function computeBatchEventHash(input: {
  batchId: string;
  eventType: string;
  actorId: string;
  location: string;
  notes: string;
  timestamp: string;
  previousHash: string;
}): string {
  return sha256Hex(canonicalizeJson(input));
}

export function computeAuditLogHash(input: {
  actorId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  createdAt: string;
  prevLogHash: string;
}): string {
  return sha256Hex(canonicalizeJson(input));
}
