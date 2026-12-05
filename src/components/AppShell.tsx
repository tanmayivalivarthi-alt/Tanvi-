import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Archive,
  Award,
  BookOpen,
  Bot,
  Camera,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  ClipboardCheck,
  Compass,
  Cpu,
  FileSearch,
  History,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Network,
  Package,
  PlayCircle,
  QrCode,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Thermometer,
  Wallet,
  X,
} from 'lucide-react';
import type { UserRole } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { PLATFORM_WALKTHROUGH_STEPS, useDemoGuide } from '../context/DemoGuideContext';
import { apiFetch } from '../lib/api';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: UserRole[];
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Consumer Verifier',
    items: [
      { label: 'Discover Restaurants', to: '/discover', icon: Compass },
      { label: 'QR Scanner', to: '/verify', icon: QrCode },
      { label: 'Trust Passport (BFS-001)', to: '/verify/BFS-001', icon: ShieldCheck },
      { label: 'Allergens & Provenance', to: '/trust/BFS-001', icon: Award },
    ],
  },
  {
    title: 'Issuer & Inspector',
    items: [
      { label: 'Issuer Dashboard', to: '/issuer', icon: LayoutDashboard, roles: ['ISSUER', 'INSPECTOR', 'ADMIN'] },
      { label: 'Issue Credential', to: '/issuer/issue', icon: Shield, roles: ['ISSUER', 'INSPECTOR'] },
      { label: 'Manage Credentials', to: '/issuer/credentials', icon: History, roles: ['ISSUER', 'INSPECTOR', 'ADMIN'] },
    ],
  },
  {
    title: 'Restaurant Holder',
    items: [
      { label: 'Restaurant Dashboard', to: '/restaurant', icon: LayoutDashboard, roles: ['RESTAURANT', 'ADMIN', 'ISSUER', 'INSPECTOR'] },
      { label: 'Daily Operations', to: '/restaurant/operations', icon: ClipboardCheck, roles: ['RESTAURANT', 'ADMIN', 'INSPECTOR', 'ISSUER'] },
      { label: 'Kitchen Digital Twin', to: '/restaurant/digital-twin', icon: Cpu, roles: ['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN'] },
      { label: 'Evidence Locker', to: '/evidence-locker', icon: Archive, roles: ['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER'] },
      { label: 'Credential Wallet & QR', to: '/restaurant/wallet', icon: Wallet, roles: ['RESTAURANT', 'ADMIN'] },
      { label: 'Hygiene Checklist', to: '/restaurant/checklist', icon: CheckSquare, roles: ['RESTAURANT', 'ADMIN'] },
    ],
  },
  {
    title: 'AI Safety Intelligence',
    items: [
      { label: 'AI Hygiene Analysis', to: '/ai/hygiene', icon: Activity, roles: ['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER', 'CONSUMER'] },
      { label: 'AI Safety Copilot Hub', to: '/ai/copilot', icon: Bot },
      { label: '7-Doc Intelligence', to: '/ai/inspector-report', icon: FileSearch, roles: ['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER'] },
      { label: 'Vision Observation', to: '/ai/vision', icon: Camera, roles: ['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN'] },
    ],
  },
  {
    title: 'Trust Graph & Supply Chain',
    items: [
      { label: 'FoodTrust Graph', to: '/intelligence/graph', icon: Network },
      { label: 'Smart Food Recalls', to: '/supply-chain/recalls', icon: Siren },
      { label: 'Food Batch Ledger', to: '/supply-chain/batches', icon: Package, roles: ['SUPPLIER', 'RESTAURANT', 'INSPECTOR', 'ADMIN', 'ISSUER', 'CONSUMER'] },
      { label: 'Cold-Chain Sensors', to: '/supply-chain/cold-chain', icon: Thermometer, roles: ['SUPPLIER', 'RESTAURANT', 'INSPECTOR', 'ADMIN', 'ISSUER', 'CONSUMER'] },
    ],
  },
  {
    title: 'Governance & Admin',
    items: [
      { label: 'Admin Dashboard', to: '/admin', icon: LayoutDashboard, roles: ['ADMIN'] },
      { label: 'Security Analytics', to: '/admin/security', icon: ShieldAlert, roles: ['ADMIN'] },
      { label: 'Audit History', to: '/admin/audit', icon: BookOpen, roles: ['ADMIN'] },
      { label: 'Sethu Trust Infrastructure', to: '/sethu', icon: Link2 },
      { label: 'Settings', to: '/settings', icon: Settings },
    ],
  },
];

