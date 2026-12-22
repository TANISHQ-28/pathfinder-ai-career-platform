import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Target,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { CareerRoleRecord, UserSkillRecord } from '../types';

interface CareerExplorerSectionProps {
  onPrimaryRoleChanged: (title: string) => void;
  onStartAssessment: (topic: string, role: string) => void;
  onOpenDiagnosis: () => void;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();
}

function findBestSkillMatch(
  reqSkill: string,
  userSkills: UserSkillRecord[]
): UserSkillRecord | null {
  const target = normalize(reqSkill);
  const tokens = target.split(' ').filter((t) => t.length >= 2);
  for (const us of userSkills) {
    const key = normalize(us.skillName);
    if (key === target) return us;
  }
  for (const us of userSkills) {
    const key = normalize(us.skillName);
    if (key.includes(target) || target.includes(key)) return us;
    if (tokens.some((tok) => tok.length >= 3 && key.includes(tok))) return us;
  }
  return null;
}

export function CareerExplorerSection({
  onPrimaryRoleChanged,
  onStartAssessment,
  onOpenDiagnosis,
}: CareerExplorerSectionProps) {
  const [roles, setRoles] = useState<CareerRoleRecord[]>([]);
  const [skills, setSkills] = useState<UserSkillRecord[]>([]);
  const [primaryRole, setPrimaryRole] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [savingPrimary, setSavingPrimary] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Custom role creator state
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customCategory, setCustomCategory] = useState('Custom Track');
  const [customDesc, setCustomDesc] = useState('');
  const [creatingCustom, setCreatingCustom] = useState(false);

  const loadCatalog = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/careers');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to load career roles.');
      const roleList = (data.roles ?? []) as CareerRoleRecord[];
      setRoles(roleList);
      setSkills((data.skills ?? []) as UserSkillRecord[]);
      const activePrimaryRole = String(data.primaryCareerRole ?? data.primaryRole ?? '');
      setPrimaryRole(activePrimaryRole);
      if (roleList.length > 0 && !selectedSlug) {
        const matchPrimary = roleList.find(
          (r) => r.title.toLowerCase() === activePrimaryRole.toLowerCase()
        );
        setSelectedSlug((matchPrimary ?? roleList[0]).slug);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load career catalog.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, []);

  const categories = useMemo(() => {
    const unique = new Set<string>(['All']);
    for (const r of roles) unique.add(r.category);
    return Array.from(unique);
  }, [roles]);

  const enrichedRoles = useMemo(() => {
    return roles.map((role) => {
      const comparisons = role.essentialSkills.map((req) => {
        const matched = findBestSkillMatch(req.skill, skills);
        const currentPct = matched ? matched.verifiedScore ?? matched.selfReportedLevel : 0;
        const verified = matched ? matched.verifiedScore !== null : false;
        const gap = Math.max(0, req.requiredProficiency - currentPct);
        const severity: 'High' | 'Medium' | 'Low' =
          gap >= 35 ? 'High' : gap >= 15 ? 'Medium' : 'Low';
        return {
          ...req,
          matchedSkillName: matched?.skillName ?? null,
          currentPct,
          verified,
          gap,
          severity,
        };
      });

      const totalWeight = comparisons.reduce(
        (sum, c) => sum + (c.importance === 'Core' ? 1.5 : c.importance === 'Important' ? 1.1 : 0.7),
        0
      );
      const earnedWeight = comparisons.reduce((sum, c) => {
        const w = c.importance === 'Core' ? 1.5 : c.importance === 'Important' ? 1.1 : 0.7;
        const ratio = Math.min(1, c.currentPct / Math.max(1, c.requiredProficiency));
        return sum + w * ratio;
      }, 0);

      const compatibility = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;
      const matchingSkills = comparisons.filter((c) => c.currentPct >= c.requiredProficiency * 0.7);
      const missingSkills = comparisons
        .filter((c) => c.currentPct < c.requiredProficiency * 0.7)
        .sort((a, b) => b.gap - a.gap);

      return {
        ...role,
        comparisons,
        compatibility,
        matchingSkills,
        missingSkills,
      };
    });
  }, [roles, skills]);

  const filteredRoles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedRoles.filter((r) => {
      const catOk = categoryFilter === 'All' || r.category === categoryFilter;
      const qOk =
        !q ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.recommendedTech.some((t) => t.toLowerCase().includes(q)) ||
        r.essentialSkills.some((s) => s.skill.toLowerCase().includes(q));
      return catOk && qOk;
    });
  }, [enrichedRoles, query, categoryFilter]);

  const selectedRole =
    enrichedRoles.find((r) => r.slug === selectedSlug) ?? filteredRoles[0] ?? null;

  const handleSetPrimary = async (title: string) => {
    setSavingPrimary(true);
    setStatusMsg(null);
    setError(null);
    try {
      const res = await apiFetch('/api/careers/primary', {
        method: 'POST',
        body: JSON.stringify({ roleTitle: title, title }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not update primary target role.');
      setPrimaryRole(title);
      onPrimaryRoleChanged(title);
      setStatusMsg(`"${title}" is now set as your primary target career.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save primary target.');
    } finally {
      setSavingPrimary(false);
    }
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim()) return;
    setCreatingCustom(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch('/api/careers/custom', {
        method: 'POST',
        body: JSON.stringify({
          title: customTitle.trim(),
          category: customCategory.trim() || 'Custom Track',
          description: customDesc.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not create custom career role.');
      const created = data.role as CareerRoleRecord;
      setRoles((prev) => [...prev, created]);
      setSelectedSlug(created.slug);
      setShowCustomForm(false);
      setCustomTitle('');
      setCustomDesc('');
      setStatusMsg(`Created custom career profile for "${created.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create custom role.');
    } finally {
      setCreatingCustom(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-3 text-sm text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
        <span>Loading career role catalog...</span>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-mono text-blue-600">Career Discovery Explorer</p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Compare your skills against real technology career tracks
          </h1>
          <p className="text-sm text-slate-600">
            Compatibility scores are calculated live from your saved profile skills and verified
            assessment scores stored in PostgreSQL.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCustomForm((prev) => !prev)}
          className="px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs sm:text-sm font-medium text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0 self-start lg:self-end"
        >
          <Plus className="w-4 h-4" />
          Add Custom Role
        </button>
      </div>

      {statusMsg && (
        <div
          role="status"
          className="px-4 py-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs sm:text-sm text-emerald-800 flex items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {statusMsg}
          </span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            aria-label="Dismiss notification"
            className="text-emerald-700 hover:text-emerald-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-xs sm:text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {/* Custom Career Role Form */}
      {showCustomForm && (
        <form
          onSubmit={handleCreateCustomRole}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">Define a Custom Career Role</h2>
            <button
              type="button"
              onClick={() => setShowCustomForm(false)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="custom-role-title" className="block text-xs font-medium text-slate-700">
                Career Title
              </label>
              <input
                id="custom-role-title"
                type="text"
                required
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="e.g., Robotics Software Engineer"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="custom-role-cat" className="block text-xs font-medium text-slate-700">
                Category
              </label>
              <input
                id="custom-role-cat"
                type="text"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="e.g., Embedded & Robotics"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="custom-role-desc" className="block text-xs font-medium text-slate-700">
              Optional Focus / Description
            </label>
            <textarea
              id="custom-role-desc"
              rows={2}
              value={customDesc}
              onChange={(e) => setCustomDesc(e.target.value)}
              placeholder="Briefly describe the kind of work or industry focus..."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={creatingCustom || !customTitle.trim()}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-sm font-medium text-white inline-flex items-center gap-2"
          >
            {creatingCustom && <Loader2 className="w-4 h-4 animate-spin" />}
            Generate Requirements &amp; Save Role
          </button>
        </form>
      )}

      {/* Search + Category Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search roles, skills, or technologies..."
            aria-label="Search career roles"
            className="w-full pl-9 pr-4 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === cat
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split Grid: Searchable Cards + Detailed Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Role List */}
        <div className="lg:col-span-5 space-y-3">
          {filteredRoles.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              No career roles match your search. Try creating a custom role above.
            </div>
          ) : (
            filteredRoles.map((role) => {
              const active = selectedRole?.slug === role.slug;
              const isPrimary = primaryRole.toLowerCase() === role.title.toLowerCase();
              return (
                <button
                  key={role.slug}
                  type="button"
                  onClick={() => setSelectedSlug(role.slug)}
                  className={`w-full text-left p-5 rounded-xl border transition-colors space-y-2.5 ${
                    active
                      ? 'bg-blue-50/70 border-blue-300'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>{role.category}</span>
                        {role.isCustom && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-blue-600">Custom</span>
                          </>
                        )}
                        {isPrimary && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-emerald-700">Primary target</span>
                          </>
                        )}
                      </div>
                      <h2 className="text-base font-semibold text-slate-900 mt-0.5 truncate">
                        {role.title}
                      </h2>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-mono text-lg font-semibold text-blue-600 tabular-nums">
                        {role.compatibility}%
                      </span>
                      <div className="text-[11px] text-slate-500">fit score</div>
                    </div>
                  </div>

                  <div className="h-1.5 w-full bg-slate-200/80 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full origin-left transition-transform duration-300"
                      style={{ transform: `scaleX(${role.compatibility / 100})` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
                    <span>{role.matchingSkills.length} matching</span>
                    <span>{role.missingSkills.length} gaps to close</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Selected Role Detail & Skill Comparison Matrix */}
        <div className="lg:col-span-7">
          {!selectedRole ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2 text-sm text-slate-500">
              <Compass className="w-6 h-6 text-slate-400 mx-auto" />
              <p>Select a role to compare its skill requirements against your profile.</p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
              <div className="p-6 border-b border-slate-200 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <p className="text-xs font-mono text-slate-500">{selectedRole.category}</p>
                    <h2 className="text-2xl font-semibold text-slate-900">{selectedRole.title}</h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {selectedRole.description}
                    </p>
                  </div>
                  <div className="sm:text-right shrink-0">
                    <div className="font-mono text-3xl font-semibold text-blue-600 tabular-nums">
                      {selectedRole.compatibility}%
                    </div>
                    <div className="text-xs text-slate-500">Current compatibility</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="font-medium text-slate-800">Recommended stack:</span>
                  <span>{selectedRole.recommendedTech.join(' · ')}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={
                      savingPrimary ||
                      primaryRole.toLowerCase() === selectedRole.title.toLowerCase()
                    }
                    onClick={() => void handleSetPrimary(selectedRole.title)}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-emerald-600 disabled:opacity-90 text-xs sm:text-sm font-medium text-white inline-flex items-center gap-2 transition-colors"
                  >
                    {savingPrimary ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : primaryRole.toLowerCase() === selectedRole.title.toLowerCase() ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <Target className="w-4 h-4" />
                    )}
                    {primaryRole.toLowerCase() === selectedRole.title.toLowerCase()
                      ? 'Primary Target Active'
                      : 'Set as Primary Target'}
                  </button>

                  <button
                    type="button"
                    onClick={onOpenDiagnosis}
                    className="px-4 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-700 inline-flex items-center gap-1.5"
                  >
                    Open Full Diagnosis
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Essential Skill Gap Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-500">
                      <th className="py-3 px-5 font-medium">Skill</th>
                      <th className="py-3 px-4 font-medium">Current</th>
                      <th className="py-3 px-4 font-medium">Target</th>
                      <th className="py-3 px-4 font-medium">Severity</th>
                      <th className="py-3 px-5 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {selectedRole.comparisons.map((row) => {
                      const sevClass =
                        row.severity === 'High'
                          ? 'text-red-700 font-semibold'
                          : row.severity === 'Medium'
                            ? 'text-amber-700 font-medium'
                            : 'text-emerald-700 font-medium';
                      return (
                        <tr key={row.skill} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-5 align-top">
                            <div className="font-medium text-slate-900 flex items-center gap-1.5">
                              <span>{row.skill}</span>
                              {row.verified && (
                                <span
                                  title="Verified via assessment"
                                  className="inline-flex items-center text-emerald-600"
                                >
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed max-w-xs">
                              {row.whyItMatters}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 align-top font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                            {row.currentPct}%
                            <div className="text-[10px] text-slate-400">
                              {row.verified ? 'Verified' : row.matchedSkillName ? 'Self-reported' : 'Not listed'}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 align-top font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                            {row.requiredProficiency}%
                          </td>
                          <td className={`py-3.5 px-4 align-top text-xs whitespace-nowrap ${sevClass}`}>
                            {row.severity}
                          </td>
                          <td className="py-3.5 px-5 align-top text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onStartAssessment(row.skill, selectedRole.title)}
                              className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline"
                            >
                              Verify skill
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Recommended Next Steps */}
              <div className="p-5 bg-slate-50 border-t border-slate-200 space-y-2">
                <div className="text-xs font-mono text-slate-500">Recommended Next Steps</div>
                {selectedRole.missingSkills.length === 0 ? (
                  <p className="text-sm text-emerald-700">
                    Your recorded skills meet baseline targets for {selectedRole.title}. Verify them
                    with timed assessments or practice mock interviews.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700">
                    {selectedRole.missingSkills.slice(0, 3).map((m, idx) => (
                      <li key={m.skill}>
                        <span className="font-mono text-slate-400 mr-2">0{idx + 1}.</span>
                        <span className="font-medium text-slate-900">{m.skill}</span> —{' '}
                        {m.suggestedResource}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
