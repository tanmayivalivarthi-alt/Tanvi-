import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import type { UserRole } from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { getDefaultRouteForRole, useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';

interface DemoAccountItem {
  role: UserRole;
  email: string;
  label: string;
}

export function LoginPage() {
  const { login, demoLogin, loading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState('issuer@foodsafe.demo');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountItem[]>([]);

  useEffect(() => {
    apiFetch<{ accounts: DemoAccountItem[] }>('/api/auth/demo-accounts')
      .then((d) => setDemoAccounts(d.accounts))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const roleParam = searchParams.get('role')?.toUpperCase();
    if (roleParam === 'RESTAURANT') setEmail('kitchen@foodsafe.demo');
    else if (roleParam === 'CONSUMER') setEmail('consumer@foodsafe.demo');
    else if (roleParam === 'ADMIN') setEmail('admin@foodsafe.demo');
    else if (roleParam === 'INSPECTOR') setEmail('inspector@foodsafe.demo');
    else if (roleParam === 'SUPPLIER') setEmail('supplier@foodsafe.demo');
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const user = await login(email, password);
      navigate(getDefaultRouteForRole(user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    }
  };

  const handleDemoQuickSignIn = async (demoEmail: string) => {
    setError(null);
    try {
      const user = await demoLogin(demoEmail);
      navigate(getDefaultRouteForRole(user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between">
        <Link to="/" className="font-bold text-[#0B1F3A] text-lg flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-teal-700" />
          <span>Bharat FoodSafe</span>
        </Link>
        <div className="flex items-center gap-5 text-sm">
          <Link to="/verify" className="text-slate-600 hover:text-slate-900">
            Verify QR
          </Link>
          <Link to="/register" className="font-medium text-teal-700 hover:text-teal-900">
            Create Account
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-10 grid lg:grid-cols-12 gap-8 items-start">
        {/* Left: Standard Credential Sign-In */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-medium text-teal-800">
            <Lock className="w-3.5 h-3.5" />
            <span>Server-Verified Session Authentication</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold text-[#0B1F3A]">Sign in to Portal</h1>
          <p className="mt-1 text-sm text-slate-600">
            Access your role-scoped workspace. Session tokens are verified on the server and held in
            memory only.
          </p>

          {error && (
            <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="login-email">
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                placeholder="you@organisation.in"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="login-password">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                placeholder="Enter password"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] disabled:opacity-50 transition-colors"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <p className="mt-5 text-xs text-slate-500">
            Need a new account?{' '}
            <Link to="/register" className="text-teal-700 font-medium hover:underline">
              Register as Consumer, Restaurant, Supplier, or Issuer Applicant
            </Link>
          </p>
        </div>

        {/* Right: Sandbox Evaluation Role Accounts */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="text-xs font-semibold text-amber-800">
            SANDBOX EVALUATION ACCOUNTS · ILLUSTRATIVE IDENTITIES
          </div>
          <h2 className="mt-1 text-xl font-bold text-[#0B1F3A]">
            One-Click Role Sign-In
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Each button authenticates a server-side scrypt session for the corresponding role. Use these
            sandbox accounts to evaluate credential issuance, revocation, QR verification, and security
            controls.
          </p>

          <div className="mt-5 divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
            {demoAccounts.map((acc) => (
              <div
                key={acc.email}
                className="p-3.5 bg-white hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900">{acc.label}</div>
                  <div className="text-xs text-slate-500 font-mono">
                    {acc.role} · {acc.email}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoQuickSignIn(acc.email)}
                  className="px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  Sign in as {acc.role}
                </button>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}

export function RegisterPage() {
  const { register, loading } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('CONSUMER');
  const [organisationName, setOrganisationName] = useState('');
  const [authorityType, setAuthorityType] = useState('INSPECTION_AGENCY');
  const [city, setCity] = useState('Chennai');
  const [stateName, setStateName] = useState('Tamil Nadu');
  const [error, setError] = useState<string | null>(null);
  const [pendingMsg, setPendingMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPendingMsg(null);
    try {
      const res = await register({
        fullName,
        email,
        password,
        role,
        organisationName,
        city,
        state: stateName,
        authorityType,
      });
      if (res.pendingApproval) {
        setPendingMsg(
          res.message ||
            'Issuer registration submitted and awaiting Administrator approval before signing keys are activated.'
        );
      } else {
        navigate(getDefaultRouteForRole(res.user.role));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between">
        <Link to="/" className="font-bold text-[#0B1F3A] text-lg flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-teal-700" />
          <span>Bharat FoodSafe</span>
        </Link>
        <Link to="/login" className="text-sm font-medium text-teal-700 hover:underline">
          Back to Sign In
        </Link>
      </header>

      <main className="flex-1 max-w-xl w-full mx-auto px-4 py-10">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-medium text-teal-800">
            <UserPlus className="w-3.5 h-3.5" />
            <span>Role-Controlled Onboarding</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold text-[#0B1F3A]">Create Account</h1>
          <p className="mt-1 text-sm text-slate-600">
            Issuer and Inspector applications require Platform Administrator approval before signing
            privileges are enabled. Administrator role cannot be self-assigned.
          </p>

          {error && (
            <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {pendingMsg && (
            <div className="mt-4 p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 space-y-2">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>Pending Administrator Approval</span>
              </div>
              <p className="text-xs leading-relaxed">{pendingMsg}</p>
              <Link to="/login?role=ADMIN" className="inline-block text-xs font-semibold text-teal-800 underline">
                Sign in as Administrator to review and approve this issuer
              </Link>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Account Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white"
              >
                <option value="CONSUMER">Consumer (Verifier)</option>
                <option value="RESTAURANT">Restaurant / Food Business Operator (Holder)</option>
                <option value="SUPPLIER">Food Supplier / Distributor</option>
                <option value="ISSUER">Authorised Issuer Applicant (Requires Admin Approval)</option>
                <option value="INSPECTOR">Food Inspector Applicant (Requires Admin Approval)</option>
              </select>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                  placeholder="Dr. Ananya Rao"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                  placeholder="ananya@example.in"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Password (minimum 8 characters)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                placeholder="Minimum 8 characters"
              />
            </div>

            {role !== 'CONSUMER' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {role === 'RESTAURANT' ? 'Restaurant Name' : 'Organisation / Authority Name'}
                  </label>
                  <input
                    type="text"
                    required
                    value={organisationName}
                    onChange={(e) => setOrganisationName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                    placeholder={
                      role === 'RESTAURANT'
                        ? 'Dakshin Fresh Kitchen'
                        : 'Tamil Nadu Food Audit Council'
                    }
                  />
                </div>

                {(role === 'ISSUER' || role === 'INSPECTOR') && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Issuing Authority Type
                    </label>
                    <select
                      value={authorityType}
                      onChange={(e) => setAuthorityType(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="FOOD_AUTHORITY">Food Authority (Licence Credentials)</option>
                      <option value="INSPECTION_AGENCY">Inspection Agency (Hygiene &amp; Audit Credentials)</option>
                      <option value="TRAINING_PROVIDER">Training Provider (Food Safety Training Credentials)</option>
                    </select>
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
                    <input
                      type="text"
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                    />
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 transition-colors"
            >
              {loading ? 'Creating Account...' : 'Register Account'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

export function PortalRouterPage() {
  const { user, demoLogin } = useAuth();
  const navigate = useNavigate();

  const roleCards: Array<{
    role: UserRole;
    title: string;
    desc: string;
    route: string;
    demoEmail: string;
  }> = [
    {
      role: 'ISSUER',
      title: 'Issuer Portal (Food Authority)',
      desc: 'Issue signed Food Business Licence credentials, register restaurants, renew, and revoke.',
      route: '/issuer',
      demoEmail: 'issuer@foodsafe.demo',
    },
    {
      role: 'INSPECTOR',
      title: 'Inspector Portal (Inspection Agency)',
      desc: 'Log field inspections, issue Hygiene Inspection credentials, and revoke superseded records.',
      route: '/issuer',
      demoEmail: 'inspector@foodsafe.demo',
    },
    {
      role: 'RESTAURANT',
      title: 'Restaurant Holder Portal (Sample Kitchen)',
      desc: 'View credential wallet, generate safe QR codes, manage Schedule 4 checklists, and run AI risk analysis.',
      route: '/restaurant',
      demoEmail: 'kitchen@foodsafe.demo',
    },
    {
      role: 'CONSUMER',
      title: 'Consumer Verifier Portal',
      desc: 'Scan restaurant QR codes, verify Ed25519 signatures and revocation status, and read multilingual summaries.',
      route: '/verify',
      demoEmail: 'consumer@foodsafe.demo',
    },
    {
      role: 'SUPPLIER',
      title: 'Supplier Traceability Portal',
      desc: 'Register food batches, append SHA-256 hash-chained dispatch events, and monitor simulated cold-chain alerts.',
      route: '/supply-chain/batches',
      demoEmail: 'supplier@foodsafe.demo',
    },
    {
      role: 'ADMIN',
      title: 'Platform Administrator Console',
      desc: 'Approve issuer registrations, inspect security alerts, verify audit log chains, and run live security tests.',
      route: '/admin',
      demoEmail: 'admin@foodsafe.demo',
    },
  ];

  const [busyRole, setBusyRole] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleEnter = async (card: (typeof roleCards)[number]) => {
    setError(null);
    if (user?.email === card.demoEmail || user?.role === card.role) {
      navigate(card.route);
      return;
    }
    setBusyRole(card.role);
    try {
      await demoLogin(card.demoEmail);
      navigate(card.route);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to sign in as ${card.role}.`);
    } finally {
      setBusyRole(null);
    }
  };

  return (
    <AppShell title="Role Selection & Portal Routing" breadcrumb="Workspace / Role Directory">
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-[#0B1F3A]">Role-Based Access Control (RBAC)</h2>
          <p className="text-sm text-slate-600 mt-1">
            {user
              ? `Currently signed in as ${user.fullName} (${user.role}). Modifying the URL cannot bypass server-side role restrictions. Select a role below to switch authenticated sessions.`
              : 'Select any role portal below to authenticate a server-side session for that workspace.'}
          </p>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
        )}

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {roleCards.map((card) => (
            <div
              key={card.title}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between"
            >
              <div>
                <div className="text-xs font-mono text-teal-700">{card.role}</div>
                <h3 className="mt-1 text-base font-semibold text-[#0B1F3A]">{card.title}</h3>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">{card.desc}</p>
              </div>
              <button
                type="button"
                disabled={busyRole !== null}
                onClick={() => handleEnter(card)}
                className="mt-5 w-full py-2 px-3 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] disabled:opacity-50 transition-colors"
              >
                {busyRole === card.role
                  ? 'Signing in...'
                  : user?.email === card.demoEmail
                    ? 'Continue to Portal'
                    : `Switch & Enter (${card.role})`}
              </button>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
