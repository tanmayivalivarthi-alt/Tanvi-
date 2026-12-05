import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  ShieldAlert,
  XCircle,
} from 'lucide-react';

export function OutcomeText({ outcome }: { outcome: string }) {
  const upper = outcome.toUpperCase();
  if (
    upper === 'VALID' ||
    upper === 'VERIFIED' ||
    upper === 'ACTIVE' ||
    upper === 'APPROVED' ||
    upper === 'PASSED' ||
    upper === 'NOMINAL' ||
    upper === 'LOW' ||
    upper === 'CHAIN_INTACT' ||
    upper === 'ONLINE' ||
    upper === 'CONFIGURED' ||
    upper === 'DONE'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>{outcome}</span>
      </span>
    );
  }
  if (
    upper === 'EXPIRED' ||
    upper === 'PENDING' ||
    upper === 'PENDING_APPROVAL' ||
    upper === 'MODERATE' ||
    upper === 'MEDIUM' ||
    upper === 'INVESTIGATING' ||
    upper === 'CONDITIONAL_PASS' ||
    upper === 'INSUFFICIENT_DATA' ||
    upper === 'NOT_REGISTERED' ||
    upper === 'NOT_REQUESTED' ||
    upper === 'SUSPENDED' ||
    upper === 'SKIPPED'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-700 whitespace-nowrap">
        <Clock className="w-4 h-4 shrink-0" />
        <span>{outcome}</span>
      </span>
    );
  }
  if (
    upper === 'REVOKED' ||
    upper === 'REJECTED' ||
    upper === 'INVALID SIGNATURE' ||
    upper === 'UNTRUSTED ISSUER' ||
    upper === 'PREMISES MISMATCH' ||
    upper === 'CRITICAL' ||
    upper === 'HIGH' ||
    upper === 'TEMPERATURE_ALERT' ||
    upper === 'FAILED' ||
    upper === 'NONCE_REPLAYED' ||
    upper === 'NONCE_EXPIRED' ||
    upper === 'NETWORK_ERROR' ||
    upper === 'UNREACHABLE' ||
    upper === 'MISSING_API_KEY' ||
    upper === 'BLOCKED'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-red-700 whitespace-nowrap">
        {upper === 'INVALID SIGNATURE' ||
        upper === 'UNTRUSTED ISSUER' ||
        upper === 'NONCE_REPLAYED' ||
        upper === 'NONCE_EXPIRED' ? (
          <ShieldAlert className="w-4 h-4 shrink-0" />
        ) : (
          <XCircle className="w-4 h-4 shrink-0" />
        )}
        <span>{outcome}</span>
      </span>
    );
  }
  if (upper === 'STATUS UNAVAILABLE') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 whitespace-nowrap">
        <HelpCircle className="w-4 h-4 shrink-0" />
        <span>{outcome}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 whitespace-nowrap">
      <AlertTriangle className="w-4 h-4 shrink-0 text-slate-500" />
      <span>{outcome}</span>
    </span>
  );
}

export function formatCredentialType(type: string): string {
  switch (type) {
    case 'FOOD_BUSINESS_LICENCE':
      return 'Food Business Licence';
    case 'HYGIENE_INSPECTION':
      return 'Hygiene Inspection';
    case 'FOOD_SAFETY_TRAINING':
      return 'Food Safety Training';
    case 'INSPECTION_OUTCOME':
      return 'Inspection Outcome';
    case 'FOOD_BATCH_COMPLIANCE':
      return 'Food Batch Compliance';
    default:
      return type.replace(/_/g, ' ');
  }
}

export function formatDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: '2-digit' });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function EvidenceClassText({
  classification,
  compact = false,
}: {
  classification: string;
  compact?: boolean;
}) {
  const map: Record<string, { short: string; full: string; color: string }> = {
    A_CRYPTO_VERIFIED_CREDENTIAL: {
      short: 'Class A · Verified Credential',
      full: 'Class A · Cryptographically Verified Credential (Local Ed25519)',
      color: 'text-emerald-800',
    },
    B_AUTHORITATIVE_EXTERNAL_RECORD: {
      short: 'Class B · Authoritative Record',
      full: 'Class B · Authoritative External Record',
      color: 'text-emerald-800',
    },
    C_OFFICIAL_DOCUMENT_DERIVED: {
      short: 'Class C · Official Document',
      full: 'Class C · Official Document-Derived Information',
      color: 'text-teal-800',
    },
    D_RESTAURANT_SUBMITTED: {
      short: 'Class D · Restaurant Submitted',
      full: 'Class D · Restaurant-Submitted Information (Self-Reported)',
      color: 'text-slate-700',
    },
    E_SENSOR_GENERATED: {
      short: 'Class E · Sensor Telemetry (SIMULATED)',
      full: 'Class E · Sensor-Generated Information (SIMULATED)',
      color: 'text-amber-800',
    },
    F_AI_INFERENCE: {
      short: 'Class F · AI Inference',
      full: 'Class F · AI-Generated Inference (Requires Human Review)',
      color: 'text-[#0B1F3A]',
    },
    G_UNVERIFIED_USER_REPORT: {
      short: 'Class G · Unverified Report',
      full: 'Class G · Unverified User Report (Pending Investigation)',
      color: 'text-amber-800',
    },
  };
  const info = map[classification] ?? {
    short: classification,
    full: classification,
    color: 'text-slate-700',
  };
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${info.color}`}>
      <span>{compact ? info.short : info.full}</span>
    </span>
  );
}
