import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  FileText,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { DiagnosticProfile, ResumeExtractionResult } from '../types';

interface DiagnosticOnboardingProps {
  initialProfile: DiagnosticProfile | null;
  isAnalyzing: boolean;
  error: string | null;
  onSubmit: (profile: DiagnosticProfile) => Promise<void>;
  hasExistingAnalysis: boolean;
  onViewDiagnosis: () => void;
}

const STATUS_OPTIONS = [
  'College Student',
  'Recent Graduate',
  'Self-Taught Learner',
  'Career Switcher',
  'Junior Developer',
  'Bootcamp Student',
];

const TARGET_ROLE_OPTIONS = [
  'Software Engineer',
  'Full-Stack Engineer',
  'Frontend Engineer',
  'Backend Engineer',
  'AI / ML Engineer',
  'Data Scientist',
  'Cloud & DevOps Engineer',
  'Mobile App Developer',
];

const STRUGGLE_OPTIONS = [
  {
    value: 'Tutorial hell — watching courses without building on my own',
    shortLabel: 'Tutorial hell',
    hint: 'Can follow videos, but freeze on a blank project',
  },
  {
    value: 'No clear direction — overwhelmed by too many stacks',
    shortLabel: 'No clear direction',
    hint: 'Not sure what to learn next or what employers expect',
  },
  {
    value: 'Lack of real portfolio projects',
    shortLabel: 'Need real projects',
    hint: 'Know the basics, but need standout projects for my resume',
  },
  {
    value: 'Inconsistent routine and losing momentum',
    shortLabel: 'Hard to stay consistent',
    hint: 'Study in bursts around classes/work, then burn out',
  },
  {
    value: 'Coding interviews and problem-solving confidence',
    shortLabel: 'Interview & DSA prep',
    hint: 'Struggle explaining code or solving timed problems',
  },
  {
    value: 'Starting projects but never finishing or deploying them',
    shortLabel: 'Struggling to ship',
    hint: 'Lots of half-finished repos, nothing live to show',
  },
];

const HORIZON_OPTIONS = [
  'Internship / Co-op',
  'Entry-Level / Junior Role',
  'Mid-Level Transition',
  'Freelance / Indie Builder',
];

const EXAMPLE_PROFILE: DiagnosticProfile = {
  status: 'College Student',
  statusDetail: '3rd year Computer Science student',
  recentActivities: [],
  recentWorkSummary:
    'I am a 3rd year CS student. Over the last 4 months I took a React & JavaScript course, wrote Python scripts for a data analysis class, and solved about 55 easy LeetCode problems. I built a small weather app and a classroom GPA tracker following tutorials, but I have not deployed a real full-stack or ML project from scratch yet.',
  primaryStruggle: 'Tutorial hell — watching courses without building on my own',
  struggleDetail: '',
  targetRoles: ['Software Engineer', 'AI / ML Engineer', 'Data Scientist'],
  experienceHorizon: 'Internship / Co-op',
  weeklyHours: 14,
  timelineWeeks: 6,
  uploadedResume: null,
};

