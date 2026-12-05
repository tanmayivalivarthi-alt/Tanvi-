import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Package,
  Plus,
  ShieldAlert,
  Thermometer,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  BatchEvent,
  BatchEventType,
  FoodBatch,
  Restaurant,
  SensorEvent,
  TemperatureThreshold,
} from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { formatDateShort, formatDateTime, OutcomeText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';

interface EnrichedBatch extends FoodBatch {
  events: BatchEvent[];
  sensorEvents: SensorEvent[];
}

export function FoodBatchManagementPage() {
  const { user } = useAuth();
  const [batches, setBatches] = useState<EnrichedBatch[]>([]);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>('BATCH-2026-DAIRY-01');
  const [chainDisclaimer, setChainDisclaimer] = useState('');
  const [chainCheck, setChainCheck] = useState<{
    batchId: string;
    intact: boolean;
    eventCount: number;
    note: string;
  } | null>(null);
  const [showNewBatch, setShowNewBatch] = useState(false);
  const [newBatchForm, setNewBatchForm] = useState({
    productName: '',
    foodCategory: 'DAIRY' as FoodBatch['foodCategory'],
    quantity: '20 kg',
    productionDate: new Date().toISOString().slice(0, 10),
    expiryDate: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
    receivingRestaurantId: 'BFS-001',
    storageConditions: 'Refrigerated 0°C to 4°C',
  });
  const [eventType, setEventType] = useState<BatchEventType>('STORED');
  const [eventLocation, setEventLocation] = useState('Sample Kitchen Walk-In Chiller #2');
  const [eventNotes, setEventNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadBatches = useCallback(async () => {
    try {
      const res = await apiFetch<{
        batches: EnrichedBatch[];
        restaurants: Restaurant[];
        chainDisclaimer: string;
      }>('/api/batches');
      setBatches(res.batches);
      setRestaurants(res.restaurants);
      setChainDisclaimer(res.chainDisclaimer);
      setSelectedBatchId((prev) =>
        res.batches.length > 0 && !res.batches.some((b) => b.batchId === prev)
          ? res.batches[0].batchId
          : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load food batches.');
    }
  }, []);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  const selectedBatch = batches.find((b) => b.batchId === selectedBatchId) ?? batches[0];

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ batch: FoodBatch }>('/api/batches', {
        method: 'POST',
        body: newBatchForm,
      });
      setFeedback(`Registered batch ${res.batch.batchId} with genesis SHA-256 event hash.`);
      setShowNewBatch(false);
      setNewBatchForm({ ...newBatchForm, productName: '' });
      setSelectedBatchId(res.batch.batchId);
      await loadBatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not register batch.');
    }
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBatch) return;
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/api/batches/${encodeURIComponent(selectedBatch.batchId)}/events`, {
        method: 'POST',
        body: { eventType, location: eventLocation, notes: eventNotes },
      });
      setEventNotes('');
      setFeedback(`Appended hash-chained ${eventType} event to ${selectedBatch.batchId}.`);
      setChainCheck(null);
      await loadBatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not append event.');
    }
  };

  const handleVerifyChain = async (simulateTamper = false) => {
    if (!selectedBatch) return;
    setError(null);
    try {
      const res = await apiFetch<{
        batchId: string;
        intact: boolean;
        eventCount: number;
        note: string;
      }>(
        `/api/batches/${encodeURIComponent(selectedBatch.batchId)}/verify-chain${
          simulateTamper ? '?simulateTamper=true' : ''
        }`
      );
      setChainCheck(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chain verification failed.');
    }
  };

  const canRegisterBatch = user && ['SUPPLIER', 'ADMIN', 'RESTAURANT'].includes(user.role);
  const canAddEvent = user && ['SUPPLIER', 'RESTAURANT', 'INSPECTOR', 'ADMIN'].includes(user.role);

  return (
    <AppShell
      title="Food Batch Traceability Ledger"
      breadcrumb="Supply Chain / Tamper-Evident Batch Tracking"
      actions={
        canRegisterBatch ? (
          <button
            type="button"
            onClick={() => setShowNewBatch(!showNewBatch)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showNewBatch ? 'Close Form' : 'Register Batch'}</span>
          </button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        {chainDisclaimer && (
          <div className="p-3.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-700">
            <strong>Architecture Note:</strong> {chainDisclaimer}
          </div>
        )}

        {error && <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
        {feedback && (
          <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
            {feedback}
          </div>
        )}

        {showNewBatch && (
          <form onSubmit={handleCreateBatch} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#0B1F3A]">Register New Food Batch</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Product Name</label>
                <input
                  type="text"
                  required
                  value={newBatchForm.productName}
                  onChange={(e) => setNewBatchForm({ ...newBatchForm, productName: e.target.value })}
                  placeholder="Fresh Curd Tubs"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Food Category</label>
                <select
                  value={newBatchForm.foodCategory}
                  onChange={(e) =>
                    setNewBatchForm({ ...newBatchForm, foodCategory: e.target.value as FoodBatch['foodCategory'] })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="DAIRY">Dairy (0°C to 4°C)</option>
                  <option value="POULTRY">Poultry (-2°C to 4°C)</option>
                  <option value="SEAFOOD">Seafood (-1°C to 2°C)</option>
                  <option value="FROZEN">Frozen (-24°C to -18°C)</option>
                  <option value="PRODUCE">Fresh Produce (4°C to 10°C)</option>
                  <option value="DRY_GOODS">Dry Goods (10°C to 25°C)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
                <input
                  type="text"
                  required
                  value={newBatchForm.quantity}
                  onChange={(e) => setNewBatchForm({ ...newBatchForm, quantity: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Receiving Restaurant</label>
                <select
                  value={newBatchForm.receivingRestaurantId}
                  onChange={(e) => setNewBatchForm({ ...newBatchForm, receivingRestaurantId: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  {restaurants.map((r) => (
                    <option key={r.id} value={r.trustId}>
                      {r.trustId} — {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Expiry Date</label>
                <input
                  type="date"
                  required
                  value={newBatchForm.expiryDate}
                  onChange={(e) => setNewBatchForm({ ...newBatchForm, expiryDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Storage Conditions</label>
                <input
                  type="text"
                  value={newBatchForm.storageConditions}
                  onChange={(e) => setNewBatchForm({ ...newBatchForm, storageConditions: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
              >
                Create Batch &amp; Genesis Event
              </button>
            </div>
          </form>
        )}

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Batch Selector List */}
          <div className="lg:col-span-4 space-y-3">
            {batches.map((b) => (
              <button
                key={b.batchId}
                type="button"
                onClick={() => {
                  setSelectedBatchId(b.batchId);
                  setChainCheck(null);
                }}
                className={`w-full text-left p-4 rounded-xl border transition-colors ${
                  selectedBatch?.batchId === b.batchId
                    ? 'bg-white border-teal-600 ring-1 ring-teal-600'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-mono text-xs font-semibold text-[#0B1F3A]">{b.batchId}</div>
                  <OutcomeText outcome={b.batchStatus} />
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-1">{b.productName}</div>
                <div className="text-xs text-slate-500 mt-1">
                  {b.foodCategory} · {b.quantity} · {b.receivingRestaurantName}
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
                  Safe Range: {b.minTempC}°C to {b.maxTempC}°C · Exp: {formatDateShort(b.expiryDate)}
                </div>
              </button>
            ))}
          </div>

          {/* Selected Batch Timeline & Hash Verification */}
          {selectedBatch && (
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <div className="text-xs font-mono text-teal-800">
                    {selectedBatch.batchId} · {selectedBatch.foodCategory} · Supplier: {selectedBatch.supplierName}
                  </div>
                  <h2 className="mt-1 text-lg font-bold text-[#0B1F3A]">{selectedBatch.productName}</h2>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Storage: {selectedBatch.storageConditions} · Allowed: {selectedBatch.minTempC}°C to{' '}
                    {selectedBatch.maxTempC}°C
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleVerifyChain(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52]"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Verify SHA-256 Chain</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleVerifyChain(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Test Tamper Detection</span>
                  </button>
                </div>
              </div>

              {chainCheck && (
                <div
                  className={`p-4 rounded-lg border text-xs flex items-start gap-2.5 ${
                    chainCheck.intact
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  {chainCheck.intact ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-semibold">
                      {chainCheck.intact
                        ? `SHA-256 Hash Chain Verified Intact (${chainCheck.eventCount} events)`
                        : `HASH MISMATCH DETECTED — Batch record tampering identified & Security Alert logged!`}
                    </div>
                    <div className="mt-0.5">{chainCheck.note}</div>
                  </div>
                </div>
              )}

              {/* Chronological Event Timeline */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#0B1F3A]">
                  Chronological Hash-Chained Event Timeline ({selectedBatch.events.length})
                </h3>
                {selectedBatch.events.map((ev, idx) => (
                  <div key={ev.id} className="p-4 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-slate-500">#{idx + 1}</span>
                        <OutcomeText outcome={ev.eventType} />
                        <span className="text-xs text-slate-500">· {ev.location}</span>
                      </div>
                      <span className="text-xs font-mono text-slate-500 tabular-nums">
                        {formatDateTime(ev.timestamp)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-800">{ev.notes}</p>
                    <div className="text-[11px] text-slate-500">
                      Actor: {ev.actorName} ({ev.actorRole})
                    </div>
                    <div className="pt-2 border-t border-slate-200/80 grid sm:grid-cols-2 gap-2 font-mono text-[10px] text-slate-500">
                      <div className="truncate" title={ev.previousHash}>
                        Prev Hash: {ev.previousHash}
                      </div>
                      <div className="truncate text-teal-800" title={ev.currentHash}>
                        Curr Hash: {ev.currentHash}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Append Event Form */}
              {canAddEvent && (
                <form onSubmit={handleAddEvent} className="pt-4 border-t border-slate-200 space-y-3">
                  <div className="text-xs font-semibold text-[#0B1F3A]">Append New Traceability Event</div>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <select
                      value={eventType}
                      onChange={(e) => setEventType(e.target.value as BatchEventType)}
                      className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                    >
                      <option value="DISPATCHED">DISPATCHED</option>
                      <option value="RECEIVED">RECEIVED</option>
                      <option value="STORED">STORED</option>
                      <option value="TEMPERATURE_ALERT">TEMPERATURE_ALERT</option>
                      <option value="USED">USED</option>
                      <option value="DISCARDED">DISCARDED</option>
                    </select>
                    <input
                      type="text"
                      value={eventLocation}
                      onChange={(e) => setEventLocation(e.target.value)}
                      placeholder="Location checkpoint"
                      className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                    <input
                      type="text"
                      value={eventNotes}
                      onChange={(e) => setEventNotes(e.target.value)}
                      placeholder="Operational notes..."
                      className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
                    >
                      Append &amp; Chain Event
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

export function ColdChainMonitoringPage() {
  const { user } = useAuth();
  const [sensorEvents, setSensorEvents] = useState<SensorEvent[]>([]);
  const [thresholds, setThresholds] = useState<TemperatureThreshold[]>([]);
  const [batches, setBatches] = useState<FoodBatch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState('BATCH-2026-DAIRY-01');
  const [simTemp, setSimTemp] = useState('8.9');
  const [notice, setNotice] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSensors = useCallback(async () => {
    try {
      const res = await apiFetch<{
        sensorEvents: SensorEvent[];
        thresholds: TemperatureThreshold[];
        batches: FoodBatch[];
        dataSourceNotice: string;
      }>('/api/sensors');
      setSensorEvents(res.sensorEvents);
      setThresholds(res.thresholds);
      setBatches(res.batches);
      setNotice(res.dataSourceNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sensor data.');
    }
  }, []);

  useEffect(() => {
    loadSensors();
  }, [loadSensors]);

  const handleSimulate = async (tempVal: number) => {
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ sensorEvent: SensorEvent; anomalyTriggered: boolean }>(
        '/api/sensors/simulate',
        {
          method: 'POST',
          body: { batchId: selectedBatchId, temperature: tempVal },
        }
      );
      setMessage(
        res.anomalyTriggered
          ? `SIMULATED ANOMALY RECORDED: ${res.sensorEvent.temperature}°C on ${selectedBatchId} exceeded safe range and appended a hash-chained TEMPERATURE_ALERT event.`
          : `SIMULATED NOMINAL READING: ${res.sensorEvent.temperature}°C logged for ${selectedBatchId}.`
      );
      await loadSensors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to simulate reading.');
    }
  };

  const batchReadings = sensorEvents.filter((s) => s.batchId === selectedBatchId);
  const activeBatch = batches.find((b) => b.batchId === selectedBatchId);
  const chartData = batchReadings.map((s) => ({
    time: new Date(s.recordedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    temperature: s.temperature,
    maxLimit: s.thresholdMax,
  }));

  const canSimulate = user && ['SUPPLIER', 'RESTAURANT', 'INSPECTOR', 'ADMIN'].includes(user.role);

  return (
    <AppShell title="IoT Cold-Chain Monitoring (SIMULATED)" breadcrumb="Supply Chain / Cold-Chain Telemetry">
      <div className="space-y-6">
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center gap-2">
          <Thermometer className="w-4 h-4 text-amber-700 shrink-0" />
          <span>{notice || 'ALL SENSOR READINGS ARE SIMULATED FOR TRACEABILITY AND THRESHOLD TESTING.'}</span>
        </div>

        {error && <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
        {message && (
          <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
            {message}
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Chart & Simulator */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0B1F3A]">
                  Temperature Profile — {selectedBatchId} (SIMULATED)
                </h2>
                <p className="text-xs text-slate-500">
                  {activeBatch
                    ? `${activeBatch.productName} · Allowed range: ${activeBatch.minTempC}°C to ${activeBatch.maxTempC}°C`
                    : 'Select a food batch'}
                </p>
              </div>
              <select
                value={selectedBatchId}
                onChange={(e) => setSelectedBatchId(e.target.value)}
                className="text-xs border border-slate-300 rounded-md px-3 py-1.5 bg-white font-mono"
              >
                {batches.map((b) => (
                  <option key={b.batchId} value={b.batchId}>
                    {b.batchId} ({b.foodCategory})
                  </option>
                ))}
              </select>
            </div>

            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit="°C" />
                  <Tooltip />
                  {activeBatch && (
                    <ReferenceLine
                      y={activeBatch.maxTempC}
                      stroke="#DC2626"
                      strokeDasharray="4 4"
                      label={{ value: `Max ${activeBatch.maxTempC}°C`, fill: '#DC2626', fontSize: 11 }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="temperature"
                    stroke="#0F766E"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#0B1F3A' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {canSimulate && (
              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-medium text-slate-700">Inject Simulated Reading (°C):</span>
                  <input
                    type="number"
                    step="0.1"
                    value={simTemp}
                    onChange={(e) => setSimTemp(e.target.value)}
                    className="w-24 px-2.5 py-1.5 font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleSimulate(Number(simTemp))}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52]"
                  >
                    Log Simulated Temp
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSimulate(2.5)}
                    className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100"
                  >
                    Simulate Nominal (2.5°C)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSimulate(9.4)}
                    className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
                  >
                    Simulate Breach (9.4°C)
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Thresholds Reference */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-[#0B1F3A]">Category Temperature Thresholds</h3>
            <div className="divide-y divide-slate-100 text-xs">
              {thresholds.map((t) => (
                <div key={t.foodCategory} className="py-2.5">
                  <div className="flex items-center justify-between font-medium text-slate-900">
                    <span>{t.label}</span>
                    <span className="font-mono text-teal-800 tabular-nums">
                      {t.minTempC}°C to {t.maxTempC}°C
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{t.guidance}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* All Sensor Events Table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Recent Sensor Events (All Labelled SIMULATED)</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 px-6 font-medium">Sensor ID</th>
                  <th className="py-3 px-4 font-medium">Batch</th>
                  <th className="py-3 px-4 font-medium text-right">Reading</th>
                  <th className="py-3 px-4 font-medium">Allowed Range</th>
                  <th className="py-3 px-4 font-medium">Source &amp; Health</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-6 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...sensorEvents].reverse().map((s) => (
                  <tr key={s.id} className={s.isAnomaly ? 'bg-red-50/40' : 'hover:bg-slate-50'}>
                    <td className="py-3 px-6 font-mono font-semibold text-slate-900">{s.sensorId}</td>
                    <td className="py-3 px-4 font-mono text-slate-700">{s.batchId}</td>
                    <td className="py-3 px-4 font-mono text-right font-bold tabular-nums">
                      <span className={s.isAnomaly ? 'text-red-700' : 'text-slate-900'}>
                        {s.temperature}°{s.unit}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500 tabular-nums">
                      {s.thresholdMin}°C to {s.thresholdMax}°C
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      <span className="font-semibold text-amber-800">{s.dataSource}</span> · {s.sensorHealth}
                    </td>
                    <td className="py-3 px-4">
                      <OutcomeText outcome={s.isAnomaly ? 'TEMPERATURE_ALERT' : 'NOMINAL'} />
                    </td>
                    <td className="py-3 px-6 text-right font-mono text-slate-500 tabular-nums">
                      {formatDateTime(s.recordedAt)}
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
