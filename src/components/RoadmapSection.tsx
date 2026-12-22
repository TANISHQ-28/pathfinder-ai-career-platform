import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  FolderGit2,
  History,
  Loader2,
  MessageSquare,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  CareerAnalysis,
  DiagnosticProfile,
  MilestoneStatus,
  SavedRoadmapDetail,
  SavedRoadmapSummary,
} from '../types';

interface RoadmapSectionProps {
  profile: DiagnosticProfile | null;
  analysis: CareerAnalysis | null;
  completedIds: string[];
  milestoneStatuses?: Record<string, MilestoneStatus>;
  onUpdateMilestoneStatus?: (weekNumber: number, status: MilestoneStatus) => void;
  onToggleComplete: (id: string) => void;
  onResetProgress: () => void;
  onStartDiagnostic: () => void;
  onAskMentor: (prompt: string) => void;
  onCustomizeRoadmap: (instruction: string) => Promise<boolean>;
  isCustomizing: boolean;
  customizeError: string | null;
  lastUpdateBanner: {
    summary: string;
    source: 'mentor' | 'roadmap' | 'adaptive';
    unseen: boolean;
  } | null;
  onDismissUpdateBanner: () => void;
  roadmapHistoryVersion?: number;
  onActivateSavedRoadmap?: (roadmap: SavedRoadmapDetail) => void;
}

type TaskFilter = 'all' | 'remaining' | 'completed';

const QUICK_TWEAKS = [
  'Make Week 1–2 more basic and beginner-friendly',
  'Skip basics I already know and go faster',
  'Focus more on practical Data Science & AI projects',
  'Make the weekly pace lighter and more flexible',
];

