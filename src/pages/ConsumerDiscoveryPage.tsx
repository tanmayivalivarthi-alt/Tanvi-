import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  MapPin,
  Search,
  ShieldCheck,
  Utensils,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { apiFetch } from '../lib/api';

interface DiscoveryRestaurant {
  id: string;
  trustId: string;
  name: string;
  category: string;
  address: string;
  city: string;
  state: string;
  premisesRef: string;
  licenceVerified: boolean;
  hygieneRating: string | null;
  trainingCurrent: boolean;
  activeCredentialCount: number;
  totalCredentialCount: number;
  lastInspectionDate: string | null;
  inspectionFreshnessDays: number | null;
  allergenDisclosuresCount: number;
  activeRecallNoticesCount: number;
}

export function ConsumerDiscoveryPage() {
  const [restaurants, setRestaurants] = useState<DiscoveryRestaurant[]>([]);
  const [availableCities, setAvailableCities] = useState<string[]>(['Chennai', 'Bengaluru']);
  const [disclaimer, setDisclaimer] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [onlyValid, setOnlyValid] = useState(false);
  const [onlyWithAllergens, setOnlyWithAllergens] = useState(false);

  const loadDiscovery = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (city.trim()) params.set('city', city.trim());
      if (onlyValid) params.set('onlyValid', 'true');
      if (onlyWithAllergens) params.set('onlyWithAllergens', 'true');
      const data = await apiFetch<{ restaurants: DiscoveryRestaurant[]; disclaimer: string }>(
        `/api/discovery?${params.toString()}`
      );
      setRestaurants(data.restaurants);
      setDisclaimer(data.disclaimer);
      setAvailableCities((prev) => {
        const merged = new Set([...prev, ...data.restaurants.map((r) => r.city).filter(Boolean)]);
        return Array.from(merged).sort();
      });
    } catch (err) {
      setRestaurants([]);
      setError(err instanceof Error ? err.message : 'Failed to load verified outlet disclosures.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDiscovery();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlyValid, onlyWithAllergens, city]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    loadDiscovery();
  };

  return (
    <AppShell
      title="Verified Restaurant Discovery"
      breadcrumb="Consumer Portal / Verified Discovery"
      actions={
        <Link
          to="/verify"
          className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap"
        >
          Open QR Scanner
        </Link>
      }
    >
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              Discover Outlets by Verifiable Evidence (Zero Invented Rankings)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Filter enrolled food businesses by active verifiable credentials, published hygiene ratings, inspection
              freshness, and allergen disclosure availability. Outlets are listed alphabetically—never ranked by
              unverified complaints or arbitrary safety scores.
            </p>
          </div>

          <form onSubmit={handleSearch} className="grid sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by restaurant name, Trust ID (BFS-001), or category..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-3">
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="">All Cities</option>
                {availableCities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4 flex items-center gap-2">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132F52] whitespace-nowrap"
              >
                Apply Filter
              </button>
              <button
                type="button"
                onClick={() => setOnlyValid((v) => !v)}
                className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  onlyValid
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                Verified Licence Only
              </button>
              <button
                type="button"
                onClick={() => setOnlyWithAllergens((v) => !v)}
                className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  onlyWithAllergens
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                Allergen Menu
              </button>
            </div>
          </form>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
        )}

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
            Loading verified outlet disclosures...
          </div>
        ) : restaurants.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">No restaurants match your current filters.</p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCity('');
                setOnlyValid(false);
                setOnlyWithAllergens(false);
              }}
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Reset All Filters
            </button>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-6">
            {restaurants.map((r) => (
              <div key={r.id} className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-teal-800">
                        {r.trustId} · {r.category}
                      </div>
                      <h3 className="text-lg font-bold text-[#0B1F3A] mt-0.5">{r.name}</h3>
                      <div className="flex items-center gap-1 text-xs text-slate-600 mt-0.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>
                          {r.address}, {r.city}, {r.state}
                        </span>
                      </div>
                    </div>
                    <div className="text-right text-xs tabular-nums">
                      <div className="font-semibold text-slate-900">
                        {r.activeCredentialCount}/{r.totalCredentialCount} active
                      </div>
                      <div className="text-slate-500">Local VCs</div>
                    </div>
                  </div>

                  {/* Separate Explainable Trust Indicators (Zero Pill Clutter) */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-3 border-t border-slate-100 text-xs">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          r.licenceVerified ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      />
                      <span className="text-slate-600">Licence:</span>
                      <span className="font-semibold text-slate-900">
                        {r.licenceVerified ? 'Verified' : 'Check Status'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Award className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="text-slate-600">Hygiene:</span>
                      <span className="font-semibold text-slate-900">{r.hygieneRating || 'Unpublished'}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck
                        className={`w-3.5 h-3.5 shrink-0 ${
                          r.trainingCurrent ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      />
                      <span className="text-slate-600">Training:</span>
                      <span className="font-semibold text-slate-900">
                        {r.trainingCurrent ? 'Current' : 'Not Active'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Utensils className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="text-slate-600">Allergens:</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {r.allergenDisclosuresCount} dish(es)
                      </span>
                    </div>
                  </div>

                  <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      Inspection Freshness:{' '}
                      <strong className="text-slate-700 tabular-nums">
                        {r.inspectionFreshnessDays !== null ? `${r.inspectionFreshnessDays} days ago` : 'N/A'}
                      </strong>
                    </span>
                    {r.activeRecallNoticesCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {r.activeRecallNoticesCount} Active Recall Check
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100">
                  <Link
                    to={`/verify/${r.trustId}`}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] rounded-md hover:bg-[#132F52] whitespace-nowrap"
                  >
                    Open Trust Passport
                  </Link>
                  <Link
                    to={`/trust/${r.trustId}`}
                    className="px-3.5 py-2 text-xs font-medium text-teal-800 border border-teal-200 rounded-md hover:bg-teal-50 whitespace-nowrap"
                  >
                    Allergens &amp; Dish Provenance
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {disclaimer && <p className="text-xs text-slate-500">{disclaimer}</p>}
      </div>
    </AppShell>
  );
}
