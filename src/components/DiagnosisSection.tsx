import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Compass,
  MessageSquare,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Target,
  TrendingUp,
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

interface SkillBenchmarkRow {
  name: string;
  currentPct: number;
  benchmarkPct: number;
  gapPct: number;
  kind: 'existing' | 'missing';
  tag: string;
}

interface ReadinessAnalytics {
  readinessScore: number;
  skillOverlapPct: number;
  projectMomentumPct: number;
  weeklyCommitmentPct: number;
  hoursToTarget: number;
  baselineWeeks: number;
  skillBenchmarks: SkillBenchmarkRow[];
  readinessTier: string;
}

const TARGET_READINESS_PCT = 85;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function estimateExistingSkillPct(level: string): number {
  const normalized = level.toLowerCase();
  if (/(advanced|expert|strong|solid|proficient)/.test(normalized)) return 78;
  if (/(intermediate|working|growing|moderate|comfortable)/.test(normalized)) return 62;
  if (/(foundational|beginner|basic|intro|novice|learning)/.test(normalized)) return 44;
  return 56;
}

function computeEfficiencyMultiplier(hoursPerWeek: number): number {
  if (hoursPerWeek < 8) return 0.85;
  if (hoursPerWeek <= 25) return 1.0;
  if (hoursPerWeek <= 32) return 0.96;
  return 0.9;
}

function predictWeeksToTarget(hoursToTarget: number, hoursPerWeek: number): number {
  if (hoursToTarget <= 0) return 0;
  const safeHours = Math.max(1, hoursPerWeek);
  const effectiveWeeklyHours = safeHours * computeEfficiencyMultiplier(safeHours);
  return Math.max(1, Math.ceil(hoursToTarget / effectiveWeeklyHours));
}