function getInitialRoles(profile: DiagnosticProfile | null): string[] {
  if (!profile) return [];
  if (Array.isArray(profile.targetRoles) && profile.targetRoles.length > 0) {
    return profile.targetRoles;
  }
  if (profile.targetRole?.trim()) {
    return [profile.targetRole.trim()];
  }
  return [];
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export function DiagnosticOnboarding({
  initialProfile,
  isAnalyzing,
  error,
  onSubmit,
  hasExistingAnalysis,
  onViewDiagnosis,
}: DiagnosticOnboardingProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [profile, setProfile] = useState<DiagnosticProfile>(() => ({
    status: initialProfile?.status ?? 'College Student',
    statusDetail: initialProfile?.statusDetail ?? '',
    recentActivities: initialProfile?.recentActivities ?? [],
    recentWorkSummary: initialProfile?.recentWorkSummary ?? '',
    primaryStruggle: initialProfile?.primaryStruggle ?? '',
    struggleDetail: initialProfile?.struggleDetail ?? '',
    targetRoles: getInitialRoles(initialProfile),
    experienceHorizon: initialProfile?.experienceHorizon ?? 'Internship / Co-op',
    weeklyHours: initialProfile?.weeklyHours ?? 12,
    timelineWeeks: initialProfile?.timelineWeeks ?? 6,
    uploadedResume: initialProfile?.uploadedResume ?? null,
  }));

  const [customRoleInput, setCustomRoleInput] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileSelected = async (file: File) => {
    setUploadError(null);
    setValidationError(null);

    const maxBytes = 8 * 1024 * 1024;
    if (file.size > maxBytes) {
      setUploadError('File is too large. Please upload a file under 8 MB.');
      return;
    }

    let mimeType = file.type;
    if (!mimeType && file.name.toLowerCase().endsWith('.txt')) {
      mimeType = 'text/plain';
    } else if (!mimeType && file.name.toLowerCase().endsWith('.pdf')) {
      mimeType = 'application/pdf';
    }

    const supported = [
      'application/pdf',
      'text/plain',
      'image/png',
      'image/jpeg',
      'image/webp',
    ];
    if (!supported.includes(mimeType)) {
      setUploadError('Please upload a PDF, TXT, PNG, JPG, or WEBP resume or photo of your notes.');
      return;
    }

    setIsExtracting(true);
    try {
      const payload: {
        fileName: string;
        mimeType: string;
        base64Data?: string;
        textContent?: string;
      } = {
        fileName: file.name,
        mimeType,
      };

      if (mimeType === 'text/plain') {
        payload.textContent = await file.text();
      } else {
        payload.base64Data = await readFileAsBase64(file);
      }

      const response = await fetch('/api/extract-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Could not scan file (${response.status})`);
      }

      const extracted = data.extracted as ResumeExtractionResult;
      setProfile((prev) => {
        const mergedRoles =
          prev.targetRoles.length > 0
            ? prev.targetRoles
            : (extracted.suggestedRoles ?? []).filter((r) => Boolean(r.trim()));

        return {
          ...prev,
          status: extracted.status || prev.status || 'College Student',
          recentWorkSummary: extracted.summary || prev.recentWorkSummary,
          targetRoles: mergedRoles,
          uploadedResume: {
            fileName: file.name,
            fileType: mimeType,
            extractedSkills: extracted.detectedSkills ?? [],
          },
        };
      });
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Failed to scan file. You can still type your background directly.'
      );
    } finally {
      setIsExtracting(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveUpload = () => {
    setProfile((prev) => ({ ...prev, uploadedResume: null }));
    setUploadError(null);
  };

  const toggleTargetRole = (role: string) => {
    setValidationError(null);
    setProfile((prev) => {
      const exists = prev.targetRoles.includes(role);
      return {
        ...prev,
        targetRoles: exists
          ? prev.targetRoles.filter((r) => r !== role)
          : [...prev.targetRoles, role],
      };
    });
  };

  const handleAddCustomRole = () => {
    const cleaned = customRoleInput.trim();
    if (!cleaned) return;
    setValidationError(null);
    setProfile((prev) => ({
      ...prev,
      targetRoles: prev.targetRoles.includes(cleaned)
        ? prev.targetRoles
        : [...prev.targetRoles, cleaned],
    }));
    setCustomRoleInput('');
  };

  const validateStep1 = (): boolean => {
    if (
      profile.recentWorkSummary.trim().length < 10 &&
      !profile.uploadedResume?.extractedSkills.length
    ) {
      setValidationError(
        'Upload a resume/notes photo or write a quick sentence about what you are doing and learning.'
      );
      return false;
    }
    setValidationError(null);
    return true;
  };

  const validateStep2 = (): boolean => {
    if (profile.targetRoles.length === 0) {
      setValidationError('Check at least one target career role (you can select multiple).');
      return false;
    }
    if (!profile.primaryStruggle.trim()) {
      setValidationError('Pick your biggest struggle so we can build a custom study plan around it.');
      return false;
    }
    setValidationError(null);
    return true;
  };

  const handleContinue = () => {
    if (!validateStep1()) return;
    setStep(2);
  };

  const handleFinalSubmit = async () => {
    if (!validateStep1()) {
      setStep(1);
      return;
    }
    if (!validateStep2()) return;
    await onSubmit(profile);
  };

  const handleLoadExample = () => {
    setProfile(EXAMPLE_PROFILE);
    setValidationError(null);
    setUploadError(null);
    setStep(2);
  };

  const handleReset = () => {
    setProfile({
      status: 'College Student',
      statusDetail: '',
      recentActivities: [],
      recentWorkSummary: '',
      primaryStruggle: '',
      struggleDetail: '',
      targetRoles: [],
      experienceHorizon: 'Internship / Co-op',
      weeklyHours: 12,
      timelineWeeks: 6,
      uploadedResume: null,
    });
    setCustomRoleInput('');
    setValidationError(null);
    setUploadError(null);
    setStep(1);
  };

  // Combine built-in roles + any custom roles the user added
  const allDisplayedRoles = Array.from(
    new Set([...TARGET_ROLE_OPTIONS, ...profile.targetRoles])
  );

  if (isAnalyzing) {
    return (
      <div className="space-y-6 py-4">
        <div className="border border-white/[0.08] bg-[#12151E] rounded-xl p-8">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center shrink-0">
              <Loader2 className="w-5 h-5 text-blue-400 animate-spin" />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-semibold text-white">
                Building your Diagnosis & Roadmap
              </h2>
              <p className="text-sm text-slate-400 max-w-2xl">
                Analyzing your background for{' '}
                <span className="text-slate-200 font-medium">
                  {profile.targetRoles.join(', ')}
                </span>{' '}
                and pacing a{' '}
                <span className="font-mono tabular-nums text-slate-200">
                  {profile.timelineWeeks}-week
                </span>{' '}
                plan at{' '}
                <span className="font-mono tabular-nums text-slate-200">
                  {profile.weeklyHours} hrs/wk
                </span>
                . Usually takes just a few seconds.
              </p>
            </div>
          </div>

          <div className="mt-7 grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              'Auditing your recent momentum',
              'Mapping existing vs. missing skills',
              'Creating weekly checklist & 2 projects',
            ].map((item, idx) => (
              <div
                key={item}
                className="border border-white/[0.06] bg-[#0E1118] rounded-lg p-4 space-y-3"
              >
                <div className="text-xs font-mono text-slate-500 tabular-nums">
                  0{idx + 1} · Running
                </div>
                <div className="text-sm text-slate-300">{item}</div>
                <div className="h-1.5 w-full bg-white/[0.06] rounded-full overflow-hidden">
                  <div className="h-full w-2/3 bg-blue-500/70 rounded-full animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 border-b border-white/[0.08] pb-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-mono text-blue-400 tracking-wide">
            01. Quick Diagnostic Intake · 2 fast steps
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Tell us where you are right now — get a clear plan in seconds
          </h1>
          <p className="text-sm sm:text-[15px] text-slate-400 leading-relaxed">
            Upload your resume or notes for automatic skill extraction, or type freely in one box.
            Then pick one or more target roles and your weekly hours.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {hasExistingAnalysis && (
            <button
              type="button"
              onClick={onViewDiagnosis}
              className="px-4 py-2.5 text-sm font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.09] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              View Current Plan
            </button>
          )}
          <button
            type="button"
            onClick={handleLoadExample}
            className="px-4 py-2.5 text-sm font-medium text-blue-300 hover:text-blue-200 bg-blue-500/10 hover:bg-blue-500/15 border border-blue-500/25 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Try Example Student
          </button>
        </div>
      </div>

      {/* 2-Step Switcher */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => {
            setValidationError(null);
            setStep(1);
          }}
          className={`flex items-center gap-3 px-4 py-3 rounded-lg border text-left transition-colors ${
            step === 1
              ? 'bg-[#151A26] border-blue-500/55 text-white'
              : 'bg-[#12151E] border-white/[0.08] text-slate-300 hover:border-white/[0.16]'
          }`}
        >
          <span
            className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-mono tabular-nums shrink-0 ${
              step === 1
                ? 'bg-blue-600 text-white font-semibold'
                : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
            }`}
          >
            {step > 1 ? <Check className="w-3.5 h-3.5" /> : '1'}
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate">Step 1: Your Background</div>
            <div className="text-xs text-slate-400 truncate">
              Upload resume/photo or type freely
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={handleContinue}
          className={`flex items-center gap-3 px-4 py-3 rounded-lg border text-left transition-colors ${
            step === 2
              ? 'bg-[#151A26] border-blue-500/55 text-white'
              : 'bg-[#12151E] border-white/[0.08] text-slate-400 hover:text-slate-200 hover:border-white/[0.16]'
          }`}
        >
          <span
            className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-mono tabular-nums shrink-0 ${
              step === 2
                ? 'bg-blue-600 text-white font-semibold'
                : 'bg-white/[0.06] text-slate-400'
            }`}
          >
            2
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate">Step 2: Roles & Schedule</div>
            <div className="text-xs text-slate-400 truncate">
              Multi-select roles, struggle & hours
            </div>
          </div>
        </button>
      </div>

      {/* Main Step Surface */}
      <div className="border border-white/[0.08] bg-[#12151E] rounded-xl p-6 sm:p-8 space-y-7">
        {step === 1 && (
          <div className="space-y-7">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Option A: Quick Upload */}
              <div className="lg:col-span-5 flex flex-col space-y-3">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-blue-400">Option A · Quick Upload</div>
                  <h2 className="text-base font-semibold text-white">
                    Upload Resume or Notes Photo
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Drop a PDF, TXT, or photo (PNG/JPG) of your resume or study notes. Gemini will
                    extract your skills and auto-fill your summary.
                  </p>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFileSelected(file);
                  }}
                  className="hidden"
                  aria-label="Upload resume or study notes"
                />

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleFileSelected(file);
                  }}
                  className={`flex-1 min-h-[190px] rounded-xl border border-dashed p-5 flex flex-col items-center justify-center text-center gap-3 transition-colors ${
                    isDragging
                      ? 'border-blue-400 bg-blue-500/10'
                      : 'border-white/[0.16] bg-[#0D1017] hover:border-white/[0.28]'
                  }`}
                >
                  {isExtracting ? (
                    <div className="space-y-2.5 py-4">
                      <Loader2 className="w-6 h-6 text-blue-400 animate-spin mx-auto" />
                      <div className="text-sm font-medium text-white">
                        Scanning your document...
                      </div>
                      <p className="text-xs text-slate-400">
                        Extracting skills and background with Gemini Flash
                      </p>
                    </div>
                  ) : profile.uploadedResume ? (
                    <div className="w-full space-y-3 text-left">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileText className="w-5 h-5 text-emerald-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-white truncate">
                              {profile.uploadedResume.fileName}
                            </div>
                            <div className="text-xs text-emerald-400">
                              Scanned & auto-filled
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleRemoveUpload}
                          aria-label="Remove uploaded file"
                          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {profile.uploadedResume.extractedSkills.length > 0 && (
                        <div className="pt-2.5 border-t border-white/[0.08] space-y-1">
                          <div className="text-[11px] font-mono text-slate-500">
                            Detected Skills ({profile.uploadedResume.extractedSkills.length})
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed">
                            {profile.uploadedResume.extractedSkills.join(' · ')}
                          </p>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors"
                      >
                        Replace file
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="w-10 h-10 rounded-lg bg-white/[0.05] border border-white/[0.08] flex items-center justify-center">
                        <Upload className="w-5 h-5 text-slate-300" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-slate-200">
                          Drop resume or photo here
                        </p>
                        <p className="text-xs text-slate-500">
                          PDF, TXT, PNG, JPG, or WEBP · up to 8 MB
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-4 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.13] border border-white/[0.1] text-xs font-medium text-white transition-colors whitespace-nowrap"
                      >
                        Choose File
                      </button>
                    </>
                  )}
                </div>

                {uploadError && (
                  <p role="alert" className="text-xs text-red-300">
                    {uploadError}
                  </p>
                )}
              </div>

              {/* Option B: Quick Entry */}
              <div className="lg:col-span-7 flex flex-col space-y-3">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-blue-400">Option B · Quick Entry</div>
                  <h2 className="text-base font-semibold text-white">
                    What are you doing right now & what have you built or studied?
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Type freely in plain English — your year/major, courses watched, languages used,
                    or projects you tried. If you uploaded a file, you can tweak the summary here.
                  </p>
                </div>

                <textarea
                  id="quick-entry-summary"
                  value={profile.recentWorkSummary}
                  onChange={(e) => {
                    setValidationError(null);
                    setProfile((p) => ({ ...p, recentWorkSummary: e.target.value }));
                  }}
                  placeholder="Example: I'm a 2nd-year CS student. Over the past 3 months I learned Python basics, watched a React crash course on YouTube, and built a simple note-taking app. I want to land my first summer internship but haven't built a full backend or AI project on my own yet..."
                  className="flex-1 min-h-[190px] w-full px-4 py-3.5 text-sm bg-[#0B0D12] border border-white/[0.12] rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500/70 transition-colors resize-y leading-relaxed"
                />
              </div>
            </div>

            {/* Compact Current Stage Selector */}
            <div className="pt-5 border-t border-white/[0.08] space-y-3">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-sm font-medium text-slate-200">
                  Current Status
                </span>
                <span className="text-xs text-slate-500">Pick one that fits best</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {STATUS_OPTIONS.map((statusOption) => {
                  const active = profile.status === statusOption;
                  return (
                    <button
                      key={statusOption}
                      type="button"
                      onClick={() => setProfile((p) => ({ ...p, status: statusOption }))}
                      className={`px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-blue-600/20 border-blue-500/60 text-white'
                          : 'bg-[#0D1017] border-white/[0.08] text-slate-400 hover:text-slate-200 hover:border-white/[0.18]'
                      }`}
                    >
                      {statusOption}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-8">
            {/* Multi-Select Target Career Roles */}
            <div className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                <div>
                  <h2 className="text-lg font-semibold text-white">
                    Which target career roles are you aiming for?
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-400">
                    Select one or multiple roles — we will find the overlapping skills and build a
                    unified plan.
                  </p>
                </div>
                <span className="text-xs font-mono text-blue-400 tabular-nums shrink-0">
                  {profile.targetRoles.length} selected
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {allDisplayedRoles.map((role) => {
                  const checked = profile.targetRoles.includes(role);
                  return (
                    <label
                      key={role}
                      className={`px-3.5 py-3 rounded-lg border cursor-pointer flex items-center gap-3 transition-colors min-h-[46px] ${
                        checked
                          ? 'bg-blue-600/15 border-blue-500/60 text-white'
                          : 'bg-[#0D1017] border-white/[0.08] text-slate-300 hover:border-white/[0.18]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTargetRole(role)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                          checked
                            ? 'bg-blue-500 border-blue-500 text-white'
                            : 'bg-[#0B0D12] border-white/[0.25]'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3 stroke-[2.75]" />}
                      </span>
                      <span className="text-sm font-medium leading-snug">{role}</span>
                    </label>
                  );
                })}
              </div>

              {/* Add Custom Role */}
              <div className="flex items-center gap-2 max-w-md pt-1">
                <input
                  type="text"
                  value={customRoleInput}
                  onChange={(e) => setCustomRoleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomRole();
                    }
                  }}
                  placeholder="Add another role (e.g., Cybersecurity, Game Dev)..."
                  className="flex-1 px-3.5 py-2 text-xs sm:text-sm bg-[#0B0D12] border border-white/[0.1] rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500/60"
                />
                <button
                  type="button"
                  onClick={handleAddCustomRole}
                  disabled={!customRoleInput.trim()}
                  className="px-3.5 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-35 text-xs sm:text-sm font-medium text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>
            </div>

            {/* Biggest Struggle */}
            <div className="pt-6 border-t border-white/[0.08] space-y-3.5">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  What is your biggest struggle right now?
                </h2>
                <p className="text-xs sm:text-sm text-slate-400">
                  We will tailor your Custom Study Approach to fix this exact roadblock.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {STRUGGLE_OPTIONS.map((option) => {
                  const active = profile.primaryStruggle === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        setValidationError(null);
                        setProfile((p) => ({ ...p, primaryStruggle: option.value }));
                      }}
                      className={`p-4 rounded-lg border text-left transition-colors space-y-1 ${
                        active
                          ? 'bg-blue-600/15 border-blue-500/60 text-white'
                          : 'bg-[#0D1017] border-white/[0.08] text-slate-200 hover:border-white/[0.18]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">{option.shortLabel}</span>
                        {active && <Check className="w-4 h-4 text-blue-400 shrink-0" />}
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">{option.hint}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Weekly Hours, Career Stage & Horizon */}
            <div className="pt-6 border-t border-white/[0.08] grid grid-cols-1 lg:grid-cols-2 gap-7 items-start">
              <div className="space-y-4">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-medium text-slate-200 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-blue-400" />
                    Available Weekly Hours
                  </span>
                  <span className="text-xl font-mono font-semibold text-white tabular-nums">
                    {profile.weeklyHours}{' '}
                    <span className="text-xs font-normal text-slate-400">hrs / week</span>
                  </span>
                </div>

                <input
                  type="range"
                  min={4}
                  max={40}
                  step={1}
                  value={profile.weeklyHours}
                  onChange={(e) =>
                    setProfile((p) => ({ ...p, weeklyHours: Number(e.target.value) }))
                  }
                  className="w-full"
                  aria-label="Available weekly hours"
                />

                <div className="flex flex-wrap gap-2">
                  {[6, 10, 15, 20, 30].map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      onClick={() => setProfile((p) => ({ ...p, weeklyHours: hrs }))}
                      className={`px-3 py-1.5 rounded-md border text-xs font-mono tabular-nums transition-colors ${
                        profile.weeklyHours === hrs
                          ? 'bg-blue-500/15 border-blue-500/60 text-blue-200'
                          : 'bg-[#0D1017] border-white/[0.08] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {hrs} hrs/wk
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-sm font-medium text-slate-200 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-blue-400" />
                    Roadmap Length
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[4, 6, 8].map((weeks) => {
                      const active = profile.timelineWeeks === weeks;
                      return (
                        <button
                          key={weeks}
                          type="button"
                          onClick={() => setProfile((p) => ({ ...p, timelineWeeks: weeks }))}
                          className={`px-3 py-2 rounded-lg border text-xs sm:text-sm font-medium transition-colors ${
                            active
                              ? 'bg-blue-600/20 border-blue-500/60 text-white'
                              : 'bg-[#0D1017] border-white/[0.08] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span className="font-mono tabular-nums">{weeks}</span> Weeks
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-400">Target Goal</div>
                  <div className="flex flex-wrap gap-2">
                    {HORIZON_OPTIONS.map((horizon) => {
                      const active = profile.experienceHorizon === horizon;
                      return (
                        <button
                          key={horizon}
                          type="button"
                          onClick={() =>
                            setProfile((p) => ({ ...p, experienceHorizon: horizon }))
                          }
                          className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-blue-600/20 border-blue-500/60 text-white'
                              : 'bg-[#0D1017] border-white/[0.08] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {horizon}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Errors */}
        {(validationError || error) && (
          <div
            role="alert"
            className="px-4 py-3 rounded-lg border border-red-500/35 bg-red-500/10 text-sm text-red-200"
          >
            {validationError ?? error}
          </div>
        )}

        {/* Navigation Footer */}
        <div className="flex items-center justify-between gap-4 pt-5 border-t border-white/[0.08]">
          {step === 1 ? (
            <button
              type="button"
              onClick={handleReset}
              className="px-3.5 py-2.5 rounded-lg border border-white/[0.09] text-xs sm:text-sm font-medium text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear Form
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setValidationError(null);
                setStep(1);
              }}
              className="px-4 py-2.5 rounded-lg border border-white/[0.1] text-sm font-medium text-slate-300 hover:bg-white/[0.05] flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Background
            </button>
          )}

          {step === 1 ? (
            <button
              type="button"
              onClick={handleContinue}
              disabled={isExtracting}
              className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-medium text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              Next: Pick Target Roles
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinalSubmit}
              className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              Generate Career Diagnosis
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
