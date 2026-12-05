import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import type { SethuVerificationHistoryRecord } from '../../shared/types';
import { formatDateTime } from './StatusText';

const CHECK_LABELS: Record<string, string> = {
  format: 'Format',
  signature: 'Signature',
  issuer_did_active: 'Issuer DID Active',
  issuer_approved: 'Issuer Approved',
  schema_match: 'Schema Match',
  validity_period: 'Validity Period',
  revocation_status: 'Revocation Status',
  suspension_status: 'Suspension Status',
  holder_binding: 'Holder Binding',
};

export function SethuVerdictBadge({ verdict }: { verdict: SethuVerificationHistoryRecord['verdict'] }) {
  if (verdict === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
        <ShieldCheck className="w-3.5 h-3.5" />
        <span>VERIFIED</span>
      </span>
    );
  }
  if (verdict === 'REVOKED' || verdict === 'SUSPENDED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-red-50 text-red-800 border border-red-200">
        <ShieldAlert className="w-3.5 h-3.5" />
        <span>{verdict}</span>
      </span>
    );
  }
  if (verdict === 'NONCE_REPLAYED' || verdict === 'NONCE_EXPIRED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-amber-50 text-amber-900 border border-amber-300">
        <AlertTriangle className="w-3.5 h-3.5" />
        <span>{verdict.replace('_', ' ')}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-red-50 text-red-800 border border-red-200">
      <XCircle className="w-3.5 h-3.5" />
      <span>{verdict.replace('_', ' ')}</span>
    </span>
  );
}

export function SethuVerificationCard({
  record,
  onReverifyFresh,
  onTestReplay,
  busy,
}: {
  record: SethuVerificationHistoryRecord;
  onReverifyFresh?: () => void;
  onTestReplay?: () => void;
  busy?: boolean;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <div className="text-xs font-mono font-semibold text-teal-800">
            VERIFIED THROUGH SETHU · /v1/verify · {record.format || 'Credential'} ·{' '}
            {formatDateTime(record.verifiedAt)}
          </div>
          <div className="mt-1 text-base font-bold text-[#0B1F3A]">
            {record.restaurantName || 'Sethu Verifiable Presentation'}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-0.5 break-all">
            {record.credentialId ? `Credential: ${record.credentialId}` : record.id}
            {record.schema_id ? ` · Schema: ${record.schema_id}` : ''}
          </div>
        </div>
        <SethuVerdictBadge verdict={record.verdict} />
      </div>

      {record.errorMessage && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900">
          {record.errorMessage}
        </div>
      )}

      {/* Disclosed Claims */}
      {record.claims && Object.keys(record.claims).length > 0 && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
          <div className="text-xs font-semibold text-[#0B1F3A] mb-2">
            Disclosed Credential Claims (Selective Disclosure)
          </div>
          <div className="grid sm:grid-cols-2 gap-2 text-xs">
            {Object.entries(record.claims).map(([k, v]) => (
              <div key={k}>
                <span className="text-slate-500 font-mono">{k}: </span>
                <span className="font-medium text-slate-900">{String(v)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 9-Point Sethu Chain Verification Checks */}
      {record.checks.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-700">Live Sethu Verification Checks</div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {record.checks.map((chk) => (
              <div
                key={chk.name}
                className={`p-2.5 rounded-lg border text-xs ${
                  chk.passed
                    ? 'bg-emerald-50/50 border-emerald-200 text-emerald-950'
                    : 'bg-red-50 border-red-200 text-red-950'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {chk.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
                  )}
                  <span>{CHECK_LABELS[chk.name] || chk.name}</span>
                </div>
                <div className="mt-1 text-[11px] opacity-85 break-words">{chk.detail}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cryptographic Binding Metadata */}
      <div className="text-[11px] font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded-md p-2.5 space-y-0.5 break-all">
        {record.issuer && <div>Issuer DID: {record.issuer}</div>}
        {record.holder && <div>Holder DID: {record.holder}</div>}
        {record.audience && <div>Audience: {record.audience}</div>}
        {record.nonce && <div>Single-Use Nonce: {record.nonce}</div>}
      </div>

      {(onReverifyFresh || onTestReplay) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {onReverifyFresh && (
            <button
              type="button"
              disabled={busy}
              onClick={onReverifyFresh}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>Re-Verify Live (Fresh Nonce)</span>
            </button>
          )}
          {onTestReplay && record.presentationId && (
            <button
              type="button"
              disabled={busy}
              onClick={onTestReplay}
              className="px-3 py-1.5 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-300 rounded-md hover:bg-amber-100 disabled:opacity-50"
            >
              Test Single-Use Nonce Replay Protection
            </button>
          )}
        </div>
      )}
    </div>
  );
}
