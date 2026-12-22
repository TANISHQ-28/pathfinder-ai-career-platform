import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AssessmentAttemptRecord, DiagnosticProfile } from '../types';

interface AssessmentsSectionProps {
  profile: DiagnosticProfile | null;
  initialTopic?: string | null;
  initialRole?: string | null;
  onClearPreset?: () => void;
}

const SUGGESTED_TOPICS = [
  'SQL',
  'Python',
  'JavaScript & TypeScript',
  'React & Frontend UI',
  'API Development',
  'Statistics & Probability',
  'Machine Learning',
  'System Design',
  'Docker & Deployment',
];

export function AssessmentsSection({
  profile,
  initialTopic,
  initialRole,
  onClearPreset,
}: AssessmentsSectionProps) {
  const defaultRole =
    initialRole || profile?.primaryCareerRole || profile?.targetRoles?.[0] || 'Software Engineer';

  const [topic, setTopic] = useState(initialTopic || 'SQL');
  const [targetRole, setTargetRole] = useState(defaultRole);
  const [difficulty, setDifficulty] = useState<'Beginner' | 'Intermediate' | 'Advanced'>(
    'Intermediate'
  );

  const [attempts, setAttempts] = useState<AssessmentAttemptRecord[]>([]);
  const [activeAttempt, setActiveAttempt] = useState<AssessmentAttemptRecord | null>(null);
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialTopic) {
      setTopic(initialTopic);
      if (initialRole) setTargetRole(initialRole);
      onClearPreset?.();
    }
  }, [initialTopic, initialRole, onClearPreset]);

  const loadAttempts = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/assessments');
      const data = await res.json().catch(() => ({}));
      if (res.ok) setAttempts((data.attempts ?? []) as AssessmentAttemptRecord[]);
    } catch {
      setError('Failed to load assessment history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAttempts();
  }, []);

  const handleStart = async (overrideTopic?: string, overrideDiff?: 'Beginner' | 'Intermediate' | 'Advanced') => {
    const chosenTopic = (overrideTopic ?? topic).trim();
    const chosenDiff = overrideDiff ?? difficulty;
    if (!chosenTopic) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await apiFetch('/api/assessments/generate', {
        method: 'POST',
        body: JSON.stringify({
          topic: chosenTopic,
          targetRole: targetRole.trim() || 'Software Engineer',
          difficulty: chosenDiff,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not generate assessment.');
      const created = data.attempt as AssessmentAttemptRecord;
      setActiveAttempt(created);
      setMcqAnswers({});
      setTextAnswers({});
      setAttempts((prev) => [created, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start assessment.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAttempt) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = activeAttempt.questions.map((q) => ({
        questionId: q.id,
        selectedIndex: q.type === 'mcq' ? (mcqAnswers[q.id] ?? null) : null,
        textAnswer: q.type === 'practical' ? (textAnswers[q.id] ?? '') : '',
      }));
      const res = await apiFetch(`/api/assessments/${activeAttempt.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers: payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not grade assessment.');
      const graded = data.attempt as AssessmentAttemptRecord;
      setActiveAttempt(graded);
      setAttempts((prev) => prev.map((a) => (a.id === graded.id ? graded : a)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-6 space-y-1.5">
        <p className="text-xs font-mono text-blue-600">Dedicated Skill Assessments</p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Verify your technical skills with graded quizzes
        </h1>
        <p className="text-sm text-slate-600 max-w-2xl">
          Every completed quiz records your attempt in PostgreSQL and updates your{' '}
          <strong>verified proficiency score</strong> separately from self-reported skill levels
          (weighted 65% latest attempt + 35% previous verified score).
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-xs sm:text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {/* Configurator */}
      {!activeAttempt && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-xs">
          <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <ClipboardCheck className="w-4 h-4 text-blue-600" />
            <span>Start a New Skill Assessment</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="ass-topic" className="block text-xs font-medium text-slate-700">
                Skill Topic
              </label>
              <input
                id="ass-topic"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g., SQL, Python, React"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ass-role" className="block text-xs font-medium text-slate-700">
                Target Role Context
              </label>
              <input
                id="ass-role"
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="Software Engineer"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ass-diff" className="block text-xs font-medium text-slate-700">
                Difficulty
              </label>
              <select
                id="ass-diff"
                value={difficulty}
                onChange={(e) =>
                  setDifficulty(e.target.value as 'Beginner' | 'Intermediate' | 'Advanced')
                }
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {SUGGESTED_TOPICS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTopic(t)}
                className={`px-3 py-1.5 rounded-md text-xs border transition-colors ${
                  topic === t
                    ? 'bg-blue-50 border-blue-300 text-blue-700 font-medium'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={generating || !topic.trim()}
            onClick={() => void handleStart()}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-sm font-medium text-white inline-flex items-center gap-2"
          >
            {generating && <Loader2 className="w-4 h-4 animate-spin" />}
            Generate 5-Question Assessment
          </button>
        </div>
      )}

      {/* Active Assessment Quiz or Graded Review */}
      {activeAttempt && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-mono text-blue-600">
                {activeAttempt.difficulty} · {activeAttempt.targetRole}
              </div>
              <h2 className="text-lg font-semibold text-slate-900">
                {activeAttempt.topic} Assessment
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {activeAttempt.status === 'completed' && (
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => void handleStart(activeAttempt.topic, activeAttempt.difficulty)}
                  className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retake
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveAttempt(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
              >
                Back to History
              </button>
            </div>
          </div>

          {activeAttempt.status === 'completed' && activeAttempt.answers ? (
            <div className="p-6 space-y-6">
              <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0" />
                  <div>
                    <div className="text-xs font-mono text-slate-500">Verified Attempt Score</div>
                    <div className="text-2xl font-mono font-semibold text-slate-900 tabular-nums">
                      {activeAttempt.scorePct ?? 0}%
                    </div>
                  </div>
                </div>
                <div className="text-sm text-slate-600 tabular-nums">
                  {activeAttempt.correctCount ?? 0} of {activeAttempt.totalQuestions} questions passed ·
                  Verified skill score updated in PostgreSQL
                </div>
              </div>

              <div className="space-y-4">
                {activeAttempt.questions.map((q, idx) => {
                  const res = activeAttempt.answers?.find((a) => a.questionId === q.id);
                  return (
                    <div
                      key={q.id}
                      className={`p-5 rounded-xl border space-y-2.5 ${
                        res?.isCorrect
                          ? 'bg-emerald-50/40 border-emerald-200'
                          : 'bg-red-50/40 border-red-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-sm font-semibold text-slate-900">
                          {idx + 1}. {q.prompt}
                        </h3>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-mono font-semibold shrink-0 ${
                            res?.isCorrect ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {res?.isCorrect ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : (
                            <XCircle className="w-4 h-4" />
                          )}
                          {res?.scoreEarned ?? 0}%
                        </span>
                      </div>

                      <div className="text-xs text-slate-700">
                        <strong>Your answer:</strong> {res?.userAnswer || 'No answer'}
                      </div>
                      {q.type === 'mcq' && !res?.isCorrect && (
                        <div className="text-xs text-emerald-800">
                          <strong>Correct option:</strong> {q.options[q.correctIndex]}
                        </div>
                      )}
                      <div className="text-xs text-slate-600 leading-relaxed pt-1 border-t border-slate-200/70">
                        <strong>Explanation:</strong> {res?.explanation || q.explanation}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="p-6 space-y-6">
              {activeAttempt.questions.map((q, idx) => (
                <div key={q.id} className="space-y-3 pb-5 border-b border-slate-100 last:border-b-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="text-sm sm:text-base font-medium text-slate-900">
                      {idx + 1}. {q.prompt}
                    </h3>
                    <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                      {q.type === 'mcq' ? 'Multiple choice' : 'Practical response'}
                    </span>
                  </div>

                  {q.type === 'mcq' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {q.options.map((opt, optIdx) => {
                        const checked = mcqAnswers[q.id] === optIdx;
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() =>
                              setMcqAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                            }
                            className={`text-left px-4 py-3 rounded-lg border text-sm transition-colors ${
                              checked
                                ? 'bg-blue-50 border-blue-500 text-blue-900 font-medium'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <textarea
                      rows={3}
                      value={textAnswers[q.id] ?? ''}
                      onChange={(e) =>
                        setTextAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      placeholder="Write a concise 2–3 sentence technical explanation..."
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  )}
                </div>
              ))}

              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-sm font-semibold text-white inline-flex items-center gap-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Submit &amp; Grade Assessment
              </button>
            </form>
          )}
        </div>
      )}

      {/* Historical Attempts Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Assessment History</h2>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {attempts.length} attempt{attempts.length === 1 ? '' : 's'}
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading history...</div>
        ) : attempts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No assessments taken yet. Pick a topic above to verify your first skill.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-500">
                  <th className="py-3 px-6 font-medium">Topic</th>
                  <th className="py-3 px-4 font-medium">Difficulty</th>
                  <th className="py-3 px-4 font-medium">Score</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-6 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attempts.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-6 font-medium text-slate-900">{a.topic}</td>
                    <td className="py-3.5 px-4 text-slate-600">{a.difficulty}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-900">
                      {a.scorePct !== null ? `${a.scorePct}%` : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <span
                        className={
                          a.status === 'completed'
                            ? 'text-emerald-700 font-medium'
                            : 'text-amber-700 font-medium'
                        }
                      >
                        {a.status === 'completed' ? 'Completed' : 'In progress'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-500 tabular-nums">
                      {new Date(a.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveAttempt(a);
                          setMcqAnswers({});
                          setTextAnswers({});
                        }}
                        className="text-xs font-medium text-blue-600 hover:underline"
                      >
                        {a.status === 'completed' ? 'Review' : 'Continue'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
