import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckSquare,
  ClipboardList,
  Menu,
  MessageSquare,
  X,
} from 'lucide-react';
import { DiagnosticOnboarding } from './components/DiagnosticOnboarding';
import { DiagnosisSection } from './components/DiagnosisSection';
import { RoadmapSection } from './components/RoadmapSection';
import { MentorSection } from './components/MentorSection';
import type {
  CareerAnalysis,
  ChatMessage,
  DiagnosticProfile,
  PortfolioProject,
  RoadmapWeek,
  SectionId,
} from './types';

const STORAGE_KEYS = {
  profile: 'pathfinder_ai_profile_v1',
  analysis: 'pathfinder_ai_analysis_v1',
  completed: 'pathfinder_ai_completed_v1',
  chat: 'pathfinder_ai_chat_v1',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeProfile(raw: DiagnosticProfile | null): DiagnosticProfile | null {
  if (!raw) return null;
  const targetRoles =
    Array.isArray(raw.targetRoles) && raw.targetRoles.length > 0
      ? raw.targetRoles
      : raw.targetRole?.trim()
        ? [raw.targetRole.trim()]
        : [];
  return {
    ...raw,
    targetRoles,
    recentActivities: Array.isArray(raw.recentActivities) ? raw.recentActivities : [],
  };
}

interface NavItem {
  id: SectionId;
  index: string;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'onboarding',
    index: '01',
    label: 'Diagnostic Intake',
    breadcrumb: 'Diagnostic Onboarding',
    icon: ClipboardList,
  },
  {
    id: 'diagnosis',
    index: '02',
    label: 'Diagnosis & Gaps',
    breadcrumb: 'AI Diagnosis & Skill Gap Analysis',
    icon: Activity,
  },
  {
    id: 'roadmap',
    index: '03',
    label: 'Roadmap & Projects',
    breadcrumb: 'Personalized Roadmap & Projects',
    icon: CheckSquare,
  },
  {
    id: 'mentor',
    index: '04',
    label: 'Career Mentor',
    breadcrumb: 'Voice-Enabled AI Career Mentor',
    icon: MessageSquare,
  },
];

