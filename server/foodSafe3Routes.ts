import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import type multer from 'multer';
import type {
  AllergenMenuItem,
  BatchEvent,
  DocumentIntelligenceType,
  EvidenceClassification,
  EvidenceLockerItem,
  FoodRecallRecord,
  StaffTask,
  SupportedLanguage,
  TrustGraphEdge,
  TrustGraphNode,
  UserRole,
} from '../shared/types.ts';
import {
  analyzeKitchenVisionImage,
  classifyConsumerComplaintDeterministic,
  extractFoodSafetyDocument,
  generateDraftSop,
  generateRecallInvestigatorBrief,
  queryRestaurantSafetyMemory,
} from './aiService.ts';
import { computeBatchEventHash, generateId } from './crypto.ts';
import {
  appendAuditLog,
  appendSecurityAlert,
  getDb,
  saveDb,
  type UserInternal,
} from './db.ts';
import { getActiveTrustAdapter } from './setuAdapter.ts';

export interface FoodSafe3RouteDeps {
  requireAuth: (req: Request & { authUser?: UserInternal }, res: Response, next: NextFunction) => void;
  requireRoles: (
    roles: UserRole[]
  ) => (req: Request & { authUser?: UserInternal }, res: Response, next: NextFunction) => void;
  resolveAuthUser: (req: Request & { authUser?: UserInternal }) => UserInternal | undefined;
  upload: multer.Multer;
  aiLimiter: (req: Request, res: Response, next: NextFunction) => void;
  sanitizeText: (value: unknown, maxLen?: number) => string;
  getClientIp: (req: Request) => string;
}

const VALID_LANGUAGES: SupportedLanguage[] = ['en', 'hi', 'kn', 'ta', 'te'];

function resolveRestaurantForUser(
  user: UserInternal | undefined,
  requestedRestaurantId?: string
): { restaurantId: string; forbidden?: boolean } {
  const db = getDb();
  const target = requestedRestaurantId
    ? db.restaurants.find(
        (r) => r.id === requestedRestaurantId || r.trustId.toUpperCase() === requestedRestaurantId.toUpperCase()
      )
    : undefined;

  if (user?.role === 'RESTAURANT') {
    const ownId = user.restaurantId || db.restaurants[0]?.id || 'REST-001';
    if (target && target.id !== ownId) {
      return { restaurantId: ownId, forbidden: true };
    }
    return { restaurantId: ownId };
  }

  return { restaurantId: target?.id || db.restaurants[0]?.id || 'REST-001' };
}

