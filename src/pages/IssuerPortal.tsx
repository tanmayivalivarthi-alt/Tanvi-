import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  Shield,
  ShieldOff,
  Store,
} from 'lucide-react';
import type {
  AuditLog,
  CredentialType,
  InspectionRecord,
  IssuerPublic,
  Organisation,
  Restaurant,
  SethuCredentialRecord,
  SethuIntegrationState,
  VerifiableCredential,
} from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { formatCredentialType, formatDateShort, formatDateTime, OutcomeText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';

interface SethuStatusLight {
  teamName: 'CHAINFORGE';
  baseUrl: string;
  apiKeyConfigured: boolean;
  liveHealth: { ok: boolean };
  state: SethuIntegrationState;
}

interface IssuerOverviewData {
  issuer: IssuerPublic | null;
  organisation: Organisation | null;
  allApprovedIssuers: IssuerPublic[];
  restaurants: Restaurant[];
  credentials: VerifiableCredential[];
  inspections: InspectionRecord[];
  auditLogs: AuditLog[];
}

export function IssuerDashboardPage() {
  const { user, demoLogin } = useAuth();
  const [data, setData] = useState<IssuerOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showNewRest, setShowNewRest] = useState(false);
  const [restForm, setRestForm] = useState({
    name: '',
    address: '',
    city: 'Chennai',
    state: 'Tamil Nadu',
    category: 'Full-Service Restaurant (DEMO)',
    ownerDisplayName: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [sethuStatus, setSethuStatus] = useState<SethuStatusLight | null>(null);
  const [sethuBusyId, setSethuBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, sethu] = await Promise.all([
        apiFetch<IssuerOverviewData>('/api/issuer/overview'),
        apiFetch<SethuStatusLight>('/api/sethu/status').catch(() => null),
      ]);
      setData(res);
      if (sethu) setSethuStatus(sethu);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load issuer dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, user?.id]);

  const handleProvisionHolderDid = async (restId: string) => {
    setSethuBusyId(restId);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ created: boolean; mapping: { holderDid: string; restaurantName: string } }>(
        `/api/sethu/restaurants/${encodeURIComponent(restId)}/holder-did`,
        { method: 'POST' }
      );
      setFeedback(
        `${res.created ? 'Created' : 'Linked'} Sethu Organization Holder DID ${res.mapping.holderDid} for ${res.mapping.restaurantName}.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to provision Sethu holder DID.');
    } finally {
      setSethuBusyId(null);
    }
  };

  const handleCreateRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await apiFetch<{ restaurant: Restaurant }>('/api/issuer/restaurants', {
        method: 'POST',
        body: restForm,
      });
      setFeedback(`Registered restaurant ${res.restaurant.name} with Trust ID ${res.restaurant.trustId}.`);
      setRestForm({
        name: '',
        address: '',
        city: 'Chennai',
        state: 'Tamil Nadu',
        category: 'Full-Service Restaurant (DEMO)',
        ownerDisplayName: '',
      });
      setShowNewRest(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register restaurant.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="Issuer & Inspector Dashboard"
      breadcrumb="Issuer Portal / Overview"
      actions={
        <Link
          to="/issuer/issue"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Issue Credential</span>
        </Link>
      }
    >
      {loading && <div className="p-8 text-sm text-slate-500">Loading issuer authority profile...</div>}
      {error && (
        <div className="mb-4 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div className="mb-4 p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {data && (
        <div className="space-y-6">
          {/* Authority Identity Profile */}
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-500">
                  Authorised Issuing Authority · {data.issuer?.authorityType || 'ADMIN VIEW'} ·{' '}
                  {data.issuer?.trustMode || 'DEMO_CRYPTO_ADAPTER'}
                </div>
                <h2 className="mt-1 text-xl font-bold text-[#0B1F3A]">
                  {data.issuer?.authorityName || 'Platform Governance View'}
                </h2>
                {data.issuer && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 font-mono">
                    <span>DID: {data.issuer.issuerDid}</span>
                    <span>·</span>
                    <span>Signing Key ID: {data.issuer.keyId} (Ed25519)</span>
                  </div>
                )}
              </div>

              {/* Quick Demo Authority Switcher so judges can issue all 3 credential types smoothly */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500">Switch Demo Authority:</span>
                <button
                  type="button"
                  onClick={() => demoLogin('issuer@foodsafe.demo')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    user?.email === 'issuer@foodsafe.demo'
                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Food Authority
                </button>
                <button
                  type="button"
                  onClick={() => demoLogin('inspector@foodsafe.demo')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    user?.email === 'inspector@foodsafe.demo'
                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Inspection Agency
                </button>
                <button
                  type="button"
                  onClick={() => demoLogin('trainer@foodsafe.demo')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    user?.email === 'trainer@foodsafe.demo'
                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Training Council
                </button>
              </div>
            </div>

            {data.issuer && (
              <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="text-slate-600">
                  <span className="font-medium text-slate-800">Authorised Credential Scope: </span>
                  {data.issuer.allowedCredentialTypes.map(formatCredentialType).join(' · ')}
                </div>
                <OutcomeText outcome={data.issuer.approvalStatus} />
              </div>
            )}
          </div>

          {/* Metrics Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">Registered Restaurants</div>
              <div className="mt-1.5 text-2xl font-bold text-[#0B1F3A] tabular-nums">
                {data.restaurants.length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">Credentials in Scope</div>
              <div className="mt-1.5 text-2xl font-bold text-[#0B1F3A] tabular-nums">
                {data.credentials.length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">Active Signed Credentials</div>
              <div className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
                {data.credentials.filter((c) => c.status === 'ACTIVE').length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">Revoked Credentials</div>
              <div className="mt-1.5 text-2xl font-bold text-red-700 tabular-nums">
                {data.credentials.filter((c) => c.status === 'REVOKED').length}
              </div>
            </div>
          </div>

          {/* ChainForge Live Sethu Integration Status */}
          {sethuStatus && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Link2 className="w-3.5 h-3.5 text-teal-700" />
                    <span className="font-mono font-bold text-[#0B1F3A]">SETHU TEAM: {sethuStatus.teamName}</span>
                    <span className="text-slate-300">·</span>
                    <span className={sethuStatus.liveHealth.ok ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                      {sethuStatus.liveHealth.ok ? 'Health OK' : 'Health Unreachable'}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className={sethuStatus.apiKeyConfigured ? 'text-emerald-700 font-semibold' : 'text-amber-800 font-semibold'}>
                      {sethuStatus.apiKeyConfigured ? 'SETHU_API_KEY Active' : 'SETHU_API_KEY Missing'}
                    </span>
                  </div>
                  <h3 className="mt-1 text-base font-semibold text-[#0B1F3A]">
                    Sethu Trust Infrastructure (ChainForge)
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5 font-mono break-all">
                    Issuer DID: {sethuStatus.state.existingIssuerDid?.did || 'Pending Sethu discovery'} · Schema:{' '}
                    {sethuStatus.state.foodSafeSchemaId} ({sethuStatus.state.foodSafeSchemaStatus}) · Issuer Permission:{' '}
                    {sethuStatus.state.foodSafeIssuerStatus}
                  </p>
                </div>
                <Link
                  to="/sethu"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52] whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Sethu Trust Hub</span>
                </Link>
              </div>
              {!sethuStatus.apiKeyConfigured && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Add <span className="font-mono font-semibold">SETHU_API_KEY</span> in backend secrets to execute live Sethu discovery, restaurant holder DID creation, and credential issuance.
                </div>
              )}
            </div>
          )}

          {/* Registered Restaurants */}
          <div className="bg-white border border-slate-200 rounded-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-[#0B1F3A]">Registered Restaurants</h3>
                <p className="text-xs text-slate-500">
                  Premises enrolled for verifiable food-safety credential issuance
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewRest(!showNewRest)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Store className="w-3.5 h-3.5" />
                <span>{showNewRest ? 'Cancel' : 'Register Restaurant'}</span>
              </button>
            </div>

            {showNewRest && (
              <form onSubmit={handleCreateRestaurant} className="p-6 bg-slate-50 border-b border-slate-200 space-y-4">
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Restaurant Name</label>
                    <input
                      type="text"
                      required
                      value={restForm.name}
                      onChange={(e) => setRestForm({ ...restForm, name: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                      placeholder="e.g. Marina Spice Bistro"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Street Address</label>
                    <input
                      type="text"
                      required
                      value={restForm.address}
                      onChange={(e) => setRestForm({ ...restForm, address: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                      placeholder="18 Besant Avenue, Adyar"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Owner / Entity Name</label>
                    <input
                      type="text"
                      value={restForm.ownerDisplayName}
                      onChange={(e) => setRestForm({ ...restForm, ownerDisplayName: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                      placeholder="Hospitality LLP"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                    <input
                      type="text"
                      required
                      value={restForm.city}
                      onChange={(e) => setRestForm({ ...restForm, city: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
                    <input
                      type="text"
                      required
                      value={restForm.state}
                      onChange={(e) => setRestForm({ ...restForm, state: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                    <input
                      type="text"
                      value={restForm.category}
                      onChange={(e) => setRestForm({ ...restForm, category: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                  >
                    {submitting ? 'Registering...' : 'Save Restaurant Profile'}
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-6 font-medium">Trust ID</th>
                    <th className="py-3 px-4 font-medium">Restaurant</th>
                    <th className="py-3 px-4 font-medium">Premises &amp; Sethu Holder DID</th>
                    <th className="py-3 px-4 font-medium">Location</th>
                    <th className="py-3 px-6 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.restaurants.map((r) => {
                    const sethuMap = sethuStatus?.state.restaurantDidMappings.find((m) => m.restaurantId === r.id);
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-6 font-mono text-xs font-semibold text-[#0B1F3A]">{r.trustId}</td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{r.name}</div>
                          <div className="text-xs text-slate-500">{r.category}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600">
                          <div>{r.premisesRef}</div>
                          {sethuMap ? (
                            <div className="text-[11px] text-teal-800 truncate max-w-[220px]" title={sethuMap.holderDid}>
                              Sethu DID: {sethuMap.holderDid}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-400">Sethu DID: Not linked</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {r.city}, {r.state}
                        </td>
                        <td className="py-3 px-6 text-right space-x-3 whitespace-nowrap">
                          {!sethuMap && sethuStatus?.apiKeyConfigured && (
                            <button
                              type="button"
                              disabled={sethuBusyId === r.id}
                              onClick={() => handleProvisionHolderDid(r.id)}
                              className="text-xs font-semibold text-[#0B1F3A] hover:underline disabled:opacity-50"
                            >
                              {sethuBusyId === r.id ? 'Creating DID...' : 'Create Sethu DID'}
                            </button>
                          )}
                          <Link
                            to={`/issuer/issue?restaurant=${r.trustId}`}
                            className="text-xs font-semibold text-teal-700 hover:underline"
                          >
                            Issue Credential
                          </Link>
                          <Link
                            to={`/verify/${r.trustId}`}
                            className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
                          >
                            Verify
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Audit Activity */}
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Recent Issuance &amp; Governance Logs</h3>
            <div className="mt-4 divide-y divide-slate-100">
              {data.auditLogs.slice(0, 6).map((log) => (
                <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-900">{log.action}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="font-mono text-slate-600">{log.targetId}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-slate-500">{log.actorRole}</span>
                  </div>
                  <div className="font-mono text-slate-500 tabular-nums">{formatDateTime(log.createdAt)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export function CredentialIssuancePage() {
  const { user, demoLogin } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedRestaurant = searchParams.get('restaurant')?.trim().toUpperCase() || '';
  const [data, setData] = useState<IssuerOverviewData | null>(null);
  const [restaurantId, setRestaurantId] = useState(requestedRestaurant || 'BFS-001');
  const [credentialType, setCredentialType] = useState<CredentialType>('FOOD_BUSINESS_LICENCE');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState(
    new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [summary, setSummary] = useState('');
  const [licenceCategory, setLicenceCategory] = useState('State Licence — Restaurant & Catering');
  const [hygieneRating, setHygieneRating] = useState('4.5 / 5');
  const [inspectionOutcome, setInspectionOutcome] = useState('PASSED');
  const [courseName, setCourseName] = useState('Advanced Catering & HACCP Supervisor Course');
  const [batchId, setBatchId] = useState('BATCH-2026-DAIRY-01');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedCred, setIssuedCred] = useState<VerifiableCredential | null>(null);
  const [sethuStatus, setSethuStatus] = useState<SethuStatusLight | null>(null);
  const [sethuSubmitting, setSethuSubmitting] = useState(false);
  const [sethuError, setSethuError] = useState<string | null>(null);
  const [sethuIssued, setSethuIssued] = useState<SethuCredentialRecord | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [res, sethu] = await Promise.all([
        apiFetch<IssuerOverviewData>('/api/issuer/overview'),
        apiFetch<SethuStatusLight>('/api/sethu/status').catch(() => null),
      ]);
      setData(res);
      if (sethu) setSethuStatus(sethu);
      if (res.issuer && res.issuer.allowedCredentialTypes.length > 0) {
        setCredentialType(res.issuer.allowedCredentialTypes[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load issuer metadata.');
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, user?.id]);

  useEffect(() => {
    if (requestedRestaurant) {
      setRestaurantId(requestedRestaurant);
    }
  }, [requestedRestaurant]);

  const handleIssueSethu = async () => {
    setSethuSubmitting(true);
    setSethuError(null);
    setSethuIssued(null);
    try {
      const res = await apiFetch<{ credential: SethuCredentialRecord }>('/api/sethu/credentials/issue', {
        method: 'POST',
        body: {
          restaurantId,
          issue_date: issueDate,
          expiry_date: expiryDate,
        },
      });
      setSethuIssued(res.credential);
      await loadData();
    } catch (err) {
      setSethuError(err instanceof Error ? err.message : 'Sethu credential issuance failed.');
    } finally {
      setSethuSubmitting(false);
    }
  };

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setIssuedCred(null);
    try {
      const claims: Record<string, string> = {
        summary:
          summary.trim() ||
          `${formatCredentialType(credentialType)} issued via Bharat FoodSafe Local Ed25519 Verifier`,
      };
      if (credentialType === 'FOOD_BUSINESS_LICENCE') {
        claims.licenceCategory = licenceCategory;
        claims.licenceNumberDemo = `LIC-${Date.now().toString().slice(-10)}`;
      } else if (credentialType === 'HYGIENE_INSPECTION' || credentialType === 'INSPECTION_OUTCOME') {
        claims.hygieneRating = hygieneRating;
        claims.inspectionOutcome = inspectionOutcome;
        claims.inspectionDate = issueDate;
        claims.schemeVersion = 'Schedule-4-v2.1';
      } else if (credentialType === 'FOOD_SAFETY_TRAINING') {
        claims.courseName = courseName;
        claims.supervisorRef = `SUP-${Date.now().toString().slice(-5)}`;
      } else if (credentialType === 'FOOD_BATCH_COMPLIANCE') {
        claims.batchId = batchId;
        claims.conditions = 'Cold-chain & dispatch compliance verified';
      }

      const res = await apiFetch<{ credential: VerifiableCredential }>('/api/issuer/credentials', {
        method: 'POST',
        body: {
          restaurantId,
          credentialType,
          issueDate,
          expiryDate,
          claims,
        },
      });
      setIssuedCred(res.credential);
      setSummary('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Issuance failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const allowedTypes = data?.issuer?.allowedCredentialTypes ?? [];

  return (
    <AppShell
      title="Issue Cryptographically Signed Credential"
      breadcrumb="Issuer Portal / Credential Issuance"
      actions={
        <Link
          to="/issuer/credentials"
          className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
        >
          Manage Credentials
        </Link>
      }
    >
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <div className="text-xs text-slate-500">Active Signing Authority</div>
              <div className="text-base font-semibold text-[#0B1F3A]">
                {data?.issuer?.authorityName || 'Loading...'}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => demoLogin('issuer@foodsafe.demo')}
                className="px-2.5 py-1 text-xs rounded border border-slate-300 hover:bg-slate-50"
              >
                Licence Auth
              </button>
              <button
                type="button"
                onClick={() => demoLogin('inspector@foodsafe.demo')}
                className="px-2.5 py-1 text-xs rounded border border-slate-300 hover:bg-slate-50"
              >
                Inspector
              </button>
              <button
                type="button"
                onClick={() => demoLogin('trainer@foodsafe.demo')}
                className="px-2.5 py-1 text-xs rounded border border-slate-300 hover:bg-slate-50"
              >
                Trainer
              </button>
            </div>
          </div>

          {error && (
            <div className="mt-4 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          <form onSubmit={handleIssue} className="mt-5 space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Target Restaurant</label>
                <select
                  value={restaurantId}
                  onChange={(e) => setRestaurantId(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {(data?.restaurants ?? []).map((r) => (
                    <option key={r.id} value={r.trustId}>
                      {r.trustId} — {r.name} ({r.city})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Credential Type</label>
                <select
                  value={credentialType}
                  onChange={(e) => setCredentialType(e.target.value as CredentialType)}
                  className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {(
                    [
                      'FOOD_BUSINESS_LICENCE',
                      'HYGIENE_INSPECTION',
                      'FOOD_SAFETY_TRAINING',
                      'INSPECTION_OUTCOME',
                      'FOOD_BATCH_COMPLIANCE',
                    ] as CredentialType[]
                  ).map((ct) => (
                    <option key={ct} value={ct}>
                      {formatCredentialType(ct)} {!allowedTypes.includes(ct) ? '(Requires different authority)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Issue Date</label>
                <input
                  type="date"
                  required
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Expiry Date</label>
                <input
                  type="date"
                  required
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {credentialType === 'FOOD_BUSINESS_LICENCE' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Licence Category</label>
                <input
                  type="text"
                  value={licenceCategory}
                  onChange={(e) => setLicenceCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            )}

            {(credentialType === 'HYGIENE_INSPECTION' || credentialType === 'INSPECTION_OUTCOME') && (
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Hygiene Rating</label>
                  <input
                    type="text"
                    value={hygieneRating}
                    onChange={(e) => setHygieneRating(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Inspection Outcome</label>
                  <select
                    value={inspectionOutcome}
                    onChange={(e) => setInspectionOutcome(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="PASSED">PASSED</option>
                    <option value="CONDITIONAL_PASS">CONDITIONAL_PASS</option>
                    <option value="REINSPECTION_REQUIRED">REINSPECTION_REQUIRED</option>
                  </select>
                </div>
              </div>
            )}

            {credentialType === 'FOOD_SAFETY_TRAINING' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Training Course Name</label>
                <input
                  type="text"
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            )}

            {credentialType === 'FOOD_BATCH_COMPLIANCE' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Linked Food Batch ID</label>
                <input
                  type="text"
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Credential Claim Summary</label>
              <textarea
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                placeholder="Describe the verified scope of this credential (no personal identity numbers)."
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Shield className="w-4 h-4" />
              <span>{submitting ? 'Signing with Server Ed25519 Key...' : 'Sign & Deliver Verifiable Credential'}</span>
            </button>
          </form>
        </div>

        {/* Right: Cryptographic Issuance Proof */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-800">
              <KeyRound className="w-4 h-4" />
              <span>Server-Side Ed25519 Signing Pipeline</span>
            </div>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              When you submit, the server canonicalizes the credential payload (issuer DID, restaurant
              Trust ID, premises reference, dates, and claims), hashes it with SHA-256, and signs it using
              this authority&apos;s server-only Ed25519 private key. Private keys never leave the server.
            </p>
          </div>

          {issuedCred && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-6 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>Credential Signed &amp; Delivered</span>
              </div>
              <dl className="text-xs space-y-1.5">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Credential ID</dt>
                  <dd className="font-mono font-semibold text-slate-900">{issuedCred.credentialId}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Recipient</dt>
                  <dd className="font-medium text-slate-900">{issuedCred.restaurantName} ({issuedCred.restaurantTrustId})</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Algorithm / Key</dt>
                  <dd className="font-mono text-slate-900">{issuedCred.signatureAlgorithm} · {issuedCred.keyId}</dd>
                </div>
                <div>
                  <dt className="text-slate-600">SHA-256 Payload Hash</dt>
                  <dd className="font-mono text-[11px] text-slate-800 break-all mt-0.5">{issuedCred.payloadHash}</dd>
                </div>
                <div>
                  <dt className="text-slate-600">Ed25519 Signature (Base64)</dt>
                  <dd className="font-mono text-[11px] text-slate-800 break-all mt-0.5">{issuedCred.signatureB64}</dd>
                </div>
              </dl>
              <div className="pt-2 flex items-center gap-3">
                <Link
                  to={`/verify/${issuedCred.restaurantTrustId}`}
                  className="text-xs font-semibold text-teal-800 hover:underline"
                >
                  Verify Live as Consumer
                </Link>
                <Link
                  to="/issuer/credentials"
                  className="text-xs font-medium text-slate-700 hover:underline"
                >
                  View in Registry
                </Link>
              </div>
            </div>
          )}

          {/* Live Sethu FoodBusinessLicenceCredential Issuance (Gated on Schema & Issuer Approvals) */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A]">
                <Link2 className="w-4 h-4 text-teal-700" />
                <span>Sethu Integration Issuance (ChainForge)</span>
              </div>
              <Link to="/sethu" className="text-[11px] font-semibold text-teal-700 hover:underline">
                Manage Approvals
              </Link>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Issues a real signed <span className="font-mono">FoodBusinessLicenceCredential</span> (schema{' '}
              <span className="font-mono">{sethuStatus?.state.foodSafeSchemaId || 'chainforge-foodsafe-licence-v1'}</span>)
              from the reused Tech Club Issuer DID to the selected restaurant&apos;s unique Organization Holder DID.
            </p>
            {sethuStatus && (
              <div className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1 text-slate-700">
                <div>API Key: {sethuStatus.apiKeyConfigured ? 'Configured (Server-Only)' : 'Missing SETHU_API_KEY'}</div>
                <div>Schema Approval: {sethuStatus.state.foodSafeSchemaStatus}</div>
                <div>Issuer Approval: {sethuStatus.state.foodSafeIssuerStatus}</div>
              </div>
            )}
            {sethuError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{sethuError}</div>
            )}
            <button
              type="button"
              onClick={handleIssueSethu}
              disabled={
                sethuSubmitting ||
                !sethuStatus?.apiKeyConfigured ||
                sethuStatus.state.foodSafeSchemaStatus !== 'APPROVED' ||
                sethuStatus.state.foodSafeIssuerStatus !== 'APPROVED'
              }
              className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] disabled:opacity-50"
            >
              {sethuSubmitting
                ? 'Issuing via Sethu /v1/credentials...'
                : !sethuStatus?.apiKeyConfigured
                  ? 'Blocked: SETHU_API_KEY Unset'
                  : sethuStatus.state.foodSafeSchemaStatus !== 'APPROVED' ||
                      sethuStatus.state.foodSafeIssuerStatus !== 'APPROVED'
                    ? 'Blocked: Waiting for Sethu Organiser Approval'
                    : `Issue Live Sethu Credential to ${restaurantId}`}
            </button>
            {sethuIssued && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                <div className="font-semibold">Sethu Credential Issued ({sethuIssued.format})</div>
                <div className="font-mono text-[11px] break-all">ID: {sethuIssued.credential_id}</div>
                <div className="font-mono text-[11px] break-all">Holder DID: {sethuIssued.holder_did}</div>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export function CredentialManagementPage() {
  const { user, demoLogin } = useAuth();
  const [data, setData] = useState<IssuerOverviewData | null>(null);
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'ACTIVE' | 'REVOKED' | 'EXPIRED'>('ALL');
  const [search, setSearch] = useState('');
  const [revokeReason, setRevokeReason] = useState('Hygiene inspection findings require immediate corrective re-audit.');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sethuStatus, setSethuStatus] = useState<SethuStatusLight | null>(null);
  const [confirmRevokeSethuId, setConfirmRevokeSethuId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [res, sethu] = await Promise.all([
        apiFetch<IssuerOverviewData>('/api/issuer/overview'),
        apiFetch<SethuStatusLight>('/api/sethu/status').catch(() => null),
      ]);
      setData(res);
      if (sethu) setSethuStatus(sethu);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load credentials.');
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, user?.id]);

  const handleRevokeSethu = async (credentialId: string) => {
    setBusyId(credentialId);
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/sethu/credentials/${encodeURIComponent(credentialId)}/revoke`, {
        method: 'POST',
        body: { reason: revokeReason },
      });
      setMessage(
        `Sethu credential ${credentialId} has been REVOKED on chain. Open Sethu Trust Hub or Consumer Verifier to verify REVOKED live.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sethu revocation failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportSethu = async (credentialId: string) => {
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
      setError(err instanceof Error ? err.message : 'Sethu export failed.');
    }
  };

  const handleRevoke = async (credId: string) => {
    setBusyId(credId);
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/issuer/credentials/${encodeURIComponent(credId)}/revoke`, {
        method: 'POST',
        body: { reason: revokeReason },
      });
      setMessage(
        `Credential ${credId} has been REVOKED in the live status registry. Any fresh consumer QR scan will now immediately show REVOKED.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revocation failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRenew = async (credId: string) => {
    setBusyId(credId);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ credential: VerifiableCredential }>(
        `/api/issuer/credentials/${encodeURIComponent(credId)}/renew`,
        {
          method: 'POST',
          body: {
            expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
          },
        }
      );
      setMessage(
        `Renewed ${credId} -> new signed credential ${res.credential.credentialId} (v${res.credential.credentialVersion}).`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Renewal failed.');
    } finally {
      setBusyId(null);
    }
  };

  const filtered = (data?.credentials ?? []).filter((c) => {
    const matchesStatus = filterStatus === 'ALL' || c.status === filterStatus;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      c.credentialId.toLowerCase().includes(q) ||
      c.restaurantName.toLowerCase().includes(q) ||
      c.credentialType.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  return (
    <AppShell
      title="Credential Lifecycle & Revocation Management"
      breadcrumb="Issuer Portal / Credentials"
      actions={
        <Link
          to="/issuer/issue"
          className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap"
        >
          Issue New
        </Link>
      }
    >
      <div className="space-y-5">
        {error && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
        )}
        {message && (
          <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex flex-wrap items-center justify-between gap-3">
            <span>{message}</span>
            <Link
              to="/verify/BFS-001"
              className="text-xs font-semibold text-teal-800 underline whitespace-nowrap"
            >
              Verify Sample Kitchen QR Now
            </Link>
          </div>
        )}

        {/* Controls & Revocation Reason */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['ALL', 'ACTIVE', 'REVOKED', 'EXPIRED'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterStatus(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    filterStatus === st
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search credential ID or restaurant..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-60"
              />
              <button
                type="button"
                onClick={() => demoLogin('inspector@foodsafe.demo')}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                Use Inspector Authority
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs">
            <label className="font-medium text-slate-700 whitespace-nowrap" htmlFor="revoke-reason">
              Audit Revocation Reason:
            </label>
            <input
              id="revoke-reason"
              type="text"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              className="flex-1 px-3 py-1.5 border border-slate-300 rounded-md text-xs"
            />
          </div>
        </div>

        {/* Credential Table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-5 font-medium">Credential ID</th>
                  <th className="py-3 px-4 font-medium">Type &amp; Restaurant</th>
                  <th className="py-3 px-4 font-medium">Issuer</th>
                  <th className="py-3 px-4 font-medium">Validity</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Lifecycle Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((cred) => {
                  const canMutate = user?.role === 'ADMIN' || user?.issuerId === cred.issuerId;
                  return (
                    <React.Fragment key={cred.credentialId}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-5 font-mono text-xs font-semibold text-[#0B1F3A]">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedId(expandedId === cred.credentialId ? null : cred.credentialId)
                            }
                            className="hover:underline text-left"
                          >
                            {cred.credentialId}
                          </button>
                          <div className="text-[11px] font-normal text-slate-400">v{cred.credentialVersion}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-slate-900">{formatCredentialType(cred.credentialType)}</div>
                          <div className="text-xs text-slate-500">
                            {cred.restaurantName} · {cred.restaurantTrustId}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600">{cred.issuerName}</td>
                        <td className="py-3.5 px-4 text-xs font-mono text-slate-600 tabular-nums">
                          {formatDateShort(cred.issueDate)} → {formatDateShort(cred.expiryDate)}
                        </td>
                        <td className="py-3.5 px-4">
                          <OutcomeText outcome={cred.status} />
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap space-x-2">
                          {canMutate && cred.status !== 'SUPERSEDED' && user?.role !== 'ADMIN' && (
                            <button
                              type="button"
                              disabled={busyId === cred.credentialId}
                              onClick={() => handleRenew(cred.credentialId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 border border-teal-200 bg-teal-50 rounded hover:bg-teal-100 disabled:opacity-50"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Renew</span>
                            </button>
                          )}
                          {canMutate && cred.status !== 'REVOKED' && (
                            <button
                              type="button"
                              disabled={busyId === cred.credentialId}
                              onClick={() => handleRevoke(cred.credentialId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 border border-red-200 bg-red-50 rounded hover:bg-red-100 disabled:opacity-50"
                            >
                              <ShieldOff className="w-3 h-3" />
                              <span>Revoke</span>
                            </button>
                          )}
                          {!canMutate && (
                            <span className="text-xs text-slate-400">Issued by another authority</span>
                          )}
                        </td>
                      </tr>
                      {expandedId === cred.credentialId && (
                        <tr className="bg-slate-50">
                          <td colSpan={6} className="px-6 py-4 text-xs space-y-2">
                            <div className="font-semibold text-slate-800">Cryptographic Signature Envelope</div>
                            <div className="grid sm:grid-cols-2 gap-2 font-mono text-[11px] text-slate-600">
                              <div>Issuer DID: {cred.issuerDid}</div>
                              <div>Premises Ref: {cred.premisesRef}</div>
                              <div className="sm:col-span-2 break-all">
                                SHA-256 Payload Hash: {cred.payloadHash}
                              </div>
                              <div className="sm:col-span-2 break-all">
                                Ed25519 Signature: {cred.signatureB64}
                              </div>
                            </div>
                            {cred.revocationReason && (
                              <div className="text-red-700 font-medium">
                                Revocation Reason: {cred.revocationReason} ({formatDateTime(cred.revokedAt)})
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* ChainForge Sethu On-Chain Credentials & Live Revocation */}
        {sethuStatus && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0B1F3A]">
                  Sethu Issued Credentials ({sethuStatus.state.issuedCredentials.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Verified through Sethu · Existing <span className="font-mono">chainforge-event-pass-v1</span> assets
                  are strictly protected from revocation
                </p>
              </div>
              <Link
                to="/sethu"
                className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                Open Sethu Trust Hub
              </Link>
            </div>

            {sethuStatus.state.issuedCredentials.length === 0 ? (
              <p className="text-xs text-slate-500">
                No Sethu credentials synced yet. Configure <span className="font-mono">SETHU_API_KEY</span>{' '}
                and sync on the Sethu Trust Hub.
              </p>
            ) : (
              <div className="space-y-2.5">
                {sethuStatus.state.issuedCredentials.map((sc) => {
                  const isProtected = sc.schema_id === 'chainforge-event-pass-v1';
                  return (
                    <div
                      key={sc.credential_id}
                      className="p-4 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#0B1F3A]">{sc.schema_id}</span>
                          <span className="font-mono px-2 py-0.5 bg-slate-100 rounded text-slate-700">{sc.format}</span>
                          {isProtected && (
                            <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                              Protected Event Pass
                            </span>
                          )}
                          {sc.revoked && (
                            <span className="px-2 py-0.5 rounded bg-red-50 text-red-800 border border-red-200 font-bold">
                              REVOKED
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 mt-1 break-all">
                          {sc.credential_id} · Holder: {sc.holder_did}
                          {sc.restaurantName ? ` · ${sc.restaurantName}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleExportSethu(sc.credential_id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 rounded hover:bg-slate-50"
                        >
                          <Download className="w-3 h-3" />
                          <span>Export</span>
                        </button>
                        {!isProtected && !sc.revoked && (
                          confirmRevokeSethuId === sc.credential_id ? (
                            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-red-50 border border-red-300">
                              <span className="text-[11px] font-semibold text-red-900">Keep Sample Kitchen active?</span>
                              <button
                                type="button"
                                onClick={() => setConfirmRevokeSethuId(null)}
                                className="px-2 py-0.5 text-[11px] font-medium bg-white border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={busyId === sc.credential_id}
                                onClick={() => {
                                  setConfirmRevokeSethuId(null);
                                  handleRevokeSethu(sc.credential_id);
                                }}
                                className="px-2 py-0.5 text-[11px] font-semibold bg-red-700 text-white rounded hover:bg-red-800"
                              >
                                Confirm Revoke
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === sc.credential_id}
                              onClick={() => {
                                if (sc.restaurantId === 'REST-001' || (sc.restaurantName ?? '').includes('Sample Kitchen')) {
                                  setConfirmRevokeSethuId(sc.credential_id);
                                } else {
                                  handleRevokeSethu(sc.credential_id);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-red-700 bg-red-50 border border-red-200 rounded hover:bg-red-100 disabled:opacity-50"
                            >
                              <ShieldOff className="w-3 h-3" />
                              <span>Revoke on Sethu</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
