import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  ChecklistItem,
  DocumentExtractionResult,
  DocumentIntelligenceType,
  EvidenceClassification,
  EvidenceTag,
  FoodBatch,
  FoodRecallRecord,
  HygieneObservationInput,
  InspectionRecord,
  KitchenVisionObservationResult,
  RestaurantVerificationResponse,
  SensorEvent,
  StaffTask,
  StructuredHygieneRiskResult,
  SupportedLanguage,
  VerifiableCredential,
} from '../shared/types.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  hi: 'Hindi (Devanagari script, clear everyday language)',
  kn: 'Kannada (Kannada script, clear everyday language)',
  ta: 'Tamil (Tamil script, clear everyday language)',
  te: 'Telugu (Telugu script, clear everyday language)',
};

export const EVIDENCE_CLASS_LABELS: Record<EvidenceClassification, string> = {
  A_CRYPTO_VERIFIED_CREDENTIAL: 'A · Cryptographically Verified Credential',
  B_AUTHORITATIVE_EXTERNAL_RECORD: 'B · Authoritative External Record',
  C_OFFICIAL_DOCUMENT_DERIVED: 'C · Official Document-Derived Information',
  D_RESTAURANT_SUBMITTED: 'D · Restaurant-Submitted Information',
  E_SENSOR_GENERATED: 'E · Sensor-Generated Information (SIMULATED)',
  F_AI_INFERENCE: 'F · AI-Generated Inference',
  G_UNVERIFIED_USER_REPORT: 'G · Unverified User Report',
};

export const TRUSTED_FOOD_SAFETY_REFERENCES = [
  {
    id: 'REF-FSSAI-SCH4-V',
    title: 'FSSAI Food Safety and Standards (Licensing and Registration of Food Businesses) Regulations, 2011 — Schedule 4, Part V',
    section: 'Schedule 4, Part V (Sanitary & Hygienic Requirements for Catering)',
    documentDate: '2011 (Consolidated Updates)',
    topic: 'General Hygienic and Sanitary Practices for Catering / Food Service Establishments',
    excerpt:
      'Cold storage for chilled high-risk foods should be maintained at 4°C or below (typically 0°C–4°C); frozen foods at -18°C or below; hot holding above 60°C. Raw and cooked foods must be physically segregated with dedicated utensils/chopping boards. Food handlers must maintain clean uniforms, hair restraints, trimmed nails, and medical fitness records. Potable water must be tested periodically, waste bins must be covered and foot-operated, and pest control logs must be maintained.',
  },
  {
    id: 'REF-FSSAI-FOSTAC',
    title: 'FSSAI FoSTaC (Food Safety Training and Certification) Programme Guidelines',
    section: 'Food Safety Supervisor (FSS) Ratio & Renewal Guidance',
    documentDate: '2017–2025 Guidelines',
    topic: 'Food Safety Supervisor Training Requirements',
    excerpt:
      'Every licensed food business premises should designate at least one trained and certified Food Safety Supervisor (FSS) per 25 food handlers per shift, with periodic refresher training when certificates expire.',
  },
  {
    id: 'REF-HACCP-CODEX',
    title: 'Codex Alimentarius — General Principles of Food Hygiene (CXC 1-1969) & HACCP System',
    section: 'Hazard Analysis & Critical Control Points (CCPs)',
    documentDate: 'Revised 2022',
    topic: 'Hazard Analysis and Critical Control Points (HACCP)',
    excerpt:
      'Critical Control Points (CCPs) in catering include receiving temperature checks, cold-chain storage monitoring, cooking core temperatures (e.g. >= 75°C for poultry/reheating), rapid cooling through the temperature danger zone (5°C–60°C), and FIFO/FEFO stock rotation with documented corrective actions.',
  },
  {
    id: 'REF-FSSAI-HYGIENE-RATING',
    title: 'FSSAI Hygiene Rating Scheme — Guidance Overview',
    section: 'Hygiene Rating Audit Checklist & Display Norms',
    documentDate: '2021–2025 Scheme Guidance',
    topic: 'Inspection Readiness & Hygiene Documentation',
    excerpt:
      'Audit readiness depends on verifiable daily temperature logs, pest control agency records, cleaning & sanitisation schedules, valid food business licence display, potable water testing reports, and active FoSTaC supervisor certificates.',
  },
  {
    id: 'REF-WHO-FIVE-KEYS',
    title: 'World Health Organization (WHO) — Five Keys to Safer Food Manual',
    section: 'Sections 1–5 (Clean, Separate, Cook, Safe Temperatures, Safe Water)',
    documentDate: 'WHO Manual',
    topic: 'Core Kitchen Hygiene & Handwashing Practices',
    excerpt:
      'Key 1: Keep clean (wash hands thoroughly with soap before handling food and after toilet/waste contact). Key 2: Separate raw and cooked foods. Key 3: Cook thoroughly (>= 70°C–75°C core). Key 4: Keep food at safe temperatures (< 5°C or > 60°C). Key 5: Use safe water and raw materials.',
  },
  {
    id: 'REF-FSSAI-ALLERGEN-2020',
    title: 'FSSAI Food Safety and Standards (Labelling and Display) Regulations, 2020',
    section: 'Menu Allergen & Nutritional Information Disclosure',
    documentDate: '2020 (Amended 2022)',
    topic: 'Allergen Disclosure for Food Service Establishments',
    excerpt:
      'Major allergens requiring clear disclosure include cereals containing gluten, crustacea, milk & milk products, eggs, fish, groundnuts/peanuts, tree nuts, soybeans, and sulphites. Cross-contact warnings must be transparent when shared utensils or fryers are used.',
  },
];

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable Gemini AI responses.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/PERMISSION_DENIED|API_KEY_INVALID|403|400/i.test(message) && /key/i.test(message)) {
    return 'Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.';
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(message)) {
    return 'Gemini API quota temporarily exceeded (429). Please wait briefly or check your billing quota in Settings > Secrets.';
  }
  if (/NOT_FOUND|404/i.test(message)) {
    return `Requested Gemini model (${GEMINI_MODEL}) returned 404. Verify model availability.`;
  }
  return `Gemini AI service error: ${message}`;
}

/**
 * DETERMINISTIC HYGIENE RISK ENGINE
 * Transparent, auditable rule-based scoring separated from AI narrative generation.
 * Never claims to be an official FSSAI score or validated clinical probability.
 */
