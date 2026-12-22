import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitBranch,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AdaptiveApiError,
  applyAdaptiveRecommendation,
  dismissAdaptiveRecommendation,
  evaluateAdaptiveRoadmap,
  fetchAdaptiveRecommendations,
  fetchAdaptiveSkills,
  fetchRoadmapLineage,
  getProgressionMeta,
  getTriggerLabel,
  isAuthError,
  isConflictError,
} from '../lib/adaptiveApi';
import type {
  RoadmapAdaptationRecord,
  RoadmapLineageNode,
  SectionId,
  SkillProgressionOverview,
} from '../types';

interface AdaptiveLearningSectionProps {
  onNavigate: (section: SectionId) => void;
  onRoadmapApplied: (roadmapId: number, changeSummary: string) => Promise<void> | void;
  refreshKey?: number;
}

type ConfirmAction = {
  id: number;
  type: 'apply' | 'dismiss';
} | null;

const SOURCE_BADGE: Record<string, string> = {
  adaptive:
    'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30',
  mentor:
    'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30',
  customization:
    'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  diagnosis:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function getEvidenceBasisLabel(basis: string): string {
  switch (basis) {
    case 'assessment_and_interview':
      return 'Assessment + Interview';
    case 'assessment':
      return 'Verified Assessment';
    case 'interview_only':
      return 'Interview Only (Supporting)';
    case 'self_only':
    default:
      return 'Self-Reported Only';
  }
}

