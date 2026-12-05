import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  Play,
  QrCode,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Store,
  Wifi,
} from 'lucide-react';
import type {
  SethuIntegrationState,
  SethuIssuerDisplayStatus,
  SethuPresentationRecord,
  SethuSchemaDisplayStatus,
  SethuVerificationHistoryRecord,
} from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { SethuVerificationCard } from '../components/SethuVerificationCard';
import { formatDateTime } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';

interface SethuRestaurantLite {
  id: string;
  trustId: string;
  name: string;
  city: string;
  state: string;
  premisesRef: string;
  fssaiDemoRef: string;
  category: string;
}

interface SethuStatusPayload {
  teamName: 'CHAINFORGE';
  baseUrl: string;
  apiKeyConfigured: boolean;
  envVarName: string;
  liveHealth: { ok: boolean; raw: Record<string, unknown> };
  state: SethuIntegrationState;
  restaurants: SethuRestaurantLite[];
}

interface BootstrapStepResult {
  step: string;
  status: 'DONE' | 'SKIPPED' | 'PENDING_APPROVAL' | 'BLOCKED';
  detail: string;
}

function SchemaStatusBadge({ status }: { status: SethuSchemaDisplayStatus }) {
  const styles: Record<SethuSchemaDisplayStatus, string> = {
    APPROVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    PENDING: 'bg-amber-50 text-amber-900 border-amber-300',
    REJECTED: 'bg-red-50 text-red-800 border-red-200',
    REVOKED: 'bg-red-50 text-red-800 border-red-200',
    NOT_REGISTERED: 'bg-slate-100 text-slate-700 border-slate-300',
  };
  return (
    <span className={`inline-flex px-2.5 py-0.5 rounded text-xs font-bold border ${styles[status]}`}>
      {status}
    </span>
  );
}

function IssuerStatusBadge({ status }: { status: SethuIssuerDisplayStatus }) {
  const styles: Record<SethuIssuerDisplayStatus, string> = {
    APPROVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    PENDING: 'bg-amber-50 text-amber-900 border-amber-300',
    REVOKED: 'bg-red-50 text-red-800 border-red-200',
    NOT_REQUESTED: 'bg-slate-100 text-slate-700 border-slate-300',
  };
  return (
    <span className={`inline-flex px-2.5 py-0.5 rounded text-xs font-bold border ${styles[status]}`}>
      {status}
    </span>
  );
}

