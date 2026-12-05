import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import QRCode from 'qrcode';
import type {
  Restaurant,
  SethuCredentialRecord,
  SethuDidRecord,
  SethuIssuerPermissionRecord,
  SethuPresentationRecord,
  SethuRestaurantDidMapping,
  SethuRevocationHistoryRecord,
  SethuVerificationHistoryRecord,
  UserRole,
} from '../shared/types.ts';
import { generateId } from './crypto.ts';
import {
  appendAuditLog,
  getDb,
  saveDb,
  type UserInternal,
} from './db.ts';
import {
  checkSethuHealth,
  createSethuDid,
  createSethuPresentation,
  decodeSethuCompactCredential,
  exportSethuCredential,
  FOODSAFE_DISCLOSABLE_CLAIMS,
  FOODSAFE_SCHEMA_ID,
  FOODSAFE_VERIFIER_AUDIENCE,
  getRecentSethuHttpCalls,
  getSethuConfig,
  getSethuCredentialStatus,
  getSethuIssuerStatus,
  issueSethuCredential,
  listSethuApprovedSchemas,
  listSethuCredentials,
  listSethuDids,
  listSethuSchemas,
  mapIssuerStatus,
  mapSchemaStatus,
  PROTECTED_EVENT_PASS_SCHEMA_ID,
  registerFoodSafeSchema,
  requestSethuIssuerApproval,
  revokeSethuCredential,
  SethuApiError,
  verifySethuPresentation,
} from './sethuLiveService.ts';

export interface SethuRouteDeps {
  requireAuth: (req: Request & { authUser?: UserInternal }, res: Response, next: NextFunction) => void;
  requireRoles: (
    roles: UserRole[]
  ) => (req: Request & { authUser?: UserInternal }, res: Response, next: NextFunction) => void;
  resolveAuthUser: (req: Request & { authUser?: UserInternal }) => UserInternal | undefined;
  sanitizeText: (value: unknown, maxLen?: number) => string;
  getClientIp: (req: Request) => string;
}

function handleSethuError(res: Response, err: unknown, fallbackMessage: string) {
  if (err instanceof SethuApiError) {
    const httpStatus = [400, 401, 403, 404, 409, 413, 422, 429, 502].includes(err.status)
      ? err.status
      : 502;
    res.status(httpStatus).json({
      error: err.message,
      sethuErrorCode: err.code,
      sethuHttpStatus: err.status,
      retryAfter: err.retryAfter ?? null,
    });
    return;
  }
  res.status(502).json({
    error: err instanceof Error ? err.message : fallbackMessage,
    sethuErrorCode: 'SETHU_UPSTREAM_ERROR',
  });
}

function findExistingIssuerDid(dids: SethuDidRecord[]): SethuDidRecord | null {
  const active = dids.filter((d) => !d.deactivated);
  return (
    active.find(
      (d) =>
        d.subject_type === 'Organization' &&
        (d.label ?? '').toLowerCase().includes('tech club')
    ) ||
    active.find((d) => d.subject_type === 'Organization' && d.role === 'issuer') ||
    active.find((d) => d.role === 'issuer') ||
    active.find((d) => d.subject_type === 'Organization') ||
    null
  );
}

function findExistingHumanHolderDid(dids: SethuDidRecord[]): SethuDidRecord | null {
  const active = dids.filter((d) => !d.deactivated);
  return (
    active.find(
      (d) =>
        d.subject_type === 'Human' &&
        (d.role === 'holder' || (d.label ?? '').toLowerCase().includes('asha'))
    ) ||
    active.find((d) => d.subject_type === 'Human') ||
    null
  );
}

/**
 * Discovers live ChainForge resources from Sethu without duplicating or altering any existing Event Pass assets.
 */
