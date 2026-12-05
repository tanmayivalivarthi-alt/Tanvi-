import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import jsQR from 'jsqr';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Globe,
  Link2,
  MessageSquare,
  Mic,
  Package,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Type as TypeIcon,
  Upload,
  Utensils,
  Volume2,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type {
  AllergenMenuItem,
  RestaurantVerificationResponse,
  SethuIntegrationState,
  SethuPresentationRecord,
  SethuVerificationHistoryRecord,
  SupportedLanguage,
  VerificationPurpose,
} from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { SethuVerificationCard } from '../components/SethuVerificationCard';
import {
  EvidenceClassText,
  formatCredentialType,
  formatDateShort,
  formatDateTime,
  OutcomeText,
} from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';

interface PublicRestaurantSummary {
  id: string;
  trustId: string;
  name: string;
  premisesRef: string;
  address: string;
  city: string;
  state: string;
  category: string;
  activeCredentialCount: number;
  totalCredentialCount: number;
}

type QrVerificationTarget =
  | { kind: 'SETHU_PRES'; presentationId: string }
  | { kind: 'TRUST_ID'; trustId: string; purpose?: VerificationPurpose };

function parseQrVerificationTarget(raw: string): QrVerificationTarget | null {
  const trimmed = raw.trim();
  // Match Sethu selective-disclosure presentation URL (?sethuPres=SETHU-PRES-...)
  const presQueryMatch = trimmed.match(/[?&]sethuPres=([A-Za-z0-9_-]+)/i);
  if (presQueryMatch) {
    return { kind: 'SETHU_PRES', presentationId: decodeURIComponent(presQueryMatch[1]) };
  }
  if (/^SETHU-PRES-[A-Za-z0-9_-]+$/i.test(trimmed)) {
    return { kind: 'SETHU_PRES', presentationId: trimmed };
  }
  // Match URL like .../verify/BFS-001?purpose=...
  const urlMatch = trimmed.match(/\/verify\/([A-Za-z0-9_-]+)/i);
  if (urlMatch) {
    let purpose: VerificationPurpose | undefined;
    try {
      const parsed = new URL(trimmed);
      const p = parsed.searchParams.get('purpose')?.toUpperCase() as VerificationPurpose | null;
      if (p) purpose = p;
    } catch {
      // Relative URL fallback
    }
    return { kind: 'TRUST_ID', trustId: urlMatch[1].toUpperCase(), purpose };
  }
  // Match direct Trust ID like BFS-001
  if (/^[A-Za-z0-9_-]{3,24}$/.test(trimmed)) {
    return { kind: 'TRUST_ID', trustId: trimmed.toUpperCase() };
  }
  return null;
}