export function SethuTrustPage() {
  const { user, demoLogin } = useAuth();
  const [statusData, setStatusData] = useState<SethuStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [bootstrapSteps, setBootstrapSteps] = useState<BootstrapStepResult[]>([]);
  const [blockedApproval, setBlockedApproval] = useState<string | null>(null);

  // Issue credential form state
  const [selectedRestId, setSelectedRestId] = useState('REST-001');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState(
    new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [licenceRefOverride, setLicenceRefOverride] = useState('');
  const [revokeReason, setRevokeReason] = useState(
    'Food safety compliance review triggered credential revocation on Sethu.'
  );

  // Latest QR presentation preview
  const [latestQr, setLatestQr] = useState<{
    presentation: SethuPresentationRecord;
    qrPayloadUrl: string;
    qrDataUrl: string;
  } | null>(null);
  const [latestVerification, setLatestVerification] = useState<SethuVerificationHistoryRecord | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [copiedQrUrl, setCopiedQrUrl] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<SethuStatusPayload>('/api/sethu/status');
      setStatusData(res);
      if (res.state.verificationHistory.length > 0) {
        setLatestVerification((prev) => prev ?? res.state.verificationHistory[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Sethu Trust status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const canManageSethu = Boolean(user && ['ADMIN', 'ISSUER', 'INSPECTOR'].includes(user.role));

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sethu operation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDiscover = () =>
    runAction('discover', async () => {
      const res = await apiFetch<{
        summary: {
          didsCount: number;
          schemasCount: number;
          approvedSchemasCount: number;
          issuedCredentialsCount: number;
          heldCredentialsCount: number;
        };
      }>('/api/sethu/discover', { method: 'POST' });
      setNotice(
        `Discovered ChainForge resources from Sethu: ${res.summary.didsCount} DID(s), ${res.summary.schemasCount} schema(s) (${res.summary.approvedSchemasCount} approved), ${res.summary.issuedCredentialsCount} issued & ${res.summary.heldCredentialsCount} held credential(s).`
      );
      await loadStatus();
    });

  const handleBootstrap = () =>
    runAction('bootstrap', async () => {
      const res = await apiFetch<{
        blockedOnApproval?: string | null;
        steps: BootstrapStepResult[];
      }>('/api/sethu/bootstrap-foodsafe', { method: 'POST' });
      setBootstrapSteps(res.steps);
      setBlockedApproval(res.blockedOnApproval ?? null);
      if (res.blockedOnApproval === 'SCHEMA_APPROVAL') {
        setNotice(
          'FoodSafe schema registered/checked. Stopped at Sethu Administrator Schema Approval (awaiting approval for chainforge-foodsafe-licence-v1).'
        );
      } else if (res.blockedOnApproval === 'ISSUER_APPROVAL') {
        setNotice(
          'Issuer permission requested. Stopped at Sethu Administrator Issuer Approval (awaiting approval for Tech Club DID on chainforge-foodsafe-licence-v1).'
        );
      } else {
        setNotice('FoodSafe schema and Tech Club issuer permission are APPROVED and ready through Sethu!');
      }
      await loadStatus();
    });

  const handleRegisterSchema = () =>
    runAction('schema', async () => {
      const res = await apiFetch<{ alreadyExists: boolean; displayStatus: SethuSchemaDisplayStatus }>(
        '/api/sethu/schemas/foodsafe',
        { method: 'POST' }
      );
      setNotice(
        res.alreadyExists
          ? `Schema chainforge-foodsafe-licence-v1 already exists on Sethu (status: ${res.displayStatus}).`
          : `Registered schema chainforge-foodsafe-licence-v1 on Sethu (status: ${res.displayStatus}). Administrator approval required before issuer permission.`
      );
      await loadStatus();
    });

  const handleRequestIssuer = () =>
    runAction('issuer', async () => {
      const res = await apiFetch<{ alreadyRequested: boolean; displayStatus: SethuIssuerDisplayStatus }>(
        '/api/sethu/issuers/request',
        { method: 'POST' }
      );
      setNotice(
        res.alreadyRequested
          ? `Issuer permission already requested (current status: ${res.displayStatus}).`
          : `Submitted issuer approval request for Tech Club DID on chainforge-foodsafe-licence-v1 (status: ${res.displayStatus}).`
      );
      await loadStatus();
    });

  const handleCheckIssuerStatus = () =>
    runAction('check-issuer', async () => {
      const res = await apiFetch<{ status: SethuIssuerDisplayStatus }>('/api/sethu/issuers/status');
      setNotice(`Live Sethu issuer approval status: ${res.status}.`);
      await loadStatus();
    });

  const handleCreateRestaurantDid = (restId: string) =>
    runAction(`did-${restId}`, async () => {
      const res = await apiFetch<{ created: boolean; mapping: { holderDid: string; restaurantName: string } }>(
        `/api/sethu/restaurants/${encodeURIComponent(restId)}/holder-did`,
        { method: 'POST' }
      );
      setNotice(
        `${res.created ? 'Created new' : 'Retrieved existing'} Organization Holder DID ${res.mapping.holderDid} for ${res.mapping.restaurantName}.`
      );
      await loadStatus();
    });

  const handleIssueCredential = (e: React.FormEvent) => {
    e.preventDefault();
    runAction('issue-cred', async () => {
      const res = await apiFetch<{ credential: { credential_id: string; holder_did: string } }>(
        '/api/sethu/credentials/issue',
        {
          method: 'POST',
          body: {
            restaurantId: selectedRestId,
            issue_date: issueDate,
            expiry_date: expiryDate,
            licence_reference: licenceRefOverride.trim() || undefined,
          },
        }
      );
      setNotice(
        `Issued live Sethu-signed credential ${res.credential.credential_id} to ${res.credential.holder_did}.`
      );
      await loadStatus();
    });
  };

  const handleCreatePresentation = (credentialId: string, restaurantId?: string | null) =>
    runAction(`pres-${credentialId}`, async () => {
      const res = await apiFetch<{
        presentation: SethuPresentationRecord;
        qrPayloadUrl: string;
        qrDataUrl: string;
      }>('/api/sethu/presentations/create', {
        method: 'POST',
        body: { credentialId, restaurantId: restaurantId || undefined },
      });
      setLatestQr(res);
      setNotice(
        `Created selective-disclosure Sethu presentation ${res.presentation.id} with fresh single-use nonce and audience ${res.presentation.audience}.`
      );
      await loadStatus();
    });

  const handleVerifyPresentation = (presentationId: string, refreshNonceForReverify = false) =>
    runAction(`verify-${presentationId}`, async () => {
      const res = await apiFetch<{ verification: SethuVerificationHistoryRecord }>('/api/sethu/verify', {
        method: 'POST',
        body: { presentationId, refreshNonceForReverify },
      });
      setLatestVerification(res.verification);
      setNotice(`Live Sethu /v1/verify returned verdict: ${res.verification.verdict}.`);
      await loadStatus();
    });

  const handleRevokeCredential = (credentialId: string) =>
    runAction(`revoke-${credentialId}`, async () => {
      await apiFetch(`/api/sethu/credentials/${encodeURIComponent(credentialId)}/revoke`, {
        method: 'POST',
        body: { reason: revokeReason },
      });
      setNotice(
        `Credential ${credentialId} has been REVOKED on the Sethu chain. Click "Re-Verify Live (Fresh Nonce)" on a presentation to confirm REVOKED.`
      );
      await loadStatus();
    });

  const handleExportCredential = async (credentialId: string) => {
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
      setError(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const state = statusData?.state;
  const foodSafeSchema =
    state?.schemas.find((s) => s.schema_id === state.foodSafeSchemaId) ||
    state?.approvedSchemas.find((s) => s.schema_id === state.foodSafeSchemaId);

  return (
    <AppShell
      title="Sethu Trust Infrastructure — ChainForge"
      breadcrumb="Sethu Network / Sethu Integration"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadStatus}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {canManageSethu && (
            <button
              type="button"
              disabled={busyAction !== null || !statusData?.apiKeyConfigured}
              onClick={handleDiscover}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{busyAction === 'discover' ? 'Syncing...' : 'Discover ChainForge'}</span>
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        {/* Missing SETHU_API_KEY Clear Dependency Notice */}
        {statusData && !statusData.apiKeyConfigured && (
          <div className="p-5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 space-y-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              <KeyRound className="w-4 h-4 text-amber-800 shrink-0" />
              <span>Action Required: Configure Backend Secret SETHU_API_KEY</span>
            </div>
            <p className="text-xs leading-relaxed">
              The live Sethu API at <span className="font-mono">{statusData.baseUrl}</span> is{' '}
              <strong>{statusData.liveHealth.ok ? 'reachable (status: ok)' : 'unreachable'}</strong>, and all
              backend/frontend workflows are ready, but <span className="font-mono font-semibold">SETHU_API_KEY</span>{' '}
              is currently unset in backend environment secrets. Add your configured ChainForge Sethu API key in{' '}
              <strong>Server Environment Secrets</strong> as <span className="font-mono font-semibold">SETHU_API_KEY</span>{' '}
              (never in frontend code), then click <strong>Discover ChainForge</strong>.
            </p>
          </div>
        )}

        {!canManageSethu && (
          <div className="p-4 rounded-xl bg-slate-100 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-slate-700">
              Sign in as an <strong>Issuer</strong>, <strong>Inspector</strong>, or <strong>Admin</strong> to execute
              Sethu resource discovery, schema registration, DID creation, issuance, and revocation.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => demoLogin('issuer@foodsafe.demo')}
                className="px-3 py-1.5 font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52]"
              >
                Sign in as Issuer
              </button>
              <button
                type="button"
                onClick={() => demoLogin('admin@foodsafe.demo')}
                className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Sign in as Admin
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
            <span>{notice}</span>
          </div>
        )}

        {/* 1. ChainForge Connectivity & Autonomous Bootstrap Header */}
        {statusData && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-bold text-[#0B1F3A]">ORG: {statusData.teamName}</span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono text-slate-600">{statusData.baseUrl}</span>
                  <span className="text-slate-300">·</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      statusData.liveHealth.ok ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    <Wifi className="w-3.5 h-3.5" />
                    <span>{statusData.liveHealth.ok ? 'Health OK' : 'Health Failed'}</span>
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className={statusData.apiKeyConfigured ? 'text-emerald-700 font-semibold' : 'text-amber-800 font-semibold'}>
                    {statusData.apiKeyConfigured ? 'SETHU_API_KEY Configured (Server-Only)' : 'SETHU_API_KEY Unset'}
                  </span>
                </div>
                <h2 className="mt-1.5 text-xl font-bold text-[#0B1F3A]">
                  Sethu Trust Infrastructure &amp; FoodSafe Credential Lifecycle
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Last synced: {state?.lastSyncedAt ? formatDateTime(state.lastSyncedAt) : 'Not synced yet'} · Existing
                  Event Pass assets (<span className="font-mono">chainforge-event-pass-v1</span>) are strictly
                  protected from modification or revocation.
                </p>
              </div>

              {canManageSethu && (
                <button
                  type="button"
                  disabled={busyAction !== null || !statusData.apiKeyConfigured}
                  onClick={handleBootstrap}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{busyAction === 'bootstrap' ? 'Running Sequence...' : 'Run Autonomous FoodSafe Bootstrap'}</span>
                </button>
              )}
            </div>

            {bootstrapSteps.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2">
                <div className="text-xs font-semibold text-[#0B1F3A]">
                  Autonomous Setup Execution Log {blockedApproval ? `(Paused at ${blockedApproval})` : ''}
                </div>
                <div className="space-y-1.5">
                  {bootstrapSteps.map((st, idx) => (
                    <div key={idx} className="flex flex-wrap items-start justify-between gap-2 text-xs">
                      <div>
                        <span className="font-semibold text-slate-900">{st.step}: </span>
                        <span className="text-slate-700">{st.detail}</span>
                      </div>
                      <span className="font-mono text-[11px] font-bold text-teal-800">{st.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2. Existing ChainForge DIDs (Tech Club Issuer & Student Asha Protected Holder) */}
        {state && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-[#0B1F3A]">Existing Issuer DID (Reused)</h3>
                <span className="text-[11px] font-mono text-teal-800 font-semibold">Organization · issuer</span>
              </div>
              {state.existingIssuerDid ? (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="font-semibold text-slate-900">
                    {state.existingIssuerDid.label || 'Tech Club'} ({state.existingIssuerDid.subject_type})
                  </div>
                  <div className="font-mono text-slate-700 break-all">{state.existingIssuerDid.did}</div>
                  <div className="text-slate-500">
                    Role: {state.existingIssuerDid.role || 'issuer'} · Active:{' '}
                    {!state.existingIssuerDid.deactivated ? 'Yes' : 'Deactivated'}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-500">
                  Run <strong>Discover ChainForge</strong> after configuring <span className="font-mono">SETHU_API_KEY</span>{' '}
                  to retrieve the existing Tech Club Organization Issuer DID.
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-[#0B1F3A]">Existing Human Holder DID (Protected)</h3>
                <span className="text-[11px] font-mono text-slate-600 font-semibold">Human · Never Reused for Restaurants</span>
              </div>
              {state.existingHumanHolderDid ? (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="font-semibold text-slate-900">
                    {state.existingHumanHolderDid.label || 'Student Asha'} ({state.existingHumanHolderDid.subject_type})
                  </div>
                  <div className="font-mono text-slate-700 break-all">{state.existingHumanHolderDid.did}</div>
                  <div className="text-slate-500">
                    Retained for existing <span className="font-mono">chainforge-event-pass-v1</span> only. Restaurants
                    always receive unique Organization holder DIDs.
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-500">
                  Retrieved during ChainForge discovery. Never assigned to restaurant premises.
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. FoodSafe Schema & Issuer Approval Cards */}
        {state && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-mono text-slate-500">{state.foodSafeSchemaId}</div>
                  <h3 className="text-base font-semibold text-[#0B1F3A] mt-0.5">
                    FoodSafe Credential Schema (JSON Schema 2020-12)
                  </h3>
                </div>
                <SchemaStatusBadge status={state.foodSafeSchemaStatus} />
              </div>

              <div className="text-xs text-slate-600 space-y-1.5">
                <div>
                  <strong>Credential Type:</strong>{' '}
                  <span className="font-mono">FoodBusinessLicenceCredential</span> · v1.0
                </div>
                <div>
                  <strong>Required:</strong>{' '}
                  <span className="font-mono">restaurant_name, restaurant_id, premises_id, licence_reference, expiry_date</span>
                </div>
                <div>
                  <strong>Selectively Disclosable:</strong>{' '}
                  <span className="font-mono">restaurant_name, licence_reference, business_category, district, expiry_date</span>
                </div>
                {foodSafeSchema && (
                  <div className="font-mono text-[11px] text-slate-500 break-all">
                    Schema Hash: {foodSafeSchema.schema_hash} · Author: {foodSafeSchema.author_did}
                  </div>
                )}
              </div>

              {canManageSethu && state.foodSafeSchemaStatus === 'NOT_REGISTERED' && (
                <button
                  type="button"
                  disabled={busyAction !== null || !statusData?.apiKeyConfigured || !state.existingIssuerDid}
                  onClick={handleRegisterSchema}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                >
                  {busyAction === 'schema' ? 'Registering...' : 'Register chainforge-foodsafe-licence-v1'}
                </button>
              )}

              {state.foodSafeSchemaStatus === 'PENDING' && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <strong>Waiting for Sethu Administrator Approval:</strong> Schema{' '}
                  <span className="font-mono">{state.foodSafeSchemaId}</span> is <span className="font-mono">PENDING</span>.
                  Requires approval in the Sethu Admin Console before clicking{' '}
                  <strong>Discover ChainForge</strong>.
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-mono text-slate-500">POST /v1/issuers · Tech Club → FoodSafe</div>
                  <h3 className="text-base font-semibold text-[#0B1F3A] mt-0.5">
                    Issuer Permission Status
                  </h3>
                </div>
                <IssuerStatusBadge status={state.foodSafeIssuerStatus} />
              </div>

              <div className="text-xs text-slate-600 space-y-1">
                <div>
                  Existing Event Pass permission (<span className="font-mono">chainforge-event-pass-v1</span>) does{' '}
                  <strong>not</strong> grant FoodSafe issuance permission; separate Sethu administrator approval is enforced.
                </div>
                {state.issuerPermissions.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {state.issuerPermissions.map((p) => (
                      <div
                        key={`${p.issuer_did}-${p.schema_id}`}
                        className="p-2 rounded bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 font-mono text-[11px]"
                      >
                        <span className="truncate">{p.schema_id}</span>
                        <span className="font-bold text-teal-800">{p.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {canManageSethu && (
                <div className="flex flex-wrap items-center gap-2">
                  {state.foodSafeIssuerStatus !== 'APPROVED' && (
                    <button
                      type="button"
                      disabled={
                        busyAction !== null ||
                        !statusData?.apiKeyConfigured ||
                        state.foodSafeSchemaStatus !== 'APPROVED'
                      }
                      onClick={handleRequestIssuer}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                    >
                      {busyAction === 'issuer' ? 'Submitting...' : 'Request Issuer Approval'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyAction !== null || !statusData?.apiKeyConfigured}
                    onClick={handleCheckIssuerStatus}
                    className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
                  >
                    Refresh Issuer Status
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. Restaurant Organization Holder DIDs */}
        {statusData && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#0B1F3A]">
                  Restaurant Organization Holder DIDs
                </h3>
                <p className="text-xs text-slate-500">
                  Each restaurant receives its own unique Sethu Organization holder DID (idempotent on retry)
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 px-6 font-medium">App ID &amp; Trust ID</th>
                    <th className="py-3 px-4 font-medium">Restaurant Name</th>
                    <th className="py-3 px-4 font-medium">Sethu Holder DID</th>
                    <th className="py-3 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {statusData.restaurants.map((r) => {
                    const mapping = state?.restaurantDidMappings.find((m) => m.restaurantId === r.id);
                    return (
                      <tr key={r.id}>
                        <td className="py-3 px-6 font-mono font-semibold text-[#0B1F3A]">
                          {r.trustId} <span className="text-slate-400 font-normal">({r.id})</span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{r.name}</div>
                          <div className="text-slate-500">{r.city}, {r.state}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-700 break-all">
                          {mapping ? mapping.holderDid : <span className="text-slate-400">Not provisioned yet</span>}
                        </td>
                        <td className="py-3 px-6 text-right whitespace-nowrap">
                          {mapping ? (
                            <span className="text-emerald-700 font-semibold">Linked</span>
                          ) : canManageSethu ? (
                            <button
                              type="button"
                              disabled={busyAction !== null || !statusData.apiKeyConfigured}
                              onClick={() => handleCreateRestaurantDid(r.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52] disabled:opacity-50"
                            >
                              <Store className="w-3.5 h-3.5" />
                              <span>Create Holder DID</span>
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 5. Issue Food Business Licence Credential (Gated on Schema & Issuer Approvals) */}
        {state && canManageSethu && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-[#0B1F3A]">
                  Issue Sethu Food Business Licence Credential
                </h3>
                <p className="text-xs text-slate-500">
                  Signed by Sethu using Tech Club Issuer DID → Restaurant Organization Holder DID
                </p>
              </div>
              {state.foodSafeSchemaStatus === 'APPROVED' && state.foodSafeIssuerStatus === 'APPROVED' ? (
                <span className="text-xs font-semibold text-emerald-700">Ready to Issue</span>
              ) : (
                <span className="text-xs font-semibold text-amber-800">
                  Blocked until Schema &amp; Issuer are both APPROVED
                </span>
              )}
            </div>

            <form onSubmit={handleIssueCredential} className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Restaurant</label>
                <select
                  value={selectedRestId}
                  onChange={(e) => setSelectedRestId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  {(statusData?.restaurants ?? []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.trustId} — {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Licence Ref (Optional)</label>
                <input
                  type="text"
                  value={licenceRefOverride}
                  onChange={(e) => setLicenceRefOverride(e.target.value)}
                  placeholder="Defaults to restaurant ref"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Issue Date</label>
                <input
                  type="date"
                  required
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Expiry Date</label>
                <input
                  type="date"
                  required
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={
                  busyAction !== null ||
                  !statusData?.apiKeyConfigured ||
                  state.foodSafeSchemaStatus !== 'APPROVED' ||
                  state.foodSafeIssuerStatus !== 'APPROVED'
                }
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>{busyAction === 'issue-cred' ? 'Issuing...' : 'Issue on Sethu'}</span>
              </button>
            </form>
          </div>
        )}

        {/* 6. Issued Sethu Credentials + Revocation Controls */}
        {state && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#0B1F3A]">
                  Sethu Credentials — ChainForge ({state.issuedCredentials.length} issued · {state.heldCredentials.length} held)
                </h3>
                <p className="text-xs text-slate-500">
                  Existing <span className="font-mono">chainforge-event-pass-v1</span> credentials are read-only protected
                </p>
              </div>
              {canManageSethu && (
                <input
                  type="text"
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="Revocation audit reason..."
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-72"
                />
              )}
            </div>

            {state.issuedCredentials.length === 0 ? (
              <div className="text-xs text-slate-500">
                No Sethu credentials synced yet. Click <strong>Discover ChainForge</strong> or issue a FoodSafe licence
                credential above.
              </div>
            ) : (
              <div className="space-y-3">
                {state.issuedCredentials.map((c) => {
                  const isProtectedEventPass = c.schema_id === 'chainforge-event-pass-v1';
                  return (
                    <div key={c.credential_id} className="p-4 rounded-lg border border-slate-200 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#0B1F3A]">{c.schema_id}</span>
                            <span className="font-mono text-[11px] px-2 py-0.5 bg-slate-100 rounded text-slate-700">
                              {c.format}
                            </span>
                            {isProtectedEventPass && (
                              <span className="text-[11px] font-semibold text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                                Protected Event Pass
                              </span>
                            )}
                            {c.revoked && (
                              <span className="text-[11px] font-bold text-red-800 bg-red-50 px-2 py-0.5 rounded border border-red-200">
                                REVOKED
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-1 break-all">
                            ID: {c.credential_id} · Holder: {c.holder_did}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleExportCredential(c.credential_id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
                          >
                            <Download className="w-3 h-3" />
                            <span>Export</span>
                          </button>
                          {!isProtectedEventPass && canManageSethu && (
                            <>
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => handleCreatePresentation(c.credential_id, c.restaurantId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100"
                              >
                                <QrCode className="w-3 h-3" />
                                <span>Create Presentation</span>
                              </button>
                              {!c.revoked && (
                                confirmRevokeId === c.credential_id ? (
                                  <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-red-50 border border-red-300">
                                    <span className="text-[11px] font-semibold text-red-900">
                                      Protect Sample Kitchen?
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRevokeId(null)}
                                      className="px-2 py-0.5 text-[11px] font-medium bg-white border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
                                    >
                                      Keep Active
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyAction !== null}
                                      onClick={() => {
                                        setConfirmRevokeId(null);
                                        handleRevokeCredential(c.credential_id);
                                      }}
                                      className="px-2 py-0.5 text-[11px] font-semibold bg-red-700 text-white rounded hover:bg-red-800"
                                    >
                                      Confirm Revoke
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() => {
                                      if (c.restaurantId === 'REST-001' || (c.restaurantName ?? '').includes('Sample Kitchen')) {
                                        setConfirmRevokeId(c.credential_id);
                                      } else {
                                        handleRevokeCredential(c.credential_id);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded hover:bg-red-100"
                                  >
                                    <ShieldOff className="w-3 h-3" />
                                    <span>Revoke</span>
                                  </button>
                                )
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 7. Latest Presentation QR & Live Verification */}
        {latestQr && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 grid md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-4 flex flex-col items-center text-center bg-slate-50 p-4 rounded-xl border border-slate-200">
              <img src={latestQr.qrDataUrl} alt="Sethu Presentation QR" className="w-48 h-48 rounded bg-white p-2 border" />
              <div className="mt-2 text-xs font-mono text-slate-600 break-all">{latestQr.qrPayloadUrl}</div>
            </div>
            <div className="md:col-span-8 space-y-3">
              <h3 className="text-base font-semibold text-[#0B1F3A]">
                Selective-Disclosure QR Presentation Ready ({latestQr.presentation.id})
              </h3>
              <p className="text-xs text-slate-600">
                Discloses ONLY: <span className="font-mono">{latestQr.presentation.disclosedClaims.join(', ')}</span> ·
                Audience: <span className="font-mono">{latestQr.presentation.audience}</span> · Single-use nonce
                expires {formatDateTime(latestQr.presentation.expiresAt)}.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => handleVerifyPresentation(latestQr.presentation.id, false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verify Live via Sethu /v1/verify</span>
                </button>
                <a
                  href={latestQr.qrDataUrl}
                  download={`sethu-qr-${latestQr.presentation.id}.png`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download QR PNG</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(latestQr.qrPayloadUrl).catch(() => {});
                    setCopiedQrUrl(true);
                    setTimeout(() => setCopiedQrUrl(false), 2000);
                  }}
                  className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  {copiedQrUrl ? 'Copied QR URL' : 'Copy QR Link'}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    handleCreatePresentation(
                      latestQr.presentation.credentialId,
                      latestQr.presentation.restaurantId
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Generate Fresh Presentation</span>
                </button>
                <Link
                  to={`/verify?sethuPres=${encodeURIComponent(latestQr.presentation.id)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open in Consumer Verifier</span>
                </Link>
              </div>
            </div>
          </div>
        )}

        {latestVerification && (
          <SethuVerificationCard
            record={latestVerification}
            busy={busyAction !== null}
            onReverifyFresh={
              latestVerification.presentationId
                ? () => handleVerifyPresentation(latestVerification.presentationId!, true)
                : undefined
            }
            onTestReplay={
              latestVerification.presentationId
                ? () => handleVerifyPresentation(latestVerification.presentationId!, false)
                : undefined
            }
          />
        )}

        {/* 8. Verification History & Revocation History */}
        {state && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h3 className="text-base font-semibold text-[#0B1F3A]">
                Sethu Verification History ({state.verificationHistory.length})
              </h3>
              {state.verificationHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No live Sethu verifications executed yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {state.verificationHistory.map((v) => (
                    <div key={v.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900">
                          {v.restaurantName || v.credentialId || v.id}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {v.verdict} · {formatDateTime(v.verifiedAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLatestVerification(v)}
                        className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
                      >
                        Inspect Checks
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h3 className="text-base font-semibold text-[#0B1F3A]">
                Sethu Revocation History ({state.revocationHistory.length})
              </h3>
              {state.revocationHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No Sethu FoodSafe credentials have been revoked yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {state.revocationHistory.map((r) => (
                    <div key={r.id} className="py-2.5 space-y-0.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-red-800">{r.credentialId}</span>
                        <span className="font-mono text-[11px] text-slate-500">{formatDateTime(r.revokedAt)}</span>
                      </div>
                      <div className="text-slate-700">
                        {r.reason} · By {r.revokedBy}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
