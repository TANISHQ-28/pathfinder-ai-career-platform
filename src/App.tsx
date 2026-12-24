import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  Compass,
  FolderGit2,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  SESSION_EXPIRED_MESSAGE,
  signOutWithSupabase,
  subscribeToAuthSession,
} from './lib/auth';
import { apiFetch, buildApiUrl, setAuthExpiredHandler } from './lib/api';
import { AuthScreen } from './components/AuthScreen';
import { BrandMark } from './components/BrandMark';
import { LandingPage, type ThemeMode } from './components/LandingPage';
import { DiagnosticOnboarding } from './components/DiagnosticOnboarding';
import { DiagnosisSection } from './components/DiagnosisSection';
import { RoadmapSection } from './components/RoadmapSection';
import { AdaptiveLearningSection } from './components/AdaptiveLearningSection';
import { MentorSection } from './components/MentorSection';
import { ProgressDashboardSection } from './components/ProgressDashboardSection';
import { CareerExplorerSection } from './components/CareerExplorerSection';
import { AssessmentsSection } from './components/AssessmentsSection';
import { InterviewPrepSection } from './components/InterviewPrepSection';
import { ProjectsSection } from './components/ProjectsSection';
import { ProfileSection } from './components/ProfileSection';
import type {
  AuthUser,
  CareerAnalysis,
  ChatMessage,
  DiagnosticProfile,
  MilestoneStatus,
  PortfolioProject,
  RoadmapWeek,
  SavedRoadmapDetail,
  SectionId,
  UpdateBannerState,
} from './types';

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
  group: string;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'progress',
    group: 'Overview',
    label: 'Progress Analytics',
    breadcrumb: 'Career Progress Dashboard',
    icon: BarChart3,
  },
  {
    id: 'explorer',
    group: 'Overview',
    label: 'Career Explorer',
    breadcrumb: 'Career Discovery Explorer',
    icon: Compass,
  },
  {
    id: 'onboarding',
    group: 'Diagnostic & Plan',
    label: 'Diagnostic Intake',
    breadcrumb: 'Diagnostic Onboarding',
    icon: ClipboardList,
  },
  {
    id: 'diagnosis',
    group: 'Diagnostic & Plan',
    label: 'Diagnosis & Gaps',
    breadcrumb: 'AI Diagnosis & Skill Gap Analysis',
    icon: Activity,
  },
  {
    id: 'roadmap',
    group: 'Diagnostic & Plan',
    label: 'Roadmap',
    breadcrumb: 'Personalized Roadmap',
    icon: CheckSquare,
  },
  {
    id: 'adaptive',
    group: 'Diagnostic & Plan',
    label: 'Adaptive Learning',
    breadcrumb: 'Adaptive Progression & Recommendations',
    icon: Sparkles,
  },
  {
    id: 'projects',
    group: 'Practice & Build',
    label: 'Project Workspace',
    breadcrumb: 'Personalized Project Workspace',
    icon: FolderGit2,
  },
  {
    id: 'assessments',
    group: 'Practice & Build',
    label: 'Skill Assessments',
    breadcrumb: 'Dedicated Skill Assessment Module',
    icon: ClipboardCheck,
  },
  {
    id: 'interviews',
    group: 'Practice & Build',
    label: 'Interview Prep',
    breadcrumb: 'AI-Powered Interview Preparation',
    icon: Mic,
  },
  {
    id: 'mentor',
    group: 'Coach & Profile',
    label: 'Career Mentor',
    breadcrumb: 'Voice-Enabled AI Career Mentor',
    icon: MessageSquare,
  },
  {
    id: 'profile',
    group: 'Coach & Profile',
    label: 'Career Profile',
    breadcrumb: 'Enhanced Career Profile & Skills',
    icon: User,
  },
];

