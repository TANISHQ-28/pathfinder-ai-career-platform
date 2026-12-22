import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Mic,
  Plus,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  DiagnosticProfile,
  InterviewFocus,
  InterviewSessionRecord,
} from '../types';

interface InterviewPrepSectionProps {
  profile: DiagnosticProfile | null;
}

export function InterviewPrepSection({ profile }: InterviewPrepSectionProps) {
  const defaultRole =
    profile?.primaryCareerRole || profile?.targetRoles?.[0] || 'Software Engineer';

  const [targetRole, setTargetRole] = useState(defaultRole);
  const [focus, setFocus] = useState<InterviewFocus>('Technical');
  const [difficulty, setDifficulty] = useState<'Beginner' | 'Intermediate' | 'Advanced'>(
    'Intermediate'
  );

  const [sessions, setSessions] = useState<InterviewSessionRecord[]>([]);
  const [activeSession, setActiveSession] = useState<InterviewSessionRecord | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/interviews');
      const data = await res.json().catch(() => ({}));
      if (res.ok) setSessions((data.sessions ?? []) as InterviewSessionRecord[]);
    } catch {
      setError('Failed to load interview sessions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const res = await apiFetch('/api/interviews/generate', {
        method: 'POST',
        body: JSON.stringify({
          targetRole: targetRole.trim() || 'Software Engineer',
          focus,
          difficulty,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not start interview session.');
      const created = data.session as InterviewSessionRecord;
      setActiveSession(created);
      setAnswers({});
      setSessions((prev) => [created, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate questions.');
    } finally {
      setGenerating(false);
    }
  };

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession) return;
    setEvaluating(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/interviews/${activeSession.id}/evaluate`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not evaluate answers.');
      const updated = data.session as InterviewSessionRecord;
      setActiveSession(updated);
      setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-6 space-y-1.5">
        <p className="text-xs font-mono text-blue-600">AI-Powered Interview Preparation</p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Practice tailored interviews with rubric feedback
        </h1>
        <p className="text-sm text-slate-600 max-w-2xl">
          Every 5-question session draws from your target role, skills, skill gaps, and saved
          projects. Suggested answer structures are kept clearly separate from your submitted
          responses.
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

      {!activeSession && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-xs">
          <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <Mic className="w-4 h-4 text-blue-600" />
            <span>Configure Mock Interview Session</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="int-role" className="block text-xs font-medium text-slate-700">
                Target Career / Role
              </label>
              <input
                id="int-role"
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="int-focus" className="block text-xs font-medium text-slate-700">
                Interview Focus
              </label>
              <select
                id="int-focus"
                value={focus}
                onChange={(e) => setFocus(e.target.value as InterviewFocus)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              >
                <option value="Technical">Technical</option>
                <option value="Behavioral">Behavioral</option>
                <option value="Project Deep-Dive">Project Deep-Dive</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="int-diff" className="block text-xs font-medium text-slate-700">
                Difficulty
              </label>
              <select
                id="int-diff"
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

          <button
            type="button"
            disabled={generating || !targetRole.trim()}
            onClick={() => void handleGenerate()}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-sm font-medium text-white inline-flex items-center gap-2"
          >
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Generate 5 Personalized Questions
          </button>
        </div>
      )}

      {activeSession && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-mono text-blue-600">
                {activeSession.focus} · {activeSession.difficulty}
              </div>
              <h2 className="text-lg font-semibold text-slate-900">
                {activeSession.targetRole} Mock Interview
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setActiveSession(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              Back to Sessions
            </button>
          </div>

          {activeSession.status === 'completed' && activeSession.evaluations ? (
            <div className="p-6 space-y-6">
              <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    <span className="text-sm font-semibold text-slate-900">
                      Overall Session Score
                    </span>
                  </div>
                  <span className="font-mono text-2xl font-semibold text-blue-600 tabular-nums">
                    {activeSession.overallScore ?? 0}/100
                  </span>
                </div>
                {activeSession.recommendations.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 space-y-1">
                    <div className="text-xs font-mono text-slate-500">
                      Preparation Recommendations
                    </div>
                    <ul className="space-y-1 text-xs sm:text-sm text-slate-700">
                      {activeSession.recommendations.map((rec, i) => (
                        <li key={i}>
                          <span className="font-mono text-slate-400 mr-2">0{i + 1}.</span>
                          {rec}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="space-y-5">
                {activeSession.questions.map((q, idx) => {
                  const ev = activeSession.evaluations?.find((e) => e.questionId === q.id);
                  return (
                    <div key={q.id} className="border border-slate-200 rounded-xl p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="text-xs font-mono text-slate-400">
                            Q{idx + 1} · {q.competency}
                          </span>
                          <h3 className="text-sm sm:text-base font-semibold text-slate-900 mt-0.5">
                            {q.question}
                          </h3>
                        </div>
                        <span className="font-mono text-base font-semibold text-blue-600 tabular-nums shrink-0">
                          {ev?.overallScore ?? 0}/100
                        </span>
                      </div>

                      {ev && (
                        <>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                              <span className="text-slate-500 block">Correctness</span>
                              <span className="text-slate-900 font-semibold">{ev.correctness}%</span>
                            </div>
                            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                              <span className="text-slate-500 block">Clarity</span>
                              <span className="text-slate-900 font-semibold">{ev.clarity}%</span>
                            </div>
                            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                              <span className="text-slate-500 block">Relevance</span>
                              <span className="text-slate-900 font-semibold">{ev.relevance}%</span>
                            </div>
                            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                              <span className="text-slate-500 block">Depth</span>
                              <span className="text-slate-900 font-semibold">{ev.depth}%</span>
                            </div>
                          </div>

                          <div className="p-3.5 rounded-lg bg-slate-50 text-xs sm:text-sm text-slate-700">
                            <div className="text-[11px] font-mono text-slate-500 mb-1">
                              Your Submitted Answer
                            </div>
                            {ev.userAnswer || '(No response submitted)'}
                          </div>

                          <div className="space-y-2 text-xs sm:text-sm text-slate-700">
                            <p>
                              <strong>Feedback:</strong> {ev.feedback}
                            </p>
                            <p>
                              <strong>Key concepts to include:</strong>{' '}
                              {ev.keyConcepts.join(' · ')}
                            </p>
                            <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-100 text-slate-800">
                              <div className="text-[11px] font-mono text-blue-700 mb-0.5">
                                Suggested Answer Structure (Reference Outline)
                              </div>
                              {ev.suggestedStructure}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <form onSubmit={handleEvaluate} className="p-6 space-y-6">
              {activeSession.questions.map((q, idx) => (
                <div key={q.id} className="space-y-2 pb-5 border-b border-slate-100 last:border-b-0">
                  <div className="text-xs font-mono text-slate-400">
                    Question {idx + 1} of {activeSession.questions.length} · {q.competency}
                  </div>
                  <h3 className="text-sm sm:text-base font-medium text-slate-900">{q.question}</h3>
                  {q.hint && (
                    <p className="text-xs text-slate-500">Hint: {q.hint}</p>
                  )}
                  <textarea
                    rows={4}
                    value={answers[q.id] ?? ''}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                    }
                    placeholder="Type your response as you would explain it in an interview..."
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              ))}

              <button
                type="submit"
                disabled={evaluating}
                className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-sm font-semibold text-white inline-flex items-center gap-2"
              >
                {evaluating && <Loader2 className="w-4 h-4 animate-spin" />}
                Evaluate All Answers
              </button>
            </form>
          )}
        </div>
      )}

      {/* Past Sessions */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Previous Interview Sessions</h2>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {sessions.length} session{sessions.length === 1 ? '' : 's'}
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading sessions...</div>
        ) : sessions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No interview sessions yet. Configure your role and focus above to begin.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-500">
                  <th className="py-3 px-6 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Focus</th>
                  <th className="py-3 px-4 font-medium">Difficulty</th>
                  <th className="py-3 px-4 font-medium">Score</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-6 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-6 font-medium text-slate-900">{s.targetRole}</td>
                    <td className="py-3.5 px-4 text-slate-600">{s.focus}</td>
                    <td className="py-3.5 px-4 text-slate-600">{s.difficulty}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-900">
                      {s.overallScore !== null ? `${s.overallScore}/100` : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <span
                        className={
                          s.status === 'completed'
                            ? 'text-emerald-700 font-medium'
                            : 'text-amber-700 font-medium'
                        }
                      >
                        {s.status === 'completed' ? 'Evaluated' : 'In progress'}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSession(s);
                          setAnswers({});
                        }}
                        className="text-xs font-medium text-blue-600 hover:underline"
                      >
                        {s.status === 'completed' ? 'Review' : 'Answer'}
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
