import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart2,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  FolderGit2,
  Mic,
  Monitor,
  Moon,
  Sliders,
  Sun,
} from 'lucide-react';
import { BrandMark } from './BrandMark';

export type ThemeMode = 'light' | 'dark' | 'system';

interface LandingPageProps {
  themeMode: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
  onSignIn: () => void;
  onGetStarted: () => void;
}

type PreviewTab = 'simulator' | 'benchmarks' | 'mentor';
type BenchmarkRole = 'data' | 'fullstack' | 'aiml';
type PersonaId = 'senior' | 'strict' | 'future';

const BENCHMARK_DATA: Record<
  BenchmarkRole,
  {
    label: string;
    roleTitle: string;
    summary: string;
    rows: { skill: string; current: number; benchmark: number }[];
  }
> = {
  data: {
    label: 'Data Scientist',
    roleTitle: 'Data Science Track',
    summary: 'Strong SQL foundation; closing experiment design and deployed ML gaps raises interview fit fastest.',
    rows: [
      { skill: 'SQL & Data Modeling', current: 78, benchmark: 85 },
      { skill: 'Python & Pandas Analysis', current: 72, benchmark: 84 },
      { skill: 'A/B Testing & Statistics', current: 41, benchmark: 80 },
      { skill: 'End-to-End Portfolio Projects', current: 34, benchmark: 82 },
    ],
  },
  fullstack: {
    label: 'Full-Stack',
    roleTitle: 'Full-Stack Engineering Track',
    summary: 'Solid frontend habits; pairing API security and relational database design unlocks production readiness.',
    rows: [
      { skill: 'React & TypeScript UI', current: 81, benchmark: 86 },
      { skill: 'REST API Architecture', current: 58, benchmark: 84 },
      { skill: 'PostgreSQL & Auth Flows', current: 43, benchmark: 82 },
      { skill: 'Automated Testing & Deploy', current: 29, benchmark: 78 },
    ],
  },
  aiml: {
    label: 'AI / ML Engineer',
    roleTitle: 'AI & ML Engineering Track',
    summary: 'Good scripting momentum; systematic evaluation harnesses and inference deployment are the highest-leverage next steps.',
    rows: [
      { skill: 'Python & Data Pipelines', current: 74, benchmark: 86 },
      { skill: 'Prompt & Retrieval Design', current: 62, benchmark: 82 },
      { skill: 'Evaluation & Benchmarking', current: 35, benchmark: 80 },
      { skill: 'Model Serving & Latency', current: 26, benchmark: 78 },
    ],
  },
};

const MENTOR_PREVIEWS: Record<
  PersonaId,
  {
    name: string;
    style: string;
    voiceNote: string;
    reply: string;
    action: string;
  }
> = {
  senior: {
    name: 'Friendly Senior Mentor',
    style: 'Supportive · Practical',
    voiceNote: 'Warm pace · Clear next step',
    reply:
      'Pick one small dataset tonight and ship a working one-page dashboard before opening another tutorial. Once it runs end to end, you will know exactly which SQL or API concept is actually worth reviewing next.',
    action: 'Suggested tweak: Replace Week 1 theory videos with a 4-hour mini dashboard build.',
  },
  strict: {
    name: 'Strict Teacher Mode',
    style: 'Direct · Accountability',
    voiceNote: 'Measured pace · No fluff',
    reply:
      'Close every video tab right now. Watching someone else code is not studying. Give yourself ninety minutes to build a single login form connected to a real table—no copy-pasting, then review what broke.',
    action: 'Suggested tweak: Cut passive reading tasks in half and add two graded build checkpoints.',
  },
  future: {
    name: 'Future You (5 Years Ahead)',
    style: 'First-person · Reflective',
    voiceNote: 'Calm pace · Big picture',
    reply:
      'Remember when we felt behind because every playlist had forty hours left? The week we stopped trying to watch everything and shipped one messy, honest project was the week interviews finally clicked.',
    action: 'Suggested tweak: Anchor Week 2 around one deployable portfolio demo you can link on your resume.',
  },
};