export function evaluateDeterministicHygieneRisk(
  input: HygieneObservationInput
): StructuredHygieneRiskResult {
  const language: SupportedLanguage = input.language ?? 'en';
  const observations: string[] = [];
  const risk_factors: StructuredHygieneRiskResult['risk_factors'] = [];
  const recommendations: string[] = [];
  const priority_actions: StructuredHygieneRiskResult['priority_actions'] = [];
  const evidence: string[] = [];
  const limitations: string[] = [
    'This risk index is an internal operational decision-support indicator based on self-reported observations, NOT an official FSSAI inspection score or scientifically validated probability of foodborne illness.',
  ];

  let answeredDimensions = 0;
  let totalPoints = 0;

  // 1. Refrigerator temperature
  if (input.fridgeTempC !== null && !Number.isNaN(input.fridgeTempC)) {
    answeredDimensions += 1;
    observations.push(`Chiller / refrigerator temperature reported at ${input.fridgeTempC}°C.`);
    evidence.push(`Refrigerator temperature = ${input.fridgeTempC}°C (Reference threshold: 0°C to 4°C per Schedule 4 Part V).`);
    if (input.fridgeTempC > 8) {
      totalPoints += 28;
      risk_factors.push({
        factor: 'Severe Cold-Chain Temperature Breach (> 8°C)',
        severity: 'CRITICAL',
        rule_triggered: 'RULE_TEMP_FRIDGE_GT_8C',
        points: 28,
        evidence: `Reported chiller reading ${input.fridgeTempC}°C exceeds safe 4°C ceiling by ${(input.fridgeTempC - 4).toFixed(1)}°C.`,
      });
      recommendations.push('Immediately inspect high-risk dairy, meat, and cooked foods stored in the chiller; discard items held above 5°C for over 2 hours.');
      priority_actions.push({
        priority: 'IMMEDIATE',
        action: 'Quarantine high-risk chiller stock and service refrigeration compressor/door gasket.',
        evidence: `Chiller reading ${input.fridgeTempC}°C`,
        rationale: 'Temperatures above 5°C enter the bacterial danger zone (5°C–60°C).',
      });
    } else if (input.fridgeTempC > 4) {
      totalPoints += 16;
      risk_factors.push({
        factor: 'Elevated Chiller Temperature (> 4°C)',
        severity: 'HIGH',
        rule_triggered: 'RULE_TEMP_FRIDGE_GT_4C',
        points: 16,
        evidence: `Reported chiller reading ${input.fridgeTempC}°C is above the 4°C guideline.`,
      });
      recommendations.push('Adjust refrigerator thermostat to 2°C–4°C and verify with a calibrated probe thermometer.');
      priority_actions.push({
        priority: 'HIGH',
        action: 'Recalibrate chiller thermostat and log temperature every 2 hours until stabilised below 4°C.',
        evidence: `Chiller reading ${input.fridgeTempC}°C`,
        rationale: 'Schedule 4 Part V specifies chilled storage at or below 4°C.',
      });
    }
  } else {
    limitations.push('Refrigerator temperature was not provided; cold-storage risk could not be verified.');
  }

  // 2. Freezer temperature
  if (input.freezerTempC !== null && !Number.isNaN(input.freezerTempC)) {
    answeredDimensions += 1;
    observations.push(`Deep freezer temperature reported at ${input.freezerTempC}°C.`);
    evidence.push(`Freezer temperature = ${input.freezerTempC}°C (Reference threshold: <= -18°C).`);
    if (input.freezerTempC > -12) {
      totalPoints += 20;
      risk_factors.push({
        factor: 'Deep Freezer Above -12°C (Partial Thaw Risk)',
        severity: 'HIGH',
        rule_triggered: 'RULE_TEMP_FREEZER_GT_NEG12C',
        points: 20,
        evidence: `Freezer reported at ${input.freezerTempC}°C vs <= -18°C target.`,
      });
      recommendations.push('Inspect frozen stock for thaw/refreeze ice crystals and schedule urgent freezer maintenance.');
      priority_actions.push({
        priority: 'IMMEDIATE',
        action: 'Check frozen inventory integrity and prevent refreezing thawed items.',
        evidence: `Freezer reading ${input.freezerTempC}°C`,
        rationale: 'Freezer temperatures above -12°C compromise frozen preservation.',
      });
    } else if (input.freezerTempC > -18) {
      totalPoints += 10;
      risk_factors.push({
        factor: 'Deep Freezer Above -18°C Guideline',
        severity: 'MEDIUM',
        rule_triggered: 'RULE_TEMP_FREEZER_GT_NEG18C',
        points: 10,
        evidence: `Freezer reported at ${input.freezerTempC}°C (target <= -18°C).`,
      });
      recommendations.push('Defrost evaporator coils and lower freezer setpoint to -18°C or colder.');
    }
  } else {
    limitations.push('Freezer temperature was not provided.');
  }

  // 3. Kitchen cleanliness
  if (input.kitchenCleanliness !== 'UNKNOWN') {
    answeredDimensions += 1;
    observations.push(`Kitchen cleanliness assessed as ${input.kitchenCleanliness}.`);
    evidence.push(`Kitchen cleanliness = ${input.kitchenCleanliness}`);
    if (input.kitchenCleanliness === 'POOR') {
      totalPoints += 20;
      risk_factors.push({
        factor: 'Poor Kitchen Sanitation Condition',
        severity: 'HIGH',
        rule_triggered: 'RULE_CLEANLINESS_POOR',
        points: 20,
        evidence: 'Self-reported kitchen cleanliness marked POOR.',
      });
      recommendations.push('Perform deep degreasing and food-grade sanitisation of all prep tables, drains, and hoods before next service.');
      priority_actions.push({
        priority: 'IMMEDIATE',
        action: 'Execute full kitchen deep-clean and supervisor sign-off prior to food preparation.',
        evidence: 'Kitchen cleanliness = POOR',
        rationale: 'Grease and debris buildup harbours pathogens and attracts pests.',
      });
    } else if (input.kitchenCleanliness === 'NEEDS_ATTENTION') {
      totalPoints += 10;
      risk_factors.push({
        factor: 'Kitchen Cleanliness Needs Attention',
        severity: 'MEDIUM',
        rule_triggered: 'RULE_CLEANLINESS_NEEDS_ATTENTION',
        points: 10,
        evidence: 'Kitchen cleanliness reported as NEEDS_ATTENTION.',
      });
      recommendations.push('Reinforce shift-end cleaning checklists for high-touch prep surfaces and floor drains.');
    }
  }

  // 4. Food storage practices
  if (input.foodStoragePractice !== 'UNKNOWN') {
    answeredDimensions += 1;
    observations.push(`Food storage segregation reported as ${input.foodStoragePractice}.`);
    evidence.push(`Food storage = ${input.foodStoragePractice}`);
    if (input.foodStoragePractice === 'UNSEGREGATED') {
      totalPoints += 20;
      risk_factors.push({
        factor: 'Raw & Cooked Foods Unsegregated (Cross-Contamination Risk)',
        severity: 'CRITICAL',
        rule_triggered: 'RULE_STORAGE_UNSEGREGATED',
        points: 20,
        evidence: 'Food storage reported as UNSEGREGATED.',
      });
      recommendations.push('Physically separate raw meats/poultry on bottom shelves below ready-to-eat items and label all containers with dates.');
      priority_actions.push({
        priority: 'IMMEDIATE',
        action: 'Reorganise chiller shelves immediately: ready-to-eat on top, raw meats sealed on bottom.',
        evidence: 'Storage = UNSEGREGATED',
        rationale: 'Prevents drip-based cross-contamination under HACCP & Schedule 4.',
      });
    } else if (input.foodStoragePractice === 'PARTIAL') {
      totalPoints += 9;
      risk_factors.push({
        factor: 'Incomplete Food Labelling or Segregation',
        severity: 'MEDIUM',
        rule_triggered: 'RULE_STORAGE_PARTIAL',
        points: 9,
        evidence: 'Food storage reported as PARTIAL.',
      });
      recommendations.push('Apply FIFO/FEFO date-of-opening labels to all decanted ingredients and covered containers.');
    }
  }

  // 5. Pest observations
  if (input.pestObservations !== 'UNKNOWN') {
    answeredDimensions += 1;
    observations.push(`Pest observation status: ${input.pestObservations}.`);
    evidence.push(`Pest observations = ${input.pestObservations}`);
    if (input.pestObservations === 'ACTIVE_INFESTATION') {
      totalPoints += 30;
      risk_factors.push({
        factor: 'Active Pest Activity Observed',
        severity: 'CRITICAL',
        rule_triggered: 'RULE_PEST_ACTIVE',
        points: 30,
        evidence: 'Active pest infestation reported on premises.',
      });
      recommendations.push('Engage a licensed pest-control service immediately, seal entry gaps, and inspect exposed dry stock for contamination.');
      priority_actions.push({
        priority: 'IMMEDIATE',
        action: 'Halt open food exposure in affected zone and initiate licensed pest remediation.',
        evidence: 'Pest observations = ACTIVE_INFESTATION',
        rationale: 'Active pests present direct biological contamination risk.',
      });
    } else if (input.pestObservations === 'MINOR_SIGNS') {
      totalPoints += 14;
      risk_factors.push({
        factor: 'Minor Signs of Pest Presence',
        severity: 'HIGH',
        rule_triggered: 'RULE_PEST_MINOR',
        points: 14,
        evidence: 'Minor pest indicators reported.',
      });
      recommendations.push('Audit door sweeps, drain mesh covers, and schedule preventive pest-control inspection.');
      priority_actions.push({
        priority: 'HIGH',
        action: 'Inspect entry points and log preventive pest-control treatment within 48 hours.',
        evidence: 'Pest observations = MINOR_SIGNS',
        rationale: 'Early intervention prevents full infestation.',
      });
    }
  }

  // 6. Staff hygiene
  if (input.staffHygiene !== 'UNKNOWN') {
    answeredDimensions += 1;
    observations.push(`Food handler hygiene status: ${input.staffHygiene}.`);
    evidence.push(`Staff hygiene = ${input.staffHygiene}`);
    if (input.staffHygiene === 'NON_COMPLIANT') {
      totalPoints += 18;
      risk_factors.push({
        factor: 'Food Handler Personal Hygiene Non-Compliance',
        severity: 'HIGH',
        rule_triggered: 'RULE_STAFF_HYGIENE_NON_COMPLIANT',
        points: 18,
        evidence: 'Staff hygiene reported as NON_COMPLIANT.',
      });
      recommendations.push('Enforce handwashing protocol, clean aprons, hairnets, and medical fitness verification before shift entry.');
    } else if (input.staffHygiene === 'MINOR_GAPS') {
      totalPoints += 8;
      risk_factors.push({
        factor: 'Minor Staff Hygiene Gaps',
        severity: 'MEDIUM',
        rule_triggered: 'RULE_STAFF_HYGIENE_GAPS',
        points: 8,
        evidence: 'Staff hygiene reported as MINOR_GAPS.',
      });
      recommendations.push('Conduct a 10-minute shift briefing on glove usage, handwashing stations, and hair restraints.');
    }
  }

  // 7. Cleaning records
  if (input.cleaningRecordsComplete !== 'UNKNOWN') {
    answeredDimensions += 1;
    observations.push(`Cleaning & sanitisation logs: ${input.cleaningRecordsComplete}.`);
    evidence.push(`Cleaning records = ${input.cleaningRecordsComplete}`);
    if (input.cleaningRecordsComplete === 'MISSING') {
      totalPoints += 12;
      risk_factors.push({
        factor: 'Missing Cleaning & Sanitisation Documentation',
        severity: 'MEDIUM',
        rule_triggered: 'RULE_CLEANING_RECORDS_MISSING',
        points: 12,
        evidence: 'Cleaning records reported as MISSING.',
      });
      recommendations.push('Establish daily signed cleaning logs covering prep areas, chillers, and washrooms.');
      priority_actions.push({
        priority: 'MEDIUM',
        action: 'Reinstate daily supervisor-signed cleaning schedule logs.',
        evidence: 'Cleaning records = MISSING',
        rationale: 'Documentation is mandatory for Schedule 4 inspection readiness.',
      });
    } else if (input.cleaningRecordsComplete === 'INCOMPLETE') {
      totalPoints += 6;
      risk_factors.push({
        factor: 'Incomplete Cleaning Logs',
        severity: 'LOW',
        rule_triggered: 'RULE_CLEANING_RECORDS_INCOMPLETE',
        points: 6,
        evidence: 'Cleaning records reported as INCOMPLETE.',
      });
      recommendations.push('Review missed shift entries with kitchen supervisors.');
    }
  }

  // 8. Training status
  if (input.trainingStatus !== 'UNKNOWN') {
    answeredDimensions += 1;
    observations.push(`Food handler training status: ${input.trainingStatus}.`);
    evidence.push(`Training status = ${input.trainingStatus}`);
    if (input.trainingStatus === 'NONE') {
      totalPoints += 14;
      risk_factors.push({
        factor: 'No Certified Food Safety Supervisor Reported',
        severity: 'HIGH',
        rule_triggered: 'RULE_TRAINING_NONE',
        points: 14,
        evidence: 'Training status reported as NONE.',
      });
      recommendations.push('Enrol at least one shift supervisor in a recognised Food Safety Supervisor (FoSTaC-aligned) training programme.');
    } else if (input.trainingStatus === 'PARTIAL_OR_EXPIRING') {
      totalPoints += 7;
      risk_factors.push({
        factor: 'Expiring or Partial Staff Training Coverage',
        severity: 'MEDIUM',
        rule_triggered: 'RULE_TRAINING_PARTIAL',
        points: 7,
        evidence: 'Training status reported as PARTIAL_OR_EXPIRING.',
      });
      recommendations.push('Schedule refresher training for expiring supervisor certificates.');
    }
  }

  // 9. Waste management
  if (input.wasteManagement !== 'UNKNOWN') {
    answeredDimensions += 1;
    observations.push(`Waste management status: ${input.wasteManagement}.`);
    evidence.push(`Waste management = ${input.wasteManagement}`);
    if (input.wasteManagement === 'OVERFLOWING_OR_OPEN') {
      totalPoints += 12;
      risk_factors.push({
        factor: 'Open or Overflowing Kitchen Waste Bins',
        severity: 'MEDIUM',
        rule_triggered: 'RULE_WASTE_OPEN',
        points: 12,
        evidence: 'Waste management reported as OVERFLOWING_OR_OPEN.',
      });
      recommendations.push('Use foot-operated covered bins lined with liners and empty before 75% capacity.');
    }
  }

  // 10. Expired stock
  if (input.expiredStockFound !== 'UNKNOWN') {
    answeredDimensions += 1;
    observations.push(`Expired stock inspection: ${input.expiredStockFound}.`);
    evidence.push(`Expired stock = ${input.expiredStockFound}`);
    if (input.expiredStockFound === 'EXPIRED_PRESENT') {
      totalPoints += 24;
      risk_factors.push({
        factor: 'Expired Food Stock Present in Kitchen / Storage',
        severity: 'CRITICAL',
        rule_triggered: 'RULE_EXPIRED_STOCK_PRESENT',
        points: 24,
        evidence: 'Expired stock reported as EXPIRED_PRESENT.',
      });
      recommendations.push('Remove and discard all expired ingredients immediately and implement daily FEFO expiry checks.');
      priority_actions.push({
        priority: 'IMMEDIATE',
        action: 'Segregate and dispose of all expired stock immediately with disposal log entry.',
        evidence: 'Expired stock = EXPIRED_PRESENT',
        rationale: 'Serving expired ingredients poses acute food safety and legal compliance risks.',
      });
    } else if (input.expiredStockFound === 'NEAR_EXPIRY') {
      totalPoints += 8;
      risk_factors.push({
        factor: 'Stock Approaching Expiry Without Rotation Alert',
        severity: 'LOW',
        rule_triggered: 'RULE_NEAR_EXPIRY_STOCK',
        points: 8,
        evidence: 'Near-expiry stock noted.',
      });
      recommendations.push('Prioritise FEFO rotation or mark near-expiry items for supervised clearance.');
    }
  }

  if (input.notes?.trim()) {
    observations.push(`Additional notes: ${input.notes.trim()}`);
  }

  // Confidence & insufficient data guard
  let confidence: StructuredHygieneRiskResult['confidence'] = 'HIGH';
  if (answeredDimensions < 4) {
    confidence = 'LOW';
    limitations.push(
      `Insufficient observations provided (${answeredDimensions}/10 parameters supplied). Submit at least 4 core hygiene parameters (including chiller temperature, storage, and pest status) for a reliable operational risk review.`
    );
  } else if (answeredDimensions < 8) {
    confidence = 'MEDIUM';
    limitations.push(
      `${10 - answeredDimensions} of 10 observation fields were left unreported; missing checks may conceal unmeasured risks.`
    );
  }

  const risk_index = Math.min(100, Math.max(0, totalPoints));

  let risk_category: StructuredHygieneRiskResult['risk_category'] = 'LOW';
  if (answeredDimensions < 4) {
    risk_category = 'INSUFFICIENT_DATA';
  } else if (risk_index >= 60 || risk_factors.some((f) => f.severity === 'CRITICAL')) {
    risk_category = risk_index >= 70 ? 'CRITICAL' : 'HIGH';
  } else if (risk_index >= 35) {
    risk_category = 'HIGH';
  } else if (risk_index >= 15) {
    risk_category = 'MODERATE';
  } else {
    risk_category = 'LOW';
  }

  if (recommendations.length === 0 && answeredDimensions >= 4) {
    recommendations.push(
      'Maintain current daily temperature logging, FIFO labelling, and Schedule 4 hygiene checklists.'
    );
  }

  const deterministic_summary =
    risk_category === 'INSUFFICIENT_DATA'
      ? `Insufficient data (${answeredDimensions}/10 fields supplied) to assign a full risk tier. Preliminary deterministic score: ${risk_index}/100.`
      : `Deterministic rule engine evaluated ${answeredDimensions}/10 hygiene indicators and triggered ${risk_factors.length} risk rule(s), yielding an operational risk index of ${risk_index}/100 (${risk_category}, confidence: ${confidence}).`;

  return {
    risk_index,
    risk_category,
    confidence,
    observations,
    risk_factors,
    recommendations,
    priority_actions,
    evidence,
    limitations,
    deterministic_summary,
    ai_status: 'DETERMINISTIC_ONLY_AI_ERROR',
    disclaimer:
      'Operational risk assessment only. Not an official FSSAI hygiene rating, regulatory determination, or scientifically validated illness probability.',
    language,
  };
}

