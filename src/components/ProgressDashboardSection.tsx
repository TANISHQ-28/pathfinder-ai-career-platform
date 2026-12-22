import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  FolderGit2,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { normalizeSupportingProgress } from '../lib/adaptiveApi';
import type { ProgressDashboardSummary, SectionId } from '../types';

interface ProgressDashboardSectionProps {
  onNavigate: (section: SectionId) => void;
}

export function ProgressDashboardSection({ onNavigate }: ProgressDashboardSectionProps) {
  const [data, setData] = useState<ProgressDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProgress = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/progress');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to load progress analytics.');
      // Accept both FastAPI top-level ProgressDashboardSummary and legacy Express { progress } wrapper
      const payload = (json?.progress ?? json) as ProgressDashboardSummary;
      if (!payload || typeof payload.roadmapCompletionPct !== 'number') {
        throw new Error('Unexpected progress summary format.');
      }
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load progress dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProgress();
  }, []);

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-3 text-sm text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
        <span>Aggregating live progress from PostgreSQL...</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div
        role="alert"
        className="bg-red-50 border border-red-200 rounded-xl p-6 text-sm text-red-700 flex items-center justify-between gap-4"
      >
        <span>{error || 'Could not load progress summary.'}</span>
        <button
          type="button"
          onClick={() => void loadProgress()}
          className="px-3 py-1.5 rounded-lg bg-white border border-red-200 text-xs font-medium"
        >
          Retry
        </button>
      </div>
    );
  }

  const maxBucketCount = Math.max(1, ...data.skillDistribution.map((b) => b.count));
  const verifiedPct =
    data.skillsTotal > 0 ? Math.round((data.skillsVerifiedCount / data.skillsTotal) * 100) : 0;
  const supporting = normalizeSupportingProgress(data);

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-mono text-blue-600">Career Progress Analytics</p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Live snapshot of your growth
          </h1>
          <p className="text-sm text-slate-600">
            Every metric below is calculated directly from your stored PostgreSQL profile,
            assessments, roadmap checkboxes, interviews, and projects.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('explorer')}
          className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs sm:text-sm font-medium text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0 self-start lg:self-end"
        >
          Explore Career Roles
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Empty-state helper when brand new user hasn't started yet */}
      {data.overallReadinessScore === null && (
        <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-4">
          <div className="flex items-center gap-2.5 text-slate-900 font-semibold">
            <Compass className="w-5 h-5 text-blue-600" />
            <span>Start populating your real career dashboard</span>
          </div>
          <p className="text-sm text-slate-600 max-w-2xl">
            No demonstration numbers are shown here. Complete your Diagnostic Intake, verify a
            skill with an assessment, or add your skills to begin tracking real metrics over time.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('onboarding')}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs sm:text-sm font-medium text-white"
            >
              Start Diagnostic Intake
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assessments')}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-800"
            >
              Take First Assessment
            </button>
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Overall Readiness</span>
            <BarChart3 className="w-4 h-4 text-blue-600" />
          </div>
          <div className="font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {data.overallReadinessScore !== null ? `${data.overallReadinessScore}%` : '—'}
          </div>
          <p className="text-xs text-slate-500">Weighted from stored records</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Roadmap Completion</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {data.totalTasks > 0 ? `${data.roadmapCompletionPct}%` : '—'}
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            {data.completedMilestones} completed · {data.inProgressMilestones} active milestones
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Portfolio Projects</span>
            <FolderGit2 className="w-4 h-4 text-blue-600" />
          </div>
          <div className="font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {data.projectsCompleted}
            <span className="text-base text-slate-400 font-normal"> / {data.projectsTotal}</span>
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            {data.projectsInProgress} currently in progress
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Assessment Average</span>
            <ClipboardCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {data.assessmentAveragePct !== null ? `${data.assessmentAveragePct}%` : '—'}
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            {data.assessmentAttemptsCount} completed · Interview avg:{' '}
            {data.interviewAveragePct !== null ? `${data.interviewAveragePct}%` : '—'}
          </p>
        </div>
      </div>

      {/* Supporting Evidence & Adaptive Status (separate from verified assessment metrics) */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              <span>Supporting Evidence & Adaptive Status</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Combined weighted evidence blends graded quizzes with supporting interviews (0.6×) —
              never presented as verified assessment proficiency.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('adaptive')}
            className="text-xs font-medium text-violet-700 dark:text-violet-300 hover:underline inline-flex items-center gap-1 self-start sm:self-center shrink-0"
          >
            Open Adaptive Learning
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div
            className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-0.5"
            title="Weighted blend of assessment scores (0.75×–1.15×) and supporting interview scores (0.6×). Separate from Assessment Average."
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Supporting Weighted Avg
            </div>
            <div className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {supporting.supportingEvidenceWeightedAvg !== null
                ? `${supporting.supportingEvidenceWeightedAvg}%`
                : '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Non-verifying blend
            </div>
          </div>

          <div
            className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-0.5"
            title="Distinct skill competencies evaluated during mock interviews. Supporting signal only."
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Interview Competencies
            </div>
            <div className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {supporting.interviewCompetencyCount}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Avg: {data.interviewAveragePct !== null ? `${data.interviewAveragePct}%` : '—'}
            </div>
          </div>

          <div
            className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-0.5"
            title="Count of skills classified as Mastered vs Persistent Weakness from the progression engine."
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Mastered / Weak Gaps
            </div>
            <div className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-300">
                {supporting.masteredSkillsCount}
              </span>
              <span className="text-slate-400 font-normal"> / </span>
              <span
                className={
                  supporting.persistentWeaknessesCount > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-700 dark:text-slate-300'
                }
              >
                {supporting.persistentWeaknessesCount}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              From recorded evidence
            </div>
          </div>

          <div
            className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-0.5"
            title="Pending adaptive roadmap recommendations waiting for your explicit review and approval."
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Pending Adaptations
            </div>
            <div className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {supporting.pendingAdaptationsCount}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {supporting.pendingAdaptationsCount > 0
                ? 'Ready for review'
                : 'No pending reviews'}
            </div>
          </div>
        </div>
      </div>

      {/* Distribution + Verification */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Skill Proficiency Distribution */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-xs">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Skill Proficiency Distribution
              </h2>
              <p className="text-xs text-slate-500">
                Uses verified assessment scores where available, otherwise self-reported levels
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {data.skillsTotal} skill{data.skillsTotal === 1 ? '' : 's'}
            </span>
          </div>

          <div className="space-y-4">
            {data.skillDistribution.map((bucket) => (
              <div key={bucket.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{bucket.label}</span>
                  <span className="font-mono text-slate-900 tabular-nums">{bucket.count}</span>
                </div>
                <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 rounded-full origin-left transition-transform duration-300"
                    style={{
                      transform: `scaleX(${bucket.count > 0 ? bucket.count / maxBucketCount : 0})`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Skill Verification Card */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Skill Verification Progress</h2>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline justify-between font-mono tabular-nums">
              <span className="text-3xl font-semibold text-slate-900">{verifiedPct}%</span>
              <span className="text-xs text-slate-500">
                {data.skillsVerifiedCount} of {data.skillsTotal} verified
              </span>
            </div>
            <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full origin-left transition-transform duration-300"
                style={{ transform: `scaleX(${verifiedPct / 100})` }}
              />
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Self-reported proficiency never counts as verified. Complete skill assessments to prove
            strengths objectively.
          </p>

          <button
            type="button"
            onClick={() => onNavigate('assessments')}
            className="w-full py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-medium text-white transition-colors"
          >
            Verify Another Skill
          </button>
        </div>
      </div>

      {/* Historical Progress Over Time + Recent Activity Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xs">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Readiness History Over Time</h2>
            <p className="text-xs text-slate-500">
              Recorded automatically when you complete diagnoses, assessments, interviews, or
              milestones
            </p>
          </div>

          {data.history.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No historical snapshots recorded yet.
            </div>
          ) : (
            <div className="flex items-end gap-2 h-40 pt-4 overflow-x-auto">
              {data.history.slice(-14).map((pt) => (
                <div
                  key={pt.id}
                  className="flex-1 min-w-[28px] h-full flex flex-col justify-end items-center gap-1"
                  title={`${new Date(pt.recordedAt).toLocaleString()} — Readiness ${pt.readinessScore}%`}
                >
                  <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                    {pt.readinessScore}
                  </span>
                  <div className="w-full flex-1 bg-slate-100 rounded-md flex items-end overflow-hidden">
                    <div
                      className="w-full bg-blue-600 rounded-md"
                      style={{ height: `${Math.max(4, pt.readinessScore)}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-slate-400 tabular-nums whitespace-nowrap">
                    {new Date(pt.recordedAt).toLocaleDateString(undefined, {
                      month: 'numeric',
                      day: 'numeric',
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Recent Activity</h2>
            <Activity className="w-4 h-4 text-blue-600" />
          </div>

          {data.recentActivity.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No activity logged yet.</div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
              {data.recentActivity.map((item) => (
                <li key={item.id} className="px-5 py-3.5 space-y-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900">{item.title}</span>
                    <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                      {new Date(item.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  {item.detail && <p className="text-xs text-slate-500">{item.detail}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