export async function syncChainForgeResources(): Promise<{
  healthOk: boolean;
  didsCount: number;
  schemasCount: number;
  approvedSchemasCount: number;
  issuedCredentialsCount: number;
  heldCredentialsCount: number;
}> {
  const db = getDb();
  const cfg = getSethuConfig();
  db.sethu_state.baseUrl = cfg.baseUrl;

  const health = await checkSethuHealth();
  db.sethu_state.lastHealthOk = health.ok;

  if (!cfg.apiKeyConfigured) {
    db.sethu_state.lastSyncError =
      'SETHU_API_KEY is not configured in backend environment secrets. Configure SETHU_API_KEY to discover ChainForge resources.';
    saveDb();
    throw new SethuApiError(db.sethu_state.lastSyncError, 401, 'SETHU_API_KEY_MISSING');
  }

  try {
    const [dids, schemas, approvedSchemas, issuedCreds, heldCreds] = await Promise.all([
      listSethuDids(),
      listSethuSchemas(),
      listSethuApprovedSchemas(),
      listSethuCredentials('issued'),
      listSethuCredentials('held'),
    ]);

    const issuerDid = findExistingIssuerDid(dids);
    const humanHolderDid = findExistingHumanHolderDid(dids);

    db.sethu_state.allDids = dids;
    db.sethu_state.existingIssuerDid = issuerDid;
    db.sethu_state.existingHumanHolderDid = humanHolderDid;
    db.sethu_state.schemas = schemas;
    db.sethu_state.approvedSchemas = approvedSchemas;

    // Preserve local restaurant metadata links on credentials while refreshing live API data
    const prevCredMap = new Map<string, SethuCredentialRecord>();
    for (const c of [...db.sethu_state.issuedCredentials, ...db.sethu_state.heldCredentials]) {
      prevCredMap.set(c.credential_id, c);
    }

    const enrichCred = (c: SethuCredentialRecord): SethuCredentialRecord => {
      const prev = prevCredMap.get(c.credential_id);
      const restMap = db.sethu_state.restaurantDidMappings.find((m) => m.holderDid === c.holder_did);
      const decoded = decodeSethuCompactCredential(c.credential);
      return {
        ...c,
        valid_until: prev?.valid_until ?? c.valid_until ?? decoded.validUntil ?? null,
        claims:
          prev?.claims && Object.keys(prev.claims).length > 0
            ? prev.claims
            : Object.keys(decoded.claims).length > 0
              ? decoded.claims
              : c.claims,
        restaurantId: restMap?.restaurantId ?? prev?.restaurantId ?? null,
        restaurantName: restMap?.restaurantName ?? prev?.restaurantName ?? null,
        revoked: prev?.revoked,
        suspended: prev?.suspended,
      };
    };

    db.sethu_state.issuedCredentials = issuedCreds.map(enrichCred);
    db.sethu_state.heldCredentials = heldCreds.map(enrichCred);

    // Check schema status for chainforge-foodsafe-licence-v1
    const foodSafeSchema =
      schemas.find((s) => s.schema_id === FOODSAFE_SCHEMA_ID) ||
      approvedSchemas.find((s) => s.schema_id === FOODSAFE_SCHEMA_ID);
    db.sethu_state.foodSafeSchemaStatus = mapSchemaStatus(foodSafeSchema?.status);

    // Check issuer permissions for existing Event Pass & FoodSafe schemas using live issuer DID
    const permissions: SethuIssuerPermissionRecord[] = [];
    if (issuerDid) {
      const schemaIdsToCheck = Array.from(
        new Set([
          PROTECTED_EVENT_PASS_SCHEMA_ID,
          FOODSAFE_SCHEMA_ID,
          ...schemas.map((s) => s.schema_id),
        ])
      );
      for (const sid of schemaIdsToCheck) {
        const perm = await getSethuIssuerStatus(issuerDid.did, sid);
        if (perm) permissions.push(perm);
      }
    }
    db.sethu_state.issuerPermissions = permissions;

    const foodSafePerm = permissions.find((p) => p.schema_id === FOODSAFE_SCHEMA_ID);
    db.sethu_state.foodSafeIssuerStatus = mapIssuerStatus(foodSafePerm?.status);

    // Auto-link any existing Organization holder DID whose label matches one of our restaurants (never reuse Human DID!)
    for (const r of db.restaurants) {
      const alreadyMapped = db.sethu_state.restaurantDidMappings.some((m) => m.restaurantId === r.id);
      if (!alreadyMapped) {
        const expectedLabel = r.name.trim().slice(0, 20).toLowerCase();
        const matchDid = dids.find(
          (d) =>
            !d.deactivated &&
            d.subject_type === 'Organization' &&
            d.role === 'holder' &&
            d.did !== issuerDid?.did &&
            (d.label ?? '').trim().toLowerCase() === expectedLabel
        );
        if (matchDid) {
          db.sethu_state.restaurantDidMappings.push({
            restaurantId: r.id,
            restaurantTrustId: r.trustId,
            restaurantName: r.name,
            holderDid: matchDid.did,
            label: matchDid.label || r.name.slice(0, 20),
            subjectType: 'Organization',
            role: 'holder',
            createdAt: new Date().toISOString(),
          });
        }
      }
    }

    db.sethu_state.lastSyncedAt = new Date().toISOString();
    db.sethu_state.lastSyncError = null;
    saveDb();

    return {
      healthOk: health.ok,
      didsCount: dids.length,
      schemasCount: schemas.length,
      approvedSchemasCount: approvedSchemas.length,
      issuedCredentialsCount: issuedCreds.length,
      heldCredentialsCount: heldCreds.length,
    };
  } catch (err) {
    db.sethu_state.lastSyncError = err instanceof Error ? err.message : 'Sync failed';
    saveDb();
    throw err;
  }
}

/**
 * Idempotently creates a unique Organization holder DID for a restaurant.
 * Never reuses Student Asha Human DID or Tech Club Issuer DID, and never duplicates on retry.
 */
export async function ensureRestaurantHolderDid(
  restaurant: Restaurant,
  actor?: { id: string; role: string; ipAddress?: string }
): Promise<{ mapping: SethuRestaurantDidMapping; created: boolean }> {
  const db = getDb();

  // 1. Return existing persisted mapping immediately (idempotent on retry)
  const existing = db.sethu_state.restaurantDidMappings.find(
    (m) => m.restaurantId === restaurant.id
  );
  if (existing) {
    return { mapping: existing, created: false };
  }

  // 2. Check live DIDs first so retries across restarts also avoid creating duplicates
  const liveDids = await listSethuDids();
  db.sethu_state.allDids = liveDids;
  const issuerDid = findExistingIssuerDid(liveDids);
  const label = restaurant.name.trim().slice(0, 20);
  const matchedLive = liveDids.find(
    (d) =>
      !d.deactivated &&
      d.subject_type === 'Organization' &&
      d.role === 'holder' &&
      d.did !== issuerDid?.did &&
      (d.label ?? '').trim().toLowerCase() === label.toLowerCase()
  );

  let holderDidRecord: SethuDidRecord;
  let created = false;
  if (matchedLive) {
    holderDidRecord = matchedLive;
  } else {
    holderDidRecord = await createSethuDid({
      subject_type: 'Organization',
      label,
      role: 'holder',
    });
    db.sethu_state.allDids.push(holderDidRecord);
    created = true;
  }

  const mapping: SethuRestaurantDidMapping = {
    restaurantId: restaurant.id,
    restaurantTrustId: restaurant.trustId,
    restaurantName: restaurant.name,
    holderDid: holderDidRecord.did,
    label: holderDidRecord.label || label,
    subjectType: 'Organization',
    role: 'holder',
    createdAt: new Date().toISOString(),
  };

  db.sethu_state.restaurantDidMappings.push(mapping);
  saveDb();

  if (actor) {
    appendAuditLog({
      actorId: actor.id,
      actorRole: actor.role,
      action: created ? 'SETHU_RESTAURANT_HOLDER_DID_CREATED' : 'SETHU_RESTAURANT_HOLDER_DID_LINKED',
      targetType: 'RESTAURANT',
      targetId: restaurant.trustId,
      details: { holderDid: mapping.holderDid, label: mapping.label },
      ipAddress: actor.ipAddress,
    });
  }

  return { mapping, created };
}

function resolveRestaurantScoped(
  user: UserInternal | undefined,
  requestedId: string
): { restaurant?: Restaurant; forbidden?: boolean } {
  const db = getDb();
  const target = db.restaurants.find(
    (r) => r.id === requestedId || r.trustId.toUpperCase() === requestedId.toUpperCase()
  );
  if (user?.role === 'RESTAURANT') {
    const ownId = user.restaurantId || db.restaurants[0]?.id;
    if (target && target.id !== ownId) {
      return { forbidden: true };
    }
    return { restaurant: db.restaurants.find((r) => r.id === ownId) };
  }
  return { restaurant: target || db.restaurants[0] };
}