export async function analyzeHygieneWithGemini(
  input: HygieneObservationInput
): Promise<StructuredHygieneRiskResult> {
  const deterministic = evaluateDeterministicHygieneRisk(input);
  const langLabel = LANGUAGE_LABELS[deterministic.language] ?? LANGUAGE_LABELS.en;

  try {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        'You are the Bharat FoodSafe AI Hygiene Advisor.',
        `Respond in ${langLabel}.`,
        'Given the deterministic rule-based hygiene evaluation below, provide a clear, practical explanation and tailored recommendations grounded in FSSAI Schedule 4 Part V and HACCP principles.',
        'STRICT RULES:',
        '1. Do NOT change or override the deterministic risk_index or risk_category.',
        '2. Never claim this is an official FSSAI score, regulatory approval, or clinical probability of illness.',
        '3. Tie every recommendation explicitly to the supplied evidence.',
        '4. If risk_category is INSUFFICIENT_DATA, clearly explain which missing observations are needed.',
        '',
        'DETERMINISTIC_EVALUATION_JSON:',
        JSON.stringify(deterministic, null, 2),
      ].join('\n'),
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            ai_narrative: {
              type: Type.STRING,
              description: 'Concise 3-5 sentence plain-language interpretation of the deterministic risk assessment in the requested language.',
            },
            enhanced_recommendations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Up to 5 actionable, evidence-linked hygiene recommendations in the requested language.',
            },
            additional_limitations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Any notable data gaps or caveats.',
            },
          },
          required: ['ai_narrative', 'enhanced_recommendations'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      ai_narrative?: string;
      enhanced_recommendations?: string[];
      additional_limitations?: string[];
    };

    return {
      ...deterministic,
      ai_narrative: parsed.ai_narrative ?? deterministic.deterministic_summary,
      recommendations:
        Array.isArray(parsed.enhanced_recommendations) && parsed.enhanced_recommendations.length > 0
          ? parsed.enhanced_recommendations
          : deterministic.recommendations,
      limitations: [
        ...deterministic.limitations,
        ...(Array.isArray(parsed.additional_limitations) ? parsed.additional_limitations : []),
      ],
      ai_status: 'GEMINI_ENHANCED',
    };
  } catch (err) {
    return {
      ...deterministic,
      ai_status: 'DETERMINISTIC_ONLY_AI_ERROR',
      ai_error: formatGeminiError(err),
    };
  }
}