export default function App() {
  const [profile, setProfile] = useState<DiagnosticProfile | null>(() =>
    normalizeProfile(loadJson<DiagnosticProfile | null>(STORAGE_KEYS.profile, null))
  );
  const [analysis, setAnalysis] = useState<CareerAnalysis | null>(() =>
    loadJson<CareerAnalysis | null>(STORAGE_KEYS.analysis, null)
  );
  const [completedIds, setCompletedIds] = useState<string[]>(() =>
    loadJson<string[]>(STORAGE_KEYS.completed, [])
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    loadJson<ChatMessage[]>(STORAGE_KEYS.chat, [])
  );

  const [activeSection, setActiveSection] = useState<SectionId>(() =>
    loadJson<CareerAnalysis | null>(STORAGE_KEYS.analysis, null)
      ? 'diagnosis'
      : 'onboarding'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [isCustomizingRoadmap, setIsCustomizingRoadmap] = useState(false);
  const [customizeError, setCustomizeError] = useState<string | null>(null);
  const [lastRoadmapUpdate, setLastRoadmapUpdate] = useState<{
    summary: string;
    source: 'mentor' | 'roadmap';
    unseen: boolean;
  } | null>(null);
  const [pendingMentorPrompt, setPendingMentorPrompt] = useState<string | null>(
    null
  );

  // Persist user progress safely
  useEffect(() => {
    try {
      if (profile) {
        localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [profile]);

  useEffect(() => {
    try {
      if (analysis) {
        localStorage.setItem(STORAGE_KEYS.analysis, JSON.stringify(analysis));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [analysis]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.completed, JSON.stringify(completedIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [completedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.chat,
        JSON.stringify(messages.slice(-40))
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [messages]);

  const roadmapProgress = useMemo(() => {
    if (!analysis) return { percent: 0, done: 0, total: 0 };
    const set = new Set(completedIds);
    let total = 0;
    let done = 0;
    for (const week of analysis.roadmap) {
      for (const task of week.tasks) {
        total += 1;
        if (set.has(task.id)) done += 1;
      }
    }
    for (const proj of analysis.projects) {
      for (const ms of proj.milestones) {
        total += 1;
        if (set.has(ms.id)) done += 1;
      }
    }
    return {
      total,
      done,
      percent: total > 0 ? Math.round((done / total) * 100) : 0,
    };
  }, [analysis, completedIds]);

  const handleRunDiagnosis = async (submittedProfile: DiagnosticProfile) => {
    setAnalyzeError(null);
    setIsAnalyzing(true);
    setProfile(submittedProfile);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: submittedProfile }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          data.error || `Failed to generate diagnosis (${response.status})`
        );
      }

      if (!data.analysis) {
        throw new Error('Unexpected response format from server.');
      }

      setAnalysis(data.analysis as CareerAnalysis);
      setCompletedIds([]);
      setActiveSection('diagnosis');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to generate your career diagnosis. Please try again.';
      setAnalyzeError(message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleApplyRoadmapUpdate = (payload: {
    roadmap: RoadmapWeek[];
    projects: PortfolioProject[];
    changeSummary: string;
    source: 'mentor' | 'roadmap';
  }) => {
    setAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        roadmap: payload.roadmap,
        projects: payload.projects,
        generatedAt: new Date().toISOString(),
      };
    });

    // Preserve completed checkboxes for tasks/milestones that still exist
    const validIds = new Set<string>();
    for (const week of payload.roadmap) {
      for (const task of week.tasks) {
        validIds.add(task.id);
      }
    }
    for (const proj of payload.projects) {
      for (const ms of proj.milestones) {
        validIds.add(ms.id);
      }
    }
    setCompletedIds((prev) => prev.filter((id) => validIds.has(id)));
    setLastRoadmapUpdate({
      summary: payload.changeSummary,
      source: payload.source,
      unseen: payload.source === 'mentor',
    });
  };

  const handleCustomizeRoadmap = async (instruction: string): Promise<boolean> => {
    if (!analysis || !instruction.trim()) return false;
    setCustomizeError(null);
    setIsCustomizingRoadmap(true);

    try {
      const response = await fetch('/api/roadmap/customize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instruction: instruction.trim(),
          profile,
          analysis,
          completedTaskIds: completedIds,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          data.error || `Failed to update roadmap (${response.status})`
        );
      }

      if (!Array.isArray(data.roadmap) || !Array.isArray(data.projects)) {
        throw new Error('Unexpected roadmap update format from server.');
      }

      handleApplyRoadmapUpdate({
        roadmap: data.roadmap as RoadmapWeek[],
        projects: data.projects as PortfolioProject[],
        changeSummary:
          typeof data.changeSummary === 'string' && data.changeSummary.trim()
            ? data.changeSummary.trim()
            : 'Updated your roadmap and portfolio projects.',
        source: 'roadmap',
      });
      return true;
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not customize roadmap. Please try again.';
      setCustomizeError(message);
      return false;
    } finally {
      setIsCustomizingRoadmap(false);
    }
  };

  const handleApplySuggestedRoadmapChange = async (
    instruction: string
  ): Promise<string> => {
    if (!analysis || !instruction.trim()) {
      throw new Error('No active roadmap available to update.');
    }
    const response = await fetch('/api/roadmap/customize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instruction: instruction.trim(),
        profile,
        analysis,
        completedTaskIds: completedIds,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        data.error || `Failed to update roadmap (${response.status})`
      );
    }
    if (!Array.isArray(data.roadmap) || !Array.isArray(data.projects)) {
      throw new Error('Unexpected roadmap update format from server.');
    }

    const summary =
      typeof data.changeSummary === 'string' && data.changeSummary.trim()
        ? data.changeSummary.trim()
        : 'Applied suggested changes to your roadmap and portfolio projects.';

    handleApplyRoadmapUpdate({
      roadmap: data.roadmap as RoadmapWeek[],
      projects: data.projects as PortfolioProject[],
      changeSummary: summary,
      source: 'mentor',
    });

    return summary;
  };

  const handleToggleComplete = (id: string) => {
    setCompletedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleResetProgress = () => {
    setCompletedIds([]);
  };

  const handleAskMentor = (prompt: string) => {
    setPendingMentorPrompt(prompt);
    setActiveSection('mentor');
    setMobileMenuOpen(false);
  };

  const handleSelectSection = (id: SectionId) => {
    setActiveSection(id);
    setMobileMenuOpen(false);
    if (id === 'roadmap') {
      setLastRoadmapUpdate((prev) => (prev ? { ...prev, unseen: false } : null));
    }
  };

  const currentNav =
    NAV_ITEMS.find((item) => item.id === activeSection) ?? NAV_ITEMS[0];

  const headerPrimaryAction = useMemo(() => {
    if (activeSection === 'mentor') {
      return {
        label: analysis ? 'View Roadmap' : 'Start Diagnostic',
        onClick: () =>
          handleSelectSection(analysis ? 'roadmap' : 'onboarding'),
      };
    }
    if (activeSection === 'onboarding' && analysis) {
      return {
        label: 'Open Mentor',
        onClick: () => handleSelectSection('mentor'),
      };
    }
    if (activeSection === 'diagnosis' || activeSection === 'roadmap') {
      return {
        label: 'Ask AI Mentor',
        onClick: () => handleSelectSection('mentor'),
      };
    }
    return {
      label: 'Career Mentor',
      onClick: () => handleSelectSection('mentor'),
    };
  }, [activeSection, analysis]);

  return (
    <div className="min-h-screen bg-[#0B0D12] text-[#EDF1F7] flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-[264px] shrink-0 border-r border-white/[0.08] bg-[#0D1017] sticky top-0 h-screen">
        {/* Brand Zone: Single text element wordmark */}
        <div className="h-16 px-6 flex items-center border-b border-white/[0.08]">
          <button
            type="button"
            onClick={() => handleSelectSection('onboarding')}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-blue-300 transition-colors"
          >
            PathFinder AI
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Primary sections" className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const isLockedHint =
              !analysis && (item.id === 'diagnosis' || item.id === 'roadmap');

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                className={`w-full px-3.5 py-2.5 rounded-lg flex items-center justify-between gap-3 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-blue-600/15 text-white border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-blue-400' : 'text-slate-500'
                    }`}
                  />
                  <span className="truncate whitespace-nowrap">
                    {item.index}. {item.label}
                  </span>
                </span>
                {item.id === 'roadmap' && analysis && (
                  <span
                    className={`text-[11px] font-mono tabular-nums shrink-0 ${
                      lastRoadmapUpdate?.unseen ? 'text-emerald-400 font-semibold' : 'text-blue-400'
                    }`}
                  >
                    {lastRoadmapUpdate?.unseen ? 'Updated' : `${roadmapProgress.percent}%`}
                  </span>
                )}
                {isLockedHint && (
                  <span className="text-[11px] font-mono text-slate-600 shrink-0">
                    —
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Active Plan Summary */}
        <div className="p-4 border-t border-white/[0.08] space-y-3">
          {profile && analysis ? (
            <div className="space-y-3 px-2 py-1">
              <div className="space-y-0.5">
                <div className="text-[11px] font-mono text-slate-500">
                  Active Target{profile.targetRoles.length > 1 ? 's' : ''}
                </div>
                <div
                  className="text-xs font-semibold text-slate-200 truncate"
                  title={profile.targetRoles.join(', ')}
                >
                  {profile.targetRoles.join(', ') || profile.targetRole || 'Career Plan'}
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {profile.weeklyHours} hrs/wk · {roadmapProgress.done}/
                  {roadmapProgress.total} done
                </div>
              </div>
              <div className="h-1.5 w-full bg-white/[0.07] rounded-full overflow-hidden">
                <div
                  className="h-full w-full bg-blue-500 rounded-full origin-left transition-transform duration-300"
                  style={{
                    transform: `scaleX(${roadmapProgress.percent / 100})`,
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="px-2 py-1 space-y-1">
              <div className="text-xs font-medium text-slate-300">
                Ready to start
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Complete the quick 2-step intake to build your tailored roadmap.
              </p>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] bg-[#0D1017] border-r border-white/[0.08] h-full flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.08]">
              <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
                PathFinder AI
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSection(item.id)}
                    className={`w-full px-3.5 py-3 rounded-lg flex items-center justify-between gap-3 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-blue-600/15 text-white border border-blue-500/35'
                        : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon
                        className={`w-4 h-4 ${
                          active ? 'text-blue-400' : 'text-slate-500'
                        }`}
                      />
                      <span>
                        {item.index}. {item.label}
                      </span>
                    </span>
                    {item.id === 'roadmap' && analysis && (
                      <span className="text-xs font-mono tabular-nums text-blue-400">
                        {roadmapProgress.percent}%
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Right Workspace Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="h-16 px-4 sm:px-8 border-b border-white/[0.08] bg-[#0B0D12]/95 backdrop-blur sticky top-0 z-30 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-300 hover:bg-white/[0.06]"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-display font-semibold text-white lg:hidden whitespace-nowrap shrink-0">
                PathFinder AI
              </span>
              <span
                className="text-slate-600 lg:hidden"
                aria-hidden="true"
              >
                /
              </span>
              <span className="hidden lg:inline text-slate-500 whitespace-nowrap shrink-0">
                Workspace
              </span>
              <span
                className="hidden lg:inline text-slate-600"
                aria-hidden="true"
              >
                /
              </span>
              <span className="text-slate-200 font-medium truncate">
                {currentNav.breadcrumb}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={headerPrimaryAction.onClick}
            className="px-4 py-2 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs sm:text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            {headerPrimaryAction.label}
          </button>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 w-full max-w-[1120px] mx-auto px-4 sm:px-8 py-7 sm:py-9">
          {activeSection === 'onboarding' && (
            <DiagnosticOnboarding
              initialProfile={profile}
              isAnalyzing={isAnalyzing}
              error={analyzeError}
              onSubmit={handleRunDiagnosis}
              hasExistingAnalysis={Boolean(analysis)}
              onViewDiagnosis={() => handleSelectSection('diagnosis')}
            />
          )}

          {activeSection === 'diagnosis' && (
            <DiagnosisSection
              profile={profile}
              analysis={analysis}
              onStartDiagnostic={() => handleSelectSection('onboarding')}
              onGoToRoadmap={() => handleSelectSection('roadmap')}
              onAskMentor={handleAskMentor}
            />
          )}

          {activeSection === 'roadmap' && (
            <RoadmapSection
              profile={profile}
              analysis={analysis}
              completedIds={completedIds}
              onToggleComplete={handleToggleComplete}
              onResetProgress={handleResetProgress}
              onStartDiagnostic={() => handleSelectSection('onboarding')}
              onAskMentor={handleAskMentor}
              onCustomizeRoadmap={handleCustomizeRoadmap}
              isCustomizing={isCustomizingRoadmap}
              customizeError={customizeError}
              lastUpdateBanner={lastRoadmapUpdate}
              onDismissUpdateBanner={() => setLastRoadmapUpdate(null)}
            />
          )}

          {activeSection === 'mentor' && (
            <MentorSection
              profile={profile}
              analysis={analysis}
              completedIds={completedIds}
              messages={messages}
              setMessages={setMessages}
              pendingPrompt={pendingMentorPrompt}
              onClearPendingPrompt={() => setPendingMentorPrompt(null)}
              onApplyRoadmapUpdate={(update) =>
                handleApplyRoadmapUpdate({ ...update, source: 'mentor' })
              }
              onApplySuggestedChange={handleApplySuggestedRoadmapChange}
              onGoToRoadmap={() => handleSelectSection('roadmap')}
            />
          )}
        </main>
      </div>
    </div>
  );
}
