import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Lock,
  Package,
  PlayCircle,
  QrCode,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDemoGuide } from '../context/DemoGuideContext';

export function LandingPage() {
  const { user, demoLogin } = useAuth();
  const { setOpen: setDemoOpen } = useDemoGuide();
  const navigate = useNavigate();

  const handleLaunchGuidedDemo = async () => {
    setDemoOpen(true);
    try {
      if (!user || !['ADMIN', 'ISSUER', 'INSPECTOR'].includes(user.role)) {
        await demoLogin('issuer@foodsafe.demo');
      }
      navigate('/sethu');
    } catch {
      navigate('/login?role=ISSUER');
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element Brand wordmark */}
          <Link to="/" className="text-lg font-bold tracking-tight text-[#0B1F3A] whitespace-nowrap shrink-0">
            Bharat FoodSafe
          </Link>

          {/* Zone 2: 4 concise single-line text links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <Link to="/verify" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Verify QR
            </Link>
            <a href="#architecture" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Architecture
            </a>
            <a href="#portals" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Portals
            </a>
            <Link to="/ai/copilot" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              AI Copilot
            </Link>
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="shrink-0">
            <Link
              to={user ? '/portal' : '/login'}
              className="inline-flex items-center px-4 py-2 text-sm font-medium text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] transition-colors whitespace-nowrap shrink-0"
            >
              {user ? 'Open Portal' : 'Sign In'}
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="bg-gradient-to-b from-[#F4FAF9] via-white to-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <div className="text-xs font-medium text-teal-800 tracking-wide">
                Bharat FoodSafe — AI-Powered Food Safety, Compliance and Digital Trust Platform
              </div>
              <h1 className="mt-3 text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-[#0B1F3A] leading-tight">
                Trust Every Bite. Verify Every Credential.
              </h1>
              <p className="mt-5 text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
                Bharat FoodSafe is a digital platform designed to strengthen food safety, regulatory
                compliance and transparency across the food ecosystem. It combines AI-assisted compliance
                tools, verifiable digital credentials, secure identity infrastructure and traceability
                capabilities to help food businesses manage compliance evidence and enable consumers to
                access trustworthy information.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  to="/verify/BFS-001"
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Verify Sample Kitchen (BFS-001)</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLaunchGuidedDemo}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#0B1F3A] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <PlayCircle className="w-4 h-4 text-teal-700" />
                  <span>Explore Guided Tour</span>
                </button>
                <Link
                  to="/sethu"
                  className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-medium text-teal-800 hover:underline whitespace-nowrap"
                >
                  <span>Sethu Trust Hub</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>

              <p className="mt-6 text-xs text-slate-500 max-w-xl leading-relaxed">
                Independent food safety and digital trust platform built to complement existing FSSAI
                infrastructure. Bharat FoodSafe is not an official FSSAI portal or government-authorised
                certification system, and AI assessments do not replace official inspections or regulatory
                decisions.
              </p>
            </div>

            {/* Right Architectural Visual Anchor: Sethu Trust Triangle Diagram */}
            <div className="lg:col-span-5 flex flex-col justify-center">
              <div className="bg-[#0B1F3A] text-white rounded-xl p-6 sm:p-7 border border-slate-800 h-full flex flex-col justify-between">
                <div>
                  <div className="text-xs font-medium text-teal-300">
                    Decentralised Trust Verification Flow
                  </div>
                  <h2 className="mt-1 text-lg font-semibold">
                    Cryptographic Credential Lifecycle
                  </h2>
                </div>

                <svg
                  viewBox="0 0 420 265"
                  className="w-full h-auto my-5"
                  role="img"
                  aria-label="Issuer to Sethu Trust Infrastructure to Restaurant Holder and Consumer Verifier flow"
                >
                  <defs>
                    <marker id="arrowTeal" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                      <path d="M0,0 L8,4 L0,8 Z" fill="#2DD4BF" />
                    </marker>
                  </defs>

                  {/* Node 1: Authorised Issuers */}
                  <rect x="16" y="14" width="174" height="62" rx="8" fill="#132F52" stroke="#2DD4BF" strokeWidth="1.2" />
                  <text x="30" y="38" fill="#FFFFFF" fontSize="12" fontWeight="600">Authorised Issuers</text>
                  <text x="30" y="56" fill="#94A3B8" fontSize="10">Licence · Inspection · Training</text>

                  {/* Node 2: Sethu Trust Infrastructure */}
                  <rect x="230" y="14" width="174" height="62" rx="8" fill="#0F766E" stroke="#5EEAD4" strokeWidth="1.2" />
                  <text x="244" y="38" fill="#FFFFFF" fontSize="12" fontWeight="600">Sethu Infrastructure</text>
                  <text x="244" y="56" fill="#CCFBF1" fontSize="10">Live Sethu &amp; Local Verifier</text>

                  {/* Node 3: Restaurant Holder */}
                  <rect x="16" y="186" width="174" height="62" rx="8" fill="#132F52" stroke="#64748B" strokeWidth="1.2" />
                  <text x="30" y="210" fill="#FFFFFF" fontSize="12" fontWeight="600">Restaurant Wallet</text>
                  <text x="30" y="228" fill="#94A3B8" fontSize="10">Sample Kitchen · Safe QR URL</text>

                  {/* Node 4: Consumer Verifier */}
                  <rect x="230" y="186" width="174" height="62" rx="8" fill="#132F52" stroke="#2DD4BF" strokeWidth="1.2" />
                  <text x="244" y="210" fill="#FFFFFF" fontSize="12" fontWeight="600">Consumer Verifier</text>
                  <text x="244" y="228" fill="#94A3B8" fontSize="10">8-Point Live Crypto Check</text>

                  {/* Connectors */}
                  <line x1="190" y1="45" x2="225" y2="45" stroke="#2DD4BF" strokeWidth="1.6" markerEnd="url(#arrowTeal)" />
                  <line x1="103" y1="76" x2="103" y2="180" stroke="#2DD4BF" strokeWidth="1.6" markerEnd="url(#arrowTeal)" />
                  <line x1="190" y1="217" x2="225" y2="217" stroke="#2DD4BF" strokeWidth="1.6" markerEnd="url(#arrowTeal)" />
                  <line x1="317" y1="186" x2="317" y2="82" stroke="#2DD4BF" strokeWidth="1.6" strokeDasharray="4 3" markerEnd="url(#arrowTeal)" />

                  <text x="112" y="132" fill="#CBD5E1" fontSize="9.5">Signed Issue</text>
                  <text x="326" y="132" fill="#5EEAD4" fontSize="9.5">Fresh Status &amp;</text>
                  <text x="326" y="145" fill="#5EEAD4" fontSize="9.5">Revocation Check</text>
                </svg>

                <div className="pt-4 border-t border-white/10 grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <div className="text-slate-400">Signing</div>
                    <div className="font-mono font-medium text-teal-300 mt-0.5">Ed25519</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Traceability</div>
                    <div className="font-mono font-medium text-teal-300 mt-0.5">SHA-256 Chain</div>
                  </div>
                  <div>
                    <div className="text-slate-400">AI Grounding</div>
                    <div className="font-mono font-medium text-teal-300 mt-0.5">Schedule 4</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Full-width 4-Column Proof Strip below hero */}
          <div className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <div className="text-2xl font-bold text-[#0B1F3A] tabular-nums">8 Checks</div>
              <div className="text-xs text-slate-600 mt-1">
                Issuer trust, Ed25519 signature, integrity hash, expiry, revocation, and premises binding
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold text-[#0B1F3A] tabular-nums">6 Roles</div>
              <div className="text-xs text-slate-600 mt-1">
                Server-enforced RBAC for Admin, Issuer, Inspector, Restaurant, Supplier, and Consumer
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold text-[#0B1F3A] tabular-nums">4 Languages</div>
              <div className="text-xs text-slate-600 mt-1">
                Consumer explanations and AI Food Safety Copilot in English, Hindi, Kannada, and Tamil
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold text-[#0B1F3A] tabular-nums">Zero PII QR</div>
              <div className="text-xs text-slate-600 mt-1">
                QR codes encode only the public verification URL — no Aadhaar, PAN, or raw credentials
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Three Primary Portals */}
      <section id="portals" className="py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <div className="text-xs font-medium text-teal-700">Role-Based Portals</div>
          <h2 className="mt-1.5 text-2xl sm:text-3xl font-bold text-[#0B1F3A]">
            One shared verification infrastructure for every food-safety stakeholder
          </h2>
        </div>

        <div className="mt-10 grid md:grid-cols-3 gap-6">
          <div className="p-6 rounded-xl border border-slate-200 bg-white flex flex-col justify-between">
            <div>
              <ShieldCheck className="w-6 h-6 text-teal-700" />
              <h3 className="mt-4 text-lg font-semibold text-[#0B1F3A]">Issuer &amp; Inspector Portal</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Register premises, issue Ed25519-signed Licence, Hygiene Inspection, Training, Outcome, and
                Batch Compliance credentials, log inspections, and revoke credentials instantaneously.
              </p>
            </div>
            <Link
              to="/login?role=ISSUER"
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-900"
            >
              <span>Enter Issuer Portal</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="p-6 rounded-xl border border-slate-200 bg-white flex flex-col justify-between">
            <div>
              <Store className="w-6 h-6 text-teal-700" />
              <h3 className="mt-4 text-lg font-semibold text-[#0B1F3A]">Restaurant Holder Portal</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Manage received credentials in a digital wallet, generate purpose-bound QR posters, complete
                Schedule 4 hygiene checklists, run AI hygiene risk analysis, and monitor cold-chain batches.
              </p>
            </div>
            <Link
              to="/login?role=RESTAURANT"
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-900"
            >
              <span>Enter Restaurant Portal</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="p-6 rounded-xl border border-slate-200 bg-white flex flex-col justify-between">
            <div>
              <QrCode className="w-6 h-6 text-teal-700" />
              <h3 className="mt-4 text-lg font-semibold text-[#0B1F3A]">Consumer Verifier Portal</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Mobile-first camera &amp; image QR scanner verifying cryptographic signatures, expiry,
                premises binding, and live revocation status — with multilingual plain-language summaries.
              </p>
            </div>
            <Link
              to="/verify"
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-900"
            >
              <span>Open QR Scanner</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* Architecture & Intelligence Highlights */}
      <section id="architecture" className="py-16 bg-slate-50 border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-3 gap-8">
            <div>
              <Bot className="w-6 h-6 text-[#0B1F3A]" />
              <h3 className="mt-3 text-lg font-semibold text-[#0B1F3A]">
                Deterministic + Gemini AI Intelligence
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Measurable temperature and sanitation thresholds are computed by auditable deterministic
                rules first, then explained in English, Hindi, Kannada, or Tamil via server-side Gemini API
                calls grounded in FSSAI Schedule 4 and HACCP references.
              </p>
            </div>
            <div>
              <Package className="w-6 h-6 text-[#0B1F3A]" />
              <h3 className="mt-3 text-lg font-semibold text-[#0B1F3A]">
                Tamper-Evident Batch &amp; Cold-Chain Tracking
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Suppliers and kitchens append chronological batch events linked via local SHA-256 hash
                chaining, paired with an IoT-ready simulated cold-chain monitor that triggers automated
                temperature alerts when thresholds are exceeded.
              </p>
            </div>
            <div>
              <Lock className="w-6 h-6 text-[#0B1F3A]" />
              <h3 className="mt-3 text-lg font-semibold text-[#0B1F3A]">
                Privacy &amp; Fail-Closed Security
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Private signing keys and API secrets never touch the browser. Unreachable revocation checks
                fail closed as STATUS UNAVAILABLE, and every sensitive action is recorded in a hash-chained
                audit log with live anomaly alerts.
              </p>
            </div>
          </div>

          <div className="mt-12 p-6 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-teal-700 mt-0.5 shrink-0" />
              <div>
                <div className="text-sm font-semibold text-[#0B1F3A]">
                  Explore Role-Based Food Safety &amp; Trust Workflows
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Configured with Sample Kitchen (BFS-001), enrolled issuing authorities, live Sethu
                  credentials, hash-chained food batches, and simulated cold-chain telemetry.
                </p>
              </div>
            </div>
            <Link
              to="/login"
              className="inline-flex items-center justify-center px-4 py-2.5 text-sm font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] transition-colors whitespace-nowrap shrink-0"
            >
              Sign in to Workspace
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div>
            Bharat FoodSafe — AI-Powered Food Safety, Compliance and Digital Trust Platform · Sethu Trust Infrastructure
          </div>
          <div className="flex items-center gap-5">
            <Link to="/sethu" className="hover:text-slate-800">Sethu Trust Hub</Link>
            <Link to="/verify" className="hover:text-slate-800">Consumer Scanner</Link>
            <Link to="/trust/BFS-001" className="hover:text-slate-800">Sample Kitchen Profile</Link>
            <Link to="/settings" className="hover:text-slate-800">Privacy &amp; Sethu Status</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
