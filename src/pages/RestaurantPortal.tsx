import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CheckSquare,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Square,
  Thermometer,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ChecklistItem,
  FoodBatch,
  InspectionRecord,
  Restaurant,
  SensorEvent,
  SethuCredentialRecord,
  SethuIntegrationState,
  SethuPresentationRecord,
  SethuRestaurantDidMapping,
  SethuVerificationHistoryRecord,
  SupportedLanguage,
  TrainingRecord,
  VerifiableCredential,
  VerificationPurpose,
} from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { SethuVerificationCard } from '../components/SethuVerificationCard';
import { formatCredentialType, formatDateShort, formatDateTime, OutcomeText } from '../components/StatusText';
import { ApiError, apiFetch } from '../lib/api';

interface SethuWalletPayload {
  restaurant: Restaurant;
  holderDidMapping: SethuRestaurantDidMapping | null;
  credentials: SethuCredentialRecord[];
  disclosableClaims: string[];
}

interface SethuStatusLight {
  teamName: 'CHAINFORGE';
  baseUrl: string;
  apiKeyConfigured: boolean;
  liveHealth: { ok: boolean };
  state: SethuIntegrationState;
}

interface RestaurantOverview {
  restaurant: Restaurant;
  credentials: VerifiableCredential[];
  inspections: InspectionRecord[];
  trainingRecords: TrainingRecord[];
  checklist: ChecklistItem[];
  batches: FoodBatch[];
  sensorEvents: SensorEvent[];
  reminders: Array<{
    credentialId: string;
    credentialType: string;
    status: string;
    expiryDate: string;
    daysRemaining: number;
  }>;
}

interface CompliancePlan {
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
}

