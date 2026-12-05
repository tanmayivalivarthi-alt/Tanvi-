import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Download,
  FileCheck2,
  GraduationCap,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  Upload,
  Utensils,
} from 'lucide-react';
import type {
  AllergenMenuItem,
  EvidenceClassification,
  EvidenceLockerItem,
  KitchenZoneTwin,
  Restaurant,
  StaffTask,
  TrainingModuleProgress,
} from '../../shared/types';
import { AppShell } from '../components/AppShell';
import { EvidenceClassText, OutcomeText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';

interface PredictiveSignal {
  id: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  signal: string;
  evidence: string;
  evidenceClass: EvidenceClassification;
  preventiveAction: string;
}

interface OperationsResponse {
  restaurant: Restaurant | null;
  tasks: StaffTask[];
  predictiveSignals: PredictiveSignal[];
  trainingProgress: TrainingModuleProgress[];
  evidenceLockerCount: number;
}

const QUIZ_QUESTIONS = [
  {
    id: 'q1',
    prompt: 'Under FSSAI Schedule 4 Part V, what is the safe chilled storage temperature range for dairy & raw poultry?',
    options: ['0°C to 4°C', '8°C to 12°C', '15°C to 20°C'],
    correctIdx: 0,
  },
  {
    id: 'q2',
    prompt: 'Which temperature band is the bacterial Danger Zone where cooked foods must not be held?',
    options: ['-18°C to -5°C', '5°C to 60°C', '65°C to 85°C'],
    correctIdx: 1,
  },
  {
    id: 'q3',
    prompt: 'How should raw meats and ready-to-eat foods be stored inside a kitchen refrigerator?',
    options: [
      'Mixed on the middle shelf for faster access',
      'Ready-to-eat foods on upper shelves, covered raw items below',
      'Uncovered near the door for airflow',
    ],
    correctIdx: 1,
  },
  {
    id: 'q4',
    prompt: 'If a customer declares a severe peanut allergy, what must kitchen staff do?',
    options: [
      'Rely solely on an AI summary without checking prep surfaces',
      'Verify ingredients directly and confirm cross-contact controls with the chef',
      'Serve the dish without mentioning shared utensils',
    ],
    correctIdx: 1,
  },
];

export function RestaurantOperationsPage() {
  const { user } = useAuth();
  const defaultRestId = user?.restaurantId || 'REST-001';
  const [restaurantId, setRestaurantId] = useState(defaultRestId);
  const [activeTab, setActiveTab] = useState<'OPS' | 'ALLERGENS' | 'TRAINING' | 'PACK'>('OPS');

  const [ops, setOps] = useState<OperationsResponse | null>(null);
  const [menuItems, setMenuItems] = useState<AllergenMenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // FBO checklist preset generator
  const [fboProfile, setFboProfile] = useState<StaffTask['fboProfileType']>('RESTAURANT');
  const [genBusy, setGenBusy] = useState(false);

  // Manual task creation
  const [taskTitle, setTaskTitle] = useState('');
  const [taskRole, setTaskRole] = useState<StaffTask['assignedRole']>('Kitchen Manager');
  const [taskAssignee, setTaskAssignee] = useState('Ramesh Nair');
  const [taskPriority, setTaskPriority] = useState<StaffTask['priority']>('HIGH');
  const [taskCategory, setTaskCategory] = useState<StaffTask['category']>('SANITATION');

  // Allergen menu form
  const [dishName, setDishName] = useState('');
  const [dishCategory, setDishCategory] = useState('Main Course');
  const [ingredientsText, setIngredientsText] = useState('');
  const [allergensText, setAllergensText] = useState('');
  const [crossContactText, setCrossContactText] = useState('');
  const [linkedBatchIdsText, setLinkedBatchIdsText] = useState('BATCH-2026-DAIRY-01');

  // Training quiz state
  const [traineeName, setTraineeName] = useState(user?.fullName || 'Kitchen Staff');
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizSubmitting, setQuizSubmitting] = useState(false);

  const loadAll = async (targetId: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<OperationsResponse>(`/api/operations/${targetId}`);
      setOps(data);
      const trustId = data.restaurant?.trustId || 'BFS-001';
      const menuRes = await apiFetch<{ menuItems: AllergenMenuItem[] }>(`/api/public/allergens/${trustId}`);
      setMenuItems(menuRes.menuItems || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load operations workspace.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll(restaurantId);
  }, [restaurantId]);

  const handleGenerateFboChecklist = async () => {
    setGenBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ tasks: StaffTask[]; fboProfileType: string }>(
        '/api/operations/generate-fbo-checklist',
        {
          method: 'POST',
          body: { restaurantId, fboProfileType: fboProfile },
        }
      );
      setNotice(`Added ${res.tasks.length} personalised ${res.fboProfileType.replace(/_/g, ' ')} compliance tasks.`);
      await loadAll(restaurantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate FBO tasks.');
    } finally {
      setGenBusy(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/api/operations/tasks', {
        method: 'POST',
        body: {
          restaurantId,
          title: taskTitle,
          assignedRole: taskRole,
          assignedToName: taskAssignee,
          priority: taskPriority,
          category: taskCategory,
          fboProfileType: fboProfile,
        },
      });
      setTaskTitle('');
      setNotice('Task created and assigned.');
      await loadAll(restaurantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create task.');
    }
  };

  const handleUpdateTaskStatus = async (taskId: string, status: StaffTask['status']) => {
    setError(null);
    try {
      await apiFetch(`/api/operations/tasks/${taskId}`, {
        method: 'PATCH',
        body: { status },
      });
      await loadAll(restaurantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update task status.');
    }
  };

  const handleAddAllergenDish = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/api/restaurant/allergens', {
        method: 'POST',
        body: {
          restaurantId,
          dishName,
          category: dishCategory,
          ingredients: ingredientsText,
          allergens: allergensText,
          crossContactWarnings: crossContactText,
          linkedBatchIds: linkedBatchIdsText,
        },
      });
      setDishName('');
      setIngredientsText('');
      setAllergensText('');
      setCrossContactText('');
      setNotice('Allergen disclosure published to the public Consumer Trust Profile (Evidence Class D).');
      await loadAll(restaurantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save allergen menu item.');
    }
  };

  const handleSubmitQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuizSubmitting(true);
    setError(null);
    setNotice(null);
    const correctCount = QUIZ_QUESTIONS.reduce(
      (acc, q) => acc + (quizAnswers[q.id] === q.correctIdx ? 1 : 0),
      0
    );
    const scorePct = Math.round((correctCount / QUIZ_QUESTIONS.length) * 100);
    try {
      const res = await apiFetch<{ entry: TrainingModuleProgress; notice: string }>(
        '/api/operations/training-quiz',
        {
          method: 'POST',
          body: {
            restaurantId,
            moduleId: 'MOD-SCH4-CORE',
            moduleTitle: 'Schedule 4 Cold-Chain, Cross-Contamination & Allergens',
            targetRole: 'Food Handler',
            traineeName,
            scorePct,
          },
        }
      );
      setNotice(`Quiz recorded (${res.entry.scorePct}% — ${res.entry.passed ? 'PASSED' : 'RETRY RECOMMENDED'}). ${res.notice}`);
      await loadAll(restaurantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit quiz.');
    } finally {
      setQuizSubmitting(false);
    }
  };

  const handleDownloadReadinessPack = async () => {
    setError(null);
    try {
      const pack = await apiFetch<Record<string, unknown>>(
        `/api/operations/${restaurantId}/readiness-pack`
      );
      const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Inspection-Readiness-Pack-${ops?.restaurant?.trustId || restaurantId}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Inspection Readiness Pack downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export readiness pack.');
    }
  };

  return (
    <AppShell
      title="Daily Kitchen Operations & Predictive Compliance"
      breadcrumb="Restaurant Holder / Operations, Allergens, Training & Readiness"
      actions={
        <div className="flex items-center gap-2">
          {user?.role !== 'RESTAURANT' && (
            <select
              value={restaurantId}
              onChange={(e) => setRestaurantId(e.target.value)}
              className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white"
              aria-label="Select restaurant"
            >
              <option value="REST-001">Sample Kitchen (BFS-001)</option>
              <option value="REST-002">Annam Spice House (BFS-002)</option>
              <option value="REST-003">Coastal Curry Bistro (BFS-003)</option>
            </select>
          )}
          <Link
            to="/restaurant/digital-twin"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Kitchen Digital Twin</span>
          </Link>
        </div>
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

        {/* Hairline Sub-Navigation Tabs */}
        <div className="border-b border-slate-200 flex flex-wrap gap-6">
          {[
            { id: 'OPS', label: 'Predictive Signals & Staff Tasks', icon: ClipboardCheck },
            { id: 'ALLERGENS', label: 'Allergen Menu Disclosures', icon: Utensils },
            { id: 'TRAINING', label: 'Food Handler Training Academy', icon: GraduationCap },
            { id: 'PACK', label: 'Inspection Readiness Pack', icon: Download },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`pb-3 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                  active
                    ? 'border-teal-700 text-[#0B1F3A]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {loading && !ops ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
            Loading kitchen compliance workspace...
          </div>
        ) : null}

        {/* TAB 1: PREDICTIVE SIGNALS & STAFF TASKS */}
        {activeTab === 'OPS' && ops && (
          <div className="space-y-6">
            {/* Predictive Compliance Risk Signals */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h2 className="text-sm font-semibold text-[#0B1F3A]">
                    Predictive Compliance Signals — {ops.restaurant?.name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Deterministic early warnings from overdue tasks, simulated sensor anomalies, expiring credentials, and Schedule 4 logs.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-600 tabular-nums">
                  {ops.predictiveSignals.length} active signal(s)
                </span>
              </div>

              {ops.predictiveSignals.length === 0 ? (
                <div className="text-xs text-emerald-700 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>No predictive compliance gaps currently detected for this premises.</span>
                </div>
              ) : (
                <div className="grid md:grid-cols-2 gap-4">
                  {ops.predictiveSignals.map((sig) => (
                    <div
                      key={sig.id}
                      className={`p-4 rounded-lg border text-xs space-y-2 ${
                        sig.severity === 'CRITICAL'
                          ? 'bg-red-50/50 border-red-200'
                          : sig.severity === 'HIGH'
                            ? 'bg-amber-50/50 border-amber-200'
                            : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-[#0B1F3A]">{sig.signal}</span>
                        <OutcomeText outcome={sig.severity} />
                      </div>
                      <p className="text-slate-700">{sig.evidence}</p>
                      <div className="text-teal-900 font-medium">Preventive Action: {sig.preventiveAction}</div>
                      <div className="pt-1 border-t border-slate-200/70">
                        <EvidenceClassText classification={sig.evidenceClass} compact />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Personalised FBO Checklist Generator + Manual Task Creator */}
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-4 space-y-5">
                {(user?.role === 'RESTAURANT' || user?.role === 'ADMIN') && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#0B1F3A]">Personalised FBO Compliance Presets</h3>
                    <p className="text-xs text-slate-600">
                      Generate tailored FSSAI Schedule 4 operational tasks by Food Business Operator profile.
                    </p>
                    <select
                      value={fboProfile}
                      onChange={(e) => setFboProfile(e.target.value as StaffTask['fboProfileType'])}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="RESTAURANT">Full-Service Restaurant (Part V)</option>
                      <option value="BAKERY">Bakery &amp; Confectionery (Part II)</option>
                      <option value="CLOUD_KITCHEN">Cloud Kitchen / Delivery FBO</option>
                      <option value="DAIRY">Milk &amp; Dairy Unit (Part III)</option>
                      <option value="STREET_FOOD">Street Food / Petty FBO (Part I)</option>
                      <option value="CATERING">Bulk Event Catering (Part V)</option>
                    </select>
                    <button
                      type="button"
                      disabled={genBusy}
                      onClick={handleGenerateFboChecklist}
                      className="w-full py-2 px-3 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
                    >
                      {genBusy ? 'Generating Tasks...' : 'Generate Tailored FBO Tasks'}
                    </button>
                  </div>
                )}

                {user?.role !== 'ISSUER' && (
                  <form onSubmit={handleCreateTask} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#0B1F3A]">Assign Staff Task</h3>
                    <input
                      type="text"
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      placeholder="e.g. Sanitise prep counters & log pH strip check"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      required
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={taskRole}
                        onChange={(e) => setTaskRole(e.target.value as StaffTask['assignedRole'])}
                        className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="Kitchen Manager">Kitchen Manager</option>
                        <option value="Cleaning Staff">Cleaning Staff</option>
                        <option value="Store Manager">Store Manager</option>
                        <option value="Food Safety Supervisor">Food Safety Supervisor</option>
                      </select>
                      <input
                        type="text"
                        value={taskAssignee}
                        onChange={(e) => setTaskAssignee(e.target.value)}
                        placeholder="Staff name"
                        className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={taskCategory}
                        onChange={(e) => setTaskCategory(e.target.value as StaffTask['category'])}
                        className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="TEMPERATURE">Temperature</option>
                        <option value="SANITATION">Sanitation</option>
                        <option value="STOCK_EXPIRY">Stock / Expiry</option>
                        <option value="PEST_CONTROL">Pest Control</option>
                        <option value="TRAINING">Training</option>
                        <option value="CORRECTIVE_ACTION">Corrective Action</option>
                      </select>
                      <select
                        value={taskPriority}
                        onChange={(e) => setTaskPriority(e.target.value as StaffTask['priority'])}
                        className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="IMMEDIATE">Immediate</option>
                        <option value="HIGH">High</option>
                        <option value="MEDIUM">Medium</option>
                        <option value="LOW">Low</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] inline-flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Assign Task</span>
                    </button>
                  </form>
                )}
              </div>

              {/* Staff Task Responsibility Table */}
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[#0B1F3A]">
                      Staff Responsibility &amp; Escalation Board ({ops.tasks.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Tracks daily Schedule 4 duties, recall quarantine tasks, and supervisor escalations.
                    </p>
                  </div>
                </div>
                <div className="divide-y divide-slate-200">
                  {ops.tasks.map((task) => (
                    <div key={task.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500">
                          <span>{task.id}</span>
                          <span>·</span>
                          <span className="font-semibold text-teal-800">{task.category}</span>
                          <span>·</span>
                          <span>{task.scheduleRef}</span>
                          <span>·</span>
                          <span className={task.priority === 'IMMEDIATE' ? 'text-red-700 font-semibold' : ''}>
                            {task.priority}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-900">{task.title}</div>
                        <div className="text-[11px] text-slate-600">
                          Owner: <strong>{task.assignedToName}</strong> ({task.assignedRole})
                          {task.escalatedTo ? (
                            <span className="text-red-700 font-medium"> · Escalated to {task.escalatedTo}</span>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={task.status}
                          disabled={user?.role === 'ISSUER'}
                          onChange={(e) => handleUpdateTaskStatus(task.id, e.target.value as StaffTask['status'])}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-md border ${
                            task.status === 'COMPLETED'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : task.status === 'OVERDUE'
                                ? 'bg-red-50 border-red-300 text-red-800'
                                : 'bg-white border-slate-300 text-slate-800'
                          }`}
                        >
                          <option value="PENDING">Pending</option>
                          <option value="IN_PROGRESS">In Progress</option>
                          <option value="COMPLETED">Completed</option>
                          <option value="OVERDUE">Overdue / Escalate</option>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ALLERGEN MENU DISCLOSURES */}
        {activeTab === 'ALLERGENS' && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            {(user?.role === 'RESTAURANT' || user?.role === 'ADMIN') && (
              <form
                onSubmit={handleAddAllergenDish}
                className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5"
              >
                <div>
                  <h2 className="text-sm font-semibold text-[#0B1F3A]">Publish Menu Allergen &amp; Batch Link</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Published as Evidence Class D (Restaurant-Submitted) on your public Consumer Trust Profile.
                  </p>
                </div>
                <input
                  type="text"
                  value={dishName}
                  onChange={(e) => setDishName(e.target.value)}
                  placeholder="Dish name (e.g. Paneer Butter Masala)"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
                <input
                  type="text"
                  value={dishCategory}
                  onChange={(e) => setDishCategory(e.target.value)}
                  placeholder="Category (e.g. Main Course, Dessert)"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={ingredientsText}
                  onChange={(e) => setIngredientsText(e.target.value)}
                  placeholder="Ingredients (comma-separated)"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={allergensText}
                  onChange={(e) => setAllergensText(e.target.value)}
                  placeholder="Allergens (e.g. Milk/Dairy, Cashew/Tree Nuts, Gluten)"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={crossContactText}
                  onChange={(e) => setCrossContactText(e.target.value)}
                  placeholder="Cross-contact warnings (e.g. Shared fryer with sesame)"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={linkedBatchIdsText}
                  onChange={(e) => setLinkedBatchIdsText(e.target.value)}
                  placeholder="Linked Batch IDs (e.g. BATCH-2026-DAIRY-01)"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800"
                >
                  Publish Allergen Disclosure
                </button>
              </form>
            )}

            <div
              className={`${
                user?.role === 'RESTAURANT' || user?.role === 'ADMIN' ? 'lg:col-span-7' : 'lg:col-span-12'
              } bg-white border border-slate-200 rounded-xl p-5 space-y-4`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h2 className="text-sm font-semibold text-[#0B1F3A]">
                    Published Menu Items ({menuItems.length})
                  </h2>
                  <EvidenceClassText classification="D_RESTAURANT_SUBMITTED" compact />
                </div>
                <Link
                  to={`/trust/${ops?.restaurant?.trustId || 'BFS-001'}`}
                  className="text-xs font-semibold text-teal-800 hover:underline"
                >
                  Preview Public Allergen Assistant →
                </Link>
              </div>

              <div className="space-y-3">
                {menuItems.map((m) => (
                  <div key={m.id} className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0B1F3A]">{m.dishName}</span>
                      <span className="text-slate-500">{m.category}</span>
                    </div>
                    <div className="text-slate-700">
                      <strong>Allergens:</strong>{' '}
                      {m.allergens.length > 0 ? m.allergens.join(', ') : 'None declared'}
                    </div>
                    {m.crossContactWarnings.length > 0 && (
                      <div className="text-amber-900">
                        <strong>Cross-Contact:</strong> {m.crossContactWarnings.join('; ')}
                      </div>
                    )}
                    <div className="font-mono text-[11px] text-teal-800">
                      Linked Batches: {m.linkedBatchIds.join(', ') || 'None'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: FOOD HANDLER TRAINING ACADEMY */}
        {activeTab === 'TRAINING' && ops && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleSubmitQuiz}
              className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
            >
              <div className="pb-3 border-b border-slate-200">
                <h2 className="text-sm font-semibold text-[#0B1F3A]">
                  Interactive Food Handler Microlearning Assessment
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Pass mark: 80%. Logs internal training completion for readiness tracking.{' '}
                  <strong>Does not issue an official FSSAI FoSTaC certificate.</strong>
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Trainee Full Name</label>
                <input
                  type="text"
                  value={traineeName}
                  onChange={(e) => setTraineeName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  required
                />
              </div>

              <div className="space-y-4">
                {QUIZ_QUESTIONS.map((q, qIdx) => (
                  <div key={q.id} className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                    <div className="text-xs font-semibold text-[#0B1F3A]">
                      {qIdx + 1}. {q.prompt}
                    </div>
                    <div className="space-y-1.5">
                      {q.options.map((opt, optIdx) => (
                        <label
                          key={opt}
                          className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                        >
                          <input
                            type="radio"
                            name={q.id}
                            checked={quizAnswers[q.id] === optIdx}
                            onChange={() => setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                            required
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="submit"
                disabled={quizSubmitting || Object.keys(quizAnswers).length < QUIZ_QUESTIONS.length}
                className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
              >
                {quizSubmitting ? 'Grading & Saving...' : 'Submit Assessment'}
              </button>
            </form>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#0B1F3A]">
                Recorded Academy Completions ({ops.trainingProgress.length})
              </h3>
              <div className="space-y-2.5">
                {ops.trainingProgress.map((tp) => (
                  <div key={tp.id} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0B1F3A]">{tp.completedBy}</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          tp.passed ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {tp.scorePct}% · {tp.passed ? 'PASSED' : 'RETRY'}
                      </span>
                    </div>
                    <div className="text-slate-700">{tp.moduleTitle}</div>
                    <div className="text-[11px] text-slate-500">
                      {tp.targetRole} · {new Date(tp.completedAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: ONE-CLICK INSPECTION READINESS PACK */}
        {activeTab === 'PACK' && ops && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-3xl space-y-5">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-bold text-[#0B1F3A]">
                  One-Click Inspection Readiness Pack — {ops.restaurant?.name}
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Exports a single structured JSON dossier containing Ed25519 credential digests, daily Schedule 4
                  checklist completion, staff tasks, training completions, and Evidence Locker SHA-256 hashes.
                </p>
              </div>
              <FileCheck2 className="w-6 h-6 text-teal-700 shrink-0" />
            </div>

            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">Open / Total Tasks</div>
                <div className="text-xl font-bold text-[#0B1F3A] tabular-nums mt-0.5">
                  {ops.tasks.filter((t) => t.status !== 'COMPLETED').length} / {ops.tasks.length}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">Evidence Locker Items</div>
                <div className="text-xl font-bold text-[#0B1F3A] tabular-nums mt-0.5">
                  {ops.evidenceLockerCount}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">Academy Completions</div>
                <div className="text-xl font-bold text-[#0B1F3A] tabular-nums mt-0.5">
                  {ops.trainingProgress.length}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <strong>Regulatory Boundary:</strong> This readiness pack helps FBOs organise internal audit
              documentation ahead of visits. It is not an official FSSAI inspection clearance.
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleDownloadReadinessPack}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800"
              >
                <Download className="w-4 h-4" />
                <span>Download Inspection Readiness Pack (JSON)</span>
              </button>
              <Link
                to="/evidence-locker"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-[#0B1F3A] border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Archive className="w-4 h-4 text-teal-700" />
                <span>Manage Evidence Locker</span>
              </Link>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

export function KitchenDigitalTwinPage() {
  const { user } = useAuth();
  const [restaurantId, setRestaurantId] = useState(user?.restaurantId || 'REST-001');
  const [zones, setZones] = useState<KitchenZoneTwin[]>([]);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [disclaimer, setDisclaimer] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyZoneId, setBusyZoneId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canMutate = Boolean(user && ['RESTAURANT', 'INSPECTOR', 'ADMIN'].includes(user.role));

  const loadTwin = async (rid: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        restaurant: Restaurant | null;
        zones: KitchenZoneTwin[];
        simulationDisclaimer: string;
      }>(`/api/digital-twin/${rid}`);
      setRestaurant(res.restaurant);
      setZones(res.zones);
      setDisclaimer(res.simulationDisclaimer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Kitchen Digital Twin.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTwin(restaurantId);
  }, [restaurantId]);

  const handleSimulateFailure = async (zoneId: string) => {
    setBusyZoneId(zoneId);
    setError(null);
    setBanner(null);
    try {
      const res = await apiFetch<{
        zone: KitchenZoneTwin;
        impactedBatches: string[];
        simulationNote: string;
      }>(`/api/digital-twin/${zoneId}/simulate-failure`, { method: 'POST' });
      setBanner(
        `${res.zone.zoneName} simulated failure (${res.zone.temperatureC}°C). Impacted batches: ${
          res.impactedBatches.join(', ') || 'None'
        }. ${res.simulationNote}`
      );
      await loadTwin(restaurantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to simulate failure.');
    } finally {
      setBusyZoneId(null);
    }
  };

  const handleResetZone = async (zoneId: string) => {
    setBusyZoneId(zoneId);
    setError(null);
    setBanner(null);
    try {
      await apiFetch(`/api/digital-twin/${zoneId}/reset`, { method: 'POST' });
      setBanner('Kitchen zone restored to nominal simulated operating range.');
      await loadTwin(restaurantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset zone.');
    } finally {
      setBusyZoneId(null);
    }
  };

  return (
    <AppShell
      title="Smart Kitchen Digital Twin (Simulation)"
      breadcrumb="Restaurant Holder / 6-Zone Cold-Chain & Hygiene Telemetry Twin"
      actions={
        <div className="flex items-center gap-2">
          {user?.role !== 'RESTAURANT' && (
            <select
              value={restaurantId}
              onChange={(e) => setRestaurantId(e.target.value)}
              className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white"
            >
              <option value="REST-001">Sample Kitchen (BFS-001)</option>
              <option value="REST-002">Annam Spice House (BFS-002)</option>
              <option value="REST-003">Coastal Curry Bistro (BFS-003)</option>
            </select>
          )}
          <Link
            to="/restaurant/operations"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] border border-slate-300 rounded-md hover:bg-slate-50"
          >
            <ClipboardCheck className="w-3.5 h-3.5 text-teal-700" />
            <span>View Auto-Created Tasks</span>
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <strong>SIMULATION MODE · {restaurant?.name || 'Kitchen Premises'}:</strong>{' '}
            {disclaimer ||
              'Digital Kitchen Twin models equipment temperature breaches and batch impact tracing for operational readiness assessment. It is NOT a validated microbiological pathogen-growth model.'}
          </div>
        </div>

        {banner && (
          <div className="p-3.5 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900">
            {banner}
          </div>
        )}
        {error && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
        )}

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
            Loading 6-zone kitchen twin...
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {zones.map((zone) => {
              const critical = zone.status === 'CRITICAL';
              const warning = zone.status === 'WARNING';
              return (
                <div
                  key={zone.id}
                  className={`bg-white rounded-xl border p-5 flex flex-col justify-between space-y-4 ${
                    critical
                      ? 'border-red-400 ring-1 ring-red-200'
                      : warning
                        ? 'border-amber-300'
                        : 'border-slate-200'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {zone.zoneType.replace(/_/g, ' ')} · {zone.sensorId || 'MANUAL'}
                        </div>
                        <h3 className="text-base font-bold text-[#0B1F3A] mt-0.5">{zone.zoneName}</h3>
                      </div>
                      <OutcomeText
                        outcome={critical ? 'CRITICAL' : warning ? 'HIGH' : 'VALID'}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                      <div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                          <Thermometer className="w-3 h-3" />
                          <span>Simulated Temp</span>
                        </div>
                        <div
                          className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                            critical ? 'text-red-700' : 'text-[#0B1F3A]'
                          }`}
                        >
                          {zone.temperatureC !== null && zone.temperatureC !== undefined
                            ? `${zone.temperatureC}°C`
                            : 'Ambient'}
                        </div>
                        {zone.targetMinC !== undefined && zone.targetMaxC !== undefined && (
                          <div className="text-[10px] text-slate-500 font-mono">
                            Target: {zone.targetMinC}°C to {zone.targetMaxC}°C
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Door Open / Tasks</div>
                        <div className="text-sm font-semibold text-slate-900 tabular-nums mt-1">
                          {zone.doorOpenMinutes ?? 0} min · {zone.pendingTaskCount} open
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Staff: {zone.assignedStaff}
                        </div>
                      </div>
                    </div>

                    <div className="text-xs space-y-1">
                      <div className="text-slate-600">
                        <strong>Linked Batches:</strong>{' '}
                        <span className="font-mono">
                          {zone.linkedBatchIds.length > 0 ? zone.linkedBatchIds.join(', ') : 'None assigned'}
                        </span>
                      </div>
                      {zone.lastCalibratedAt && (
                        <div className="text-[11px] text-slate-500">
                          Last Calibrated: {zone.lastCalibratedAt}
                        </div>
                      )}
                      <EvidenceClassText classification="E_SENSOR_GENERATED" compact />
                    </div>
                  </div>

                  {canMutate && (
                    <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyZoneId === zone.id}
                        onClick={() => handleSimulateFailure(zone.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 disabled:opacity-50"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Simulate Failure</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyZoneId === zone.id}
                        onClick={() => handleResetZone(zone.id)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}

export function EvidenceLockerPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<EvidenceLockerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Upload form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<EvidenceLockerItem['documentCategory']>('CLEANING_RECORD');
  const [relatedEntityId, setRelatedEntityId] = useState('REST-001');
  const [retentionPolicy, setRetentionPolicy] = useState('3 years (Schedule 4 Compliance)');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Hash re-verification state per item
  const [verifyResults, setVerifyResults] = useState<
    Record<string, { matched: boolean; message: string; computedHash: string }>
  >({});

  const loadLocker = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: EvidenceLockerItem[] }>('/api/evidence-locker');
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Evidence Locker.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLocker();
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append('title', title);
      fd.append('documentCategory', category);
      fd.append('relatedEntityId', relatedEntityId);
      fd.append('retentionPolicy', retentionPolicy);
      fd.append('notes', notes);
      if (user?.restaurantId) {
        fd.append('restaurantId', user.restaurantId);
      }
      if (file) {
        fd.append('file', file);
      }
      const res = await apiFetch<{ item: EvidenceLockerItem }>('/api/evidence-locker', {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setTitle('');
      setNotes('');
      setFile(null);
      setNotice(`Sealed evidence ${res.item.id} with SHA-256 hash ${res.item.sha256Hash.slice(0, 16)}…`);
      await loadLocker();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload evidence.');
    } finally {
      setUploading(false);
    }
  };

  const handleVerifyHash = async (itemId: string, verifyFile: File | null) => {
    if (!verifyFile) return;
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', verifyFile);
      const res = await apiFetch<{ matched: boolean; message: string; computedHash: string }>(
        `/api/evidence-locker/${itemId}/verify-hash`,
        {
          method: 'POST',
          body: fd,
          isFormData: true,
        }
      );
      setVerifyResults((prev) => ({ ...prev, [itemId]: res }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hash verification failed.');
    }
  };

  return (
    <AppShell
      title="Tamper-Evident Evidence Locker"
      breadcrumb="Compliance Vault / SHA-256 Document Integrity & Audit Trail"
      actions={
        <button
          type="button"
          onClick={loadLocker}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Vault</span>
        </button>
      }
    >
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Upload Form */}
        <form
          onSubmit={handleUpload}
          className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="pb-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-[#0B1F3A]">Seal New Compliance Evidence</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Server computes a cryptographic SHA-256 digest on upload and appends an immutable audit log entry.
            </p>
          </div>

          {notice && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              {notice}
            </div>
          )}
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Evidence Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Chiller #1 Probe Calibration Certificate"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as EvidenceLockerItem['documentCategory'])}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="CLEANING_RECORD">Cleaning &amp; Sanitisation Record</option>
              <option value="CALIBRATION_REPORT">Thermometer Calibration Report</option>
              <option value="INSPECTION_RECORD">Inspection Record</option>
              <option value="TRAINING_EVIDENCE">Food Handler Training Evidence</option>
              <option value="SUPPLIER_DOCUMENT">Supplier Quality / COA Document</option>
              <option value="CORRECTIVE_ACTION_EVIDENCE">Corrective Action Photo / Evidence</option>
              <option value="OFFICIAL_CREDENTIAL">Official Credential Copy</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Linked Entity ID</label>
              <input
                type="text"
                value={relatedEntityId}
                onChange={(e) => setRelatedEntityId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Retention Policy</label>
              <input
                type="text"
                value={retentionPolicy}
                onChange={(e) => setRetentionPolicy(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Attach File (PDF / Image · optional; text note hashed if omitted)
            </label>
            <label className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-slate-300 rounded-lg cursor-pointer hover:border-teal-600 text-center">
              <Upload className="w-5 h-5 text-teal-700" />
              <span className="mt-1.5 text-xs font-medium text-slate-700">
                {file ? file.name : 'Choose PDF, PNG, JPEG, or WebP'}
              </span>
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Audit Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Factual context for inspector review..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={uploading || title.trim().length < 3}
            className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
          >
            {uploading ? 'Computing SHA-256 Digest...' : 'Seal Evidence with SHA-256'}
          </button>
        </form>

        {/* Evidence Vault Records */}
        <div className="lg:col-span-8 space-y-4">
          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              Loading tamper-evident vault...
            </div>
          ) : (
            items.map((item) => {
              const vres = verifyResults[item.id];
              return (
                <article key={item.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
                    <div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {item.id} · {item.documentCategory.replace(/_/g, ' ')} · Linked:{' '}
                        {item.relatedEntityId || item.restaurantId}
                      </div>
                      <h3 className="text-sm font-bold text-[#0B1F3A] mt-0.5">{item.title}</h3>
                    </div>
                    <EvidenceClassText classification={item.evidenceClass} compact />
                  </div>

                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono break-all space-y-1">
                    <div className="text-slate-500">
                      File: {item.fileName} ({(item.fileSizeBytes / 1024).toFixed(1)} KB) · Retention:{' '}
                      {item.retentionPolicy}
                    </div>
                    <div className="text-[#0B1F3A]">
                      <strong>SHA-256:</strong> {item.sha256Hash}
                    </div>
                  </div>

                  {item.notes && <p className="text-xs text-slate-700">{item.notes}</p>}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                    <span className="text-slate-500">
                      Uploaded by {item.uploadedBy} ({item.uploadedByRole}) ·{' '}
                      {new Date(item.uploadedAt).toLocaleString()}
                    </span>

                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
                      <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                      <span>Verify File Against SHA-256</span>
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => handleVerifyHash(item.id, e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>

                  {vres && (
                    <div
                      className={`p-3 rounded-lg border text-xs ${
                        vres.matched
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-red-50 border-red-200 text-red-900'
                      }`}
                    >
                      <div className="font-semibold">
                        {vres.matched ? 'SHA-256 MATCH CONFIRMED' : 'SHA-256 TAMPER / MISMATCH DETECTED'}
                      </div>
                      <div className="mt-0.5">{vres.message}</div>
                      <div className="font-mono text-[10px] mt-1 break-all">
                        Computed: {vres.computedHash}
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </AppShell>
  );
}
