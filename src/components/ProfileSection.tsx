import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { DiagnosticProfile, UserSkillRecord } from '../types';

interface ProfileSectionProps {
  profile: DiagnosticProfile | null;
  onProfileUpdated: (profile: DiagnosticProfile) => void;
  onStartAssessment: (topic: string, role: string) => void;
}

export function ProfileSection({
  profile,
  onProfileUpdated,
  onStartAssessment,
}: ProfileSectionProps) {
  const [education, setEducation] = useState(profile?.education ?? '');
  const [academicYearOrExp, setAcademicYearOrExp] = useState(profile?.academicYearOrExp ?? '');
  const [primaryCareerRole, setPrimaryCareerRole] = useState(
    profile?.primaryCareerRole || profile?.targetRoles?.[0] || ''
  );
  const [targetRolesText, setTargetRolesText] = useState((profile?.targetRoles ?? []).join(', '));
  const [interestsText, setInterestsText] = useState((profile?.careerInterests ?? []).join(', '));
  const [achievementsText, setAchievementsText] = useState((profile?.achievements ?? []).join('\n'));
  const [weeklyHours, setWeeklyHours] = useState(profile?.weeklyHours ?? 12);
  const [recentWorkSummary, setRecentWorkSummary] = useState(profile?.recentWorkSummary ?? '');

  const [skills, setSkills] = useState<UserSkillRecord[]>([]);
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillLevel, setNewSkillLevel] = useState(50);

  const [loadingSkills, setLoadingSkills] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingSkill, setSavingSkill] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEducation(profile?.education ?? '');
    setAcademicYearOrExp(profile?.academicYearOrExp ?? '');
    setPrimaryCareerRole(profile?.primaryCareerRole || profile?.targetRoles?.[0] || '');
    setTargetRolesText((profile?.targetRoles ?? []).join(', '));
    setInterestsText((profile?.careerInterests ?? []).join(', '));
    setAchievementsText((profile?.achievements ?? []).join('\n'));
    setWeeklyHours(profile?.weeklyHours ?? 12);
    setRecentWorkSummary(profile?.recentWorkSummary ?? '');
  }, [profile]);

  const loadSkills = async () => {
    setLoadingSkills(true);
    try {
      const res = await apiFetch('/api/skills');
      const data = await res.json().catch(() => ({}));
      if (res.ok) setSkills((data.skills ?? []) as UserSkillRecord[]);
    } finally {
      setLoadingSkills(false);
    }
  };

  useEffect(() => {
    void loadSkills();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    setStatusMsg(null);
    try {
      const targetRoles = targetRolesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const careerInterests = interestsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const achievements = achievementsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await apiFetch('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          education: education.trim(),
          academicYearOrExp: academicYearOrExp.trim(),
          primaryCareerRole: primaryCareerRole.trim() || targetRoles[0] || '',
          targetRoles,
          careerInterests,
          achievements,
          weeklyHours,
          recentWorkSummary: recentWorkSummary.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save profile.');
      onProfileUpdated(data.profile as DiagnosticProfile);
      setStatusMsg('Career profile saved to PostgreSQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddOrUpdateSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSkillName.trim()) return;
    setSavingSkill(true);
    setError(null);
    try {
      const res = await apiFetch('/api/skills', {
        method: 'PUT',
        body: JSON.stringify({
          skillName: newSkillName.trim(),
          selfReportedLevel: newSkillLevel,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save skill.');
      setNewSkillName('');
      setNewSkillLevel(50);
      await loadSkills();
      setStatusMsg('Skill updated. Verified assessment scores remain independent.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save skill.');
    } finally {
      setSavingSkill(false);
    }
  };

  const handleDeleteSkill = async (skillId: number) => {
    try {
      await apiFetch(`/api/skills/${skillId}`, { method: 'DELETE' });
      setSkills((prev) => prev.filter((s) => s.id !== skillId));
    } catch {
      setError('Could not remove skill.');
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-6 space-y-1.5">
        <p className="text-xs font-mono text-blue-600">Enhanced Career Profile</p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Maintain your background, goals, and skills
        </h1>
        <p className="text-sm text-slate-600 max-w-2xl">
          Changes here sync across Career Explorer compatibility scores, Skill Gap diagnostics,
          Interview Prep, and your Progress Analytics Dashboard.
        </p>
      </div>

      {statusMsg && (
        <div
          role="status"
          className="px-4 py-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs sm:text-sm text-emerald-800 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusMsg}</span>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Profile Form */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-xs"
        >
          <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <User className="w-4 h-4 text-blue-600" />
            <span>Academic &amp; Career Details</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="prof-edu" className="block text-xs font-medium text-slate-700">
                Educational Background
              </label>
              <input
                id="prof-edu"
                type="text"
                value={education}
                onChange={(e) => setEducation(e.target.value)}
                placeholder="e.g., B.S. Computer Science"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="prof-year" className="block text-xs font-medium text-slate-700">
                Academic Year or Experience
              </label>
              <input
                id="prof-year"
                type="text"
                value={academicYearOrExp}
                onChange={(e) => setAcademicYearOrExp(e.target.value)}
                placeholder="e.g., Junior / 1 yr internship"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="prof-primary" className="block text-xs font-medium text-slate-700">
                Primary Target Role
              </label>
              <input
                id="prof-primary"
                type="text"
                value={primaryCareerRole}
                onChange={(e) => setPrimaryCareerRole(e.target.value)}
                placeholder="e.g., Data Scientist"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="prof-roles" className="block text-xs font-medium text-slate-700">
                All Target Roles (comma-separated)
              </label>
              <input
                id="prof-roles"
                type="text"
                value={targetRolesText}
                onChange={(e) => setTargetRolesText(e.target.value)}
                placeholder="Data Scientist, Backend Developer"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="prof-interests" className="block text-xs font-medium text-slate-700">
              Career Interests (comma-separated)
            </label>
            <input
              id="prof-interests"
              type="text"
              value={interestsText}
              onChange={(e) => setInterestsText(e.target.value)}
              placeholder="Applied AI, Healthcare Analytics, Developer Tools"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="prof-summary" className="block text-xs font-medium text-slate-700">
              Recent Work &amp; Study Summary
            </label>
            <textarea
              id="prof-summary"
              rows={3}
              value={recentWorkSummary}
              onChange={(e) => setRecentWorkSummary(e.target.value)}
              placeholder="Summarize recent courses, projects, or internships..."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="prof-ach" className="block text-xs font-medium text-slate-700">
              Projects &amp; Achievements (one per line)
            </label>
            <textarea
              id="prof-ach"
              rows={3}
              value={achievementsText}
              onChange={(e) => setAchievementsText(e.target.value)}
              placeholder="Dean's List 2025&#10;Built campus transit API used by 200 students"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-slate-700">
              <label htmlFor="prof-hours">Weekly Learning Availability</label>
              <span className="font-mono text-blue-600 tabular-nums">{weeklyHours} hrs/week</span>
            </div>
            <input
              id="prof-hours"
              type="range"
              min={2}
              max={40}
              value={weeklyHours}
              onChange={(e) => setWeeklyHours(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-sm font-medium text-white inline-flex items-center gap-2"
          >
            {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
            Save Profile Changes
          </button>
        </form>

        {/* Skills Matrix (Self-Reported vs Verified) */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="p-5 border-b border-slate-200 space-y-1">
            <h2 className="text-base font-semibold text-slate-900">Technical Skills Inventory</h2>
            <p className="text-xs text-slate-500">
              Self-reported levels stay strictly separated from assessment-verified scores.
            </p>
          </div>

          <form onSubmit={handleAddOrUpdateSkill} className="p-5 border-b border-slate-200 bg-slate-50 space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={newSkillName}
                onChange={(e) => setNewSkillName(e.target.value)}
                placeholder="Skill (e.g., SQL, React, Docker)"
                aria-label="New skill name"
                className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={savingSkill || !newSkillName.trim()}
                className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-xs font-medium text-white inline-flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <span className="whitespace-nowrap">Self-reported:</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={newSkillLevel}
                onChange={(e) => setNewSkillLevel(Number(e.target.value))}
                className="flex-1"
              />
              <span className="font-mono text-slate-900 tabular-nums w-9 text-right">
                {newSkillLevel}%
              </span>
            </div>
          </form>

          {loadingSkills ? (
            <div className="p-6 text-center text-xs text-slate-500">Loading skills...</div>
          ) : skills.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No skills saved yet. Add skills above or run the Diagnostic Intake.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[480px] overflow-y-auto">
              {skills.map((skill) => (
                <li key={skill.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                      <span className="truncate">{skill.skillName}</span>
                      {skill.verifiedScore !== null && (
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      )}
                    </div>
                    <div className="text-xs font-mono text-slate-500 tabular-nums flex flex-wrap gap-x-2">
                      <span>Self: {skill.selfReportedLevel}%</span>
                      <span aria-hidden="true">·</span>
                      <span className={skill.verifiedScore !== null ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                        {skill.verifiedScore !== null
                          ? `Verified: ${skill.verifiedScore}% (${skill.verificationCount}x)`
                          : 'Unverified'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onStartAssessment(skill.skillName, primaryCareerRole || 'Software Engineer')
                      }
                      className="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap"
                    >
                      Assess
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSkill(skill.id)}
                      aria-label={`Remove ${skill.skillName}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
