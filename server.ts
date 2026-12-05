import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import path from 'node:path';
import QRCode from 'qrcode';
import { createServer as createViteServer } from 'vite';
import type {
  BatchEventType,
  CredentialClaims,
  CredentialType,
  FoodBatch,
  HygieneObservationInput,
  Restaurant,
  RestaurantVerificationResponse,
  SensorEvent,
  SupportedLanguage,
  UserRole,
  VerificationOutcome,
  VerificationPurpose,
} from './shared/types.ts';
import {
  analyzeHygieneWithGemini,
  analyzeInspectionDocument,
  explainVerificationForConsumer,
  generateComplianceActionPlan,
  runFoodSafetyCopilot,
  TRUSTED_FOOD_SAFETY_REFERENCES,
} from './server/aiService.ts';
import {
  computeAuditLogHash,
  computeBatchEventHash,
  generateId,
  generateSessionToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from './server/crypto.ts';
import {
  appendAuditLog,
  appendSecurityAlert,
  DEMO_ACCOUNT_DEFAULT_PASSWORD,
  getDb,
  resetDemoDb,
  sanitizeIssuer,
  sanitizeUser,
  saveDb,
  type UserInternal,
} from './server/db.ts';
import { runLiveSecurityTestSuite } from './server/securityTests.ts';
import { getActiveTrustAdapter } from './server/setuAdapter.ts';
import { registerFoodSafe3Routes } from './server/foodSafe3Routes.ts';
import { getSethuConfig } from './server/sethuLiveService.ts';
import { ensureRestaurantHolderDid, registerSethuRoutes } from './server/sethuRoutes.ts';

interface AuthenticatedRequest extends Request {
  authUser?: UserInternal;
  sessionTokenHash?: string;
}

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const PURPOSE_DESCRIPTIONS: Record<VerificationPurpose, string> = {
  CONSUMER_DINING_CHECK:
    'Public consumer dining check — shares only active licence category, hygiene rating, inspection status, and training validity.',
  DELIVERY_PLATFORM_ONBOARDING:
    'Delivery aggregator compliance onboarding — verifies active demo licence reference, hygiene inspection outcome, and food safety supervisor validity.',
  SUPPLIER_PROCUREMENT_AUDIT:
    'Supply-chain procurement audit — verifies active licence status and batch compliance conditions.',
  TRAINING_COMPLIANCE_CHECK:
    'Training verification — shares only food safety supervisor training course and validity status.',
};

const VALID_CREDENTIAL_TYPES: CredentialType[] = [
  'FOOD_BUSINESS_LICENCE',
  'HYGIENE_INSPECTION',
  'FOOD_SAFETY_TRAINING',
  'INSPECTION_OUTCOME',
  'FOOD_BATCH_COMPLIANCE',
];

const VALID_BATCH_EVENTS: BatchEventType[] = [
  'CREATED',
  'DISPATCHED',
  'RECEIVED',
  'STORED',
  'TEMPERATURE_ALERT',
  'USED',
  'DISCARDED',
];

const VALID_LANGUAGES: SupportedLanguage[] = ['en', 'hi', 'kn', 'ta', 'te'];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, PNG, JPEG, and WebP files are allowed for inspection report analysis.'));
    }
  },
});

function sanitizeText(value: unknown, maxLen = 400): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || '127.0.0.1';
}

function resolveAuthUser(req: AuthenticatedRequest): UserInternal | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  const rawToken = header.slice('Bearer '.length).trim();
  if (!rawToken || rawToken.length < 24) return undefined;

  const tokenHash = sha256Hex(rawToken);
  const db = getDb();
  const session = db.sessions.find((s) => s.tokenHash === tokenHash);
  if (!session) return undefined;
  if (Date.parse(session.expiresAt) < Date.now()) {
    db.sessions = db.sessions.filter((s) => s.tokenHash !== tokenHash);
    saveDb();
    return undefined;
  }
  const user = db.users.find((u) => u.id === session.userId && u.status === 'ACTIVE');
  if (!user) return undefined;
  req.authUser = user;
  req.sessionTokenHash = tokenHash;
  return user;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const user = resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

function requireRoles(roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = resolveAuthUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(user.role)) {
      appendSecurityAlert({
        riskCategory: 'HIGH',
        alertType: 'UNAUTHORIZED_ACCESS_ATTEMPT',
        detectedReason: `Role ${user.role} (${user.email}) attempted to access restricted endpoint ${req.method} ${req.path}.`,
        suggestedInvestigation: 'Review user session and verify RBAC policy compliance.',
      });
      appendAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: 'RBAC_ACCESS_DENIED',
        targetType: 'ENDPOINT',
        targetId: `${req.method} ${req.path}`,
        details: { requiredRoles: roles },
        ipAddress: getClientIp(req),
      });
      res.status(403).json({
        error: `Access denied. Required role: ${roles.join(' or ')}. Your role: ${user.role}.`,
      });
      return;
    }
    next();
  };
}

// Track rapid verification spikes for anomaly detection
const verifySpikeCounter = new Map<string, { count: number; windowStart: number }>();