export function AdaptiveLearningSection({
  onNavigate,
  onRoadmapApplied,
  refreshKey = 0,
}: AdaptiveLearningSectionProps) {
  const [skillsData, setSkillsData] = useState<SkillProgressionOverview | null>(null);
  const [skillsLoading, setSkillsLoading] = useState(true);
  const [skillsError, setSkillsError] = useState<string | null>(null);

  const [recommendations, setRecommendations] = useState<RoadmapAdaptationRecord[]>([]);
  const [activeRoadmapId, setActiveRoadmapId] = useState<number | null>(null);
  const [recsLoading, setRecsLoading] = useState(true);
  const [recsError, setRecsError] = useState<string | null>(null);

  const [lineage, setLineage] = useState<RoadmapLineageNode[]>([]);
  const [lineageLoading, setLineageLoading] = useState(false);
  const [lineageError, setLineageError] = useState<string | null>(null);

  const [evaluating, setEvaluating] = useState(false);
  const [busyActionId, setBusyActionId] = useState<number | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [expandedProposals, setExpandedProposals] = useState<Record<number, boolean>>({});
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  const handleAuthCheck = useCallback((err: unknown) => {
    if (isAuthError(err)) {
      setSessionExpired(true);
      return true;
    }
    return false;
  }, []);

  const loadLineage = useCallback(
    async (roadmapId: number | null) => {
      if (!roadmapId) {
        setLineage([]);
        setLineageError(null);
        setLineageLoading(false);
        return;
      }
      setLineageLoading(true);
      setLineageError(null);
      try {
        const res = await fetchRoadmapLineage(roadmapId);
        setLineage(Array.isArray(res.lineage) ? res.lineage : []);
      } catch (err) {
        if (handleAuthCheck(err)) return;
        if (err instanceof AdaptiveApiError && err.status === 404) {
          setLineage([]);
          setLineageError('Roadmap lineage is unavailable for the selected roadmap.');
        } else {
          setLineageError(
            err instanceof Error ? err.message : 'Unable to load roadmap version lineage.'
          );
        }
      } finally {
        setLineageLoading(false);
      }
    },
    [handleAuthCheck]
  );

  const loadRecommendationsAndLineage = useCallback(async () => {
    setRecsLoading(true);
    setRecsError(null);
    try {
      const res = await fetchAdaptiveRecommendations(false);
      const list = Array.isArray(res.recommendations) ? res.recommendations : [];
      setRecommendations(list);
      const rmId = typeof res.activeRoadmapId === 'number' ? res.activeRoadmapId : null;
      setActiveRoadmapId(rmId);
      await loadLineage(rmId);
    } catch (err) {
      if (handleAuthCheck(err)) return;
      setRecsError(
        err instanceof Error ? err.message : 'Unable to load adaptive recommendations.'
      );
    } finally {
      setRecsLoading(false);
    }
  }, [handleAuthCheck, loadLineage]);

  const loadSkills = useCallback(async () => {
    setSkillsLoading(true);
    setSkillsError(null);
    try {
      const res = await fetchAdaptiveSkills();
      setSkillsData(res);
    } catch (err) {
      if (handleAuthCheck(err)) return;
      setSkillsError(err instanceof Error ? err.message : 'Unable to load skill progression.');
    } finally {
      setSkillsLoading(false);
    }
  }, [handleAuthCheck]);

  const refreshAll = useCallback(async () => {
    setSessionExpired(false);
    await Promise.all([loadSkills(), loadRecommendationsAndLineage()]);
  }, [loadSkills, loadRecommendationsAndLineage]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll, refreshKey]);

  const handleEvaluate = async () => {
    if (evaluating) return;
    setEvaluating(true);
    setFeedback(null);
    try {
      const res = await evaluateAdaptiveRoadmap();
      if (res.created && res.recommendation) {
        setFeedback({
          tone: 'success',
          message: 'A new adaptation recommendation is ready for your review below.',
        });
      } else {
        setFeedback({
          tone: 'info',
          message: res.reason || 'No new roadmap adaptations are needed based on current evidence.',
        });
      }
      await loadRecommendationsAndLineage();
    } catch (err) {
      if (handleAuthCheck(err)) return;
      setFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Could not evaluate adaptive updates.',
      });
    } finally {
      setEvaluating(false);
    }
  };

  const handleConfirmApply = async (id: number) => {
    if (busyActionId !== null) return;
    setBusyActionId(id);
    setFeedback(null);
    try {
      // Strictly deterministic by default (useAiPolish = false)
      const res = await applyAdaptiveRecommendation(id, false);
      setConfirmAction(null);
      setFeedback({
        tone: 'success',
        message: `Roadmap updated (v${res.roadmapId}): ${res.changeSummary}`,
      });
      await onRoadmapApplied(res.roadmapId, res.changeSummary);
      await Promise.all([loadSkills(), loadRecommendationsAndLineage()]);
    } catch (err) {
      setConfirmAction(null);
      if (handleAuthCheck(err)) return;
      if (isConflictError(err)) {
        setFeedback({
          tone: 'warning',
          message:
            'This recommendation is stale or has already been resolved. Refreshed your recommendations.',
        });
        await loadRecommendationsAndLineage();
      } else {
        setFeedback({
          tone: 'error',
          message: err instanceof Error ? err.message : 'Failed to apply adaptation.',
        });
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const handleConfirmDismiss = async (id: number) => {
    if (busyActionId !== null) return;
    setBusyActionId(id);
    setFeedback(null);
    try {
      await dismissAdaptiveRecommendation(id);
      setConfirmAction(null);
      setFeedback({
        tone: 'info',
        message:
          'Recommendation dismissed. It will not reappear unless new relevant evidence arrives.',
      });
      await loadRecommendationsAndLineage();
    } catch (err) {
      setConfirmAction(null);
      if (handleAuthCheck(err)) return;
      if (isConflictError(err)) {
        setFeedback({
          tone: 'warning',
          message:
            'This recommendation was already resolved or superseded. Refreshed your recommendations.',
        });
        await loadRecommendationsAndLineage();
      } else {
        setFeedback({
          tone: 'error',
          message: err instanceof Error ? err.message : 'Failed to dismiss recommendation.',
        });
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const toggleProposal = (id: number) => {
    setExpandedProposals((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const skills = skillsData?.skills ?? [];
  const counts = skillsData?.summary;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-mono text-violet-600 dark:text-violet-400">
            Adaptive Learning Engine
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Evidence-driven progression & roadmap review
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Review how your verified assessments and supporting interviews shape your skill states.
            Roadmaps never change automatically — every adaptation requires your explicit approval.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={evaluating || sessionExpired}
            onClick={() => void handleEvaluate()}
            className="px-4 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-xs sm:text-sm font-medium text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            {evaluating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>{evaluating ? 'Checking...' : 'Check for Updates'}</span>
          </button>
          <button
            type="button"
            disabled={skillsLoading || recsLoading}
            onClick={() => void refreshAll()}
            className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors"
            title="Refresh adaptive data"
          >
            <RefreshCw className={`w-4 h-4 ${skillsLoading || recsLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Session expired notice */}
      {sessionExpired && (
        <div
          role="alert"
          className="px-4 py-3.5 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-sm text-amber-800 dark:text-amber-200 flex items-center gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Your session has expired. Please sign out and sign in again to continue.</span>
        </div>
      )}

      {/* Action feedback banner */}
      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs sm:text-sm flex items-start justify-between gap-3 ${
            feedback.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
              : feedback.tone === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
                : feedback.tone === 'error'
                  ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300'
                  : 'border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-200'
          }`}
        >
          <span className="leading-relaxed">{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ─── Section 1: Pending Adaptive Recommendations ─── */}
      <section aria-labelledby="adaptive-recs-heading" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2
              id="adaptive-recs-heading"
              className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              Pending Roadmap Recommendations
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Deterministic review queue · optional AI wording polish stays off by default
            </p>
          </div>
          {!recsLoading && (
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {recommendations.length} pending
            </span>
          )}
        </div>

        {recsLoading ? (
          <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl p-8 flex items-center justify-center gap-2.5 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-violet-600 dark:text-violet-400" />
            <span>Loading pending recommendations...</span>
          </div>
        ) : recsError ? (
          <div
            role="alert"
            className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 rounded-xl p-5 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
          >
            <span>{recsError}</span>
            <button
              type="button"
              onClick={() => void loadRecommendationsAndLineage()}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-red-200 dark:border-red-500/40 text-xs font-medium shrink-0"
            >
              Retry
            </button>
          </div>
        ) : recommendations.length === 0 ? (
          <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {activeRoadmapId
                    ? 'Your active roadmap is up to date'
                    : 'No active roadmap yet'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeRoadmapId
                    ? 'Complete additional skill assessments or mock interviews to generate new evidence-based suggestions.'
                    : 'Run the Diagnostic Intake to create your first roadmap before adaptive suggestions can appear.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(activeRoadmapId ? 'assessments' : 'onboarding')}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center"
            >
              {activeRoadmapId ? 'Take Assessment' : 'Start Diagnostic'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {recommendations.map((rec) => {
              const p = rec.proposal || {};
              const isExpanded = Boolean(expandedProposals[rec.id]);
              const isConfirming = confirmAction?.id === rec.id;
              const isBusy = busyActionId === rec.id;
              const addedTasks = p.addedTasks ?? [];
              const modifiedTasks = p.modifiedTasks ?? [];
              const deprioritizedTasks = p.deprioritizedTasks ?? [];
              const evidenceSummary = p.evidenceSummary ?? [];
              const affectedSkills = p.affectedSkills ?? [];

              return (
                <article
                  key={rec.id}
                  className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4 shadow-xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full border text-[11px] font-semibold bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30">
                          {getTriggerLabel(rec.triggerType)}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          Base Roadmap v{rec.baseRoadmapId} · {formatDate(rec.createdAt)}
                        </span>
                        {typeof p.preservedCompletedCount === 'number' &&
                          p.preservedCompletedCount > 0 && (
                            <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              {p.preservedCompletedCount} completed locked
                            </span>
                          )}
                      </div>
                      <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                        {p.changeSummary || 'Proposed roadmap adjustment'}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleProposal(rec.id)}
                      className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1 shrink-0 self-start"
                    >
                      {isExpanded ? 'Hide Changes' : 'Review Changes'}
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  {p.rationale && (
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {p.rationale}
                    </p>
                  )}

                  {affectedSkills.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                        Affected skills:
                      </span>
                      {affectedSkills.map((sk) => (
                        <span
                          key={sk}
                          className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                        >
                          {sk}
                        </span>
                      ))}
                    </div>
                  )}

                  {evidenceSummary.length > 0 && (
                    <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-1">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Evidence Basis
                      </div>
                      <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                        {evidenceSummary.map((line, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="text-violet-500 mt-1">•</span>
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Expanded proposed diff */}
                  {isExpanded && (
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3 text-xs">
                      {addedTasks.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                            Added Tasks ({addedTasks.length})
                          </div>
                          {addedTasks.map((t) => (
                            <div
                              key={t.id}
                              className="p-3 rounded-lg border border-emerald-200/80 dark:border-emerald-500/20 bg-emerald-50/50 dark:bg-emerald-500/5 space-y-0.5"
                            >
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                Week {t.weekNumber}: {t.title} ({t.estimatedHours}h · {t.category})
                              </div>
                              <p className="text-slate-600 dark:text-slate-400">{t.detail}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {modifiedTasks.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="font-semibold text-cyan-700 dark:text-cyan-300">
                            Upgraded Tasks ({modifiedTasks.length})
                          </div>
                          {modifiedTasks.map((t) => (
                            <div
                              key={t.id}
                              className="p-3 rounded-lg border border-cyan-200/80 dark:border-cyan-500/20 bg-cyan-50/50 dark:bg-cyan-500/5 space-y-0.5"
                            >
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                Week {t.weekNumber}: {t.title} ({t.estimatedHours}h · {t.category})
                              </div>
                              {t.previousTitle && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-through">
                                  {t.previousTitle}
                                </p>
                              )}
                              <p className="text-slate-600 dark:text-slate-400">{t.detail}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {deprioritizedTasks.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="font-semibold text-amber-700 dark:text-amber-300">
                            Compressed / Optional ({deprioritizedTasks.length})
                          </div>
                          {deprioritizedTasks.map((t) => (
                            <div
                              key={t.id}
                              className="p-3 rounded-lg border border-amber-200/80 dark:border-amber-500/20 bg-amber-50/50 dark:bg-amber-500/5"
                            >
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                Week {t.weekNumber}: {t.title}
                              </div>
                              <p className="text-slate-600 dark:text-slate-400 tabular-nums">
                                {t.previousHours ?? '—'}h → {t.estimatedHours}h
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {p.repaceRequested && (
                        <div className="p-3 rounded-lg border border-violet-200/80 dark:border-violet-500/20 bg-violet-50/50 dark:bg-violet-500/5 text-slate-700 dark:text-slate-300">
                          Rebalances incomplete weeks within your{' '}
                          <span className="font-mono font-semibold">
                            {p.weeklyHoursBudget ?? 'target'}h/week
                          </span>{' '}
                          budget without altering completed tasks.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Explicit Confirmation Panel or Action Buttons */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                    {isConfirming ? (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700">
                        <p className="text-xs text-slate-700 dark:text-slate-200">
                          {confirmAction?.type === 'apply'
                            ? 'Apply this deterministic update and create a new roadmap version? All completed milestones and timestamps stay preserved.'
                            : 'Dismiss this recommendation? It stays hidden until new relevant evidence is recorded.'}
                        </p>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmAction(null)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void (confirmAction?.type === 'apply'
                                ? handleConfirmApply(rec.id)
                                : handleConfirmDismiss(rec.id))
                            }
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-50 ${
                              confirmAction?.type === 'apply'
                                ? 'bg-violet-600 hover:bg-violet-700'
                                : 'bg-slate-700 hover:bg-slate-800'
                            }`}
                          >
                            {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            {confirmAction?.type === 'apply'
                              ? 'Confirm Apply'
                              : 'Confirm Dismiss'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                          <Info className="w-3.5 h-3.5 shrink-0" />
                          Deterministic apply (AI polish off) · creates a new versioned snapshot
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busyActionId !== null}
                            onClick={() => setConfirmAction({ id: rec.id, type: 'dismiss' })}
                            className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors"
                          >
                            Dismiss
                          </button>
                          <button
                            type="button"
                            disabled={busyActionId !== null}
                            onClick={() => {
                              setExpandedProposals((prev) => ({ ...prev, [rec.id]: true }));
                              setConfirmAction({ id: rec.id, type: 'apply' });
                            }}
                            className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-xs font-medium text-white transition-colors"
                          >
                            Review & Apply
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ─── Section 2: Skill Progression Classification ─── */}
      <section aria-labelledby="skill-prog-heading" className="space-y-4">
        <div className="space-y-1">
          <h2
            id="skill-prog-heading"
            className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100"
          >
            Skill Progression
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Verified quiz assessments remain distinct from supporting interview signals (0.6× weight).
            Interview results alone never unlock mastery.
          </p>
        </div>

        {/* Summary Counts Strip */}
        {counts && skills.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {(
              [
                ['mastered', counts.mastered],
                ['improving', counts.improving],
                ['steady', counts.steady],
                ['declining', counts.declining],
                ['persistent_weakness', counts.persistentWeakness],
                ['needs_verification', counts.needsVerification],
              ] as const
            ).map(([stateKey, count]) => {
              const meta = getProgressionMeta(stateKey);
              return (
                <div
                  key={stateKey}
                  className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-3 flex items-center justify-between gap-2"
                >
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 truncate">
                    {meta.label}
                  </span>
                  <span className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {count}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {skillsLoading ? (
          <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl p-8 flex items-center justify-center gap-2.5 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-violet-600 dark:text-violet-400" />
            <span>Loading skill progression...</span>
          </div>
        ) : skillsError ? (
          <div
            role="alert"
            className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 rounded-xl p-5 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
          >
            <span>{skillsError}</span>
            <button
              type="button"
              onClick={() => void loadSkills()}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-red-200 dark:border-red-500/40 text-xs font-medium shrink-0"
            >
              Retry
            </button>
          </div>
        ) : skills.length === 0 ? (
          <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No skill evidence recorded yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Complete a skill assessment or mock interview to build real evidence. No placeholder
              scores or mastery claims are displayed.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('assessments')}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white"
              >
                Take Skill Assessment
              </button>
              <button
                type="button"
                onClick={() => onNavigate('interviews')}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Practice Interview
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {skills.map((skill) => {
              const meta = getProgressionMeta(skill.state);
              return (
                <div
                  key={skill.skillKey}
                  className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-3 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {skill.skillName}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {getEvidenceBasisLabel(skill.evidenceBasis)}
                        {skill.maxDifficulty ? ` · ${skill.maxDifficulty}` : ''}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold inline-flex items-center gap-1.5 shrink-0 ${meta.badgeClass}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                      {meta.label}
                    </span>
                  </div>

                  {/* Distinct Verified vs Supporting vs Weighted Scores */}
                  <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 p-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Quiz Avg</div>
                      <div className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {skill.assessmentAvg !== null ? `${skill.assessmentAvg}%` : '—'}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                        n={skill.assessmentCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 p-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Interview</div>
                      <div className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {skill.interviewAvg !== null ? `${skill.interviewAvg}%` : '—'}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                        n={skill.interviewCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 p-2">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Weighted</div>
                      <div className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {skill.weightedScore !== null ? `${skill.weightedScore}%` : '—'}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                        {skill.deltaPoints !== null
                          ? `${skill.deltaPoints > 0 ? '+' : ''}${skill.deltaPoints} pt`
                          : '—'}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed flex-1">
                    {skill.confidenceNote}
                  </p>

                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span>
                      {skill.lowSingleSignal
                        ? 'Needs confirming check'
                        : `Self: ${skill.selfReportedLevel ?? '—'}%`}
                    </span>
                    <span>{formatDate(skill.lastEventAt)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ─── Section 3: Roadmap Version Lineage ─── */}
      <section aria-labelledby="roadmap-lineage-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2
              id="roadmap-lineage-heading"
              className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <GitBranch className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              <span>Roadmap Version Lineage</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Immutable version chain showing diagnosis origins and subsequent mentor,
              customization, or adaptive updates
            </p>
          </div>
          {activeRoadmapId && (
            <button
              type="button"
              onClick={() => onNavigate('roadmap')}
              className="text-xs font-medium text-blue-600 dark:text-cyan-400 hover:underline shrink-0"
            >
              Open Roadmap
            </button>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs">
          {lineageLoading ? (
            <div className="py-6 flex items-center justify-center gap-2.5 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-cyan-600 dark:text-cyan-400" />
              <span>Loading version lineage...</span>
            </div>
          ) : lineageError ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">{lineageError}</p>
          ) : lineage.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No roadmap version history exists yet. Generate a roadmap from Diagnostic Intake to
              start tracking versions and adaptations.
            </p>
          ) : (
            <ol className="relative border-l border-slate-200 dark:border-slate-700 ml-2.5 space-y-5 pl-6">
              {lineage.map((node) => {
                const reason = node.adaptationReason as
                  | {
                      rationale?: string;
                      preservedCompletedCount?: number;
                      addedTasksCount?: number;
                      modifiedTasksCount?: number;
                      deprioritizedTasksCount?: number;
                      affectedSkills?: string[];
                    }
                  | null;
                const badgeCls = SOURCE_BADGE[node.source] ?? SOURCE_BADGE.diagnosis;

                return (
                  <li key={node.id} className="relative">
                    <span
                      className={`absolute -left-[31px] top-1.5 w-2.5 h-2.5 rounded-full ring-4 ring-white dark:ring-slate-900 ${
                        node.isActive
                          ? 'bg-violet-600 dark:bg-violet-400'
                          : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {node.title}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          v{node.id}
                        </span>
                        {node.parentRoadmapId !== null && (
                          <span className="text-[11px] font-mono text-slate-400">
                            from v{node.parentRoadmapId}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold capitalize ${badgeCls}`}
                        >
                          {node.source}
                        </span>
                        {node.isActive && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Active
                          </span>
                        )}
                        <span className="text-[11px] font-mono text-slate-400 ml-auto">
                          {formatDate(node.createdAt)}
                        </span>
                      </div>

                      {node.changeSummary && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {node.changeSummary}
                        </p>
                      )}

                      {reason && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-0.5">
                          {typeof reason.addedTasksCount === 'number' && reason.addedTasksCount > 0 && (
                            <span>+{reason.addedTasksCount} added</span>
                          )}
                          {typeof reason.modifiedTasksCount === 'number' &&
                            reason.modifiedTasksCount > 0 && (
                              <span>~{reason.modifiedTasksCount} upgraded</span>
                            )}
                          {typeof reason.deprioritizedTasksCount === 'number' &&
                            reason.deprioritizedTasksCount > 0 && (
                              <span>-{reason.deprioritizedTasksCount} compressed</span>
                            )}
                          {typeof reason.preservedCompletedCount === 'number' && (
                            <span className="text-emerald-700 dark:text-emerald-300">
                              {reason.preservedCompletedCount} completed preserved
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}