interface DemoRuntimeStatus {
  sethuConnected: boolean;
  sethuApiKeyConfigured: boolean;
  geminiConfigured: boolean;
  trustMode: string;
}

let cachedRuntimeStatus: DemoRuntimeStatus | null = null;

export function AppShell({
  title,
  breadcrumb,
  actions,
  children,
}: {
  title: string;
  breadcrumb: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { user, logout, demoLogin } = useAuth();
  const {
    open: demoOpen,
    setOpen: setDemoOpen,
    activeStepId,
    setActiveStepId,
    completedIds,
    toggleComplete,
    markComplete,
  } = useDemoGuide();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [switchingStep, setSwitchingStep] = useState<number | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<DemoRuntimeStatus | null>(cachedRuntimeStatus);

  React.useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch<{ apiKeyConfigured: boolean; liveHealth: { ok: boolean } }>('/api/sethu/status').catch(() => null),
      apiFetch<{ geminiConfigured: boolean; trustMode: string }>('/api/settings').catch(() => null),
    ]).then(([sethu, settings]) => {
      if (cancelled) return;
      if (sethu || settings) {
        const next: DemoRuntimeStatus = {
          sethuConnected: Boolean(sethu?.apiKeyConfigured && sethu?.liveHealth?.ok),
          sethuApiKeyConfigured: Boolean(sethu?.apiKeyConfigured),
          geminiConfigured: Boolean(settings?.geminiConfigured),
          trustMode: settings?.trustMode || 'DEMO_CRYPTO_ADAPTER',
        };
        cachedRuntimeStatus = next;
        setRuntimeStatus(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (!item.roles) return true;
      if (!user) return false;
      return item.roles.includes(user.role);
    }),
  })).filter((g) => g.items.length > 0);

  const handleRunDemoStep = async (stepId: number, route: string, email?: string) => {
    setSwitchingStep(stepId);
    try {
      if (email && user?.email !== email) {
        await demoLogin(email);
      }
      setActiveStepId(stepId);
      markComplete(stepId);
      navigate(route);
      setMobileMenuOpen(false);
    } finally {
      setSwitchingStep(null);
    }
  };

  const nextStep =
    PLATFORM_WALKTHROUGH_STEPS.find((s) => s.id === activeStepId + 1) ||
    PLATFORM_WALKTHROUGH_STEPS.find((s) => !completedIds.includes(s.id)) ||
    PLATFORM_WALKTHROUGH_STEPS[0];

  const handleSignOut = async () => {
    await logout();
    navigate('/login');
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1F3A] text-slate-100">
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2.5 text-white whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-lg bg-teal-600 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <span className="font-bold tracking-tight text-base">Bharat FoodSafe</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-300 hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="px-5 py-3 border-b border-white/10 text-xs text-slate-300">
        {user ? (
          <div className="space-y-0.5">
            <div className="font-medium text-white truncate">{user.fullName}</div>
            <div className="text-teal-300">
              {user.role} {user.isDemoAccount ? '· Sandbox Account' : ''}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <span>Public Verifier Session</span>
            <Link to="/login" className="text-teal-300 hover:text-white underline">
              Sign in
            </Link>
          </div>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {visibleGroups.map((group) => (
          <div key={group.title}>
            <div className="px-2.5 mb-1.5 text-xs font-medium text-slate-400">{group.title}</div>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active =
                  location.pathname === item.to ||
                  (item.to !== '/' && item.to !== '/verify' && location.pathname.startsWith(item.to + '/'));
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-teal-700 text-white font-medium'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-white/10 space-y-2">
        <button
          type="button"
          onClick={() => setDemoOpen(!demoOpen)}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md bg-teal-600/20 text-teal-200 hover:bg-teal-600/30 transition-colors whitespace-nowrap"
        >
          <PlayCircle className="w-4 h-4 shrink-0" />
          <span>{demoOpen ? 'Hide Platform Guide' : 'Platform Walkthrough'}</span>
        </button>

        {user ? (
          <div className="flex items-center gap-2">
            <Link
              to="/portal"
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 text-center px-3 py-2 text-xs font-medium rounded-md bg-white/10 text-slate-200 hover:bg-white/15 transition-colors whitespace-nowrap"
            >
              Switch Role
            </Link>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-3 py-2 text-xs font-medium rounded-md bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Link
              to="/portal"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 text-xs font-medium rounded-md bg-white/10 text-slate-200 hover:bg-white/15 transition-colors whitespace-nowrap"
            >
              Portals
            </Link>
            <Link
              to="/login"
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 text-center px-3 py-2 text-xs font-medium rounded-md bg-white text-[#0B1F3A] hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              Sign in
            </Link>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[85vw] h-full shadow-xl">{sidebarContent}</div>
          <button
            type="button"
            className="flex-1 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close sidebar overlay"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-xs text-slate-500 truncate">{breadcrumb}</div>
              <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">{title}</h1>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {actions}
            <button
              type="button"
              onClick={() => setDemoOpen(!demoOpen)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <PlayCircle className="w-3.5 h-3.5 text-teal-700" />
              <span>Platform Guide ({completedIds.length}/{PLATFORM_WALKTHROUGH_STEPS.length})</span>
            </button>
          </div>
        </header>

        {/* Platform Integration & Verification Mode Status Strip */}
        <div className="bg-slate-100/80 border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-2 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-semibold text-[#0B1F3A]">System Status:</span>
            <span
              className={`font-medium ${
                runtimeStatus?.sethuConnected ? 'text-emerald-800' : 'text-amber-800'
              }`}
            >
              {runtimeStatus === null
                ? 'Checking Sethu Integration...'
                : runtimeStatus.sethuConnected
                  ? 'Verified through Sethu (Live Network Connected)'
                  : runtimeStatus.sethuApiKeyConfigured
                    ? 'Sethu Integration Configured (Check Health)'
                    : 'Sethu API Key Unset'}
            </span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span>Local Verifier: Ed25519 Simulation</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span>
              Gemini AI: {runtimeStatus?.geminiConfigured ? 'Active' : 'Deterministic Fallback'}
            </span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-slate-600">Independent Platform (Complements FSSAI)</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Link to="/sethu" className="text-teal-800 font-medium hover:underline whitespace-nowrap">
              Sethu Trust Hub
            </Link>
            <Link to="/settings" className="text-slate-600 font-medium hover:underline whitespace-nowrap">
              Settings
            </Link>
          </div>
        </div>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>

      {/* Guided Platform Walkthrough Drawer (only shown when explicitly toggled) */}
      {demoOpen && (
        <aside className="fixed right-0 top-0 bottom-0 z-40 w-96 max-w-[92vw] bg-white border-l border-slate-200 shadow-xl flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-[#0B1F3A] text-white">
            <div>
              <h2 className="text-sm font-semibold">Guided Platform Walkthrough</h2>
              <p className="text-xs text-slate-300 tabular-nums">
                Sethu Trust Infrastructure · {completedIds.length}/{PLATFORM_WALKTHROUGH_STEPS.length} completed
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDemoOpen(false)}
              className="p-1.5 text-slate-300 hover:text-white"
              aria-label="Close platform walkthrough"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-4 py-3 bg-teal-50/70 border-b border-teal-100 flex items-center justify-between gap-2">
            <div className="text-xs text-slate-700 truncate">
              Next: <span className="font-semibold text-[#0B1F3A]">Step {nextStep.id}</span> · {nextStep.title}
            </div>
            <button
              type="button"
              disabled={switchingStep !== null}
              onClick={() => handleRunDemoStep(nextStep.id, nextStep.targetRoute, nextStep.demoEmail)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <span>{switchingStep === nextStep.id ? 'Opening...' : 'Launch Next'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {PLATFORM_WALKTHROUGH_STEPS.map((step) => {
              const done = completedIds.includes(step.id);
              const isActive = activeStepId === step.id;
              const modeLabel =
                step.verificationMode === 'LIVE_SETHU'
                  ? 'Verified through Sethu'
                  : step.verificationMode === 'HYBRID'
                    ? 'Sethu + Local Simulation'
                    : 'Local Ed25519 / Simulation';
              return (
                <div
                  key={step.id}
                  className={`p-3.5 rounded-lg border transition-colors ${
                    done
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : isActive
                        ? 'border-teal-400 bg-teal-50/30'
                        : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => toggleComplete(step.id)}
                      className="text-left flex items-start gap-2"
                    >
                      <CheckCircle2
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          done ? 'text-emerald-600' : 'text-slate-300'
                        }`}
                      />
                      <div>
                        <div className="text-xs font-medium text-teal-800">
                          Step {step.id} · {step.roleLabel} · {modeLabel}
                        </div>
                        <div className="text-sm font-semibold text-slate-900 mt-0.5">{step.title}</div>
                      </div>
                    </button>
                  </div>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">{step.description}</p>
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      disabled={switchingStep === step.id}
                      onClick={() => handleRunDemoStep(step.id, step.targetRoute, step.demoEmail)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-[#0B1F3A] text-white hover:bg-[#132F52] disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <span>{switchingStep === step.id ? 'Switching...' : 'Open Step'}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      )}
    </div>
  );
}