export function LandingPage({
  themeMode,
  onChangeTheme,
  onSignIn,
  onGetStarted,
}: LandingPageProps) {
  const [activeTab, setActiveTab] = useState<PreviewTab>('simulator');
  const [weeklyHours, setWeeklyHours] = useState<number>(12);
  const [benchmarkRole, setBenchmarkRole] = useState<BenchmarkRole>('data');
  const [personaId, setPersonaId] = useState<PersonaId>('senior');

  const sim = useMemo(() => {
    const baselineHours = 8;
    const totalEffort = 148;
    const weeks = Math.max(4, Math.ceil(totalEffort / weeklyHours));
    const baselineWeeks = Math.max(4, Math.ceil(totalEffort / baselineHours));
    const deltaWeeks = baselineWeeks - weeks;

    const buildPct = weeklyHours >= 14 ? 52 : weeklyHours >= 10 ? 48 : 44;
    const learnPct = weeklyHours >= 14 ? 26 : 30;
    const practicePct = 100 - buildPct - learnPct;

    const paceBars = [1, 2, 3, 4].map((week) => {
      const hours = Math.round(weeklyHours * (week === 4 ? 1.05 : week === 1 ? 0.9 : 1));
      const pct = Math.min(100, Math.round((hours / 32) * 100));
      return { label: `Wk ${week}`, hours, pct };
    });

    return { weeks, baselineWeeks, deltaWeeks, buildPct, learnPct, practicePct, paceBars };
  }, [weeklyHours]);

  const currentBench = BENCHMARK_DATA[benchmarkRole];
  const currentPersona = MENTOR_PREVIEWS[personaId];

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 flex flex-col transition-colors">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1200px] h-full mx-auto px-5 sm:px-8 flex items-center justify-between gap-6">
          <a
            href="#top"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-lg"
          >
            <BrandMark size="sm" />
            <span className="font-display text-[17px] font-bold tracking-tight text-slate-900 dark:text-white">
              PathFinder AI
            </span>
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a
              href="#how-it-works"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              How it works
            </a>
            <a
              href="#inside-the-app"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Inside the app
            </a>
            <a
              href="#mentor-modes"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Mentor modes
            </a>
          </nav>

          <div className="flex items-center gap-2.5 sm:gap-3.5 shrink-0">
            <div
              role="group"
              aria-label="Theme mode"
              className="hidden sm:inline-flex items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
            >
              {(
                [
                  { mode: 'light', label: 'Light theme', icon: Sun },
                  { mode: 'dark', label: 'Dark theme', icon: Moon },
                  { mode: 'system', label: 'System theme', icon: Monitor },
                ] as const
              ).map(({ mode, label, icon: Icon }) => {
                const active = themeMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeTheme(mode)}
                    aria-label={label}
                    aria-pressed={active}
                    className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onSignIn}
              className="px-2.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Log in
            </button>

            <button
              type="button"
              onClick={onGetStarted}
              className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              Create account
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Centered Editorial Hero */}
        <section className="max-w-[1200px] mx-auto px-5 sm:px-8 pt-12 pb-12 lg:pt-16 lg:pb-16">
          <div className="max-w-[780px] mx-auto text-center space-y-6">
            <p className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
              Built for students and early-career builders
            </p>

            <h1 className="font-display text-[clamp(2.3rem,4.8vw,3.85rem)] font-bold tracking-[-0.03em] leading-[1.08] text-slate-900 dark:text-white">
              Know exactly{' '}
              <span className="text-[#2563EB] dark:text-blue-400">what to build next</span> to land
              your target role.
            </h1>

            <p className="text-base sm:text-[17px] leading-[1.65] text-slate-600 dark:text-slate-300 max-w-[640px] mx-auto">
              Upload your resume or list recent coursework to uncover concrete skill gaps, simulate
              your weekly study pace, and follow an editable roadmap backed by a voice-enabled AI
              mentor.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={onGetStarted}
                className="px-6 py-3 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-sm font-semibold text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Create free account</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="px-6 py-3 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                Log in to dashboard
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400 pt-1">
              <span>Resume &amp; notes upload</span>
              <span aria-hidden="true">·</span>
              <span>Interactive timeline forecast</span>
              <span aria-hidden="true">·</span>
              <span>Private SQL-saved workspace</span>
            </div>
          </div>

          {/* Wide Interactive Workspace Preview (Distinct from reference photo) */}
          <div className="mt-12 lg:mt-14 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-[0_14px_45px_rgba(15,23,42,0.06)] dark:shadow-none overflow-hidden">
            {/* Workspace Tab Strip */}
            <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <BrandMark size="sm" className="w-5 h-5 rounded" />
                <span>Interactive workspace preview</span>
              </div>

              <div
                role="tablist"
                aria-label="Preview module"
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 self-start sm:self-auto"
              >
                {(
                  [
                    { id: 'simulator', label: 'Hours Simulator', icon: Sliders },
                    { id: 'benchmarks', label: 'Skill Comparison', icon: BarChart2 },
                    { id: 'mentor', label: 'Voice Mentor', icon: Mic },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Interactive Module Content */}
            <div className="p-6 sm:p-8 lg:p-10">
              {activeTab === 'simulator' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
                  {/* Left: Slider & Forecast KPI Row */}
                  <div className="lg:col-span-6 space-y-6">
                    <div className="space-y-1.5">
                      <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                        See how weekly consistency changes your timeline
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-400">
                        Drag the slider to test how studying a few extra hours each week compresses
                        your path to interview readiness.
                      </p>
                    </div>

                    <div className="space-y-3 pt-1">
                      <div className="flex items-center justify-between text-sm">
                        <label
                          htmlFor="preview-hours-slider"
                          className="font-medium text-slate-700 dark:text-slate-200"
                        >
                          Weekly study commitment
                        </label>
                        <span className="font-mono font-semibold text-[#2563EB] dark:text-blue-400 tabular-nums">
                          {weeklyHours} hrs / week
                        </span>
                      </div>
                      <input
                        id="preview-hours-slider"
                        type="range"
                        min={4}
                        max={28}
                        step={1}
                        value={weeklyHours}
                        onChange={(e) => setWeeklyHours(Number(e.target.value))}
                        className="w-full"
                      />
                      <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                        <span>4 hrs</span>
                        <span>12 hrs</span>
                        <span>20 hrs</span>
                        <span>28 hrs</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Estimated finish
                        </div>
                        <div className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                          {sim.weeks} wks
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          vs. 8 hrs/wk pace
                        </div>
                        <div
                          className={`font-display text-2xl font-bold tabular-nums mt-0.5 ${
                            sim.deltaWeeks > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : sim.deltaWeeks < 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {sim.deltaWeeks > 0
                            ? `${sim.deltaWeeks} wks faster`
                            : sim.deltaWeeks < 0
                              ? `${Math.abs(sim.deltaWeeks)} wks slower`
                              : 'Baseline'}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Total focus
                        </div>
                        <div className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                          148 hrs
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right: Weekly Allocation Bar + 4-Week Column Pace */}
                  <div className="lg:col-span-6 space-y-6 lg:border-l lg:border-slate-200 lg:dark:border-slate-800 lg:pl-10">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                        <span>Recommended weekly time split</span>
                        <span className="font-mono text-slate-400 tabular-nums">100%</span>
                      </div>
                      <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full bg-[#2563EB] dark:bg-blue-500 transition-all duration-200"
                          style={{ width: `${sim.buildPct}%` }}
                          title={`Projects & Building: ${sim.buildPct}%`}
                        />
                        <div
                          className="h-full bg-slate-700 dark:bg-slate-400 transition-all duration-200"
                          style={{ width: `${sim.learnPct}%` }}
                          title={`Core Concepts: ${sim.learnPct}%`}
                        />
                        <div
                          className="h-full bg-emerald-500 dark:bg-emerald-400 transition-all duration-200"
                          style={{ width: `${sim.practicePct}%` }}
                          title={`Interview Practice: ${sim.practicePct}%`}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                        <span>Build projects · {sim.buildPct}%</span>
                        <span>Core concepts · {sim.learnPct}%</span>
                        <span>Interview drills · {sim.practicePct}%</span>
                      </div>
                    </div>

                    <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                      <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        First 4-week study volume
                      </div>
                      <div className="grid grid-cols-4 gap-4 items-end h-28 pt-2">
                        {sim.paceBars.map((bar) => (
                          <div key={bar.label} className="h-full flex flex-col justify-end gap-1.5">
                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 text-center tabular-nums">
                              {bar.hours}h
                            </span>
                            <div className="w-full flex-1 bg-slate-100 dark:bg-slate-800 rounded-md flex items-end overflow-hidden">
                              <div
                                className="w-full bg-[#2563EB]/90 dark:bg-blue-500/90 rounded-md transition-all duration-200"
                                style={{ height: `${bar.pct}%` }}
                              />
                            </div>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                              {bar.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'benchmarks' && (
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div className="space-y-1">
                      <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                        {currentBench.roleTitle}
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
                        {currentBench.summary}
                      </p>
                    </div>

                    <div
                      role="group"
                      aria-label="Select target role"
                      className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 self-start"
                    >
                      {(Object.keys(BENCHMARK_DATA) as BenchmarkRole[]).map((key) => {
                        const active = benchmarkRole === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setBenchmarkRole(key)}
                            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              active
                                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {BENCHMARK_DATA[key].label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-6 pt-2">
                    {currentBench.rows.map((row) => {
                      const gap = Math.max(0, row.benchmark - row.current);
                      return (
                        <div key={row.skill} className="space-y-2">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white">
                              {row.skill}
                            </span>
                            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                              {row.current}% current / {row.benchmark}% target
                            </span>
                          </div>
                          <div className="relative h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-[#2563EB] dark:bg-blue-500 rounded-full transition-all duration-300"
                              style={{ width: `${row.current}%` }}
                            />
                            <div
                              className="absolute top-0 bottom-0 w-0.5 bg-slate-900 dark:bg-white"
                              style={{ left: `${row.benchmark}%` }}
                              title={`Target benchmark: ${row.benchmark}%`}
                            />
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {gap === 0
                              ? 'Meets role benchmark'
                              : `${gap} pts below industry benchmark`}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === 'mentor' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                  <div className="lg:col-span-5 space-y-4">
                    <div className="space-y-1">
                      <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                        Pick the coaching voice you need today
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-400">
                        Each persona uses a distinct tone, speaking speed, and pitch—and never
                        overwrites your roadmap unless you explicitly confirm.
                      </p>
                    </div>

                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
                      {(Object.keys(MENTOR_PREVIEWS) as PersonaId[]).map((id) => {
                        const p = MENTOR_PREVIEWS[id];
                        const active = personaId === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setPersonaId(id)}
                            className={`w-full py-3.5 px-3 text-left flex items-center justify-between gap-3 transition-colors ${
                              active
                                ? 'bg-blue-50/70 dark:bg-blue-950/40'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <div>
                              <div
                                className={`text-sm font-semibold ${
                                  active
                                    ? 'text-[#2563EB] dark:text-blue-400'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {p.name}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {p.style}
                              </div>
                            </div>
                            <span className="text-xs font-mono text-slate-400 shrink-0">
                              {active ? 'Selected' : 'Preview'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="lg:col-span-7 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
                    <div className="space-y-1.5">
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        You asked
                      </span>
                      <p className="text-sm font-medium text-slate-900 dark:text-white">
                        “I keep jumping between tutorials. What should I do tonight?”
                      </p>
                    </div>

                    <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-[#2563EB] dark:text-blue-400">
                          {currentPersona.name}
                        </span>
                        <span>{currentPersona.voiceNote}</span>
                      </div>
                      <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                        {currentPersona.reply}
                      </p>
                      <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {currentPersona.action}
                        </span>
                        <button
                          type="button"
                          onClick={onGetStarted}
                          className="px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                        >
                          Try in workspace
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section
          id="how-it-works"
          className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40"
        >
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-16 lg:py-20 space-y-10">
            <div className="max-w-xl space-y-2">
              <p className="text-xs font-medium text-[#2563EB] dark:text-blue-400">
                How it works
              </p>
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                Three steps from scattered learning to steady weekly output
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 lg:gap-12">
              {[
                {
                  num: '01',
                  title: 'Bring your background',
                  desc: 'Drop in a resume PDF, TXT, or photo—or paste what you built recently—and pick every tech role you want to target.',
                },
                {
                  num: '02',
                  title: 'See where time pays off',
                  desc: 'Compare your current strengths against target benchmarks and test study-hour scenarios before committing to a schedule.',
                },
                {
                  num: '03',
                  title: 'Ship two portfolio projects',
                  desc: 'Follow checkable weekly tasks saved to your SQL account, ask your voice mentor when stuck, and apply edits only when ready.',
                },
              ].map((step) => (
                <div
                  key={step.num}
                  className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-2"
                >
                  <span className="text-xs font-mono text-slate-400 tabular-nums">{step.num}</span>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    {step.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Inside the App */}
        <section
          id="inside-the-app"
          className="border-t border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950"
        >
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-16 lg:py-20 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="max-w-xl space-y-2">
                <p className="text-xs font-medium text-[#2563EB] dark:text-blue-400">
                  Inside the app
                </p>
                <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Built for students who prefer action over endless playlists
                </h2>
              </div>
              <button
                type="button"
                onClick={onGetStarted}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563EB] dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 self-start md:self-auto"
              >
                <span>Open your workspace</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-6 border-y border-slate-200 dark:border-slate-800 md:border-y-0">
              {[
                {
                  icon: FileText,
                  title: 'Resume & Notes Extraction',
                  desc: 'Upload PDFs, text files, or notebook photos so you never retype past projects and coursework by hand.',
                },
                {
                  icon: Clock,
                  title: 'Realistic Study Pacing',
                  desc: 'Set 2 to 40 weekly hours and immediately inspect how extra time moves your target readiness date closer.',
                },
                {
                  icon: FolderGit2,
                  title: 'Custom Portfolio Blueprints',
                  desc: 'Every diagnosis pairs your weakest skill areas with two concrete project ideas and milestone checklists.',
                },
                {
                  icon: CheckCircle2,
                  title: 'Safe Roadmap Updates',
                  desc: 'Chat freely with your mentor without losing progress—changes apply only when you explicitly approve them.',
                },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="py-6 md:p-6 md:bg-white md:dark:bg-slate-900 md:border md:border-slate-200 md:dark:border-slate-800 md:rounded-xl flex items-start gap-4"
                  >
                    <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                        {feat.title}
                      </h3>
                      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                        {feat.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Mentor Modes Strip */}
        <section
          id="mentor-modes"
          className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40"
        >
          <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-16 lg:py-20 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="max-w-xl space-y-2">
                <p className="text-xs font-medium text-[#2563EB] dark:text-blue-400">
                  Mentor modes
                </p>
                <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Three coaching styles with natural spoken replies
                </h2>
              </div>
              <button
                type="button"
                onClick={onGetStarted}
                className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-sm font-semibold text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
              >
                <span>Create free account</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  icon: BookOpen,
                  title: 'Friendly Senior Mentor',
                  meta: 'Warm · Step-by-step',
                  desc: 'Encouraging, plain-language guidance that breaks overwhelming topics into manageable evening tasks.',
                },
                {
                  icon: CheckCircle2,
                  title: 'Strict Teacher Mode',
                  meta: 'Direct · High standards',
                  desc: 'Blunt feedback focused on finishing deliverables, eliminating distractions, and proving comprehension.',
                },
                {
                  icon: Mic,
                  title: 'Future You (5 Years Ahead)',
                  meta: 'Calm · First-person',
                  desc: 'Reflective advice from your future self reminding you which habits actually paid off over the long run.',
                },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <div
                    key={m.title}
                    className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-2"
                  >
                    <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                      <Icon className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0" />
                      <h3 className="text-base font-semibold">{m.title}</h3>
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{m.meta}</p>
                    <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                      {m.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2.5">
            <BrandMark size="sm" />
            <span className="font-display font-semibold text-slate-900 dark:text-white">
              PathFinder AI
            </span>
          </div>
          <div className="flex items-center gap-6">
            <a
              href="#how-it-works"
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              How it works
            </a>
            <a
              href="#inside-the-app"
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              Inside the app
            </a>
            <a
              href="#mentor-modes"
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              Mentor modes
            </a>
          </div>
          <span className="text-xs">© {new Date().getFullYear()} PathFinder AI</span>
        </div>
      </footer>
    </div>
  );
}
