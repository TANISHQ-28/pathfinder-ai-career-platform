import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  FileText,
  FolderGit2,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { DiagnosticProfile, ProjectStatus, UserProjectRecord } from '../types';

interface ProjectsSectionProps {
  profile: DiagnosticProfile | null;
}

export function ProjectsSection({ profile }: ProjectsSectionProps) {
  const [projects, setProjects] = useState<UserProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [recommending, setRecommending] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [bulletBusyId, setBulletBusyId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const loadProjects = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/projects');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to load projects.');
      setProjects((data.projects ?? []) as UserProjectRecord[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load projects.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  const handleRecommend = async () => {
    setRecommending(true);
    setError(null);
    try {
      const res = await apiFetch('/api/projects/recommend', {
        method: 'POST',
        body: JSON.stringify({
          targetRole:
            profile?.primaryCareerRole || profile?.targetRoles?.[0] || 'Software Engineer',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not generate project recommendations.');
      const added = (data.projects ?? []) as UserProjectRecord[];
      setProjects((prev) => [...added, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recommendation failed.');
    } finally {
      setRecommending(false);
    }
  };

  const handleUpdateProject = async (
    projectId: number,
    patch: { status?: ProjectStatus; checkedSteps?: string[] }
  ) => {
    setBusyId(projectId);
    setError(null);
    try {
      const res = await apiFetch(`/api/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not update project.');
      const updated = data.project as UserProjectRecord;
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStep = (project: UserProjectRecord, stepId: string) => {
    const exists = project.checkedSteps.includes(stepId);
    const nextSteps = exists
      ? project.checkedSteps.filter((id) => id !== stepId)
      : [...project.checkedSteps, stepId];
    void handleUpdateProject(project.id, {
      checkedSteps: nextSteps,
      status:
        project.status === 'not_started' && nextSteps.length > 0 ? 'in_progress' : project.status,
    });
  };

  const handleGenerateBullet = async (projectId: number) => {
    setBulletBusyId(projectId);
    setError(null);
    try {
      const res = await apiFetch(`/api/projects/${projectId}/resume-bullet`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not generate resume bullet.');
      const updated = data.project as UserProjectRecord;
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bullet generation failed.');
    } finally {
      setBulletBusyId(null);
    }
  };

  const handleDelete = async (projectId: number) => {
    try {
      await apiFetch(`/api/projects/${projectId}`, { method: 'DELETE' });
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
    } catch {
      setError('Could not remove project.');
    }
  };

  const filtered = projects.filter((p) => statusFilter === 'all' || p.status === statusFilter);

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-mono text-blue-600">Personalized Project Workspace</p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Build, track, and showcase portfolio projects
          </h1>
          <p className="text-sm text-slate-600">
            Every project targets your identified skill gaps and persists progress, deliverables,
            checklists, and resume bullets in PostgreSQL.
          </p>
        </div>

        <button
          type="button"
          disabled={recommending}
          onClick={() => void handleRecommend()}
          className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs sm:text-sm font-medium text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0 self-start lg:self-end"
        >
          {recommending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Plus className="w-4 h-4" />
          )}
          Recommend Gap-Closing Projects
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-xs sm:text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg w-fit">
        {(
          [
            { id: 'all', label: `All (${projects.length})` },
            {
              id: 'not_started',
              label: `Not Started (${projects.filter((p) => p.status === 'not_started').length})`,
            },
            {
              id: 'in_progress',
              label: `In Progress (${projects.filter((p) => p.status === 'in_progress').length})`,
            },
            {
              id: 'completed',
              label: `Completed (${projects.filter((p) => p.status === 'completed').length})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              statusFilter === tab.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          <span>Loading your project workspace...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <FolderGit2 className="w-7 h-7 text-slate-400 mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">No projects in this view yet</h2>
            <p className="text-sm text-slate-500">
              Generate tailored projects aligned with your target role and skill gaps.
            </p>
          </div>
          <button
            type="button"
            disabled={recommending}
            onClick={() => void handleRecommend()}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-sm font-medium text-white inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            Recommend 2 Projects
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
          {filtered.map((project) => {
            const pct =
              project.checklist.length > 0
                ? Math.round((project.checkedSteps.length / project.checklist.length) * 100)
                : 0;
            const statusLabel =
              project.status === 'completed'
                ? 'Completed'
                : project.status === 'in_progress'
                  ? 'In Progress'
                  : 'Not Started';
            const statusClass =
              project.status === 'completed'
                ? 'text-emerald-700'
                : project.status === 'in_progress'
                  ? 'text-blue-700'
                  : 'text-slate-500';

            return (
              <article
                key={project.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6 shadow-xs"
              >
                <div className="space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
                        <span className={`font-semibold ${statusClass}`}>{statusLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{project.difficulty}</span>
                        <span aria-hidden="true">·</span>
                        <span>{project.estimatedTime}</span>
                      </div>
                      <h2 className="text-xl font-semibold text-slate-900">{project.title}</h2>
                      <p className="text-sm text-slate-700">{project.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDelete(project.id)}
                      aria-label={`Delete ${project.title}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-2 text-xs sm:text-sm text-slate-600 border-t border-slate-100 pt-4">
                    <p>
                      <strong className="text-slate-900">Problem solved:</strong>{' '}
                      {project.problemSolved}
                    </p>
                    <p>
                      <strong className="text-slate-900">Skills &amp; stack:</strong>{' '}
                      <span className="font-mono text-xs">{project.skills.join(' · ')}</span>
                    </p>
                  </div>

                  {project.deliverables.length > 0 && (
                    <div className="space-y-1.5 border-t border-slate-100 pt-4">
                      <div className="text-xs font-mono text-slate-500">Expected Deliverables</div>
                      <ul className="space-y-1 text-xs sm:text-sm text-slate-700">
                        {project.deliverables.map((d, idx) => (
                          <li key={idx}>
                            <span className="font-mono text-slate-400 mr-2">0{idx + 1}.</span>
                            {d}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {project.checklist.length > 0 && (
                    <div className="space-y-2.5 border-t border-slate-100 pt-4">
                      <div className="flex items-center justify-between text-xs font-mono text-slate-500">
                        <span>Implementation Checklist</span>
                        <span className="tabular-nums">
                          {project.checkedSteps.length}/{project.checklist.length} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-600 rounded-full origin-left transition-transform duration-300"
                          style={{ transform: `scaleX(${pct / 100})` }}
                        />
                      </div>
                      <ul className="space-y-1.5">
                        {project.checklist.map((step) => {
                          const checked = project.checkedSteps.includes(step.id);
                          return (
                            <li key={step.id}>
                              <label className="flex items-start gap-2.5 cursor-pointer py-0.5 text-sm">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={busyId === project.id}
                                  onChange={() => handleToggleStep(project, step.id)}
                                  className="sr-only"
                                />
                                <span
                                  aria-hidden="true"
                                  className={`w-4 h-4 mt-0.5 rounded border flex items-center justify-center shrink-0 ${
                                    checked
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'bg-white border-slate-300'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3 stroke-[2.75]" />}
                                </span>
                                <span className={checked ? 'line-through text-slate-400' : 'text-slate-700'}>
                                  {step.text}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {project.extensions.length > 0 && (
                    <div className="space-y-1 border-t border-slate-100 pt-4 text-xs text-slate-600">
                      <div className="font-mono text-slate-500">Suggested Extensions</div>
                      <p>{project.extensions.join(' · ')}</p>
                    </div>
                  )}

                  {project.resumeBullet && (
                    <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs font-mono text-emerald-800">
                        <span className="inline-flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5" />
                          Resume Bullet Point
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(project.resumeBullet);
                            setCopiedId(project.id);
                            window.setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="font-sans font-medium text-emerald-700 hover:underline"
                        >
                          {copiedId === project.id ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <p className="text-xs sm:text-sm text-emerald-950 leading-relaxed">
                        {project.resumeBullet}
                      </p>
                    </div>
                  )}
                </div>

                {/* Action Bar */}
                <div className="flex flex-wrap items-center gap-2 pt-4 border-t border-slate-100">
                  {project.status === 'not_started' && (
                    <button
                      type="button"
                      disabled={busyId === project.id}
                      onClick={() =>
                        void handleUpdateProject(project.id, { status: 'in_progress' })
                      }
                      className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white inline-flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Start Project
                    </button>
                  )}

                  {project.status !== 'completed' ? (
                    <button
                      type="button"
                      disabled={busyId === project.id}
                      onClick={() =>
                        void handleUpdateProject(project.id, { status: 'completed' })
                      }
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-medium text-white inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Completed
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={bulletBusyId === project.id}
                      onClick={() => void handleGenerateBullet(project.id)}
                      className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-1.5"
                    >
                      {bulletBusyId === project.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {project.resumeBullet ? 'Refresh Resume Bullet' : 'Generate Resume Bullet'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