export function RestaurantDashboardPage() {
  const [data, setData] = useState<RestaurantOverview | null>(null);
  const [plan, setPlan] = useState<CompliancePlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [error, setError] = useState<string | null>(null);
  const [sethuStatus, setSethuStatus] = useState<SethuStatusLight | null>(null);
  const [provisioningDid, setProvisioningDid] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, sethu] = await Promise.all([
        apiFetch<RestaurantOverview>('/api/restaurant/overview'),
        apiFetch<SethuStatusLight>('/api/sethu/status').catch(() => null),
      ]);
      setData(res);
      if (sethu) setSethuStatus(sethu);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load restaurant workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleProvisionHolderDid = async (restaurantId: string) => {
    setProvisioningDid(true);
    setError(null);
    try {
      await apiFetch(`/api/sethu/restaurants/${encodeURIComponent(restaurantId)}/holder-did`, {
        method: 'POST',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not provision Sethu Organization Holder DID.');
    } finally {
      setProvisioningDid(false);
    }
  };

  const runComplianceAssistant = useCallback(async (lang: SupportedLanguage) => {
    setAiLoading(true);
    try {
      const res = await apiFetch<CompliancePlan>('/api/ai/compliance-assistant', {
        method: 'POST',
        body: { language: lang },
      });
      setPlan(res);
    } catch {
      // Handled inside response
    } finally {
      setAiLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const loadedRestaurantId = data?.restaurant.id;
  useEffect(() => {
    if (loadedRestaurantId) {
      runComplianceAssistant(language);
    }
  }, [loadedRestaurantId, language, runComplianceAssistant]);

  const activeCount = (data?.credentials ?? []).filter(
    (c) => c.status === 'ACTIVE' && Date.parse(c.expiryDate) >= Date.now()
  ).length;
  const expiredCount = (data?.credentials ?? []).filter(
    (c) => c.status === 'EXPIRED' || (c.status === 'ACTIVE' && Date.parse(c.expiryDate) < Date.now())
  ).length;
  const revokedCount = (data?.credentials ?? []).filter((c) => c.status === 'REVOKED').length;
  const completedChecklist = (data?.checklist ?? []).filter((i) => i.completed).length;

  const complianceChartData = [
    { name: 'Active Creds', count: activeCount },
    { name: 'Expired Creds', count: expiredCount },
    { name: 'Revoked Creds', count: revokedCount },
    { name: 'Checklist Done', count: completedChecklist },
    { name: 'Cold Alerts', count: (data?.sensorEvents ?? []).filter((s) => s.isAnomaly).length },
  ];

  return (
    <AppShell
      title={data ? `${data.restaurant.name} — Operations Hub` : 'Restaurant Holder Dashboard'}
      breadcrumb="Restaurant Portal / Overview"
      actions={
        <Link
          to="/restaurant/wallet"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap"
        >
          <QrCode className="w-3.5 h-3.5" />
          <span>Wallet &amp; QR</span>
        </Link>
      }
    >
      {loading && <div className="p-8 text-sm text-slate-500">Loading restaurant profile...</div>}
      {error && <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}

      {data && (
        <div className="space-y-6">
          {/* Trust Profile Header */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500 font-mono">
                Trust ID: {data.restaurant.trustId} · Premises: {data.restaurant.premisesRef} · Licence Ref: {data.restaurant.fssaiDemoRef}
              </div>
              <h2 className="mt-1 text-xl font-bold text-[#0B1F3A]">{data.restaurant.name}</h2>
              <p className="text-sm text-slate-600 mt-0.5">
                {data.restaurant.address}, {data.restaurant.city}, {data.restaurant.state} · {data.restaurant.category}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                to={`/trust/${data.restaurant.trustId}`}
                className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Public Trust Profile
              </Link>
              <Link
                to="/ai/hygiene"
                className="px-3 py-2 text-xs font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#132F52] whitespace-nowrap"
              >
                Run AI Hygiene Analysis
              </Link>
            </div>
          </div>

          {/* Sethu Unique Organization Holder DID Strip */}
          {(() => {
            const holderMapping = sethuStatus?.state.restaurantDidMappings.find(
              (m) => m.restaurantId === data.restaurant.id
            );
            return (
              <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs space-y-0.5">
                  <div className="flex items-center gap-2 font-semibold text-[#0B1F3A]">
                    <Link2 className="w-3.5 h-3.5 text-teal-700" />
                    <span>Sethu Decentralised Organization Holder DID</span>
                  </div>
                  {holderMapping ? (
                    <div className="font-mono text-teal-800 break-all">
                      {holderMapping.holderDid} · Subject: {holderMapping.subjectType} · Role: {holderMapping.role}
                    </div>
                  ) : (
                    <div className="text-slate-500">
                      Unique Organization Holder DID not provisioned yet for {data.restaurant.name}.
                      {!sethuStatus?.apiKeyConfigured && ' Requires backend SETHU_API_KEY secret.'}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {!holderMapping && sethuStatus?.apiKeyConfigured && (
                    <button
                      type="button"
                      disabled={provisioningDid}
                      onClick={() => handleProvisionHolderDid(data.restaurant.id)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                    >
                      {provisioningDid ? 'Creating Sethu DID...' : 'Create Holder DID'}
                    </button>
                  )}
                  <Link
                    to="/restaurant/wallet"
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    Open Sethu Wallet
                  </Link>
                </div>
              </div>
            );
          })()}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">Valid Credentials</div>
              <div className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">{activeCount}</div>
              <div className="text-xs text-slate-500 mt-0.5">
                {expiredCount} expired · {revokedCount} revoked
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">Daily Hygiene Checklist</div>
              <div className="mt-1 text-2xl font-bold text-[#0B1F3A] tabular-nums">
                {completedChecklist}/{data.checklist.length}
              </div>
              <Link to="/restaurant/checklist" className="text-xs text-teal-700 font-medium hover:underline">
                Update checklist
              </Link>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">Tracked Food Batches</div>
              <div className="mt-1 text-2xl font-bold text-[#0B1F3A] tabular-nums">{data.batches.length}</div>
              <Link to="/supply-chain/batches" className="text-xs text-teal-700 font-medium hover:underline">
                View hash-chained ledger
              </Link>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">Simulated Cold-Chain Alerts</div>
              <div className="mt-1 text-2xl font-bold text-red-700 tabular-nums">
                {data.sensorEvents.filter((s) => s.isAnomaly).length}
              </div>
              <Link to="/supply-chain/cold-chain" className="text-xs text-teal-700 font-medium hover:underline">
                Inspect sensors
              </Link>
            </div>
          </div>

          {/* Compliance Analytics + AI Compliance Assistant */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-semibold text-[#0B1F3A]">Compliance Overview</h3>
              <p className="text-xs text-slate-500 mt-0.5">Live counts from persisted restaurant records</p>
              <div className="h-60 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={complianceChartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#0F766E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-3 text-[11px] text-slate-500">
                Restaurants cannot self-issue official regulatory credentials; new or renewed credentials
                must be signed by an enrolled Authorised Issuer.
              </p>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Bot className="w-5 h-5 text-teal-700" />
                  <div>
                    <h3 className="text-base font-semibold text-[#0B1F3A]">AI Compliance Assistant</h3>
                    <div className="text-xs text-slate-500">
                      Deterministic gap detection + Gemini plain-language prioritisation
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
                    className="text-xs border border-slate-300 rounded-md px-2 py-1.5 bg-white"
                    aria-label="Compliance briefing language"
                  >
                    <option value="en">English</option>
                    <option value="hi">Hindi (हिन्दी)</option>
                    <option value="kn">Kannada (ಕನ್ನಡ)</option>
                    <option value="ta">Tamil (தமிழ்)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => runComplianceAssistant(language)}
                    disabled={aiLoading}
                    className="p-1.5 text-slate-600 hover:text-slate-900 border border-slate-300 rounded-md"
                    title="Refresh compliance briefing"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {plan?.aiSummary && (
                <div className="mt-4 p-4 rounded-lg bg-teal-50/60 border border-teal-100 text-sm text-slate-800 leading-relaxed">
                  <div className="text-xs font-semibold text-teal-900 mb-1">Gemini Executive Briefing (AI Guidance)</div>
                  {plan.aiSummary}
                </div>
              )}

              {plan?.aiError && (
                <div className="mt-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {plan.aiError} Deterministic compliance actions remain fully active below.
                </div>
              )}

              <div className="mt-4 space-y-2.5 flex-1">
                {(plan?.deterministicActions ?? []).map((act) => (
                  <div key={act.id} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{act.title}</span>
                      <OutcomeText outcome={act.priority} />
                    </div>
                    <div className="text-xs text-slate-600 mt-1">
                      <span className="font-medium text-slate-700">Evidence:</span> {act.evidence}
                    </div>
                    <div className="text-xs text-teal-800 mt-1">
                      <span className="font-medium">Action:</span> {act.recommendedAction}
                    </div>
                  </div>
                ))}
                {plan && plan.deterministicActions.length === 0 && (
                  <div className="p-4 text-sm text-emerald-800 bg-emerald-50 rounded-lg">
                    No open compliance gaps detected across credentials, checklist, or sensors.
                  </div>
                )}
              </div>
              {plan && <p className="mt-3 text-[11px] text-slate-500">{plan.disclaimer}</p>}
            </div>
          </div>

          {/* Inspection & Training Records */}
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-semibold text-[#0B1F3A]">Inspection History</h3>
              <div className="mt-4 space-y-3">
                {data.inspections.map((insp) => (
                  <div key={insp.id} className="p-4 rounded-lg border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-semibold text-slate-900">
                        {formatDateShort(insp.inspectionDate)} · {insp.scoreSummary}
                      </div>
                      <OutcomeText outcome={insp.outcome} />
                    </div>
                    <div className="text-xs text-slate-500">Scheme: {insp.schemeVersion}</div>
                    <ul className="text-xs text-slate-700 list-disc pl-4 space-y-1">
                      {insp.observations.map((o, i) => (
                        <li key={i}>{o}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-semibold text-[#0B1F3A]">Food Handler Training Records</h3>
              <div className="mt-4 space-y-3">
                {data.trainingRecords.map((tr) => (
                  <div key={tr.id} className="p-4 rounded-lg border border-slate-200 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{tr.courseName}</div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {tr.providerName} · {tr.trainedStaffCount} staff · Ref {tr.supervisorRef}
                      </div>
                      <div className="text-xs font-mono text-slate-500 mt-1 tabular-nums">
                        {formatDateShort(tr.completionDate)} → {formatDateShort(tr.expiryDate)}
                      </div>
                    </div>
                    <OutcomeText outcome={tr.status} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export function RestaurantWalletPage() {
  const [data, setData] = useState<RestaurantOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [purpose, setPurpose] = useState<VerificationPurpose>('CONSUMER_DINING_CHECK');
  const [qrResult, setQrResult] = useState<{
    qrDataUrl: string;
    qrPayload: string;
    verificationPath: string;
    securityNote: string;
  } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sethuStatus, setSethuStatus] = useState<SethuStatusLight | null>(null);
  const [sethuWallet, setSethuWallet] = useState<SethuWalletPayload | null>(null);
  const [sethuBusy, setSethuBusy] = useState<string | null>(null);
  const [selectedDisclose, setSelectedDisclose] = useState<string[]>([
    'restaurant_name',
    'licence_reference',
    'business_category',
    'district',
    'expiry_date',
  ]);
  const [sethuQrPres, setSethuQrPres] = useState<{
    presentation: SethuPresentationRecord;
    qrPayloadUrl: string;
    qrDataUrl: string;
  } | null>(null);
  const [sethuVerifyResult, setSethuVerifyResult] = useState<SethuVerificationHistoryRecord | null>(null);
  const [copiedSethuQr, setCopiedSethuQr] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [res, sethu] = await Promise.all([
        apiFetch<RestaurantOverview>('/api/restaurant/overview'),
        apiFetch<SethuStatusLight>('/api/sethu/status').catch(() => null),
      ]);
      setData(res);
      if (sethu) {
        setSethuStatus(sethu);
        const mapping = sethu.state.restaurantDidMappings.find((m) => m.restaurantId === res.restaurant.id);
        if (sethu.apiKeyConfigured && mapping) {
          const wallet = await apiFetch<SethuWalletPayload>(
            `/api/sethu/wallet/${encodeURIComponent(res.restaurant.id)}`
          ).catch(() => null);
          if (wallet) {
            setSethuWallet(wallet);
            if (wallet.disclosableClaims.length > 0) {
              setSelectedDisclose(wallet.disclosableClaims);
            }
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load credential wallet.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleProvisionDidFromWallet = async () => {
    if (!data) return;
    setSethuBusy('did');
    setError(null);
    try {
      await apiFetch(`/api/sethu/restaurants/${encodeURIComponent(data.restaurant.id)}/holder-did`, {
        method: 'POST',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Sethu holder DID.');
    } finally {
      setSethuBusy(null);
    }
  };

  const handleExportSethuCredential = async (credentialId: string) => {
    try {
      const exported = await apiFetch<{ media_type: string; filename: string; credential: string }>(
        `/api/sethu/credentials/${encodeURIComponent(credentialId)}/export`
      );
      const blob = new Blob([exported.credential], { type: exported.media_type || 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = exported.filename || `${credentialId}.sd-jwt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export Sethu credential.');
    }
  };

  const handleCreateSethuPresentation = async (credentialId: string) => {
    if (!data) return;
    setSethuBusy(`pres-${credentialId}`);
    setError(null);
    setSethuVerifyResult(null);
    try {
      const res = await apiFetch<{
        presentation: SethuPresentationRecord;
        qrPayloadUrl: string;
        qrDataUrl: string;
      }>('/api/sethu/presentations/create', {
        method: 'POST',
        body: {
          credentialId,
          restaurantId: data.restaurant.id,
          disclose: selectedDisclose,
        },
      });
      setSethuQrPres(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create selective-disclosure Sethu presentation.');
    } finally {
      setSethuBusy(null);
    }
  };

  const handleVerifySethuPres = async (presentationId: string, refreshNonceForReverify = false) => {
    setSethuBusy(`verify-${presentationId}`);
    setError(null);
    try {
      const res = await apiFetch<{ verification: SethuVerificationHistoryRecord }>('/api/sethu/verify', {
        method: 'POST',
        body: { presentationId, refreshNonceForReverify },
      });
      setSethuVerifyResult(res.verification);
    } catch (err) {
      if (err instanceof ApiError && err.data && typeof err.data === 'object' && 'verification' in err.data) {
        setSethuVerifyResult((err.data as { verification: SethuVerificationHistoryRecord }).verification);
      } else {
        setError(err instanceof Error ? err.message : 'Live Sethu verification failed.');
      }
    } finally {
      setSethuBusy(null);
    }
  };

  const handleGenerateQr = async (selectedPurpose = purpose) => {
    setGenerating(true);
    setError(null);
    try {
      const res = await apiFetch<{
        qrDataUrl: string;
        qrPayload: string;
        verificationPath: string;
        securityNote: string;
      }>('/api/restaurant/qr', {
        method: 'POST',
        body: { purpose: selectedPurpose },
      });
      setQrResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate QR code.');
    } finally {
      setGenerating(false);
    }
  };

  const walletRestaurantId = data?.restaurant.id;
  useEffect(() => {
    if (walletRestaurantId && !qrResult) {
      handleGenerateQr('CONSUMER_DINING_CHECK');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletRestaurantId]);

  const holderMapping = data
    ? sethuWallet?.holderDidMapping ||
      sethuStatus?.state.restaurantDidMappings.find((m) => m.restaurantId === data.restaurant.id) ||
      null
    : null;
  const liveHeldCreds =
    sethuWallet?.credentials ||
    (holderMapping
      ? sethuStatus?.state.heldCredentials.filter((c) => c.holder_did === holderMapping.holderDid) ?? []
      : []);

  return (
    <AppShell
      title="Restaurant Credential Wallet & Safe QR Generator"
      breadcrumb="Restaurant Portal / Wallet & QR"
    >
      {loading && !data && <div className="mb-4 p-8 text-sm text-slate-500">Loading credential wallet...</div>}
      {error && <div className="mb-4 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left: Credential Wallet */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">LOCAL ED25519 VERIFIER</div>
                <h2 className="text-base font-semibold text-[#0B1F3A]">Received Verifiable Credentials (Local Simulation)</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Signed by enrolled local authorities using Ed25519 · Holders cannot edit or self-issue credentials
                </p>
              </div>
              <button
                type="button"
                onClick={loadData}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            </div>

            <div className="mt-5 space-y-3">
              {(data?.credentials ?? []).map((cred) => (
                <div key={cred.credentialId} className="p-4 rounded-lg border border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#0B1F3A]">
                        {formatCredentialType(cred.credentialType)}
                      </div>
                      <div className="text-xs text-slate-500">
                        {cred.issuerName} · <span className="font-mono">{cred.credentialId}</span>
                      </div>
                    </div>
                    <OutcomeText outcome={cred.status} />
                  </div>
                  <p className="text-xs text-slate-700">{cred.claims.summary}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500 tabular-nums">
                    <span>Issued: {formatDateShort(cred.issueDate)}</span>
                    <span>Expires: {formatDateShort(cred.expiryDate)}</span>
                    <span>Algorithm: {cred.signatureAlgorithm}</span>
                  </div>
                  {cred.revocationReason && (
                    <div className="text-xs text-red-700 font-medium pt-1">
                      Revocation notice: {cred.revocationReason}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Live Sethu Decentralised Credential Wallet */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Sethu Credential Wallet (ChainForge)</span>
                </div>
                <h2 className="text-base font-semibold text-[#0B1F3A] mt-0.5">
                  Live Held Sethu Credentials (Selective Disclosure)
                </h2>
              </div>
              <Link to="/sethu" className="text-xs font-semibold text-teal-700 hover:underline">
                Sethu Trust Hub
              </Link>
            </div>

            {sethuStatus && !sethuStatus.apiKeyConfigured && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <KeyRound className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Backend secret <span className="font-mono font-semibold">SETHU_API_KEY</span> is not configured yet.
                  Add it in AI Studio Settings → Secrets to query live held credentials and generate Sethu SD-JWT
                  presentations.
                </span>
              </div>
            )}

            {holderMapping ? (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-0.5">
                <div className="text-slate-500">Restaurant Organization Holder DID</div>
                <div className="font-mono font-semibold text-[#0B1F3A] break-all">{holderMapping.holderDid}</div>
              </div>
            ) : (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-slate-600">No Sethu Organization Holder DID provisioned for this restaurant yet.</span>
                {sethuStatus?.apiKeyConfigured && (
                  <button
                    type="button"
                    disabled={sethuBusy !== null}
                    onClick={handleProvisionDidFromWallet}
                    className="px-3 py-1.5 font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52] disabled:opacity-50"
                  >
                    {sethuBusy === 'did' ? 'Creating DID...' : 'Create Holder DID'}
                  </button>
                )}
              </div>
            )}

            {/* Disclosable Claim Toggles */}
            {liveHeldCreds.length > 0 && (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <div className="text-xs font-semibold text-slate-800">
                  Selective-Disclosure Claims to Include in QR Presentation
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    'restaurant_name',
                    'licence_reference',
                    'business_category',
                    'district',
                    'expiry_date',
                  ].map((claimKey) => {
                    const checked = selectedDisclose.includes(claimKey);
                    return (
                      <label
                        key={claimKey}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-white border border-slate-200 text-[11px] font-mono cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedDisclose((prev) =>
                              checked ? prev.filter((c) => c !== claimKey) : [...prev, claimKey]
                            );
                          }}
                        />
                        <span>{claimKey}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {liveHeldCreds.length === 0 ? (
              <p className="text-xs text-slate-500">
                No Sethu credentials held by this restaurant yet. Issue a{' '}
                <span className="font-mono">chainforge-foodsafe-licence-v1</span> credential from the Issuer Portal once
                Sethu administrator approvals are granted.
              </p>
            ) : (
              <div className="space-y-3">
                {liveHeldCreds.map((sc) => (
                  <div key={sc.credential_id} className="p-4 rounded-lg border border-slate-200 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-[#0B1F3A]">
                          {sc.schema_id === 'chainforge-foodsafe-licence-v1'
                            ? 'Food Business Licence (Sethu)'
                            : sc.schema_id}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 break-all">
                          ID: {sc.credential_id} · Issuer: {sc.issuer_did}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded font-bold border ${
                          sc.revoked
                            ? 'bg-red-50 text-red-800 border-red-200'
                            : sc.suspended
                              ? 'bg-amber-50 text-amber-900 border-amber-300'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        {sc.revoked ? 'REVOKED' : sc.suspended ? 'SUSPENDED' : 'ACTIVE'}
                      </span>
                    </div>

                    {sc.claims && Object.keys(sc.claims).length > 0 && (
                      <div className="grid sm:grid-cols-2 gap-1.5 bg-slate-50 p-2.5 rounded border border-slate-100">
                        {Object.entries(sc.claims).map(([k, v]) => (
                          <div key={k} className="truncate">
                            <span className="font-mono text-slate-500">{k}: </span>
                            <span className="text-slate-900 font-medium">{String(v)}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="font-mono text-[11px] text-slate-500">
                        Format: {sc.format}
                        {sc.valid_until ? ` · Expires: ${formatDateShort(sc.valid_until)}` : ''}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleExportSethuCredential(sc.credential_id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 rounded hover:bg-slate-50"
                        >
                          <Download className="w-3 h-3" />
                          <span>Export</span>
                        </button>
                        <button
                          type="button"
                          disabled={sethuBusy !== null || selectedDisclose.length === 0}
                          onClick={() => handleCreateSethuPresentation(sc.credential_id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 disabled:opacity-50"
                        >
                          <QrCode className="w-3 h-3" />
                          <span>
                            {sethuBusy === `pres-${sc.credential_id}`
                              ? 'Creating Presentation...'
                              : 'Generate Sethu QR Presentation'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {sethuQrPres && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-5 flex flex-col items-center text-center">
                  <img
                    src={sethuQrPres.qrDataUrl}
                    alt="Sethu selective-disclosure QR"
                    className="w-44 h-44 bg-white p-2 rounded border border-slate-200"
                  />
                </div>
                <div className="sm:col-span-7 space-y-2 text-xs">
                  <div className="font-semibold text-[#0B1F3A]">
                    Sethu Presentation Ready ({sethuQrPres.presentation.id})
                  </div>
                  <div className="text-slate-600">
                    Reveals only: <span className="font-mono">{sethuQrPres.presentation.disclosedClaims.join(', ')}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 break-all">
                    Audience: {sethuQrPres.presentation.audience} · Nonce expires{' '}
                    {formatDateTime(sethuQrPres.presentation.expiresAt)}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={sethuBusy !== null}
                      onClick={() => handleVerifySethuPres(sethuQrPres.presentation.id, false)}
                      className="px-3 py-1.5 font-semibold text-white bg-[#0B1F3A] rounded hover:bg-[#132F52] disabled:opacity-50"
                    >
                      Verify Live (/v1/verify)
                    </button>
                    <a
                      href={sethuQrPres.qrDataUrl}
                      download={`sethu-qr-${sethuQrPres.presentation.id}.png`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-teal-700 rounded hover:bg-teal-800"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download QR PNG</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(sethuQrPres.qrPayloadUrl).catch(() => {});
                        setCopiedSethuQr(true);
                        setTimeout(() => setCopiedSethuQr(false), 2000);
                      }}
                      className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                    >
                      {copiedSethuQr ? 'Copied URL' : 'Copy QR Link'}
                    </button>
                    <button
                      type="button"
                      disabled={sethuBusy !== null}
                      onClick={() => handleCreateSethuPresentation(sethuQrPres.presentation.credentialId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 disabled:opacity-50"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Fresh Presentation</span>
                    </button>
                    <Link
                      to={`/verify?sethuPres=${encodeURIComponent(sethuQrPres.presentation.id)}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-teal-800 bg-white border border-teal-200 rounded hover:bg-teal-50"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Open Consumer Verifier</span>
                    </Link>
                  </div>
                </div>
              </div>
            )}

            {sethuVerifyResult && (
              <SethuVerificationCard
                record={sethuVerifyResult}
                busy={sethuBusy !== null}
                onReverifyFresh={
                  sethuVerifyResult.presentationId
                    ? () => handleVerifySethuPres(sethuVerifyResult.presentationId!, true)
                    : undefined
                }
                onTestReplay={
                  sethuVerifyResult.presentationId
                    ? () => handleVerifySethuPres(sethuVerifyResult.presentationId!, false)
                    : undefined
                }
              />
            )}
          </div>
        </div>

        {/* Right: Safe QR Code Generator */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-teal-800">
              <ShieldCheck className="w-4 h-4" />
              <span>Privacy-Preserving Verification QR</span>
            </div>
            <h2 className="mt-1 text-base font-semibold text-[#0B1F3A]">
              Generate Purpose-Bound QR Poster
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Encodes only the public verification URL for {data?.restaurant.trustId || 'your restaurant'}.
              Never embeds private credentials or owner personal data.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Verification Purpose</label>
            <select
              value={purpose}
              onChange={(e) => {
                const next = e.target.value as VerificationPurpose;
                setPurpose(next);
                handleGenerateQr(next);
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="CONSUMER_DINING_CHECK">Consumer Dining Check (Minimal Claims)</option>
              <option value="DELIVERY_PLATFORM_ONBOARDING">Delivery Aggregator Onboarding</option>
              <option value="SUPPLIER_PROCUREMENT_AUDIT">Supplier Procurement Audit</option>
              <option value="TRAINING_COMPLIANCE_CHECK">Training Compliance Check Only</option>
            </select>
          </div>

          {qrResult && (
            <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center text-center">
              <img
                src={qrResult.qrDataUrl}
                alt={`Verification QR code for ${data?.restaurant.name || 'restaurant'}`}
                className="w-56 h-56 rounded-lg bg-white p-2 border border-slate-200"
              />
              <div className="mt-3 text-sm font-bold text-[#0B1F3A]">{data?.restaurant.name}</div>
              <div className="text-xs font-mono text-slate-600">{data?.restaurant.trustId} · {purpose}</div>
              <div className="mt-2 text-[11px] font-mono text-slate-500 break-all">{qrResult.qrPayload}</div>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <a
                  href={qrResult.qrDataUrl}
                  download={`bharat-foodsafe-${data?.restaurant.trustId || 'qr'}.png`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download QR PNG</span>
                </a>
                <Link
                  to={qrResult.verificationPath}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Test Consumer Scan</span>
                </Link>
              </div>
              <p className="mt-3 text-[11px] text-slate-500">{qrResult.securityNote}</p>
            </div>
          )}

          {!qrResult && (
            <button
              type="button"
              disabled={generating}
              onClick={() => handleGenerateQr(purpose)}
              className="w-full py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800"
            >
              {generating ? 'Generating QR...' : 'Generate Verification QR'}
            </button>
          )}
        </div>
      </div>
    </AppShell>
  );
}

export function HygieneChecklistPage() {
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [restaurantName, setRestaurantName] = useState('Sample Kitchen');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadChecklist = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<RestaurantOverview>('/api/restaurant/overview');
      setItems(res.checklist);
      setRestaurantName(res.restaurant.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load checklist.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadChecklist();
  }, [loadChecklist]);

  const toggleItem = async (item: ChecklistItem) => {
    setBusyId(item.id);
    setError(null);
    try {
      const res = await apiFetch<{ item: ChecklistItem }>(
        `/api/restaurant/checklist/${encodeURIComponent(item.id)}`,
        {
          method: 'PATCH',
          body: { completed: !item.completed },
        }
      );
      setItems((prev) => prev.map((x) => (x.id === item.id ? res.item : x)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update checklist item.');
    } finally {
      setBusyId(null);
    }
  };

  const completed = items.filter((i) => i.completed).length;

  return (
    <AppShell
      title="Daily Hygiene & Schedule 4 Checklist"
      breadcrumb="Restaurant Portal / Hygiene Checklist"
      actions={
        <Link
          to="/ai/hygiene"
          className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap"
        >
          AI Risk Analysis
        </Link>
      }
    >
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-[#0B1F3A]">{restaurantName} — Self-Inspection Log</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Self-reported daily controls aligned with FSSAI Schedule 4 Part V · Persisted to audit trail
            </p>
          </div>
          <div className="text-sm font-semibold text-teal-800 tabular-nums">
            {completed} of {items.length} completed
          </div>
        </div>

        {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
        {loading && <div className="text-sm text-slate-500">Loading checklist...</div>}

        <div className="divide-y divide-slate-100">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={busyId === item.id}
              onClick={() => toggleItem(item)}
              className="w-full py-4 flex items-start gap-3.5 text-left hover:bg-slate-50/70 transition-colors disabled:opacity-60"
            >
              {item.completed ? (
                <CheckSquare className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <Square className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-teal-800 font-medium">
                  <span>{item.category}</span>
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-500 font-normal">{item.scheduleRef}</span>
                </div>
                <div className={`text-sm mt-0.5 ${item.completed ? 'text-slate-600 line-through' : 'text-slate-900 font-medium'}`}>
                  {item.itemText}
                </div>
                {item.completed && item.checkedBy && (
                  <div className="text-[11px] text-slate-500 mt-1">
                    Verified by {item.checkedBy} · {formatDateTime(item.checkedAt)}
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            <span>Self-reported operational log — distinct from issuer-signed inspection credentials.</span>
          </span>
          <Link to="/supply-chain/cold-chain" className="inline-flex items-center gap-1 text-teal-700 font-medium hover:underline">
            <Thermometer className="w-3.5 h-3.5" />
            <span>Check Chiller Sensors</span>
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