export function registerSethuRoutes(app: Express, deps: SethuRouteDeps): void {
  const { requireRoles, resolveAuthUser, sanitizeText, getClientIp } = deps;

  // 1. Live Sethu Integration Status (public-safe overview — never leaks SETHU_API_KEY)
  app.get('/api/sethu/status', async (_req: Request, res: Response) => {
    const db = getDb();
    const cfg = getSethuConfig();
    const liveHealth = await checkSethuHealth();
    db.sethu_state.baseUrl = cfg.baseUrl;
    db.sethu_state.lastHealthOk = liveHealth.ok;

    res.json({
      teamName: 'CHAINFORGE',
      baseUrl: cfg.baseUrl,
      apiKeyConfigured: cfg.apiKeyConfigured,
      envVarName: cfg.envVarHint,
      envAudit: cfg.envAudit,
      liveHealth,
      recentHttpCalls: getRecentSethuHttpCalls(),
      state: db.sethu_state,
      restaurants: db.restaurants.map((r) => ({
        id: r.id,
        trustId: r.trustId,
        name: r.name,
        city: r.city,
        state: r.state,
        premisesRef: r.premisesRef,
        fssaiDemoRef: r.fssaiDemoRef,
        category: r.category,
      })),
    });
  });

  // 2. Discover Existing ChainForge Resources from Live Sethu API
  app.post(
    '/api/sethu/discover',
    requireRoles(['ADMIN', 'ISSUER', 'INSPECTOR']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      try {
        const summary = await syncChainForgeResources();
        const db = getDb();
        appendAuditLog({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'SETHU_CHAINFORGE_DISCOVERY_SYNC',
          targetType: 'SETHU_PLATFORM',
          targetId: 'CHAINFORGE',
          details: summary,
          ipAddress: getClientIp(req),
        });
        res.json({ summary, recentHttpCalls: getRecentSethuHttpCalls(), state: db.sethu_state });
      } catch (err) {
        handleSethuError(res, err, 'Unable to discover ChainForge resources from Sethu.');
      }
    }
  );

  // 3. Autonomous End-to-End ChainForge Bootstrap (strictly follows development order & stops at pending approvals)
  app.post(
    '/api/sethu/bootstrap-foodsafe',
    requireRoles(['ADMIN', 'ISSUER', 'INSPECTOR']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const steps: Array<{ step: string; status: 'DONE' | 'SKIPPED' | 'PENDING_APPROVAL' | 'BLOCKED'; detail: string }> = [];
      try {
        // Step 1-5: Connect & discover existing ChainForge resources
        const disc = await syncChainForgeResources();
        const db = getDb();
        steps.push({
          step: 'Discover ChainForge Resources',
          status: 'DONE',
          detail: `Retrieved ${disc.didsCount} DID(s), ${disc.schemasCount} schema(s), ${disc.approvedSchemasCount} approved schema(s), ${disc.issuedCredentialsCount} issued & ${disc.heldCredentialsCount} held credential(s).`,
        });

        const issuerDid = db.sethu_state.existingIssuerDid;
        if (!issuerDid) {
          steps.push({
            step: 'Identify Tech Club Issuer DID',
            status: 'BLOCKED',
            detail: 'No active Organization Issuer DID found on the ChainForge Sethu account.',
          });
          res.status(409).json({ steps, state: db.sethu_state });
          return;
        }
        steps.push({
          step: 'Reuse Existing Issuer DID',
          status: 'DONE',
          detail: `Reusing ${issuerDid.label || 'Tech Club'} (${issuerDid.did}) without creating duplicate issuer DIDs.`,
        });

        // Step 6: Check if chainforge-foodsafe-licence-v1 exists; register ONLY if missing
        let foodSafeSchema =
          db.sethu_state.schemas.find((s) => s.schema_id === FOODSAFE_SCHEMA_ID) ||
          db.sethu_state.approvedSchemas.find((s) => s.schema_id === FOODSAFE_SCHEMA_ID);

        if (!foodSafeSchema) {
          foodSafeSchema = await registerFoodSafeSchema(issuerDid.did);
          db.sethu_state.schemas.unshift(foodSafeSchema);
          db.sethu_state.foodSafeSchemaStatus = mapSchemaStatus(foodSafeSchema.status ?? 'pending');
          saveDb();
          steps.push({
            step: 'Register FoodSafe Schema',
            status: 'DONE',
            detail: `Registered ${FOODSAFE_SCHEMA_ID} (status: ${db.sethu_state.foodSafeSchemaStatus}).`,
          });
        } else {
          db.sethu_state.foodSafeSchemaStatus = mapSchemaStatus(foodSafeSchema.status);
          steps.push({
            step: 'Check FoodSafe Schema',
            status: 'SKIPPED',
            detail: `Schema ${FOODSAFE_SCHEMA_ID} already exists (status: ${db.sethu_state.foodSafeSchemaStatus}). Did not create a duplicate.`,
          });
        }

        // Independent Step 10: Ensure Sample Kitchen Organization Holder DID exists (does not require schema approval)
        const sampleKitchen = db.restaurants[0];
        if (sampleKitchen) {
          const { mapping, created } = await ensureRestaurantHolderDid(sampleKitchen, {
            id: req.authUser!.id,
            role: req.authUser!.role,
            ipAddress: getClientIp(req),
          });
          steps.push({
            step: 'Sample Kitchen Holder DID',
            status: created ? 'DONE' : 'SKIPPED',
            detail: `${created ? 'Created' : 'Reused'} Organization Holder DID ${mapping.holderDid} for ${sampleKitchen.name}.`,
          });
        }

        // Step 7: Gate on schema approval (never fake approval!)
        if (db.sethu_state.foodSafeSchemaStatus !== 'APPROVED') {
          steps.push({
            step: 'Organiser Schema Approval',
            status: 'PENDING_APPROVAL',
            detail: `Schema ${FOODSAFE_SCHEMA_ID} is currently ${db.sethu_state.foodSafeSchemaStatus}. Waiting for Sethu organiser approval before requesting issuer permission.`,
          });
          saveDb();
          res.json({ blockedOnApproval: 'SCHEMA_APPROVAL', steps, state: db.sethu_state });
          return;
        }

        // Step 8: Request issuer approval if not already requested
        let issuerPerm = await getSethuIssuerStatus(issuerDid.did, FOODSAFE_SCHEMA_ID);
        if (!issuerPerm) {
          issuerPerm = await requestSethuIssuerApproval(issuerDid.did, FOODSAFE_SCHEMA_ID);
          steps.push({
            step: 'Request Issuer Permission',
            status: 'DONE',
            detail: `Submitted POST /v1/issuers for ${issuerDid.did} → ${FOODSAFE_SCHEMA_ID} (status: ${issuerPerm.status}).`,
          });
        } else {
          steps.push({
            step: 'Check Issuer Permission',
            status: 'SKIPPED',
            detail: `Issuer permission already exists with live status: ${issuerPerm.status}.`,
          });
        }

        db.sethu_state.issuerPermissions = [
          ...db.sethu_state.issuerPermissions.filter(
            (p) => !(p.issuer_did === issuerPerm!.issuer_did && p.schema_id === issuerPerm!.schema_id)
          ),
          issuerPerm,
        ];
        db.sethu_state.foodSafeIssuerStatus = mapIssuerStatus(issuerPerm.status);
        saveDb();

        // Step 9: Gate on issuer approval
        if (db.sethu_state.foodSafeIssuerStatus !== 'APPROVED') {
          steps.push({
            step: 'Organiser Issuer Approval',
            status: 'PENDING_APPROVAL',
            detail: `Issuer approval for ${issuerDid.did} on ${FOODSAFE_SCHEMA_ID} is ${db.sethu_state.foodSafeIssuerStatus}. Waiting for organiser approval before credential issuance.`,
          });
          res.json({ blockedOnApproval: 'ISSUER_APPROVAL', steps, state: db.sethu_state });
          return;
        }

        steps.push({
          step: 'Ready for Live Credential Issuance',
          status: 'DONE',
          detail: 'Schema and issuer approvals are both APPROVED on Sethu. Ready to issue Food Business Licence credentials.',
        });

        res.json({ blockedOnApproval: null, steps, state: db.sethu_state });
      } catch (err) {
        handleSethuError(res, err, 'Autonomous ChainForge bootstrap failed.');
      }
    }
  );

  // 4. Register FoodSafe Schema Only (idempotent check first)
  app.post(
    '/api/sethu/schemas/foodsafe',
    requireRoles(['ADMIN', 'ISSUER']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      try {
        await syncChainForgeResources();
        const db = getDb();
        const issuerDid = db.sethu_state.existingIssuerDid;
        if (!issuerDid) {
          res.status(409).json({ error: 'No active ChainForge Organization Issuer DID discovered yet.' });
          return;
        }
        const existing =
          db.sethu_state.schemas.find((s) => s.schema_id === FOODSAFE_SCHEMA_ID) ||
          db.sethu_state.approvedSchemas.find((s) => s.schema_id === FOODSAFE_SCHEMA_ID);
        if (existing) {
          res.json({
            alreadyExists: true,
            schema: existing,
            displayStatus: mapSchemaStatus(existing.status),
            state: db.sethu_state,
          });
          return;
        }

        const created = await registerFoodSafeSchema(issuerDid.did);
        db.sethu_state.schemas.unshift(created);
        db.sethu_state.foodSafeSchemaStatus = mapSchemaStatus(created.status ?? 'pending');
        saveDb();

        appendAuditLog({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'SETHU_FOODSAFE_SCHEMA_REGISTERED',
          targetType: 'SETHU_SCHEMA',
          targetId: FOODSAFE_SCHEMA_ID,
          details: { authorDid: issuerDid.did, status: created.status ?? 'pending' },
          ipAddress: getClientIp(req),
        });

        res.status(201).json({
          alreadyExists: false,
          schema: created,
          displayStatus: db.sethu_state.foodSafeSchemaStatus,
          state: db.sethu_state,
        });
      } catch (err) {
        handleSethuError(res, err, 'Failed to register FoodSafe schema on Sethu.');
      }
    }
  );

  // 5. Request Issuer Approval & Check Live Issuer Approval Status
  app.post(
    '/api/sethu/issuers/request',
    requireRoles(['ADMIN', 'ISSUER']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      try {
        await syncChainForgeResources();
        const db = getDb();
        const issuerDid = db.sethu_state.existingIssuerDid;
        if (!issuerDid) {
          res.status(409).json({ error: 'Discover existing Tech Club Issuer DID first.' });
          return;
        }

        const existing = await getSethuIssuerStatus(issuerDid.did, FOODSAFE_SCHEMA_ID);
        if (existing) {
          db.sethu_state.foodSafeIssuerStatus = mapIssuerStatus(existing.status);
          saveDb();
          res.json({
            alreadyRequested: true,
            permission: existing,
            displayStatus: db.sethu_state.foodSafeIssuerStatus,
            state: db.sethu_state,
          });
          return;
        }

        const perm = await requestSethuIssuerApproval(issuerDid.did, FOODSAFE_SCHEMA_ID);
        db.sethu_state.issuerPermissions.push(perm);
        db.sethu_state.foodSafeIssuerStatus = mapIssuerStatus(perm.status);
        saveDb();

        appendAuditLog({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'SETHU_ISSUER_APPROVAL_REQUESTED',
          targetType: 'SETHU_ISSUER',
          targetId: issuerDid.did,
          details: { schemaId: FOODSAFE_SCHEMA_ID, status: perm.status },
          ipAddress: getClientIp(req),
        });

        res.status(201).json({
          alreadyRequested: false,
          permission: perm,
          displayStatus: db.sethu_state.foodSafeIssuerStatus,
          state: db.sethu_state,
        });
      } catch (err) {
        handleSethuError(res, err, 'Failed to request issuer approval on Sethu.');
      }
    }
  );

  app.get(
    '/api/sethu/issuers/status',
    requireRoles(['ADMIN', 'ISSUER', 'INSPECTOR', 'RESTAURANT']),
    async (_req: Request, res: Response) => {
      try {
        const db = getDb();
        const issuerDid = db.sethu_state.existingIssuerDid;
        if (!issuerDid) {
          res.json({ status: 'NOT_REQUESTED', permission: null });
          return;
        }
        const perm = await getSethuIssuerStatus(issuerDid.did, FOODSAFE_SCHEMA_ID);
        db.sethu_state.foodSafeIssuerStatus = mapIssuerStatus(perm?.status);
        if (perm) {
          db.sethu_state.issuerPermissions = [
            ...db.sethu_state.issuerPermissions.filter(
              (p) => !(p.issuer_did === perm.issuer_did && p.schema_id === perm.schema_id)
            ),
            perm,
          ];
        }
        saveDb();
        res.json({ status: db.sethu_state.foodSafeIssuerStatus, permission: perm });
      } catch (err) {
        handleSethuError(res, err, 'Failed to query issuer approval status on Sethu.');
      }
    }
  );

  // 6. Create Unique Restaurant Organization Holder DID (idempotent)
  app.post(
    '/api/sethu/restaurants/:restaurantId/holder-did',
    requireRoles(['ADMIN', 'ISSUER', 'INSPECTOR', 'RESTAURANT']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const scoped = resolveRestaurantScoped(req.authUser, sanitizeText(req.params.restaurantId, 60));
      if (scoped.forbidden) {
        res.status(403).json({ error: 'Cannot create a Sethu DID for another restaurant.' });
        return;
      }
      if (!scoped.restaurant) {
        res.status(404).json({ error: 'Restaurant not found.' });
        return;
      }

      try {
        const result = await ensureRestaurantHolderDid(scoped.restaurant, {
          id: req.authUser!.id,
          role: req.authUser!.role,
          ipAddress: getClientIp(req),
        });
        res.status(result.created ? 201 : 200).json({
          ...result,
          state: getDb().sethu_state,
        });
      } catch (err) {
        handleSethuError(res, err, 'Failed to create restaurant Organization Holder DID on Sethu.');
      }
    }
  );

  // 7. Issue Food Business Licence Credential (strictly gated on LIVE schema & issuer approval!)
  app.post(
    '/api/sethu/credentials/issue',
    requireRoles(['ADMIN', 'ISSUER', 'INSPECTOR']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const restaurantId = sanitizeText(req.body?.restaurantId, 60) || db.restaurants[0]?.id;
      const restaurant = db.restaurants.find(
        (r) => r.id === restaurantId || r.trustId.toUpperCase() === restaurantId.toUpperCase()
      );
      if (!restaurant) {
        res.status(404).json({ error: 'Target restaurant not found.' });
        return;
      }

      try {
        // Always refresh live approvals before issuing
        await syncChainForgeResources();
        const issuerDid = db.sethu_state.existingIssuerDid;
        if (!issuerDid) {
          res.status(409).json({ error: 'Existing ChainForge Issuer DID not found.' });
          return;
        }
        if (db.sethu_state.foodSafeSchemaStatus !== 'APPROVED') {
          res.status(409).json({
            error: `Cannot issue credential: schema ${FOODSAFE_SCHEMA_ID} status is ${db.sethu_state.foodSafeSchemaStatus}. Organiser approval is required first.`,
          });
          return;
        }
        if (db.sethu_state.foodSafeIssuerStatus !== 'APPROVED') {
          res.status(403).json({
            error: `Cannot issue credential: issuer approval status for ${issuerDid.did} on ${FOODSAFE_SCHEMA_ID} is ${db.sethu_state.foodSafeIssuerStatus}. Organiser approval is required first.`,
          });
          return;
        }

        // Ensure restaurant has its own unique Organization Holder DID (never Student Asha)
        const { mapping } = await ensureRestaurantHolderDid(restaurant, {
          id: req.authUser!.id,
          role: req.authUser!.role,
          ipAddress: getClientIp(req),
        });

        const issueDate = sanitizeText(req.body?.issue_date, 20) || new Date().toISOString().slice(0, 10);
        const defaultExpiry = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const expiryDate = sanitizeText(req.body?.expiry_date, 20) || defaultExpiry;
        const validUntilIso = `${expiryDate}T23:59:59Z`;

        const claims = {
          restaurant_name: sanitizeText(req.body?.restaurant_name, 120) || restaurant.name,
          restaurant_id: sanitizeText(req.body?.restaurant_id, 60) || restaurant.trustId,
          premises_id: sanitizeText(req.body?.premises_id, 60) || restaurant.premisesRef,
          licence_reference: sanitizeText(req.body?.licence_reference, 80) || restaurant.fssaiDemoRef,
          business_category: sanitizeText(req.body?.business_category, 80) || restaurant.category,
          district: sanitizeText(req.body?.district, 80) || `${restaurant.city}, ${restaurant.state}`,
          issue_date: issueDate,
          expiry_date: expiryDate,
        };

        const issued = await issueSethuCredential({
          issuer_did: issuerDid.did,
          schema_id: FOODSAFE_SCHEMA_ID,
          holder_did: mapping.holderDid,
          claims,
          valid_until: validUntilIso,
        });

        const savedRecord: SethuCredentialRecord = {
          ...issued,
          valid_until: validUntilIso,
          claims,
          restaurantId: restaurant.id,
          restaurantName: restaurant.name,
          revoked: false,
          suspended: false,
        };

        db.sethu_state.issuedCredentials = [
          savedRecord,
          ...db.sethu_state.issuedCredentials.filter((c) => c.credential_id !== savedRecord.credential_id),
        ];
        db.sethu_state.heldCredentials = [
          savedRecord,
          ...db.sethu_state.heldCredentials.filter((c) => c.credential_id !== savedRecord.credential_id),
        ];
        saveDb();

        appendAuditLog({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'SETHU_CREDENTIAL_ISSUED',
          targetType: 'SETHU_CREDENTIAL',
          targetId: savedRecord.credential_id,
          details: {
            issuerDid: savedRecord.issuer_did,
            holderDid: savedRecord.holder_did,
            schemaId: savedRecord.schema_id,
            format: savedRecord.format,
            restaurantId: restaurant.trustId,
          },
          ipAddress: getClientIp(req),
        });

        res.status(201).json({ credential: savedRecord, state: db.sethu_state });
      } catch (err) {
        handleSethuError(res, err, 'Failed to issue Food Business Licence credential on Sethu.');
      }
    }
  );

  // 8. Restaurant Sethu Credential Wallet (live GET /v1/credentials?role=held&did=<HOLDER_DID>)
  app.get(
    '/api/sethu/wallet/:restaurantId',
    requireRoles(['RESTAURANT', 'ADMIN', 'ISSUER', 'INSPECTOR']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const scoped = resolveRestaurantScoped(req.authUser, sanitizeText(req.params.restaurantId, 60));
      if (scoped.forbidden) {
        res.status(403).json({ error: 'Cannot view another restaurant’s Sethu wallet.' });
        return;
      }
      if (!scoped.restaurant) {
        res.status(404).json({ error: 'Restaurant not found.' });
        return;
      }

      const db = getDb();
      const mapping = db.sethu_state.restaurantDidMappings.find(
        (m) => m.restaurantId === scoped.restaurant!.id
      );

      if (!mapping) {
        res.json({
          restaurant: scoped.restaurant,
          holderDidMapping: null,
          credentials: [],
          disclosableClaims: [...FOODSAFE_DISCLOSABLE_CLAIMS],
        });
        return;
      }

      try {
        const liveHeld = await listSethuCredentials('held', mapping.holderDid);
        const enriched: SethuCredentialRecord[] = [];
        for (const cred of liveHeld) {
          const local = db.sethu_state.heldCredentials.find((c) => c.credential_id === cred.credential_id);
          let statusBits: { revoked: boolean; suspended: boolean } = {
            revoked: Boolean(local?.revoked),
            suspended: Boolean(local?.suspended),
          };
          try {
            statusBits = await getSethuCredentialStatus(cred.credential_id);
          } catch {
            // Keep prior bits if status endpoint not available for imported cred
          }
          const decoded = decodeSethuCompactCredential(cred.credential);
          enriched.push({
            ...cred,
            valid_until: local?.valid_until ?? decoded.validUntil ?? null,
            claims:
              local?.claims && Object.keys(local.claims).length > 0
                ? local.claims
                : Object.keys(decoded.claims).length > 0
                  ? decoded.claims
                  : undefined,
            restaurantId: scoped.restaurant!.id,
            restaurantName: scoped.restaurant!.name,
            revoked: statusBits.revoked,
            suspended: statusBits.suspended,
          });
        }

        // Update persisted cache for this holder DID
        db.sethu_state.heldCredentials = [
          ...enriched,
          ...db.sethu_state.heldCredentials.filter((c) => c.holder_did !== mapping.holderDid),
        ];
        saveDb();

        res.json({
          restaurant: scoped.restaurant,
          holderDidMapping: mapping,
          credentials: enriched,
          disclosableClaims: [...FOODSAFE_DISCLOSABLE_CLAIMS],
        });
      } catch (err) {
        handleSethuError(res, err, 'Failed to fetch live restaurant wallet from Sethu.');
      }
    }
  );

  // 8b. Export Credential via live GET /v1/credentials/{credential_id}/export
  app.get(
    '/api/sethu/credentials/:credentialId/export',
    requireRoles(['RESTAURANT', 'ADMIN', 'ISSUER', 'INSPECTOR']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const credentialId = sanitizeText(req.params.credentialId, 160);
      const db = getDb();
      const local = [...db.sethu_state.heldCredentials, ...db.sethu_state.issuedCredentials].find(
        (c) => c.credential_id === credentialId
      );
      if (
        req.authUser!.role === 'RESTAURANT' &&
        local?.restaurantId &&
        local.restaurantId !== req.authUser!.restaurantId
      ) {
        res.status(403).json({ error: 'Cannot export another restaurant’s credential.' });
        return;
      }

      try {
        const exported = await exportSethuCredential(credentialId);
        res.json(exported);
      } catch (err) {
        handleSethuError(res, err, 'Failed to export credential from Sethu.');
      }
    }
  );

  // 9. Create Selective-Disclosure QR Presentation (fresh cryptographic single-use nonce + verifier audience)
  app.post(
    '/api/sethu/presentations/create',
    requireRoles(['RESTAURANT', 'ADMIN', 'ISSUER', 'INSPECTOR']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const credentialId = sanitizeText(req.body?.credentialId, 160);
      const restaurantIdReq = sanitizeText(req.body?.restaurantId, 60);

      const cred = [...db.sethu_state.heldCredentials, ...db.sethu_state.issuedCredentials].find(
        (c) => c.credential_id === credentialId
      );
      if (!cred) {
        res.status(404).json({ error: 'Sethu credential not found. Sync or issue a credential first.' });
        return;
      }

      const restMapping = db.sethu_state.restaurantDidMappings.find(
        (m) => m.holderDid === cred.holder_did || m.restaurantId === restaurantIdReq
      );
      if (
        req.authUser!.role === 'RESTAURANT' &&
        restMapping &&
        restMapping.restaurantId !== req.authUser!.restaurantId
      ) {
        res.status(403).json({ error: 'Cannot create a presentation for another restaurant.' });
        return;
      }

      // Reveal ONLY allowed disclosable claims (defaulting to all 5 required disclosable claims)
      const requestedDisclose = Array.isArray(req.body?.disclose)
        ? (req.body.disclose as unknown[])
            .filter((k): k is string => typeof k === 'string')
            .filter((k) => (FOODSAFE_DISCLOSABLE_CLAIMS as readonly string[]).includes(k))
        : [];
      const disclose =
        cred.format === 'vc+sd-jwt'
          ? requestedDisclose.length > 0
            ? requestedDisclose
            : [...FOODSAFE_DISCLOSABLE_CLAIMS]
          : [];
      const nonce = crypto.randomBytes(32).toString('base64url');
      const audience = FOODSAFE_VERIFIER_AUDIENCE;
      const now = Date.now();
      const expiresAt = new Date(now + 15 * 60 * 1000).toISOString();

      try {
        const created = await createSethuPresentation({
          credential_id: cred.credential_id,
          holder_did: cred.holder_did,
          disclose,
          nonce,
          audience,
        });

        const presRecord: SethuPresentationRecord = {
          id: generateId('SETHU-PRES'),
          credentialId: cred.credential_id,
          restaurantId: restMapping?.restaurantId || cred.restaurantId || 'REST-001',
          restaurantTrustId: restMapping?.restaurantTrustId || 'BFS-001',
          restaurantName: restMapping?.restaurantName || cred.restaurantName || 'Sample Kitchen',
          holderDid: cred.holder_did,
          issuerDid: cred.issuer_did,
          schemaId: cred.schema_id,
          format: created.format,
          presentation: created.presentation,
          disclosedClaims: disclose,
          nonce,
          audience,
          expiresAt,
          nonceUsed: false,
          nonceUsedAt: null,
          createdAt: new Date(now).toISOString(),
        };

        db.sethu_state.presentations.unshift(presRecord);
        saveDb();

        // Safe QR payload: opaque presentation reference only — ZERO personal data or raw PII in URL!
        const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
        const qrPayloadUrl = `${appUrl}/verify?sethuPres=${encodeURIComponent(presRecord.id)}`;
        const qrDataUrl = await QRCode.toDataURL(qrPayloadUrl, {
          width: 260,
          margin: 2,
          color: { dark: '#0B1F3A', light: '#FFFFFF' },
        });

        appendAuditLog({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'SETHU_PRESENTATION_CREATED',
          targetType: 'SETHU_PRESENTATION',
          targetId: presRecord.id,
          details: {
            credentialId: presRecord.credentialId,
            disclosedClaims: disclose,
            audience,
            expiresAt,
          },
          ipAddress: getClientIp(req),
        });

        res.status(201).json({
          presentation: presRecord,
          qrPayloadUrl,
          qrDataUrl,
        });
      } catch (err) {
        handleSethuError(res, err, 'Failed to create selective-disclosure presentation on Sethu.');
      }
    }
  );

  // 9b. Public presentation metadata lookup for QR scan (no secrets, no raw PII)
  app.get('/api/sethu/presentations/:presentationId', (req: Request, res: Response) => {
    const db = getDb();
    const pres = db.sethu_state.presentations.find((p) => p.id === req.params.presentationId);
    if (!pres) {
      res.status(404).json({ error: 'Sethu presentation challenge not found.' });
      return;
    }
    res.json({
      id: pres.id,
      credentialId: pres.credentialId,
      restaurantName: pres.restaurantName,
      restaurantTrustId: pres.restaurantTrustId,
      schemaId: pres.schemaId,
      format: pres.format,
      disclosedClaims: pres.disclosedClaims,
      audience: pres.audience,
      expiresAt: pres.expiresAt,
      nonceUsed: pres.nonceUsed,
      nonceUsedAt: pres.nonceUsedAt,
      createdAt: pres.createdAt,
    });
  });

  // 10. Live Sethu Verification (enforces single-use nonce, live /v1/verify, never fakes VERIFIED on error)
  app.post('/api/sethu/verify', async (req: Request & { authUser?: UserInternal }, res: Response) => {
    const db = getDb();
    const user = resolveAuthUser(req);
    const presentationId = sanitizeText(req.body?.presentationId, 80);
    const rawCredential = typeof req.body?.credential === 'string' ? req.body.credential.trim() : '';
    const refreshForLiveCheck = Boolean(req.body?.refreshNonceForReverify);

    let pres: SethuPresentationRecord | undefined;
    let credentialToVerify = rawCredential;
    let nonceToVerify = sanitizeText(req.body?.nonce, 512) || undefined;
    let audienceToVerify = sanitizeText(req.body?.audience, 512) || FOODSAFE_VERIFIER_AUDIENCE;

    if (presentationId) {
      pres = db.sethu_state.presentations.find((p) => p.id === presentationId);
      if (!pres) {
        res.status(404).json({ error: `Presentation ${presentationId} not found.` });
        return;
      }

      // If caller asks for a fresh post-revocation re-verification challenge (so we don't reuse a consumed nonce or cache)
      if (refreshForLiveCheck) {
        try {
          const freshNonce = crypto.randomBytes(32).toString('base64url');
          const freshPres = await createSethuPresentation({
            credential_id: pres.credentialId,
            holder_did: pres.holderDid,
            disclose: pres.disclosedClaims,
            nonce: freshNonce,
            audience: FOODSAFE_VERIFIER_AUDIENCE,
          });
          const nextRecord: SethuPresentationRecord = {
            ...pres,
            id: generateId('SETHU-PRES'),
            format: freshPres.format,
            presentation: freshPres.presentation,
            nonce: freshNonce,
            audience: FOODSAFE_VERIFIER_AUDIENCE,
            expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
            nonceUsed: false,
            nonceUsedAt: null,
            createdAt: new Date().toISOString(),
          };
          db.sethu_state.presentations.unshift(nextRecord);
          pres = nextRecord;
          saveDb();
        } catch (err) {
          handleSethuError(res, err, 'Failed to generate fresh presentation challenge for live re-verification.');
          return;
        }
      }

      // Enforce nonce expiry
      if (Date.parse(pres.expiresAt) < Date.now()) {
        const expiredRecord: SethuVerificationHistoryRecord = {
          id: generateId('SETHU-VER'),
          presentationId: pres.id,
          credentialId: pres.credentialId,
          restaurantId: pres.restaurantId,
          restaurantName: pres.restaurantName,
          nonce: pres.nonce,
          audience: pres.audience,
          valid: false,
          verdict: 'NONCE_EXPIRED',
          format: pres.format,
          issuer: pres.issuerDid,
          holder: pres.holderDid,
          schema_id: pres.schemaId,
          claims: null,
          checks: [
            {
              name: 'holder_binding',
              passed: false,
              detail: 'Presentation challenge nonce has expired. Generate a fresh QR presentation.',
            },
          ],
          errorMessage: 'Presentation challenge nonce expired.',
          verifiedAt: new Date().toISOString(),
        };
        db.sethu_state.verificationHistory.unshift(expiredRecord);
        saveDb();
        res.status(409).json({ verification: expiredRecord, error: expiredRecord.errorMessage });
        return;
      }

      // Enforce strict single-use nonce (replay protection!)
      if (pres.nonceUsed) {
        const replayRecord: SethuVerificationHistoryRecord = {
          id: generateId('SETHU-VER'),
          presentationId: pres.id,
          credentialId: pres.credentialId,
          restaurantId: pres.restaurantId,
          restaurantName: pres.restaurantName,
          nonce: pres.nonce,
          audience: pres.audience,
          valid: false,
          verdict: 'NONCE_REPLAYED',
          format: pres.format,
          issuer: pres.issuerDid,
          holder: pres.holderDid,
          schema_id: pres.schemaId,
          claims: null,
          checks: [
            {
              name: 'holder_binding',
              passed: false,
              detail: `Replay rejected: single-use nonce was already consumed at ${pres.nonceUsedAt}. Generate a fresh presentation challenge.`,
            },
          ],
          errorMessage: 'Single-use nonce has already been consumed (replay blocked).',
          verifiedAt: new Date().toISOString(),
        };
        db.sethu_state.verificationHistory.unshift(replayRecord);
        saveDb();
        res.status(409).json({ verification: replayRecord, error: replayRecord.errorMessage });
        return;
      }

      // Consume single-use nonce before invoking Sethu /v1/verify
      pres.nonceUsed = true;
      pres.nonceUsedAt = new Date().toISOString();
      saveDb();

      credentialToVerify = pres.presentation;
      nonceToVerify = pres.nonce;
      audienceToVerify =
        typeof req.body?.audience === 'string' && req.body.audience.trim()
          ? sanitizeText(req.body.audience, 512)
          : pres.audience;
    }

    if (!credentialToVerify) {
      res.status(400).json({ error: 'Provide a presentationId or compact Sethu credential string to verify.' });
      return;
    }

    try {
      const report = await verifySethuPresentation({
        credential: credentialToVerify,
        nonce: nonceToVerify,
        audience: audienceToVerify,
      });

      const checks = Array.isArray(report.checks) ? report.checks : [];
      const allChecksPassed = checks.length > 0 && checks.every((c) => c.passed === true);
      const revocationFailed = checks.some((c) => c.name === 'revocation_status' && !c.passed);
      const suspensionFailed = checks.some((c) => c.name === 'suspension_status' && !c.passed);

      // NEVER display VERIFIED if any required check fails!
      const isStrictlyVerified = report.valid === true && allChecksPassed;
      const verdict: SethuVerificationHistoryRecord['verdict'] = isStrictlyVerified
        ? 'VERIFIED'
        : revocationFailed
          ? 'REVOKED'
          : suspensionFailed
            ? 'SUSPENDED'
            : 'FAILED';

      const historyRecord: SethuVerificationHistoryRecord = {
        id: generateId('SETHU-VER'),
        presentationId: pres?.id ?? null,
        credentialId: report.credential_id ?? pres?.credentialId ?? null,
        restaurantId: pres?.restaurantId ?? null,
        restaurantName: pres?.restaurantName ?? null,
        nonce: nonceToVerify ?? null,
        audience: audienceToVerify ?? null,
        valid: isStrictlyVerified,
        verdict,
        format: report.format ?? null,
        issuer: report.issuer ?? null,
        holder: report.holder ?? null,
        schema_id: report.schema_id ?? null,
        claims: report.claims ?? null,
        checks,
        errorMessage: null,
        verifiedAt: new Date().toISOString(),
      };

      db.sethu_state.verificationHistory.unshift(historyRecord);
      saveDb();

      appendAuditLog({
        actorId: user?.id || 'PUBLIC_VERIFIER',
        actorRole: user?.role || 'CONSUMER',
        action: 'SETHU_LIVE_VERIFICATION_EXECUTED',
        targetType: 'SETHU_VERIFICATION',
        targetId: historyRecord.credentialId || historyRecord.id,
        details: {
          verdict: historyRecord.verdict,
          valid: historyRecord.valid,
          checksCount: checks.length,
        },
        ipAddress: getClientIp(req),
      });

      res.json({
        verification: historyRecord,
        presentationIdUsed: pres?.id ?? null,
      });
    } catch (err) {
      // NEVER treat a network error as a successful verification
      const errMsg = err instanceof Error ? err.message : 'Sethu verification request failed.';
      const failRecord: SethuVerificationHistoryRecord = {
        id: generateId('SETHU-VER'),
        presentationId: pres?.id ?? null,
        credentialId: pres?.credentialId ?? null,
        restaurantId: pres?.restaurantId ?? null,
        restaurantName: pres?.restaurantName ?? null,
        nonce: nonceToVerify ?? null,
        audience: audienceToVerify ?? null,
        valid: false,
        verdict: 'NETWORK_ERROR',
        format: pres?.format ?? null,
        issuer: pres?.issuerDid ?? null,
        holder: pres?.holderDid ?? null,
        schema_id: pres?.schemaId ?? null,
        claims: null,
        checks: [],
        errorMessage: errMsg,
        verifiedAt: new Date().toISOString(),
      };
      db.sethu_state.verificationHistory.unshift(failRecord);
      saveDb();
      res.status(502).json({ verification: failRecord, error: errMsg });
    }
  });

  // 11. Authorised Issuer Credential Revocation (NEVER touches chainforge-event-pass-v1!)
  app.post(
    '/api/sethu/credentials/:credentialId/revoke',
    requireRoles(['ADMIN', 'ISSUER', 'INSPECTOR']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const credentialId = sanitizeText(req.params.credentialId, 160);
      const reason = sanitizeText(req.body?.reason, 300) || 'Revoked via Bharat FoodSafe authorised issuer portal';

      const target = [...db.sethu_state.issuedCredentials, ...db.sethu_state.heldCredentials].find(
        (c) => c.credential_id === credentialId
      );

      // Hard guardrail: NEVER modify, revoke, or delete the existing Event Pass credential!
      if (target?.schema_id === PROTECTED_EVENT_PASS_SCHEMA_ID) {
        res.status(403).json({
          error: `Protected existing ChainForge resource: credentials under ${PROTECTED_EVENT_PASS_SCHEMA_ID} cannot be revoked from Bharat FoodSafe.`,
        });
        return;
      }

      try {
        const chainStatus = await revokeSethuCredential(credentialId);

        for (const list of [db.sethu_state.issuedCredentials, db.sethu_state.heldCredentials]) {
          const item = list.find((c) => c.credential_id === credentialId);
          if (item) {
            item.revoked = chainStatus.revoked;
            item.suspended = chainStatus.suspended;
          }
        }

        const revRecord: SethuRevocationHistoryRecord = {
          id: generateId('SETHU-REV'),
          credentialId,
          schemaId: target?.schema_id || FOODSAFE_SCHEMA_ID,
          restaurantId: target?.restaurantId ?? null,
          restaurantName: target?.restaurantName ?? null,
          revoked: chainStatus.revoked,
          suspended: chainStatus.suspended,
          revokedBy: `${req.authUser!.fullName} (${req.authUser!.role})`,
          reason,
          revokedAt: new Date().toISOString(),
        };
        db.sethu_state.revocationHistory.unshift(revRecord);
        saveDb();

        appendAuditLog({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'SETHU_CREDENTIAL_REVOKED',
          targetType: 'SETHU_CREDENTIAL',
          targetId: credentialId,
          details: { revoked: chainStatus.revoked, suspended: chainStatus.suspended, reason },
          ipAddress: getClientIp(req),
        });

        res.json({
          chainStatus,
          revocationRecord: revRecord,
          state: db.sethu_state,
        });
      } catch (err) {
        handleSethuError(res, err, 'Failed to revoke credential on Sethu.');
      }
    }
  );
}