export function RoadmapSection({
  profile,
  analysis,
  completedIds,
  milestoneStatuses = {},
  onUpdateMilestoneStatus,
  onToggleComplete,
  onResetProgress,
  onStartDiagnostic,
  onAskMentor,
  onCustomizeRoadmap,
  isCustomizing,
  customizeError,
  lastUpdateBanner,
  onDismissUpdateBanner,
  roadmapHistoryVersion = 0,
  onActivateSavedRoadmap,
}: RoadmapSectionProps) {
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [collapsedWeeks, setCollapsedWeeks] = useState<Record<number, boolean>>({});
  const [tweakInput, setTweakInput] = useState('');
  const [savedRoadmaps, setSavedRoadmaps] = useState<SavedRoadmapSummary[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [activatingId, setActivatingId] = useState<number | null>(null);

  const loadSavedRoadmaps = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await apiFetch('/api/roadmaps');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Failed to load saved roadmaps (${res.status})`);
      }
      setSavedRoadmaps(Array.isArray(data.roadmaps) ? (data.roadmaps as SavedRoadmapSummary[]) : []);
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : 'Unable to load previously generated roadmaps.'
      );
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSavedRoadmaps();
  }, [loadSavedRoadmaps, roadmapHistoryVersion]);

  const handleLoadRoadmap = async (roadmapId: number) => {
    if (!onActivateSavedRoadmap) return;
    setActivatingId(roadmapId);
    setHistoryError(null);
    try {
      const res = await apiFetch(`/api/roadmaps/${roadmapId}/activate`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.roadmap) {
        throw new Error(data.error || `Could not load roadmap (${res.status})`);
      }
      onActivateSavedRoadmap(data.roadmap as SavedRoadmapDetail);
      setHistoryOpen(false);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Could not activate saved roadmap.');
    } finally {
      setActivatingId(null);
    }
  };

  const renderSavedRoadmapsCard = () => (
    <div className="border border-slate-200 bg-white rounded-xl overflow-hidden shadow-xs">
      <button
        type="button"
        onClick={() => setHistoryOpen((prev) => !prev)}
        className="w-full px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors text-left"
      >
        <span className="flex items-center gap-2.5 text-sm font-semibold text-slate-900">
          <History className="w-4 h-4 text-blue-600 shrink-0" />
          Saved Roadmaps
          <span className="text-xs font-mono font-normal text-slate-500">
            ({savedRoadmaps.length})
          </span>
        </span>
        {historyOpen ? (
          <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
        )}
      </button>

      {historyOpen && (
        <div className="px-5 pb-4 pt-2 border-t border-slate-100 space-y-2.5">
          {historyLoading ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              Loading saved roadmaps...
            </div>
          ) : historyError ? (
            <div className="text-xs text-red-600 py-1">{historyError}</div>
          ) : savedRoadmaps.length === 0 ? (
            <p className="text-xs text-slate-500 py-1">
              No saved roadmaps yet. Run the Diagnostic Intake to generate and save your first roadmap.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {savedRoadmaps.map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-slate-900 truncate">
                        {item.title}
                      </span>
                      {item.isActive && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[10px] font-semibold text-blue-700">
                          Active
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium capitalize ${
                          item.source === 'adaptive'
                            ? 'bg-violet-50 border border-violet-200 text-violet-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.source}
                      </span>
                      {typeof item.parentRoadmapId === 'number' && (
                        <span className="text-[10px] font-mono text-slate-400">
                          from v{item.parentRoadmapId}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {item.completedTasks}/{item.totalTasks} tasks ({item.completionPct}%) ·{' '}
                      {item.totalWeeks} wks ·{' '}
                      {new Date(item.createdAt).toLocaleDateString()}
                    </div>
                    {item.changeSummary && (
                      <p className="text-xs text-slate-600 line-clamp-1">{item.changeSummary}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={item.isActive || activatingId !== null || !onActivateSavedRoadmap}
                    onClick={() => void handleLoadRoadmap(item.id)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 disabled:pointer-events-none text-xs font-medium text-slate-700 flex items-center gap-1.5 shrink-0 self-start sm:self-center transition-colors"
                  >
                    {activatingId === item.id && <Loader2 className="w-3 h-3 animate-spin" />}
                    {item.isActive ? 'Loaded' : 'Load Roadmap'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  const completedSet = useMemo(() => new Set(completedIds), [completedIds]);

  const progressStats = useMemo(() => {
    if (!analysis) {
      return {
        roadmapTotal: 0,
        roadmapDone: 0,
        projectTotal: 0,
        projectDone: 0,
        totalItems: 0,
        doneItems: 0,
        percent: 0,
        totalHours: 0,
        doneHours: 0,
      };
    }

    let roadmapTotal = 0;
    let roadmapDone = 0;
    let totalHours = 0;
    let doneHours = 0;

    for (const week of analysis.roadmap) {
      for (const task of week.tasks) {
        roadmapTotal += 1;
        totalHours += task.estimatedHours || 0;
        if (completedSet.has(task.id)) {
          roadmapDone += 1;
          doneHours += task.estimatedHours || 0;
        }
      }
    }

    let projectTotal = 0;
    let projectDone = 0;
    for (const proj of analysis.projects) {
      for (const ms of proj.milestones) {
        projectTotal += 1;
        if (completedSet.has(ms.id)) {
          projectDone += 1;
        }
      }
    }

    const totalItems = roadmapTotal + projectTotal;
    const doneItems = roadmapDone + projectDone;
    const percent = totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0;

    return {
      roadmapTotal,
      roadmapDone,
      projectTotal,
      projectDone,
      totalItems,
      doneItems,
      percent,
      totalHours,
      doneHours,
    };
  }, [analysis, completedSet]);

  const toggleWeek = (weekNum: number) => {
    setCollapsedWeeks((prev) => ({ ...prev, [weekNum]: !prev[weekNum] }));
  };

  if (!analysis || !profile) {
    return (
      <div className="max-w-xl mx-auto my-8 space-y-5">
        <div className="border border-slate-200 bg-white rounded-xl p-10 text-center space-y-5 shadow-xs">
          <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center mx-auto">
            <CheckSquare className="w-6 h-6 text-blue-600" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-slate-900">Your Personalized Roadmap Awaits</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Run the Diagnostic Intake first to generate a week-by-week execution checklist scoped to
              your weekly hours and 2 portfolio projects targeting your exact skill gaps.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartDiagnostic}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-sm font-medium text-white transition-colors"
          >
            Start Diagnostic Intake
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
        {savedRoadmaps.length > 0 && renderSavedRoadmapsCard()}
      </div>
    );
  }

  const targetRolesLabel =
    Array.isArray(profile.targetRoles) && profile.targetRoles.length > 0
      ? profile.targetRoles.join(', ')
      : profile.targetRole || 'Your Target Track';

  return (
    <div className="space-y-10">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-slate-200 pb-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
            <span className="text-blue-600">03. Interactive Roadmap & Projects</span>
            <span aria-hidden="true">·</span>
            <span>{targetRolesLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{analysis.roadmap.length} weeks</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Your Week-by-Week Action Plan & Portfolio Projects
          </h1>
          <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed">
            Check off tasks and project milestones as you finish them. Everything is sized to your{' '}
            <span className="font-mono tabular-nums text-slate-900">{profile.weeklyHours} hrs/wk</span>{' '}
            schedule and saved automatically to your account.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetProgress}
          disabled={progressStats.doneItems === 0}
          className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start lg:self-end"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Checkboxes
        </button>
      </div>

      {/* Live Update Confirmation Banner */}
      {lastUpdateBanner && (
        <div
          role="status"
          className="px-4 py-3.5 rounded-xl border border-emerald-200 bg-emerald-50 flex items-start sm:items-center justify-between gap-4"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-xs sm:text-sm text-emerald-900 leading-relaxed">
              <span className="font-semibold">
                {lastUpdateBanner.source === 'mentor'
                  ? 'Updated live from Career Mentor:'
                  : lastUpdateBanner.source === 'adaptive'
                    ? 'Updated via Adaptive Learning:'
                    : 'Roadmap customized:'}
              </span>{' '}
              {lastUpdateBanner.summary}
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissUpdateBanner}
            aria-label="Dismiss update notification"
            className="p-1 rounded-md text-emerald-700 hover:text-emerald-900 hover:bg-emerald-100 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Saved Roadmaps History Switcher */}
      {renderSavedRoadmapsCard()}

      {/* Quick Customize Roadmap Input */}
      <div className="border border-slate-200 bg-white rounded-xl p-5 space-y-3.5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <label
            htmlFor="customize-roadmap-input"
            className="text-sm font-semibold text-slate-900 flex items-center gap-2"
          >
            <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
            Customize Roadmap
          </label>
          <span className="text-xs text-slate-500">
            Adjust difficulty, skip familiar topics, or shift project focus
          </span>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!tweakInput.trim() || isCustomizing) return;
            const ok = await onCustomizeRoadmap(tweakInput);
            if (ok) setTweakInput('');
          }}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            id="customize-roadmap-input"
            type="text"
            value={tweakInput}
            disabled={isCustomizing}
            onChange={(e) => setTweakInput(e.target.value)}
            placeholder="Want to tweak this plan? Tell the AI what to change..."
            className="flex-1 px-4 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-600 disabled:opacity-60 transition-colors"
          />
          <button
            type="submit"
            disabled={isCustomizing || !tweakInput.trim()}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:pointer-events-none text-sm font-medium text-white flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            {isCustomizing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Updating Plan...
              </>
            ) : (
              'Update Roadmap'
            )}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {QUICK_TWEAKS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={isCustomizing}
              onClick={async () => {
                setTweakInput(suggestion);
                const ok = await onCustomizeRoadmap(suggestion);
                if (ok) setTweakInput('');
              }}
              className="px-3 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:border-blue-400 hover:text-blue-700 text-xs text-slate-600 transition-colors disabled:opacity-40"
            >
              {suggestion}
            </button>
          ))}
        </div>

        {customizeError && (
          <div role="alert" className="text-xs text-red-600">
            {customizeError}
          </div>
        )}
      </div>

      {/* Live Progress Bar Container */}
      <div className="border border-slate-200 bg-white rounded-xl p-6 space-y-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-mono text-slate-500">Live Execution Progress</div>
            <div className="flex items-baseline gap-3">
              <span className="text-3xl font-mono font-semibold text-slate-900 tabular-nums">
                {progressStats.percent}%
              </span>
              <span className="text-sm text-slate-600 tabular-nums">
                {progressStats.doneItems} of {progressStats.totalItems} items completed
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-mono text-slate-500 tabular-nums">
            <span>
              Weekly Tasks:{' '}
              <strong className="text-slate-900">
                {progressStats.roadmapDone}/{progressStats.roadmapTotal}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>
              Project Milestones:{' '}
              <strong className="text-slate-900">
                {progressStats.projectDone}/{progressStats.projectTotal}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>
              Hours Logged:{' '}
              <strong className="text-slate-900">
                {progressStats.doneHours}/{progressStats.totalHours}h
              </strong>
            </span>
          </div>
        </div>

        {/* Live Animated Progress Track */}
        <div
          role="progressbar"
          aria-valuenow={progressStats.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Overall roadmap completion"
          className="h-2.5 w-full bg-slate-200 rounded-full overflow-hidden"
        >
          <div
            className="h-full w-full bg-blue-600 rounded-full origin-left transition-transform duration-300 ease-out"
            style={{ transform: `scaleX(${progressStats.percent / 100})` }}
          />
        </div>
      </div>

      {/* Section A: Week-by-Week Interactive Checklist */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900">Weekly Learning Schedule</h2>

          <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg self-start sm:self-auto">
            {(
              [
                { id: 'all', label: 'All Tasks' },
                { id: 'remaining', label: 'Remaining' },
                { id: 'completed', label: 'Completed' },
              ] as { id: TaskFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {analysis.roadmap.map((week) => {
            const weekDoneCount = week.tasks.filter((t) => completedSet.has(t.id)).length;
            const weekAllDone = weekDoneCount === week.tasks.length && week.tasks.length > 0;
            const isCollapsed = !!collapsedWeeks[week.weekNumber];

            const visibleTasks = week.tasks.filter((t) => {
              if (filter === 'remaining') return !completedSet.has(t.id);
              if (filter === 'completed') return completedSet.has(t.id);
              return true;
            });

            if (filter !== 'all' && visibleTasks.length === 0) {
              return null;
            }

            return (
              <div
                key={week.weekNumber}
                className="border border-slate-200 bg-white rounded-xl overflow-hidden shadow-xs"
              >
                {/* Week Header */}
                <button
                  type="button"
                  onClick={() => toggleWeek(week.weekNumber)}
                  className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
                      <span className={weekAllDone ? 'text-emerald-700 font-semibold' : 'text-blue-600 font-medium'}>
                        Week {String(week.weekNumber).padStart(2, '0')}
                      </span>
                      {week.phase && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-700">{week.phase}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{week.focusArea}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{week.estimatedHours} hrs est.</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 truncate">{week.title}</h3>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <span
                      className={`text-xs font-mono tabular-nums ${
                        weekAllDone ? 'text-emerald-700 font-medium' : 'text-slate-500'
                      }`}
                    >
                      {weekDoneCount}/{week.tasks.length} done
                    </span>
                    {isCollapsed ? (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {!isCollapsed && (
                  <div className="border-t border-slate-200">
                    {/* Milestone Outcome Line + Explicit Status Control */}
                    <div className="px-5 sm:px-6 py-3 bg-slate-50 border-b border-slate-200 text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-mono text-slate-500">Milestone Outcome:</span>
                          <span className="text-slate-800">{week.milestoneOutcome}</span>
                        </div>
                        {week.learningObjective && (
                          <div className="text-xs text-slate-600">
                            <span className="font-medium text-slate-700">Objective:</span>{' '}
                            {week.learningObjective}
                          </div>
                        )}
                        {Array.isArray(week.prerequisites) && week.prerequisites.length > 0 && (
                          <div className="text-[11px] text-slate-500">
                            <span className="font-medium">Prerequisites:</span>{' '}
                            {week.prerequisites.join(', ')}
                          </div>
                        )}
                      </div>
                      {onUpdateMilestoneStatus && (
                        <select
                          aria-label={`Week ${week.weekNumber} milestone status`}
                          value={
                            milestoneStatuses[String(week.weekNumber)] ??
                            (weekAllDone
                              ? 'completed'
                              : weekDoneCount > 0
                                ? 'in_progress'
                                : 'not_started')
                          }
                          onChange={(e) =>
                            onUpdateMilestoneStatus(
                              week.weekNumber,
                              e.target.value as MilestoneStatus
                            )
                          }
                          className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-blue-600 shrink-0"
                        >
                          <option value="not_started">Not Started</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                        </select>
                      )}
                    </div>

                    {/* Task Rows */}
                    <ul className="divide-y divide-slate-100">
                      {visibleTasks.map((task) => {
                        const checked = completedSet.has(task.id);
                        return (
                          <li
                            key={task.id}
                            className="px-5 sm:px-6 py-4 flex items-start justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                          >
                            <label className="flex items-start gap-3.5 cursor-pointer flex-1 min-w-0">
                              <span className="pt-0.5 shrink-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => onToggleComplete(task.id)}
                                  className="sr-only"
                                />
                                <span
                                  aria-hidden="true"
                                  className={`w-5 h-5 rounded flex items-center justify-center border transition-colors ${
                                    checked
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'bg-white border-slate-300 hover:border-blue-500'
                                  }`}
                                >
                                  {checked && <Check className="w-3.5 h-3.5 stroke-[2.75]" />}
                                </span>
                              </span>

                              <span className="space-y-1 min-w-0">
                                <span
                                  className={`block text-sm font-medium transition-colors ${
                                    checked
                                      ? 'text-slate-400 line-through'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {task.title}
                                </span>
                                <span className="block text-xs sm:text-sm text-slate-600 leading-relaxed">
                                  {task.detail}
                                </span>
                                {(task.whyItMatters || task.practiceMethod || task.successCriteria || task.nextStep) && (
                                  <span className="block pt-1 space-y-0.5 text-xs text-slate-600">
                                    {task.whyItMatters && (
                                      <span className="block">
                                        <strong className="font-medium text-slate-700">Why:</strong>{' '}
                                        {task.whyItMatters}
                                      </span>
                                    )}
                                    {task.practiceMethod && (
                                      <span className="block">
                                        <strong className="font-medium text-slate-700">Practice:</strong>{' '}
                                        {task.practiceMethod}
                                      </span>
                                    )}
                                    {task.successCriteria && (
                                      <span className="block">
                                        <strong className="font-medium text-slate-700">Done when:</strong>{' '}
                                        {task.successCriteria}
                                      </span>
                                    )}
                                    {task.nextStep && (
                                      <span className="block">
                                        <strong className="font-medium text-slate-700">Next:</strong>{' '}
                                        {task.nextStep}
                                      </span>
                                    )}
                                  </span>
                                )}
                                <span className="flex items-center gap-2 text-xs font-mono text-slate-500 pt-0.5">
                                  <span>{task.category}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">{task.estimatedHours} hrs</span>
                                </span>
                              </span>
                            </label>

                            <button
                              type="button"
                              onClick={() =>
                                onAskMentor(
                                  `Help me execute this Week ${week.weekNumber} task: "${task.title}". Give me a concrete step-by-step plan and common pitfalls to avoid.`
                                )
                              }
                              className="px-3 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                              title="Ask Career Mentor about this task"
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                              <span className="hidden sm:inline">Ask Mentor</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}

          {filter !== 'all' &&
            analysis.roadmap.every((week) =>
              week.tasks.every((t) =>
                filter === 'remaining' ? completedSet.has(t.id) : !completedSet.has(t.id)
              )
            ) && (
              <div className="border border-slate-200 bg-white rounded-xl p-8 text-center text-sm text-slate-500 shadow-xs">
                {filter === 'remaining'
                  ? 'Every weekly task is completed. Check off your portfolio project milestones below or ask your mentor for next-level stretch goals.'
                  : 'No tasks completed yet. Click any task checkbox above to start tracking your momentum.'}
              </div>
            )}
        </div>
      </section>

      {/* Section B: 2 Tailored Portfolio Projects */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <FolderGit2 className="w-5 h-5 text-blue-600" />
            <h2 className="text-lg font-semibold text-slate-900">
              Tailored Portfolio Projects
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            2 practical builds engineered to close your specific skill gaps
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {analysis.projects.map((project, index) => {
            const doneMilestones = project.milestones.filter((m) =>
              completedSet.has(m.id)
            ).length;

            return (
              <article
                key={project.id}
                className="border border-slate-200 bg-white rounded-xl p-6 flex flex-col justify-between gap-6 shadow-xs"
              >
                <div className="space-y-5">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3 text-xs font-mono text-slate-500">
                      <span className="text-blue-600 font-medium">
                        Project 0{index + 1}
                      </span>
                      <span className="tabular-nums">
                        {doneMilestones}/{project.milestones.length} milestones shipped
                      </span>
                    </div>
                    <h3 className="text-xl font-semibold text-slate-900">{project.title}</h3>
                    <p className="text-sm text-slate-700 font-medium">{project.tagline}</p>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {project.problemStatement}
                    </p>
                  </div>

                  {/* Skill Gaps Closed & Tech Stack */}
                  <div className="space-y-3 pt-4 border-t border-slate-200 text-xs">
                    <div className="space-y-1">
                      <div className="text-slate-500 font-mono">Skill Gaps Closed</div>
                      <div className="text-amber-700 leading-relaxed">
                        {project.skillGapsClosed.join(' · ')}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-slate-500 font-mono">Recommended Stack</div>
                      <div className="font-mono text-slate-700 leading-relaxed">
                        {project.techStack.join(' · ')}
                      </div>
                    </div>
                  </div>

                  {/* Interactive Milestones Checklist */}
                  <div className="space-y-2.5 pt-4 border-t border-slate-200">
                    <div className="text-xs font-mono text-slate-500">Build Milestones</div>
                    <ul className="space-y-2">
                      {project.milestones.map((ms) => {
                        const checked = completedSet.has(ms.id);
                        return (
                          <li key={ms.id}>
                            <label className="flex items-start gap-3 cursor-pointer py-1 group">
                              <span className="pt-0.5 shrink-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => onToggleComplete(ms.id)}
                                  className="sr-only"
                                />
                                <span
                                  aria-hidden="true"
                                  className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                                    checked
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'bg-white border-slate-300 group-hover:border-blue-500'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3 stroke-[2.75]" />}
                                </span>
                              </span>
                              <span
                                className={`text-sm leading-snug transition-colors ${
                                  checked
                                    ? 'text-slate-400 line-through'
                                    : 'text-slate-700 group-hover:text-slate-900'
                                }`}
                              >
                                {ms.text}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  {/* Interview Pitch */}
                  <div className="pt-4 border-t border-slate-200 space-y-1">
                    <div className="text-xs font-mono text-slate-500">How to Pitch in Interviews</div>
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                      {project.portfolioPitch}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onAskMentor(
                      `Let's plan the architecture and first weekend MVP for my portfolio project "${project.title}". What folder structure, data schema, and deployment steps should I follow?`
                    )
                  }
                  className="w-full py-2.5 px-4 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 text-xs sm:text-sm font-medium text-slate-800 flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageSquare className="w-4 h-4 text-blue-600" />
                  Plan Architecture with Mentor
                </button>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