export function registerFoodSafe3Routes(app: Express, deps: FoodSafe3RouteDeps): void {
  const { requireRoles, resolveAuthUser, upload, aiLimiter, sanitizeText, getClientIp } = deps;

  // ===================== 1. VERIFIED RESTAURANT DISCOVERY =====================
  app.get('/api/discovery', (req: Request, res: Response) => {
    const db = getDb();
    const cityFilter = sanitizeText(req.query.city, 60).toLowerCase();
    const onlyValid = req.query.onlyValid === 'true';
    const onlyWithAllergens = req.query.onlyWithAllergens === 'true';
    const search = sanitizeText(req.query.q, 80).toLowerCase();

    const nowMs = Date.now();
    const results = db.restaurants
      .map((r) => {
        const creds = db.credentials.filter((c) => c.restaurantId === r.id);
        const activeCreds = creds.filter((c) => c.status === 'ACTIVE' && Date.parse(c.expiryDate) > nowMs);
        const hygieneCred = activeCreds.find((c) => c.credentialType === 'HYGIENE_INSPECTION');
        const licenceCred = activeCreds.find((c) => c.credentialType === 'FOOD_BUSINESS_LICENCE');
        const trainingCred = activeCreds.find((c) => c.credentialType === 'FOOD_SAFETY_TRAINING');

        const latestInsp = db.inspections
          .filter((i) => i.restaurantId === r.id)
          .sort((a, b) => Date.parse(b.inspectionDate) - Date.parse(a.inspectionDate))[0];
        const inspectionFreshnessDays = latestInsp
          ? Math.max(0, Math.round((nowMs - Date.parse(latestInsp.inspectionDate)) / (1000 * 60 * 60 * 24)))
          : null;

        const allergensCount = db.allergen_menu_items.filter((m) => m.restaurantId === r.id).length;
        const activeRecalls = db.food_recalls.filter(
          (rc) => rc.affectedRestaurantIds.includes(r.id) && (rc.status === 'ACTIVE' || rc.status === 'INVESTIGATING')
        );

        return {
          id: r.id,
          trustId: r.trustId,
          name: r.name,
          category: r.category,
          address: r.address,
          city: r.city,
          state: r.state,
          premisesRef: r.premisesRef,
          licenceVerified: Boolean(licenceCred),
          hygieneRating: hygieneCred?.claims.hygieneRating || null,
          trainingCurrent: Boolean(trainingCred),
          activeCredentialCount: activeCreds.length,
          totalCredentialCount: creds.length,
          lastInspectionDate: latestInsp?.inspectionDate || null,
          inspectionFreshnessDays,
          allergenDisclosuresCount: allergensCount,
          activeRecallNoticesCount: activeRecalls.length,
          evidenceNote:
            'Sorted alphabetically by verifiable status — never ranked by unverified complaints or invented safety scores.',
        };
      })
      .filter((item) => {
        if (cityFilter && !item.city.toLowerCase().includes(cityFilter)) return false;
        if (onlyValid && !item.licenceVerified) return false;
        if (onlyWithAllergens && item.allergenDisclosuresCount === 0) return false;
        if (
          search &&
          !item.name.toLowerCase().includes(search) &&
          !item.trustId.toLowerCase().includes(search) &&
          !item.city.toLowerCase().includes(search) &&
          !item.category.toLowerCase().includes(search)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    res.json({
      restaurants: results,
      disclaimer:
        'Discovery filters show current Demo Ed25519 credential states and published disclosures. A valid licence does not independently guarantee food safety.',
    });
  });

  // ===================== 2. ALLERGEN MENU & DISH-TO-SOURCE TRACEABILITY =====================
  app.get('/api/public/allergens/:trustId', (req: Request, res: Response) => {
    const db = getDb();
    const trustId = sanitizeText(req.params.trustId, 40).toUpperCase();
    const restaurant = db.restaurants.find(
      (r) => r.trustId.toUpperCase() === trustId || r.id.toUpperCase() === trustId
    );
    if (!restaurant) {
      res.status(404).json({ error: `Restaurant ${trustId} not found.` });
      return;
    }

    const menuItems = db.allergen_menu_items
      .filter((m) => m.restaurantId === restaurant.id)
      .map((item) => {
        const linkedBatches = item.linkedBatchIds
          .map((bid) => {
            const batch = db.food_batches.find((b) => b.batchId === bid);
            if (!batch) return null;
            const events = db.batch_events.filter((e) => e.batchId === bid);
            const anomalies = db.sensor_events.filter((s) => s.batchId === bid && s.isAnomaly);
            const activeRecall = db.food_recalls.find(
              (rc) => rc.affectedBatchIds.includes(bid) && rc.status !== 'CLOSED'
            );
            return {
              batchId: batch.batchId,
              productName: batch.productName,
              supplierName: batch.supplierName,
              foodCategory: batch.foodCategory,
              productionDate: batch.productionDate,
              expiryDate: batch.expiryDate,
              batchStatus: batch.batchStatus,
              eventCount: events.length,
              latestEvent: events[events.length - 1] || null,
              simulatedAnomalyCount: anomalies.length,
              activeRecallCode: activeRecall?.recallCode || null,
            };
          })
          .filter(Boolean);

        return {
          ...item,
          linkedBatches,
        };
      });

    res.json({
      restaurant: {
        id: restaurant.id,
        trustId: restaurant.trustId,
        name: restaurant.name,
        city: restaurant.city,
      },
      evidenceClassification: 'D_RESTAURANT_SUBMITTED',
      menuItems,
      disclaimer:
        'Ingredient and allergen disclosures are restaurant-submitted (Evidence Class D). Neither Bharat FoodSafe nor AI can independently certify that a meal is allergen-free; confirm severe allergies directly with kitchen staff.',
    });
  });

  app.post(
    '/api/restaurant/allergens',
    requireRoles(['RESTAURANT', 'ADMIN']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.body?.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot update allergen menu for another restaurant.' });
        return;
      }

      const dishName = sanitizeText(req.body?.dishName, 100);
      const category = sanitizeText(req.body?.category, 60) || 'Main Course';
      if (dishName.length < 2) {
        res.status(400).json({ error: 'Dish name is required.' });
        return;
      }

      const parseList = (v: unknown): string[] =>
        Array.isArray(v)
          ? v.map((x) => sanitizeText(x, 80)).filter(Boolean)
          : typeof v === 'string'
            ? v
                .split(',')
                .map((x) => sanitizeText(x, 80))
                .filter(Boolean)
            : [];

      const item: AllergenMenuItem = {
        id: generateId('MENU'),
        restaurantId: resolved.restaurantId,
        dishName,
        category,
        ingredients: parseList(req.body?.ingredients),
        allergens: parseList(req.body?.allergens),
        crossContactWarnings: parseList(req.body?.crossContactWarnings),
        linkedBatchIds: parseList(req.body?.linkedBatchIds),
        confirmedByRestaurant: true,
        lastUpdatedAt: new Date().toISOString(),
        evidenceClass: 'D_RESTAURANT_SUBMITTED',
      };

      db.allergen_menu_items.unshift(item);
      saveDb();
      appendAuditLog({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'ALLERGEN_MENU_ITEM_ADDED',
        targetType: 'RESTAURANT',
        targetId: resolved.restaurantId,
        details: { dishName: item.dishName, allergens: item.allergens },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ item });
    }
  );

  // ===================== 3. SMART CONTEXTUAL CONSUMER COMPLAINT =====================
  app.post('/api/public/smart-complaint', (req: Request & { authUser?: UserInternal }, res: Response) => {
    const db = getDb();
    const user = resolveAuthUser(req);
    const trustOrId = sanitizeText(req.body?.restaurantId, 60);
    const category = sanitizeText(req.body?.category, 80) || 'Hygiene Observation';
    const description = sanitizeText(req.body?.description, 800);
    const batchId = sanitizeText(req.body?.batchId, 60) || null;
    const credentialId = sanitizeText(req.body?.credentialId, 60) || null;

    if (description.length < 10) {
      res.status(400).json({ error: 'Please provide at least 10 characters of factual observation.' });
      return;
    }

    const restaurant = db.restaurants.find(
      (r) => r.id === trustOrId || r.trustId.toUpperCase() === trustOrId.toUpperCase()
    );
    if (!restaurant) {
      res.status(404).json({ error: 'Target restaurant not found.' });
      return;
    }

    const triage = classifyConsumerComplaintDeterministic(category, description);
    const complaint = {
      id: generateId('CMP'),
      restaurantId: restaurant.id,
      submittedBy: user ? `${user.fullName} (${user.role})` : 'Public Consumer',
      category,
      description,
      batchId,
      credentialId,
      aiUrgency: triage.aiUrgency,
      aiRoutingCategory: triage.aiRoutingCategory,
      status: 'OPEN' as const,
      createdAt: new Date().toISOString(),
    };

    db.complaints.unshift(complaint);
    saveDb();
    appendAuditLog({
      actorId: user?.id || 'PUBLIC_CONSUMER',
      actorRole: user?.role || 'CONSUMER',
      action: 'SMART_COMPLAINT_LOGGED',
      targetType: 'RESTAURANT',
      targetId: restaurant.trustId,
      details: {
        complaintId: complaint.id,
        category,
        batchId,
        aiUrgency: triage.aiUrgency,
      },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({
      complaint,
      evidenceClassification: 'G_UNVERIFIED_USER_REPORT',
      notice:
        'Logged as an unverified consumer report (Evidence Class G) for human review. Complements FSSAI Food Safety Connect; does not automatically alter a restaurant’s verified credentials.',
    });
  });

  // ===================== 4. FOODTRUST GRAPH (LIVE ENTITY TOPOLOGY) =====================
  app.get('/api/graph', (req: Request, res: Response) => {
    const db = getDb();
    const nodes: TrustGraphNode[] = [];
    const edges: TrustGraphEdge[] = [];
    const nowMs = Date.now();

    // Suppliers
    for (const org of db.organisations.filter((o) => o.orgType === 'SUPPLIER')) {
      nodes.push({
        id: org.id,
        type: 'SUPPLIER',
        label: org.name.replace(' (DEMO)', ''),
        sublabel: `${org.city}, ${org.state}`,
        status: org.status === 'ACTIVE' ? 'OK' : 'WARNING',
        evidenceClass: 'D_RESTAURANT_SUBMITTED',
        metadata: { registrationCode: org.registrationCode, city: org.city },
      });
    }

    // Issuers
    for (const iss of db.issuers) {
      nodes.push({
        id: iss.id,
        type: 'ISSUER',
        label: iss.authorityName.replace(' (DEMO)', ''),
        sublabel: iss.authorityType.replace(/_/g, ' '),
        status: iss.approvalStatus === 'APPROVED' ? 'OK' : 'WARNING',
        evidenceClass: 'A_CRYPTO_VERIFIED_CREDENTIAL',
        metadata: {
          issuerDid: iss.issuerDid,
          approvalStatus: iss.approvalStatus,
          allowedTypes: iss.allowedCredentialTypes.join(', '),
        },
      });
    }

    // Restaurants
    for (const r of db.restaurants) {
      const hasRecall = db.food_recalls.some(
        (rc) => rc.affectedRestaurantIds.includes(r.id) && rc.status !== 'CLOSED'
      );
      nodes.push({
        id: r.id,
        type: 'RESTAURANT',
        label: r.name,
        sublabel: `${r.trustId} · ${r.city}`,
        status: hasRecall ? 'WARNING' : 'OK',
        evidenceClass: 'A_CRYPTO_VERIFIED_CREDENTIAL',
        metadata: { trustId: r.trustId, premisesRef: r.premisesRef, category: r.category },
      });
    }

    // Credentials
    for (const c of db.credentials) {
      const expired = Date.parse(c.expiryDate) < nowMs;
      const status = c.status === 'REVOKED' ? 'CRITICAL' : expired || c.status === 'EXPIRED' ? 'WARNING' : 'OK';
      nodes.push({
        id: c.credentialId,
        type: 'CREDENTIAL',
        label: c.credentialType.replace(/_/g, ' '),
        sublabel: `${c.credentialId} · ${c.status}`,
        status,
        evidenceClass: 'A_CRYPTO_VERIFIED_CREDENTIAL',
        metadata: {
          issuerName: c.issuerName,
          expiryDate: c.expiryDate,
          status: c.status,
          algorithm: c.signatureAlgorithm,
        },
      });
      edges.push({
        id: `E-${c.issuerId}-${c.credentialId}`,
        source: c.issuerId,
        target: c.credentialId,
        relation: 'ISSUED_ED25519',
      });
      edges.push({
        id: `E-${c.credentialId}-${c.restaurantId}`,
        source: c.credentialId,
        target: c.restaurantId,
        relation: 'BOUND_TO_PREMISES',
        critical: status === 'CRITICAL',
      });
    }

    // Batches
    for (const b of db.food_batches) {
      const hasAnomaly = db.sensor_events.some((s) => s.batchId === b.batchId && s.isAnomaly);
      const hasRecall = db.food_recalls.some((rc) => rc.affectedBatchIds.includes(b.batchId) && rc.status !== 'CLOSED');
      nodes.push({
        id: b.batchId,
        type: 'BATCH',
        label: b.productName,
        sublabel: `${b.batchId} · ${b.foodCategory}`,
        status: hasRecall ? 'CRITICAL' : hasAnomaly ? 'WARNING' : 'OK',
        evidenceClass: 'D_RESTAURANT_SUBMITTED',
        metadata: {
          supplier: b.supplierName,
          expiryDate: b.expiryDate,
          tempRange: `${b.minTempC}°C to ${b.maxTempC}°C`,
          batchStatus: b.batchStatus,
        },
      });
      if (nodes.some((n) => n.id === b.supplierId)) {
        edges.push({
          id: `E-${b.supplierId}-${b.batchId}`,
          source: b.supplierId,
          target: b.batchId,
          relation: 'SUPPLIED_BATCH',
        });
      }
      edges.push({
        id: `E-${b.batchId}-${b.receivingRestaurantId}`,
        source: b.batchId,
        target: b.receivingRestaurantId,
        relation: 'DELIVERED_TO',
        critical: hasRecall || hasAnomaly,
      });
    }

    // Distinct Sensor Devices
    const sensorMap = new Map<string, { batchId: string; temp: number; anomaly: boolean; recordedAt: string }>();
    for (const s of db.sensor_events) {
      const existing = sensorMap.get(s.sensorId);
      if (!existing || s.isAnomaly || Date.parse(s.recordedAt) > Date.parse(existing.recordedAt)) {
        sensorMap.set(s.sensorId, {
          batchId: s.batchId,
          temp: s.temperature,
          anomaly: existing?.anomaly || s.isAnomaly,
          recordedAt: s.recordedAt,
        });
      }
    }
    for (const [sensorId, info] of sensorMap.entries()) {
      nodes.push({
        id: sensorId,
        type: 'SENSOR',
        label: sensorId,
        sublabel: `${info.temp}°C (SIMULATED)`,
        status: info.anomaly ? 'CRITICAL' : 'OK',
        evidenceClass: 'E_SENSOR_GENERATED',
        metadata: { latestTempC: info.temp, anomalyDetected: info.anomaly, dataSource: 'SIMULATED' },
      });
      if (nodes.some((n) => n.id === info.batchId)) {
        edges.push({
          id: `E-${sensorId}-${info.batchId}`,
          source: sensorId,
          target: info.batchId,
          relation: info.anomaly ? 'TEMP_BREACH_ALERT' : 'MONITORS_COLD_CHAIN',
          critical: info.anomaly,
        });
      }
    }

    // Recalls
    for (const rc of db.food_recalls) {
      nodes.push({
        id: rc.recallCode,
        type: 'RECALL',
        label: rc.recallCode,
        sublabel: `${rc.severity} · ${rc.status}`,
        status: rc.status === 'CLOSED' ? 'INFO' : 'CRITICAL',
        evidenceClass: 'C_OFFICIAL_DOCUMENT_DERIVED',
        metadata: {
          reason: rc.reason,
          affectedRestaurants: rc.affectedRestaurantNames.join(', '),
          status: rc.status,
        },
      });
      for (const bid of rc.affectedBatchIds) {
        if (nodes.some((n) => n.id === bid)) {
          edges.push({
            id: `E-${rc.recallCode}-${bid}`,
            source: rc.recallCode,
            target: bid,
            relation: 'RECALLS_BATCH',
            critical: true,
          });
        }
      }
      for (const rid of rc.affectedRestaurantIds) {
        if (nodes.some((n) => n.id === rid)) {
          edges.push({
            id: `E-${rc.recallCode}-${rid}`,
            source: rc.recallCode,
            target: rid,
            relation: 'ALERTS_PREMISES',
            critical: true,
          });
        }
      }
    }

    res.json({
      nodes,
      edges,
      summary: {
        suppliers: nodes.filter((n) => n.type === 'SUPPLIER').length,
        batches: nodes.filter((n) => n.type === 'BATCH').length,
        restaurants: nodes.filter((n) => n.type === 'RESTAURANT').length,
        credentials: nodes.filter((n) => n.type === 'CREDENTIAL').length,
        issuers: nodes.filter((n) => n.type === 'ISSUER').length,
        sensors: nodes.filter((n) => n.type === 'SENSOR').length,
        recalls: nodes.filter((n) => n.type === 'RECALL').length,
      },
    });
  });

  // ===================== 5. ONE-TO-MANY FOOD RECALL ENGINE + EARLY WARNING =====================
  app.get('/api/recalls', (req: Request, res: Response) => {
    const db = getDb();

    // Early-Warning Pattern Detector (groups complaints & anomalies by shared batch/restaurant without declaring outbreak)
    const patternMap = new Map<
      string,
      { key: string; entityType: string; batchId?: string; restaurantName: string; signals: string[] }
    >();

    for (const c of db.complaints) {
      const rest = db.restaurants.find((r) => r.id === c.restaurantId);
      const key = c.batchId || c.restaurantId;
      const existing = patternMap.get(key) || {
        key,
        entityType: c.batchId ? 'Food Batch' : 'Restaurant Premises',
        batchId: c.batchId || undefined,
        restaurantName: rest?.name || c.restaurantId,
        signals: [],
      };
      existing.signals.push(`Consumer Report (${c.aiUrgency || 'MEDIUM'}): ${c.category}`);
      patternMap.set(key, existing);
    }

    for (const s of db.sensor_events.filter((ev) => ev.isAnomaly)) {
      const batch = db.food_batches.find((b) => b.batchId === s.batchId);
      const key = s.batchId;
      const existing = patternMap.get(key) || {
        key,
        entityType: 'Food Batch',
        batchId: s.batchId,
        restaurantName: batch?.receivingRestaurantName || 'Linked Premises',
        signals: [],
      };
      existing.signals.push(`Simulated Sensor Excursion (${s.sensorId}): ${s.temperature}°C`);
      patternMap.set(key, existing);
    }

    const earlyWarningClusters = Array.from(patternMap.values())
      .filter((p) => p.signals.length >= 2)
      .map((p) => ({
        ...p,
        signalCount: p.signals.length,
        status: 'HUMAN_INVESTIGATION_RECOMMENDED',
        disclaimer: 'Pattern flagged for human food-safety investigator review. Never automatically declares an outbreak.',
      }));

    res.json({
      recalls: db.food_recalls,
      earlyWarningClusters,
      batches: db.food_batches.map((b) => ({
        batchId: b.batchId,
        productName: b.productName,
        supplierId: b.supplierId,
        supplierName: b.supplierName,
        receivingRestaurantId: b.receivingRestaurantId,
        receivingRestaurantName: b.receivingRestaurantName,
        foodCategory: b.foodCategory,
      })),
    });
  });

  app.post(
    '/api/recalls',
    requireRoles(['INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER']),
    aiLimiter,
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const rootBatchId = sanitizeText(req.body?.rootBatchId, 60);
      const reason = sanitizeText(req.body?.reason, 500);
      const severityRaw = sanitizeText(req.body?.severity, 30);
      const severity: FoodRecallRecord['severity'] =
        severityRaw === 'CLASS_I_HIGH' || severityRaw === 'CLASS_II_MODERATE'
          ? severityRaw
          : 'PRECAUTIONARY';

      const rootBatch = db.food_batches.find((b) => b.batchId === rootBatchId);
      if (!rootBatch) {
        res.status(404).json({ error: `Batch ${rootBatchId} not found.` });
        return;
      }
      if (reason.length < 10) {
        res.status(400).json({ error: 'Recall reason must be at least 10 characters.' });
        return;
      }

      // One-to-many traversal: find all batches from same supplier & category + all restaurants referencing this batch in menu or deliveries
      const relatedBatches = db.food_batches.filter(
        (b) => b.batchId === rootBatch.batchId || (b.supplierId === rootBatch.supplierId && b.foodCategory === rootBatch.foodCategory)
      );
      const affectedBatchIds = Array.from(new Set(relatedBatches.map((b) => b.batchId)));

      const affectedRestIdSet = new Set<string>(relatedBatches.map((b) => b.receivingRestaurantId));
      for (const m of db.allergen_menu_items) {
        if (m.linkedBatchIds.some((bid) => affectedBatchIds.includes(bid))) {
          affectedRestIdSet.add(m.restaurantId);
        }
      }
      const affectedRestaurantIds = Array.from(affectedRestIdSet);
      const affectedRestaurantNames = affectedRestaurantIds.map(
        (rid) => db.restaurants.find((r) => r.id === rid)?.name || rid
      );

      const now = new Date().toISOString();
      const recall: FoodRecallRecord = {
        id: generateId('RCL'),
        recallCode: `RCL-2026-${Math.floor(100 + Math.random() * 900)}`,
        rootBatchId: rootBatch.batchId,
        supplierId: rootBatch.supplierId,
        supplierName: rootBatch.supplierName,
        productName: rootBatch.productName,
        reason,
        severity,
        affectedBatchIds,
        affectedRestaurantIds,
        affectedRestaurantNames,
        status: 'ACTIVE',
        correctiveActions: [],
        initiatedBy: `${req.authUser!.fullName} (${req.authUser!.role})`,
        createdAt: now,
        updatedAt: now,
      };

      const anomaliesCount = db.sensor_events.filter(
        (s) => affectedBatchIds.includes(s.batchId) && s.isAnomaly
      ).length;
      const eventCount = db.batch_events.filter((e) => affectedBatchIds.includes(e.batchId)).length;
      recall.aiInvestigatorSummary = await generateRecallInvestigatorBrief({
        recall,
        sensorAnomaliesCount: anomaliesCount,
        batchEventCount: eventCount,
      });

      db.food_recalls.unshift(recall);

      // Automatically create immediate corrective action tasks for every affected restaurant
      for (const rid of affectedRestaurantIds) {
        db.staff_tasks.unshift({
          id: generateId('TSK'),
          restaurantId: rid,
          title: `RECALL ACTION (${recall.recallCode}): Quarantine & verify batch ${rootBatch.batchId}`,
          category: 'CORRECTIVE_ACTION',
          fboProfileType: 'RESTAURANT',
          scheduleRef: 'FSSAI Food Recall Procedure Regulations',
          assignedToName: 'Kitchen Manager',
          assignedRole: 'Kitchen Manager',
          priority: 'IMMEDIATE',
          status: 'PENDING',
          dueAt: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
          escalatedTo: 'Food Safety Supervisor',
          sourceRule: `RECALL_${recall.recallCode}`,
          completedAt: null,
          createdAt: now,
        });
      }

      saveDb();
      appendAuditLog({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'FOOD_RECALL_INITIATED',
        targetType: 'FOOD_BATCH',
        targetId: rootBatch.batchId,
        details: {
          recallCode: recall.recallCode,
          affectedBatchIds,
          affectedRestaurantIds,
          severity,
        },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ recall });
    }
  );

  app.post(
    '/api/recalls/:id/action',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const recall = db.food_recalls.find((r) => r.id === req.params.id || r.recallCode === req.params.id);
      if (!recall) {
        res.status(404).json({ error: 'Recall record not found.' });
        return;
      }
      const actionText = sanitizeText(req.body?.action, 400);
      const newStatus = sanitizeText(req.body?.status, 30);
      if (actionText.length < 5) {
        res.status(400).json({ error: 'Corrective action description must be at least 5 characters.' });
        return;
      }

      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.body?.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot log recall actions on behalf of another restaurant.' });
        return;
      }

      recall.correctiveActions.push({
        id: generateId('RCA'),
        restaurantId: resolved.restaurantId,
        action: actionText,
        loggedBy: `${req.authUser!.fullName} (${req.authUser!.role})`,
        loggedAt: new Date().toISOString(),
      });
      if (newStatus === 'CONTAINED' || newStatus === 'CLOSED' || newStatus === 'INVESTIGATING') {
        if (req.authUser!.role !== 'RESTAURANT') {
          recall.status = newStatus;
        }
      }
      recall.updatedAt = new Date().toISOString();
      saveDb();

      appendAuditLog({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'RECALL_CORRECTIVE_ACTION_LOGGED',
        targetType: 'RECALL',
        targetId: recall.recallCode,
        details: { action: actionText, status: recall.status },
        ipAddress: getClientIp(req),
      });

      res.json({ recall });
    }
  );

  // GS1 EPCIS 2.0-inspired CTE/KDE interoperable JSON export
  app.get('/api/recalls/:id/epcis', (req: Request, res: Response) => {
    const db = getDb();
    const recall = db.food_recalls.find((r) => r.id === req.params.id || r.recallCode === req.params.id);
    if (!recall) {
      res.status(404).json({ error: 'Recall not found.' });
      return;
    }
    const events = db.batch_events.filter((e) => recall.affectedBatchIds.includes(e.batchId));
    const sensors = db.sensor_events.filter((s) => recall.affectedBatchIds.includes(s.batchId));

    res.json({
      '@context': ['https://ref.gs1.org/standards/epcis/2.0.0/epcis-context.jsonld'],
      type: 'EPCISDocument',
      schemaVersion: '2.0',
      creationDate: new Date().toISOString(),
      formatNote: 'GS1 EPCIS 2.0 / CTE-KDE inspired demonstration export (Demo Adapter).',
      recallSummary: {
        recallCode: recall.recallCode,
        severity: recall.severity,
        rootBatchId: recall.rootBatchId,
        affectedRestaurants: recall.affectedRestaurantNames,
      },
      epcisBody: {
        eventList: events.map((ev) => ({
          type: 'ObjectEvent',
          eventID: ev.id,
          eventTime: ev.timestamp,
          bizStep: ev.eventType.toLowerCase(),
          readPoint: { id: ev.location },
          quantityList: [{ epcClass: `urn:bharat-foodsafe:batch:${ev.batchId}` }],
          integrityHashSha256: ev.currentHash,
          previousHashSha256: ev.previousHash,
          note: ev.notes,
        })),
        sensorElementList: sensors.map((s) => ({
          sensorMetadata: { deviceID: s.sensorId, time: s.recordedAt, dataSource: 'SIMULATED' },
          sensorReport: [{ type: 'Temperature', value: s.temperature, uom: 'CEL', anomaly: s.isAnomaly }],
        })),
      },
    });
  });

  // ===================== 6. END-TO-END FOOD TRUST INCIDENT SIMULATOR (JUDGE DEMO) =====================
  app.post(
    '/api/incident-simulator/run',
    requireRoles(['ADMIN', 'INSPECTOR', 'ISSUER', 'RESTAURANT', 'SUPPLIER']),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const restaurant = db.restaurants[0];
      const batch = db.food_batches.find((b) => b.batchId === 'BATCH-2026-DAIRY-01') || db.food_batches[0];
      if (!restaurant || !batch) {
        res.status(400).json({ error: 'Demo restaurant or batch missing.' });
        return;
      }

      const now = new Date().toISOString();
      const simulatedTemp = 11.4;
      const steps: Array<{ step: number; stage: string; status: string; detail: string; refId: string }> = [];

      // Step 1: Chiller failure in Kitchen Digital Twin + Sensor reading
      const chillerZone = db.kitchen_zones.find((z) => z.restaurantId === restaurant.id && z.zoneType === 'REFRIGERATOR');
      if (chillerZone) {
        chillerZone.temperatureC = simulatedTemp;
        chillerZone.doorOpenMinutes = 28;
        chillerZone.status = 'CRITICAL';
        chillerZone.updatedAt = now;
      }
      const sensorEv = {
        id: generateId('SENS-EV'),
        sensorId: chillerZone?.sensorId || 'SENS-CHN-CHILLER-01',
        batchId: batch.batchId,
        productName: batch.productName,
        foodCategory: batch.foodCategory,
        temperature: simulatedTemp,
        unit: 'C' as const,
        thresholdMin: batch.minTempC,
        thresholdMax: batch.maxTempC,
        isAnomaly: true,
        dataSource: 'SIMULATED' as const,
        sensorHealth: 'DEGRADED' as const,
        recordedAt: now,
      };
      db.sensor_events.push(sensorEv);
      steps.push({
        step: 1,
        stage: 'Kitchen Chiller Failure (SIMULATED)',
        status: 'TRIGGERED',
        detail: `${sensorEv.sensorId} spiked to ${simulatedTemp}°C (limit ${batch.maxTempC}°C) in ${chillerZone?.zoneName || 'Refrigerator 1'}.`,
        refId: sensorEv.id,
      });

      // Step 2: Hash-chained Batch TEMPERATURE_ALERT event
      const batchEvents = db.batch_events.filter((e) => e.batchId === batch.batchId);
      const prevHash = batchEvents[batchEvents.length - 1]?.currentHash || 'GENESIS_BATCH_HASH';
      const alertNotes = `SIMULATED Incident Cascade: Chiller failure at ${simulatedTemp}°C exceeded ${batch.maxTempC}°C dairy threshold.`;
      const currentHash = computeBatchEventHash({
        batchId: batch.batchId,
        eventType: 'TEMPERATURE_ALERT',
        actorId: req.authUser!.id,
        location: `${restaurant.name} — Chiller 1`,
        notes: alertNotes,
        timestamp: now,
        previousHash: prevHash,
      });
      const newBatchEv: BatchEvent = {
        id: generateId('BEV'),
        batchId: batch.batchId,
        eventType: 'TEMPERATURE_ALERT',
        actorId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        location: `${restaurant.name} — Chiller 1`,
        notes: alertNotes,
        timestamp: now,
        previousHash: prevHash,
        currentHash,
        chainType: 'LOCAL_SHA256_HASH_CHAIN',
      };
      db.batch_events.push(newBatchEv);
      batch.batchStatus = 'TEMPERATURE_ALERT';
      steps.push({
        step: 2,
        stage: 'Hash-Chained Batch Excursion Logged',
        status: 'HASH_LINKED',
        detail: `Appended TEMPERATURE_ALERT to ${batch.batchId} (SHA-256: ${currentHash.slice(0, 14)}…).`,
        refId: newBatchEv.id,
      });

      // Step 3: Restaurant receives automatic escalated corrective task
      const task: StaffTask = {
        id: generateId('TSK'),
        restaurantId: restaurant.id,
        title: `URGENT SIMULATED INCIDENT: Quarantine ${batch.productName} (${batch.batchId}) after ${simulatedTemp}°C spike`,
        category: 'CORRECTIVE_ACTION',
        fboProfileType: 'RESTAURANT',
        scheduleRef: 'Schedule 4 Part V §4(c)',
        assignedToName: 'Ramesh Nair',
        assignedRole: 'Kitchen Manager',
        priority: 'IMMEDIATE',
        status: 'OVERDUE',
        dueAt: now,
        escalatedTo: 'Food Safety Supervisor (Meera Sundaram)',
        sourceRule: 'INCIDENT_SIMULATOR_CASCADE',
        completedAt: null,
        createdAt: now,
      };
      db.staff_tasks.unshift(task);
      steps.push({
        step: 3,
        stage: 'Restaurant Preventive Alert & Escalated Task',
        status: 'ASSIGNED',
        detail: `Auto-assigned IMMEDIATE task to Kitchen Manager and escalated to Food Safety Supervisor.`,
        refId: task.id,
      });

      // Step 4: Supplier & Affected Restaurants Traced in Recall
      const affectedRestIds = Array.from(
        new Set([
          restaurant.id,
          ...db.allergen_menu_items.filter((m) => m.linkedBatchIds.includes(batch.batchId)).map((m) => m.restaurantId),
        ])
      );
      const affectedNames = affectedRestIds.map((rid) => db.restaurants.find((r) => r.id === rid)?.name || rid);
      const recall: FoodRecallRecord = {
        id: generateId('RCL'),
        recallCode: `RCL-SIM-${Math.floor(100 + Math.random() * 900)}`,
        rootBatchId: batch.batchId,
        supplierId: batch.supplierId,
        supplierName: batch.supplierName,
        productName: batch.productName,
        reason: `SIMULATED INCIDENT DEMO: Chiller failure (${simulatedTemp}°C) triggered precautionary recall trace.`,
        severity: 'CLASS_II_MODERATE',
        affectedBatchIds: [batch.batchId],
        affectedRestaurantIds: affectedRestIds,
        affectedRestaurantNames: affectedNames,
        status: 'ACTIVE',
        correctiveActions: [],
        aiInvestigatorSummary: `Simulated incident traced ${batch.supplierName} → ${batch.batchId} → ${affectedNames.join(' & ')}.`,
        initiatedBy: `${req.authUser!.fullName} (Incident Simulator)`,
        createdAt: now,
        updatedAt: now,
      };
      db.food_recalls.unshift(recall);
      steps.push({
        step: 4,
        stage: 'Supplier & Recipient Graph Recall Traced',
        status: 'RECALL_ACTIVE',
        detail: `Traced ${batch.supplierName} → ${batch.batchId} → ${affectedNames.length} restaurant(s): ${affectedNames.join(', ')}.`,
        refId: recall.recallCode,
      });

      // Step 5: Issuer signs an Ed25519 Incident Outcome Credential (DEMO)
      const inspectorIssuer = db.issuers.find(
        (i) => i.approvalStatus === 'APPROVED' && i.allowedCredentialTypes.includes('INSPECTION_OUTCOME')
      );
      let incidentCredId = 'N/A';
      if (inspectorIssuer) {
        const adapter = getActiveTrustAdapter();
        const issuedCredential = adapter.createCredential({
          issuer: inspectorIssuer,
          restaurantId: restaurant.id,
          restaurantTrustId: restaurant.trustId,
          restaurantName: restaurant.name,
          premisesRef: restaurant.premisesRef,
          credentialType: 'INSPECTION_OUTCOME',
          issueDate: now.slice(0, 10),
          expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
          claims: {
            summary: `SIMULATED Cold-Chain Incident Follow-Up Notice (${recall.recallCode}): Chiller 1 reached ${simulatedTemp}°C; stock quarantine verification required.`,
            inspectionOutcome: 'REINSPECTION_REQUIRED',
            inspectionDate: now.slice(0, 10),
            batchReference: batch.batchId,
          },
        });
        db.credentials.unshift(issuedCredential);
        db.credential_status.push({
          credentialId: issuedCredential.credentialId,
          currentStatus: 'ACTIVE',
          revokedAt: null,
          revokedBy: null,
          revocationReason: null,
          updatedAt: now,
        });
        incidentCredId = issuedCredential.credentialId;
      }
      steps.push({
        step: 5,
        stage: 'Issuer Signed Incident Outcome Credential (Ed25519)',
        status: 'SIGNED',
        detail: `Issued Ed25519 signed follow-up credential ${incidentCredId} bound to ${restaurant.premisesRef}.`,
        refId: incidentCredId,
      });

      // Step 6: Security Alert & Consumer Notice live
      appendSecurityAlert({
        riskCategory: 'HIGH',
        alertType: 'RATE_ANOMALY',
        detectedReason: `Simulated Food Trust Incident Cascade executed for ${batch.batchId} (${recall.recallCode}).`,
        relatedCredentialId: incidentCredId,
        relatedRestaurantId: restaurant.id,
        suggestedInvestigation: 'Review Consumer Trust Passport (/verify/BFS-001) and FoodTrust Graph to confirm live propagation.',
      });
      steps.push({
        step: 6,
        stage: 'Consumer Trust Passport & FoodTrust Graph Updated',
        status: 'LIVE',
        detail: `Consumer verification at /verify/${restaurant.trustId} now reflects the signed incident notice & recall alert.`,
        refId: `/verify/${restaurant.trustId}`,
      });

      saveDb();
      appendAuditLog({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'INCIDENT_SIMULATOR_EXECUTED',
        targetType: 'RESTAURANT',
        targetId: restaurant.trustId,
        details: { recallCode: recall.recallCode, incidentCredId, simulatedTemp },
        ipAddress: getClientIp(req),
      });

      res.json({
        success: true,
        isSimulated: true,
        recallCode: recall.recallCode,
        incidentCredentialId: incidentCredId,
        restaurantTrustId: restaurant.trustId,
        steps,
      });
    }
  );

  // ===================== 7. RESTAURANT OPERATIONS, PREDICTIVE COMPLIANCE, TRAINING & READINESS PACK =====================
  app.get(
    '/api/operations/:restaurantId',
    requireRoles(['RESTAURANT', 'ADMIN', 'INSPECTOR', 'ISSUER']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.params.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot view operations for another restaurant.' });
        return;
      }

      const restaurant = db.restaurants.find((r) => r.id === resolved.restaurantId);
      const tasks = db.staff_tasks.filter((t) => t.restaurantId === resolved.restaurantId);
      const creds = db.credentials.filter((c) => c.restaurantId === resolved.restaurantId);
      const batches = db.food_batches.filter((b) => b.receivingRestaurantId === resolved.restaurantId);
      const batchIds = new Set(batches.map((b) => b.batchId));
      const sensorAnomalies = db.sensor_events.filter((s) => batchIds.has(s.batchId) && s.isAnomaly);
      const trainingProgress = db.training_module_progress.filter((m) => m.restaurantId === resolved.restaurantId);
      const incompleteChecklist = db.hygiene_checklist_items.filter(
        (c) => c.restaurantId === resolved.restaurantId && !c.completed
      );

      // Deterministic Predictive Compliance Risk Signals
      const predictiveSignals: Array<{
        id: string;
        severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
        signal: string;
        evidence: string;
        evidenceClass: EvidenceClassification;
        preventiveAction: string;
      }> = [];

      const overdueTasks = tasks.filter((t) => t.status === 'OVERDUE');
      if (overdueTasks.length > 0) {
        predictiveSignals.push({
          id: 'PRED-OVERDUE',
          severity: 'HIGH',
          signal: `${overdueTasks.length} Overdue Compliance Task(s) Escalated`,
          evidence: overdueTasks.map((t) => `${t.id}: ${t.title}`).join(' | '),
          evidenceClass: 'D_RESTAURANT_SUBMITTED',
          preventiveAction: 'Review with assigned shift owner and close corrective task before audit.',
        });
      }
      if (sensorAnomalies.length > 0) {
        const latest = sensorAnomalies[sensorAnomalies.length - 1];
        predictiveSignals.push({
          id: 'PRED-COLDCHAIN',
          severity: 'CRITICAL',
          signal: `Recurring Cold-Chain Anomaly (${sensorAnomalies.length} excursion(s))`,
          evidence: `Latest: ${latest.sensorId} at ${latest.temperature}°C on ${latest.batchId} [SIMULATED].`,
          evidenceClass: 'E_SENSOR_GENERATED',
          preventiveAction: 'Inspect chiller compressor/gasket, verify batch temperature with probe, and log batch disposition.',
        });
      }
      const expiringSoon = creds.filter((c) => {
        const days = (Date.parse(c.expiryDate) - Date.now()) / (1000 * 60 * 60 * 24);
        return c.status === 'ACTIVE' && days > 0 && days <= 90;
      });
      if (expiringSoon.length > 0) {
        predictiveSignals.push({
          id: 'PRED-EXPIRY',
          severity: 'MEDIUM',
          signal: `${expiringSoon.length} Credential(s) Approaching Renewal Window`,
          evidence: expiringSoon.map((c) => `${c.credentialId} (${c.credentialType}, exp ${c.expiryDate})`).join(', '),
          evidenceClass: 'A_CRYPTO_VERIFIED_CREDENTIAL',
          preventiveAction: 'Submit renewal request to authorised issuer at least 30 days ahead of expiry.',
        });
      }
      if (incompleteChecklist.length >= 2) {
        predictiveSignals.push({
          id: 'PRED-CHECKLIST',
          severity: 'MEDIUM',
          signal: `${incompleteChecklist.length} Schedule 4 Daily Checks Pending`,
          evidence: incompleteChecklist.map((i) => i.category).join(', '),
          evidenceClass: 'D_RESTAURANT_SUBMITTED',
          preventiveAction: 'Complete pending sanitation & pest-control checks before shift handover.',
        });
      }

      res.json({
        restaurant,
        tasks,
        predictiveSignals,
        trainingProgress,
        evidenceLockerCount: db.evidence_locker.filter((e) => e.restaurantId === resolved.restaurantId).length,
      });
    }
  );

  app.post(
    '/api/operations/tasks',
    requireRoles(['RESTAURANT', 'ADMIN', 'INSPECTOR']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.body?.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot create tasks for another restaurant.' });
        return;
      }

      const title = sanitizeText(req.body?.title, 200);
      if (title.length < 4) {
        res.status(400).json({ error: 'Task title is required.' });
        return;
      }

      const task: StaffTask = {
        id: generateId('TSK'),
        restaurantId: resolved.restaurantId,
        title,
        category: (sanitizeText(req.body?.category, 30) as StaffTask['category']) || 'SANITATION',
        fboProfileType: (sanitizeText(req.body?.fboProfileType, 30) as StaffTask['fboProfileType']) || 'RESTAURANT',
        scheduleRef: sanitizeText(req.body?.scheduleRef, 80) || 'Schedule 4 Part V',
        assignedToName: sanitizeText(req.body?.assignedToName, 80) || 'Shift Staff',
        assignedRole:
          (sanitizeText(req.body?.assignedRole, 40) as StaffTask['assignedRole']) || 'Kitchen Manager',
        priority: (sanitizeText(req.body?.priority, 20) as StaffTask['priority']) || 'MEDIUM',
        status: 'PENDING',
        dueAt: sanitizeText(req.body?.dueAt, 40) || new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
        escalatedTo: null,
        sourceRule: 'MANUAL_MANAGER_ASSIGNMENT',
        completedAt: null,
        createdAt: new Date().toISOString(),
      };

      db.staff_tasks.unshift(task);
      saveDb();
      res.status(201).json({ task });
    }
  );

  app.patch(
    '/api/operations/tasks/:taskId',
    requireRoles(['RESTAURANT', 'ADMIN', 'INSPECTOR']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const task = db.staff_tasks.find((t) => t.id === req.params.taskId);
      if (!task) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      if (req.authUser!.role === 'RESTAURANT' && task.restaurantId !== req.authUser!.restaurantId) {
        res.status(403).json({ error: 'Cannot modify tasks belonging to another restaurant.' });
        return;
      }
      const status = sanitizeText(req.body?.status, 20) as StaffTask['status'];
      if (!['PENDING', 'IN_PROGRESS', 'COMPLETED', 'OVERDUE'].includes(status)) {
        res.status(400).json({ error: 'Invalid task status.' });
        return;
      }
      task.status = status;
      task.completedAt = status === 'COMPLETED' ? new Date().toISOString() : null;
      if (status === 'OVERDUE' && !task.escalatedTo) {
        task.escalatedTo = 'Food Safety Supervisor';
      }
      saveDb();
      res.json({ task });
    }
  );

  app.post(
    '/api/operations/generate-fbo-checklist',
    requireRoles(['RESTAURANT', 'ADMIN']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.body?.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot generate tasks for another restaurant.' });
        return;
      }
      const fboType = (sanitizeText(req.body?.fboProfileType, 30) as StaffTask['fboProfileType']) || 'RESTAURANT';

      const presets: Record<
        StaffTask['fboProfileType'],
        Array<{ title: string; category: StaffTask['category']; role: StaffTask['assignedRole']; ref: string }>
      > = {
        RESTAURANT: [
          { title: 'Verify all chiller probes read <= 4°C before morning prep', category: 'TEMPERATURE', role: 'Kitchen Manager', ref: 'Schedule 4 Part V §4(c)' },
          { title: 'Confirm separate colour-coded chopping boards for raw & cooked food', category: 'SANITATION', role: 'Food Safety Supervisor', ref: 'Schedule 4 Part V §5' },
        ],
        BAKERY: [
          { title: 'Verify cream & dairy fillings refrigerated below 4°C prior to piping', category: 'TEMPERATURE', role: 'Kitchen Manager', ref: 'Schedule 4 Part II (Bakery)' },
          { title: 'Sanitise proofing trays, dough mixers, and allergen nut-prep counters', category: 'SANITATION', role: 'Cleaning Staff', ref: 'Schedule 4 Part II' },
        ],
        CLOUD_KITCHEN: [
          { title: 'Verify tamper-evident delivery packaging & hot-holding >= 60°C at dispatch', category: 'TEMPERATURE', role: 'Kitchen Manager', ref: 'Schedule 4 Part V (Delivery FBO)' },
          { title: 'Audit multi-brand shared prep zones for cross-contact allergen labelling', category: 'STOCK_EXPIRY', role: 'Store Manager', ref: 'FSSAI Labelling & Display 2020' },
        ],
        DAIRY: [
          { title: 'Verify milk pasteurisation / chilling tank holding temperature 0°C–4°C', category: 'TEMPERATURE', role: 'Kitchen Manager', ref: 'Schedule 4 Part III (Milk & Dairy)' },
          { title: 'Run CIP sanitisation log for dairy vats and stainless transfer lines', category: 'SANITATION', role: 'Cleaning Staff', ref: 'Schedule 4 Part III' },
        ],
        STREET_FOOD: [
          { title: 'Check potable water container seal, soap availability & covered food display', category: 'SANITATION', role: 'Food Safety Supervisor', ref: 'Schedule 4 Part I (Petty FBO)' },
          { title: 'Verify cooking oil quality (TPC visual/odour check) and covered waste bin', category: 'STOCK_EXPIRY', role: 'Kitchen Manager', ref: 'Schedule 4 Part I & RUCO Guidance' },
        ],
        CATERING: [
          { title: 'Verify insulated transport boxes maintain hot food >= 60°C & cold <= 4°C', category: 'TEMPERATURE', role: 'Kitchen Manager', ref: 'Schedule 4 Part V (Catering)' },
          { title: 'Retain labelled 100g food control samples for bulk catering batches (72h)', category: 'STOCK_EXPIRY', role: 'Food Safety Supervisor', ref: 'Schedule 4 Part V' },
        ],
      };

      const now = new Date().toISOString();
      const created: StaffTask[] = (presets[fboType] || presets.RESTAURANT).map((p) => ({
        id: generateId('TSK'),
        restaurantId: resolved.restaurantId,
        title: p.title,
        category: p.category,
        fboProfileType: fboType,
        scheduleRef: p.ref,
        assignedToName: p.role,
        assignedRole: p.role,
        priority: 'HIGH',
        status: 'PENDING',
        dueAt: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
        escalatedTo: null,
        sourceRule: `FBO_PRESET_${fboType}`,
        completedAt: null,
        createdAt: now,
      }));

      db.staff_tasks.unshift(...created);
      saveDb();
      res.status(201).json({ tasks: created, fboProfileType: fboType });
    }
  );

  app.post(
    '/api/operations/training-quiz',
    requireRoles(['RESTAURANT', 'ADMIN', 'INSPECTOR']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.body?.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot record training progress for another restaurant.' });
        return;
      }

      const moduleId = sanitizeText(req.body?.moduleId, 40) || 'MOD-HANDWASH';
      const moduleTitle = sanitizeText(req.body?.moduleTitle, 120) || 'Kitchen Hygiene Microlearning';
      const targetRole = sanitizeText(req.body?.targetRole, 60) || 'Food Handler';
      const traineeName = sanitizeText(req.body?.traineeName, 80) || req.authUser!.fullName;
      const scorePct = Math.min(100, Math.max(0, Number(req.body?.scorePct) || 0));

      const entry = {
        id: generateId('TRN-MOD'),
        restaurantId: resolved.restaurantId,
        moduleId,
        moduleTitle,
        targetRole,
        completedBy: traineeName,
        scorePct,
        passed: scorePct >= 80,
        completedAt: new Date().toISOString(),
      };
      db.training_module_progress.unshift(entry);
      saveDb();

      res.status(201).json({
        entry,
        notice:
          'Recorded as internal Food Handler Training Academy completion. This is NOT an official FSSAI FoSTaC certificate.',
      });
    }
  );

  app.get(
    '/api/operations/:restaurantId/readiness-pack',
    requireRoles(['RESTAURANT', 'ADMIN', 'INSPECTOR', 'ISSUER']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.params.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot export readiness pack for another restaurant.' });
        return;
      }

      const restaurant = db.restaurants.find((r) => r.id === resolved.restaurantId);
      const credentials = db.credentials.filter((c) => c.restaurantId === resolved.restaurantId);
      const checklist = db.hygiene_checklist_items.filter((c) => c.restaurantId === resolved.restaurantId);
      const tasks = db.staff_tasks.filter((t) => t.restaurantId === resolved.restaurantId);
      const training = db.training_records.filter((t) => t.restaurantId === resolved.restaurantId);
      const evidence = db.evidence_locker.filter((e) => e.restaurantId === resolved.restaurantId);

      res.json({
        generatedAt: new Date().toISOString(),
        disclaimer:
          'Internal Inspection Readiness Pack compiled from Bharat FoodSafe workspace records. This pack is NOT an official FSSAI inspection clearance.',
        restaurant,
        verifiedCredentials: credentials.map((c) => ({
          credentialId: c.credentialId,
          type: c.credentialType,
          issuerName: c.issuerName,
          status: c.status,
          expiryDate: c.expiryDate,
          payloadHash: c.payloadHash,
        })),
        checklistCompletion: {
          completed: checklist.filter((i) => i.completed).length,
          total: checklist.length,
          items: checklist,
        },
        staffTasks: tasks,
        trainingRecords: training,
        evidenceLockerHashes: evidence.map((e) => ({
          id: e.id,
          title: e.title,
          category: e.documentCategory,
          sha256Hash: e.sha256Hash,
          uploadedAt: e.uploadedAt,
        })),
      });
    }
  );

  // ===================== 8. TAMPER-EVIDENT EVIDENCE LOCKER =====================
  app.get(
    '/api/evidence-locker',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const user = req.authUser!;
      let items = db.evidence_locker;
      if (user.role === 'RESTAURANT') {
        items = items.filter((e) => e.restaurantId === user.restaurantId);
      } else if (req.query.restaurantId) {
        const rid = sanitizeText(req.query.restaurantId, 40);
        items = items.filter((e) => e.restaurantId === rid);
      }
      res.json({ items });
    }
  );

  app.post(
    '/api/evidence-locker',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER']),
    upload.single('file'),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const user = req.authUser!;
      const resolved = resolveRestaurantForUser(user, sanitizeText(req.body?.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot upload evidence to another restaurant’s locker.' });
        return;
      }

      const title = sanitizeText(req.body?.title, 150);
      if (title.length < 3) {
        res.status(400).json({ error: 'Evidence title is required (min 3 characters).' });
        return;
      }

      const file = req.file;
      const contentBuffer = file
        ? file.buffer
        : Buffer.from(sanitizeText(req.body?.notes, 2000) || title, 'utf8');
      const sha256Hash = crypto.createHash('sha256').update(contentBuffer).digest('hex');

      const docCategory = (sanitizeText(req.body?.documentCategory, 40) ||
        'CLEANING_RECORD') as EvidenceLockerItem['documentCategory'];

      const evidenceClass: EvidenceClassification =
        user.role === 'ISSUER' || user.role === 'INSPECTOR'
          ? 'C_OFFICIAL_DOCUMENT_DERIVED'
          : 'D_RESTAURANT_SUBMITTED';

      const item: EvidenceLockerItem = {
        id: generateId('EVL'),
        restaurantId: resolved.restaurantId,
        title,
        documentCategory: docCategory,
        evidenceClass,
        fileName: file?.originalname || `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
        mimeType: file?.mimetype || 'text/plain',
        fileSizeBytes: contentBuffer.length,
        sha256Hash,
        uploadedBy: user.fullName,
        uploadedByRole: user.role,
        relatedEntityId: sanitizeText(req.body?.relatedEntityId, 60) || resolved.restaurantId,
        retentionPolicy: sanitizeText(req.body?.retentionPolicy, 80) || '3 years (Schedule 4 Compliance)',
        verificationStatus: 'HASH_VERIFIED',
        notes: sanitizeText(req.body?.notes, 500),
        uploadedAt: new Date().toISOString(),
      };

      db.evidence_locker.unshift(item);
      saveDb();
      appendAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: 'EVIDENCE_LOCKER_UPLOADED',
        targetType: 'EVIDENCE',
        targetId: item.id,
        details: { title: item.title, sha256Hash: item.sha256Hash, fileName: item.fileName },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ item });
    }
  );

  app.post(
    '/api/evidence-locker/:id/verify-hash',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER']),
    upload.single('file'),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const item = db.evidence_locker.find((e) => e.id === req.params.id);
      if (!item) {
        res.status(404).json({ error: 'Evidence item not found.' });
        return;
      }
      if (req.authUser!.role === 'RESTAURANT' && item.restaurantId !== req.authUser!.restaurantId) {
        res.status(403).json({ error: 'Cannot verify evidence belonging to another restaurant.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Please upload the file to re-compute and compare its SHA-256 hash.' });
        return;
      }
      const computedHash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
      const matched = computedHash === item.sha256Hash;
      res.json({
        matched,
        storedHash: item.sha256Hash,
        computedHash,
        message: matched
          ? 'Exact SHA-256 match confirmed: file is byte-for-byte identical to the original submission.'
          : 'SHA-256 mismatch: uploaded file differs from the originally hashed evidence record.',
      });
    }
  );

  // ===================== 9. SMART KITCHEN DIGITAL TWIN (SIMULATION) =====================
  app.get(
    '/api/digital-twin/:restaurantId',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.params.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot access Digital Twin for another restaurant.' });
        return;
      }

      const zones = db.kitchen_zones.filter((z) => z.restaurantId === resolved.restaurantId);
      const restaurant = db.restaurants.find((r) => r.id === resolved.restaurantId);
      res.json({
        restaurant,
        zones,
        simulationDisclaimer:
          'SIMULATION MODE: Digital Kitchen Twin models equipment thresholds and batch exposure history for operational readiness assessment. It is NOT a validated microbiological pathogen-growth model.',
      });
    }
  );

  app.post(
    '/api/digital-twin/:zoneId/simulate-failure',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ADMIN']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const zone = db.kitchen_zones.find((z) => z.id === req.params.zoneId);
      if (!zone) {
        res.status(404).json({ error: 'Kitchen zone not found.' });
        return;
      }
      if (req.authUser!.role === 'RESTAURANT' && zone.restaurantId !== req.authUser!.restaurantId) {
        res.status(403).json({ error: 'Cannot simulate failure on another restaurant’s kitchen zone.' });
        return;
      }

      const newTemp =
        zone.zoneType === 'FREEZER' ? -6.5 : zone.zoneType === 'REFRIGERATOR' ? 10.8 : 31.0;
      zone.temperatureC = newTemp;
      zone.doorOpenMinutes = (zone.doorOpenMinutes || 0) + 18;
      zone.status = 'CRITICAL';
      zone.pendingTaskCount += 1;
      zone.updatedAt = new Date().toISOString();

      // Auto-create corrective action task
      const task: StaffTask = {
        id: generateId('TSK'),
        restaurantId: zone.restaurantId,
        title: `SIMULATED DIGITAL TWIN ALERT: ${zone.zoneName} reached ${newTemp}°C (check batches: ${zone.linkedBatchIds.join(', ') || 'None'})`,
        category: 'CORRECTIVE_ACTION',
        fboProfileType: 'RESTAURANT',
        scheduleRef: 'Schedule 4 Part V §4(c)',
        assignedToName: zone.assignedStaff,
        assignedRole: 'Kitchen Manager',
        priority: 'IMMEDIATE',
        status: 'PENDING',
        dueAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
        escalatedTo: 'Food Safety Supervisor',
        sourceRule: 'DIGITAL_TWIN_FAILURE_SIM',
        completedAt: null,
        createdAt: zone.updatedAt,
      };
      db.staff_tasks.unshift(task);
      saveDb();

      res.json({
        zone,
        generatedTask: task,
        impactedBatches: zone.linkedBatchIds,
        simulationNote:
          'Simulated temperature excursion propagated to linked batches and created an immediate corrective-action task.',
      });
    }
  );

  app.post(
    '/api/digital-twin/:zoneId/reset',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ADMIN']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const zone = db.kitchen_zones.find((z) => z.id === req.params.zoneId);
      if (!zone) {
        res.status(404).json({ error: 'Kitchen zone not found.' });
        return;
      }
      if (req.authUser!.role === 'RESTAURANT' && zone.restaurantId !== req.authUser!.restaurantId) {
        res.status(403).json({ error: 'Cannot reset another restaurant’s kitchen zone.' });
        return;
      }
      zone.temperatureC =
        zone.zoneType === 'FREEZER' ? -19.5 : zone.zoneType === 'REFRIGERATOR' ? 2.8 : 22.0;
      zone.doorOpenMinutes = 0;
      zone.status = 'NOMINAL';
      zone.updatedAt = new Date().toISOString();
      saveDb();
      res.json({ zone });
    }
  );

  // ===================== 10. ADVANCED AI HUB (7-DOC OCR, VISION PROTOTYPE, SOP, SAFETY MEMORY, NL ANALYTICS) =====================
  app.post(
    '/api/ai/document-extract',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER']),
    aiLimiter,
    upload.single('file'),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a PDF, PNG, JPEG, or WebP document.' });
        return;
      }
      const allowedDocTypes: DocumentIntelligenceType[] = [
        'INSPECTION_REPORT',
        'FOOD_LICENCE',
        'FOOD_HANDLER_CERT',
        'SUPPLIER_DOC',
        'CALIBRATION_CERT',
        'FOOD_INVOICE_OCR',
        'FOOD_LABEL_OCR',
      ];
      const rawType = sanitizeText(req.body?.documentType, 40) as DocumentIntelligenceType;
      const documentType = allowedDocTypes.includes(rawType) ? rawType : 'INSPECTION_REPORT';
      const langRaw = sanitizeText(req.body?.language, 8) as SupportedLanguage;
      const language = VALID_LANGUAGES.includes(langRaw) ? langRaw : 'en';

      try {
        const result = await extractFoodSafetyDocument({
          fileBuffer: req.file.buffer,
          mimeType: req.file.mimetype,
          fileName: req.file.originalname,
          documentType,
          language,
        });
        appendAuditLog({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'AI_DOCUMENT_INTELLIGENCE_EXTRACTED',
          targetType: 'DOCUMENT',
          targetId: result.file_sha256.slice(0, 16),
          details: { documentType, fileName: req.file.originalname, sha256: result.file_sha256 },
          ipAddress: getClientIp(req),
        });
        res.json(result);
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Document extraction failed.' });
      }
    }
  );

  app.post(
    '/api/ai/vision-observe',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN']),
    aiLimiter,
    upload.single('file'),
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload or capture a PNG, JPEG, or WebP image.' });
        return;
      }
      if (!req.file.mimetype.startsWith('image/')) {
        res.status(400).json({ error: 'Computer vision observation requires an image file (PNG, JPEG, or WebP).' });
        return;
      }
      const focusModes = [
        'GENERAL_KITCHEN',
        'PPE_HAIRNET',
        'HANDWASHING',
        'PACKAGING_DAMAGE',
        'STORAGE_PEST',
      ] as const;
      const rawFocus = sanitizeText(req.body?.focusMode, 40) as (typeof focusModes)[number];
      const focusMode = focusModes.includes(rawFocus) ? rawFocus : 'GENERAL_KITCHEN';
      const langRaw = sanitizeText(req.body?.language, 8) as SupportedLanguage;
      const language = VALID_LANGUAGES.includes(langRaw) ? langRaw : 'en';

      try {
        const result = await analyzeKitchenVisionImage({
          fileBuffer: req.file.buffer,
          mimeType: req.file.mimetype,
          fileName: req.file.originalname,
          focusMode,
          language,
        });
        appendAuditLog({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'AI_VISION_OBSERVATION_PROTOTYPE',
          targetType: 'IMAGE',
          targetId: result.file_sha256.slice(0, 16),
          details: { focusMode, detections: result.detections.length },
          ipAddress: getClientIp(req),
        });
        res.json(result);
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Vision observation failed.' });
      }
    }
  );

  app.post(
    '/api/ai/sop-generator',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ADMIN']),
    aiLimiter,
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.body?.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot generate SOP for another restaurant.' });
        return;
      }
      const restaurant = db.restaurants.find((r) => r.id === resolved.restaurantId);
      const allowedTopics = [
        'CLEANING',
        'REFRIGERATION',
        'RAW_STORAGE',
        'WASTE_DISPOSAL',
        'PEST_CONTROL',
        'EMPLOYEE_HYGIENE',
      ] as const;
      const rawTopic = sanitizeText(req.body?.topic, 30) as (typeof allowedTopics)[number];
      const topic = allowedTopics.includes(rawTopic) ? rawTopic : 'REFRIGERATION';
      const fboType = sanitizeText(req.body?.fboType, 40) || restaurant?.category || 'Restaurant';
      const langRaw = sanitizeText(req.body?.language, 8) as SupportedLanguage;
      const language = VALID_LANGUAGES.includes(langRaw) ? langRaw : 'en';

      try {
        const sop = await generateDraftSop({
          topic,
          fboType,
          restaurantName: restaurant?.name || 'Sample Kitchen',
          language,
        });
        res.json(sop);
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'SOP generation failed.' });
      }
    }
  );

  app.post(
    '/api/ai/safety-memory',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN']),
    aiLimiter,
    async (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.body?.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot query safety memory for another restaurant.' });
        return;
      }
      const question = sanitizeText(req.body?.question, 400);
      if (question.length < 5) {
        res.status(400).json({ error: 'Please ask a question about this restaurant’s safety records.' });
        return;
      }
      const langRaw = sanitizeText(req.body?.language, 8) as SupportedLanguage;
      const language = VALID_LANGUAGES.includes(langRaw) ? langRaw : 'en';

      const restaurant = db.restaurants.find((r) => r.id === resolved.restaurantId);
      const batches = db.food_batches.filter((b) => b.receivingRestaurantId === resolved.restaurantId);
      const batchIds = new Set(batches.map((b) => b.batchId));

      try {
        const result = await queryRestaurantSafetyMemory({
          question,
          restaurantName: restaurant?.name || 'Sample Kitchen',
          inspections: db.inspections.filter((i) => i.restaurantId === resolved.restaurantId),
          sensorEvents: db.sensor_events.filter((s) => batchIds.has(s.batchId)),
          tasks: db.staff_tasks.filter((t) => t.restaurantId === resolved.restaurantId),
          credentials: db.credentials.filter((c) => c.restaurantId === resolved.restaurantId),
          recalls: db.food_recalls.filter((rc) => rc.affectedRestaurantIds.includes(resolved.restaurantId)),
          language,
        });
        res.json(result);
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Safety Memory query failed.' });
      }
    }
  );

  // Safe Natural-Language Analytics (strictly typed filter execution — zero SQL/eval)
  app.post(
    '/api/ai/nl-analytics',
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN']),
    (req: Request & { authUser?: UserInternal }, res: Response) => {
      const db = getDb();
      const resolved = resolveRestaurantForUser(req.authUser, sanitizeText(req.body?.restaurantId, 40));
      if (resolved.forbidden) {
        res.status(403).json({ error: 'Cannot query analytics for another restaurant.' });
        return;
      }
      const q = sanitizeText(req.body?.query, 300).toLowerCase();
      if (!q) {
        res.status(400).json({ error: 'Query text is required.' });
        return;
      }

      const batches = db.food_batches.filter((b) => b.receivingRestaurantId === resolved.restaurantId);
      const batchIds = new Set(batches.map((b) => b.batchId));

      // Safe deterministic intent router over authorised records
      if (/sensor|temp|chiller|cold|excursion|breach/.test(q)) {
        const rows = db.sensor_events
          .filter((s) => batchIds.has(s.batchId) && (/anomal|breach|alert|high|excursion/.test(q) ? s.isAnomaly : true))
          .map((s) => ({
            id: s.id,
            sensor: s.sensorId,
            batch: s.batchId,
            temperature: `${s.temperature}°C`,
            status: s.isAnomaly ? 'ANOMALY (SIMULATED)' : 'NOMINAL (SIMULATED)',
            recordedAt: s.recordedAt,
          }));
        res.json({
          interpretedFilter: 'sensor_events (authorised premises, simulated telemetry)',
          evidenceClass: 'E_SENSOR_GENERATED',
          count: rows.length,
          rows,
        });
        return;
      }

      if (/cred|licen|revok|expir/.test(q)) {
        const rows = db.credentials
          .filter((c) => c.restaurantId === resolved.restaurantId)
          .filter((c) => {
            if (/revok/.test(q)) return c.status === 'REVOKED';
            if (/expir/.test(q)) return c.status === 'EXPIRED' || Date.parse(c.expiryDate) < Date.now();
            return true;
          })
          .map((c) => ({
            id: c.credentialId,
            type: c.credentialType,
            issuer: c.issuerName,
            status: c.status,
            expiryDate: c.expiryDate,
          }));
        res.json({
          interpretedFilter: 'credentials (authorised premises, Ed25519 demo records)',
          evidenceClass: 'A_CRYPTO_VERIFIED_CREDENTIAL',
          count: rows.length,
          rows,
        });
        return;
      }

      if (/recall|batch|supplier/.test(q)) {
        const rows = db.food_recalls
          .filter((r) => r.affectedRestaurantIds.includes(resolved.restaurantId))
          .map((r) => ({
            id: r.recallCode,
            batch: r.rootBatchId,
            supplier: r.supplierName,
            severity: r.severity,
            status: r.status,
          }));
        res.json({
          interpretedFilter: 'food_recalls (authorised premises)',
          evidenceClass: 'C_OFFICIAL_DOCUMENT_DERIVED',
          count: rows.length,
          rows,
        });
        return;
      }

      // Default: open / unresolved hygiene tasks & observations
      const rows = db.staff_tasks
        .filter((t) => t.restaurantId === resolved.restaurantId)
        .filter((t) => (/unresolved|open|pending|overdue/.test(q) ? t.status !== 'COMPLETED' : true))
        .map((t) => ({
          id: t.id,
          title: t.title,
          assignedTo: `${t.assignedToName} (${t.assignedRole})`,
          priority: t.priority,
          status: t.status,
          dueAt: t.dueAt,
        }));
      res.json({
        interpretedFilter: 'staff_tasks (authorised premises hygiene & corrective actions)',
        evidenceClass: 'D_RESTAURANT_SUBMITTED',
        count: rows.length,
        rows,
      });
    }
  );
}
