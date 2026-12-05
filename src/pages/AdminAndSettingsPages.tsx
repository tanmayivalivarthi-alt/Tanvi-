import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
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
  AuditLog,
  FoodBatch,
  IssuerPublic,
  Restaurant,
  SecurityAlert,
  SensorEvent,
  TemperatureThreshold,
} from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { formatCredentialType, formatDateTime, OutcomeText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { useDemoGuide } from '../context/DemoGuideContext';
import { apiFetch } from '../lib/api';

interface AdminOverview {
  kpis: {
    totalRestaurants: number;
    registeredIssuers: number;
    pendingIssuers: number;
    activeCredentials: number;
    expiredCredentials: number;
    revokedCredentials: number;
    recentVerifications: number;
    openSecurityAlerts: number;
    foodBatches: number;
    simulatedSensorAlerts: number;
  };
  issuers: IssuerPublic[];
  restaurants: Restaurant[];
  recentVerifications: Array<{
    id: string;
    restaurantTrustId: string;
    restaurantName: string;
    overallOutcome: string;
    credentialsCheckedCount: number;
    latencyMs: number;
    verifiedAt: string;
  }>;
  securityAlerts: SecurityAlert[];
  foodBatches: FoodBatch[];
  sensorAlerts: SensorEvent[];
}

export function AdminDashboardPage() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AdminOverview>('/api/admin/overview');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleIssuerApproval = async (issuerId: string, approvalStatus: 'APPROVED' | 'REVOKED') => {
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/admin/issuers/${encodeURIComponent(issuerId)}/approval`, {
        method: 'PATCH',
        body: { approvalStatus },
      });
      setMessage(`Updated issuer ${issuerId} approval status to ${approvalStatus}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update issuer approval.');
    }
  };

  const handleResetDemo = async () => {
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/reset-demo', { method: 'POST' });
      setMessage(res.message);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    }
  };

  const chartData = data
    ? [
        { name: 'Active', count: data.kpis.activeCredentials },
        { name: 'Expired', count: data.kpis.expiredCredentials },
        { name: 'Revoked', count: data.kpis.revokedCredentials },
        { name: 'Open Alerts', count: data.kpis.openSecurityAlerts },
        { name: 'Sensor Alerts', count: data.kpis.simulatedSensorAlerts },
      ]
    : [];

  const filteredVerifications = (data?.recentVerifications ?? []).filter(
    (v) =>
      !search.trim() ||
      v.restaurantName.toLowerCase().includes(search.toLowerCase()) ||
      v.restaurantTrustId.toLowerCase().includes(search.toLowerCase()) ||
      v.overallOutcome.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <AppShell
      title="Platform Administrator Console"
      breadcrumb="Admin Governance / Dashboard"
      actions={
        <button
          type="button"
          onClick={handleResetDemo}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Sandbox Seed</span>
        </button>
      }
    >
      {loading && !data && <div className="p-8 text-sm text-slate-500">Loading platform governance telemetry...</div>}
      {error && <div className="mb-4 p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {message && (
        <div className="mb-4 p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {message}
        </div>
      )}

      {data && (
        <div className="space-y-6">
          {/* 8 KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: 'Total Restaurants', value: data.kpis.totalRestaurants },
              { label: 'Approved Issuers', value: `${data.kpis.registeredIssuers} (+${data.kpis.pendingIssuers} pending)` },
              { label: 'Active Credentials', value: data.kpis.activeCredentials },
              { label: 'Expired / Revoked', value: `${data.kpis.expiredCredentials} / ${data.kpis.revokedCredentials}` },
              { label: 'Recent Verifications', value: data.kpis.recentVerifications },
              { label: 'Open Security Alerts', value: data.kpis.openSecurityAlerts },
              { label: 'Food Batches', value: data.kpis.foodBatches },
              { label: 'Simulated Sensor Alerts', value: data.kpis.simulatedSensorAlerts },
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">{k.label}</div>
                <div className="mt-1 text-xl font-bold text-[#0B1F3A] tabular-nums">{k.value}</div>
              </div>
            ))}
          </div>

          {/* Issuer Trust Registry & Approval Queue */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-[#0B1F3A]">
                Issuer Trust Registry &amp; Administrator Approval Queue
              </h2>
              <p className="text-xs text-slate-500">
                New issuer registrations remain PENDING until approved by an Administrator
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 px-6 font-medium">Authority</th>
                    <th className="py-3 px-4 font-medium">Type &amp; Scope</th>
                    <th className="py-3 px-4 font-medium">Key ID / DID</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-6 font-medium text-right">Governance Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.issuers.map((iss) => (
                    <tr key={iss.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-6 font-semibold text-slate-900">{iss.authorityName}</td>
                      <td className="py-3.5 px-4 text-slate-600">
                        <div>{iss.authorityType}</div>
                        <div className="text-[11px] text-slate-400">
                          {iss.allowedCredentialTypes.map(formatCredentialType).join(' · ')}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                        <div>{iss.keyId}</div>
                        <div className="text-slate-400 truncate max-w-[200px]">{iss.issuerDid}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <OutcomeText outcome={iss.approvalStatus} />
                      </td>
                      <td className="py-3.5 px-6 text-right space-x-2 whitespace-nowrap">
                        {iss.approvalStatus !== 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => handleIssuerApproval(iss.id, 'APPROVED')}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800"
                          >
                            Approve Issuer
                          </button>
                        )}
                        {iss.approvalStatus === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => handleIssuerApproval(iss.id, 'REVOKED')}
                            className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded hover:bg-red-100"
                          >
                            Suspend
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Analytics Chart & Searchable Verifications */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-semibold text-[#0B1F3A]">Ecosystem Health Breakdown</h3>
              <div className="h-60 mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h3 className="text-base font-semibold text-[#0B1F3A]">Recent Consumer Verifications</h3>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by restaurant or outcome..."
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-56"
                />
              </div>
              <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                {filteredVerifications.map((v) => (
                  <div key={v.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">{v.restaurantName}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="font-mono text-slate-600">{v.restaurantTrustId}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-500 tabular-nums">{v.latencyMs}ms</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <OutcomeText outcome={v.overallOutcome} />
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums hidden sm:inline">
                        {formatDateTime(v.verifiedAt)}
                      </span>
                    </div>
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

interface SecurityTestSuiteReport {
  executedAt: string;
  totalTests: number;
  passedCount: number;
  failedCount: number;
  results: Array<{
    id: string;
    name: string;
    category: string;
    expectedOutcome: string;
    actualOutcome: string;
    passed: boolean;
    details: string;
  }>;
}

export function SecurityAnalyticsPage() {
  const [alerts, setAlerts] = useState<SecurityAlert[]>([]);
  const [testReport, setTestReport] = useState<SecurityTestSuiteReport | null>(null);
  const [runningTests, setRunningTests] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    try {
      const res = await apiFetch<{ alerts: SecurityAlert[] }>('/api/admin/security-alerts');
      setAlerts(res.alerts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load security alerts.');
    }
  }, []);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const handleRunTests = async () => {
    setRunningTests(true);
    setError(null);
    try {
      const res = await apiFetch<SecurityTestSuiteReport>('/api/admin/run-security-tests', {
        method: 'POST',
      });
      setTestReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Security test suite failed.');
    } finally {
      setRunningTests(false);
    }
  };

  const handleUpdateAlert = async (alertId: string, status: 'INVESTIGATING' | 'RESOLVED') => {
    try {
      await apiFetch(`/api/admin/security-alerts/${encodeURIComponent(alertId)}`, {
        method: 'PATCH',
        body: { status },
      });
      await loadAlerts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update alert.');
    }
  };

  return (
    <AppShell
      title="Security Analytics & Fraud Detection"
      breadcrumb="Admin Governance / Security Analytics"
      actions={
        <button
          type="button"
          disabled={runningTests}
          onClick={handleRunTests}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{runningTests ? 'Running Live Tests...' : 'Run 10 Live Crypto & RBAC Tests'}</span>
        </button>
      }
    >
      <div className="space-y-6">
        {error && <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}

        {/* Live Cryptographic & RBAC Security Test Suite Results */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#0B1F3A]">
                Executable Cryptographic &amp; Security Test Suite
              </h2>
              <p className="text-xs text-slate-500">
                Runs real Ed25519 signature verification, expiry, revocation, tamper, untrusted issuer,
                premises mismatch, fail-closed outage, and SHA-256 chain checks on demand.
              </p>
            </div>
            {testReport && (
              <div className="text-sm font-bold text-emerald-700 tabular-nums">
                {testReport.passedCount} / {testReport.totalTests} Passed
              </div>
            )}
          </div>

          {testReport ? (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Test ID</th>
                    <th className="py-2.5 px-4 font-medium">Scenario</th>
                    <th className="py-2.5 px-4 font-medium">Expected</th>
                    <th className="py-2.5 px-4 font-medium">Actual</th>
                    <th className="py-2.5 px-4 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {testReport.results.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{r.id}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{r.name}</div>
                        <div className="text-[11px] text-slate-500">{r.details}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{r.expectedOutcome}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-900">{r.actualOutcome}</td>
                      <td className="py-2.5 px-4">
                        {r.passed ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <CheckCircle2 className="w-4 h-4" /> PASS
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                            <XCircle className="w-4 h-4" /> FAIL
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Click &ldquo;Run 10 Live Crypto &amp; RBAC Tests&rdquo; above to execute live verification test
              cases against the server cryptographic adapter.
            </p>
          )}
        </div>

        {/* Rule-Based Fraud & Anomaly Alerts */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-red-700" />
              <div>
                <h2 className="text-base font-semibold text-[#0B1F3A]">
                  Rule-Based Fraud &amp; Anomaly Detection Alerts ({alerts.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Explainable alerts triggered by failed signatures, revocations, premises mismatches, RBAC
                  denials, and hash-chain tampering
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadAlerts}
              className="p-1.5 text-slate-600 hover:text-slate-900 border border-slate-300 rounded"
              title="Refresh alerts"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {alerts.map((al) => (
              <div key={al.id} className="p-5 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono text-slate-500">
                      {al.eventId} · {al.alertType} · {formatDateTime(al.createdAt)}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5">{al.detectedReason}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <OutcomeText outcome={al.riskCategory} />
                    <span className="text-xs font-mono text-slate-600">{al.status}</span>
                  </div>
                </div>
                <div className="text-xs text-slate-600">
                  <strong>Suggested Investigation:</strong> {al.suggestedInvestigation}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <div className="font-mono text-slate-500">
                    {al.relatedCredentialId ? `Credential: ${al.relatedCredentialId}` : ''}{' '}
                    {al.relatedRestaurantId ? `· Restaurant: ${al.relatedRestaurantId}` : ''}
                  </div>
                  {al.status !== 'RESOLVED' && (
                    <div className="flex items-center gap-2">
                      {al.status === 'OPEN' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateAlert(al.id, 'INVESTIGATING')}
                          className="px-2.5 py-1 text-xs border border-amber-300 text-amber-800 bg-amber-50 rounded hover:bg-amber-100"
                        >
                          Mark Investigating
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleUpdateAlert(al.id, 'RESOLVED')}
                        className="px-2.5 py-1 text-xs border border-emerald-300 text-emerald-800 bg-emerald-50 rounded hover:bg-emerald-100"
                      >
                        Resolve Alert
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export function AuditHistoryPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [chainIntact, setChainIntact] = useState<boolean>(true);
  const [filterRole, setFilterRole] = useState('ALL');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ chainIntact: boolean; logs: AuditLog[] }>('/api/admin/audit-logs')
      .then((res) => {
        setLogs(res.logs);
        setChainIntact(res.chainIntact);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load audit logs.'));
  }, []);

  const filtered = logs.filter((l) => {
    const roleMatch = filterRole === 'ALL' || l.actorRole === filterRole;
    const q = search.trim().toLowerCase();
    const qMatch =
      !q ||
      l.action.toLowerCase().includes(q) ||
      l.targetId.toLowerCase().includes(q) ||
      l.actorId.toLowerCase().includes(q);
    return roleMatch && qMatch;
  });

  return (
    <AppShell title="Tamper-Evident Audit History" breadcrumb="Admin Governance / Audit Logs">
      <div className="space-y-5">
        {error && <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className={`w-5 h-5 ${chainIntact ? 'text-emerald-700' : 'text-red-700'}`} />
            <div>
              <div className="text-sm font-semibold text-[#0B1F3A]">
                Audit Log SHA-256 Hash Chain: {chainIntact ? 'INTACT' : 'INTEGRITY MISMATCH'}
              </div>
              <div className="text-xs text-slate-500">
                Every privileged mutation links cryptographically to the previous log hash ({logs.length} records)
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="ALL">All Roles</option>
              <option value="ADMIN">ADMIN</option>
              <option value="ISSUER">ISSUER</option>
              <option value="INSPECTOR">INSPECTOR</option>
              <option value="RESTAURANT">RESTAURANT</option>
              <option value="SUPPLIER">SUPPLIER</option>
              <option value="CONSUMER">CONSUMER</option>
            </select>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action or target..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-52"
            />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 px-5 font-medium">Timestamp</th>
                  <th className="py-3 px-4 font-medium">Action</th>
                  <th className="py-3 px-4 font-medium">Actor</th>
                  <th className="py-3 px-4 font-medium">Target</th>
                  <th className="py-3 px-5 font-medium">Log SHA-256 Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-5 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{log.action}</td>
                    <td className="py-3 px-4 text-slate-600">
                      <span className="font-mono">{log.actorId}</span> · {log.actorRole}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700">
                      {log.targetType} / {log.targetId}
                    </td>
                    <td className="py-3 px-5 font-mono text-[11px] text-teal-800 max-w-[200px] truncate" title={log.logHash}>
                      {log.logHash}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  const { open: demoOpen, setOpen: setDemoOpen, resetProgress } = useDemoGuide();
  const [settings, setSettings] = useState<{
    trustMode: string;
    trustLabel: string;
    setuSandboxConfigured: boolean;
    sethuApiKeyConfigured?: boolean;
    sethuBaseUrl?: string;
    sethuMode?: string;
    sethuTeamName?: string;
    geminiConfigured: boolean;
    dataMinimisationPolicy: string;
    thresholds: TemperatureThreshold[];
  } | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const res = await apiFetch<NonNullable<typeof settings>>('/api/settings');
      setSettings(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings.');
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleUpdateThreshold = async (t: TemperatureThreshold, deltaMax: number) => {
    setError(null);
    setSavedMsg(null);
    try {
      await apiFetch('/api/thresholds', {
        method: 'PUT',
        body: { foodCategory: t.foodCategory, minTempC: t.minTempC, maxTempC: t.maxTempC + deltaMax },
      });
      setSavedMsg(`Updated ${t.label} upper threshold to ${t.maxTempC + deltaMax}°C.`);
      await loadSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Only Admin, Restaurant, or Supplier roles can modify thresholds.');
    }
  };

  return (
    <AppShell title="Platform Settings, Privacy & Sethu Integration" breadcrumb="System / Settings">
      <div className="space-y-6">
        {error && <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
        {savedMsg && (
          <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
            {savedMsg}
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#0B1F3A]">Sethu Trust Infrastructure &amp; Integration Mode</h2>
            {settings && (
              <dl className="text-xs space-y-2.5">
                <div>
                  <dt className="text-slate-500">Local Simulation Verifier</dt>
                  <dd className="font-mono font-semibold text-teal-800 mt-0.5">{settings.trustMode}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Description</dt>
                  <dd className="text-slate-700 mt-0.5">{settings.trustLabel}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">
                    Sethu Integration (Organization {settings.sethuTeamName || 'CHAINFORGE'} · Mode: {settings.sethuMode || 'LIVE'})
                  </dt>
                  <dd className="text-slate-700 mt-0.5 space-y-1">
                    <div className="font-mono text-[11px]">{settings.sethuBaseUrl || 'https://api.13-126-76-180.sslip.io'}</div>
                    <div>
                      {settings.sethuApiKeyConfigured
                        ? 'Backend SETHU_API_KEY configured (server-side Bearer auth active).'
                        : 'Backend SETHU_API_KEY not set — add SETHU_API_KEY in server secrets to run authenticated Sethu operations.'}
                    </div>
                    <div>
                      <Link to="/sethu" className="font-semibold text-teal-700 hover:underline">
                        Open Sethu Trust Hub →
                      </Link>
                    </div>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Additional Sethu Sandbox Adapter</dt>
                  <dd className="text-slate-700 mt-0.5">
                    {settings.setuSandboxConfigured
                      ? 'Configured via environment variables'
                      : 'Not configured — running local Ed25519 simulation verifier alongside live Sethu integration.'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Server-Side Gemini AI Integration</dt>
                  <dd className="text-slate-700 mt-0.5">
                    {settings.geminiConfigured
                      ? 'Active on server via GEMINI_API_KEY secret'
                      : 'Server GEMINI_API_KEY not detected (deterministic rules remain operational)'}
                  </dd>
                </div>
              </dl>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#0B1F3A]">Privacy, Session &amp; Walkthrough Controls</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {settings?.dataMinimisationPolicy}
            </p>
            <div className="text-xs text-slate-700">
              <strong>Current Session:</strong>{' '}
              {user ? `${user.fullName} (${user.role} · ${user.email})` : 'Unauthenticated Public Verifier'}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDemoOpen(!demoOpen)}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52]"
              >
                {demoOpen ? 'Hide Platform Walkthrough' : 'Open Platform Walkthrough'}
              </button>
              <button
                type="button"
                onClick={resetProgress}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Reset Walkthrough Progress
              </button>
            </div>
          </div>
        </div>

        {/* Configurable Cold-Chain Thresholds */}
        {settings && (
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-semibold text-[#0B1F3A]">Configurable Cold-Chain Thresholds</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Adjust upper temperature thresholds used by the simulated cold-chain anomaly engine
            </p>
            <div className="mt-4 divide-y divide-slate-100">
              {settings.thresholds.map((t) => (
                <div key={t.foodCategory} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{t.label}</div>
                    <div className="text-slate-500">{t.guidance}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-teal-800 tabular-nums">
                      {t.minTempC}°C to {t.maxTempC}°C
                    </span>
                    {user && ['ADMIN', 'RESTAURANT', 'SUPPLIER'].includes(user.role) && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleUpdateThreshold(t, -1)}
                          className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-50"
                        >
                          -1°C
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateThreshold(t, 1)}
                          className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-50"
                        >
                          +1°C
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
