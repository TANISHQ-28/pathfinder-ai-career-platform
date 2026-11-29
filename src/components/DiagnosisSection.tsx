import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  MessageSquare,
  Search,
  Target,
} from 'lucide-react';
import type { CareerAnalysis, DiagnosticProfile } from '../types';

interface DiagnosisSectionProps {
  profile: DiagnosticProfile | null;
  analysis: CareerAnalysis | null;
  onStartDiagnostic: () => void;
  onGoToRoadmap: () => void;
  onAskMentor: (prompt: string) => void;
}

type PriorityFilter = 'All' | 'Core' | 'High' | 'Supporting';

function formatRoles(profile: DiagnosticProfile): string {
  if (Array.isArray(profile.targetRoles) && profile.targetRoles.length > 0) {
    return profile.targetRoles.join(', ');
  }
  return profile.targetRole || 'Tech Career Track';
}

export function DiagnosisSection({
  profile,
  analysis,
  onStartDiagnostic,
  onGoToRoadmap,
  onAskMentor,
}: DiagnosisSectionProps) {
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('All');
  const [skillQuery, setSkillQuery] = useState('');

  const filteredMissingSkills = useMemo(() => {
    if (!analysis) return [];
    const q = skillQuery.trim().toLowerCase();
    return analysis.skills.missing.filter((skill) => {
      const matchesPriority =
        priorityFilter === 'All' || skill.priority === priorityFilter;
      const matchesQuery =
        !q ||
        skill.name.toLowerCase().includes(q) ||
        skill.whyItMatters.toLowerCase().includes(q);
      return matchesPriority && matchesQuery;
    });
  }, [analysis, priorityFilter, skillQuery]);

  if (!analysis || !profile) {
    return (
      <div className="border border-white/[0.08] bg-[#12151E] rounded-xl p-10 text-center space-y-5 max-w-xl mx-auto my-8">
        <div className="w-12 h-12 rounded-xl bg-blue-500/10 border border-blue-500/25 flex items-center justify-center mx-auto">
          <Compass className="w-6 h-6 text-blue-400" />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-semibold text-white">No Career Diagnosis Yet</h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            Complete the quick 2-step intake first so Gemini can build your Momentum Audit, custom
            Study Approach, recommended career paths, and skill gap breakdown.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartDiagnostic}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white transition-colors"
        >
          Start Quick Intake
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    );
  }

  const targetRolesLabel = formatRoles(profile);

  return (
    <div className="space-y-10">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-white/[0.08] pb-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
            <span className="text-blue-400">02. AI Diagnosis & Skill Gap Analysis</span>
            <span aria-hidden="true">·</span>
            <span>{targetRolesLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{profile.weeklyHours} hrs/wk</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            {analysis.momentumAudit.headline}
          </h1>
          <p className="text-sm sm:text-[15px] text-slate-400 leading-relaxed">
            {analysis.momentumAudit.summary}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onGoToRoadmap}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            Open Personalized Roadmap
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Section A: Momentum Audit */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-white">Momentum Audit</h2>
          <span className="text-xs text-slate-500">Based on your recent months</span>
        </div>

        <div className="border border-white/[0.08] bg-[#12151E] rounded-xl overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.08]">
            {/* What Worked */}
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                What Is Already Working
              </div>
              <ul className="space-y-3">
                {analysis.momentumAudit.whatWorked.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-sm text-slate-300 leading-relaxed">
                    <span className="font-mono text-xs text-emerald-400/80 tabular-nums mt-0.5 shrink-0">
                      0{idx + 1}.
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* What Stalled */}
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-400">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                What Slowed You Down
              </div>
              <ul className="space-y-3">
                {analysis.momentumAudit.whatStalled.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-sm text-slate-300 leading-relaxed">
                    <span className="font-mono text-xs text-amber-400/80 tabular-nums mt-0.5 shrink-0">
                      0{idx + 1}.
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="px-6 py-4 bg-[#0E1118] border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-mono text-slate-500">Your Bottom Line</div>
              <p className="text-sm text-slate-200 font-medium leading-relaxed">
                {analysis.momentumAudit.honestVerdict}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onAskMentor(
                  `Walk me through my Momentum Audit verdict and what I should change first this week.`
                )
              }
              className="px-3.5 py-2 rounded-lg border border-white/[0.1] hover:bg-white/[0.06] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              <MessageSquare className="w-3.5 h-3.5 text-blue-400" />
              Discuss Audit
            </button>
          </div>
        </div>
      </section>

      {/* Section B: Custom Study Approach */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-white">Custom Study Approach</h2>
          <span className="text-xs font-mono text-blue-400">
            {analysis.studyApproach.weeklySplit}
          </span>
        </div>

        <div className="border border-white/[0.08] bg-[#12151E] rounded-xl p-6 sm:p-7 space-y-6">
          <div className="space-y-2 max-w-3xl">
            <h3 className="text-lg font-semibold text-white">
              {analysis.studyApproach.strategyName}
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              {analysis.studyApproach.coreShift}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5 pt-5 border-t border-white/[0.08]">
            {analysis.studyApproach.actionRules.map((rule, idx) => (
              <div key={idx} className="space-y-1.5">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-xs font-mono text-blue-400 tabular-nums">
                    Rule 0{idx + 1}
                  </span>
                  <h4 className="text-sm font-semibold text-white">{rule.title}</h4>
                </div>
                <p className="text-sm text-slate-400 leading-relaxed pl-12">{rule.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section C: Recommended Tech Career Paths */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-white">Recommended Tech Career Paths</h2>
          <span className="text-xs text-slate-500">Ranked by alignment with your background</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {analysis.recommendedPaths.map((path, idx) => (
            <div
              key={path.title}
              className="border border-white/[0.08] bg-[#12151E] rounded-xl p-6 flex flex-col justify-between gap-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-400">
                  <span className={idx === 0 ? 'text-blue-400 font-medium' : ''}>
                    {idx === 0 ? '01 · Primary Fit' : `0${idx + 1} · Adjacent Track`}
                  </span>
                  <span className="tabular-nums">{path.readinessTimeline}</span>
                </div>

                <h3 className="text-base font-semibold text-white">{path.title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{path.fitSummary}</p>

                <div className="pt-3 border-t border-white/[0.07] space-y-1">
                  <div className="text-xs text-slate-500">Key Differentiator</div>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {path.keyDifferentiator}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onAskMentor(
                    `Tell me more about the ${path.title} path — what does the hiring bar look like and should I prioritize it over my other options?`
                  )
                }
                className="w-full py-2.5 px-3.5 rounded-lg border border-white/[0.09] hover:bg-white/[0.05] text-xs font-medium text-slate-200 flex items-center justify-center gap-2 transition-colors"
              >
                <Target className="w-3.5 h-3.5 text-blue-400" />
                Ask Mentor About This Path
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Section D: Existing vs. Missing Skills Matrix */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-white">Skill Gap Breakdown</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {analysis.skills.existing.length} existing skills · {analysis.skills.missing.length}{' '}
              missing target skills
            </p>
          </div>

          {/* Interactive Search + Priority Filter Controls */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={skillQuery}
                onChange={(e) => setSkillQuery(e.target.value)}
                placeholder="Filter missing skills..."
                aria-label="Filter missing skills"
                className="pl-8 pr-3 py-1.5 text-xs bg-[#12151E] border border-white/[0.09] rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500/60 w-48"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#12151E] border border-white/[0.08] rounded-lg">
              {(['All', 'Core', 'High', 'Supporting'] as PriorityFilter[]).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setPriorityFilter(level)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    priorityFilter === level
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Existing Skills Column */}
          <div className="lg:col-span-5 border border-white/[0.08] bg-[#12151E] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Skills You Already Have</h3>
              <span className="text-xs font-mono text-emerald-400 tabular-nums">
                {analysis.skills.existing.length} spotted
              </span>
            </div>
            <ul className="divide-y divide-white/[0.06]">
              {analysis.skills.existing.map((skill) => (
                <li key={skill.name} className="px-5 py-4 space-y-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-medium text-white">{skill.name}</span>
                    <span className="text-xs font-mono text-emerald-400 whitespace-nowrap shrink-0">
                      {skill.currentLevel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{skill.evidence}</p>
                </li>
              ))}
            </ul>
          </div>

          {/* Missing Skills Column */}
          <div className="lg:col-span-7 border border-white/[0.08] bg-[#12151E] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Skills to Learn Next</h3>
              <span className="text-xs font-mono text-amber-400 tabular-nums">
                {filteredMissingSkills.length} shown
              </span>
            </div>

            {filteredMissingSkills.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No missing skills match the active filter.
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {filteredMissingSkills.map((skill) => {
                  const priorityColor =
                    skill.priority === 'Core'
                      ? 'text-red-400'
                      : skill.priority === 'High'
                        ? 'text-amber-400'
                        : 'text-slate-400';

                  return (
                    <li key={skill.name} className="px-5 py-4 space-y-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-white">{skill.name}</span>
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <span className={priorityColor}>{skill.priority} Priority</span>
                          <span className="text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-400 tabular-nums">
                            {skill.estimatedWeeks}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                        {skill.whyItMatters}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