async function startServer(): Promise<void> {
  // Initialize DB & seed demo data on startup
  getDb();

  const app = express();
  app.set('trust proxy', 1);

  // Security headers (iframe-safe: never set X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self)');
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // Rate limiters
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication requests. Please wait before retrying.' },
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Rate limit exceeded. Slow down API requests.' },
  });

  const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'AI service rate limit exceeded. Please wait a minute before sending another AI request.' },
  });

  app.use('/api', apiLimiter);

  // ===================== HEALTH & SETTINGS =====================
  app.get('/api/health', (_req, res) => {
    const adapter = getActiveTrustAdapter();
    res.json({
      status: 'ok',
      platform: 'Bharat FoodSafe',
      trustMode: adapter.mode,
      trustLabel: adapter.label,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/settings', (_req, res) => {
    const db = getDb();
    const adapter = getActiveTrustAdapter();
    const sethuCfg = getSethuConfig();
    res.json({
      trustMode: adapter.mode,
      trustLabel: adapter.label,
      setuSandboxConfigured: Boolean(
        (process.env.SETU_MODE || 'DEMO').toUpperCase() === 'SETU_SANDBOX' &&
          process.env.SETU_API_BASE_URL &&
          process.env.SETU_API_KEY
      ),
      sethuApiKeyConfigured: sethuCfg.apiKeyConfigured,
      sethuBaseUrl: sethuCfg.baseUrl,
      sethuMode: sethuCfg.envAudit.sethuMode,
      sethuTeamName: 'CHAINFORGE',
      envAudit: sethuCfg.envAudit,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      dataMinimisationPolicy:
        'Bharat FoodSafe never collects or stores Aadhaar, PAN, or unrelated personal identity documents. QR codes encode only public restaurant verification URLs.',
      thresholds: db.temp_thresholds,
      references: TRUSTED_FOOD_SAFETY_REFERENCES,
    });
  });

  // ===================== AUTHENTICATION =====================
  app.get('/api/auth/demo-accounts', (_req, res) => {
    res.json({
      notice:
        'SANDBOX EVALUATION ACCOUNTS. Illustrative identities seeded for role-based workflow testing. Do not use default passwords in production.',
      defaultDemoPasswordHint: 'Configured sandbox password (pre-filled via quick role selector)',
      accounts: [
        { role: 'ISSUER', email: 'issuer@foodsafe.demo', label: 'Bharat Food Authority (Licence Issuer)' },
        { role: 'INSPECTOR', email: 'inspector@foodsafe.demo', label: 'Hygiene Inspection Agency (Inspection Issuer)' },
        { role: 'ISSUER', email: 'trainer@foodsafe.demo', label: 'Food Safety Training Council (Training Issuer)' },
        { role: 'RESTAURANT', email: 'kitchen@foodsafe.demo', label: 'Sample Kitchen — BFS-001 (Holder)' },
        { role: 'CONSUMER', email: 'consumer@foodsafe.demo', label: 'Public Consumer (Verifier)' },
        { role: 'SUPPLIER', email: 'supplier@foodsafe.demo', label: 'Kaveri Cold Farms (Supplier)' },
        { role: 'ADMIN', email: 'admin@foodsafe.demo', label: 'Platform Administrator (Sandbox)' },
      ],
    });
  });

  app.post('/api/auth/login', authLimiter, (req: Request, res: Response) => {
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const isDemoQuickLogin = Boolean(req.body?.demoQuickLogin);

    if (!email) {
      res.status(400).json({ error: 'Email address is required.' });
      return;
    }

    const db = getDb();
    const user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.status === 'PENDING_APPROVAL') {
      res.status(403).json({
        error: 'Your issuer registration is pending administrator approval. Sign in as Admin to approve it first.',
      });
      return;
    }
    if (user.status !== 'ACTIVE') {
      res.status(403).json({ error: 'Account is suspended.' });
      return;
    }

    const effectivePassword =
      isDemoQuickLogin && user.isDemoAccount ? DEMO_ACCOUNT_DEFAULT_PASSWORD : password;

    if (!effectivePassword || !verifyPassword(effectivePassword, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const rawToken = generateSessionToken();
    const tokenHash = sha256Hex(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 12 * 60 * 60 * 1000).toISOString();

    // Clean expired sessions for this user
    db.sessions = db.sessions.filter((s) => Date.parse(s.expiresAt) > Date.now());
    db.sessions.push({
      tokenHash,
      userId: user.id,
      role: user.role,
      expiresAt,
      createdAt: now.toISOString(),
    });
    saveDb();

    appendAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN',
      targetType: 'SESSION',
      targetId: user.email,
      details: { demoQuickLogin: isDemoQuickLogin && user.isDemoAccount },
      ipAddress: getClientIp(req),
    });

    res.json({
      token: rawToken,
      expiresAt,
      user: sanitizeUser(user),
    });
  });

  app.post('/api/auth/register', authLimiter, async (req: Request, res: Response) => {
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const fullName = sanitizeText(req.body?.fullName, 120);
    const requestedRole = sanitizeText(req.body?.role, 32).toUpperCase() as UserRole;
    const organisationName = sanitizeText(req.body?.organisationName, 140);
    const city = sanitizeText(req.body?.city, 80) || 'Chennai';
    const state = sanitizeText(req.body?.state, 80) || 'Tamil Nadu';
    const authorityType = sanitizeText(req.body?.authorityType, 40) || 'INSPECTION_AGENCY';

    if (!email || !email.includes('@') || password.length < 8 || !fullName) {
      res.status(400).json({ error: 'Valid email, full name, and password (minimum 8 characters) are required.' });
      return;
    }

    // Security rule: NEVER allow self-registration as ADMIN!
    if (requestedRole === 'ADMIN') {
      appendSecurityAlert({
        riskCategory: 'HIGH',
        alertType: 'UNAUTHORIZED_ACCESS_ATTEMPT',
        detectedReason: `Self-registration attempted to claim ADMIN role for ${email}.`,
        suggestedInvestigation: 'Verify request origin; self-escalation to ADMIN is strictly blocked.',
      });
      res.status(403).json({ error: 'Administrator accounts cannot be created via public registration.' });
      return;
    }

    const allowedSelfRoles: UserRole[] = ['CONSUMER', 'RESTAURANT', 'SUPPLIER', 'ISSUER', 'INSPECTOR'];
    if (!allowedSelfRoles.includes(requestedRole)) {
      res.status(400).json({ error: 'Unsupported account role selected.' });
      return;
    }

    const db = getDb();
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const { hash, salt } = hashPassword(password);
    const userId = generateId('USR');
    let organisationId: string | null = null;
    let issuerId: string | null = null;
    let restaurantId: string | null = null;
    let status: UserInternal['status'] = 'ACTIVE';

    // Security rule: ISSUER / INSPECTOR registration ALWAYS requires ADMIN approval!
    if (requestedRole === 'ISSUER' || requestedRole === 'INSPECTOR') {
      status = 'PENDING_APPROVAL';
      const orgId = generateId('ORG');
      const validAuthType =
        authorityType === 'FOOD_AUTHORITY' || authorityType === 'TRAINING_PROVIDER'
          ? authorityType
          : 'INSPECTION_AGENCY';
      db.organisations.push({
        id: orgId,
        name: organisationName || `${fullName} Authority (Pending)`,
        orgType: validAuthType,
        registrationCode: generateId('DEMO-REG'),
        city,
        state,
        contactEmail: email,
        status: 'PENDING',
        isDemoData: true,
        createdAt: now,
      });
      const adapter = getActiveTrustAdapter();
      const allowedTypes: CredentialType[] =
        validAuthType === 'FOOD_AUTHORITY'
          ? ['FOOD_BUSINESS_LICENCE', 'INSPECTION_OUTCOME']
          : validAuthType === 'TRAINING_PROVIDER'
            ? ['FOOD_SAFETY_TRAINING']
            : ['HYGIENE_INSPECTION', 'INSPECTION_OUTCOME'];
      const newIssuer = adapter.registerIssuer({
        organisationId: orgId,
        authorityName: organisationName || `${fullName} Authority`,
        authorityType: validAuthType,
        allowedCredentialTypes: allowedTypes,
        approvalStatus: 'PENDING',
      });
      db.issuers.push(newIssuer);
      organisationId = orgId;
      issuerId = newIssuer.id;
    } else if (requestedRole === 'RESTAURANT') {
      const restId = generateId('REST');
      const nextNum = String(db.restaurants.length + 1).padStart(3, '0');
      const trustId = `BFS-${nextNum}`;
      const newRest: Restaurant = {
        id: restId,
        trustId,
        name: organisationName || `${fullName}'s Kitchen (DEMO)`,
        premisesRef: `PREM-${state.slice(0, 2).toUpperCase()}-${nextNum}`,
        fssaiDemoRef: `DEMO-LIC-${Date.now().toString().slice(-10)}`,
        address: `${city}, ${state}`,
        city,
        state,
        category: 'Restaurant (Self-Registered — Unverified until Issuer Credentials Granted)',
        ownerDisplayName: fullName,
        status: 'ACTIVE',
        isDemoData: true,
        createdBy: userId,
        createdAt: now,
      };
      db.restaurants.push(newRest);
      restaurantId = restId;
      // Automatically provision a unique Sethu Organization Holder DID if SETHU_API_KEY is configured (never simulates!)
      if (getSethuConfig().apiKeyConfigured) {
        try {
          await ensureRestaurantHolderDid(newRest, {
            id: userId,
            role: requestedRole,
            ipAddress: getClientIp(req),
          });
        } catch {
          // Do not block restaurant account signup if Sethu is temporarily unreachable; operator can retry in wallet/Sethu Trust
        }
      }
    } else if (requestedRole === 'SUPPLIER') {
      const orgId = generateId('ORG');
      db.organisations.push({
        id: orgId,
        name: organisationName || `${fullName} Food Supplies (DEMO)`,
        orgType: 'SUPPLIER',
        registrationCode: generateId('DEMO-SUP'),
        city,
        state,
        contactEmail: email,
        status: 'ACTIVE',
        isDemoData: true,
        createdAt: now,
      });
      organisationId = orgId;
    }

    const newUser: UserInternal = {
      id: userId,
      email,
      fullName,
      role: requestedRole,
      passwordHash: hash,
      passwordSalt: salt,
      organisationId,
      issuerId,
      restaurantId,
      status,
      isDemoAccount: false,
      createdAt: now,
    };
    db.users.push(newUser);
    saveDb();

    appendAuditLog({
      actorId: userId,
      actorRole: requestedRole,
      action: 'USER_REGISTERED',
      targetType: 'USER',
      targetId: email,
      details: { role: requestedRole, status, issuerApprovalRequired: status === 'PENDING_APPROVAL' },
      ipAddress: getClientIp(req),
    });

    if (status === 'PENDING_APPROVAL') {
      res.status(201).json({
        pendingApproval: true,
        message:
          'Issuer application submitted. Administrator approval is required before issuer privileges and signing keys become active.',
        user: sanitizeUser(newUser),
      });
      return;
    }

    const rawToken = generateSessionToken();
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    db.sessions.push({
      tokenHash,
      userId: newUser.id,
      role: newUser.role,
      expiresAt,
      createdAt: now,
    });
    saveDb();

    res.status(201).json({
      pendingApproval: false,
      token: rawToken,
      expiresAt,
      user: sanitizeUser(newUser),
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    db.sessions = db.sessions.filter((s) => s.tokenHash !== req.sessionTokenHash);
    saveDb();
    res.json({ success: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const user = req.authUser!;
    const issuer = user.issuerId ? db.issuers.find((i) => i.id === user.issuerId) : undefined;
    const restaurant = user.restaurantId
      ? db.restaurants.find((r) => r.id === user.restaurantId)
      : undefined;
    res.json({
      user: sanitizeUser(user),
      issuer: issuer ? sanitizeIssuer(issuer) : null,
      restaurant: restaurant ?? null,
    });
  });

  // ===================== PUBLIC & CONSUMER VERIFICATION =====================
  app.get('/api/public/restaurants', (_req, res) => {
    const db = getDb();
    const list = db.restaurants.map((r) => {
      const creds = db.credentials.filter((c) => c.restaurantId === r.id);
      const activeCount = creds.filter((c) => {
        const st = db.credential_status.find((s) => s.credentialId === c.credentialId);
        return st?.currentStatus === 'ACTIVE' && Date.parse(c.expiryDate) >= Date.now();
      }).length;
      return {
        id: r.id,
        trustId: r.trustId,
        name: r.name,
        premisesRef: r.premisesRef,
        address: r.address,
        city: r.city,
        state: r.state,
        category: r.category,
        activeCredentialCount: activeCount,
        totalCredentialCount: creds.length,
        isDemoData: r.isDemoData,
      };
    });
    res.json({ restaurants: list });
  });

  app.get('/api/public/restaurants/:trustId', (req, res) => {
    const trustId = sanitizeText(req.params.trustId, 40).toUpperCase();
    const db = getDb();
    const restaurant = db.restaurants.find(
      (r) => r.trustId.toUpperCase() === trustId || r.id.toUpperCase() === trustId
    );
    if (!restaurant) {
      res.status(404).json({ error: `Restaurant Trust ID "${trustId}" was not found.` });
      return;
    }

    const recentAssessments = db.ai_assessments
      .filter((a) => a.restaurantId === restaurant.id && a.assessmentType === 'HYGIENE_RISK')
      .slice(0, 1);

    const complaintsCount = db.complaints.filter((c) => c.restaurantId === restaurant.id).length;

    res.json({
      restaurant: {
        id: restaurant.id,
        trustId: restaurant.trustId,
        name: restaurant.name,
        premisesRef: restaurant.premisesRef,
        address: restaurant.address,
        city: restaurant.city,
        state: restaurant.state,
        category: restaurant.category,
        isDemoData: restaurant.isDemoData,
      },
      latestAiSelfAssessment: recentAssessments[0] ?? null,
      consumerFeedbackCount: complaintsCount,
      disclaimer:
        'Public Trust Profile distinguishes cryptographically verified demo credentials from self-reported observations and AI-generated guidance. Does not replace official FSSAI systems.',
    });
  });

  /**
   * CORE CONSUMER VERIFICATION ENDPOINT
   * Performs all 8 cryptographic & trust checks fresh on every scan!
   * Supports optional simulation flags ONLY when explicitly invoked in the Security/Tamper Simulator.
   */
  app.post('/api/verify/:trustId', (req: AuthenticatedRequest, res: Response) => {
    const started = Date.now();
    const trustId = sanitizeText(req.params.trustId, 40).toUpperCase();
    const purposeInput = sanitizeText(req.body?.purpose, 40).toUpperCase() as VerificationPurpose;
    const purpose: VerificationPurpose = PURPOSE_DESCRIPTIONS[purposeInput]
      ? purposeInput
      : 'CONSUMER_DINING_CHECK';
    const simulationMode = sanitizeText(req.body?.simulationMode, 40).toUpperCase();

    // Anomaly detection for unusual verification bursts
    const ip = getClientIp(req);
    const nowMs = Date.now();
    const tracker = verifySpikeCounter.get(ip) ?? { count: 0, windowStart: nowMs };
    if (nowMs - tracker.windowStart > 60_000) {
      tracker.count = 1;
      tracker.windowStart = nowMs;
    } else {
      tracker.count += 1;
    }
    verifySpikeCounter.set(ip, tracker);
    if (tracker.count === 30) {
      appendSecurityAlert({
        riskCategory: 'MEDIUM',
        alertType: 'RATE_ANOMALY',
        detectedReason: `High volume of verification requests (${tracker.count}/min) detected from ${ip}.`,
        relatedRestaurantId: trustId,
        suggestedInvestigation: 'Check for automated credential scraping or QR enumeration attempts.',
      });
    }

    const db = getDb();
    const adapter = getActiveTrustAdapter();
    const restaurant = db.restaurants.find(
      (r) => r.trustId.toUpperCase() === trustId || r.id.toUpperCase() === trustId
    );
    if (!restaurant) {
      res.status(404).json({ error: `No restaurant registered under Trust ID "${trustId}".` });
      return;
    }

    const creds = db.credentials.filter((c) => c.restaurantId === restaurant.id);
    const requestId = generateId('VREQ');

    const verificationDetails = creds.map((cred, index) => {
      const issuer = db.issuers.find((i) => i.id === cred.issuerId);
      const statusRecord = db.credential_status.find((s) => s.credentialId === cred.credentialId);

      // Apply optional explicit security simulator scenario to the primary credential for live demo
      let simulateStatusServiceDown = false;
      let overrideClaims: CredentialClaims | undefined;
      let expectedPremisesRef = restaurant.premisesRef;
      let effectiveIssuer = issuer;

      if (index === 0 && simulationMode) {
        if (simulationMode === 'TAMPER_SIGNATURE') {
          overrideClaims = { ...cred.claims, summary: 'TAMPERED CLAIM — Modified Rating 5/5' };
        } else if (simulationMode === 'PREMISES_MISMATCH') {
          expectedPremisesRef = 'PREM-SPOOFED-DIFFERENT-CITY-999';
        } else if (simulationMode === 'STATUS_OUTAGE') {
          simulateStatusServiceDown = true;
        } else if (simulationMode === 'UNTRUSTED_ISSUER') {
          effectiveIssuer = db.issuers.find((i) => i.approvalStatus === 'PENDING');
        }
      }

      const detail = adapter.verifyCredential({
        credential: cred,
        issuer: effectiveIssuer,
        statusRecord,
        expectedRestaurantId: restaurant.id,
        expectedPremisesRef,
        purpose,
        simulateStatusServiceDown,
        overrideClaims,
      });

      // Rule-based security alert logging for anomalies (skip flooding alerts for expected seed historical records unless actively tampered/simulated)
      if (detail.outcome === 'INVALID SIGNATURE') {
        appendSecurityAlert({
          riskCategory: 'CRITICAL',
          alertType: 'FAILED_SIGNATURE',
          detectedReason: `Cryptographic Ed25519 signature verification failed for ${cred.credentialId} (${restaurant.name}).`,
          relatedCredentialId: cred.credentialId,
          relatedRestaurantId: restaurant.id,
          suggestedInvestigation: 'Inspect credential payload integrity and check for forged QR or tampered storage.',
        });
      } else if (detail.outcome === 'PREMISES MISMATCH') {
        appendSecurityAlert({
          riskCategory: 'HIGH',
          alertType: 'PREMISES_MISMATCH',
          detectedReason: `Credential ${cred.credentialId} premises binding did not match ${restaurant.premisesRef}.`,
          relatedCredentialId: cred.credentialId,
          relatedRestaurantId: restaurant.id,
          suggestedInvestigation: 'Investigate potential credential cloning across different restaurant locations.',
        });
      } else if (detail.outcome === 'UNTRUSTED ISSUER') {
        appendSecurityAlert({
          riskCategory: 'HIGH',
          alertType: 'SUSPICIOUS_ISSUER',
          detectedReason: `Credential ${cred.credentialId} referenced an unapproved or untrusted issuer.`,
          relatedCredentialId: cred.credentialId,
          relatedRestaurantId: restaurant.id,
          suggestedInvestigation: 'Verify issuer approval status in the Admin Trust Registry.',
        });
      } else if (detail.outcome === 'REVOKED' && cred.credentialId !== 'CRED-INSP-REV001') {
        appendSecurityAlert({
          riskCategory: 'HIGH',
          alertType: 'REVOKED_PRESENTATION',
          detectedReason: `Revoked credential ${cred.credentialId} (${cred.credentialType}) was detected during live consumer QR scan of ${restaurant.name}.`,
          relatedCredentialId: cred.credentialId,
          relatedRestaurantId: restaurant.id,
          suggestedInvestigation: 'Verify restaurant has addressed revocation cause before renewing.',
        });
      }

      return detail;
    });

    // Compute overall verification outcome
    let overallOutcome: VerificationOutcome = 'VALID';
    if (verificationDetails.length === 0) {
      overallOutcome = 'STATUS UNAVAILABLE';
    } else if (verificationDetails.some((d) => d.outcome === 'STATUS UNAVAILABLE')) {
      overallOutcome = 'STATUS UNAVAILABLE';
    } else if (verificationDetails.some((d) => d.outcome === 'INVALID SIGNATURE')) {
      overallOutcome = 'INVALID SIGNATURE';
    } else if (verificationDetails.some((d) => d.outcome === 'UNTRUSTED ISSUER')) {
      overallOutcome = 'UNTRUSTED ISSUER';
    } else if (verificationDetails.some((d) => d.outcome === 'PREMISES MISMATCH')) {
      overallOutcome = 'PREMISES MISMATCH';
    } else {
      // Check latest credential per core type (Licence, Hygiene Inspection)
      const latestByType = new Map<CredentialType, (typeof verificationDetails)[number]>();
      for (const d of verificationDetails) {
        latestByType.set(d.credentialType, d);
      }
      const coreTypes: CredentialType[] = ['FOOD_BUSINESS_LICENCE', 'HYGIENE_INSPECTION'];
      const hasRevokedCore = coreTypes.some((t) => latestByType.get(t)?.outcome === 'REVOKED');
      const hasExpiredCore = coreTypes.some((t) => latestByType.get(t)?.outcome === 'EXPIRED');
      const hasAnyValid = verificationDetails.some((d) => d.outcome === 'VALID');

      if (hasRevokedCore) {
        overallOutcome = 'REVOKED';
      } else if (hasExpiredCore || !hasAnyValid) {
        overallOutcome = 'EXPIRED';
      } else {
        overallOutcome = 'VALID';
      }
    }

    const latencyMs = Math.max(1, Date.now() - started);
    const verifiedAt = new Date().toISOString();
    const authUser = resolveAuthUser(req);

    db.verification_requests.unshift({
      requestId,
      restaurantId: restaurant.id,
      restaurantTrustId: restaurant.trustId,
      verifierRole: authUser?.role ?? 'CONSUMER_PUBLIC',
      purpose,
      requestedClaims: ['licenceCategory', 'hygieneRating', 'inspectionOutcome', 'courseName'],
      qrToken: restaurant.trustId,
      createdAt: verifiedAt,
    });

    db.verification_results.unshift({
      id: generateId('VRES'),
      requestId,
      restaurantId: restaurant.id,
      restaurantTrustId: restaurant.trustId,
      restaurantName: restaurant.name,
      overallOutcome,
      credentialsCheckedCount: verificationDetails.length,
      verificationMode: adapter.mode,
      trustSource: adapter.mode,
      latencyMs,
      verifiedAt,
    });
    saveDb();

    const claimsSharedCount = verificationDetails.reduce(
      (sum, d) => sum + Object.keys(d.disclosedClaims).length,
      0
    );
    const claimsHiddenCount = verificationDetails.reduce((sum, d) => sum + d.hiddenClaimCount, 0);

    const responsePayload: RestaurantVerificationResponse = {
      requestId,
      verifiedAt,
      latencyMs,
      verificationMode: adapter.mode,
      trustSourceLabel: adapter.label,
      purpose,
      purposeDescription: PURPOSE_DESCRIPTIONS[purpose],
      overallOutcome,
      restaurant: {
        id: restaurant.id,
        trustId: restaurant.trustId,
        name: restaurant.name,
        premisesRef: restaurant.premisesRef,
        address: restaurant.address,
        city: restaurant.city,
        state: restaurant.state,
        category: restaurant.category,
        isDemoData: restaurant.isDemoData,
      },
      privacyNotice:
        'Purpose-bound claim minimisation applied at the application layer. Zero personal owner documents (Aadhaar/PAN/phone) are requested or disclosed. Note: This is NOT a zero-knowledge proof.',
      claimsRequestedCount: claimsSharedCount + claimsHiddenCount,
      claimsSharedCount,
      credentials: verificationDetails,
      disclaimer:
        'LOCAL VERIFICATION — Verified with local Ed25519 cryptographic signatures via the modular Sethu adapter interface. Not live Sethu network verification and does not replace official FSSAI records.',
    };

    res.json(responsePayload);
  });

  app.post('/api/public/complaints', (req: AuthenticatedRequest, res: Response) => {
    const restaurantId = sanitizeText(req.body?.restaurantId, 60);
    const category = sanitizeText(req.body?.category, 80);
    const description = sanitizeText(req.body?.description, 800);
    if (!restaurantId || !category || description.length < 10) {
      res.status(400).json({ error: 'Restaurant, category, and a description (min 10 chars) are required.' });
      return;
    }
    const db = getDb();
    const restaurant = db.restaurants.find(
      (r) => r.id === restaurantId || r.trustId.toUpperCase() === restaurantId.toUpperCase()
    );
    if (!restaurant) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    const authUser = resolveAuthUser(req);
    const complaint = {
      id: generateId('CMP'),
      restaurantId: restaurant.id,
      submittedBy: authUser?.email ?? 'Anonymous Consumer',
      category,
      description,
      status: 'OPEN' as const,
      createdAt: new Date().toISOString(),
    };
    db.complaints.unshift(complaint);
    saveDb();
    appendAuditLog({
      actorId: authUser?.id ?? 'PUBLIC_CONSUMER',
      actorRole: authUser?.role ?? 'CONSUMER',
      action: 'CONSUMER_FEEDBACK_SUBMITTED',
      targetType: 'RESTAURANT',
      targetId: restaurant.trustId,
      details: { complaintId: complaint.id, category },
      ipAddress: getClientIp(req),
    });
    res.status(201).json({ complaint });
  });

  // ===================== ISSUER & INSPECTOR PORTAL =====================
  app.get(
    '/api/issuer/overview',
    requireRoles(['ISSUER', 'INSPECTOR', 'ADMIN']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const user = req.authUser!;
      const issuer = user.issuerId
        ? db.issuers.find((i) => i.id === user.issuerId)
        : db.issuers.find((i) => i.approvalStatus === 'APPROVED');

      const organisation = issuer
        ? db.organisations.find((o) => o.id === issuer.organisationId)
        : null;

      const credentials =
        user.role === 'ADMIN'
          ? db.credentials
          : db.credentials.filter((c) => !issuer || c.issuerId === issuer.id || c.restaurantId === 'REST-001');

      // Attach live status from credential_status registry
      const enrichedCredentials = credentials.map((c) => {
        const st = db.credential_status.find((s) => s.credentialId === c.credentialId);
        return {
          ...c,
          status: st?.currentStatus ?? c.status,
          revokedAt: st?.revokedAt ?? c.revokedAt,
          revocationReason: st?.revocationReason ?? c.revocationReason,
        };
      });

      res.json({
        issuer: issuer ? sanitizeIssuer(issuer) : null,
        organisation,
        allApprovedIssuers: db.issuers.filter((i) => i.approvalStatus === 'APPROVED').map(sanitizeIssuer),
        restaurants: db.restaurants,
        credentials: enrichedCredentials,
        inspections: db.inspections,
        auditLogs: db.audit_logs.slice(-25).reverse(),
      });
    }
  );

  app.post(
    '/api/issuer/restaurants',
    requireRoles(['ISSUER', 'INSPECTOR', 'ADMIN']),
    async (req: AuthenticatedRequest, res: Response) => {
      const name = sanitizeText(req.body?.name, 120);
      const address = sanitizeText(req.body?.address, 200);
      const city = sanitizeText(req.body?.city, 80);
      const state = sanitizeText(req.body?.state, 80);
      const category = sanitizeText(req.body?.category, 80) || 'Restaurant (DEMO)';
      const ownerDisplayName = sanitizeText(req.body?.ownerDisplayName, 120) || `${name} Hospitality (DEMO)`;
      const fssaiDemoRef = sanitizeText(req.body?.fssaiDemoRef, 60);

      if (!name || !address || !city || !state) {
        res.status(400).json({ error: 'Restaurant name, address, city, and state are required.' });
        return;
      }

      const db = getDb();
      const nextNum = String(db.restaurants.length + 1).padStart(3, '0');
      const customTrustId = sanitizeText(req.body?.trustId, 20).toUpperCase();
      const trustId =
        customTrustId && !db.restaurants.some((r) => r.trustId === customTrustId)
          ? customTrustId
          : `BFS-${nextNum}`;

      const restaurant: Restaurant = {
        id: generateId('REST'),
        trustId,
        name,
        premisesRef: `PREM-${state.slice(0, 2).toUpperCase()}-${city.slice(0, 3).toUpperCase()}-${nextNum}`,
        fssaiDemoRef: fssaiDemoRef || `DEMO-LIC-${Date.now().toString().slice(-10)}`,
        address,
        city,
        state,
        category,
        ownerDisplayName,
        status: 'ACTIVE',
        isDemoData: true,
        createdBy: req.authUser!.id,
        createdAt: new Date().toISOString(),
      };
      db.restaurants.push(restaurant);
      saveDb();

      let sethuHolderDid: string | null = null;
      if (getSethuConfig().apiKeyConfigured) {
        try {
          const { mapping } = await ensureRestaurantHolderDid(restaurant, {
            id: req.authUser!.id,
            role: req.authUser!.role,
            ipAddress: getClientIp(req),
          });
          sethuHolderDid = mapping.holderDid;
        } catch {
          // Do not block restaurant creation if Sethu is temporarily unreachable; operator can retry in Sethu Trust
        }
      }

      appendAuditLog({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'RESTAURANT_REGISTERED',
        targetType: 'RESTAURANT',
        targetId: restaurant.trustId,
        details: { name: restaurant.name, premisesRef: restaurant.premisesRef, sethuHolderDid },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ restaurant, sethuHolderDid });
    }
  );

  app.post(
    '/api/issuer/credentials',
    requireRoles(['ISSUER', 'INSPECTOR']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const user = req.authUser!;
      const issuer = db.issuers.find((i) => i.id === user.issuerId);
      if (!issuer || issuer.approvalStatus !== 'APPROVED') {
        res.status(403).json({ error: 'Your issuer authority is not approved to sign credentials.' });
        return;
      }

      const restaurantId = sanitizeText(req.body?.restaurantId, 60);
      const credentialType = sanitizeText(req.body?.credentialType, 50) as CredentialType;
      const issueDate = sanitizeText(req.body?.issueDate, 30) || new Date().toISOString().slice(0, 10);
      const expiryDate = sanitizeText(req.body?.expiryDate, 30);
      const rawClaims = (req.body?.claims ?? {}) as Record<string, unknown>;

      if (!VALID_CREDENTIAL_TYPES.includes(credentialType)) {
        res.status(400).json({ error: 'Invalid credential type.' });
        return;
      }
      if (!issuer.allowedCredentialTypes.includes(credentialType)) {
        res.status(403).json({
          error: `${issuer.authorityName} is authorised only for: ${issuer.allowedCredentialTypes.join(', ')}. Switch to the appropriate demo authority to issue ${credentialType}.`,
        });
        return;
      }

      const restaurant = db.restaurants.find(
        (r) => r.id === restaurantId || r.trustId.toUpperCase() === restaurantId.toUpperCase()
      );
      if (!restaurant) {
        res.status(404).json({ error: 'Target restaurant not found.' });
        return;
      }
      if (!expiryDate || Number.isNaN(Date.parse(expiryDate))) {
        res.status(400).json({ error: 'Valid expiry date (YYYY-MM-DD) is required.' });
        return;
      }

      // Data minimisation: reject any personal identity fields (Aadhaar/PAN)
      const forbiddenKeys = Object.keys(rawClaims).filter((k) => /(aadhaar|pan|passport|ssn)/i.test(k));
      if (forbiddenKeys.length > 0) {
        res.status(400).json({
          error: `Data minimisation violation: personal ID fields (${forbiddenKeys.join(', ')}) are prohibited in food safety credentials.`,
        });
        return;
      }

      const claims: CredentialClaims = {
        summary: sanitizeText(rawClaims.summary, 300) || `${credentialType.replace(/_/g, ' ')} for ${restaurant.name}`,
      };
      const allowedClaimKeys = [
        'licenceCategory',
        'licenceNumberDemo',
        'hygieneRating',
        'schemeVersion',
        'inspectionDate',
        'inspectionOutcome',
        'inspectionScope',
        'courseName',
        'supervisorRef',
        'batchId',
        'conditions',
      ];
      for (const k of allowedClaimKeys) {
        const val = sanitizeText(rawClaims[k], 200);
        if (val) claims[k] = val;
      }

      const adapter = getActiveTrustAdapter();
      const credential = adapter.createCredential({
        issuer,
        restaurantId: restaurant.id,
        restaurantTrustId: restaurant.trustId,
        restaurantName: restaurant.name,
        premisesRef: restaurant.premisesRef,
        credentialType,
        claims,
        issueDate,
        expiryDate,
      });

      const delivery = adapter.deliverCredential(credential);
      db.credentials.unshift(credential);
      db.credential_status.push({
        credentialId: credential.credentialId,
        currentStatus: Date.parse(expiryDate) < Date.now() ? 'EXPIRED' : 'ACTIVE',
        revokedAt: null,
        revokedBy: null,
        revocationReason: null,
        updatedAt: new Date().toISOString(),
      });
      saveDb();

      appendAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: 'CREDENTIAL_ISSUED',
        targetType: 'CREDENTIAL',
        targetId: credential.credentialId,
        details: {
          issuerId: issuer.id,
          restaurantTrustId: restaurant.trustId,
          credentialType,
          keyId: issuer.keyId,
          deliveryRef: delivery.deliveryRef,
        },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ credential, delivery });
    }
  );

  app.post(
    '/api/issuer/credentials/:credentialId/renew',
    requireRoles(['ISSUER', 'INSPECTOR']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const user = req.authUser!;
      const issuer = db.issuers.find((i) => i.id === user.issuerId);
      const credId = sanitizeText(req.params.credentialId, 60);
      const oldCred = db.credentials.find((c) => c.credentialId === credId);

      if (!oldCred) {
        res.status(404).json({ error: 'Credential not found.' });
        return;
      }
      if (!issuer || issuer.approvalStatus !== 'APPROVED' || issuer.id !== oldCred.issuerId) {
        res.status(403).json({
          error: `Only the original issuing authority (${oldCred.issuerName}) can renew this credential.`,
        });
        return;
      }

      const newExpiryDate =
        sanitizeText(req.body?.expiryDate, 30) ||
        new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

      const adapter = getActiveTrustAdapter();
      const renewed = adapter.createCredential({
        issuer,
        restaurantId: oldCred.restaurantId,
        restaurantTrustId: oldCred.restaurantTrustId,
        restaurantName: oldCred.restaurantName,
        premisesRef: oldCred.premisesRef,
        credentialType: oldCred.credentialType,
        claims: {
          ...oldCred.claims,
          summary: `${oldCred.claims.summary} (Renewed v${oldCred.credentialVersion + 1})`,
        },
        issueDate: new Date().toISOString().slice(0, 10),
        expiryDate: newExpiryDate,
        credentialVersion: oldCred.credentialVersion + 1,
      });

      oldCred.status = 'SUPERSEDED';
      oldCred.supersededBy = renewed.credentialId;
      const oldSt = db.credential_status.find((s) => s.credentialId === oldCred.credentialId);
      if (oldSt) {
        oldSt.currentStatus = 'SUPERSEDED';
        oldSt.updatedAt = new Date().toISOString();
      }

      db.credentials.unshift(renewed);
      db.credential_status.push({
        credentialId: renewed.credentialId,
        currentStatus: 'ACTIVE',
        revokedAt: null,
        revokedBy: null,
        revocationReason: null,
        updatedAt: new Date().toISOString(),
      });
      saveDb();

      appendAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: 'CREDENTIAL_RENEWED',
        targetType: 'CREDENTIAL',
        targetId: renewed.credentialId,
        details: { previousCredentialId: oldCred.credentialId, newExpiryDate, version: renewed.credentialVersion },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ credential: renewed, previousCredentialId: oldCred.credentialId });
    }
  );

  app.post(
    '/api/issuer/credentials/:credentialId/revoke',
    requireRoles(['ISSUER', 'INSPECTOR', 'ADMIN']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const user = req.authUser!;
      const credId = sanitizeText(req.params.credentialId, 60);
      const reason = sanitizeText(req.body?.reason, 300) || 'Revoked following compliance review.';

      const cred = db.credentials.find((c) => c.credentialId === credId);
      if (!cred) {
        res.status(404).json({ error: 'Credential not found.' });
        return;
      }

      // Allow the original issuer OR Admin to revoke (strictly block other issuers or holders)
      if (user.role !== 'ADMIN' && user.issuerId !== cred.issuerId) {
        res.status(403).json({
          error: `Only the issuing authority (${cred.issuerName}) or a Platform Administrator may revoke ${cred.credentialId}.`,
        });
        return;
      }

      const statusIdx = db.credential_status.findIndex((s) => s.credentialId === cred.credentialId);
      const adapter = getActiveTrustAdapter();
      const updatedStatus = adapter.revokeCredential(
        statusIdx >= 0
          ? db.credential_status[statusIdx]
          : { credentialId: cred.credentialId, currentStatus: 'ACTIVE', updatedAt: new Date().toISOString() },
        user.id,
        reason
      );

      if (statusIdx >= 0) {
        db.credential_status[statusIdx] = updatedStatus;
      } else {
        db.credential_status.push(updatedStatus);
      }

      cred.status = 'REVOKED';
      cred.revokedAt = updatedStatus.revokedAt ?? new Date().toISOString();
      cred.revocationReason = reason;
      saveDb();

      appendAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: 'CREDENTIAL_REVOKED',
        targetType: 'CREDENTIAL',
        targetId: cred.credentialId,
        details: { restaurantTrustId: cred.restaurantTrustId, reason },
        ipAddress: getClientIp(req),
      });

      res.json({ credential: cred, statusRecord: updatedStatus });
    }
  );

  app.post(
    '/api/issuer/inspections',
    requireRoles(['ISSUER', 'INSPECTOR']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const user = req.authUser!;
      const restaurantId = sanitizeText(req.body?.restaurantId, 60);
      const restaurant = db.restaurants.find(
        (r) => r.id === restaurantId || r.trustId.toUpperCase() === restaurantId.toUpperCase()
      );
      if (!restaurant) {
        res.status(404).json({ error: 'Restaurant not found.' });
        return;
      }

      const record = {
        id: generateId('INSP'),
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        inspectorId: user.id,
        issuerId: user.issuerId || 'ISS-INSP-01',
        inspectionDate: sanitizeText(req.body?.inspectionDate, 20) || new Date().toISOString().slice(0, 10),
        schemeVersion: sanitizeText(req.body?.schemeVersion, 60) || 'Schedule-4-Demo-v2.1',
        scoreSummary: sanitizeText(req.body?.scoreSummary, 40) || '88 / 100 (DEMO)',
        outcome: (sanitizeText(req.body?.outcome, 30) || 'PASSED') as
          | 'PASSED'
          | 'CONDITIONAL_PASS'
          | 'REINSPECTION_REQUIRED'
          | 'FAILED',
        observations: Array.isArray(req.body?.observations)
          ? req.body.observations.map((s: unknown) => sanitizeText(s, 240)).filter(Boolean)
          : [],
        violations: Array.isArray(req.body?.violations)
          ? req.body.violations.map((s: unknown) => sanitizeText(s, 240)).filter(Boolean)
          : [],
        correctiveActions: Array.isArray(req.body?.correctiveActions)
          ? req.body.correctiveActions.map((s: unknown) => sanitizeText(s, 240)).filter(Boolean)
          : [],
        status: 'COMPLETED' as const,
        isDemoData: true,
        createdAt: new Date().toISOString(),
      };
      db.inspections.unshift(record);
      saveDb();

      appendAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: 'INSPECTION_LOGGED',
        targetType: 'INSPECTION',
        targetId: record.id,
        details: { restaurantTrustId: restaurant.trustId, outcome: record.outcome },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ inspection: record });
    }
  );

  // ===================== RESTAURANT / HOLDER PORTAL =====================
  function resolveAuthorizedRestaurant(req: AuthenticatedRequest): Restaurant | undefined {
    const db = getDb();
    const user = req.authUser!;
    if (user.role === 'RESTAURANT') {
      return db.restaurants.find((r) => r.id === user.restaurantId);
    }
    const requestedId = sanitizeText(req.query.restaurantId || req.body?.restaurantId, 60);
    if (requestedId) {
      return db.restaurants.find(
        (r) => r.id === requestedId || r.trustId.toUpperCase() === requestedId.toUpperCase()
      );
    }
    return db.restaurants[0];
  }

  app.get(
    '/api/restaurant/overview',
    requireRoles(['RESTAURANT', 'ADMIN', 'ISSUER', 'INSPECTOR']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const restaurant = resolveAuthorizedRestaurant(req);
      if (!restaurant) {
        res.status(404).json({ error: 'No restaurant associated with this account.' });
        return;
      }

      const credentials = db.credentials
        .filter((c) => c.restaurantId === restaurant.id)
        .map((c) => {
          const st = db.credential_status.find((s) => s.credentialId === c.credentialId);
          return {
            ...c,
            status: st?.currentStatus ?? c.status,
            revokedAt: st?.revokedAt ?? c.revokedAt,
            revocationReason: st?.revocationReason ?? c.revocationReason,
          };
        });

      const inspections = db.inspections.filter((i) => i.restaurantId === restaurant.id);
      const trainingRecords = db.training_records.filter((t) => t.restaurantId === restaurant.id);
      const checklist = db.hygiene_checklist_items.filter((i) => i.restaurantId === restaurant.id);
      const batches = db.food_batches.filter((b) => b.receivingRestaurantId === restaurant.id);
      const batchIds = new Set(batches.map((b) => b.batchId));
      const sensorEvents = db.sensor_events.filter((s) => batchIds.has(s.batchId));
      const aiAssessments = db.ai_assessments.filter((a) => a.restaurantId === restaurant.id).slice(0, 10);
      const verifications = db.verification_results.filter((v) => v.restaurantId === restaurant.id).slice(0, 15);

      // Compute expiry reminders
      const nowMs = Date.now();
      const reminders = credentials
        .filter((c) => c.status !== 'SUPERSEDED')
        .map((c) => {
          const daysRemaining = Math.ceil((Date.parse(c.expiryDate) - nowMs) / (24 * 60 * 60 * 1000));
          return {
            credentialId: c.credentialId,
            credentialType: c.credentialType,
            status: c.status,
            expiryDate: c.expiryDate,
            daysRemaining,
          };
        })
        .filter((r) => r.status === 'REVOKED' || r.daysRemaining <= 90);

      res.json({
        restaurant,
        credentials,
        inspections,
        trainingRecords,
        checklist,
        batches,
        sensorEvents,
        aiAssessments,
        verifications,
        reminders,
      });
    }
  );

  app.post(
    '/api/restaurant/qr',
    requireRoles(['RESTAURANT', 'ADMIN']),
    async (req: AuthenticatedRequest, res: Response) => {
      const restaurant = resolveAuthorizedRestaurant(req);
      if (!restaurant) {
        res.status(404).json({ error: 'Restaurant not found.' });
        return;
      }

      const purposeInput = sanitizeText(req.body?.purpose, 40).toUpperCase() as VerificationPurpose;
      const purpose: VerificationPurpose = PURPOSE_DESCRIPTIONS[purposeInput]
        ? purposeInput
        : 'CONSUMER_DINING_CHECK';

      // Security rule: NEVER encode private credentials or personal information inside the QR code!
      // Only encode the minimal public verification route with Trust ID and verification purpose.
      const baseUrl =
        process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
      const cleanBase = baseUrl.replace(/\/$/, '');
      const verificationPath = `/verify/${encodeURIComponent(restaurant.trustId)}?purpose=${encodeURIComponent(purpose)}`;
      const qrPayload = `${cleanBase}${verificationPath}`;

      const qrDataUrl = await QRCode.toDataURL(qrPayload, {
        width: 320,
        margin: 2,
        color: {
          dark: '#0B1F3A',
          light: '#FFFFFF',
        },
        errorCorrectionLevel: 'M',
      });

      appendAuditLog({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'QR_CODE_GENERATED',
        targetType: 'RESTAURANT',
        targetId: restaurant.trustId,
        details: { purpose, verificationPath },
        ipAddress: getClientIp(req),
      });

      res.json({
        trustId: restaurant.trustId,
        restaurantName: restaurant.name,
        purpose,
        verificationPath,
        qrPayload,
        qrDataUrl,
        securityNote:
          'QR encodes only the public restaurant verification URL and purpose token — zero raw credentials or personal data.',
      });
    }
  );

  app.patch(
    '/api/restaurant/checklist/:itemId',
    requireRoles(['RESTAURANT', 'ADMIN']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const restaurant = resolveAuthorizedRestaurant(req);
      if (!restaurant) {
        res.status(404).json({ error: 'Restaurant not found.' });
        return;
      }
      const itemId = sanitizeText(req.params.itemId, 60);
      const item = db.hygiene_checklist_items.find(
        (i) => i.id === itemId && i.restaurantId === restaurant.id
      );
      if (!item) {
        res.status(404).json({ error: 'Checklist item not found for your restaurant.' });
        return;
      }
      item.completed = Boolean(req.body?.completed);
      item.checkedBy = item.completed ? req.authUser!.fullName : null;
      item.checkedAt = item.completed ? new Date().toISOString() : null;
      saveDb();

      appendAuditLog({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'HYGIENE_CHECKLIST_UPDATED',
        targetType: 'CHECKLIST_ITEM',
        targetId: item.id,
        details: { completed: item.completed, category: item.category },
        ipAddress: getClientIp(req),
      });

      res.json({ item });
    }
  );

  // ===================== SUPPLY CHAIN & COLD CHAIN =====================
  app.get('/api/batches', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const user = req.authUser!;
    let batches = db.food_batches;
    if (user.role === 'RESTAURANT' && user.restaurantId) {
      batches = batches.filter((b) => b.receivingRestaurantId === user.restaurantId);
    } else if (user.role === 'SUPPLIER') {
      batches = batches.filter((b) => b.supplierId === user.id || b.isDemoData);
    }

    const enriched = batches.map((b) => {
      const events = db.batch_events.filter((e) => e.batchId === b.batchId);
      const sensors = db.sensor_events.filter((s) => s.batchId === b.batchId);
      return { ...b, events, sensorEvents: sensors };
    });

    res.json({
      batches: enriched,
      restaurants: db.restaurants,
      thresholds: db.temp_thresholds,
      chainDisclaimer:
        'Events use a local SHA-256 cryptographic hash chain for tamper-evidence. This is NOT a public blockchain or distributed consensus ledger.',
    });
  });

  app.post(
    '/api/batches',
    requireRoles(['SUPPLIER', 'ADMIN', 'RESTAURANT']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const user = req.authUser!;
      const productName = sanitizeText(req.body?.productName, 140);
      const foodCategory = sanitizeText(req.body?.foodCategory, 30).toUpperCase() as FoodBatch['foodCategory'];
      const quantity = sanitizeText(req.body?.quantity, 80);
      const productionDate = sanitizeText(req.body?.productionDate, 20) || new Date().toISOString().slice(0, 10);
      const expiryDate = sanitizeText(req.body?.expiryDate, 20);
      const dispatchDate = sanitizeText(req.body?.dispatchDate, 20) || new Date().toISOString().slice(0, 10);
      const receivingRestaurantId = sanitizeText(req.body?.receivingRestaurantId, 60);
      const storageConditions = sanitizeText(req.body?.storageConditions, 200);

      const restaurant = db.restaurants.find(
        (r) => r.id === receivingRestaurantId || r.trustId === receivingRestaurantId
      );
      if (!productName || !quantity || !expiryDate || !restaurant) {
        res.status(400).json({ error: 'Product name, quantity, expiry date, and receiving restaurant are required.' });
        return;
      }

      const threshold =
        db.temp_thresholds.find((t) => t.foodCategory === foodCategory) ?? db.temp_thresholds[0];
      const supplierOrg = db.organisations.find((o) => o.id === user.organisationId);
      const batchId = `BATCH-${new Date().getFullYear()}-${foodCategory.slice(0, 4)}-${Math.floor(100 + Math.random() * 900)}`;
      const now = new Date().toISOString();

      const batch: FoodBatch = {
        id: generateId('FB'),
        batchId,
        supplierId: user.id,
        supplierName: supplierOrg?.name ?? user.fullName,
        foodCategory: threshold.foodCategory,
        productName,
        quantity,
        productionDate,
        expiryDate,
        dispatchDate,
        receivingRestaurantId: restaurant.id,
        receivingRestaurantName: restaurant.name,
        storageConditions: storageConditions || threshold.guidance,
        minTempC: threshold.minTempC,
        maxTempC: threshold.maxTempC,
        batchStatus: 'CREATED',
        isDemoData: true,
        createdAt: now,
      };
      db.food_batches.unshift(batch);

      const previousHash = 'GENESIS_LOCAL_HASH_CHAIN_0000000000000000';
      const notes = `Batch registered by ${batch.supplierName} (${quantity}) for ${restaurant.name}.`;
      const currentHash = computeBatchEventHash({
        batchId,
        eventType: 'CREATED',
        actorId: user.id,
        location: supplierOrg?.city || 'Supplier Dispatch Facility',
        notes,
        timestamp: now,
        previousHash,
      });

      db.batch_events.push({
        id: generateId('BEV'),
        batchId,
        eventType: 'CREATED',
        actorId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        location: supplierOrg?.city || 'Supplier Dispatch Facility',
        notes,
        timestamp: now,
        previousHash,
        currentHash,
        chainType: 'LOCAL_SHA256_HASH_CHAIN',
      });
      saveDb();

      appendAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: 'FOOD_BATCH_CREATED',
        targetType: 'FOOD_BATCH',
        targetId: batchId,
        details: { productName, foodCategory: batch.foodCategory, receivingRestaurant: restaurant.trustId },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ batch });
    }
  );

  app.post(
    '/api/batches/:batchId/events',
    requireRoles(['SUPPLIER', 'RESTAURANT', 'INSPECTOR', 'ADMIN']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const user = req.authUser!;
      const batchId = sanitizeText(req.params.batchId, 60);
      const eventType = sanitizeText(req.body?.eventType, 30).toUpperCase() as BatchEventType;
      const location = sanitizeText(req.body?.location, 140) || 'Facility Checkpoint';
      const notes = sanitizeText(req.body?.notes, 400);

      if (!VALID_BATCH_EVENTS.includes(eventType)) {
        res.status(400).json({ error: `Invalid event type. Allowed: ${VALID_BATCH_EVENTS.join(', ')}` });
        return;
      }

      const batch = db.food_batches.find((b) => b.batchId === batchId);
      if (!batch) {
        res.status(404).json({ error: 'Food batch not found.' });
        return;
      }
      if (user.role === 'RESTAURANT' && batch.receivingRestaurantId !== user.restaurantId) {
        res.status(403).json({ error: 'Access denied: batch does not belong to your restaurant.' });
        return;
      }

      const existingEvents = db.batch_events.filter((e) => e.batchId === batchId);
      const previousHash =
        existingEvents.length > 0
          ? existingEvents[existingEvents.length - 1].currentHash
          : 'GENESIS_LOCAL_HASH_CHAIN_0000000000000000';
      const timestamp = new Date().toISOString();
      const finalNotes = notes || `Batch marked ${eventType} by ${user.fullName}.`;

      const currentHash = computeBatchEventHash({
        batchId,
        eventType,
        actorId: user.id,
        location,
        notes: finalNotes,
        timestamp,
        previousHash,
      });

      const event = {
        id: generateId('BEV'),
        batchId,
        eventType,
        actorId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        location,
        notes: finalNotes,
        timestamp,
        previousHash,
        currentHash,
        chainType: 'LOCAL_SHA256_HASH_CHAIN' as const,
      };
      db.batch_events.push(event);
      batch.batchStatus = eventType;
      saveDb();

      appendAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: 'BATCH_EVENT_APPENDED',
        targetType: 'FOOD_BATCH',
        targetId: batchId,
        details: { eventType, currentHash: currentHash.slice(0, 16) },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ event });
    }
  );

  app.get('/api/batches/:batchId/verify-chain', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const user = req.authUser!;
    const batchId = sanitizeText(req.params.batchId, 60);
    const batch = db.food_batches.find((b) => b.batchId === batchId);
    if (batch && user.role === 'RESTAURANT' && batch.receivingRestaurantId !== user.restaurantId) {
      res.status(403).json({ error: 'Access denied: batch does not belong to your restaurant.' });
      return;
    }
    const simulateTamper = req.query.simulateTamper === 'true';
    const events = db.batch_events.filter((e) => e.batchId === batchId);
    if (events.length === 0) {
      res.status(404).json({ error: 'No batch events found for this batch ID.' });
      return;
    }

    let prev = 'GENESIS_LOCAL_HASH_CHAIN_0000000000000000';
    let intact = true;
    const checks = events.map((ev, idx) => {
      const notesForCheck =
        simulateTamper && idx === events.length - 1 ? `${ev.notes} [SIMULATED_TAMPER]` : ev.notes;
      const recomputed = computeBatchEventHash({
        batchId: ev.batchId,
        eventType: ev.eventType,
        actorId: ev.actorId,
        location: ev.location,
        notes: notesForCheck,
        timestamp: ev.timestamp,
        previousHash: prev,
      });
      const valid = ev.previousHash === prev && ev.currentHash === recomputed;
      if (!valid) intact = false;
      prev = ev.currentHash;
      return {
        eventId: ev.id,
        eventType: ev.eventType,
        valid,
        storedHash: ev.currentHash,
        recomputedHash: recomputed,
      };
    });

    if (!intact) {
      appendSecurityAlert({
        riskCategory: 'CRITICAL',
        alertType: 'BATCH_HASH_MISMATCH',
        detectedReason: `SHA-256 hash-chain mismatch detected while verifying batch ${batchId}${simulateTamper ? ' (tamper simulation)' : ''}.`,
        suggestedInvestigation: 'Compare local batch event records against supplier dispatch manifests.',
      });
    }

    res.json({
      batchId,
      chainType: 'LOCAL_SHA256_HASH_CHAIN',
      intact,
      eventCount: events.length,
      checks,
      note: 'Local SHA-256 hash chaining detects post-hoc tampering of recorded events. It is distinct from a decentralised blockchain.',
    });
  });

  // ===================== IOT COLD-CHAIN (SIMULATED) =====================
  app.get('/api/sensors', requireAuth, (_req, res) => {
    const db = getDb();
    res.json({
      sensorEvents: db.sensor_events,
      thresholds: db.temp_thresholds,
      batches: db.food_batches,
      dataSourceNotice:
        'ALL SENSOR READINGS ARE SIMULATED FOR TRACEABILITY AND THRESHOLD TESTING. The data model is structured for future MQTT / HTTP IoT gateway ingestion.',
    });
  });

  app.post(
    '/api/sensors/simulate',
    requireRoles(['SUPPLIER', 'RESTAURANT', 'INSPECTOR', 'ADMIN']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const batchId = sanitizeText(req.body?.batchId, 60);
      const batch = db.food_batches.find((b) => b.batchId === batchId);
      if (!batch) {
        res.status(404).json({ error: 'Food batch not found.' });
        return;
      }
      if (req.authUser!.role === 'RESTAURANT' && batch.receivingRestaurantId !== req.authUser!.restaurantId) {
        res.status(403).json({ error: 'Access denied: sensor batch does not belong to your restaurant.' });
        return;
      }

      const rawTemp = Number(req.body?.temperature);
      if (Number.isNaN(rawTemp) || rawTemp < -40 || rawTemp > 80) {
        res.status(400).json({ error: 'Temperature must be a valid number between -40°C and 80°C.' });
        return;
      }

      const threshold =
        db.temp_thresholds.find((t) => t.foodCategory === batch.foodCategory) ?? {
          minTempC: batch.minTempC,
          maxTempC: batch.maxTempC,
        };
      const isAnomaly = rawTemp < threshold.minTempC || rawTemp > threshold.maxTempC;
      const sensorId = sanitizeText(req.body?.sensorId, 40) || `SNS-${batch.foodCategory.slice(0, 4)}-01`;
      const now = new Date().toISOString();

      const event: SensorEvent = {
        id: generateId('SENS'),
        sensorId,
        batchId: batch.batchId,
        productName: batch.productName,
        foodCategory: batch.foodCategory,
        temperature: Number(rawTemp.toFixed(1)),
        unit: 'C',
        thresholdMin: threshold.minTempC,
        thresholdMax: threshold.maxTempC,
        isAnomaly,
        dataSource: 'SIMULATED',
        sensorHealth: 'NOMINAL',
        recordedAt: now,
      };
      db.sensor_events.push(event);

      // If abnormal, automatically record a hash-chained TEMPERATURE_ALERT event on the batch!
      if (isAnomaly) {
        const existingEvents = db.batch_events.filter((e) => e.batchId === batch.batchId);
        const previousHash =
          existingEvents.length > 0
            ? existingEvents[existingEvents.length - 1].currentHash
            : 'GENESIS_LOCAL_HASH_CHAIN_0000000000000000';
        const notes = `SIMULATED ALERT: Sensor ${sensorId} recorded ${event.temperature}°C (allowed ${threshold.minTempC}°C to ${threshold.maxTempC}°C).`;
        const currentHash = computeBatchEventHash({
          batchId: batch.batchId,
          eventType: 'TEMPERATURE_ALERT',
          actorId: 'SYSTEM_IOT_SIM',
          location: batch.receivingRestaurantName,
          notes,
          timestamp: now,
          previousHash,
        });
        db.batch_events.push({
          id: generateId('BEV'),
          batchId: batch.batchId,
          eventType: 'TEMPERATURE_ALERT',
          actorId: 'SYSTEM_IOT_SIM',
          actorName: 'Cold-Chain Sensor Monitor (SIMULATED)',
          actorRole: req.authUser!.role,
          location: batch.receivingRestaurantName,
          notes,
          metadata: { temperatureC: event.temperature, dataSource: 'SIMULATED' },
          timestamp: now,
          previousHash,
          currentHash,
          chainType: 'LOCAL_SHA256_HASH_CHAIN',
        });
        batch.batchStatus = 'TEMPERATURE_ALERT';
      }

      saveDb();
      res.status(201).json({ sensorEvent: event, anomalyTriggered: isAnomaly });
    }
  );

  app.put(
    '/api/thresholds',
    requireRoles(['ADMIN', 'RESTAURANT', 'SUPPLIER']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const foodCategory = sanitizeText(req.body?.foodCategory, 30).toUpperCase();
      const minTempC = Number(req.body?.minTempC);
      const maxTempC = Number(req.body?.maxTempC);

      const target = db.temp_thresholds.find((t) => t.foodCategory === foodCategory);
      if (
        !target ||
        Number.isNaN(minTempC) ||
        Number.isNaN(maxTempC) ||
        minTempC >= maxTempC ||
        minTempC < -50 ||
        maxTempC > 100
      ) {
        res.status(400).json({ error: 'Valid food category and realistic thresholds (-50°C to 100°C, minTempC < maxTempC) are required.' });
        return;
      }

      target.minTempC = minTempC;
      target.maxTempC = maxTempC;
      saveDb();

      appendAuditLog({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'COLD_CHAIN_THRESHOLD_UPDATED',
        targetType: 'THRESHOLD',
        targetId: foodCategory,
        details: { minTempC, maxTempC },
        ipAddress: getClientIp(req),
      });

      res.json({ thresholds: db.temp_thresholds });
    }
  );

  // ===================== AI FOOD SAFETY INTELLIGENCE =====================
  app.post('/api/ai/copilot', aiLimiter, async (req: AuthenticatedRequest, res: Response) => {
    const question = sanitizeText(req.body?.question, 1000);
    const langRaw = sanitizeText(req.body?.language, 8) as SupportedLanguage;
    const language: SupportedLanguage = VALID_LANGUAGES.includes(langRaw) ? langRaw : 'en';
    const history = Array.isArray(req.body?.history) ? req.body.history : [];

    if (!question) {
      res.status(400).json({ error: 'Please enter a food safety question.' });
      return;
    }

    try {
      const db = getDb();
      const user = resolveAuthUser(req);
      const targetRestId =
        user?.role === 'RESTAURANT' && user.restaurantId
          ? user.restaurantId
          : sanitizeText(req.body?.restaurantId, 40) || 'REST-001';
      const rest = db.restaurants.find((r) => r.id === targetRestId || r.trustId === targetRestId) || db.restaurants[0];
      const workspaceEvidence = rest
        ? {
            restaurantName: rest.name,
            verifiedCredentials: db.credentials
              .filter((c) => c.restaurantId === rest.id)
              .map((c) => ({
                credentialId: c.credentialId,
                type: c.credentialType,
                status: c.status,
                expiryDate: c.expiryDate,
              })),
            sensorAlerts: db.sensor_events
              .filter((s) => s.isAnomaly)
              .slice(-3)
              .map((s) => ({
                sensorId: s.sensorId,
                batchId: s.batchId,
                temperature: s.temperature,
                recordedAt: s.recordedAt,
              })),
            openTasks: db.staff_tasks
              .filter((t) => t.restaurantId === rest.id && t.status !== 'COMPLETED')
              .slice(0, 5)
              .map((t) => ({ title: t.title, priority: t.priority, status: t.status })),
            inspectionNotes: db.inspections
              .filter((i) => i.restaurantId === rest.id)
              .map((i) => ({ date: i.inspectionDate, outcome: i.outcome, violations: i.violations })),
          }
        : undefined;

      const result = await runFoodSafetyCopilot({ question, language, history, workspaceEvidence });
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'AI Copilot request failed.' });
    }
  });

  app.post(
    '/api/ai/hygiene-analysis',
    aiLimiter,
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const user = req.authUser!;
      const restId =
        user.role === 'RESTAURANT' && user.restaurantId
          ? user.restaurantId
          : sanitizeText(req.body?.restaurantId, 60) || 'REST-001';

      const restaurant = db.restaurants.find((r) => r.id === restId || r.trustId === restId);
      if (!restaurant) {
        res.status(404).json({ error: 'Restaurant not found.' });
        return;
      }

      const langRaw = sanitizeText(req.body?.language, 8) as SupportedLanguage;
      const language: SupportedLanguage = VALID_LANGUAGES.includes(langRaw) ? langRaw : 'en';

      const parseOptNum = (v: unknown): number | null => {
        if (v === '' || v === null || v === undefined) return null;
        const n = Number(v);
        return Number.isNaN(n) ? null : n;
      };

      const observationInput: HygieneObservationInput = {
        restaurantId: restaurant.id,
        fridgeTempC: parseOptNum(req.body?.fridgeTempC),
        freezerTempC: parseOptNum(req.body?.freezerTempC),
        kitchenCleanliness: (req.body?.kitchenCleanliness || 'UNKNOWN') as HygieneObservationInput['kitchenCleanliness'],
        foodStoragePractice: (req.body?.foodStoragePractice || 'UNKNOWN') as HygieneObservationInput['foodStoragePractice'],
        pestObservations: (req.body?.pestObservations || 'UNKNOWN') as HygieneObservationInput['pestObservations'],
        staffHygiene: (req.body?.staffHygiene || 'UNKNOWN') as HygieneObservationInput['staffHygiene'],
        cleaningRecordsComplete: (req.body?.cleaningRecordsComplete || 'UNKNOWN') as HygieneObservationInput['cleaningRecordsComplete'],
        trainingStatus: (req.body?.trainingStatus || 'UNKNOWN') as HygieneObservationInput['trainingStatus'],
        wasteManagement: (req.body?.wasteManagement || 'UNKNOWN') as HygieneObservationInput['wasteManagement'],
        expiredStockFound: (req.body?.expiredStockFound || 'UNKNOWN') as HygieneObservationInput['expiredStockFound'],
        notes: sanitizeText(req.body?.notes, 500),
        language,
      };

      const obsId = generateId('OBS');
      const now = new Date().toISOString();
      db.hygiene_observations.unshift({
        ...observationInput,
        id: obsId,
        submittedBy: user.id,
        createdAt: now,
      });

      const analysis = await analyzeHygieneWithGemini(observationInput);

      db.ai_assessments.unshift({
        id: generateId('AI'),
        restaurantId: restaurant.id,
        observationId: obsId,
        assessmentType: 'HYGIENE_RISK',
        result: analysis,
        language,
        modelUsed: analysis.ai_status === 'GEMINI_ENHANCED' ? 'gemini-4-hydrogen' : 'deterministic-rules-v1',
        createdBy: user.id,
        createdAt: now,
      });
      saveDb();

      appendAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: 'AI_HYGIENE_ASSESSMENT',
        targetType: 'RESTAURANT',
        targetId: restaurant.trustId,
        details: {
          riskIndex: analysis.risk_index,
          riskCategory: analysis.risk_category,
          aiStatus: analysis.ai_status,
        },
        ipAddress: getClientIp(req),
      });

      res.json({ observationId: obsId, restaurantName: restaurant.name, analysis });
    }
  );

  app.post(
    '/api/ai/inspection-report',
    aiLimiter,
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN']),
    upload.single('report'),
    async (req: AuthenticatedRequest, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a PDF or image (PNG/JPEG/WebP) inspection report.' });
        return;
      }

      const langRaw = sanitizeText(req.body?.language, 8) as SupportedLanguage;
      const language: SupportedLanguage = VALID_LANGUAGES.includes(langRaw) ? langRaw : 'en';

      try {
        const extraction = await analyzeInspectionDocument({
          fileBuffer: req.file.buffer,
          mimeType: req.file.mimetype,
          fileName: req.file.originalname,
          language,
        });

        const db = getDb();
        db.ai_assessments.unshift({
          id: generateId('AI-PDF'),
          restaurantId: req.authUser!.restaurantId || 'REST-001',
          observationId: null,
          assessmentType: 'INSPECTION_PDF',
          result: extraction,
          language,
          modelUsed: extraction.model,
          createdBy: req.authUser!.id,
          createdAt: new Date().toISOString(),
        });
        saveDb();

        appendAuditLog({
          actorId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'AI_INSPECTION_REPORT_ANALYSED',
          targetType: 'DOCUMENT',
          targetId: req.file.originalname,
          details: { mimeType: req.file.mimetype, sizeBytes: req.file.size },
          ipAddress: getClientIp(req),
        });

        res.json({ fileName: req.file.originalname, extraction });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Document analysis failed.' });
      }
    }
  );

  app.post(
    '/api/ai/compliance-assistant',
    aiLimiter,
    requireRoles(['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN']),
    async (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const restaurant = resolveAuthorizedRestaurant(req);
      if (!restaurant) {
        res.status(404).json({ error: 'Restaurant not found.' });
        return;
      }
      const langRaw = sanitizeText(req.body?.language, 8) as SupportedLanguage;
      const language: SupportedLanguage = VALID_LANGUAGES.includes(langRaw) ? langRaw : 'en';

      const credentials = db.credentials.filter((c) => c.restaurantId === restaurant.id);
      const checklist = db.hygiene_checklist_items.filter((i) => i.restaurantId === restaurant.id);
      const inspections = db.inspections.filter((i) => i.restaurantId === restaurant.id);
      const batches = db.food_batches.filter((b) => b.receivingRestaurantId === restaurant.id);
      const batchIds = new Set(batches.map((b) => b.batchId));
      const sensorEvents = db.sensor_events.filter((s) => batchIds.has(s.batchId));

      const plan = await generateComplianceActionPlan({
        restaurantName: restaurant.name,
        credentials,
        checklist,
        inspections,
        batches,
        sensorEvents,
        language,
      });

      res.json({ restaurantName: restaurant.name, trustId: restaurant.trustId, ...plan });
    }
  );

  app.post('/api/ai/consumer-explain', aiLimiter, async (req: Request, res: Response) => {
    const verification = req.body?.verification as RestaurantVerificationResponse | undefined;
    const langRaw = sanitizeText(req.body?.language, 8) as SupportedLanguage;
    const language: SupportedLanguage = VALID_LANGUAGES.includes(langRaw) ? langRaw : 'en';
    if (!verification || !verification.restaurant) {
      res.status(400).json({ error: 'Verification payload is required.' });
      return;
    }
    try {
      const result = await explainVerificationForConsumer({ verification, language });
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Multilingual explanation failed.' });
    }
  });

  app.get('/api/ai/history', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const user = req.authUser!;
    const list =
      user.role === 'RESTAURANT' && user.restaurantId
        ? db.ai_assessments.filter((a) => a.restaurantId === user.restaurantId)
        : db.ai_assessments;
    res.json({ assessments: list.slice(0, 20) });
  });

  // ===================== ADMIN, SECURITY ANALYTICS & AUDIT =====================
  app.get('/api/admin/overview', requireRoles(['ADMIN']), (_req, res) => {
    const db = getDb();
    const nowMs = Date.now();
    let activeCredentials = 0;
    let expiredCredentials = 0;
    let revokedCredentials = 0;

    for (const c of db.credentials) {
      const st = db.credential_status.find((s) => s.credentialId === c.credentialId);
      const status = st?.currentStatus ?? c.status;
      if (status === 'REVOKED') revokedCredentials += 1;
      else if (status === 'EXPIRED' || Date.parse(c.expiryDate) < nowMs) expiredCredentials += 1;
      else if (status === 'ACTIVE') activeCredentials += 1;
    }

    const sensorAlerts = db.sensor_events.filter((s) => s.isAnomaly);

    res.json({
      kpis: {
        totalRestaurants: db.restaurants.length,
        registeredIssuers: db.issuers.filter((i) => i.approvalStatus === 'APPROVED').length,
        pendingIssuers: db.issuers.filter((i) => i.approvalStatus === 'PENDING').length,
        activeCredentials,
        expiredCredentials,
        revokedCredentials,
        recentVerifications: db.verification_results.length,
        openSecurityAlerts: db.security_alerts.filter((a) => a.status !== 'RESOLVED').length,
        foodBatches: db.food_batches.length,
        simulatedSensorAlerts: sensorAlerts.length,
      },
      issuers: db.issuers.map(sanitizeIssuer),
      restaurants: db.restaurants,
      recentVerifications: db.verification_results.slice(0, 20),
      securityAlerts: db.security_alerts.slice(0, 20),
      foodBatches: db.food_batches,
      sensorAlerts: sensorAlerts.slice(-15).reverse(),
      complaints: db.complaints.slice(0, 15),
    });
  });

  app.patch(
    '/api/admin/issuers/:issuerId/approval',
    requireRoles(['ADMIN']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const issuerId = sanitizeText(req.params.issuerId, 60);
      const approvalStatus = sanitizeText(req.body?.approvalStatus, 20).toUpperCase();
      if (!['APPROVED', 'REVOKED', 'PENDING'].includes(approvalStatus)) {
        res.status(400).json({ error: 'approvalStatus must be APPROVED, PENDING, or REVOKED.' });
        return;
      }

      const issuer = db.issuers.find((i) => i.id === issuerId);
      if (!issuer) {
        res.status(404).json({ error: 'Issuer not found.' });
        return;
      }

      issuer.approvalStatus = approvalStatus as 'APPROVED' | 'PENDING' | 'REVOKED';
      issuer.approvedBy = approvalStatus === 'APPROVED' ? req.authUser!.id : null;
      issuer.approvedAt = approvalStatus === 'APPROVED' ? new Date().toISOString() : null;

      // Activate or suspend linked issuer users & organisation
      const org = db.organisations.find((o) => o.id === issuer.organisationId);
      if (org) {
        org.status = approvalStatus === 'APPROVED' ? 'ACTIVE' : approvalStatus === 'REVOKED' ? 'SUSPENDED' : 'PENDING';
      }
      for (const u of db.users) {
        if (u.issuerId === issuer.id) {
          u.status =
            approvalStatus === 'APPROVED'
              ? 'ACTIVE'
              : approvalStatus === 'REVOKED'
                ? 'SUSPENDED'
                : 'PENDING_APPROVAL';
        }
      }
      saveDb();

      appendAuditLog({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: `ISSUER_${approvalStatus}`,
        targetType: 'ISSUER',
        targetId: issuer.id,
        details: { authorityName: issuer.authorityName, issuerDid: issuer.issuerDid },
        ipAddress: getClientIp(req),
      });

      res.json({ issuer: sanitizeIssuer(issuer) });
    }
  );

  app.get('/api/admin/security-alerts', requireRoles(['ADMIN']), (_req, res) => {
    const db = getDb();
    res.json({ alerts: db.security_alerts });
  });

  app.patch(
    '/api/admin/security-alerts/:alertId',
    requireRoles(['ADMIN']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = getDb();
      const alert = db.security_alerts.find((a) => a.id === req.params.alertId);
      if (!alert) {
        res.status(404).json({ error: 'Security alert not found.' });
        return;
      }
      const nextStatus = sanitizeText(req.body?.status, 20).toUpperCase();
      if (!['OPEN', 'INVESTIGATING', 'RESOLVED'].includes(nextStatus)) {
        res.status(400).json({ error: 'Invalid status.' });
        return;
      }
      alert.status = nextStatus as 'OPEN' | 'INVESTIGATING' | 'RESOLVED';
      alert.resolvedBy = nextStatus === 'RESOLVED' ? req.authUser!.id : null;
      saveDb();

      appendAuditLog({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'SECURITY_ALERT_UPDATED',
        targetType: 'SECURITY_ALERT',
        targetId: alert.eventId,
        details: { status: alert.status },
        ipAddress: getClientIp(req),
      });

      res.json({ alert });
    }
  );

  app.get('/api/admin/audit-logs', requireRoles(['ADMIN']), (_req, res) => {
    const db = getDb();
    // Verify hash chain live
    let chainIntact = true;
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
        chainIntact = false;
        break;
      }
      prev = log.logHash;
    }

    res.json({
      chainIntact,
      totalLogs: db.audit_logs.length,
      logs: [...db.audit_logs].reverse(),
    });
  });

  app.post('/api/admin/run-security-tests', requireRoles(['ADMIN']), (req: AuthenticatedRequest, res: Response) => {
    const report = runLiveSecurityTestSuite();
    appendAuditLog({
      actorId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'SECURITY_TEST_SUITE_EXECUTED',
      targetType: 'SYSTEM',
      targetId: 'CRYPTO_AND_RBAC_SUITE',
      details: { totalTests: report.totalTests, passedCount: report.passedCount, failedCount: report.failedCount },
      ipAddress: getClientIp(req),
    });
    res.json(report);
  });

  app.post('/api/admin/reset-demo', requireRoles(['ADMIN']), (req: AuthenticatedRequest, res: Response) => {
    resetDemoDb();
    appendAuditLog({
      actorId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'DEMO_DATABASE_RESET',
      targetType: 'SYSTEM',
      targetId: 'DEMO_SEED',
      details: { message: 'Restored fresh sandbox baseline state.' },
      ipAddress: getClientIp(req),
    });
    res.json({ success: true, message: 'Sandbox database reset to fresh Sample Kitchen (BFS-001) baseline.' });
  });

  // Register Bharat FoodSafe 3.0 expansion routes (Graph, Recalls, Operations, Evidence Locker, Digital Twin, Vision, 7-Doc OCR, Discovery, Allergens)
  registerFoodSafe3Routes(app, {
    requireAuth,
    requireRoles,
    resolveAuthUser,
    upload,
    aiLimiter,
    sanitizeText,
    getClientIp,
  });

  // Register ChainForge Live Sethu Platform Integration routes
  registerSethuRoutes(app, {
    requireAuth,
    requireRoles,
    resolveAuthUser,
    sanitizeText,
    getClientIp,
  });

  // Multer & API error handler
  app.use((err: Error & { status?: number; statusCode?: number; code?: string }, _req: Request, res: Response, _next: NextFunction) => {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Uploaded file exceeds the 6 MB maximum size limit.' });
      return;
    }
    const candidateStatus = err.status ?? err.statusCode;
    const status = typeof candidateStatus === 'number' && candidateStatus >= 400 && candidateStatus < 500 ? candidateStatus : 400;
    res.status(status).json({ error: err.message || 'Invalid request.' });
  });

  // ===================== VITE DEV / STATIC PROD =====================
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bharat FoodSafe server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Bharat FoodSafe server:', err);
  process.exit(1);
});
