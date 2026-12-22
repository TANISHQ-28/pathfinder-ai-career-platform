import { apiFetch } from './api';
import type {
  AdaptationTriggerType,
  AdaptiveRecommendationsResponse,
  ApplyAdaptationResponse,
  DismissAdaptationResponse,
  EvaluateAdaptationResponse,
  ProgressDashboardSummary,
  ProgressionState,
  RoadmapLineageResponse,
  SkillProgressionOverview,
} from '../types';

export class AdaptiveApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'AdaptiveApiError';
    this.status = status;
  }
}

export function isConflictError(err: unknown): boolean {
  return err instanceof AdaptiveApiError && err.status === 409;
}

export function isAuthError(err: unknown): boolean {
  return err instanceof AdaptiveApiError && err.status === 401;
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error
        : typeof data?.detail === 'string' && data.detail.trim()
          ? data.detail
          : `Request failed (${res.status}).`;
    throw new AdaptiveApiError(msg, res.status);
  }
  return data as T;
}

export function fetchAdaptiveSkills(): Promise<SkillProgressionOverview> {
  return requestJson<SkillProgressionOverview>('/api/adaptive/skills');
}

export function fetchAdaptiveRecommendations(
  includeResolved = false
): Promise<AdaptiveRecommendationsResponse> {
  const qs = includeResolved ? 'true' : 'false';
  return requestJson<AdaptiveRecommendationsResponse>(
    `/api/adaptive/recommendations?includeResolved=${qs}`
  );
}

export function evaluateAdaptiveRoadmap(): Promise<EvaluateAdaptationResponse> {
  return requestJson<EvaluateAdaptationResponse>('/api/adaptive/evaluate', {
    method: 'POST',
  });
}

/**
 * Always defaults `useAiPolish` to `false` so applying adaptations remains deterministic
 * unless explicitly requested by the user.
 */
export function applyAdaptiveRecommendation(
  adaptationId: number,
  useAiPolish = false
): Promise<ApplyAdaptationResponse> {
  return requestJson<ApplyAdaptationResponse>(
    `/api/adaptive/recommendations/${adaptationId}/apply`,
    {
      method: 'POST',
      body: JSON.stringify({ useAiPolish }),
    }
  );
}

export function dismissAdaptiveRecommendation(
  adaptationId: number
): Promise<DismissAdaptationResponse> {
  return requestJson<DismissAdaptationResponse>(
    `/api/adaptive/recommendations/${adaptationId}/dismiss`,
    {
      method: 'POST',
    }
  );
}

export function fetchRoadmapLineage(roadmapId: number): Promise<RoadmapLineageResponse> {
  return requestJson<RoadmapLineageResponse>(`/api/adaptive/roadmaps/${roadmapId}/lineage`);
}

export interface ProgressionBadgeMeta {
  label: string;
  badgeClass: string;
  dotClass: string;
}

export function getProgressionMeta(state: ProgressionState): ProgressionBadgeMeta {
  switch (state) {
    case 'mastered':
      return {
        label: 'Mastered',
        badgeClass:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
        dotClass: 'bg-emerald-500',
      };
    case 'improving':
      return {
        label: 'Improving',
        badgeClass:
          'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-500/10 dark:text-cyan-300 dark:border-cyan-500/30',
        dotClass: 'bg-cyan-500',
      };
    case 'steady':
      return {
        label: 'Steady',
        badgeClass:
          'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/30',
        dotClass: 'bg-blue-500',
      };
    case 'declining':
      return {
        label: 'Declining',
        badgeClass:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
        dotClass: 'bg-amber-500',
      };
    case 'persistent_weakness':
      return {
        label: 'Persistent Weakness',
        badgeClass:
          'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
        dotClass: 'bg-red-500',
      };
    case 'needs_verification':
    default:
      return {
        label: 'Needs Verification',
        badgeClass:
          'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        dotClass: 'bg-slate-400',
      };
  }
}

export function getTriggerLabel(trigger: AdaptationTriggerType): string {
  switch (trigger) {
    case 'add_practice':
      return 'Add Practice';
    case 'advance_topic':
      return 'Advance Topic';
    case 'add_revision':
      return 'Add Revision';
    case 'deprioritize':
      return 'Compress / Deprioritize';
    case 'repace':
      return 'Rebalance Pacing';
    case 'mixed':
    default:
      return 'Combined Adaptation';
  }
}

export interface NormalizedSupportingProgress {
  supportingEvidenceWeightedAvg: number | null;
  interviewCompetencyCount: number;
  masteredSkillsCount: number;
  persistentWeaknessesCount: number;
  pendingAdaptationsCount: number;
  hasAnySupportingField: boolean;
}

/**
 * Safely extract optional Phase 2.2C progress fields without failing on older API payloads.
 */
export function normalizeSupportingProgress(
  summary: Partial<ProgressDashboardSummary> | null | undefined
): NormalizedSupportingProgress {
  if (!summary || typeof summary !== 'object') {
    return {
      supportingEvidenceWeightedAvg: null,
      interviewCompetencyCount: 0,
      masteredSkillsCount: 0,
      persistentWeaknessesCount: 0,
      pendingAdaptationsCount: 0,
      hasAnySupportingField: false,
    };
  }
  const hasAny =
    summary.supportingEvidenceWeightedAvg !== undefined ||
    summary.interviewCompetencyCount !== undefined ||
    summary.masteredSkillsCount !== undefined ||
    summary.persistentWeaknessesCount !== undefined ||
    summary.pendingAdaptationsCount !== undefined;

  return {
    supportingEvidenceWeightedAvg:
      typeof summary.supportingEvidenceWeightedAvg === 'number'
        ? summary.supportingEvidenceWeightedAvg
        : null,
    interviewCompetencyCount:
      typeof summary.interviewCompetencyCount === 'number' ? summary.interviewCompetencyCount : 0,
    masteredSkillsCount:
      typeof summary.masteredSkillsCount === 'number' ? summary.masteredSkillsCount : 0,
    persistentWeaknessesCount:
      typeof summary.persistentWeaknessesCount === 'number' ? summary.persistentWeaknessesCount : 0,
    pendingAdaptationsCount:
      typeof summary.pendingAdaptationsCount === 'number' ? summary.pendingAdaptationsCount : 0,
    hasAnySupportingField: hasAny,
  };
}