export function ConsumerScannerPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sethuPresParam = searchParams.get('sethuPres')?.trim() || '';

  const { user } = useAuth();
  const [restaurants, setRestaurants] = useState<PublicRestaurantSummary[]>([]);
  const [manualId, setManualId] = useState('BFS-001');
  const [purpose, setPurpose] = useState<VerificationPurpose>('CONSUMER_DINING_CHECK');
  const [cameraActive, setCameraActive] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState<string>('Ready to scan a restaurant verification QR code.');

  const [sethuStatus, setSethuStatus] = useState<{ apiKeyConfigured: boolean; state: SethuIntegrationState } | null>(null);
  const [sethuVerifyRecord, setSethuVerifyRecord] = useState<SethuVerificationHistoryRecord | null>(null);
  const [sethuVerifyLoading, setSethuVerifyLoading] = useState(false);
  const [sethuGeneratingPres, setSethuGeneratingPres] = useState(false);
  const [sethuInput, setSethuInput] = useState(sethuPresParam);
  const [sethuNonceInput, setSethuNonceInput] = useState('');
  const [sethuAudienceInput, setSethuAudienceInput] = useState('bharat-foodsafe-verifier');
  const autoTriggeredPresRef = useRef<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const refreshSethuStatus = useCallback(async () => {
    try {
      const d = await apiFetch<{ apiKeyConfigured: boolean; state: SethuIntegrationState }>('/api/sethu/status');
      setSethuStatus(d);
    } catch {
      // Ignore transient status refresh error
    }
  }, []);

  useEffect(() => {
    apiFetch<{ restaurants: PublicRestaurantSummary[] }>('/api/public/restaurants')
      .then((d) => setRestaurants(d.restaurants))
      .catch(() => {});
    refreshSethuStatus();
  }, [refreshSethuStatus]);

  const verifySethuPresentationById = useCallback(
    async (presentationId: string, refreshNonceForReverify = false) => {
      setSethuVerifyLoading(true);
      setScanError(null);
      try {
        const res = await apiFetch<{ verification: SethuVerificationHistoryRecord }>('/api/sethu/verify', {
          method: 'POST',
          body: { presentationId, refreshNonceForReverify },
        });
        setSethuVerifyRecord(res.verification);
        if (res.verification.presentationId) {
          setSethuInput(res.verification.presentationId);
        }
      } catch (err) {
        if (err instanceof ApiError && err.data && typeof err.data === 'object' && 'verification' in err.data) {
          setSethuVerifyRecord((err.data as { verification: SethuVerificationHistoryRecord }).verification);
        } else {
          setScanError(
            err instanceof Error
              ? err.message
              : 'Live Sethu verification unreachable. Never treat unverified responses as valid.'
          );
        }
      } finally {
        setSethuVerifyLoading(false);
        refreshSethuStatus();
      }
    },
    [refreshSethuStatus]
  );

  useEffect(() => {
    if (sethuPresParam && autoTriggeredPresRef.current !== sethuPresParam) {
      autoTriggeredPresRef.current = sethuPresParam;
      setSethuInput(sethuPresParam);
      verifySethuPresentationById(sethuPresParam, false);
    }
  }, [sethuPresParam, verifySethuPresentationById]);

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const handleDecodedQr = useCallback(
    (rawText: string) => {
      const parsed = parseQrVerificationTarget(rawText);
      if (!parsed) {
        setScanError('Scanned QR code does not contain a valid Bharat FoodSafe verification URL, Sethu presentation, or Trust ID.');
        return;
      }
      stopCamera();
      if (parsed.kind === 'SETHU_PRES') {
        autoTriggeredPresRef.current = null;
        navigate(`/verify?sethuPres=${encodeURIComponent(parsed.presentationId)}`);
        return;
      }
      const targetPurpose = parsed.purpose ?? purpose;
      navigate(`/verify/${encodeURIComponent(parsed.trustId)}?purpose=${encodeURIComponent(targetPurpose)}`);
    },
    [navigate, purpose, stopCamera]
  );

  const startCamera = async () => {
    setScanError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError(
        'Camera capture requires HTTPS/secure context and MediaDevices support. Upload a QR PNG image or enter a Trust ID below.'
      );
      setScanStatus('Camera unsupported — use QR Image Upload or Trust ID lookup.');
      return;
    }
    stopCamera();
    setScanStatus('Requesting camera access...');
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      }
      streamRef.current = stream;
      setCameraActive(true);
      setScanStatus('Point your camera at a Bharat FoodSafe restaurant QR code...');
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        const scanTick = () => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height);
              if (code?.data) {
                handleDecodedQr(code.data);
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanTick);
        };
        rafRef.current = requestAnimationFrame(scanTick);
      });
    } catch {
      setScanError(
        'Camera permission unavailable in this browser/device. You can upload a downloaded QR PNG image or verify by Trust ID below.'
      );
      setScanStatus('Camera unavailable — use QR Image Upload or Trust ID lookup.');
    }
  };

  const handleQrImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setScanError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanStatus(`Decoding QR image (${file.name})...`);
    const reader = new FileReader();
    reader.onerror = () => {
      setScanStatus('Ready to scan a restaurant verification QR code.');
      setScanError('Could not read the selected image file. Please try another PNG/JPEG QR image.');
    };
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => {
        setScanStatus('Ready to scan a restaurant verification QR code.');
        setScanError('Selected file could not be decoded as an image. Upload a valid QR PNG or JPEG.');
      };
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height);
        if (code?.data) {
          setScanStatus(`Decoded QR payload: ${code.data}`);
          handleDecodedQr(code.data);
        } else {
          setScanStatus('Ready to scan a restaurant verification QR code.');
          setScanError('No readable QR code was detected in that image. Try a crisp PNG generated from the Restaurant Wallet.');
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleManualVerify = (e: React.FormEvent) => {
    e.preventDefault();
    setScanError(null);
    const raw = manualId.trim();
    if (!raw) return;
    const parsed = parseQrVerificationTarget(raw);
    if (parsed?.kind === 'SETHU_PRES') {
      autoTriggeredPresRef.current = parsed.presentationId;
      setSethuInput(parsed.presentationId);
      navigate(`/verify?sethuPres=${encodeURIComponent(parsed.presentationId)}`);
      verifySethuPresentationById(parsed.presentationId, false);
      return;
    }
    if (parsed?.kind === 'TRUST_ID') {
      navigate(`/verify/${encodeURIComponent(parsed.trustId)}?purpose=${encodeURIComponent(parsed.purpose ?? purpose)}`);
      return;
    }
    navigate(`/verify/${encodeURIComponent(raw.toUpperCase())}?purpose=${encodeURIComponent(purpose)}`);
  };

  const handleManualSethuVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = sethuInput.trim();
    if (!raw) return;
    const parsed = parseQrVerificationTarget(raw);
    if (parsed?.kind === 'SETHU_PRES') {
      autoTriggeredPresRef.current = parsed.presentationId;
      navigate(`/verify?sethuPres=${encodeURIComponent(parsed.presentationId)}`);
      await verifySethuPresentationById(parsed.presentationId, false);
      return;
    }
    setSethuVerifyLoading(true);
    setScanError(null);
    try {
      const res = await apiFetch<{ verification: SethuVerificationHistoryRecord }>('/api/sethu/verify', {
        method: 'POST',
        body: {
          credential: raw,
          nonce: sethuNonceInput.trim() || undefined,
          audience: sethuAudienceInput.trim() || undefined,
        },
      });
      setSethuVerifyRecord(res.verification);
    } catch (err) {
      if (err instanceof ApiError && err.data && typeof err.data === 'object' && 'verification' in err.data) {
        setSethuVerifyRecord((err.data as { verification: SethuVerificationHistoryRecord }).verification);
      } else {
        setScanError(err instanceof Error ? err.message : 'Live Sethu credential verification failed.');
      }
    } finally {
      setSethuVerifyLoading(false);
      refreshSethuStatus();
    }
  };

  const canCreateFreshPres = Boolean(
    user && ['ADMIN', 'ISSUER', 'INSPECTOR', 'RESTAURANT'].includes(user.role)
  );
  const activeSampleCred = sethuStatus?.state.heldCredentials.find(
    (c) =>
      (c.restaurantId === 'REST-001' || (c.restaurantName ?? '').includes('Sample Kitchen')) &&
      !c.revoked &&
      !c.suspended
  );

  const handleGenerateFreshSamplePresentation = async () => {
    if (!activeSampleCred) return;
    setSethuGeneratingPres(true);
    setScanError(null);
    try {
      const res = await apiFetch<{ presentation: SethuPresentationRecord }>('/api/sethu/presentations/create', {
        method: 'POST',
        body: {
          credentialId: activeSampleCred.credential_id,
          restaurantId: 'REST-001',
        },
      });
      setSethuInput(res.presentation.id);
      await refreshSethuStatus();
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Could not generate fresh presentation.');
    } finally {
      setSethuGeneratingPres(false);
    }
  };

  return (
    <AppShell title="Consumer QR Scanner & Verifier" breadcrumb="Consumer Portal / QR Scanner">
      <div className="space-y-6">
        {sethuVerifyLoading && (
          <div className="p-4 rounded-xl bg-white border border-slate-200 text-xs text-slate-600">
            Running live Sethu <span className="font-mono">/v1/verify</span> signature, issuer approval, schema match,
            revocation, suspension, and holder-binding checks...
          </div>
        )}

        {sethuVerifyRecord && (
          <SethuVerificationCard
            record={sethuVerifyRecord}
            busy={sethuVerifyLoading}
            onReverifyFresh={
              sethuVerifyRecord.presentationId
                ? () => verifySethuPresentationById(sethuVerifyRecord.presentationId!, true)
                : undefined
            }
            onTestReplay={
              sethuVerifyRecord.presentationId
                ? () => verifySethuPresentationById(sethuVerifyRecord.presentationId!, false)
                : undefined
            }
          />
        )}

        <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Mobile-First Scanner Card */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-lg font-bold text-[#0B1F3A]">Scan Restaurant Food-Safety QR</h2>
            <p className="text-sm text-slate-600 mt-1">
              Scan using your device camera, upload a QR poster image, or enter a Restaurant Trust ID
              (e.g., <span className="font-mono font-semibold">BFS-001</span>) to perform live
              cryptographic verification.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Purpose-Bound Verification Mode
            </label>
            <select
              value={purpose}
              onChange={(e) => setPurpose(e.target.value as VerificationPurpose)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="CONSUMER_DINING_CHECK">Consumer Dining Check (Minimal Data Sharing)</option>
              <option value="DELIVERY_PLATFORM_ONBOARDING">Delivery Platform Onboarding</option>
              <option value="SUPPLIER_PROCUREMENT_AUDIT">Supplier Procurement Audit</option>
              <option value="TRAINING_COMPLIANCE_CHECK">Training Compliance Verification</option>
            </select>
          </div>

          {/* Camera viewport */}
          <div className="rounded-xl bg-[#0B1F3A] overflow-hidden relative aspect-video flex flex-col items-center justify-center text-white p-4">
            {cameraActive ? (
              <>
                <video ref={videoRef} className="w-full h-full object-cover" playsInline muted />
                <canvas ref={canvasRef} className="hidden" />
                <button
                  type="button"
                  onClick={stopCamera}
                  className="absolute bottom-3 right-3 px-3 py-1.5 text-xs font-semibold bg-white text-slate-900 rounded-md shadow"
                >
                  Stop Camera
                </button>
              </>
            ) : (
              <div className="text-center space-y-3 max-w-sm">
                <QrCode className="w-12 h-12 mx-auto text-teal-300" />
                <p className="text-xs text-slate-200">{scanStatus}</p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-lg hover:bg-teal-500 transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Start Camera Scanner</span>
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-white/10 text-white border border-white/20 rounded-lg hover:bg-white/20 cursor-pointer transition-colors">
                    <Upload className="w-4 h-4" />
                    <span>Scan QR Image</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleQrImageUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          {scanError && (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{scanError}</span>
            </div>
          )}

          {/* Manual Trust ID, QR URL, or Presentation ID Entry */}
          <form onSubmit={handleManualVerify} className="flex gap-2">
            <input
              type="text"
              value={manualId}
              onChange={(e) => setManualId(e.target.value)}
              placeholder="Enter Trust ID (BFS-001), SETHU-PRES-..., or QR URL"
              className="flex-1 px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] whitespace-nowrap"
            >
              <Search className="w-4 h-4" />
              <span>Verify Now</span>
            </button>
          </form>
        </div>

        {/* Right: Enrolled Food Businesses Quick Verify (Local Ed25519 Simulation Verifier) */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <div className="text-[11px] font-semibold text-slate-500">LOCAL ED25519 VERIFIER</div>
            <h3 className="text-base font-semibold text-[#0B1F3A]">Enrolled Food Businesses Ready to Verify</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select an enrolled outlet to execute 8-point Ed25519 trust passport verification
            </p>
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
            {restaurants.map((r) => (
              <div key={r.id} className="p-4 bg-white space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{r.name}</div>
                    <div className="text-xs text-slate-500">
                      <span className="font-mono font-semibold text-teal-800">{r.trustId}</span> · {r.city}, {r.state}
                    </div>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                    {r.activeCredentialCount} active
                  </span>
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <Link
                    to={`/verify/${r.trustId}?purpose=${purpose}`}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                  >
                    Scan &amp; Verify
                  </Link>
                  <Link
                    to={`/trust/${r.trustId}`}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
                  >
                    Public Trust Profile
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
        </div>

        {/* Live Sethu Presentation & Compact Credential Verifier */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                <Link2 className="w-3.5 h-3.5" />
                <span>LIVE SETHU NETWORK VERIFIER (/v1/verify)</span>
              </div>
              <h3 className="text-base font-semibold text-[#0B1F3A] mt-0.5">
                Verify Selective-Disclosure Sethu Presentation, QR URL, or Compact SD-JWT / VP-JWT
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canCreateFreshPres && activeSampleCred ? (
                <button
                  type="button"
                  disabled={sethuGeneratingPres}
                  onClick={handleGenerateFreshSamplePresentation}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sethuGeneratingPres ? 'animate-spin' : ''}`} />
                  <span>{sethuGeneratingPres ? 'Generating...' : 'Generate Fresh Presentation'}</span>
                </button>
              ) : (
                <Link
                  to="/restaurant/wallet"
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
                >
                  Generate in Restaurant Wallet
                </Link>
              )}
              <Link to="/sethu" className="text-xs font-semibold text-teal-700 hover:underline">
                Sethu Trust Hub
              </Link>
            </div>
          </div>

          <form onSubmit={handleManualSethuVerify} className="grid md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Sethu Presentation ID, QR URL, or Compact Credential
              </label>
              <input
                type="text"
                value={sethuInput}
                onChange={(e) => setSethuInput(e.target.value)}
                placeholder="SETHU-PRES-..., QR URL, or eyJ... (vc+sd-jwt)"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Nonce (for raw VP)</label>
              <input
                type="text"
                value={sethuNonceInput}
                onChange={(e) => setSethuNonceInput(e.target.value)}
                placeholder="Optional for SETHU-PRES"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Audience</label>
              <input
                type="text"
                value={sethuAudienceInput}
                onChange={(e) => setSethuAudienceInput(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={sethuVerifyLoading || !sethuInput.trim()}
                className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] disabled:opacity-50"
              >
                Verify on Sethu
              </button>
            </div>
          </form>

          {sethuStatus && sethuStatus.state.presentations.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="text-xs font-medium text-slate-600">Recent Sethu Presentations Ready to Verify:</div>
              <div className="flex flex-wrap gap-2">
                {sethuStatus.state.presentations.slice(0, 6).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={sethuVerifyLoading}
                    onClick={() => verifySethuPresentationById(p.id, false)}
                    className={`px-3 py-1.5 text-xs font-mono border rounded-md transition-colors ${
                      p.nonceUsed
                        ? 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                        : 'border-teal-300 bg-teal-50/50 text-teal-900 font-semibold hover:bg-teal-100'
                    }`}
                  >
                    {p.id} ({p.restaurantTrustId}) {p.nonceUsed ? '· Used' : '· Fresh'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

export function VerificationResultsPage() {
  const { trustId = 'BFS-001' } = useParams();
  const [searchParams] = useSearchParams();
  const initialPurpose =
    (searchParams.get('purpose')?.toUpperCase() as VerificationPurpose) || 'CONSUMER_DINING_CHECK';

  const [purpose] = useState<VerificationPurpose>(initialPurpose);
  const [simulationMode, setSimulationMode] = useState<string>('');
  const [displayLevel, setDisplayLevel] = useState<'CONSUMER' | 'PARTNER' | 'AUDITOR'>('CONSUMER');
  const [largeTextMode, setLargeTextMode] = useState(false);
  const [lowConnectivityPreview, setLowConnectivityPreview] = useState(false);
  const [cachedSnapshot, setCachedSnapshot] = useState<{
    data: RestaurantVerificationResponse;
    cachedAt: string;
  } | null>(null);
  const [result, setResult] = useState<RestaurantVerificationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [aiExplain, setAiExplain] = useState<{
    explanation: string;
    consumerTips: string[];
    disclaimer: string;
  } | null>(null);
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceQuestion, setVoiceQuestion] = useState('');
  const [voiceAnswer, setVoiceAnswer] = useState<string | null>(null);
  const [sethuState, setSethuState] = useState<SethuIntegrationState | null>(null);
  const [sethuReverifying, setSethuReverifying] = useState(false);

  const runVerification = useCallback(
    async (sim = simulationMode, purp = purpose) => {
      setLoading(true);
      setError(null);
      setAiExplain(null);
      setExplainError(null);
      try {
        const [res, sethu] = await Promise.all([
          apiFetch<RestaurantVerificationResponse>(`/api/verify/${encodeURIComponent(trustId)}`, {
            method: 'POST',
            body: { purpose: purp, simulationMode: sim || undefined },
          }),
          apiFetch<{ state: SethuIntegrationState }>('/api/sethu/status').catch(() => null),
        ]);
        setResult(res);
        if (sethu) setSethuState(sethu.state);
        if (!sim) {
          setCachedSnapshot({ data: res, cachedAt: res.verifiedAt });
        }
      } catch (err) {
        setResult(null);
        setError(
          err instanceof Error
            ? `${err.message} — Verification failed closed (STATUS UNAVAILABLE). Never assume validity when verification cannot be completed.`
            : 'Verification service unreachable (STATUS UNAVAILABLE).'
        );
      } finally {
        setLoading(false);
      }
    },
    [trustId, simulationMode, purpose]
  );

  useEffect(() => {
    runVerification(simulationMode, purpose);
  }, [runVerification, simulationMode, purpose]);

  const handleSethuLiveVerify = async (presentationId: string, refreshNonceForReverify: boolean) => {
    setSethuReverifying(true);
    try {
      await apiFetch('/api/sethu/verify', {
        method: 'POST',
        body: { presentationId, refreshNonceForReverify },
      });
    } catch {
      // History record is persisted by server even for NONCE_REPLAYED / REVOKED / NETWORK_ERROR
    } finally {
      const sethu = await apiFetch<{ state: SethuIntegrationState }>('/api/sethu/status').catch(() => null);
      if (sethu) setSethuState(sethu.state);
      setSethuReverifying(false);
    }
  };

  const activeResult = lowConnectivityPreview && cachedSnapshot ? cachedSnapshot.data : result;

  const handleExplainMultilingual = async (lang: SupportedLanguage) => {
    if (!activeResult) return;
    setLanguage(lang);
    setExplainLoading(true);
    setExplainError(null);
    try {
      const res = await apiFetch<{
        explanation: string;
        consumerTips: string[];
        disclaimer: string;
      }>('/api/ai/consumer-explain', {
        method: 'POST',
        body: { verification: activeResult, language: lang },
      });
      setAiExplain(res);
    } catch (err) {
      setExplainError(err instanceof Error ? err.message : 'Multilingual AI summary unavailable.');
    } finally {
      setExplainLoading(false);
    }
  };

  const speakText = (text: string, lang: SupportedLanguage) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const langMap: Record<SupportedLanguage, string> = {
      en: 'en-IN',
      hi: 'hi-IN',
      kn: 'kn-IN',
      ta: 'ta-IN',
      te: 'te-IN',
    };
    utter.lang = langMap[lang] || 'en-IN';
    window.speechSynthesis.speak(utter);
  };

  const handleVoiceAsk = async (spokenText: string) => {
    if (!spokenText.trim() || !activeResult) return;
    setVoiceQuestion(spokenText);
    setExplainLoading(true);
    setExplainError(null);
    try {
      const res = await apiFetch<{ answer: string }>('/api/ai/copilot', {
        method: 'POST',
        body: {
          question: `Consumer asks about ${activeResult.restaurant.name} (${activeResult.restaurant.trustId}, overall verdict ${activeResult.overallOutcome}): ${spokenText}`,
          language,
          restaurantId: activeResult.restaurant.id,
        },
      });
      setVoiceAnswer(res.answer);
      speakText(res.answer, language);
    } catch (err) {
      setExplainError(err instanceof Error ? err.message : 'Voice assistant could not answer.');
    } finally {
      setExplainLoading(false);
    }
  };

  const startVoiceInput = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setExplainError('Browser Speech Recognition is unavailable on this device. Type your question below instead.');
      return;
    }
    const recognition = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onstart: () => void;
      onend: () => void;
      onerror: () => void;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      start: () => void;
    };
    const langMap: Record<SupportedLanguage, string> = {
      en: 'en-IN',
      hi: 'hi-IN',
      kn: 'kn-IN',
      ta: 'ta-IN',
      te: 'te-IN',
    };
    recognition.lang = langMap[language] || 'en-IN';
    recognition.interimResults = false;
    recognition.onstart = () => setVoiceListening(true);
    recognition.onend = () => setVoiceListening(false);
    recognition.onerror = () => setVoiceListening(false);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) handleVoiceAsk(transcript);
    };
    recognition.start();
  };

  const downloadReceipt = () => {
    if (!activeResult) return;
    const blob = new Blob([JSON.stringify(activeResult, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trust-passport-receipt-${activeResult.restaurant.trustId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Explainable Trust Indicators computed strictly from verified credentials
  const licenceCred = activeResult?.credentials.find((c) => c.credentialType === 'FOOD_BUSINESS_LICENCE');
  const hygieneCred = activeResult?.credentials.find((c) => c.credentialType === 'HYGIENE_INSPECTION');
  const trainingCred = activeResult?.credentials.find((c) => c.credentialType === 'FOOD_SAFETY_TRAINING');
  const validCount = activeResult?.credentials.filter((c) => c.outcome === 'VALID').length ?? 0;
  const issueCount = activeResult?.credentials.filter((c) => c.outcome !== 'VALID').length ?? 0;

  return (
    <AppShell
      title={`Restaurant Trust Passport — ${trustId}`}
      breadcrumb={`Consumer Portal / Trust Passport / ${trustId}`}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLargeTextMode((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap ${
              largeTextMode
                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
            title="Toggle Large-Text Accessibility Mode"
          >
            <TypeIcon className="w-3.5 h-3.5" />
            <span>{largeTextMode ? 'Large Text: On' : 'Large Text'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLowConnectivityPreview(false);
              runVerification(simulationMode, purpose);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Re-Verify Fresh</span>
          </button>
        </div>
      }
    >
      <div className={largeTextMode ? 'text-base leading-relaxed' : ''}>
        {/* Unmistakable Low-Connectivity Cached Result Warning */}
        {lowConnectivityPreview && cachedSnapshot && (
          <div className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <WifiOff className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
              <div className="text-xs">
                <div className="font-bold">
                  LOW-CONNECTIVITY CACHED SNAPSHOT — Current revocation status could NOT be checked live.
                </div>
                <div className="mt-0.5">
                  Last verified at <span className="font-mono">{formatDateTime(cachedSnapshot.cachedAt)}</span>. Never
                  treat a cached result as currently verified when connectivity is offline.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLowConnectivityPreview(false)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-900 rounded-md whitespace-nowrap"
            >
              Restore Live Verification
            </button>
          </div>
        )}

        {error && (
          <div className="mb-5 p-5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900 space-y-2">
            <div className="font-bold flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-red-700" />
              <span>STATUS UNAVAILABLE</span>
            </div>
            <p>{error}</p>
          </div>
        )}

        {loading && !activeResult && (
          <div className="p-8 bg-white border border-slate-200 rounded-xl text-sm text-slate-600">
            Running 8-point cryptographic signature, expiry, premises-binding, and fresh revocation check...
          </div>
        )}

        {activeResult && (
          <div className="space-y-6">
            {/* Primary Trust Passport Verdict + Explainable Indicators */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-5 border-b border-slate-200">
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    LOCAL ED25519 VERIFIER · {simulationMode ? `SIMULATION ACTIVE (${simulationMode})` : 'LOCAL TRUST CHECK'}
                  </div>
                  <div className="text-xs font-mono text-slate-500 mt-0.5">
                    Trust Passport ID: {activeResult.restaurant.trustId} · Premises: {activeResult.restaurant.premisesRef}{' '}
                    · Verified in {activeResult.latencyMs}ms
                  </div>
                  <h2 className="mt-1 text-2xl font-bold text-[#0B1F3A]">{activeResult.restaurant.name}</h2>
                  <p className="text-sm text-slate-600 mt-0.5">
                    {activeResult.restaurant.address}, {activeResult.restaurant.city}, {activeResult.restaurant.state}
                  </p>
                </div>
                <div className="flex flex-col items-start md:items-end gap-1">
                  <div className="text-xs text-slate-500">Overall Credential Check</div>
                  <div className="text-base">
                    <OutcomeText outcome={lowConnectivityPreview ? 'STATUS UNAVAILABLE' : activeResult.overallOutcome} />
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                    {lowConnectivityPreview ? 'Cached snapshot: ' : 'Fresh live check: '}
                    {formatDateTime(activeResult.verifiedAt)}
                  </div>
                </div>
              </div>

              {/* Explainable Trust Indicators (Separate evidence-based fields — zero invented safety score) */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-slate-500">Food Business Licence</div>
                  <OutcomeText outcome={licenceCred?.outcome || 'STATUS UNAVAILABLE'} />
                  <div className="text-[11px] text-slate-500">
                    {licenceCred ? `Exp ${formatDateShort(licenceCred.expiryDate)}` : 'No licence credential'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-slate-500">Hygiene Inspection</div>
                  <OutcomeText outcome={hygieneCred?.outcome || 'STATUS UNAVAILABLE'} />
                  <div className="text-[11px] text-slate-500">
                    {hygieneCred?.disclosedClaims.hygieneRating
                      ? `Rating: ${hygieneCred.disclosedClaims.hygieneRating}`
                      : 'Check inspection scope'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-slate-500">Food-Handler Training</div>
                  <OutcomeText outcome={trainingCred?.outcome || 'STATUS UNAVAILABLE'} />
                  <div className="text-[11px] text-slate-500">
                    {trainingCred ? `Exp ${formatDateShort(trainingCred.expiryDate)}` : 'No training record'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-slate-500">Evidence Summary</div>
                  <div className="text-sm font-bold text-[#0B1F3A] tabular-nums">
                    {validCount} valid · {issueCount} notice(s)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Valid licence does not guarantee food safety
                  </div>
                </div>
              </div>

              {/* Three-Level Information Display Switcher + Utility Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'CONSUMER', label: 'Level 1 · Consumer' },
                      { id: 'PARTNER', label: 'Level 2 · Business Partner' },
                      { id: 'AUDITOR', label: 'Level 3 · Technical Auditor' },
                    ] as const
                  ).map((lvl) => (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => setDisplayLevel(lvl.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        displayLevel === lvl.id
                          ? 'bg-white text-[#0B1F3A] shadow-sm font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLowConnectivityPreview((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <WifiOff className="w-3.5 h-3.5" />
                    <span>{lowConnectivityPreview ? 'Exit Offline Preview' : 'Preview Low-Connectivity Mode'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={downloadReceipt}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Audit Receipt</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Interactive Security / Tamper Verification Test Bar */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-amber-900">
                  SIMULATION MODE — Local Attack &amp; Outage Simulator
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Simulate how the local Ed25519 verifier rejects forged signatures, premises mismatches, untrusted issuers,
                  or registry outages (does not alter live Sethu records).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { key: '', label: 'Normal Live Check' },
                  { key: 'TAMPER_SIGNATURE', label: 'Tamper Claim' },
                  { key: 'PREMISES_MISMATCH', label: 'Premises Mismatch' },
                  { key: 'UNTRUSTED_ISSUER', label: 'Untrusted Issuer' },
                  { key: 'STATUS_OUTAGE', label: 'Status Outage' },
                ].map((opt) => (
                  <button
                    key={opt.key || 'normal'}
                    type="button"
                    onClick={() => setSimulationMode(opt.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                      simulationMode === opt.key
                        ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Multilingual + Voice-Based Food Trust Assistant */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Globe className="w-5 h-5 text-teal-700" />
                  <div>
                    <h3 className="text-base font-semibold text-[#0B1F3A]">
                      Indian Language &amp; Voice Food Trust Assistant
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>English · Hindi · Kannada · Tamil · Telugu</span>
                      <span aria-hidden="true">·</span>
                      <EvidenceClassText classification="F_AI_INFERENCE" compact />
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { code: 'en', label: 'English' },
                      { code: 'hi', label: 'हिन्दी' },
                      { code: 'kn', label: 'ಕನ್ನಡ' },
                      { code: 'ta', label: 'தமிழ்' },
                      { code: 'te', label: 'తెలుగు' },
                    ] as const
                  ).map((l) => (
                    <button
                      key={l.code}
                      type="button"
                      disabled={explainLoading}
                      onClick={() => handleExplainMultilingual(l.code)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                        language === l.code && aiExplain
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={startVoiceInput}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                      voiceListening
                        ? 'bg-red-700 text-white'
                        : 'bg-[#0B1F3A] text-white hover:bg-[#132F52]'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>{voiceListening ? 'Listening...' : 'Ask by Voice'}</span>
                  </button>
                </div>
              </div>

              {/* Quick Voice / Text Question Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleVoiceAsk(voiceQuestion);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={voiceQuestion}
                  onChange={(e) => setVoiceQuestion(e.target.value)}
                  placeholder='Ask in any language, e.g. "Is this restaurant’s hygiene inspection current?" or "ಈ ಹೋಟೆಲ್‌ನ ಲೈಸೆನ್ಸ್ ಮಾನ್ಯವಾಗಿದೆಯೇ?"'
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={explainLoading || !voiceQuestion.trim()}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                >
                  Ask Assistant
                </button>
              </form>

              {explainLoading && (
                <div className="text-xs text-slate-500">Generating evidence-aware explanation with Gemini...</div>
              )}
              {explainError && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {explainError}
                </div>
              )}

              {voiceAnswer && (
                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0B1F3A]">Voice / Q&amp;A Response</span>
                    <button
                      type="button"
                      onClick={() => speakText(voiceAnswer, language)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:underline"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Read Aloud</span>
                    </button>
                  </div>
                  <p className="text-sm text-slate-800 leading-relaxed">{voiceAnswer}</p>
                </div>
              )}

              {aiExplain && (
                <div className="p-4 rounded-lg bg-teal-50/50 border border-teal-100 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-teal-900">Plain-Language Summary</span>
                    <button
                      type="button"
                      onClick={() => speakText(aiExplain.explanation, language)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:underline"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Read Aloud</span>
                    </button>
                  </div>
                  <p className="text-sm text-slate-800 leading-relaxed">{aiExplain.explanation}</p>
                  {aiExplain.consumerTips.length > 0 && (
                    <ul className="text-xs text-slate-700 list-disc pl-5 space-y-1">
                      {aiExplain.consumerTips.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  )}
                  <div className="text-[11px] text-slate-500 pt-1">{aiExplain.disclaimer}</div>
                </div>
              )}
            </div>

            {/* Sethu Decentralised Chain Credential & Live Verification Status */}
            {sethuState && (() => {
              const restMapping = sethuState.restaurantDidMappings.find(
                (m) => m.restaurantId === activeResult.restaurant.id
              );
              const restCreds = sethuState.heldCredentials.filter(
                (c) =>
                  c.restaurantId === activeResult.restaurant.id ||
                  (restMapping && c.holder_did === restMapping.holderDid)
              );
              const restVerifications = sethuState.verificationHistory.filter(
                (v) => v.restaurantId === activeResult.restaurant.id
              );
              const restPresentations = sethuState.presentations.filter(
                (p) => p.restaurantId === activeResult.restaurant.id
              );
              const latestVer = restVerifications[0] || null;

              return (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Sethu Trust Infrastructure</span>
                      </div>
                      <h3 className="text-base font-semibold text-[#0B1F3A] mt-0.5">
                        Sethu Organization DID &amp; Live Chain Credential Status
                      </h3>
                    </div>
                    <Link to="/sethu" className="text-xs font-semibold text-teal-700 hover:underline">
                      Inspect in Sethu Hub
                    </Link>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                    <div>
                      <span className="text-slate-500">Restaurant Holder DID: </span>
                      <span className="font-mono text-slate-900 break-all">
                        {restMapping ? restMapping.holderDid : 'Not provisioned on Sethu yet'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">FoodSafe Schema / Issuer: </span>
                      <span className="font-mono text-slate-900">
                        {sethuState.foodSafeSchemaStatus} / {sethuState.foodSafeIssuerStatus}
                      </span>
                    </div>
                  </div>

                  {restCreds.length > 0 && (
                    <div className="space-y-2">
                      {restCreds.map((sc) => (
                        <div
                          key={sc.credential_id}
                          className="p-3 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-slate-900">{sc.schema_id}</div>
                            <div className="font-mono text-[11px] text-slate-500 break-all">{sc.credential_id}</div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded font-bold border ${
                              sc.revoked
                                ? 'bg-red-50 text-red-800 border-red-200'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            }`}
                          >
                            {sc.revoked ? 'REVOKED' : 'ACTIVE ON SETHU'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {latestVer ? (
                    <SethuVerificationCard
                      record={latestVer}
                      busy={sethuReverifying}
                      onReverifyFresh={
                        latestVer.presentationId
                          ? () => handleSethuLiveVerify(latestVer.presentationId!, true)
                          : undefined
                      }
                      onTestReplay={
                        latestVer.presentationId
                          ? () => handleSethuLiveVerify(latestVer.presentationId!, false)
                          : undefined
                      }
                    />
                  ) : restPresentations[0] ? (
                    <button
                      type="button"
                      disabled={sethuReverifying}
                      onClick={() => handleSethuLiveVerify(restPresentations[0].id, false)}
                      className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
                    >
                      Verify Live Sethu Presentation ({restPresentations[0].id})
                    </button>
                  ) : (
                    <p className="text-xs text-slate-500">
                      No live Sethu selective-disclosure presentation verified for this restaurant yet.
                    </p>
                  )}
                </div>
              );
            })()}

            {/* Level-Specific Credential Display */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-[#0B1F3A]">
                    {displayLevel === 'CONSUMER'
                      ? `Level 1 · Consumer Overview (${validCount} of ${activeResult.credentials.length} verified)`
                      : displayLevel === 'PARTNER'
                        ? `Level 2 · Business Partner Verification Details (${activeResult.credentials.length})`
                        : `Level 3 · Technical Auditor Cryptographic Evidence (${activeResult.credentials.length})`}
                  </h3>
                  <div className="mt-0.5">
                    <EvidenceClassText classification="A_CRYPTO_VERIFIED_CREDENTIAL" />
                  </div>
                </div>
                <Link
                  to={`/trust/${activeResult.restaurant.trustId}`}
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Open Allergens, Dish Provenance &amp; Public Profile
                </Link>
              </div>

              {activeResult.credentials.map((cred) => (
                <div key={cred.credentialId} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-base font-semibold text-[#0B1F3A]">
                        {formatCredentialType(cred.credentialType)}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        Issued by <span className="font-medium text-slate-900">{cred.issuerName}</span>
                      </div>
                      {displayLevel !== 'CONSUMER' && (
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                          {cred.credentialId} · {cred.issuerDid} · {cred.signatureAlgorithm}
                        </div>
                      )}
                    </div>
                    <OutcomeText outcome={cred.outcome} />
                  </div>

                  {cred.revocationReason && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                      <strong>Revocation Reason:</strong> {cred.revocationReason}
                    </div>
                  )}

                  {/* LEVEL 1: Simple Consumer Summary */}
                  {displayLevel === 'CONSUMER' && (
                    <div className="text-xs text-slate-700 bg-slate-50 rounded-lg p-3.5 border border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {cred.disclosedClaims.summary ||
                          `${formatCredentialType(cred.credentialType)} verified against issuer public key.`}
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        Valid until {formatDateShort(cred.expiryDate)}
                      </span>
                    </div>
                  )}

                  {/* LEVEL 2 & 3: Detailed Partner & Technical Claims */}
                  {displayLevel !== 'CONSUMER' && (
                    <div className="grid sm:grid-cols-2 gap-3 text-xs bg-slate-50 rounded-lg p-3.5 border border-slate-100">
                      {Object.entries(cred.disclosedClaims).map(([key, val]) => (
                        <div key={key}>
                          <span className="text-slate-500 capitalize">{key.replace(/([A-Z])/g, ' $1')}: </span>
                          <span className="text-slate-900 font-medium">{String(val)}</span>
                        </div>
                      ))}
                      <div>
                        <span className="text-slate-500">Issue Date: </span>
                        <span className="font-mono text-slate-900 tabular-nums">{formatDateShort(cred.issueDate)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Expiry Date: </span>
                        <span className="font-mono text-slate-900 tabular-nums">{formatDateShort(cred.expiryDate)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Premises Match: </span>
                        <span className="font-medium text-slate-900">
                          {cred.checks.premisesMatched ? 'Matched' : 'MISMATCH'} ({activeResult.restaurant.premisesRef})
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Claims Minimised: </span>
                        <span className="font-mono text-slate-900 tabular-nums">
                          {cred.hiddenClaimCount} hidden for {activeResult.purpose}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* LEVEL 3: Full Technical Auditor Cryptographic Matrix */}
                  {displayLevel === 'AUDITOR' && (
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-[11px]">
                        {[
                          { label: 'Issuer Trust', ok: cred.checks.issuerTrusted },
                          { label: 'Ed25519 Sig', ok: cred.checks.signatureValid },
                          { label: 'SHA-256 Hash', ok: cred.checks.integrityValid },
                          { label: 'Premises Bind', ok: cred.checks.premisesMatched },
                          { label: 'Not Expired', ok: cred.checks.notExpired },
                          { label: 'Not Revoked', ok: cred.checks.notRevoked },
                          { label: 'Status Live', ok: cred.checks.statusServiceReachable },
                        ].map((chk) => (
                          <div
                            key={chk.label}
                            className={`flex items-center gap-1 font-medium ${
                              chk.ok ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {chk.ok ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span className="truncate">{chk.label}</span>
                          </div>
                        ))}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded-md p-2.5">
                        Audit Receipt: {activeResult.requestId} · Format: JSON-LD/Ed25519 Credential · Trust Source:{' '}
                        {cred.trustSource} · Checked: {activeResult.verifiedAt}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">{activeResult.disclaimer}</p>
          </div>
        )}
      </div>
    </AppShell>
  );
}

interface MenuWithBatches extends AllergenMenuItem {
  linkedBatches: Array<{
    batchId: string;
    productName: string;
    supplierName: string;
    foodCategory: string;
    productionDate: string;
    expiryDate: string;
    batchStatus: string;
    eventCount: number;
    simulatedAnomalyCount: number;
    activeRecallCode: string | null;
  }>;
}

export function PublicTrustProfilePage() {
  const { trustId = 'BFS-001' } = useParams();
  const [profile, setProfile] = useState<{
    restaurant: RestaurantVerificationResponse['restaurant'];
    latestAiSelfAssessment: { createdAt: string; result: { risk_category?: string; risk_index?: number; deterministic_summary?: string } } | null;
    consumerFeedbackCount: number;
    disclaimer: string;
  } | null>(null);
  const [verification, setVerification] = useState<RestaurantVerificationResponse | null>(null);
  const [allergenData, setAllergenData] = useState<{ menuItems: MenuWithBatches[]; disclaimer: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedAllergens, setSelectedAllergens] = useState<string[]>([]);
  const [category, setCategory] = useState('Suspected Spoiled Food / Temperature');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [description, setDescription] = useState('');
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setProfile(null);
    setVerification(null);
    setAllergenData(null);
    setError(null);
    setSubmittedMsg(null);
    Promise.all([
      apiFetch<NonNullable<typeof profile>>(`/api/public/restaurants/${encodeURIComponent(trustId)}`),
      apiFetch<RestaurantVerificationResponse>(`/api/verify/${encodeURIComponent(trustId)}`, {
        method: 'POST',
        body: { purpose: 'CONSUMER_DINING_CHECK' },
      }),
      apiFetch<{ menuItems: MenuWithBatches[]; disclaimer: string }>(
        `/api/public/allergens/${encodeURIComponent(trustId)}`
      ),
    ])
      .then(([p, v, a]) => {
        if (cancelled) return;
        setProfile(p);
        setVerification(v);
        setAllergenData(a);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load public trust profile.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [trustId]);

  const toggleAllergenFilter = (al: string) => {
    setSelectedAllergens((prev) => (prev.includes(al) ? prev.filter((x) => x !== al) : [...prev, al]));
  };

  const handleSmartComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedMsg(null);
    setError(null);
    try {
      const res = await apiFetch<{
        complaint: { id: string; aiUrgency: string; aiRoutingCategory: string };
        notice: string;
      }>('/api/public/smart-complaint', {
        method: 'POST',
        body: {
          restaurantId: trustId,
          category,
          description,
          batchId: selectedBatchId || undefined,
          credentialId: verification?.credentials[0]?.credentialId,
        },
      });
      setDescription('');
      setSubmittedMsg(
        `Report ${res.complaint.id} triaged as ${res.complaint.aiUrgency} (${res.complaint.aiRoutingCategory}). ${res.notice}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit food safety report.');
    }
  };

  const commonAllergens = ['Dairy / Milk', 'Tree Nuts', 'Peanuts', 'Gluten', 'Sesame'];
  const linkedBatchesMap = new Map<string, string>();
  for (const item of allergenData?.menuItems ?? []) {
    for (const batch of item.linkedBatches ?? []) {
      if (!linkedBatchesMap.has(batch.batchId)) {
        linkedBatchesMap.set(batch.batchId, batch.productName);
      }
    }
  }
  const linkedBatches = Array.from(linkedBatchesMap.entries());

  return (
    <AppShell
      title={profile ? `${profile.restaurant.name} — Public Trust & Allergen Profile` : 'Public Trust Profile'}
      breadcrumb={`Public Trust / ${trustId}`}
      actions={
        <Link
          to={`/verify/${trustId}`}
          className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap"
        >
          Open 3-Level Trust Passport
        </Link>
      }
    >
      {loading && (
        <div className="mb-4 bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
          Loading verified trust profile and allergen menu...
        </div>
      )}
      {error && <div className="mb-4 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}

      {profile && verification && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-mono text-teal-800">
                Public Trust ID: {profile.restaurant.trustId} · {profile.restaurant.city}, {profile.restaurant.state}
              </div>
              <h2 className="mt-1 text-2xl font-bold text-[#0B1F3A]">{profile.restaurant.name}</h2>
              <p className="text-sm text-slate-600 mt-0.5">{profile.restaurant.address}</p>
            </div>
            <OutcomeText outcome={verification.overallOutcome} />
          </div>

          {/* Allergen-Aware Dining Assistant + Dish-to-Source Traceability */}
          {allergenData && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Utensils className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-base font-semibold text-[#0B1F3A]">
                      Allergen-Aware Dining &amp; Dish-to-Source Traceability
                    </h3>
                    <div className="mt-0.5">
                      <EvidenceClassText classification="D_RESTAURANT_SUBMITTED" />
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-500 mr-1">Flag my allergies:</span>
                  {commonAllergens.map((al) => (
                    <button
                      key={al}
                      type="button"
                      onClick={() => toggleAllergenFilter(al)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                        selectedAllergens.includes(al)
                          ? 'bg-red-700 text-white border-red-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {al}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                {allergenData.menuItems.map((dish) => {
                  const matchedAllergens = selectedAllergens.filter((sel) =>
                    dish.allergens.some((a) => a.toLowerCase().includes(sel.split(' ')[0].toLowerCase())) ||
                    dish.crossContactWarnings.some((w) => w.toLowerCase().includes(sel.split(' ')[0].toLowerCase()))
                  );
                  return (
                    <div
                      key={dish.id}
                      className={`p-4 rounded-lg border space-y-2.5 ${
                        matchedAllergens.length > 0
                          ? 'border-red-300 bg-red-50/40'
                          : 'border-slate-200 bg-slate-50/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-[#0B1F3A]">{dish.dishName}</div>
                          <div className="text-xs text-slate-500">
                            {dish.category} · Updated {formatDateShort(dish.lastUpdatedAt)}
                          </div>
                        </div>
                        {matchedAllergens.length > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700 whitespace-nowrap">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Allergen Warning
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-slate-700">
                        <strong>Ingredients:</strong> {dish.ingredients.join(', ')}
                      </div>
                      <div className="text-xs text-slate-800">
                        <strong>Declared Allergens:</strong>{' '}
                        <span className="font-semibold text-amber-900">
                          {dish.allergens.length > 0 ? dish.allergens.join(', ') : 'None declared'}
                        </span>
                      </div>
                      {dish.crossContactWarnings.length > 0 && (
                        <div className="text-xs text-slate-600">
                          <strong>Cross-Contact Note:</strong> {dish.crossContactWarnings.join(' ')}
                        </div>
                      )}

                      {/* Dish-to-Source Batch Provenance */}
                      {dish.linkedBatches.length > 0 && (
                        <div className="pt-2 border-t border-slate-200 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                            <Package className="w-3.5 h-3.5" />
                            <span>Dish-to-Source Batch Provenance</span>
                          </div>
                          {dish.linkedBatches.map((b) => (
                            <div key={b.batchId} className="text-xs text-slate-700 space-y-0.5">
                              <div>
                                <span className="font-mono font-semibold text-[#0B1F3A]">{b.batchId}</span> ·{' '}
                                {b.productName} from <strong>{b.supplierName}</strong>
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Exp: {formatDateShort(b.expiryDate)} · Status: {b.batchStatus} · {b.eventCount} hash-chained
                                event(s)
                                {b.simulatedAnomalyCount > 0 && (
                                  <span className="text-red-700 font-semibold">
                                    {' '}
                                    · {b.simulatedAnomalyCount} simulated chiller alert(s)
                                  </span>
                                )}
                                {b.activeRecallCode && (
                                  <span className="text-red-700 font-semibold"> · Recall {b.activeRecallCode}</span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <p className="text-[11px] text-slate-500">{allergenData.disclaimer}</p>
            </div>
          )}

          {/* Clear separation between Issuer-Verified Credentials vs Self-Reported/AI & Smart Complaint */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-700" />
                <div>
                  <h3 className="text-base font-semibold text-[#0B1F3A]">
                    1. Cryptographically Verified Credentials (Local Verification)
                  </h3>
                  <EvidenceClassText classification="A_CRYPTO_VERIFIED_CREDENTIAL" />
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {verification.credentials.map((c) => (
                  <div key={c.credentialId} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {formatCredentialType(c.credentialType)}
                      </div>
                      <div className="text-xs text-slate-500">
                        {c.issuerName} · Expires {formatDateShort(c.expiryDate)}
                      </div>
                    </div>
                    <OutcomeText outcome={c.outcome} />
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                <h3 className="text-base font-semibold text-[#0B1F3A]">
                  2. Self-Reported &amp; AI Advisory Data
                </h3>
                <EvidenceClassText classification="F_AI_INFERENCE" compact />
                {profile.latestAiSelfAssessment ? (
                  <div className="text-xs text-slate-700 space-y-1.5">
                    <div>
                      Latest Self-Assessment Tier:{' '}
                      <strong>{profile.latestAiSelfAssessment.result.risk_category}</strong> (Index:{' '}
                      {profile.latestAiSelfAssessment.result.risk_index}/100)
                    </div>
                    <p className="text-slate-600">
                      {profile.latestAiSelfAssessment.result.deterministic_summary}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    No self-reported AI hygiene assessment published yet.
                  </p>
                )}
                <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                  {profile.disclaimer}
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0B1F3A]">
                  <MessageSquare className="w-4 h-4 text-teal-700" />
                  <span>Smart Food Incident Reporting</span>
                </div>
                <p className="text-xs text-slate-500">
                  Links your report to this verified premises and optional ingredient batch for structured AI triage.
                  Complements FSSAI Food Safety Connect.
                </p>
                {submittedMsg && (
                  <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    {submittedMsg}
                  </div>
                )}
                <form onSubmit={handleSmartComplaint} className="space-y-3">
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                  >
                    <option value="Suspected Spoiled Food / Temperature">Suspected Spoiled Food / Temperature</option>
                    <option value="Incorrect Allergen Information">Incorrect Allergen Information</option>
                    <option value="Foreign Object">Foreign Object</option>
                    <option value="Poor Hygiene / Suspicious Handling">Poor Hygiene / Suspicious Handling</option>
                    <option value="QR Poster / Credential Mismatch">QR Poster / Credential Mismatch</option>
                  </select>
                  <select
                    value={selectedBatchId}
                    onChange={(e) => setSelectedBatchId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                  >
                    <option value="">Optional: Link to Food Batch</option>
                    {linkedBatches.map(([batchId, productName]) => (
                      <option key={batchId} value={batchId}>
                        {batchId} ({productName})
                      </option>
                    ))}
                  </select>
                  <textarea
                    rows={3}
                    required
                    minLength={10}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Share factual observations (do not include Aadhaar/PAN or personal IDs)..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52]"
                  >
                    Submit Structured Incident Report
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
