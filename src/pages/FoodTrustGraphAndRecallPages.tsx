import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  GitBranch,
  Network,
  Play,
  RefreshCw,
  ShieldAlert,
  Siren,
} from 'lucide-react';
import type { FoodRecallRecord, TrustGraphEdge, TrustGraphNode } from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { EvidenceClassText, OutcomeText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';

interface GraphResponse {
  nodes: TrustGraphNode[];
  edges: TrustGraphEdge[];
  summary: {
    suppliers: number;
    batches: number;
    restaurants: number;
    credentials: number;
    issuers: number;
    sensors: number;
    recalls: number;
  };
}

interface SimulatorResult {
  success: boolean;
  isSimulated: true;
  recallCode: string;
  incidentCredentialId: string;
  restaurantTrustId: string;
  steps: Array<{
    step: number;
    stage: string;
    status: string;
    detail: string;
    refId: string;
  }>;
}

const NODE_COLORS: Record<TrustGraphNode['type'], { fill: string; stroke: string; text: string; badge: string }> = {
  ISSUER: { fill: '#EFF6FF', stroke: '#1D4ED8', text: '#1E3A8A', badge: 'Issuer' },
  CREDENTIAL: { fill: '#F0FDFA', stroke: '#0F766E', text: '#115E59', badge: 'Credential' },
  RESTAURANT: { fill: '#0B1F3A', stroke: '#0B1F3A', text: '#FFFFFF', badge: 'Restaurant' },
  SUPPLIER: { fill: '#F8FAFC', stroke: '#475569', text: '#0F172A', badge: 'Supplier' },
  BATCH: { fill: '#FFFBEB', stroke: '#B45309', text: '#78350F', badge: 'Batch' },
  SENSOR: { fill: '#F5F3FF', stroke: '#6D28D9', text: '#4C1D95', badge: 'Sensor' },
  RECALL: { fill: '#FEF2F2', stroke: '#B91C1C', text: '#991B1B', badge: 'Recall' },
  INSPECTION: { fill: '#ECFEFF', stroke: '#0E7490', text: '#164E63', badge: 'Inspection' },
};

function computeGraphLayout(nodes: TrustGraphNode[]) {
  const positions = new Map<string, { x: number; y: number }>();

  const byType = (t: TrustGraphNode['type']) => nodes.filter((n) => n.type === t);

  const issuers = byType('ISSUER');
  const credentials = byType('CREDENTIAL');
  const restaurants = byType('RESTAURANT');
  const suppliers = byType('SUPPLIER');
  const batches = byType('BATCH');
  const sensors = byType('SENSOR');
  const recalls = byType('RECALL');

  const placeColumn = (list: TrustGraphNode[], x: number, yStart: number, yEnd: number) => {
    if (list.length === 0) return;
    const step = list.length === 1 ? 0 : (yEnd - yStart) / (list.length - 1);
    list.forEach((node, idx) => {
      const y = list.length === 1 ? (yStart + yEnd) / 2 : yStart + idx * step;
      positions.set(node.id, { x, y });
    });
  };

  // Structured left-to-right provenance layers with clean breathing room
  placeColumn(issuers, 105, 58, 250);
  placeColumn(suppliers, 105, 360, 565);

  placeColumn(credentials, 345, 45, 290);
  placeColumn(batches, 345, 365, 565);

  placeColumn(restaurants, 610, 120, 490);

  placeColumn(recalls, 895, 70, 270);
  placeColumn(sensors, 895, 360, 565);

  return positions;
}

export function FoodTrustGraphPage() {
  const { user } = useAuth();
  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<'ALL' | TrustGraphNode['type']>('ALL');
  const [criticalOnly, setCriticalOnly] = useState(false);

  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<SimulatorResult | null>(null);
  const [simError, setSimError] = useState<string | null>(null);

  const loadGraph = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<GraphResponse>('/api/graph');
      setGraph(data);
      if (!selectedNodeId && data.nodes.length > 0) {
        const defaultNode = data.nodes.find((n) => n.type === 'RESTAURANT') || data.nodes[0];
        setSelectedNodeId(defaultNode.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load FoodTrust Graph.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGraph();
  }, []);

  const canSimulate = Boolean(
    user && ['ADMIN', 'INSPECTOR', 'ISSUER', 'RESTAURANT', 'SUPPLIER'].includes(user.role)
  );

  const runIncidentSimulator = async () => {
    setSimLoading(true);
    setSimError(null);
    try {
      const res = await apiFetch<SimulatorResult>('/api/incident-simulator/run', {
        method: 'POST',
      });
      setSimResult(res);
      await loadGraph();
      setSelectedNodeId(res.recallCode);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Unable to execute incident simulator.');
    } finally {
      setSimLoading(false);
    }
  };

  const positions = useMemo(() => (graph ? computeGraphLayout(graph.nodes) : new Map()), [graph]);

  // Compute connected 1-hop & 2-hop neighborhood for selected node
  const neighborhood = useMemo(() => {
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    if (!graph || !selectedNodeId) return { nodeIds, edgeIds };

    nodeIds.add(selectedNodeId);
    for (const e of graph.edges) {
      if (e.source === selectedNodeId || e.target === selectedNodeId) {
        edgeIds.add(e.id);
        nodeIds.add(e.source);
        nodeIds.add(e.target);
      }
    }
    // 2nd hop for end-to-end provenance trace
    const hop1 = Array.from(nodeIds);
    for (const e of graph.edges) {
      if (hop1.includes(e.source) || hop1.includes(e.target)) {
        edgeIds.add(e.id);
        nodeIds.add(e.source);
        nodeIds.add(e.target);
      }
    }
    return { nodeIds, edgeIds };
  }, [graph, selectedNodeId]);

  const selectedNode = useMemo(
    () => graph?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graph, selectedNodeId]
  );

  const selectedEdges = useMemo(
    () =>
      graph && selectedNodeId
        ? graph.edges.filter((e) => e.source === selectedNodeId || e.target === selectedNodeId)
        : [],
    [graph, selectedNodeId]
  );

  const visibleNodes = useMemo(() => {
    if (!graph) return [];
    return graph.nodes.filter((n) => {
      if (typeFilter !== 'ALL' && n.type !== typeFilter) return false;
      if (criticalOnly && n.status !== 'CRITICAL' && n.status !== 'WARNING') return false;
      return true;
    });
  }, [graph, typeFilter, criticalOnly]);

  const visibleNodeIdSet = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(() => {
    if (!graph) return [];
    return graph.edges.filter((e) => {
      if (!visibleNodeIdSet.has(e.source) || !visibleNodeIdSet.has(e.target)) return false;
      if (criticalOnly && !e.critical) return false;
      return true;
    });
  }, [graph, visibleNodeIdSet, criticalOnly]);

  return (
    <AppShell
      title="FoodTrust Graph"
      breadcrumb="Trust Intelligence / Live Provenance & Entity Network"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadGraph}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <Link
            to="/supply-chain/recalls"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52]"
          >
            <Siren className="w-3.5 h-3.5" />
            <span>Recall Engine</span>
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        {/* End-to-End Food Trust Incident Simulator Banner */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-800">
              <Network className="w-4 h-4" />
              <span>End-to-End Food Trust Incident Simulator (Simulated Cascade)</span>
            </div>
            <p className="text-xs text-slate-600 max-w-3xl leading-relaxed">
              Simulate full-ecosystem propagation in one click: triggers a Chiller 1 failure (11.4°C) on
              BATCH-2026-DAIRY-01, appends a SHA-256 batch alert, escalates a restaurant corrective task, traces
              affected restaurants into a Recall notice, signs an Ed25519 Incident Outcome Credential, and updates
              the live Consumer Trust Passport.
            </p>
          </div>
          <div className="shrink-0">
            {canSimulate ? (
              <button
                type="button"
                onClick={runIncidentSimulator}
                disabled={simLoading}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{simLoading ? 'Running 6-Step Cascade...' : 'Run End-to-End Incident Simulator'}</span>
              </button>
            ) : (
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B1F3A] border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <span>Sign in (Admin / Inspector / Restaurant) to Run Simulator</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        </section>

        {simError && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{simError}</div>
        )}

        {simResult && (
          <section className="bg-white border border-teal-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <div className="text-xs font-semibold text-teal-800">
                  SIMULATED 6-Step Food Trust Cascade Complete · {simResult.recallCode}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  All records persisted live across Digital Twin, Batch Ledger, Recall Engine, Credentials, and Consumer Passport.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  to={`/verify/${simResult.restaurantTrustId}`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52]"
                >
                  <span>Verify Live Passport ({simResult.restaurantTrustId})</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
                <Link
                  to="/restaurant/digital-twin"
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 border border-teal-300 rounded-md hover:bg-teal-50"
                >
                  <span>View Digital Twin</span>
                </Link>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {simResult.steps.map((s) => (
                <div key={s.step} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0B1F3A]">
                      {s.step}. {s.stage}
                    </span>
                    <span className="font-mono text-[10px] font-semibold text-teal-800">{s.status}</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{s.detail}</p>
                  <div className="font-mono text-[11px] text-slate-500">Ref: {s.refId}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* KPI Summary Strip */}
        {graph && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {[
              { label: 'Issuers', value: graph.summary.issuers },
              { label: 'Credentials', value: graph.summary.credentials },
              { label: 'Restaurants', value: graph.summary.restaurants },
              { label: 'Suppliers', value: graph.summary.suppliers },
              { label: 'Batches', value: graph.summary.batches },
              { label: 'Sensors (Sim)', value: graph.summary.sensors },
              { label: 'Recalls', value: graph.summary.recalls },
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-lg px-4 py-3">
                <div className="text-[11px] font-medium text-slate-500">{k.label}</div>
                <div className="text-xl font-bold text-[#0B1F3A] tabular-nums mt-0.5">{k.value}</div>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
        )}

        {/* Main Interactive Graph + Provenance Inspector */}
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', 'ISSUER', 'CREDENTIAL', 'RESTAURANT', 'SUPPLIER', 'BATCH', 'SENSOR', 'RECALL'] as const).map(
                  (t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTypeFilter(t)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors ${
                        typeFilter === t
                          ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {t === 'ALL' ? 'All Entities' : t}
                    </button>
                  )
                )}
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={criticalOnly}
                  onChange={(e) => setCriticalOnly(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Alerts / Critical Only</span>
              </label>
            </div>

            {loading ? (
              <div className="p-12 text-center text-xs text-slate-500">Building live FoodTrust Graph...</div>
            ) : (
              <div className="overflow-x-auto bg-slate-50/40">
                <svg
                  viewBox="0 0 1040 620"
                  className="w-full min-w-[780px] h-auto select-none"
                  role="img"
                  aria-label="Interactive FoodTrust Graph connecting issuers, credentials, restaurants, suppliers, food batches, sensors, and recalls"
                >
                  <defs>
                    <marker id="arrow-normal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 1 L 10 5 L 0 9 z" fill="#94A3B8" />
                    </marker>
                    <marker id="arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F766E" />
                    </marker>
                    <marker id="arrow-critical" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 1 L 10 5 L 0 9 z" fill="#DC2626" />
                    </marker>
                  </defs>

                  {/* Subtle Column Headers */}
                  <text x="105" y="22" textAnchor="middle" fill="#64748B" fontSize="10" fontWeight="600">
                    ISSUERS &amp; SUPPLIERS
                  </text>
                  <text x="345" y="22" textAnchor="middle" fill="#64748B" fontSize="10" fontWeight="600">
                    CREDENTIALS &amp; BATCHES
                  </text>
                  <text x="610" y="22" textAnchor="middle" fill="#64748B" fontSize="10" fontWeight="600">
                    RESTAURANTS (PREMISES)
                  </text>
                  <text x="895" y="22" textAnchor="middle" fill="#64748B" fontSize="10" fontWeight="600">
                    RECALLS &amp; SENSORS (SIM)
                  </text>

                  {/* Edges */}
                  {visibleEdges.map((edge) => {
                    const from = positions.get(edge.source);
                    const to = positions.get(edge.target);
                    if (!from || !to) return null;
                    const isHighlighted = selectedNodeId ? neighborhood.edgeIds.has(edge.id) : false;
                    const dimmed = Boolean(selectedNodeId && !isHighlighted);
                    const midX = (from.x + to.x) / 2;
                    const d = `M ${from.x} ${from.y} C ${midX} ${from.y}, ${midX} ${to.y}, ${to.x} ${to.y}`;
                    const stroke = edge.critical
                      ? '#DC2626'
                      : isHighlighted
                        ? '#0F766E'
                        : '#CBD5E1';

                    return (
                      <path
                        key={edge.id}
                        d={d}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={isHighlighted ? 2.2 : edge.critical ? 1.8 : 1.2}
                        strokeDasharray={edge.critical ? '5 3' : undefined}
                        opacity={dimmed ? 0.2 : 0.9}
                        markerEnd={
                          edge.critical
                            ? 'url(#arrow-critical)'
                            : isHighlighted
                              ? 'url(#arrow-active)'
                              : 'url(#arrow-normal)'
                        }
                      />
                    );
                  })}

                  {/* Nodes */}
                  {visibleNodes.map((node) => {
                    const pos = positions.get(node.id);
                    if (!pos) return null;
                    const style = NODE_COLORS[node.type];
                    const isSelected = selectedNodeId === node.id;
                    const isConnected = selectedNodeId ? neighborhood.nodeIds.has(node.id) : true;
                    const borderStroke =
                      node.status === 'CRITICAL'
                        ? '#DC2626'
                        : node.status === 'WARNING'
                          ? '#D97706'
                          : style.stroke;

                    const w = 166;
                    const h = 44;

                    return (
                      <g
                        key={node.id}
                        transform={`translate(${pos.x - w / 2}, ${pos.y - h / 2})`}
                        onClick={() => setSelectedNodeId(node.id)}
                        className="cursor-pointer"
                        opacity={isConnected ? 1 : 0.3}
                      >
                        <rect
                          width={w}
                          height={h}
                          rx={8}
                          fill={style.fill}
                          stroke={isSelected ? '#0F766E' : borderStroke}
                          strokeWidth={isSelected ? 3 : node.status === 'CRITICAL' ? 2 : 1.2}
                        />
                        <text
                          x={10}
                          y={17}
                          fill={style.text}
                          fontSize="10.5"
                          fontWeight="600"
                        >
                          {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                        </text>
                        <text
                          x={10}
                          y={33}
                          fill={node.type === 'RESTAURANT' ? '#CBD5E1' : '#64748B'}
                          fontSize="9"
                        >
                          {node.sublabel.length > 25 ? `${node.sublabel.slice(0, 24)}…` : node.sublabel}
                        </text>
                        {node.status === 'CRITICAL' && (
                          <circle cx={w - 10} cy={10} r={4} fill="#DC2626" />
                        )}
                        {node.status === 'WARNING' && (
                          <circle cx={w - 10} cy={10} r={4} fill="#D97706" />
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}

            <div className="px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>Click any node to highlight 2-hop upstream &amp; downstream provenance paths.</span>
              <span>Red dashed edges indicate active recall, revoked credential, or simulated cold-chain breach.</span>
            </div>
          </div>

          {/* Provenance Inspector Panel */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-sm font-semibold text-[#0B1F3A]">Node Provenance Inspector</h2>
                <p className="text-xs text-slate-500">Evidence class, metadata &amp; linked graph edges</p>
              </div>
              <GitBranch className="w-4 h-4 text-teal-700" />
            </div>

            {!selectedNode ? (
              <p className="text-xs text-slate-500">Select an entity in the graph to inspect its trust lineage.</p>
            ) : (
              <div className="space-y-4">
                <div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {selectedNode.type} · {selectedNode.id}
                  </div>
                  <h3 className="text-base font-bold text-[#0B1F3A] mt-0.5">{selectedNode.label}</h3>
                  <div className="text-xs text-slate-600">{selectedNode.sublabel}</div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 border-y border-slate-100">
                  <OutcomeText
                    outcome={
                      selectedNode.status === 'CRITICAL'
                        ? 'CRITICAL'
                        : selectedNode.status === 'WARNING'
                          ? 'HIGH'
                          : 'VALID'
                    }
                  />
                  <EvidenceClassText classification={selectedNode.evidenceClass} compact />
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="font-semibold text-[#0B1F3A]">Recorded Attributes</div>
                  <dl className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-slate-50/70">
                    {Object.entries(selectedNode.metadata).map(([k, v]) => (
                      <div key={k} className="px-3 py-2 flex justify-between gap-3">
                        <dt className="text-slate-500 capitalize">{k.replace(/([A-Z])/g, ' $1')}</dt>
                        <dd className="font-mono text-slate-900 text-right break-all">{String(v ?? '—')}</dd>
                      </div>
                    ))}
                  </dl>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="font-semibold text-[#0B1F3A]">
                    Direct Graph Connections ({selectedEdges.length})
                  </div>
                  {selectedEdges.length === 0 ? (
                    <div className="text-slate-500">No direct connections.</div>
                  ) : (
                    <ul className="space-y-1.5">
                      {selectedEdges.map((edge) => {
                        const peerId = edge.source === selectedNode.id ? edge.target : edge.source;
                        const peer = graph?.nodes.find((n) => n.id === peerId);
                        const direction = edge.source === selectedNode.id ? '→' : '←';
                        return (
                          <li key={edge.id}>
                            <button
                              type="button"
                              onClick={() => setSelectedNodeId(peerId)}
                              className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                                edge.critical
                                  ? 'bg-red-50/60 border-red-200 hover:bg-red-50'
                                  : 'bg-white border-slate-200 hover:border-teal-400'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] font-semibold text-teal-800">
                                  {direction} {edge.relation}
                                </span>
                                <span className="font-mono text-[10px] text-slate-500">{peer?.type}</span>
                              </div>
                              <div className="font-medium text-slate-900 mt-0.5 truncate">
                                {peer?.label || peerId}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Contextual Deep Link */}
                {selectedNode.type === 'RESTAURANT' && selectedNode.metadata.trustId && (
                  <Link
                    to={`/verify/${String(selectedNode.metadata.trustId)}`}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800"
                  >
                    <span>Open Consumer Trust Passport</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                )}
                {selectedNode.type === 'RECALL' && (
                  <Link
                    to="/supply-chain/recalls"
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800"
                  >
                    <span>Manage Recall Notice</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </div>
            )}
          </aside>
        </div>
      </div>
    </AppShell>
  );
}

interface EarlyWarningCluster {
  key: string;
  entityType: string;
  batchId?: string;
  restaurantName: string;
  signals: string[];
  signalCount: number;
  status: string;
  disclaimer: string;
}

interface RecallsResponse {
  recalls: FoodRecallRecord[];
  earlyWarningClusters: EarlyWarningCluster[];
  batches: Array<{
    batchId: string;
    productName: string;
    supplierId: string;
    supplierName: string;
    receivingRestaurantId: string;
    receivingRestaurantName: string;
    foodCategory: string;
  }>;
}

export function SmartRecallPage() {
  const { user } = useAuth();
  const [data, setData] = useState<RecallsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Recall creation form
  const [rootBatchId, setRootBatchId] = useState('BATCH-2026-DAIRY-01');
  const [severity, setSeverity] = useState<FoodRecallRecord['severity']>('CLASS_II_MODERATE');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionInputs, setActionInputs] = useState<Record<string, { text: string; status: string }>>({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canInitiateRecall = Boolean(
    user && ['INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER'].includes(user.role)
  );
  const canLogAction = Boolean(
    user && ['RESTAURANT', 'INSPECTOR', 'ISSUER', 'ADMIN', 'SUPPLIER'].includes(user.role)
  );

  const loadRecalls = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<RecallsResponse>('/api/recalls');
      setData(res);
      if (res.batches.length > 0 && !res.batches.some((b) => b.batchId === rootBatchId)) {
        setRootBatchId(res.batches[0].batchId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load recall data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRecalls();
  }, []);

  const handleInitiateRecall = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ recall: FoodRecallRecord }>('/api/recalls', {
        method: 'POST',
        body: { rootBatchId, severity, reason },
      });
      setReason('');
      setNotice(
        `Recall ${res.recall.recallCode} initiated across ${res.recall.affectedBatchIds.length} batch(es) and ${res.recall.affectedRestaurantIds.length} restaurant(s). Immediate corrective tasks assigned.`
      );
      await loadRecalls();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initiate recall.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogCorrectiveAction = async (recall: FoodRecallRecord) => {
    const entry = actionInputs[recall.id] || { text: '', status: '' };
    if (entry.text.trim().length < 5) {
      setError('Enter at least 5 characters describing the corrective action.');
      return;
    }
    setActionBusyId(recall.id);
    setError(null);
    try {
      await apiFetch(`/api/recalls/${recall.id}/action`, {
        method: 'POST',
        body: {
          action: entry.text.trim(),
          status: entry.status || undefined,
        },
      });
      setActionInputs((prev) => ({ ...prev, [recall.id]: { text: '', status: '' } }));
      setNotice(`Corrective action logged for ${recall.recallCode}.`);
      await loadRecalls();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log corrective action.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDownloadEpcis = async (recall: FoodRecallRecord) => {
    try {
      const doc = await apiFetch<Record<string, unknown>>(`/api/recalls/${recall.id}/epcis`);
      const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${recall.recallCode}-GS1-EPCIS-2.0.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export EPCIS JSON.');
    }
  };

  return (
    <AppShell
      title="Intelligent Food Recall & Early-Warning Engine"
      breadcrumb="Supply Chain / One-to-Many Recalls & GS1 EPCIS Export"
      actions={
        <Link
          to="/intelligence/graph"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
        >
          <Network className="w-3.5 h-3.5" />
          <span>Open FoodTrust Graph</span>
        </Link>
      }
    >
      <div className="space-y-6">
        {notice && (
          <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
        )}

        {/* Early-Warning Pattern Detector */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-700" />
              <div>
                <h2 className="text-sm font-semibold text-[#0B1F3A]">
                  Early-Warning Pattern Detector (Human Review Queue)
                </h2>
                <p className="text-xs text-slate-500">
                  Correlates shared food batches across consumer reports (Class G) and simulated sensor anomalies (Class E).
                </p>
              </div>
            </div>
            <span className="text-[11px] font-medium text-amber-800">
              Never auto-declares an outbreak · Investigator review required
            </span>
          </div>

          {!data || data.earlyWarningClusters.length === 0 ? (
            <p className="text-xs text-slate-500">
              No multi-signal clusters currently exceed the 2-signal investigator review threshold.
            </p>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {data.earlyWarningClusters.map((cluster) => (
                <div
                  key={cluster.key}
                  className="p-4 rounded-lg bg-amber-50/50 border border-amber-200 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0B1F3A]">
                      {cluster.entityType}: <span className="font-mono">{cluster.key}</span>
                    </span>
                    <span className="font-mono font-semibold text-amber-900 tabular-nums">
                      {cluster.signalCount} signals
                    </span>
                  </div>
                  <div className="text-slate-700">Linked Premises: {cluster.restaurantName}</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                    {cluster.signals.map((sig, idx) => (
                      <li key={idx}>{sig}</li>
                    ))}
                  </ul>
                  <div className="text-[11px] text-amber-900 pt-1 border-t border-amber-200/70">
                    {cluster.disclaimer}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Left: Initiate One-to-Many Recall */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="pb-3 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-[#0B1F3A]">Initiate One-to-Many Batch Recall</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Traverses supplier batches &amp; allergen menu links to alert all affected restaurants simultaneously.
              </p>
            </div>

            {!canInitiateRecall ? (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-2">
                <p>
                  Initiating a formal food recall requires an <strong>INSPECTOR</strong>, <strong>ISSUER</strong>,{' '}
                  <strong>SUPPLIER</strong>, or <strong>ADMIN</strong> account.
                </p>
                <Link to="/portal" className="text-teal-800 font-semibold hover:underline inline-block">
                  Switch Account Role →
                </Link>
              </div>
            ) : (
              <form onSubmit={handleInitiateRecall} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Root Food Batch</label>
                  <select
                    value={rootBatchId}
                    onChange={(e) => setRootBatchId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {data?.batches.map((b) => (
                      <option key={b.batchId} value={b.batchId}>
                        {b.batchId} — {b.productName} ({b.supplierName})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Recall Classification</label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as FoodRecallRecord['severity'])}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="CLASS_I_HIGH">Class I — High Health Risk</option>
                    <option value="CLASS_II_MODERATE">Class II — Moderate / Cold-Chain Breach</option>
                    <option value="PRECAUTIONARY">Precautionary Hold / Investigation</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Factual Recall Reason &amp; Evidence
                  </label>
                  <textarea
                    rows={3}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g. Sustained chiller excursion >8°C detected during dairy transit; precautionary quarantine across all receiving kitchens."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || reason.trim().length < 10}
                  className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <Siren className="w-4 h-4" />
                  <span>{submitting ? 'Tracing Graph & Generating AI Brief...' : 'Broadcast One-to-Many Recall'}</span>
                </button>
              </form>
            )}
          </div>

          {/* Right: Active & Historical Recall Notices */}
          <div className="lg:col-span-8 space-y-4">
            {loading ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                Loading recall records...
              </div>
            ) : !data || data.recalls.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                No recall notices logged yet.
              </div>
            ) : (
              data.recalls.map((recall) => {
                const actionState = actionInputs[recall.id] || { text: '', status: '' };
                return (
                  <article
                    key={recall.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200">
                      <div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-[#0B1F3A]">{recall.recallCode}</span>
                          <span className="text-slate-400">·</span>
                          <span className="font-semibold text-red-700">{recall.severity.replace(/_/g, ' ')}</span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-slate-600">{recall.status}</span>
                        </div>
                        <h3 className="text-base font-bold text-[#0B1F3A] mt-1">
                          {recall.productName} — {recall.rootBatchId}
                        </h3>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Supplier: {recall.supplierName} · Initiated by {recall.initiatedBy}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDownloadEpcis(recall)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] border border-slate-300 rounded-md hover:bg-slate-50 shrink-0"
                      >
                        <Download className="w-3.5 h-3.5 text-teal-700" />
                        <span>GS1 EPCIS 2.0 JSON</span>
                      </button>
                    </div>

                    <p className="text-xs text-slate-800 leading-relaxed">{recall.reason}</p>

                    <div className="grid sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="font-semibold text-[#0B1F3A] mb-1">
                          Affected Batches ({recall.affectedBatchIds.length})
                        </div>
                        <div className="font-mono text-slate-700">{recall.affectedBatchIds.join(', ')}</div>
                      </div>
                      <div className="p-3 rounded-lg bg-red-50/50 border border-red-200">
                        <div className="font-semibold text-red-900 mb-1">
                          Notified Restaurants ({recall.affectedRestaurantNames.length})
                        </div>
                        <div className="text-red-900">{recall.affectedRestaurantNames.join(', ')}</div>
                      </div>
                    </div>

                    {recall.aiInvestigatorSummary && (
                      <div className="p-3.5 rounded-lg bg-teal-50/60 border border-teal-200 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-teal-900">AI Investigator Triage Brief</span>
                          <EvidenceClassText classification="F_AI_INFERENCE" compact />
                        </div>
                        <p className="text-xs text-slate-800 leading-relaxed">{recall.aiInvestigatorSummary}</p>
                      </div>
                    )}

                    {/* Corrective Actions Timeline */}
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-[#0B1F3A]">
                        Logged Corrective Actions ({recall.correctiveActions.length})
                      </div>
                      {recall.correctiveActions.length === 0 ? (
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                          <span>Awaiting restaurant stock quarantine confirmation.</span>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {recall.correctiveActions.map((ca) => (
                            <div key={ca.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                              <div className="text-slate-900">{ca.action}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {ca.loggedBy} · {new Date(ca.loggedAt).toLocaleString()}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {canLogAction && (
                      <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={actionState.text}
                          onChange={(e) =>
                            setActionInputs((prev) => ({
                              ...prev,
                              [recall.id]: { ...actionState, text: e.target.value },
                            }))
                          }
                          placeholder="Log stock quarantine, batch disposal, or verification follow-up..."
                          className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                        />
                        {user?.role !== 'RESTAURANT' && (
                          <select
                            value={actionState.status}
                            onChange={(e) =>
                              setActionInputs((prev) => ({
                                ...prev,
                                [recall.id]: { ...actionState, status: e.target.value },
                              }))
                            }
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                          >
                            <option value="">Keep Status ({recall.status})</option>
                            <option value="INVESTIGATING">Set Investigating</option>
                            <option value="CONTAINED">Set Contained</option>
                            <option value="CLOSED">Set Closed</option>
                          </select>
                        )}
                        <button
                          type="button"
                          disabled={actionBusyId === recall.id}
                          onClick={() => handleLogCorrectiveAction(recall)}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52] disabled:opacity-50 whitespace-nowrap"
                        >
                          {actionBusyId === recall.id ? 'Saving...' : 'Log Action'}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
