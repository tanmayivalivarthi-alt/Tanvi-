import type {
  SethuCredentialRecord,
  SethuDidRecord,
  SethuIssuerDisplayStatus,
  SethuIssuerPermissionRecord,
  SethuSchemaDisplayStatus,
  SethuSchemaRecord,
  SethuVerifyCheck,
} from '../shared/types.ts';

export const SETHU_DEFAULT_BASE_URL = 'https://api.13-126-76-180.sslip.io';
export const FOODSAFE_SCHEMA_ID = 'chainforge-foodsafe-licence-v1';
export const PROTECTED_EVENT_PASS_SCHEMA_ID = 'chainforge-event-pass-v1';
export const FOODSAFE_VERIFIER_AUDIENCE = 'bharat-foodsafe-verifier';
export const FOODSAFE_DISCLOSABLE_CLAIMS = [
  'restaurant_name',
  'licence_reference',
  'business_category',
  'district',
  'expiry_date',
] as const;

export class SethuApiError extends Error {
  status: number;
  code: string;
  retryAfter?: string | null;
  details?: unknown;

  constructor(
    message: string,
    status: number,
    code = 'SETHU_ERROR',
    details?: unknown,
    retryAfter?: string | null
  ) {
    super(message);
    this.name = 'SethuApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfter = retryAfter;
  }
}

export interface SethuEnvAudit {
  requiredVars: ['SETHU_API_KEY', 'SETHU_API_BASE_URL'];
  sethuApiKeySet: boolean;
  sethuApiBaseUrlSet: boolean;
  sethuApiBaseUrlMatchesExpected: boolean;
  sethuMode: string;
  sethuModeSet: boolean;
  demoAdminPassSet: boolean;
  detectedSethuOrSetuVarNames: string[];
  duplicateOrMisnamedVars: string[];
}