const NAV_GROUPS = ['Overview', 'Diagnostic & Plan', 'Practice & Build', 'Coach & Profile'];

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [unauthView, setUnauthView] = useState<'landing' | 'login' | 'signup'>('landing');
  const authUserRef = useRef<AuthUser | null>(null);
  authUserRef.current = authUser;
  const [themeMode, setThemeMode] = useState<ThemeMode>('light');
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [profile, setProfile] = useState<DiagnosticProfile | null>(null);
  const [analysis, setAnalysis] = useState<CareerAnalysis | null>(null);
  const [completedIds, setCompletedIds] = useState<string[]>([]);
  const [milestoneStatuses, setMilestoneStatuses] = useState<Record<string, MilestoneStatus>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [activeSection, setActiveSection] = useState<SectionId>('onboarding');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [isCustomizingRoadmap, setIsCustomizingRoadmap] = useState(false);
  const [customizeError, setCustomizeError] = useState<string | null>(null);
  const [lastRoadmapUpdate, setLastRoadmapUpdate] = useState<UpdateBannerState | null>(null);
  const [pendingMentorPrompt, setPendingMentorPrompt] = useState<string | null>(null);
  const [assessmentPreset, setAssessmentPreset] = useState<{ topic: string; role: string } | null>(
    null
  );
  const [roadmapHistoryVersion, setRoadmapHistoryVersion] = useState(0);

  const skipNextMessagesSyncRef = useRef(true);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const shouldBeDark =
        themeMode === 'dark' || (themeMode === 'system' && media.matches);
      document.documentElement.classList.toggle('dark', shouldBeDark);
    };
    apply();
    if (themeMode === 'system') {
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
  }, [themeMode]);

  const loadWorkspace = useCallback(async () => {
    setWorkspaceLoading(true);
    setWorkspaceError(null);
    skipNextMessagesSyncRef.current = true;
    try {
      const response = await apiFetch('/api/workspace');
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Failed to load workspace (${response.status})`);
      }

      const loadedProfile = normalizeProfile(data.profile ?? null);
      const loadedAnalysis = (data.analysis ?? null) as CareerAnalysis | null;
      const loadedCompleted = Array.isArray(data.completedIds) ? (data.completedIds as string[]) : [];
      const loadedMilestoneStatuses =
        data.milestoneStatuses && typeof data.milestoneStatuses === 'object'
          ? (data.milestoneStatuses as Record<string, MilestoneStatus>)
          : {};
      const loadedMessages = Array.isArray(data.messages) ? (data.messages as ChatMessage[]) : [];
      const loadedBanner = (data.lastUpdateBanner ?? null) as UpdateBannerState | null;

      setProfile(loadedProfile);
      setAnalysis(loadedAnalysis);
      setCompletedIds(loadedCompleted);
      setMilestoneStatuses(loadedMilestoneStatuses);
      setMessages(loadedMessages);
      setLastRoadmapUpdate(loadedBanner);
      setActiveSection(loadedAnalysis || loadedProfile ? 'progress' : 'onboarding');
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Unable to load your saved workspace.'
      );
    } finally {
      setWorkspaceLoading(false);
    }
  }, []);

  // Restore Supabase Auth session cleanly on page load & react to token refresh / sign-out.
  // Uses a single onAuthStateChange listener with sequence-guarded /api/auth/me sync.
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthChecking(false);
      return;
    }

    const unsubscribe = subscribeToAuthSession(supabase, {
      fetchAppUser: async (accessToken, signal) => {
        const res = await fetch(buildApiUrl('/api/auth/me'), {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal,
        });
        if (!res.ok) return null;
        const data = await res.json().catch(() => ({}));
        return data?.user ? (data.user as AuthUser) : null;
      },
      getCurrentUser: () => authUserRef.current,
      onResolvedUser: (user) => {
        setAuthNotice(null);
        setAuthUser((prev) =>
          prev &&
          prev.id === user.id &&
          prev.authUserId === user.authUserId &&
          prev.email === user.email &&
          prev.fullName === user.fullName &&
          prev.authProvider === user.authProvider
            ? prev
            : user
        );
      },
      onCleared: () => {
        setAuthUser(null);
      },
      onCheckingDone: () => {
        setAuthChecking(false);
      },
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Redirect back to login with a clear notice when a protected API call hits an
  // expired/invalid session that cannot be refreshed.
  useEffect(() => {
    setAuthExpiredHandler(() => {
      if (!authUserRef.current) return;
      if (isSupabaseConfigured && supabase) {
        void signOutWithSupabase(supabase);
      }
      setAuthUser(null);
      setAuthNotice(SESSION_EXPIRED_MESSAGE);
      setUnauthView('login');
      setMobileMenuOpen(false);
    });
    return () => {
      setAuthExpiredHandler(null);
    };
  }, []);

  const authUserId = authUser?.id ?? null;

  // Load SQL workspace whenever the authenticated user ID changes
  useEffect(() => {
    if (authUserId !== null) {
      void loadWorkspace();
    } else {
      setProfile(null);
      setAnalysis(null);
      setCompletedIds([]);
      setMilestoneStatuses({});
      setMessages([]);
      setLastRoadmapUpdate(null);
      setAssessmentPreset(null);
      setActiveSection('onboarding');
    }
  }, [authUserId, loadWorkspace]);

  // Persist completed chat messages back to PostgreSQL when a turn settles
  useEffect(() => {
    if (!authUser || workspaceLoading) return;
    if (skipNextMessagesSyncRef.current) {
      skipNextMessagesSyncRef.current = false;
      return;
    }
    const hasEmptyStreamingPlaceholder = messages.some((m) => m.role === 'assistant' && !m.content.trim());
    if (hasEmptyStreamingPlaceholder) return;

    const timer = window.setTimeout(() => {
      if (messages.length === 0) {
        void apiFetch('/api/workspace/messages', { method: 'DELETE' }).catch(() => {});
      } else {
        void apiFetch('/api/workspace/messages', {
          method: 'PUT',
          body: JSON.stringify({ messages: messages.slice(-60) }),
        }).catch(() => {});
      }
    }, 500);

    return () => window.clearTimeout(timer);
  }, [authUser, messages, workspaceLoading]);

  const handleSignOut = async () => {
    if (isSupabaseConfigured && supabase) {
      await signOutWithSupabase(supabase);
    }
    setAuthNotice(null);
    setAuthUser(null);
    setUnauthView('landing');
    setMobileMenuOpen(false);
  };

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
      const response = await apiFetch('/api/analyze', {
        method: 'POST',
        body: JSON.stringify({ profile: submittedProfile }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Failed to generate diagnosis (${response.status})`);
      }

      if (!data.analysis) {
        throw new Error('Unexpected response format from server.');
      }

      setAnalysis(data.analysis as CareerAnalysis);
      setCompletedIds([]);
      setMilestoneStatuses({});
      setLastRoadmapUpdate(null);
      setRoadmapHistoryVersion((v) => v + 1);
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
    setRoadmapHistoryVersion((v) => v + 1);
  };

  const handleActivateSavedRoadmap = (saved: SavedRoadmapDetail) => {
    setAnalysis(saved.analysis);
    setCompletedIds(saved.completedIds ?? []);
    setMilestoneStatuses(saved.milestoneStatuses ?? {});
    setLastRoadmapUpdate({
      summary: `Loaded saved roadmap: ${saved.title}`,
      source: 'roadmap',
      unseen: false,
    });
    setRoadmapHistoryVersion((v) => v + 1);
    setActiveSection('roadmap');
  };

  const handleCustomizeRoadmap = async (instruction: string): Promise<boolean> => {
    if (!analysis || !instruction.trim()) return false;
    setCustomizeError(null);
    setIsCustomizingRoadmap(true);

    try {
      const response = await apiFetch('/api/roadmap/customize', {
        method: 'POST',
        body: JSON.stringify({
          instruction: instruction.trim(),
          profile,
          analysis,
          completedTaskIds: completedIds,
          source: 'roadmap',
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Failed to update roadmap (${response.status})`);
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
        err instanceof Error ? err.message : 'Could not customize roadmap. Please try again.';
      setCustomizeError(message);
      return false;
    } finally {
      setIsCustomizingRoadmap(false);
    }
  };

  const handleApplySuggestedRoadmapChange = async (instruction: string): Promise<string> => {
    if (!analysis || !instruction.trim()) {
      throw new Error('No active roadmap available to update.');
    }
    const response = await apiFetch('/api/roadmap/customize', {
      method: 'POST',
      body: JSON.stringify({
        instruction: instruction.trim(),
        profile,
        analysis,
        completedTaskIds: completedIds,
        source: 'mentor',
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || `Failed to update roadmap (${response.status})`);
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
    setCompletedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      void apiFetch('/api/workspace/progress', {
        method: 'PUT',
        body: JSON.stringify({ completedIds: next }),
      }).catch(() => {});
      return next;
    });
  };

  const handleResetProgress = () => {
    setCompletedIds([]);
    void apiFetch('/api/workspace/progress', {
      method: 'PUT',
      body: JSON.stringify({ completedIds: [] }),
    }).catch(() => {});
  };

  const handleUpdateMilestoneStatus = (weekNumber: number, status: MilestoneStatus) => {
    const key = String(weekNumber);
    setMilestoneStatuses((prev) => ({ ...prev, [key]: status }));
    void apiFetch('/api/roadmap/milestone-status', {
      method: 'PUT',
      body: JSON.stringify({ weekNumber, status }),
    }).catch(() => {});
  };

  const handleStartAssessment = (topic: string, role: string) => {
    setAssessmentPreset({ topic, role });
    setActiveSection('assessments');
    setMobileMenuOpen(false);
  };

  const handlePrimaryRoleChanged = (title: string) => {
    setProfile((prev) => {
      if (!prev) return prev;
      const targetRoles = prev.targetRoles.includes(title)
        ? prev.targetRoles
        : [title, ...prev.targetRoles];
      return {
        ...prev,
        primaryCareerRole: title,
        targetRole: title,
        targetRoles,
      };
    });
  };

  const handleDismissBanner = () => {
    setLastRoadmapUpdate(null);
    void apiFetch('/api/workspace/banner', {
      method: 'PUT',
      body: JSON.stringify({ banner: null }),
    }).catch(() => {});
  };

  const handleAdaptiveRoadmapApplied = useCallback(async () => {
    setRoadmapHistoryVersion((prev) => prev + 1);
    try {
      const response = await apiFetch('/api/workspace');
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return;
      if (data.analysis) setAnalysis(data.analysis as CareerAnalysis);
      if (Array.isArray(data.completedIds)) setCompletedIds(data.completedIds as string[]);
      if (data.milestoneStatuses && typeof data.milestoneStatuses === 'object') {
        setMilestoneStatuses(data.milestoneStatuses as Record<string, MilestoneStatus>);
      }
      if (data.lastUpdateBanner) {
        setLastRoadmapUpdate(data.lastUpdateBanner as UpdateBannerState);
      }
    } catch {
      // Non-fatal: RoadmapSection also refreshes saved roadmaps via roadmapHistoryVersion
    }
  }, []);

  const handleAskMentor = (prompt: string) => {
    setPendingMentorPrompt(prompt);
    setActiveSection('mentor');
    setMobileMenuOpen(false);
  };

  const handleSelectSection = (id: SectionId) => {
    setActiveSection(id);
    setMobileMenuOpen(false);
    if (id === 'roadmap' && lastRoadmapUpdate?.unseen) {
      const seenBanner: UpdateBannerState = { ...lastRoadmapUpdate, unseen: false };
      setLastRoadmapUpdate(seenBanner);
      void apiFetch('/api/workspace/banner', {
        method: 'PUT',
        body: JSON.stringify({ banner: seenBanner }),
      }).catch(() => {});
    }
  };

  const currentNav = NAV_ITEMS.find((item) => item.id === activeSection) ?? NAV_ITEMS[0];

  const headerPrimaryAction = useMemo(() => {
    if (activeSection === 'mentor') {
      return {
        label: analysis ? 'View Roadmap' : 'Start Diagnostic',
        onClick: () => handleSelectSection(analysis ? 'roadmap' : 'onboarding'),
      };
    }
    if (activeSection === 'onboarding' && analysis) {
      return {
        label: 'Open Mentor',
        onClick: () => handleSelectSection('mentor'),
      };
    }
    return {
      label: 'Ask AI Mentor',
      onClick: () => handleSelectSection('mentor'),
    };
  }, [activeSection, analysis]);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          <span>Loading PathFinder AI...</span>
        </div>
      </div>
    );
  }

  if (!authUser) {
    if (unauthView === 'landing') {
      return (
        <LandingPage
          themeMode={themeMode}
          onChangeTheme={setThemeMode}
          onSignIn={() => setUnauthView('login')}
          onGetStarted={() => setUnauthView('signup')}
        />
      );
    }
    return (
      <AuthScreen
        initialMode={unauthView}
        authNotice={authNotice}
        onBack={() => {
          setAuthNotice(null);
          setUnauthView('landing');
        }}
        onAuthenticated={(user) => {
          setAuthNotice(null);
          setThemeMode('light');
          setAuthUser((prev) =>
            prev &&
            prev.id === user.id &&
            prev.authUserId === user.authUserId &&
            prev.email === user.email &&
            prev.fullName === user.fullName &&
            prev.authProvider === user.authProvider
              ? prev
              : user
          );
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex">
      {/* Desktop Left Sidebar (Streamlit-inspired clean light panel) */}
      <aside className="hidden lg:flex lg:flex-col w-[272px] shrink-0 border-r border-slate-200 bg-white sticky top-0 h-screen">
        {/* Brand Zone */}
        <div className="h-16 px-5 flex items-center border-b border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => handleSelectSection(analysis || profile ? 'progress' : 'onboarding')}
            className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-blue-600 transition-colors"
          >
            <BrandMark size="sm" />
            <span>PathFinder AI</span>
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Primary sections" className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3.5">
          {NAV_GROUPS.map((group) => (
            <div key={group} className="space-y-0.5">
              <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {group}
              </div>
              {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                const isLockedHint = !analysis && (item.id === 'diagnosis' || item.id === 'roadmap');

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSection(item.id)}
                    className={`w-full px-3 py-1.5 rounded-lg flex items-center justify-between gap-2.5 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-blue-50 text-blue-700 border border-blue-200'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`}
                      />
                      <span className="truncate whitespace-nowrap">{item.label}</span>
                    </span>
                    {item.id === 'roadmap' && analysis && (
                      <span
                        className={`text-[11px] font-mono tabular-nums shrink-0 ${
                          lastRoadmapUpdate?.unseen
                            ? 'text-emerald-600 font-semibold'
                            : 'text-blue-600'
                        }`}
                      >
                        {lastRoadmapUpdate?.unseen ? 'Updated' : `${roadmapProgress.percent}%`}
                      </span>
                    )}
                    {isLockedHint && (
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">—</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Active Plan Summary + Account Footer */}
        <div className="p-3.5 border-t border-slate-200 space-y-3 shrink-0">
          {profile && analysis ? (
            <div className="space-y-2.5 px-2">
              <div className="space-y-0.5">
                <div className="text-[11px] font-mono text-slate-500">
                  Active Target{profile.targetRoles.length > 1 ? 's' : ''}
                </div>
                <div
                  className="text-xs font-semibold text-slate-800 truncate"
                  title={profile.targetRoles.join(', ')}
                >
                  {profile.targetRoles.join(', ') || profile.targetRole || 'Career Plan'}
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {profile.weeklyHours} hrs/wk · {roadmapProgress.done}/{roadmapProgress.total} done
                </div>
              </div>
              <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full w-full bg-blue-600 rounded-full origin-left transition-transform duration-300"
                  style={{ transform: `scaleX(${roadmapProgress.percent / 100})` }}
                />
              </div>
            </div>
          ) : (
            <div className="px-2 space-y-1">
              <div className="text-xs font-semibold text-slate-800">Ready to start</div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Complete the quick 2-step intake to generate your tailored dashboard.
              </p>
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2 px-1">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">
                {authUser.fullName}
              </div>
              <div className="text-[11px] text-slate-500 truncate">{authUser.email}</div>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] bg-white border-r border-slate-200 h-full flex flex-col z-10 shadow-xl">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
                <BrandMark size="sm" />
                <span>PathFinder AI</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
              {NAV_GROUPS.map((group) => (
                <div key={group} className="space-y-1">
                  <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {group}
                  </div>
                  {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                    const Icon = item.icon;
                    const active = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectSection(item.id)}
                        className={`w-full px-3.5 py-2.5 rounded-lg flex items-center justify-between gap-3 text-sm font-medium transition-colors ${
                          active
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`}
                          />
                          <span className="truncate whitespace-nowrap">{item.label}</span>
                        </span>
                        {item.id === 'roadmap' && analysis && (
                          <span className="text-xs font-mono tabular-nums text-blue-600">
                            {roadmapProgress.percent}%
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>

            <div className="p-4 border-t border-slate-200 space-y-3">
              <div className="min-w-0 px-1">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  {authUser.fullName}
                </div>
                <div className="text-[11px] text-slate-500 truncate">{authUser.email}</div>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full py-2 px-3 rounded-lg border border-slate-200 hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-xs font-medium text-slate-700 flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Right Workspace Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-200 bg-white/95 backdrop-blur sticky top-0 z-30 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-display font-semibold text-slate-900 lg:hidden whitespace-nowrap shrink-0">
                PathFinder AI
              </span>
              <span className="text-slate-300 lg:hidden" aria-hidden="true">
                /
              </span>
              <span className="hidden lg:inline text-slate-500 whitespace-nowrap shrink-0">
                Dashboard
              </span>
              <span className="hidden lg:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="text-slate-900 font-medium truncate">{currentNav.breadcrumb}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={headerPrimaryAction.onClick}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs sm:text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            {headerPrimaryAction.label}
          </button>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 w-full max-w-[1140px] mx-auto px-4 sm:px-8 py-7 sm:py-9">
          {workspaceLoading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center gap-3 text-sm text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              <span>Loading your saved career data...</span>
            </div>
          ) : workspaceError ? (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 rounded-xl p-6 text-sm text-red-700 flex items-center justify-between gap-4"
            >
              <span>{workspaceError}</span>
              <button
                type="button"
                onClick={() => void loadWorkspace()}
                className="px-3.5 py-2 rounded-lg bg-white border border-red-200 text-xs font-medium text-red-700 hover:bg-red-100 whitespace-nowrap shrink-0"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              {activeSection === 'progress' && (
                <ProgressDashboardSection onNavigate={handleSelectSection} />
              )}

              {activeSection === 'explorer' && (
                <CareerExplorerSection
                  onPrimaryRoleChanged={handlePrimaryRoleChanged}
                  onStartAssessment={handleStartAssessment}
                  onOpenDiagnosis={() => handleSelectSection('diagnosis')}
                />
              )}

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
                  onDismissUpdateBanner={handleDismissBanner}
                  milestoneStatuses={milestoneStatuses}
                  onUpdateMilestoneStatus={handleUpdateMilestoneStatus}
                  roadmapHistoryVersion={roadmapHistoryVersion}
                  onActivateSavedRoadmap={handleActivateSavedRoadmap}
                />
              )}

              {activeSection === 'adaptive' && (
                <AdaptiveLearningSection
                  onNavigate={handleSelectSection}
                  onRoadmapApplied={handleAdaptiveRoadmapApplied}
                  refreshKey={roadmapHistoryVersion}
                />
              )}

              {activeSection === 'projects' && <ProjectsSection profile={profile} />}

              {activeSection === 'assessments' && (
                <AssessmentsSection
                  profile={profile}
                  initialTopic={assessmentPreset?.topic ?? null}
                  initialRole={assessmentPreset?.role ?? null}
                  onClearPreset={() => setAssessmentPreset(null)}
                />
              )}

              {activeSection === 'interviews' && <InterviewPrepSection profile={profile} />}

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

              {activeSection === 'profile' && (
                <ProfileSection
                  profile={profile}
                  onProfileUpdated={(updated) => setProfile(normalizeProfile(updated))}
                  onStartAssessment={handleStartAssessment}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