function computeReadinessAnalytics(
  profile: DiagnosticProfile,
  analysis: CareerAnalysis
): ReadinessAnalytics {
  const existing = analysis.skills.existing ?? [];
  const missing = analysis.skills.missing ?? [];

  // 1. Skill Overlap (50% weight)
  const existingPoints = existing.reduce((sum, skill) => {
    const pct = estimateExistingSkillPct(skill.currentLevel);
    return sum + pct / 100;
  }, 0);

  const missingPoints = missing.reduce((sum, skill) => {
    if (skill.priority === 'Core') return sum + 1.35;
    if (skill.priority === 'High') return sum + 1.0;
    return sum + 0.65;
  }, 0);

  const totalSkillDemand = existingPoints + missingPoints;
  const skillOverlapPct =
    totalSkillDemand > 0
      ? clamp(Math.round((existingPoints / totalSkillDemand) * 100), 10, 96)
      : 50;

  // 2. Hands-on Project Momentum (30% weight)
  const summaryLower = `${profile.recentWorkSummary ?? ''} ${profile.statusDetail ?? ''}`.toLowerCase();
  const struggleLower = `${profile.primaryStruggle ?? ''} ${profile.struggleDetail ?? ''}`.toLowerCase();
  const activitiesLower = (profile.recentActivities ?? []).join(' ').toLowerCase();

  let projectPoints = 30;
  if (/(built|build|project|app|website|api|model|pipeline|dashboard)/.test(summaryLower)) {
    projectPoints += 18;
  }
  if (/(deployed|shipped|production|live|published|github|open source|portfolio)/.test(summaryLower)) {
    projectPoints += 16;
  }
  if (/(internship|intern|freelance|client|hackathon|research|capstone)/.test(summaryLower)) {
    projectPoints += 14;
  }
  if (/(full-stack|backend|database|sql|docker|ml|pytorch|tensorflow|react|node|python)/.test(summaryLower)) {
    projectPoints += 8;
  }
  if (profile.uploadedResume && profile.uploadedResume.extractedSkills.length > 0) {
    projectPoints += 10;
  }
  if (/(independent personal projects)/.test(activitiesLower)) {
    projectPoints += 8;
  }
  if (/(tutorial hell|without building|never finishing|lack of real portfolio)/.test(struggleLower)) {
    projectPoints -= 10;
  }
  if (summaryLower.trim().length < 25 && !profile.uploadedResume) {
    projectPoints -= 8;
  }
  const projectMomentumPct = clamp(Math.round(projectPoints), 15, 95);

  // 3. Weekly Study Commitment (20% weight)
  const hrs = clamp(Number(profile.weeklyHours) || 10, 1, 50);
  const weeklyCommitmentPct = clamp(
    Math.round(
      Math.min(hrs / 20, 1) * 82 + (hrs > 20 ? Math.min((hrs - 20) / 16, 1) * 18 : 0)
    ),
    15,
    100
  );

  const readinessScore = clamp(
    Math.round(skillOverlapPct * 0.5 + projectMomentumPct * 0.3 + weeklyCommitmentPct * 0.2),
    0,
    100
  );

  const readinessTier =
    readinessScore >= 85
      ? 'Interview Ready'
      : readinessScore >= 68
        ? 'Strong Trajectory'
        : readinessScore >= 48
          ? 'Building Core Depth'
          : 'Early Foundation';

  // 4. Predictive effort hours required to reach 85% industry readiness
  const rawMissingHours = missing.reduce((sum, skill) => {
    const base =
      skill.priority === 'Core' ? 24 : skill.priority === 'High' ? 16 : 10;
    return sum + base;
  }, 0);

  const gapPoints = Math.max(0, TARGET_READINESS_PCT - readinessScore);
  const gapMultiplier = clamp(gapPoints / 42, 0.45, 1.45);
  const hoursToTarget =
    gapPoints === 0
      ? 0
      : Math.max(20, Math.round((rawMissingHours || 70) * gapMultiplier));

  const baselineWeeks = predictWeeksToTarget(hoursToTarget, hrs);

  // 5. Skill Proficiency vs. Target Benchmark comparison bars (top 6 core areas)
  const benchmarkRows: SkillBenchmarkRow[] = [];

  for (const skill of existing.slice(0, 3)) {
    const currentPct = estimateExistingSkillPct(skill.currentLevel);
    const benchmarkPct = 85;
    benchmarkRows.push({
      name: skill.name,
      currentPct,
      benchmarkPct,
      gapPct: Math.max(0, benchmarkPct - currentPct),
      kind: 'existing',
      tag: skill.currentLevel,
    });
  }

  const sortedMissing = [...missing].sort((a, b) => {
    const rank = { Core: 0, High: 1, Supporting: 2 };
    return rank[a.priority] - rank[b.priority];
  });

  const remainingSlots = Math.max(3, 6 - benchmarkRows.length);
  for (const skill of sortedMissing.slice(0, remainingSlots)) {
    const mentionedInSummary = summaryLower.includes(skill.name.toLowerCase().split(' ')[0]);
    const currentPct =
      skill.priority === 'Core'
        ? mentionedInSummary
          ? 30
          : 18
        : skill.priority === 'High'
          ? mentionedInSummary
            ? 36
            : 24
          : 34;
    const benchmarkPct =
      skill.priority === 'Core' ? 85 : skill.priority === 'High' ? 78 : 70;
    benchmarkRows.push({
      name: skill.name,
      currentPct,
      benchmarkPct,
      gapPct: Math.max(0, benchmarkPct - currentPct),
      kind: 'missing',
      tag: `${skill.priority} Gap`,
    });
  }

  return {
    readinessScore,
    skillOverlapPct,
    projectMomentumPct,
    weeklyCommitmentPct,
    hoursToTarget,
    baselineWeeks,
    skillBenchmarks: benchmarkRows.slice(0, 6),
    readinessTier,
  };
}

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
  const [simulatedHours, setSimulatedHours] = useState<number>(
    profile?.weeklyHours ?? 12
  );

  useEffect(() => {
    if (profile?.weeklyHours) {
      setSimulatedHours(profile.weeklyHours);
    }
  }, [profile?.weeklyHours]);

  const analytics = useMemo(() => {
    if (!profile || !analysis) return null;
    return computeReadinessAnalytics(profile, analysis);
  }, [profile, analysis]);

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
      <div className="border border-slate-200 bg-white rounded-xl p-10 text-center space-y-5 max-w-xl mx-auto my-8 shadow-xs">
        <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center mx-auto">
          <Compass className="w-6 h-6 text-blue-600" />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-semibold text-slate-900">No Career Diagnosis Yet</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Complete the quick 2-step intake first so we can build your Momentum Audit, custom
            Study Approach, recommended career paths, and skill gap breakdown.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartDiagnostic}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-sm font-medium text-white transition-colors"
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
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-slate-200 pb-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
            <span className="text-blue-600">02. AI Diagnosis & Skill Gap Analysis</span>
            <span aria-hidden="true">·</span>
            <span>{targetRolesLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{profile.weeklyHours} hrs/wk</span>
            {analysis.guidanceConfidence && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    analysis.guidanceConfidence === 'high'
                      ? 'text-emerald-700 font-medium'
                      : analysis.guidanceConfidence === 'medium'
                        ? 'text-amber-700 font-medium'
                        : 'text-slate-600 font-medium'
                  }
                >
                  {analysis.guidanceConfidence} evidence confidence
                </span>
              </>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            {analysis.momentumAudit.headline}
          </h1>
          <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed">
            {analysis.momentumAudit.summary}
          </p>
          {analysis.nextImmediateAction && (
            <div className="pt-1 text-xs sm:text-sm text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3.5 py-2.5">
              <span className="font-semibold">Next step:</span> {analysis.nextImmediateAction}
            </div>
          )}
          {Array.isArray(analysis.inputLimitations) && analysis.inputLimitations.length > 0 && (
            <div className="pt-1 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 space-y-1">
              <div className="font-medium text-slate-700">Evidence & uncertainty notes</div>
              <ul className="list-disc pl-4 space-y-0.5">
                {analysis.inputLimitations.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onGoToRoadmap}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-sm font-medium text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            Open Personalized Roadmap
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Predictive Career Readiness Analytics Card (Pure Client-Side Model) */}
      {analytics && (() => {
        const baselineHours = clamp(Number(profile.weeklyHours) || 10, 4, 40);
        const simulatedWeeks = predictWeeksToTarget(analytics.hoursToTarget, simulatedHours);
        const weeksDelta = analytics.baselineWeeks - simulatedWeeks;
        const radius = 52;
        const circumference = 2 * Math.PI * radius;
        const strokeOffset =
          circumference * (1 - clamp(analytics.readinessScore, 0, 100) / 100);
        const gaugeColor =
          analytics.readinessScore >= 75
            ? '#059669'
            : analytics.readinessScore >= 50
              ? '#2563EB'
              : '#D97706';

        return (
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-blue-600 shrink-0" />
                <h2 className="text-lg font-semibold text-slate-900">
                  Predictive Career Readiness Analytics
                </h2>
              </div>
              <span className="text-xs font-mono text-slate-500">
                Weighted model · 50% Skills · 30% Projects · 20% Weekly Hours
              </span>
            </div>

            <div className="border border-slate-200 bg-white rounded-xl overflow-hidden divide-y divide-slate-200 shadow-xs">
              {/* Top Row: Weighted Readiness Gauge + What-If Time-to-Job-Ready Simulator */}
              <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                {/* Column 1: Weighted Career Readiness Score Gauge */}
                <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-6">
                  <div className="flex items-center gap-5">
                    <div className="relative w-[124px] h-[124px] shrink-0">
                      <svg
                        viewBox="0 0 124 124"
                        className="w-full h-full -rotate-90"
                        role="img"
                        aria-label={`Weighted career readiness score ${analytics.readinessScore} percent`}
                      >
                        <circle
                          cx="62"
                          cy="62"
                          r={radius}
                          fill="none"
                          stroke="#E2E8F0"
                          strokeWidth="10"
                        />
                        <circle
                          cx="62"
                          cy="62"
                          r={radius}
                          fill="none"
                          stroke={gaugeColor}
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeDasharray={circumference}
                          strokeDashoffset={strokeOffset}
                          className="transition-[stroke-dashoffset] duration-500 ease-out"
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-2xl font-mono font-semibold text-slate-900 tabular-nums leading-none">
                          {analytics.readinessScore}%
                        </span>
                        <span className="text-[11px] text-slate-500 mt-1">Readiness</span>
                      </div>
                    </div>

                    <div className="space-y-1.5 min-w-0">
                      <div className="text-xs font-mono text-blue-600">
                        {analytics.readinessTier}
                      </div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Weighted Readiness Score
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Target hiring bar is{' '}
                        <span className="font-mono text-slate-900 tabular-nums">
                          {TARGET_READINESS_PCT}%
                        </span>
                        . You are{' '}
                        <span className="font-mono text-slate-900 tabular-nums">
                          {Math.max(0, TARGET_READINESS_PCT - analytics.readinessScore)}%
                        </span>{' '}
                        away from job-ready benchmarks.
                      </p>
                    </div>
                  </div>

                  {/* Weighted Factor Breakdown */}
                  <div className="space-y-3 pt-4 border-t border-slate-200">
                    {[
                      {
                        label: 'Skill Overlap',
                        weight: '50% weight',
                        value: analytics.skillOverlapPct,
                        barClass: 'bg-blue-600',
                      },
                      {
                        label: 'Hands-on Project Momentum',
                        weight: '30% weight',
                        value: analytics.projectMomentumPct,
                        barClass: 'bg-emerald-600',
                      },
                      {
                        label: 'Weekly Study Commitment',
                        weight: '20% weight',
                        value: analytics.weeklyCommitmentPct,
                        barClass: 'bg-sky-500',
                      },
                    ].map((metric) => (
                      <div key={metric.label} className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="text-slate-700 font-medium">
                            {metric.label}{' '}
                            <span className="text-slate-400 font-mono">· {metric.weight}</span>
                          </span>
                          <span className="font-mono text-slate-900 tabular-nums">
                            {metric.value}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className={`h-full w-full ${metric.barClass} rounded-full origin-left transition-transform duration-300`}
                            style={{ transform: `scaleX(${metric.value / 100})` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Column 2: Predictive Time-to-Job-Ready & What-If Hours Simulator */}
                <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-6">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-xs font-mono text-slate-500 flex items-center gap-1.5">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600" />
                        Predictive Time-to-Job-Ready ({TARGET_READINESS_PCT}% Benchmark)
                      </div>
                      <h3 className="text-base font-semibold text-slate-900">
                        What-If Weekly Hours Simulator
                      </h3>
                    </div>

                    {simulatedHours !== baselineHours && (
                      <button
                        type="button"
                        onClick={() => setSimulatedHours(baselineHours)}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 self-start"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset to {baselineHours} hrs/wk
                      </button>
                    )}
                  </div>

                  {/* Predictive KPI Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4 border-y border-slate-200">
                    <div className="space-y-1">
                      <div className="text-xs text-slate-500">Current Pace ({baselineHours}h/wk)</div>
                      <div className="text-2xl font-mono font-semibold text-slate-900 tabular-nums">
                        {analytics.baselineWeeks === 0
                          ? 'Ready'
                          : `${analytics.baselineWeeks} wks`}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                        ~{analytics.hoursToTarget}h est. gap effort
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-xs text-blue-600 font-medium">
                        Simulated ({simulatedHours}h/wk)
                      </div>
                      <div className="text-2xl font-mono font-semibold text-slate-900 tabular-nums">
                        {simulatedWeeks === 0 ? 'Ready' : `${simulatedWeeks} wks`}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {simulatedWeeks === 0
                          ? 'At 85%+ target'
                          : `~${Math.max(1, Math.round(simulatedWeeks / 4.3))} mo to 85%`}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-xs text-slate-500">Timeline Impact</div>
                      <div
                        className={`text-lg sm:text-xl font-mono font-semibold tabular-nums flex items-center gap-1.5 ${
                          weeksDelta > 0
                            ? 'text-emerald-600'
                            : weeksDelta < 0
                              ? 'text-amber-600'
                              : 'text-slate-700'
                        }`}
                      >
                        {weeksDelta > 0 && <TrendingUp className="w-4 h-4 shrink-0" />}
                        <span>
                          {weeksDelta > 0
                            ? `Saves ${weeksDelta} ${weeksDelta === 1 ? 'wk' : 'wks'}`
                            : weeksDelta < 0
                              ? `+${Math.abs(weeksDelta)} ${Math.abs(weeksDelta) === 1 ? 'wk' : 'wks'} slower`
                              : 'Baseline pace'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {weeksDelta > 0
                          ? 'Faster arrival at interview bar'
                          : weeksDelta < 0
                            ? 'More time needed at fewer hours'
                            : 'Move slider to test schedules'}
                      </div>
                    </div>
                  </div>

                  {/* Interactive Slider Control */}
                  <div className="space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        htmlFor="simulate-weekly-hours"
                        className="text-xs sm:text-sm font-medium text-slate-800"
                      >
                        Simulate Weekly Hours
                      </label>
                      <span className="text-sm font-mono font-semibold text-blue-600 tabular-nums">
                        {simulatedHours} hrs / week
                      </span>
                    </div>

                    <input
                      id="simulate-weekly-hours"
                      type="range"
                      min={4}
                      max={40}
                      step={1}
                      value={simulatedHours}
                      onChange={(e) => setSimulatedHours(Number(e.target.value))}
                      className="w-full"
                    />

                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 tabular-nums">
                      <span>4 hrs/wk</span>
                      <span>15 hrs/wk</span>
                      <span>25 hrs/wk</span>
                      <span>40 hrs/wk</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Row: Skill Proficiency vs. Target Benchmark Bars */}
              <div className="p-6 space-y-5 bg-slate-50/70">
                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Skill Proficiency vs. Industry Benchmark
                    </h3>
                    <p className="text-xs text-slate-500">
                      Estimated current level compared against hiring target across core skill areas
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] font-mono text-slate-600 shrink-0">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2 rounded-sm bg-emerald-600 inline-block" />
                      Existing
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2 rounded-sm bg-amber-500 inline-block" />
                      Priority Gap
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-0.5 h-3 bg-slate-800 inline-block" />
                      Benchmark Target
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                  {analytics.skillBenchmarks.map((row) => (
                    <div key={row.name} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-3 text-xs">
                        <div className="min-w-0 flex items-baseline gap-2">
                          <span className="text-slate-800 font-medium truncate">
                            {row.name}
                          </span>
                          <span
                            className={`font-mono text-[11px] shrink-0 ${
                              row.kind === 'existing' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            · {row.tag}
                          </span>
                        </div>
                        <span className="font-mono text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                          {row.currentPct}%{' '}
                          <span className="text-slate-400">/ {row.benchmarkPct}%</span>
                        </span>
                      </div>

                      <div className="relative h-2.5 w-full bg-slate-200 rounded-full overflow-hidden">
                        {/* Shaded target benchmark zone */}
                        <div
                          className="absolute inset-y-0 left-0 bg-slate-300/60 rounded-full"
                          style={{ width: `${row.benchmarkPct}%` }}
                        />
                        {/* Current estimated proficiency fill */}
                        <div
                          className={`relative h-full w-full rounded-full origin-left transition-transform duration-300 ${
                            row.kind === 'existing' ? 'bg-emerald-600' : 'bg-amber-500'
                          }`}
                          style={{ transform: `scaleX(${row.currentPct / 100})` }}
                        />
                        {/* Crisp vertical target benchmark line */}
                        <div
                          aria-hidden="true"
                          title={`Industry benchmark: ${row.benchmarkPct}%`}
                          className="absolute inset-y-0 w-0.5 bg-slate-800"
                          style={{ left: `${row.benchmarkPct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Section A: Momentum Audit */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900">Momentum Audit</h2>
          <span className="text-xs text-slate-500">Based on your recent months</span>
        </div>

        <div className="border border-slate-200 bg-white rounded-xl overflow-hidden shadow-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
            {/* What Worked */}
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                What Is Already Working
              </div>
              <ul className="space-y-3">
                {analysis.momentumAudit.whatWorked.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-sm text-slate-700 leading-relaxed">
                    <span className="font-mono text-xs text-emerald-600 tabular-nums mt-0.5 shrink-0">
                      0{idx + 1}.
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* What Stalled */}
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-700">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                What Slowed You Down
              </div>
              <ul className="space-y-3">
                {analysis.momentumAudit.whatStalled.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-sm text-slate-700 leading-relaxed">
                    <span className="font-mono text-xs text-amber-600 tabular-nums mt-0.5 shrink-0">
                      0{idx + 1}.
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-mono text-slate-500">Your Bottom Line</div>
              <p className="text-sm text-slate-900 font-medium leading-relaxed">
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
              className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-medium text-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
              Discuss Audit
            </button>
          </div>
        </div>
      </section>

      {/* Section B: Custom Study Approach */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Custom Study Approach</h2>
          <span className="text-xs font-mono text-blue-600">
            {analysis.studyApproach.weeklySplit}
          </span>
        </div>

        <div className="border border-slate-200 bg-white rounded-xl p-6 sm:p-7 space-y-6 shadow-xs">
          <div className="space-y-2 max-w-3xl">
            <h3 className="text-lg font-semibold text-slate-900">
              {analysis.studyApproach.strategyName}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {analysis.studyApproach.coreShift}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5 pt-5 border-t border-slate-200">
            {analysis.studyApproach.actionRules.map((rule, idx) => (
              <div key={idx} className="space-y-1.5">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-xs font-mono text-blue-600 tabular-nums">
                    Rule 0{idx + 1}
                  </span>
                  <h4 className="text-sm font-semibold text-slate-900">{rule.title}</h4>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed pl-12">{rule.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section C: Recommended Tech Career Paths */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900">Recommended Tech Career Paths</h2>
          <span className="text-xs text-slate-500">Ranked by alignment with your background</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {analysis.recommendedPaths.map((path, idx) => (
            <div
              key={path.title}
              className="border border-slate-200 bg-white rounded-xl p-6 flex flex-col justify-between gap-5 shadow-xs"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-500">
                  <span className={idx === 0 || path.roleRank === 'primary' ? 'text-blue-600 font-medium' : ''}>
                    {idx === 0 || path.roleRank === 'primary'
                      ? '01 · Primary Direction'
                      : `0${idx + 1} · Alternative Track`}
                  </span>
                  <span className="tabular-nums">{path.readinessTimeline}</span>
                </div>

                <h3 className="text-base font-semibold text-slate-900">{path.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{path.fitSummary}</p>

                {path.evidenceBasis && (
                  <div className="pt-2.5 border-t border-slate-100 space-y-0.5">
                    <div className="text-[11px] font-medium text-emerald-700">Evidence from your profile</div>
                    <p className="text-xs text-slate-600 leading-relaxed">{path.evidenceBasis}</p>
                  </div>
                )}

                {path.assumptionsOrUncertainty && (
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-medium text-amber-700">Assumptions / uncertainty</div>
                    <p className="text-xs text-slate-600 leading-relaxed">{path.assumptionsOrUncertainty}</p>
                  </div>
                )}

                {path.whyNotNowOrTradeoff && (idx > 0 || path.roleRank === 'alternative') && (
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-medium text-slate-500">Tradeoff vs primary</div>
                    <p className="text-xs text-slate-600 leading-relaxed">{path.whyNotNowOrTradeoff}</p>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 space-y-1">
                  <div className="text-xs text-slate-500">Key Differentiator</div>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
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
                className="w-full py-2.5 px-3.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-800 flex items-center justify-center gap-2 transition-colors"
              >
                <Target className="w-3.5 h-3.5 text-blue-600" />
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
            <h2 className="text-lg font-semibold text-slate-900">Skill Gap Breakdown</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {analysis.skills.existing.length} existing skills · {analysis.skills.missing.length}{' '}
              missing target skills
            </p>
          </div>

          {/* Interactive Search + Priority Filter Controls */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={skillQuery}
                onChange={(e) => setSkillQuery(e.target.value)}
                placeholder="Filter missing skills..."
                aria-label="Filter missing skills"
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 w-48"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
              {(['All', 'Core', 'High', 'Supporting'] as PriorityFilter[]).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setPriorityFilter(level)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    priorityFilter === level
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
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
          <div className="lg:col-span-5 border border-slate-200 bg-white rounded-xl overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
              <h3 className="text-sm font-semibold text-slate-900">Skills You Already Have</h3>
              <span className="text-xs font-mono text-emerald-700 tabular-nums">
                {analysis.skills.existing.length} spotted
              </span>
            </div>
            <ul className="divide-y divide-slate-100">
              {analysis.skills.existing.map((skill) => (
                <li key={skill.name} className="px-5 py-4 space-y-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-medium text-slate-900">{skill.name}</span>
                    <span className="text-xs font-mono text-emerald-700 whitespace-nowrap shrink-0">
                      {skill.currentLevel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{skill.evidence}</p>
                  {(skill.gapStatus || skill.verificationNote) && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-mono text-slate-500">
                      {skill.gapStatus && (
                        <span
                          className={
                            skill.gapStatus === 'strong' ? 'text-emerald-700' : 'text-amber-700'
                          }
                        >
                          {skill.gapStatus === 'strong' ? 'Strong' : 'Needs improvement'}
                        </span>
                      )}
                      {skill.verificationNote && <span>{skill.verificationNote}</span>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Missing Skills Column */}
          <div className="lg:col-span-7 border border-slate-200 bg-white rounded-xl overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
              <h3 className="text-sm font-semibold text-slate-900">Skills to Learn Next</h3>
              <span className="text-xs font-mono text-amber-700 tabular-nums">
                {filteredMissingSkills.length} shown
              </span>
            </div>

            {filteredMissingSkills.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No missing skills match the active filter.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {filteredMissingSkills.map((skill) => {
                  const priorityColor =
                    skill.priority === 'Core'
                      ? 'text-red-600'
                      : skill.priority === 'High'
                        ? 'text-amber-600'
                        : 'text-slate-500';

                  return (
                    <li key={skill.name} className="px-5 py-4 space-y-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">{skill.name}</span>
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <span className={priorityColor}>{skill.priority} Priority</span>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            {skill.estimatedWeeks}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                        {skill.whyItMatters}
                      </p>
                      {(skill.howToPractice || skill.successCriteria || skill.nextStepAfter) && (
                        <div className="pt-1.5 space-y-1 text-xs text-slate-600">
                          {skill.howToPractice && (
                            <p>
                              <span className="font-medium text-slate-700">Practice:</span>{' '}
                              {skill.howToPractice}
                            </p>
                          )}
                          {skill.successCriteria && (
                            <p>
                              <span className="font-medium text-slate-700">Proof of mastery:</span>{' '}
                              {skill.successCriteria}
                            </p>
                          )}
                          {skill.nextStepAfter && (
                            <p>
                              <span className="font-medium text-slate-700">After this:</span>{' '}
                              {skill.nextStepAfter}
                            </p>
                          )}
                        </div>
                      )}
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