export async function runFoodSafetyCopilot(params: {
  question: string;
  language: SupportedLanguage;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  workspaceEvidence?: {
    restaurantName?: string;
    verifiedCredentials?: Array<{ credentialId: string; type: string; status: string; expiryDate: string }>;
    sensorAlerts?: Array<{ sensorId: string; batchId: string; temperature: number; recordedAt: string }>;
    openTasks?: Array<{ title: string; priority: string; status: string }>;
    inspectionNotes?: Array<{ date: string; outcome: string; violations: string[] }>;
  };
}): Promise<{
  answer: string;
  keyTakeaways: string[];
  sources: Array<{ id: string; title: string; section?: string; documentDate?: string; relevance: string }>;
  evidenceTags: EvidenceTag[];
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  limitations: string[];
  disclaimer: string;
  language: SupportedLanguage;
  model: string;
  generatedAt: string;
}> {
  const ai = getGeminiClient();
  const langLabel = LANGUAGE_LABELS[params.language] ?? LANGUAGE_LABELS.en;
  const generatedAt = new Date().toISOString();

  const historyText = (params.history ?? [])
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${m.text}`)
    .join('\n');

  const refBlock = TRUSTED_FOOD_SAFETY_REFERENCES.map(
    (r) =>
      `[${r.id}] ${r.title} | Section: ${r.section} | Date: ${r.documentDate}\nTopic: ${r.topic}\nReference Excerpt: ${r.excerpt}`
  ).join('\n\n');

  const workspaceBlock = params.workspaceEvidence
    ? `\nEVIDENCE-LABELLED WORKSPACE CONTEXT (NEVER CONFLATE VERIFIED CREDENTIALS WITH SIMULATED SENSORS OR SELF-REPORTS):\n${JSON.stringify(
        params.workspaceEvidence,
        null,
        2
      )}\n`
    : '';

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        'TRUSTED REGULATORY REFERENCE KNOWLEDGE BASE (Evidence Class C):',
        refBlock,
        workspaceBlock,
        historyText ? `RECENT CONVERSATION:\n${historyText}\n` : '',
        `USER QUESTION: ${params.question}`,
      ].join('\n'),
      config: {
        systemInstruction: [
          'You are the Bharat FoodSafe Evidence-Aware AI Food Safety Copilot for Indian restaurants, inspectors, and consumers.',
          `Respond clearly in ${langLabel}.`,
          'EVIDENCE-AWARE RULE: Explicitly distinguish between (A) Cryptographically Verified Credentials, (C) Official Document-Derived Regulatory Guidance, (D) Restaurant-Submitted Tasks/Observations, (E) Simulated Sensor Telemetry, and (F) Your AI-Generated Recommendations.',
          'Ground regulatory answers strictly in the provided FSSAI Schedule 4, FoSTaC, WHO Five Keys, Allergen Labelling 2020, and Codex HACCP references with source ID and section.',
          'If the knowledge base does not contain an answer, say so explicitly — NEVER fabricate regulations or official requirements.',
          'Never claim your answer is an official FSSAI ruling or that a restaurant is guaranteed safe.',
        ].join(' '),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: {
              type: Type.STRING,
              description: 'Clear, helpful, evidence-grounded response in the requested language.',
            },
            keyTakeaways: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3 to 5 concise bullet takeaways.',
            },
            confidence: {
              type: Type.STRING,
              description: 'HIGH, MEDIUM, or LOW based on how directly the knowledge base/records answer the question.',
            },
            limitations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Explicit limits of what the available evidence can and cannot establish.',
            },
            sources: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  title: { type: Type.STRING },
                  section: { type: Type.STRING },
                  documentDate: { type: Type.STRING },
                  relevance: { type: Type.STRING },
                },
                required: ['id', 'title', 'relevance'],
              },
            },
          },
          required: ['answer', 'keyTakeaways', 'sources', 'confidence', 'limitations'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      answer: string;
      keyTakeaways: string[];
      confidence?: string;
      limitations?: string[];
      sources: Array<{ id: string; title: string; section?: string; documentDate?: string; relevance: string }>;
    };

    const evidenceTags: EvidenceTag[] = [
      {
        classification: 'F_AI_INFERENCE',
        label: EVIDENCE_CLASS_LABELS.F_AI_INFERENCE,
        source: `Gemini (${GEMINI_MODEL}) Synthesis`,
        verificationStatus: 'AI Advisory — Requires Human Review',
        timestamp: generatedAt,
      },
    ];
    if (Array.isArray(parsed.sources) && parsed.sources.length > 0) {
      evidenceTags.unshift({
        classification: 'C_OFFICIAL_DOCUMENT_DERIVED',
        label: EVIDENCE_CLASS_LABELS.C_OFFICIAL_DOCUMENT_DERIVED,
        source: parsed.sources.map((s) => s.id).join(', '),
        verificationStatus: 'Cited from Curated FSSAI / WHO / Codex Knowledge Base',
        timestamp: generatedAt,
      });
    }
    if (params.workspaceEvidence?.verifiedCredentials?.length) {
      evidenceTags.unshift({
        classification: 'A_CRYPTO_VERIFIED_CREDENTIAL',
        label: EVIDENCE_CLASS_LABELS.A_CRYPTO_VERIFIED_CREDENTIAL,
        source: `${params.workspaceEvidence.verifiedCredentials.length} Demo Ed25519 Credential(s)`,
        verificationStatus: 'Verified in Demo Adapter',
        timestamp: generatedAt,
      });
    }
    if (params.workspaceEvidence?.sensorAlerts?.length) {
      evidenceTags.push({
        classification: 'E_SENSOR_GENERATED',
        label: EVIDENCE_CLASS_LABELS.E_SENSOR_GENERATED,
        source: `${params.workspaceEvidence.sensorAlerts.length} Simulated Chiller Telemetry Event(s)`,
        verificationStatus: 'SIMULATED Sensor Feed',
        timestamp: generatedAt,
      });
    }

    const confRaw = (parsed.confidence ?? 'MEDIUM').toUpperCase();
    const confidence: 'HIGH' | 'MEDIUM' | 'LOW' =
      confRaw === 'HIGH' ? 'HIGH' : confRaw === 'LOW' ? 'LOW' : 'MEDIUM';

    return {
      answer: parsed.answer || 'No response generated.',
      keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways : [],
      sources: Array.isArray(parsed.sources) ? parsed.sources : [],
      evidenceTags,
      confidence,
      limitations: Array.isArray(parsed.limitations) && parsed.limitations.length > 0
        ? parsed.limitations
        : ['Guidance is grounded in reference excerpts and workspace context; consult official FSSAI FoSCoS portals for binding legal decisions.'],
      disclaimer:
        'Evidence-Aware AI educational guidance grounded in food safety references. Never replaces official FSSAI regulatory rulings.',
      language: params.language,
      model: GEMINI_MODEL,
      generatedAt,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export async function analyzeInspectionDocument(params: {
  fileBuffer: Buffer;
  mimeType: string;
  fileName: string;
  language: SupportedLanguage;
}): Promise<{
  inspection_date: string;
  restaurant_name: string;
  observations: string[];
  violations: string[];
  corrective_actions: string[];
  compliance_deadlines: string[];
  relevant_document_pages: string[];
  summary: string;
  extraction_confidence: 'LOW' | 'MEDIUM' | 'HIGH';
  limitations: string[];
  disclaimer: string;
  model: string;
}> {
  const ai = getGeminiClient();
  const langLabel = LANGUAGE_LABELS[params.language] ?? LANGUAGE_LABELS.en;

  const base64Data = params.fileBuffer.toString('base64');

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: base64Data,
            },
          },
          {
            text: [
              `Analyse the attached food-safety inspection document (${params.fileName}).`,
              `Output your structured extraction in ${langLabel}.`,
              'STRICT RULES:',
              '1. Extract ONLY facts actually visible in the document. Do NOT invent inspection findings, licence numbers, dates, or legal violations.',
              '2. If a field is not present or illegible in the document, explicitly state "Not stated in document" or return an empty array and list it in limitations.',
              '3. Note the relevant page numbers or sections where findings appear.',
            ].join('\n'),
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            inspection_date: { type: Type.STRING },
            restaurant_name: { type: Type.STRING },
            observations: { type: Type.ARRAY, items: { type: Type.STRING } },
            violations: { type: Type.ARRAY, items: { type: Type.STRING } },
            corrective_actions: { type: Type.ARRAY, items: { type: Type.STRING } },
            compliance_deadlines: { type: Type.ARRAY, items: { type: Type.STRING } },
            relevant_document_pages: { type: Type.ARRAY, items: { type: Type.STRING } },
            summary: { type: Type.STRING },
            extraction_confidence: { type: Type.STRING },
            limitations: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'inspection_date',
            'restaurant_name',
            'observations',
            'violations',
            'corrective_actions',
            'compliance_deadlines',
            'relevant_document_pages',
            'summary',
            'extraction_confidence',
            'limitations',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      inspection_date?: string;
      restaurant_name?: string;
      observations?: string[];
      violations?: string[];
      corrective_actions?: string[];
      compliance_deadlines?: string[];
      relevant_document_pages?: string[];
      summary?: string;
      extraction_confidence?: string;
      limitations?: string[];
    };

    const confRaw = (parsed.extraction_confidence ?? 'MEDIUM').toUpperCase();
    const extraction_confidence: 'LOW' | 'MEDIUM' | 'HIGH' =
      confRaw === 'HIGH' ? 'HIGH' : confRaw === 'LOW' ? 'LOW' : 'MEDIUM';

    return {
      inspection_date: parsed.inspection_date || 'Not stated in document',
      restaurant_name: parsed.restaurant_name || 'Not stated in document',
      observations: parsed.observations ?? [],
      violations: parsed.violations ?? [],
      corrective_actions: parsed.corrective_actions ?? [],
      compliance_deadlines: parsed.compliance_deadlines ?? [],
      relevant_document_pages: parsed.relevant_document_pages ?? [],
      summary: parsed.summary || 'Extraction completed.',
      extraction_confidence,
      limitations: [
        ...(parsed.limitations ?? []),
        'Uploaded files are analysed strictly for compliance preparation and are NEVER converted into official verifiable credentials.',
      ],
      disclaimer:
        'AI document extraction output only. This is NOT an official verifiable credential and has NOT been signed by any issuing authority.',
      model: GEMINI_MODEL,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export async function generateComplianceActionPlan(params: {
  restaurantName: string;
  credentials: VerifiableCredential[];
  checklist: ChecklistItem[];
  inspections: InspectionRecord[];
  batches: FoodBatch[];
  sensorEvents: SensorEvent[];
  language: SupportedLanguage;
}): Promise<{
  deterministicActions: Array<{
    id: string;
    priority: 'IMMEDIATE' | 'HIGH' | 'MEDIUM';
    category: string;
    title: string;
    evidence: string;
    recommendedAction: string;
  }>;
  aiSummary?: string;
  aiStatus: 'GEMINI_ENHANCED' | 'DETERMINISTIC_ONLY_AI_ERROR';
  aiError?: string;
  disclaimer: string;
}> {
  const actions: Array<{
    id: string;
    priority: 'IMMEDIATE' | 'HIGH' | 'MEDIUM';
    category: string;
    title: string;
    evidence: string;
    recommendedAction: string;
  }> = [];

  const nowMs = Date.now();
  const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;

  // 1. Check credentials for revoked, expired, or expiring soon
  for (const cred of params.credentials) {
    const expMs = Date.parse(cred.expiryDate);
    if (cred.status === 'REVOKED') {
      actions.push({
        id: `ACT-REV-${cred.credentialId}`,
        priority: 'IMMEDIATE',
        category: 'Credential Governance',
        title: `Revoked ${cred.credentialType.replace(/_/g, ' ')} (${cred.credentialId})`,
        evidence: `Status = REVOKED (${cred.revocationReason || 'Revoked by issuer'}).`,
        recommendedAction: 'Confirm whether a replacement credential has been issued and remove any outdated references.',
      });
    } else if (cred.status === 'EXPIRED' || (!Number.isNaN(expMs) && expMs < nowMs)) {
      actions.push({
        id: `ACT-EXP-${cred.credentialId}`,
        priority: 'HIGH',
        category: 'Credential Renewal',
        title: `Expired ${cred.credentialType.replace(/_/g, ' ')} (${cred.credentialId})`,
        evidence: `Expiry date ${cred.expiryDate} has passed.`,
        recommendedAction: 'Request renewal or archive expired certificate once active replacement is verified.',
      });
    } else if (!Number.isNaN(expMs) && expMs - nowMs <= sixtyDaysMs) {
      actions.push({
        id: `ACT-SOON-${cred.credentialId}`,
        priority: 'MEDIUM',
        category: 'Upcoming Renewal',
        title: `${cred.credentialType.replace(/_/g, ' ')} expiring on ${cred.expiryDate}`,
        evidence: `Credential ${cred.credentialId} expires within 60 days.`,
        recommendedAction: 'Initiate renewal workflow with the authorised issuer ahead of expiry.',
      });
    }
  }

  // 2. Check incomplete hygiene checklist items
  const incompleteItems = params.checklist.filter((i) => !i.completed);
  if (incompleteItems.length > 0) {
    actions.push({
      id: 'ACT-CHK-OPEN',
      priority: 'HIGH',
      category: 'Daily Hygiene Records',
      title: `${incompleteItems.length} Daily Schedule 4 Checklist Item(s) Pending`,
      evidence: incompleteItems.map((i) => i.category).join(', '),
      recommendedAction: 'Complete pending temperature, pest, or sanitation checks and record supervisor sign-off.',
    });
  }

  // 3. Check simulated sensor anomalies / batch temperature alerts
  const anomalies = params.sensorEvents.filter((s) => s.isAnomaly);
  if (anomalies.length > 0) {
    const latest = anomalies[anomalies.length - 1];
    actions.push({
      id: `ACT-COLD-${latest.batchId}`,
      priority: 'IMMEDIATE',
      category: 'Cold-Chain Monitoring (SIMULATED)',
      title: `Simulated Temperature Excursion on Batch ${latest.batchId}`,
      evidence: `Sensor ${latest.sensorId} logged ${latest.temperature}°C (limit: ${latest.thresholdMin}°C to ${latest.thresholdMax}°C) [SIMULATED].`,
      recommendedAction: 'Inspect chilled batch quality, check chiller door seals, and log corrective batch event (USED / DISCARDED).',
    });
  }

  // 4. Open inspection violations
  for (const insp of params.inspections) {
    if (insp.violations.length > 0) {
      actions.push({
        id: `ACT-INSP-${insp.id}`,
        priority: 'MEDIUM',
        category: 'Inspection Follow-up',
        title: `Follow up on ${insp.violations.length} Inspection Observation(s) (${insp.inspectionDate})`,
        evidence: insp.violations.join('; '),
        recommendedAction: insp.correctiveActions.join(' ') || 'Document corrective actions before next audit.',
      });
    }
  }

  const langLabel = LANGUAGE_LABELS[params.language] ?? LANGUAGE_LABELS.en;
  try {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        `You are the Bharat FoodSafe Compliance Assistant for ${params.restaurantName}.`,
        `Write a concise 3-4 sentence executive briefing in ${langLabel} prioritising these deterministic compliance findings.`,
        'Do not invent new violations or claim this is an official FSSAI inspection notice.',
        JSON.stringify(actions, null, 2),
      ].join('\n'),
    });

    return {
      deterministicActions: actions,
      aiSummary: response.text?.trim() || undefined,
      aiStatus: 'GEMINI_ENHANCED',
      disclaimer:
        'AI compliance assistant summarises your workspace records for internal readiness. It does not issue or replace official FSSAI compliance notices.',
    };
  } catch (err) {
    return {
      deterministicActions: actions,
      aiStatus: 'DETERMINISTIC_ONLY_AI_ERROR',
      aiError: formatGeminiError(err),
      disclaimer:
        'Deterministic compliance checklist generated from workspace records. Gemini summary unavailable.',
    };
  }
}

export async function explainVerificationForConsumer(params: {
  verification: RestaurantVerificationResponse;
  language: SupportedLanguage;
}): Promise<{
  explanation: string;
  consumerTips: string[];
  language: SupportedLanguage;
  disclaimer: string;
}> {
  const ai = getGeminiClient();
  const langLabel = LANGUAGE_LABELS[params.language] ?? LANGUAGE_LABELS.en;

  const compactSummary = {
    restaurantName: params.verification.restaurant.name,
    location: `${params.verification.restaurant.city}, ${params.verification.restaurant.state}`,
    trustId: params.verification.restaurant.trustId,
    overallOutcome: params.verification.overallOutcome,
    verificationMode: params.verification.verificationMode,
    credentials: params.verification.credentials.map((c) => ({
      type: c.credentialType,
      issuer: c.issuerName,
      outcome: c.outcome,
      expiryDate: c.expiryDate,
      revocationReason: c.revocationReason,
      claims: c.disclosedClaims,
    })),
  };

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        `Explain this restaurant credential verification result to an everyday consumer in ${langLabel}.`,
        'RULES:',
        '1. Clearly state which credentials are VALID, EXPIRED, or REVOKED based strictly on the JSON below.',
        '2. Mention clearly that this is a local cryptographic simulation check and does not replace official FSSAI records.',
        '3. Use warm, plain, jargon-free language.',
        JSON.stringify(compactSummary, null, 2),
      ].join('\n'),
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            explanation: { type: Type.STRING },
            consumerTips: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['explanation', 'consumerTips'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      explanation?: string;
      consumerTips?: string[];
    };

    return {
      explanation: parsed.explanation || 'Verification summary unavailable.',
      consumerTips: Array.isArray(parsed.consumerTips) ? parsed.consumerTips : [],
      language: params.language,
      disclaimer:
        'AI consumer explanation translates verified demo credential data into plain language. It is not a regulatory endorsement.',
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

/**
 * BHARAT FOODSAFE 3.0 — 7-TYPE AI DOCUMENT INTELLIGENCE EXTRACTOR
 * Computes SHA-256 hash, requires human confirmation, NEVER creates official credentials.
 */
export async function extractFoodSafetyDocument(params: {
  fileBuffer: Buffer;
  mimeType: string;
  fileName: string;
  documentType: DocumentIntelligenceType;
  language: SupportedLanguage;
}): Promise<DocumentExtractionResult> {
  const ai = getGeminiClient();
  const langLabel = LANGUAGE_LABELS[params.language] ?? LANGUAGE_LABELS.en;
  const fileSha256 = crypto.createHash('sha256').update(params.fileBuffer).digest('hex');
  const base64Data = params.fileBuffer.toString('base64');

  const docLabels: Record<DocumentIntelligenceType, string> = {
    INSPECTION_REPORT: 'Food Safety Inspection Report',
    FOOD_LICENCE: 'Food Business Licence / Registration Document',
    FOOD_HANDLER_CERT: 'Food Handler / FoSTaC Training Certificate',
    SUPPLIER_DOC: 'Food Supplier Compliance / Quality Document',
    CALIBRATION_CERT: 'Thermometer / Equipment Calibration or Water Lab Report',
    FOOD_INVOICE_OCR: 'Food Delivery Invoice & Batch Dispatch Receipt (OCR)',
    FOOD_LABEL_OCR: 'Packaged Food Product Label (Batch, Mfg/Expiry Date, Ingredients OCR)',
  };

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: base64Data,
            },
          },
          {
            text: [
              `Extract structured food-safety information from this ${docLabels[params.documentType]} (${params.fileName}).`,
              `Output values in ${langLabel}.`,
              'STRICT EVIDENCE RULES:',
              '1. Extract ONLY facts visible in the file. Never invent licence IDs, batch codes, expiry dates, or observations.',
              '2. If a field is missing or illegible, write "Not stated in document" or empty array and note it under limitations.',
              '3. Remember: extracted fields require human confirmation and are NEVER automatically turned into verifiable credentials.',
            ].join('\n'),
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            organisation_name: { type: Type.STRING },
            relevant_identifier: { type: Type.STRING },
            dates: { type: Type.ARRAY, items: { type: Type.STRING } },
            expiry_date: { type: Type.STRING },
            product_or_batch_details: { type: Type.ARRAY, items: { type: Type.STRING } },
            observations: { type: Type.ARRAY, items: { type: Type.STRING } },
            violations: { type: Type.ARRAY, items: { type: Type.STRING } },
            corrective_actions: { type: Type.ARRAY, items: { type: Type.STRING } },
            compliance_deadlines: { type: Type.ARRAY, items: { type: Type.STRING } },
            source_pages: { type: Type.ARRAY, items: { type: Type.STRING } },
            summary: { type: Type.STRING },
            extraction_confidence: { type: Type.STRING },
            limitations: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'organisation_name',
            'relevant_identifier',
            'dates',
            'expiry_date',
            'product_or_batch_details',
            'observations',
            'violations',
            'corrective_actions',
            'compliance_deadlines',
            'source_pages',
            'summary',
            'extraction_confidence',
            'limitations',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<DocumentExtractionResult>;
    const confRaw = String(parsed.extraction_confidence ?? 'MEDIUM').toUpperCase();
    const extraction_confidence: 'LOW' | 'MEDIUM' | 'HIGH' =
      confRaw === 'HIGH' ? 'HIGH' : confRaw === 'LOW' ? 'LOW' : 'MEDIUM';

    return {
      document_type: params.documentType,
      organisation_name: parsed.organisation_name || 'Not stated in document',
      relevant_identifier: parsed.relevant_identifier || 'Not stated in document',
      dates: Array.isArray(parsed.dates) ? parsed.dates : [],
      expiry_date: parsed.expiry_date || 'Not stated in document',
      product_or_batch_details: Array.isArray(parsed.product_or_batch_details) ? parsed.product_or_batch_details : [],
      observations: Array.isArray(parsed.observations) ? parsed.observations : [],
      violations: Array.isArray(parsed.violations) ? parsed.violations : [],
      corrective_actions: Array.isArray(parsed.corrective_actions) ? parsed.corrective_actions : [],
      compliance_deadlines: Array.isArray(parsed.compliance_deadlines) ? parsed.compliance_deadlines : [],
      source_pages: Array.isArray(parsed.source_pages) ? parsed.source_pages : [],
      summary: parsed.summary || 'Extraction completed.',
      extraction_confidence,
      limitations: [
        ...(Array.isArray(parsed.limitations) ? parsed.limitations : []),
        'Human confirmation is mandatory before accepting extracted dates, batch codes, or action items.',
        'Uploaded files are NEVER automatically converted into cryptographically signed verifiable credentials.',
      ],
      evidence_classification:
        params.documentType === 'INSPECTION_REPORT' || params.documentType === 'FOOD_LICENCE'
          ? 'C_OFFICIAL_DOCUMENT_DERIVED'
          : 'D_RESTAURANT_SUBMITTED',
      file_sha256: fileSha256,
      requires_human_confirmation: true,
      disclaimer:
        'AI Document Intelligence output only (requires human review). Not a signed verifiable credential or official FSSAI verification.',
      model: GEMINI_MODEL,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

/**
 * BHARAT FOODSAFE — AI COMPUTER VISION KITCHEN HYGIENE OBSERVATION
 * Clearly labelled Evidence Class F (AI Inference); never claims a photo proves safety.
 */
export async function analyzeKitchenVisionImage(params: {
  fileBuffer: Buffer;
  mimeType: string;
  fileName: string;
  focusMode: 'GENERAL_KITCHEN' | 'PPE_HAIRNET' | 'HANDWASHING' | 'PACKAGING_DAMAGE' | 'STORAGE_PEST';
  language: SupportedLanguage;
}): Promise<KitchenVisionObservationResult> {
  const ai = getGeminiClient();
  const langLabel = LANGUAGE_LABELS[params.language] ?? LANGUAGE_LABELS.en;
  const fileSha256 = crypto.createHash('sha256').update(params.fileBuffer).digest('hex');

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.fileBuffer.toString('base64'),
            },
          },
          {
            text: [
              `You are the Bharat FoodSafe Computer Vision Observation Assistant. Focus area: ${params.focusMode}.`,
              `Respond in ${langLabel}.`,
              'Carefully inspect the uploaded photograph ONLY for clearly visible food-safety observations:',
              '- Visible uncovered food or open containers',
              '- Visible surface cleanliness or spills',
              '- Visible waste accumulation or open bins',
              '- Visible protective gear (hairnets, aprons, gloves) if people are shown',
              '- Handwashing step posture if handwashing is shown',
              '- Damaged food packaging, broken seals, or leakage',
              '- Storage arrangement concerns (e.g., floor contact, raw next to ready-to-eat)',
              '- Possible visible pest signs (flag strictly for human confirmation)',
              'STRICT RULES:',
              '1. Report ONLY what is visibly present in the image; if the image is not a kitchen/food scene, state that honestly.',
              '2. NEVER claim that a clean photograph proves microbiological safety or constitutes an official hygiene inspection.',
              '3. Every detection must include a suggested human inspection follow-up.',
            ].join('\n'),
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overall_observation_summary: { type: Type.STRING },
            detections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  category: { type: Type.STRING },
                  observation: { type: Type.STRING },
                  confidence: { type: Type.STRING },
                  potential_concern: { type: Type.STRING },
                  suggested_human_inspection: { type: Type.STRING },
                },
                required: ['category', 'observation', 'confidence', 'potential_concern', 'suggested_human_inspection'],
              },
            },
            limitations: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['overall_observation_summary', 'detections', 'limitations'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      overall_observation_summary?: string;
      detections?: Array<{
        category: string;
        observation: string;
        confidence: string;
        potential_concern: string;
        suggested_human_inspection: string;
      }>;
      limitations?: string[];
    };

    return {
      prototype_mode: true,
      image_reference: params.fileName,
      file_sha256: fileSha256,
      evidence_classification: 'F_AI_INFERENCE',
      overall_observation_summary: parsed.overall_observation_summary || 'Visual observation completed.',
      detections: (parsed.detections ?? []).map((d) => {
        const c = String(d.confidence ?? 'MEDIUM').toUpperCase();
        return {
          ...d,
          confidence: c === 'HIGH' ? 'HIGH' : c === 'LOW' ? 'LOW' : 'MEDIUM',
        };
      }),
      limitations: [
        ...(parsed.limitations ?? []),
        'A single photograph cannot establish internal food temperatures, hidden contamination, or official hygiene compliance.',
      ],
      disclaimer:
        'AI Computer Vision Observation (Evidence Class F). Not an official FSSAI hygiene inspection or safety certification.',
      model: GEMINI_MODEL,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

/**
 * BHARAT FOODSAFE 3.0 — AI SOP GENERATOR
 */
export async function generateDraftSop(params: {
  topic: 'CLEANING' | 'REFRIGERATION' | 'RAW_STORAGE' | 'WASTE_DISPOSAL' | 'PEST_CONTROL' | 'EMPLOYEE_HYGIENE';
  fboType: string;
  restaurantName: string;
  language: SupportedLanguage;
}): Promise<{
  title: string;
  fboType: string;
  scheduleRef: string;
  frequency: string;
  responsibleRole: string;
  steps: string[];
  verificationChecklist: string[];
  correctiveActionOnFailure: string;
  evidenceClass: 'F_AI_INFERENCE';
  disclaimer: string;
}> {
  const ai = getGeminiClient();
  const langLabel = LANGUAGE_LABELS[params.language] ?? LANGUAGE_LABELS.en;
  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        `Generate a practical draft Standard Operating Procedure (SOP) for "${params.topic.replace(/_/g, ' ')}" for a ${params.fboType} named "${params.restaurantName}".`,
        `Respond in ${langLabel}.`,
        'Align with FSSAI Schedule 4 and WHO Five Keys to Safer Food. Keep steps concise and operable by kitchen staff.',
      ].join('\n'),
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            scheduleRef: { type: Type.STRING },
            frequency: { type: Type.STRING },
            responsibleRole: { type: Type.STRING },
            steps: { type: Type.ARRAY, items: { type: Type.STRING } },
            verificationChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
            correctiveActionOnFailure: { type: Type.STRING },
          },
          required: [
            'title',
            'scheduleRef',
            'frequency',
            'responsibleRole',
            'steps',
            'verificationChecklist',
            'correctiveActionOnFailure',
          ],
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      title: string;
      scheduleRef: string;
      frequency: string;
      responsibleRole: string;
      steps: string[];
      verificationChecklist: string[];
      correctiveActionOnFailure: string;
    };
    return {
      ...parsed,
      fboType: params.fboType,
      evidenceClass: 'F_AI_INFERENCE',
      disclaimer:
        'Draft SOP generated by AI for internal operational preparation. Review and approve with your Food Safety Supervisor before adoption.',
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

/**
 * BHARAT FOODSAFE 3.0 — RESTAURANT SAFETY MEMORY & PREDICTIVE COMPLIANCE ANALYSER
 */
export async function queryRestaurantSafetyMemory(params: {
  question: string;
  restaurantName: string;
  inspections: InspectionRecord[];
  sensorEvents: SensorEvent[];
  tasks: StaffTask[];
  credentials: VerifiableCredential[];
  recalls: FoodRecallRecord[];
  language: SupportedLanguage;
}): Promise<{
  answer: string;
  recurringPatterns: Array<{
    pattern: string;
    evidenceRefs: string[];
    evidenceClass: EvidenceClassification;
    suggestedPreventiveAction: string;
  }>;
  evidenceTags: EvidenceTag[];
  disclaimer: string;
}> {
  const ai = getGeminiClient();
  const langLabel = LANGUAGE_LABELS[params.language] ?? LANGUAGE_LABELS.en;
  const now = new Date().toISOString();

  const memorySnapshot = {
    restaurantName: params.restaurantName,
    credentials: params.credentials.map((c) => ({
      id: c.credentialId,
      type: c.credentialType,
      status: c.status,
      expiryDate: c.expiryDate,
      revocationReason: c.revocationReason,
    })),
    inspections: params.inspections.map((i) => ({
      id: i.id,
      date: i.inspectionDate,
      outcome: i.outcome,
      violations: i.violations,
      correctiveActions: i.correctiveActions,
    })),
    sensorAnomalies: params.sensorEvents
      .filter((s) => s.isAnomaly)
      .map((s) => ({
        id: s.id,
        sensorId: s.sensorId,
        batchId: s.batchId,
        tempC: s.temperature,
        limitMaxC: s.thresholdMax,
        recordedAt: s.recordedAt,
        source: 'SIMULATED',
      })),
    tasks: params.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      category: t.category,
      status: t.status,
      priority: t.priority,
      assignedRole: t.assignedRole,
    })),
    recalls: params.recalls.map((r) => ({
      code: r.recallCode,
      batch: r.rootBatchId,
      reason: r.reason,
      status: r.status,
    })),
  };

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        `You are the Bharat FoodSafe Restaurant Safety Memory engine for "${params.restaurantName}".`,
        `Answer the user's question in ${langLabel} strictly using the authorised operational records below.`,
        'Cite exact record IDs (e.g. TSK-001, CRED-..., BATCH-..., SENS-...) and never invent incidents that are not in the records.',
        `QUESTION: ${params.question}`,
        'AUTHORISED RECORDS JSON:',
        JSON.stringify(memorySnapshot, null, 2),
      ].join('\n'),
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: { type: Type.STRING },
            recurringPatterns: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  pattern: { type: Type.STRING },
                  evidenceRefs: { type: Type.ARRAY, items: { type: Type.STRING } },
                  evidenceClass: { type: Type.STRING },
                  suggestedPreventiveAction: { type: Type.STRING },
                },
                required: ['pattern', 'evidenceRefs', 'evidenceClass', 'suggestedPreventiveAction'],
              },
            },
          },
          required: ['answer', 'recurringPatterns'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      answer: string;
      recurringPatterns: Array<{
        pattern: string;
        evidenceRefs: string[];
        evidenceClass: string;
        suggestedPreventiveAction: string;
      }>;
    };

    const allowedClasses: EvidenceClassification[] = [
      'A_CRYPTO_VERIFIED_CREDENTIAL',
      'B_AUTHORITATIVE_EXTERNAL_RECORD',
      'C_OFFICIAL_DOCUMENT_DERIVED',
      'D_RESTAURANT_SUBMITTED',
      'E_SENSOR_GENERATED',
      'F_AI_INFERENCE',
      'G_UNVERIFIED_USER_REPORT',
    ];

    return {
      answer: parsed.answer || 'No operational patterns matched your query.',
      recurringPatterns: (parsed.recurringPatterns ?? []).map((p) => ({
        ...p,
        evidenceClass: allowedClasses.includes(p.evidenceClass as EvidenceClassification)
          ? (p.evidenceClass as EvidenceClassification)
          : 'F_AI_INFERENCE',
      })),
      evidenceTags: [
        {
          classification: 'A_CRYPTO_VERIFIED_CREDENTIAL',
          label: EVIDENCE_CLASS_LABELS.A_CRYPTO_VERIFIED_CREDENTIAL,
          source: `${params.credentials.length} Credential Record(s)`,
          verificationStatus: 'Checked',
          timestamp: now,
        },
        {
          classification: 'D_RESTAURANT_SUBMITTED',
          label: EVIDENCE_CLASS_LABELS.D_RESTAURANT_SUBMITTED,
          source: `${params.tasks.length} Staff Task(s) & ${params.inspections.length} Inspection Log(s)`,
          verificationStatus: 'Workspace Record',
          timestamp: now,
        },
        {
          classification: 'E_SENSOR_GENERATED',
          label: EVIDENCE_CLASS_LABELS.E_SENSOR_GENERATED,
          source: `${params.sensorEvents.length} Simulated Sensor Reading(s)`,
          verificationStatus: 'SIMULATED',
          timestamp: now,
        },
      ],
      disclaimer:
        'Restaurant Safety Memory synthesises authorised workspace records with explicit source references. Always verify operational actions with a human supervisor.',
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

/**
 * BHARAT FOODSAFE 3.0 — AI RECALL INVESTIGATOR BRIEFING
 */
export async function generateRecallInvestigatorBrief(params: {
  recall: FoodRecallRecord;
  sensorAnomaliesCount: number;
  batchEventCount: number;
}): Promise<string> {
  try {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        'Write a concise 3-4 sentence evidence-backed food recall investigator summary for an Indian food safety authority.',
        'Clearly distinguish between recorded batch provenance, simulated cold-chain telemetry, and recommended human follow-up. Never automatically declare an outbreak.',
        JSON.stringify({
          recallCode: params.recall.recallCode,
          rootBatchId: params.recall.rootBatchId,
          supplier: params.recall.supplierName,
          product: params.recall.productName,
          severity: params.recall.severity,
          reason: params.recall.reason,
          affectedBatches: params.recall.affectedBatchIds,
          affectedRestaurants: params.recall.affectedRestaurantNames,
          sensorAnomaliesCount: params.sensorAnomaliesCount,
          batchEventCount: params.batchEventCount,
        }),
      ].join('\n'),
    });
    return response.text?.trim() || 'Recall traceability summary generated from recorded batch graph.';
  } catch {
    return `Recall ${params.recall.recallCode} traced root batch ${params.recall.rootBatchId} from ${params.recall.supplierName} across ${params.recall.affectedRestaurantNames.length} recipient restaurant(s) (${params.sensorAnomaliesCount} simulated sensor anomaly events recorded). Human investigator verification required.`;
  }
}

/**
 * BHARAT FOODSAFE 3.0 — SMART CONSUMER COMPLAINT CLASSIFIER (Deterministic + Optional Gemini)
 */
export function classifyConsumerComplaintDeterministic(category: string, description: string): {
  aiUrgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  aiRoutingCategory: string;
} {
  const lower = `${category} ${description}`.toLowerCase();
  if (/illness|vomit|poison|allerg|anaphyl|hospital|foreign object|glass|metal|pest|insect|rodent/.test(lower)) {
    return { aiUrgency: 'CRITICAL', aiRoutingCategory: 'Urgent Public Health & Inspector Triage' };
  }
  if (/warm|spoiled|smell|expired|temperature|chiller|raw|uncooked|blood/.test(lower)) {
    return { aiUrgency: 'HIGH', aiRoutingCategory: 'Cold-Chain & Storage Hygiene Inspection' };
  }
  if (/qr|mismatch|licence|certificate|fake|revoked/.test(lower)) {
    return { aiUrgency: 'HIGH', aiRoutingCategory: 'Credential & Premises Identity Verification' };
  }
  return { aiUrgency: 'MEDIUM', aiRoutingCategory: 'Routine Hygiene & Documentation Review' };
}