export function getSethuConfig(): {
  baseUrl: string;
  apiKey: string | null;
  apiKeyConfigured: boolean;
  envVarHint: string;
  envAudit: SethuEnvAudit;
} {
  const rawBase = (process.env.SETHU_API_BASE_URL || SETHU_DEFAULT_BASE_URL)
    .trim()
    .replace(/\/+$/, '');

  // Strict allowlist check: only allow https:// Sethu endpoints (blocks private/loopback SSRF)
  let baseUrl = SETHU_DEFAULT_BASE_URL;
  try {
    const parsed = new URL(rawBase);
    const host = parsed.hostname.toLowerCase();
    const isPrivateOrLocal =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host);
    if (parsed.protocol === 'https:' && !isPrivateOrLocal) {
      baseUrl = `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
    }
  } catch {
    baseUrl = SETHU_DEFAULT_BASE_URL;
  }

  const rawKey = (process.env.SETHU_API_KEY || '').trim();
  const rawSethuMode = (process.env.SETHU_MODE || '').trim();
  const sethuMode = (rawSethuMode || (rawKey.length > 0 ? 'LIVE' : 'DEMO')).toUpperCase();
  const detectedSethuOrSetuVarNames = Object.keys(process.env)
    .filter((k) => /sethu|setu/i.test(k) && Boolean(process.env[k]?.trim()))
    .sort();
  const duplicateOrMisnamedVars = detectedSethuOrSetuVarNames.filter(
    (k) => k !== 'SETHU_API_KEY' && k !== 'SETHU_API_BASE_URL' && k !== 'SETHU_MODE' && k !== 'SETU_MODE'
  );

  return {
    baseUrl,
    apiKey: rawKey.length > 0 ? rawKey : null,
    apiKeyConfigured: rawKey.length > 0,
    envVarHint: 'SETHU_API_KEY',
    envAudit: {
      requiredVars: ['SETHU_API_KEY', 'SETHU_API_BASE_URL'],
      sethuApiKeySet: rawKey.length > 0,
      sethuApiBaseUrlSet: Boolean(process.env.SETHU_API_BASE_URL?.trim()),
      sethuApiBaseUrlMatchesExpected: baseUrl === SETHU_DEFAULT_BASE_URL,
      sethuMode,
      sethuModeSet: rawSethuMode.length > 0,
      demoAdminPassSet: Boolean((process.env.DEMO_ADMIN_PASS || process.env.DEMO_ADMIN_PASSWORD)?.trim()),
      detectedSethuOrSetuVarNames,
      duplicateOrMisnamedVars,
    },
  };
}

export function mapSchemaStatus(raw?: string | null): SethuSchemaDisplayStatus {
  if (!raw) return 'NOT_REGISTERED';
  const normalized = raw.toLowerCase();
  if (normalized === 'active' || normalized === 'approved') return 'APPROVED';
  if (normalized === 'pending') return 'PENDING';
  if (normalized === 'rejected') return 'REJECTED';
  if (normalized === 'revoked') return 'REVOKED';
  return 'PENDING';
}

export function mapIssuerStatus(raw?: string | null): SethuIssuerDisplayStatus {
  if (!raw) return 'NOT_REQUESTED';
  const normalized = raw.toLowerCase();
  if (normalized === 'approved') return 'APPROVED';
  if (normalized === 'revoked') return 'REVOKED';
  if (normalized === 'requested' || normalized === 'pending') return 'PENDING';
  return 'NOT_REQUESTED';
}

export function buildFoodSafeSchemaPayload(authorDid: string) {
  return {
    schema_id: FOODSAFE_SCHEMA_ID,
    name: 'Food Business Licence',
    version: '1.0',
    credential_type: 'FoodBusinessLicenceCredential',
    author_did: authorDid,
    json_schema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        restaurant_name: { type: 'string' },
        restaurant_id: { type: 'string' },
        premises_id: { type: 'string' },
        licence_reference: { type: 'string' },
        business_category: { type: 'string' },
        district: { type: 'string' },
        issue_date: { type: 'string' },
        expiry_date: { type: 'string' },
      },
      required: [
        'restaurant_name',
        'restaurant_id',
        'premises_id',
        'licence_reference',
        'expiry_date',
      ],
    },
    disclosable: [...FOODSAFE_DISCLOSABLE_CLAIMS],
  };
}

function formatHttpErrorMessage(status: number, code: string, apiMessage: string, retryAfter?: string | null): string {
  switch (status) {
    case 401:
      return `Sethu API authentication failed (401 ${code}): ${apiMessage || 'Verify SETHU_API_KEY in backend secrets.'}`;
    case 403:
      return `Sethu API permission denied (403 ${code}): ${apiMessage || 'Issuer permission or team quota restriction.'}`;
    case 409:
      return `Sethu API state conflict (409 ${code}): ${apiMessage || 'Resource already exists or prerequisite not yet approved.'}`;
    case 422:
      return `Sethu chain rejected transaction (422 ${code}): ${apiMessage || 'Chain validation failed.'}`;
    case 429:
      return `Sethu API rate limit reached (429 ${code})${retryAfter ? ` — retry after ${retryAfter}s` : ''}: ${apiMessage || 'Slow down requests.'}`;
    case 502:
      return `Sethu blockchain node unavailable (502 ${code}): ${apiMessage || 'Upstream chain temporarily unreachable.'}`;
    default:
      return `Sethu API error (${status} ${code}): ${apiMessage || 'Unexpected platform response.'}`;
  }
}

export interface SethuHttpCallRecord {
  timestamp: string;
  method: string;
  path: string;
  status: number;
  ok: boolean;
  code: string;
}

const recentSethuHttpCalls: SethuHttpCallRecord[] = [];

function recordSethuHttpCall(entry: SethuHttpCallRecord) {
  recentSethuHttpCalls.unshift(entry);
  if (recentSethuHttpCalls.length > 40) {
    recentSethuHttpCalls.length = 40;
  }
}

export function getRecentSethuHttpCalls(): SethuHttpCallRecord[] {
  return [...recentSethuHttpCalls];
}

async function sethuRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: Record<string, unknown>;
    requireAuth?: boolean;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const { baseUrl, apiKey } = getSethuConfig();
  const requireAuth = options.requireAuth !== false;
  const method = options.method ?? 'GET';

  if (requireAuth && !apiKey) {
    throw new SethuApiError(
      'SETHU_API_KEY is not configured in backend environment secrets. Configure SETHU_API_KEY in server environment secrets to execute live Sethu operations.',
      401,
      'SETHU_API_KEY_MISSING'
    );
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (requireAuth && apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  if (options.body) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const retryAfter = res.headers.get('retry-after');
    const contentType = res.headers.get('content-type') || '';
    const parsed = contentType.includes('application/json')
      ? await res.json().catch(() => ({}))
      : await res.text().catch(() => '');

    if (!res.ok) {
      const errObj =
        typeof parsed === 'object' && parsed !== null && 'error' in parsed
          ? (parsed as { error?: { code?: string; message?: string; details?: unknown } }).error
          : undefined;
      const code = errObj?.code || `HTTP_${res.status}`;
      recordSethuHttpCall({
        timestamp: new Date().toISOString(),
        method,
        path,
        status: res.status,
        ok: false,
        code,
      });
      const apiMsg =
        errObj?.message ||
        (typeof parsed === 'string' && parsed.trim() ? parsed.slice(0, 220) : res.statusText);
      throw new SethuApiError(
        formatHttpErrorMessage(res.status, code, apiMsg, retryAfter),
        res.status,
        code,
        errObj?.details ?? parsed,
        retryAfter
      );
    }

    recordSethuHttpCall({
      timestamp: new Date().toISOString(),
      method,
      path,
      status: res.status,
      ok: true,
      code: 'OK',
    });

    return parsed as T;
  } catch (err) {
    if (err instanceof SethuApiError) throw err;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    recordSethuHttpCall({
      timestamp: new Date().toISOString(),
      method,
      path,
      status: 502,
      ok: false,
      code: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
    });
    throw new SethuApiError(
      isAbort
        ? `Sethu API request timed out (${path}). Never treating timeout as success.`
        : `Network error reaching Sethu API (${path}): ${err instanceof Error ? err.message : 'Unknown error'}`,
      502,
      'NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function checkSethuHealth(): Promise<{ ok: boolean; raw: Record<string, unknown> }> {
  try {
    const data = await sethuRequest<Record<string, unknown>>('/health', {
      method: 'GET',
      requireAuth: false,
      timeoutMs: 8000,
    });
    return { ok: data?.status === 'ok', raw: data };
  } catch (err) {
    return {
      ok: false,
      raw: { error: err instanceof Error ? err.message : 'Health check failed' },
    };
  }
}

export async function listSethuDids(): Promise<SethuDidRecord[]> {
  const res = await sethuRequest<{ dids: SethuDidRecord[] }>('/v1/dids');
  return Array.isArray(res.dids) ? res.dids : [];
}

export async function createSethuDid(params: {
  subject_type: 'Organization' | 'Human' | 'System';
  label: string;
  role: 'issuer' | 'holder';
}): Promise<SethuDidRecord> {
  // OpenAPI DidLabel maxLength is 20 characters
  const safeLabel = params.label.trim().slice(0, 20) || 'Restaurant';
  return sethuRequest<SethuDidRecord>('/v1/dids', {
    method: 'POST',
    body: {
      subject_type: params.subject_type,
      label: safeLabel,
      role: params.role,
    },
  });
}

export async function listSethuSchemas(): Promise<SethuSchemaRecord[]> {
  const res = await sethuRequest<{ schemas: SethuSchemaRecord[] }>('/v1/schemas');
  return Array.isArray(res.schemas) ? res.schemas : [];
}

export async function listSethuApprovedSchemas(): Promise<SethuSchemaRecord[]> {
  const res = await sethuRequest<{ schemas: SethuSchemaRecord[] }>('/v1/schemas/approved');
  return Array.isArray(res.schemas) ? res.schemas : [];
}

export async function registerFoodSafeSchema(authorDid: string): Promise<SethuSchemaRecord> {
  return sethuRequest<SethuSchemaRecord>('/v1/schemas', {
    method: 'POST',
    body: buildFoodSafeSchemaPayload(authorDid),
  });
}

export async function requestSethuIssuerApproval(
  issuerDid: string,
  schemaId: string
): Promise<SethuIssuerPermissionRecord> {
  return sethuRequest<SethuIssuerPermissionRecord>('/v1/issuers', {
    method: 'POST',
    body: {
      issuer_did: issuerDid,
      schema_id: schemaId,
    },
  });
}

export async function getSethuIssuerStatus(
  issuerDid: string,
  schemaId: string
): Promise<SethuIssuerPermissionRecord | null> {
  try {
    const encodedDid = encodeURIComponent(issuerDid);
    const encodedSchema = encodeURIComponent(schemaId);
    return await sethuRequest<SethuIssuerPermissionRecord>(
      `/v1/issuers/${encodedDid}/schemas/${encodedSchema}`
    );
  } catch (err) {
    if (err instanceof SethuApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

export async function listSethuCredentials(
  role: 'issued' | 'held',
  did?: string
): Promise<SethuCredentialRecord[]> {
  const qs = new URLSearchParams({ role });
  if (did) qs.set('did', did);
  const res = await sethuRequest<{ credentials: SethuCredentialRecord[] }>(
    `/v1/credentials?${qs.toString()}`
  );
  return Array.isArray(res.credentials) ? res.credentials : [];
}

export async function issueSethuCredential(params: {
  issuer_did: string;
  schema_id: string;
  holder_did: string;
  claims: Record<string, unknown>;
  valid_until?: string;
}): Promise<SethuCredentialRecord> {
  const body: Record<string, unknown> = {
    issuer_did: params.issuer_did,
    schema_id: params.schema_id,
    holder_did: params.holder_did,
    claims: params.claims,
  };
  if (params.valid_until) {
    body.valid_until = params.valid_until;
  }
  return sethuRequest<SethuCredentialRecord>('/v1/credentials', {
    method: 'POST',
    body,
  });
}

export async function exportSethuCredential(credentialId: string): Promise<{
  media_type: string;
  filename: string;
  credential: string;
}> {
  return sethuRequest(`/v1/credentials/${encodeURIComponent(credentialId)}/export`);
}

export async function getSethuCredentialStatus(credentialId: string): Promise<{
  revoked: boolean;
  suspended: boolean;
}> {
  return sethuRequest(`/v1/credentials/${encodeURIComponent(credentialId)}/status`);
}

export async function revokeSethuCredential(credentialId: string): Promise<{
  revoked: boolean;
  suspended: boolean;
}> {
  return sethuRequest(`/v1/credentials/${encodeURIComponent(credentialId)}/revoke`, {
    method: 'POST',
  });
}

export async function createSethuPresentation(params: {
  credential_id: string;
  holder_did: string;
  disclose: string[];
  nonce: string;
  audience: string;
}): Promise<{ format: string; presentation: string }> {
  return sethuRequest('/v1/presentations', {
    method: 'POST',
    body: {
      credential_id: params.credential_id,
      holder_did: params.holder_did,
      disclose: params.disclose,
      nonce: params.nonce,
      audience: params.audience,
    },
  });
}

export interface SethuVerifyApiResponse {
  valid: boolean;
  format: string | null;
  issuer: string | null;
  holder: string | null;
  schema_id: string | null;
  credential_id: string | null;
  claims: Record<string, unknown> | null;
  checks: SethuVerifyCheck[];
}

export async function verifySethuPresentation(params: {
  credential: string;
  nonce?: string;
  audience?: string;
}): Promise<SethuVerifyApiResponse> {
  const body: Record<string, unknown> = {
    credential: params.credential,
  };
  if (params.nonce) body.nonce = params.nonce;
  if (params.audience) body.audience = params.audience;
  // /v1/verify is a public endpoint on Sethu (security: []), no API key required
  return sethuRequest<SethuVerifyApiResponse>('/v1/verify', {
    method: 'POST',
    body,
    requireAuth: false,
  });
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | unknown[] | null {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const json = Buffer.from(normalized + pad, 'base64').toString('utf8');
    return JSON.parse(json) as Record<string, unknown> | unknown[];
  } catch {
    return null;
  }
}

/**
 * Decodes claims and validity expiry from a Sethu compact vc+sd-jwt or vc+jwt string
 * strictly for wallet display (never treated as cryptographic verification).
 */
export function decodeSethuCompactCredential(compact: string): {
  claims: Record<string, unknown>;
  validUntil: string | null;
} {
  const claims: Record<string, unknown> = {};
  let validUntil: string | null = null;
  if (!compact || typeof compact !== 'string') return { claims, validUntil };

  const parts = compact.split('~');
  const jwt = parts[0] || '';
  const jwtSegments = jwt.split('.');
  if (jwtSegments.length >= 2) {
    const payload = decodeBase64UrlJson(jwtSegments[1]);
    if (payload && !Array.isArray(payload)) {
      const vc = (payload.vc as Record<string, unknown> | undefined) ?? undefined;
      const subject =
        (vc?.credentialSubject as Record<string, unknown> | undefined) ??
        (payload.credentialSubject as Record<string, unknown> | undefined);
      if (subject && typeof subject === 'object') {
        for (const [k, v] of Object.entries(subject)) {
          if (k !== 'id' && k !== '_sd') {
            claims[k] = v;
          }
        }
      }
      const rawValidUntil =
        (typeof payload.validUntil === 'string' && payload.validUntil) ||
        (typeof vc?.validUntil === 'string' && vc.validUntil) ||
        (typeof vc?.expirationDate === 'string' && vc.expirationDate) ||
        (typeof payload.exp === 'number' ? new Date(payload.exp * 1000).toISOString() : null);
      if (rawValidUntil) validUntil = rawValidUntil;
    }
  }

  // Decode SD-JWT disclosures (<jwt>~<d1>~<d2>~)
  for (const disc of parts.slice(1)) {
    if (!disc || disc.includes('.')) continue; // skip trailing key-binding JWT if present
    const decoded = decodeBase64UrlJson(disc);
    if (Array.isArray(decoded) && decoded.length >= 3 && typeof decoded[1] === 'string') {
      claims[decoded[1]] = decoded[2];
    }
  }

  return { claims, validUntil };
}

