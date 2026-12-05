import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Bot,
  Brain,
  Camera,
  CheckCircle2,
  Database,
  FileSearch,
  FileText,
  Send,
  Upload,
} from 'lucide-react';
import type {
  DocumentExtractionResult,
  DocumentIntelligenceType,
  EvidenceClassification,
  EvidenceTag,
  HygieneObservationInput,
  KitchenVisionObservationResult,
  StructuredHygieneRiskResult,
  SupportedLanguage,
} from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { EvidenceClassText, OutcomeText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';

const DEFAULT_OBS: HygieneObservationInput = {
  restaurantId: 'REST-001',
  fridgeTempC: 7.4,
  freezerTempC: -17.5,
  kitchenCleanliness: 'NEEDS_ATTENTION',
  foodStoragePractice: 'PARTIAL',
  pestObservations: 'NONE',
  staffHygiene: 'COMPLIANT',
  cleaningRecordsComplete: 'INCOMPLETE',
  trainingStatus: 'PARTIAL_OR_EXPIRING',
  wasteManagement: 'COVERED_SEGREGATED',
  expiredStockFound: 'NONE',
  notes: 'Lunch service door openings caused chiller #2 to rise above 4°C.',
  language: 'en',
};

export function AiHygieneAnalysisPage() {
  const [form, setForm] = useState<HygieneObservationInput>(DEFAULT_OBS);
  const [result, setResult] = useState<StructuredHygieneRiskResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyPreset = (preset: 'breach' | 'clean' | 'sparse') => {
    if (preset === 'breach') {
      setForm({
        ...DEFAULT_OBS,
        fridgeTempC: 9.2,
        freezerTempC: -10.5,
        kitchenCleanliness: 'NEEDS_ATTENTION',
        foodStoragePractice: 'UNSEGREGATED',
        pestObservations: 'MINOR_SIGNS',
        staffHygiene: 'MINOR_GAPS',
        cleaningRecordsComplete: 'MISSING',
        trainingStatus: 'PARTIAL_OR_EXPIRING',
        wasteManagement: 'OVERFLOWING_OR_OPEN',
        expiredStockFound: 'EXPIRED_PRESENT',
        notes: 'High-risk demo observation showing multiple measurable cold-chain and storage breaches.',
      });
    } else if (preset === 'clean') {
      setForm({
        ...DEFAULT_OBS,
        fridgeTempC: 2.8,
        freezerTempC: -19.5,
        kitchenCleanliness: 'EXCELLENT',
        foodStoragePractice: 'SEGREGATED_LABELLED',
        pestObservations: 'NONE',
        staffHygiene: 'COMPLIANT',
        cleaningRecordsComplete: 'COMPLETE',
        trainingStatus: 'ALL_CERTIFIED',
        wasteManagement: 'COVERED_SEGREGATED',
        expiredStockFound: 'NONE',
        notes: 'All daily Schedule 4 parameters within target limits.',
      });
    } else {
      setForm({
        restaurantId: 'REST-001',
        fridgeTempC: null,
        freezerTempC: null,
        kitchenCleanliness: 'SATISFACTORY',
        foodStoragePractice: 'UNKNOWN',
        pestObservations: 'UNKNOWN',
        staffHygiene: 'UNKNOWN',
        cleaningRecordsComplete: 'UNKNOWN',
        trainingStatus: 'UNKNOWN',
        wasteManagement: 'UNKNOWN',
        expiredStockFound: 'UNKNOWN',
        notes: 'Sparse input test to verify insufficient-data guard.',
        language: form.language,
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ analysis: StructuredHygieneRiskResult }>('/api/ai/hygiene-analysis', {
        method: 'POST',
        body: form,
      });
      setResult(res.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hygiene analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell
      title="AI Hygiene Risk Analysis"
      breadcrumb="AI Safety Intelligence / Hygiene Risk Assessment"
    >
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left: Structured Observation Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-[#0B1F3A]">Structured Kitchen Observations</h2>
              <p className="text-xs text-slate-500">
                Evaluated by deterministic threshold rules first, then explained by Gemini AI
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset('breach')}
                className="px-2.5 py-1 text-[11px] font-medium rounded border border-red-200 text-red-700 bg-red-50 hover:bg-red-100"
              >
                High-Risk Preset
              </button>
              <button
                type="button"
                onClick={() => applyPreset('clean')}
                className="px-2.5 py-1 text-[11px] font-medium rounded border border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
              >
                Nominal Preset
              </button>
              <button
                type="button"
                onClick={() => applyPreset('sparse')}
                className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                Insufficient Data
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Refrigerator Temp (°C · target 0–4°C)
              </label>
              <input
                type="number"
                step="0.1"
                value={form.fridgeTempC ?? ''}
                onChange={(e) =>
                  setForm({ ...form, fridgeTempC: e.target.value === '' ? null : Number(e.target.value) })
                }
                placeholder="e.g. 3.5"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Freezer Temp (°C · target ≤ -18°C)
              </label>
              <input
                type="number"
                step="0.1"
                value={form.freezerTempC ?? ''}
                onChange={(e) =>
                  setForm({ ...form, freezerTempC: e.target.value === '' ? null : Number(e.target.value) })
                }
                placeholder="e.g. -18.5"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kitchen Cleanliness</label>
              <select
                value={form.kitchenCleanliness}
                onChange={(e) =>
                  setForm({ ...form, kitchenCleanliness: e.target.value as HygieneObservationInput['kitchenCleanliness'] })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="EXCELLENT">Excellent</option>
                <option value="SATISFACTORY">Satisfactory</option>
                <option value="NEEDS_ATTENTION">Needs Attention</option>
                <option value="POOR">Poor</option>
                <option value="UNKNOWN">Not Observed / Unknown</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Food Storage Segregation</label>
              <select
                value={form.foodStoragePractice}
                onChange={(e) =>
                  setForm({ ...form, foodStoragePractice: e.target.value as HygieneObservationInput['foodStoragePractice'] })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="SEGREGATED_LABELLED">Segregated &amp; FIFO Labelled</option>
                <option value="PARTIAL">Partially Labelled / Segregated</option>
                <option value="UNSEGREGATED">Unsegregated Raw &amp; Cooked</option>
                <option value="UNKNOWN">Not Observed / Unknown</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Pest Observations</label>
              <select
                value={form.pestObservations}
                onChange={(e) =>
                  setForm({ ...form, pestObservations: e.target.value as HygieneObservationInput['pestObservations'] })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="NONE">None Observed</option>
                <option value="MINOR_SIGNS">Minor Signs</option>
                <option value="ACTIVE_INFESTATION">Active Infestation</option>
                <option value="UNKNOWN">Not Observed / Unknown</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Staff Personal Hygiene</label>
              <select
                value={form.staffHygiene}
                onChange={(e) =>
                  setForm({ ...form, staffHygiene: e.target.value as HygieneObservationInput['staffHygiene'] })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="COMPLIANT">Compliant (Aprons, Hairnets, Handwashing)</option>
                <option value="MINOR_GAPS">Minor Gaps</option>
                <option value="NON_COMPLIANT">Non-Compliant</option>
                <option value="UNKNOWN">Not Observed / Unknown</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cleaning &amp; Sanitisation Logs</label>
              <select
                value={form.cleaningRecordsComplete}
                onChange={(e) =>
                  setForm({
                    ...form,
                    cleaningRecordsComplete: e.target.value as HygieneObservationInput['cleaningRecordsComplete'],
                  })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="COMPLETE">Complete &amp; Signed</option>
                <option value="INCOMPLETE">Incomplete</option>
                <option value="MISSING">Missing</option>
                <option value="UNKNOWN">Not Observed / Unknown</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Food Handler Training</label>
              <select
                value={form.trainingStatus}
                onChange={(e) =>
                  setForm({ ...form, trainingStatus: e.target.value as HygieneObservationInput['trainingStatus'] })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="ALL_CERTIFIED">Supervisor Certified (Active)</option>
                <option value="PARTIAL_OR_EXPIRING">Partial or Expiring</option>
                <option value="NONE">No Certified Supervisor</option>
                <option value="UNKNOWN">Not Observed / Unknown</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Waste Management</label>
              <select
                value={form.wasteManagement}
                onChange={(e) =>
                  setForm({ ...form, wasteManagement: e.target.value as HygieneObservationInput['wasteManagement'] })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="COVERED_SEGREGATED">Covered Foot-Operated &amp; Segregated</option>
                <option value="OVERFLOWING_OR_OPEN">Overflowing or Open</option>
                <option value="UNKNOWN">Not Observed / Unknown</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expired Stock Check</label>
              <select
                value={form.expiredStockFound}
                onChange={(e) =>
                  setForm({ ...form, expiredStockFound: e.target.value as HygieneObservationInput['expiredStockFound'] })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="NONE">No Expired Stock</option>
                <option value="NEAR_EXPIRY">Near-Expiry Items Unflagged</option>
                <option value="EXPIRED_PRESENT">Expired Stock Found</option>
                <option value="UNKNOWN">Not Observed / Unknown</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Context Notes</label>
              <input
                type="text"
                value={form.notes ?? ''}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                placeholder="Optional operational details..."
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Explanation Language</label>
              <select
                value={form.language ?? 'en'}
                onChange={(e) => setForm({ ...form, language: e.target.value as SupportedLanguage })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="kn">Kannada (ಕನ್ನಡ)</option>
                <option value="ta">Tamil (தமிழ்)</option>
                <option value="te">Telugu (తెలుగు)</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Activity className="w-4 h-4" />
            <span>{loading ? 'Running Deterministic Rules + Gemini AI...' : 'Run Structured Hygiene Analysis'}</span>
          </button>
        </form>

        {/* Right: Structured Output */}
        <div className="lg:col-span-6 space-y-5">
          {!result && (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
              <Activity className="w-8 h-8 text-teal-700 mx-auto" />
              <h3 className="text-base font-semibold text-[#0B1F3A]">Awaiting Hygiene Observations</h3>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Submit structured kitchen measurements on the left to generate a transparent deterministic
                risk index, rule-by-rule evidence, priority corrective actions, and Gemini AI guidance.
              </p>
            </div>
          )}

          {result && (
            <>
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500">
                      Deterministic Rule Score · Confidence: {result.confidence}
                    </div>
                    <div className="mt-1 flex items-baseline gap-3">
                      <span className="text-3xl font-bold text-[#0B1F3A] tabular-nums">
                        {result.risk_index} / 100
                      </span>
                      <OutcomeText outcome={result.risk_category} />
                    </div>
                  </div>
                  <div className="text-xs text-slate-500">
                    {result.ai_status === 'GEMINI_ENHANCED' ? 'Deterministic + Gemini AI' : 'Deterministic Engine Only'}
                  </div>
                </div>

                <p className="text-xs text-slate-700">{result.deterministic_summary}</p>

                {result.ai_narrative && (
                  <div className="p-4 rounded-lg bg-teal-50/70 border border-teal-100 space-y-1">
                    <div className="text-xs font-semibold text-teal-900">
                      Gemini AI Interpretation (Separated from Deterministic Score)
                    </div>
                    <p className="text-sm text-slate-800 leading-relaxed">{result.ai_narrative}</p>
                  </div>
                )}

                {result.ai_error && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    {result.ai_error}
                  </div>
                )}

                {/* Triggered Risk Factors */}
                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-2">
                    Triggered Deterministic Rules &amp; Evidence ({result.risk_factors.length})
                  </h4>
                  {result.risk_factors.length === 0 ? (
                    <div className="text-xs text-emerald-700 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Zero threshold violations triggered from supplied inputs.</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {result.risk_factors.map((rf, idx) => (
                        <div key={idx} className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{rf.factor}</span>
                            <span className="font-mono text-slate-600 tabular-nums">
                              +{rf.points} pts · {rf.severity}
                            </span>
                          </div>
                          <div className="text-slate-600 mt-1">{rf.evidence}</div>
                          <div className="font-mono text-[11px] text-slate-400 mt-0.5">{rf.rule_triggered}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Recommendations & Priority Actions */}
                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-2">Recommendations</h4>
                  <ul className="text-xs text-slate-700 list-disc pl-5 space-y-1.5">
                    {result.recommendations.map((rec, idx) => (
                      <li key={idx}>{rec}</li>
                    ))}
                  </ul>
                </div>

                {/* Limitations & Non-FSSAI Disclaimer */}
                <div className="p-3.5 rounded-lg bg-amber-50/70 border border-amber-200 text-xs text-amber-950 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                    <span>Limitations &amp; Important Regulatory Boundary</span>
                  </div>
                  <ul className="list-disc pl-4 space-y-1 text-[11px]">
                    {result.limitations.map((lim, idx) => (
                      <li key={idx}>{lim}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}

interface CopilotMessage {
  role: 'user' | 'assistant';
  text: string;
  keyTakeaways?: string[];
  sources?: Array<{ id: string; title: string; section?: string; documentDate?: string; relevance: string }>;
  evidenceTags?: EvidenceTag[];
  confidence?: 'HIGH' | 'MEDIUM' | 'LOW';
  limitations?: string[];
  disclaimer?: string;
}

const SUGGESTED_QUESTIONS = [
  'What are the FSSAI Schedule 4 temperature requirements for storing dairy, poultry, and frozen foods?',
  'What are the WHO Five Keys to Safer Food and how do they prevent cross-contamination?',
  'What allergen declarations are required under FSSAI Labelling & Display Regulations 2020?',
  'How many FoSTaC trained Food Safety Supervisors are recommended per shift?',
];

export function AiCopilotPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'COPILOT' | 'MEMORY' | 'ANALYTICS' | 'SOP'>('COPILOT');
  const [language, setLanguage] = useState<SupportedLanguage>('en');

  // Copilot Chat state
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Safety Memory state
  const [memQuestion, setMemQuestion] = useState(
    'What recurring cold-chain, inspection, or task compliance patterns should we fix before our next audit?'
  );
  const [memLoading, setMemLoading] = useState(false);
  const [memResult, setMemResult] = useState<{
    answer: string;
    recurringPatterns: Array<{
      pattern: string;
      evidenceRefs: string[];
      evidenceClass: EvidenceClassification;
      suggestedPreventiveAction: string;
    }>;
    evidenceTags: EvidenceTag[];
    disclaimer: string;
  } | null>(null);

  // Safe NL Analytics state
  const [nlQuery, setNlQuery] = useState('Show simulated cold-chain sensor breaches');
  const [nlLoading, setNlLoading] = useState(false);
  const [nlResult, setNlResult] = useState<{
    interpretedFilter: string;
    evidenceClass: EvidenceClassification;
    count: number;
    rows: Array<Record<string, unknown>>;
  } | null>(null);

  // SOP Generator state
  const [sopTopic, setSopTopic] = useState<
    'CLEANING' | 'REFRIGERATION' | 'RAW_STORAGE' | 'WASTE_DISPOSAL' | 'PEST_CONTROL' | 'EMPLOYEE_HYGIENE'
  >('REFRIGERATION');
  const [sopFboType, setSopFboType] = useState('Full-Service Restaurant');
  const [sopLoading, setSopLoading] = useState(false);
  const [sopResult, setSopResult] = useState<{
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
  } | null>(null);

  const canUseWorkspaceAi = Boolean(
    user && ['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN'].includes(user.role)
  );
  const canUseSop = Boolean(user && ['RESTAURANT', 'INSPECTOR', 'ADMIN'].includes(user.role));

  const sendQuestion = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed) return;
    setError(null);
    const nextHistory = [...messages, { role: 'user' as const, text: trimmed }];
    setMessages(nextHistory);
    setQuestion('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        answer: string;
        keyTakeaways: string[];
        sources: Array<{ id: string; title: string; section?: string; documentDate?: string; relevance: string }>;
        evidenceTags?: EvidenceTag[];
        confidence?: 'HIGH' | 'MEDIUM' | 'LOW';
        limitations?: string[];
        disclaimer: string;
      }>('/api/ai/copilot', {
        method: 'POST',
        body: {
          question: trimmed,
          language,
          history: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        },
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          keyTakeaways: res.keyTakeaways,
          sources: res.sources,
          evidenceTags: res.evidenceTags,
          confidence: res.confidence,
          limitations: res.limitations,
          disclaimer: res.disclaimer,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Copilot request failed.');
    } finally {
      setLoading(false);
    }
  };

  const runSafetyMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemLoading(true);
    setError(null);
    try {
      const res = await apiFetch<NonNullable<typeof memResult>>('/api/ai/safety-memory', {
        method: 'POST',
        body: { question: memQuestion, language, restaurantId: user?.restaurantId || 'REST-001' },
      });
      setMemResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Safety Memory query failed.');
    } finally {
      setMemLoading(false);
    }
  };

  const runNlAnalytics = async (queryOverride?: string) => {
    const q = (queryOverride ?? nlQuery).trim();
    if (!q) return;
    setNlQuery(q);
    setNlLoading(true);
    setError(null);
    try {
      const res = await apiFetch<NonNullable<typeof nlResult>>('/api/ai/nl-analytics', {
        method: 'POST',
        body: { query: q, restaurantId: user?.restaurantId || 'REST-001' },
      });
      setNlResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Natural-language analytics query failed.');
    } finally {
      setNlLoading(false);
    }
  };

  const runSopGenerator = async (e: React.FormEvent) => {
    e.preventDefault();
    setSopLoading(true);
    setError(null);
    try {
      const res = await apiFetch<NonNullable<typeof sopResult>>('/api/ai/sop-generator', {
        method: 'POST',
        body: {
          topic: sopTopic,
          fboType: sopFboType,
          language,
          restaurantId: user?.restaurantId || 'REST-001',
        },
      });
      setSopResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Draft SOP generation failed.');
    } finally {
      setSopLoading(false);
    }
  };

  return (
    <AppShell
      title="Evidence-Aware AI Food Safety Hub"
      breadcrumb="AI Safety Intelligence / Copilot, Safety Memory, NL Analytics & Draft SOP"
      actions={
        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
          className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white"
          aria-label="AI output language"
        >
          <option value="en">English</option>
          <option value="hi">Hindi (हिन्दी)</option>
          <option value="kn">Kannada (ಕನ್ನಡ)</option>
          <option value="ta">Tamil (தமிழ்)</option>
          <option value="te">Telugu (తెలుగు)</option>
        </select>
      }
    >
      <div className="space-y-6">
        {/* Hairline Sub-Navigation Tabs */}
        <div className="border-b border-slate-200 flex flex-wrap gap-6">
          {[
            { id: 'COPILOT', label: 'Evidence-Aware Copilot', icon: Bot },
            { id: 'MEMORY', label: 'Restaurant Safety Memory', icon: Brain },
            { id: 'ANALYTICS', label: 'Safe Natural-Language Analytics', icon: Database },
            { id: 'SOP', label: 'AI Draft SOP Generator', icon: FileText },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setError(null);
                  setActiveTab(tab.id as typeof activeTab);
                }}
                className={`pb-3 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                  active
                    ? 'border-teal-700 text-[#0B1F3A]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* TAB 1: EVIDENCE-AWARE COPILOT */}
        {activeTab === 'COPILOT' && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[560px]">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
                <Bot className="w-5 h-5 text-teal-700" />
                <div>
                  <h2 className="text-base font-semibold text-[#0B1F3A]">
                    FSSAI Schedule 4, WHO Five Keys, Allergen &amp; HACCP Copilot
                  </h2>
                  <p className="text-xs text-slate-500">
                    Distinguishes verified credentials (Class A), regulatory guidance (Class C), simulated sensors (Class E), and AI advice (Class F).
                  </p>
                </div>
              </div>

              <div className="flex-1 p-6 space-y-4 overflow-y-auto max-h-[480px]">
                {messages.length === 0 && (
                  <div className="space-y-4">
                    <p className="text-sm text-slate-600">
                      Ask about cold-chain temperatures, WHO Five Keys, FSSAI Allergen Labelling 2020, FoSTaC
                      supervision, or HACCP critical control points.
                    </p>
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      {SUGGESTED_QUESTIONS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => sendQuestion(q)}
                          className="p-3 text-left text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:border-teal-400 hover:bg-teal-50/40 transition-colors"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`p-4 rounded-xl text-sm ${
                      m.role === 'user'
                        ? 'bg-[#0B1F3A] text-white ml-10'
                        : 'bg-slate-50 border border-slate-200 text-slate-900 mr-4 space-y-3'
                    }`}
                  >
                    {m.role === 'assistant' && m.evidenceTags && m.evidenceTags.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                        <div className="flex flex-wrap gap-3">
                          {m.evidenceTags.map((tag, i) => (
                            <EvidenceClassText key={i} classification={tag.classification} compact />
                          ))}
                        </div>
                        {m.confidence && (
                          <span className="text-[11px] font-mono text-slate-600">
                            Confidence: {m.confidence}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>

                    {m.keyTakeaways && m.keyTakeaways.length > 0 && (
                      <div>
                        <div className="text-xs font-semibold text-[#0B1F3A] mb-1">Key Takeaways</div>
                        <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1">
                          {m.keyTakeaways.map((kt, i) => (
                            <li key={i}>{kt}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {m.sources && m.sources.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 space-y-1">
                        <div className="text-[11px] font-semibold text-teal-800 flex items-center gap-1">
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Cited Regulatory &amp; Guidance References</span>
                        </div>
                        {m.sources.map((s, i) => (
                          <div key={i} className="text-[11px] text-slate-600">
                            <span className="font-mono font-medium text-slate-800">{s.id}</span> · {s.title}
                            {s.section ? ` (${s.section})` : ''}
                            {s.documentDate ? ` [${s.documentDate}]` : ''} — {s.relevance}
                          </div>
                        ))}
                      </div>
                    )}

                    {m.limitations && m.limitations.length > 0 && (
                      <div className="text-[11px] text-amber-900 bg-amber-50/70 border border-amber-200 rounded-md p-2.5">
                        <strong>Limitations:</strong> {m.limitations.join(' ')}
                      </div>
                    )}

                    {m.disclaimer && <div className="text-[11px] text-slate-500">{m.disclaimer}</div>}
                  </div>
                ))}

                {loading && (
                  <div className="text-xs text-slate-500">
                    Consulting grounded FSSAI, WHO &amp; Codex references via Gemini...
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendQuestion(question);
                }}
                className="p-4 border-t border-slate-200 flex gap-2"
              >
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about Schedule 4 sanitation, WHO Five Keys, allergens, HACCP, or inspection prep..."
                  className="flex-1 px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <button
                  type="submit"
                  disabled={loading || !question.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>Ask</span>
                </button>
              </form>
            </div>

            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-sm font-semibold text-[#0B1F3A]">Evidence Classification &amp; Grounding</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Every response separates verified credentials from simulated sensors, self-reports, and AI guidance:
              </p>
              <div className="space-y-2 pt-1">
                <EvidenceClassText classification="A_CRYPTO_VERIFIED_CREDENTIAL" />
                <EvidenceClassText classification="C_OFFICIAL_DOCUMENT_DERIVED" />
                <EvidenceClassText classification="D_RESTAURANT_SUBMITTED" />
                <EvidenceClassText classification="E_SENSOR_GENERATED" />
                <EvidenceClassText classification="F_AI_INFERENCE" />
                <EvidenceClassText classification="G_UNVERIFIED_USER_REPORT" />
              </div>
              <div className="pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-700">
                <div className="font-semibold text-[#0B1F3A]">Curated Knowledge Base</div>
                <ul className="list-disc pl-4 space-y-1 text-slate-600">
                  <li>FSSAI Schedule 4 — Part V (Catering &amp; Restaurants)</li>
                  <li>FSSAI FoSTaC Supervisor Training Guidelines</li>
                  <li>FSSAI Labelling &amp; Display Regulations 2020 (Allergens)</li>
                  <li>WHO Five Keys to Safer Food Manual</li>
                  <li>Codex Alimentarius HACCP Principles</li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: RESTAURANT SAFETY MEMORY */}
        {activeTab === 'MEMORY' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-[#0B1F3A]">
                Restaurant Safety Memory &amp; Recurring Risk Pattern Analyser
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Synthesises authorised credentials, past inspections, simulated cold-chain excursions, staff tasks, and recalls into evidence-referenced patterns.
              </p>
            </div>

            {!canUseWorkspaceAi ? (
              <p className="text-xs text-slate-600">
                Sign in as Restaurant, Inspector, Issuer, or Administrator to query workspace safety memory.
              </p>
            ) : (
              <>
                <form onSubmit={runSafetyMemory} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={memQuestion}
                    onChange={(e) => setMemQuestion(e.target.value)}
                    className="flex-1 px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    placeholder="Ask about recurring kitchen compliance gaps..."
                  />
                  <button
                    type="submit"
                    disabled={memLoading}
                    className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                  >
                    {memLoading ? 'Analysing Records...' : 'Query Safety Memory'}
                  </button>
                </form>

                {memResult && (
                  <div className="space-y-4 pt-2">
                    <div className="flex flex-wrap gap-3">
                      {memResult.evidenceTags.map((t, idx) => (
                        <EvidenceClassText key={idx} classification={t.classification} compact />
                      ))}
                    </div>
                    <p className="text-sm text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-4">
                      {memResult.answer}
                    </p>
                    <div className="grid md:grid-cols-2 gap-4">
                      {memResult.recurringPatterns.map((p, idx) => (
                        <div key={idx} className="p-4 rounded-lg border border-slate-200 space-y-2 text-xs">
                          <div className="font-semibold text-[#0B1F3A]">{p.pattern}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            Evidence Refs: {p.evidenceRefs.join(', ') || 'Workspace records'}
                          </div>
                          <div className="text-teal-900">
                            <strong>Preventive Action:</strong> {p.suggestedPreventiveAction}
                          </div>
                          <EvidenceClassText classification={p.evidenceClass} compact />
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-500">{memResult.disclaimer}</p>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 3: SAFE NATURAL-LANGUAGE ANALYTICS */}
        {activeTab === 'ANALYTICS' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-[#0B1F3A]">
                Safe Natural-Language Compliance Analytics
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Maps plain-language questions to strictly typed, role-scoped server filters over authorised records — zero dynamic SQL or arbitrary code execution.
              </p>
            </div>

            {!canUseWorkspaceAi ? (
              <p className="text-xs text-slate-600">
                Sign in as Restaurant, Inspector, Issuer, or Administrator to run workspace analytics.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  {[
                    'Show simulated cold-chain sensor breaches',
                    'List expiring or revoked credentials',
                    'Show open and overdue hygiene tasks',
                    'Show active food recalls linked to my premises',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => runNlAnalytics(preset)}
                      className="px-3 py-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:border-teal-500 hover:bg-teal-50/40"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runNlAnalytics();
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={nlQuery}
                    onChange={(e) => setNlQuery(e.target.value)}
                    className="flex-1 px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                    placeholder="Ask e.g. Show sensor anomalies, revoked credentials, overdue tasks..."
                  />
                  <button
                    type="submit"
                    disabled={nlLoading}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] disabled:opacity-50"
                  >
                    {nlLoading ? 'Querying...' : 'Run Safe Filter'}
                  </button>
                </form>

                {nlResult && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-slate-600">
                        Filter: <strong>{nlResult.interpretedFilter}</strong> ({nlResult.count} row(s))
                      </span>
                      <EvidenceClassText classification={nlResult.evidenceClass} compact />
                    </div>
                    {nlResult.rows.length === 0 ? (
                      <div className="text-xs text-slate-500 p-4 border border-slate-200 rounded-lg">
                        No matching records found for this filter.
                      </div>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <tr>
                              {Object.keys(nlResult.rows[0]).map((col) => (
                                <th key={col} className="px-3 py-2 font-semibold capitalize">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {nlResult.rows.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {Object.values(row).map((val, cIdx) => (
                                  <td key={cIdx} className="px-3 py-2 text-slate-800 font-mono text-[11px]">
                                    {String(val ?? '—')}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 4: AI DRAFT SOP GENERATOR */}
        {activeTab === 'SOP' && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={runSopGenerator}
              className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div>
                <h2 className="text-sm font-semibold text-[#0B1F3A]">AI Draft SOP Generator</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Generates Schedule 4 &amp; WHO-aligned draft Standard Operating Procedures for Food Safety Supervisor approval.
                </p>
              </div>
              {!canUseSop ? (
                <p className="text-xs text-slate-600">Sign in as Restaurant, Inspector, or Admin to generate draft SOPs.</p>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">SOP Topic</label>
                    <select
                      value={sopTopic}
                      onChange={(e) => setSopTopic(e.target.value as typeof sopTopic)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="REFRIGERATION">Refrigeration &amp; Cold-Chain Control</option>
                      <option value="CLEANING">Kitchen Cleaning &amp; Sanitisation</option>
                      <option value="RAW_STORAGE">Raw &amp; Cooked Food Segregation (FIFO)</option>
                      <option value="WASTE_DISPOSAL">Waste Segregation &amp; Disposal</option>
                      <option value="PEST_CONTROL">Integrated Pest Management</option>
                      <option value="EMPLOYEE_HYGIENE">Employee Personal Hygiene &amp; Handwashing</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">FBO Type</label>
                    <input
                      type="text"
                      value={sopFboType}
                      onChange={(e) => setSopFboType(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={sopLoading}
                    className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                  >
                    {sopLoading ? 'Drafting SOP with Gemini...' : 'Generate Draft SOP'}
                  </button>
                </>
              )}
            </form>

            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
              {!sopResult ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Select a kitchen SOP topic on the left to draft an operable checklist aligned with FSSAI Schedule 4.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-200">
                    <div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {sopResult.scheduleRef} · Frequency: {sopResult.frequency} · Owner: {sopResult.responsibleRole}
                      </div>
                      <h3 className="text-base font-bold text-[#0B1F3A] mt-0.5">{sopResult.title}</h3>
                    </div>
                    <EvidenceClassText classification={sopResult.evidenceClass} compact />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[#0B1F3A] mb-1.5">Procedure Steps</div>
                    <ol className="list-decimal pl-5 text-xs text-slate-700 space-y-1.5">
                      {sopResult.steps.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ol>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[#0B1F3A] mb-1.5">Supervisor Verification Checklist</div>
                    <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1">
                      {sopResult.verificationChecklist.map((v, i) => (
                        <li key={i}>{v}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950">
                    <strong>Corrective Action on Failure:</strong> {sopResult.correctiveActionOnFailure}
                  </div>
                  <p className="text-[11px] text-slate-500">{sopResult.disclaimer}</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

const DOC_TYPE_OPTIONS: Array<{ value: DocumentIntelligenceType; label: string }> = [
  { value: 'INSPECTION_REPORT', label: '1. Food Safety Inspection Report' },
  { value: 'FOOD_LICENCE', label: '2. Food Business Licence / Registration' },
  { value: 'FOOD_HANDLER_CERT', label: '3. Food Handler / FoSTaC Certificate' },
  { value: 'SUPPLIER_DOC', label: '4. Supplier Compliance / Quality Certificate' },
  { value: 'CALIBRATION_CERT', label: '5. Thermometer Calibration / Water Lab Report' },
  { value: 'FOOD_INVOICE_OCR', label: '6. Food Delivery Invoice & Batch Dispatch OCR' },
  { value: 'FOOD_LABEL_OCR', label: '7. Packaged Food Label (Batch, Mfg/Expiry, Ingredients OCR)' },
];

export function InspectionReportAnalyserPage() {
  const [file, setFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState<DocumentIntelligenceType>('INSPECTION_REPORT');
  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<DocumentExtractionResult | null>(null);
  const [humanConfirmed, setHumanConfirmed] = useState(false);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Select a PDF, PNG, JPEG, or WebP document first.');
      return;
    }
    setLoading(true);
    setError(null);
    setExtraction(null);
    setHumanConfirmed(false);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('documentType', documentType);
      fd.append('language', language);
      const res = await apiFetch<DocumentExtractionResult>('/api/ai/document-extract', {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setExtraction(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document extraction failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell
      title="7-Type AI Food-Safety Document Intelligence"
      breadcrumb="AI Safety Intelligence / Multimodal Document & Label OCR"
    >
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleAnalyze}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div>
            <h2 className="text-base font-semibold text-[#0B1F3A]">Upload Compliance Document, Invoice, or Label</h2>
            <p className="text-xs text-slate-600 mt-1">
              Server-side Gemini multimodal extraction computes a SHA-256 digest and extracts structured compliance fields across 7 food-safety document classes.
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <strong>Credential Integrity Policy:</strong> Extracted fields require explicit human confirmation and
            are <strong>never</strong> automatically converted into cryptographically signed verifiable credentials.
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Document Class</label>
            <select
              value={documentType}
              onChange={(e) => setDocumentType(e.target.value as DocumentIntelligenceType)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              {DOC_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Document / Label File (PDF / PNG / JPEG / WebP · max 10 MB)
            </label>
            <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer hover:border-teal-600 hover:bg-teal-50/20 transition-colors text-center">
              <Upload className="w-6 h-6 text-teal-700" />
              <span className="mt-2 text-xs font-medium text-slate-700">
                {file ? file.name : 'Click to choose PDF or photo'}
              </span>
              {file && (
                <span className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {(file.size / 1024).toFixed(1)} KB · {file.type}
                </span>
              )}
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Output Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="en">English</option>
              <option value="hi">Hindi (हिन्दी)</option>
              <option value="kn">Kannada (ಕನ್ನಡ)</option>
              <option value="ta">Tamil (தமிழ்)</option>
              <option value="te">Telugu (తెలుగు)</option>
            </select>
          </div>

          {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}

          <button
            type="submit"
            disabled={loading || !file}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <FileSearch className="w-4 h-4" />
            <span>{loading ? 'Hashing & Extracting with Gemini...' : 'Extract Structured Fields'}</span>
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          {!extraction ? (
            <div className="py-12 text-center space-y-2">
              <FileSearch className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-700">No Document Analysed Yet</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Upload an inspection report, licence scan, FoSTaC certificate, calibration lab sheet, supplier invoice, or food label to extract structured compliance metadata with SHA-256 provenance.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-2 pb-4 border-b border-slate-200">
                <div>
                  <div className="text-xs text-slate-500 font-mono">
                    {extraction.document_type.replace(/_/g, ' ')} · ID: {extraction.relevant_identifier} · Expiry:{' '}
                    {extraction.expiry_date}
                  </div>
                  <h3 className="text-lg font-bold text-[#0B1F3A] mt-0.5">{extraction.organisation_name}</h3>
                </div>
                <div className="text-right space-y-1">
                  <OutcomeText outcome={extraction.extraction_confidence} />
                  <div>
                    <EvidenceClassText classification={extraction.evidence_classification} compact />
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono break-all text-slate-700">
                <strong>File SHA-256 Digest:</strong> {extraction.file_sha256}
              </div>

              <p className="text-sm text-slate-700 leading-relaxed">{extraction.summary}</p>

              {extraction.product_or_batch_details.length > 0 && (
                <div className="p-4 rounded-lg bg-teal-50/40 border border-teal-200 text-xs">
                  <div className="font-semibold text-teal-900 mb-1.5">Extracted Product / Batch / Label Details</div>
                  <ul className="list-disc pl-4 space-y-1 text-slate-800">
                    {extraction.product_or_batch_details.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-[#0B1F3A] mb-1.5">Observations</div>
                  <ul className="list-disc pl-4 space-y-1 text-slate-700">
                    {extraction.observations.length > 0 ? (
                      extraction.observations.map((o, i) => <li key={i}>{o}</li>)
                    ) : (
                      <li>None explicitly stated in document.</li>
                    )}
                  </ul>
                </div>

                <div className="p-4 rounded-lg bg-red-50/50 border border-red-200">
                  <div className="font-semibold text-red-900 mb-1.5">Violations / Gaps Identified</div>
                  <ul className="list-disc pl-4 space-y-1 text-red-800">
                    {extraction.violations.length > 0 ? (
                      extraction.violations.map((v, i) => <li key={i}>{v}</li>)
                    ) : (
                      <li>No violations explicitly stated in document.</li>
                    )}
                  </ul>
                </div>

                <div className="p-4 rounded-lg bg-teal-50/50 border border-teal-200">
                  <div className="font-semibold text-teal-900 mb-1.5">Corrective Actions</div>
                  <ul className="list-disc pl-4 space-y-1 text-teal-900">
                    {extraction.corrective_actions.length > 0 ? (
                      extraction.corrective_actions.map((c, i) => <li key={i}>{c}</li>)
                    ) : (
                      <li>None explicitly stated in document.</li>
                    )}
                  </ul>
                </div>

                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-[#0B1F3A] mb-1.5">Dates, Deadlines &amp; Source Pages</div>
                  <div className="space-y-1 text-slate-700">
                    <div>
                      <strong>Dates:</strong> {extraction.dates.join(', ') || 'Not stated'}
                    </div>
                    <div>
                      <strong>Deadlines:</strong> {extraction.compliance_deadlines.join(', ') || 'Not stated'}
                    </div>
                    <div>
                      <strong>Pages:</strong> {extraction.source_pages.join(', ') || 'Not stated'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Mandatory Human-in-the-Loop Confirmation */}
              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 space-y-2 text-xs">
                <label className="flex items-start gap-2.5 cursor-pointer text-amber-950 font-medium">
                  <input
                    type="checkbox"
                    checked={humanConfirmed}
                    onChange={(e) => setHumanConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I have manually verified the extracted values against the original document. I acknowledge this
                    extraction is an internal compliance aid and NOT a cryptographically signed verifiable credential.
                  </span>
                </label>
                {humanConfirmed && (
                  <div className="text-emerald-800 font-semibold flex items-center gap-1.5 pt-1">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Human verification acknowledged for internal compliance tracking.</span>
                  </div>
                )}
              </div>

              <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                {extraction.disclaimer}
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

export function KitchenVisionPrototypePage() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState<
    'GENERAL_KITCHEN' | 'PPE_HAIRNET' | 'HANDWASHING' | 'PACKAGING_DAMAGE' | 'STORAGE_PEST'
  >('GENERAL_KITCHEN');
  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<KitchenVisionObservationResult | null>(null);

  const handleSelectImage = (selected: File | null) => {
    setFile(selected);
    setResult(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(selected ? URL.createObjectURL(selected) : null);
  };

  const handleObserve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Upload or capture a kitchen photograph first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('focusMode', focusMode);
      fd.append('language', language);
      const res = await apiFetch<KitchenVisionObservationResult>('/api/ai/vision-observe', {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vision observation request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell
      title="AI Computer Vision Kitchen Hygiene Observation"
      breadcrumb="AI Safety Intelligence / Computer Vision Observation (Evidence Class F)"
    >
      <div className="space-y-5">
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <strong>AI-ASSISTED OBSERVATION · EVIDENCE CLASS F (AI INFERENCE):</strong> Computer vision assists
            human supervisors by highlighting visible kitchen observations (uncovered food, open bins,
            PPE/hairnet posture, packaging damage). A single photograph <strong>cannot</strong> establish food
            temperatures, hidden contamination, or official FSSAI compliance, and does not replace human
            inspections.
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleObserve}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div>
              <h2 className="text-base font-semibold text-[#0B1F3A]">Capture or Upload Kitchen Photo</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Supports PNG, JPEG, or WebP images. Computes SHA-256 hash server-side.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Inspection Focus Area</label>
              <select
                value={focusMode}
                onChange={(e) => setFocusMode(e.target.value as typeof focusMode)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="GENERAL_KITCHEN">General Kitchen Surface, Covered Food &amp; Waste</option>
                <option value="PPE_HAIRNET">Protective Gear (Hairnets, Aprons, Gloves)</option>
                <option value="HANDWASHING">Handwashing Station &amp; Posture Check</option>
                <option value="PACKAGING_DAMAGE">Supplier Packaging Integrity &amp; Leakage</option>
                <option value="STORAGE_PEST">Storage Arrangement &amp; Visible Pest Signs</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Observation Language</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="kn">Kannada (ಕನ್ನಡ)</option>
                <option value="ta">Tamil (தமிழ்)</option>
                <option value="te">Telugu (తెలుగు)</option>
              </select>
            </div>

            <label className="flex flex-col items-center justify-center p-5 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer hover:border-teal-600 text-center">
              <Camera className="w-6 h-6 text-teal-700" />
              <span className="mt-2 text-xs font-medium text-slate-700">
                {file ? file.name : 'Choose Image or Capture with Camera'}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                capture="environment"
                onChange={(e) => handleSelectImage(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>

            {previewUrl && (
              <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={previewUrl}
                  alt="Selected kitchen observation preview"
                  className="w-full max-h-56 object-contain"
                />
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
            )}

            <button
              type="submit"
              disabled={loading || !file}
              className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Camera className="w-4 h-4" />
              <span>{loading ? 'Analysing Kitchen Photograph...' : 'Analyse Visible Observations'}</span>
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            {!result ? (
              <div className="py-12 text-center space-y-2">
                <Camera className="w-8 h-8 text-slate-400 mx-auto" />
                <div className="text-sm font-semibold text-slate-700">Awaiting Kitchen Photograph</div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Upload a photo of prep surfaces, storage racks, or packaging to receive structured visual
                  observations paired with mandatory human follow-up prompts.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <div>
                    <div className="text-[11px] font-mono text-slate-500">
                      AI VISION OBSERVATION · Ref: {result.image_reference}
                    </div>
                    <h3 className="text-base font-bold text-[#0B1F3A] mt-0.5">Visual Observation Findings</h3>
                  </div>
                  <EvidenceClassText classification={result.evidence_classification} compact />
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono break-all text-slate-600">
                  Image SHA-256: {result.file_sha256}
                </div>

                <p className="text-sm text-slate-800 leading-relaxed">{result.overall_observation_summary}</p>

                <div className="space-y-3">
                  {result.detections.map((det, idx) => (
                    <div key={idx} className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0B1F3A]">{det.category}</span>
                        <span className="font-mono text-[11px] text-slate-600">Confidence: {det.confidence}</span>
                      </div>
                      <p className="text-slate-800">{det.observation}</p>
                      <div className="text-amber-900">
                        <strong>Potential Concern:</strong> {det.potential_concern}
                      </div>
                      <div className="text-teal-900">
                        <strong>Suggested Human Inspection:</strong> {det.suggested_human_inspection}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 space-y-1">
                  <div className="font-semibold">Limitations</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {result.limitations.map((lim, i) => (
                      <li key={i}>{lim}</li>
                    ))}
                  </ul>
                </div>

                <p className="text-[11px] text-slate-500">{result.disclaimer}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
