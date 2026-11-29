export type SectionId = 'onboarding' | 'diagnosis' | 'roadmap' | 'mentor';

export type MentorPersona = 'senior' | 'strict' | 'future';

export interface UploadedResumeInfo {
  fileName: string;
  fileType: string;
  extractedSkills: string[];
}

export interface DiagnosticProfile {
  status: string;
  statusDetail: string;
  recentActivities: string[];
  recentWorkSummary: string;
  primaryStruggle: string;
  struggleDetail: string;
  targetRoles: string[];
  /** Legacy compatibility field for previously saved profiles */
  targetRole?: string;
  experienceHorizon: string;
  weeklyHours: number;
  timelineWeeks: number;
  uploadedResume?: UploadedResumeInfo | null;
}

export interface ResumeExtractionResult {
  status: string;
  summary: string;
  detectedSkills: string[];
  suggestedRoles: string[];
}

export interface StudyRule {
  title: string;
  detail: string;
}

export interface RecommendedPath {
  title: string;
  fitSummary: string;
  keyDifferentiator: string;
  readinessTimeline: string;
}

export interface ExistingSkill {
  name: string;
  currentLevel: string;
  evidence: string;
}

export interface MissingSkill {
  name: string;
  priority: 'Core' | 'High' | 'Supporting';
  whyItMatters: string;
  estimatedWeeks: string;
}

export interface RoadmapTask {
  id: string;
  title: string;
  detail: string;
  estimatedHours: number;
  category: 'Build' | 'Learn' | 'Ship' | 'Practice';
}

export interface RoadmapWeek {
  weekNumber: number;
  title: string;
  focusArea: string;
  milestoneOutcome: string;
  estimatedHours: number;
  tasks: RoadmapTask[];
}

export interface ProjectMilestone {
  id: string;
  text: string;
}

export interface PortfolioProject {
  id: string;
  title: string;
  tagline: string;
  problemStatement: string;
  skillGapsClosed: string[];
  techStack: string[];
  milestones: ProjectMilestone[];
  portfolioPitch: string;
}

export interface CareerAnalysis {
  generatedAt: string;
  momentumAudit: {
    headline: string;
    summary: string;
    whatWorked: string[];
    whatStalled: string[];
    honestVerdict: string;
  };
  studyApproach: {
    strategyName: string;
    coreShift: string;
    weeklySplit: string;
    actionRules: StudyRule[];
  };
  recommendedPaths: RecommendedPath[];
  skills: {
    existing: ExistingSkill[];
    missing: MissingSkill[];
  };
  roadmap: RoadmapWeek[];
  projects: PortfolioProject[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  persona?: MentorPersona;
  isVoice?: boolean;
  roadmapUpdated?: {
    summary: string;
    updatedAt: number;
  };
  suggestedRoadmapChange?: {
    summary: string;
    instruction: string;
  };
}
