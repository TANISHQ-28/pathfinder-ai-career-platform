export type SectionId =
  | 'progress'
  | 'explorer'
  | 'onboarding'
  | 'diagnosis'
  | 'assessments'
  | 'interviews'
  | 'projects'
  | 'roadmap'
  | 'adaptive'
  | 'mentor'
  | 'profile';

export type MentorPersona = 'senior' | 'strict' | 'future';

export type MilestoneStatus = 'not_started' | 'in_progress' | 'completed';

export type ProjectStatus = 'not_started' | 'in_progress' | 'completed';

export type InterviewFocus = 'Technical' | 'Behavioral' | 'Project Deep-Dive';

export type GapSeverity = 'High' | 'Medium' | 'Low';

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
  education?: string;
  academicYearOrExp?: string;
  careerInterests?: string[];
  achievements?: string[];
  primaryCareerRole?: string;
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
  roleRank?: 'primary' | 'alternative' | null;
  evidenceBasis?: string | null;
  assumptionsOrUncertainty?: string | null;
  whyNotNowOrTradeoff?: string | null;
}

export interface ExistingSkill {
  name: string;
  currentLevel: string;
  evidence: string;
  gapStatus?: 'strong' | 'needs_improvement' | null;
  verificationNote?: string | null;
}

export interface MissingSkill {
  name: string;
  priority: 'Core' | 'High' | 'Supporting';
  whyItMatters: string;
  estimatedWeeks: string;
  learningResources?: string[];
  demonstratedStatus?: 'missing' | 'needs_improvement' | 'not_demonstrated' | null;
  howToPractice?: string | null;
  successCriteria?: string | null;
  nextStepAfter?: string | null;
}

export interface RoadmapTask {
  id: string;
  title: string;
  detail: string;
  estimatedHours: number;
  category: 'Build' | 'Learn' | 'Ship' | 'Practice';
  whyItMatters?: string | null;
  practiceMethod?: string | null;
  successCriteria?: string | null;
  nextStep?: string | null;
}

export interface RoadmapWeek {
  weekNumber: number;
  title: string;
  focusArea: string;
  milestoneOutcome: string;
  estimatedHours: number;
  tasks: RoadmapTask[];
  topics?: string[];
  requiredSkills?: string[];
  resources?: string[];
  phase?: string | null;
  learningObjective?: string | null;
  prerequisites?: string[] | null;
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
  primaryDirection?: string | null;
  guidanceConfidence?: 'high' | 'medium' | 'low' | null;
  inputLimitations?: string[] | null;
  nextImmediateAction?: string | null;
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

export interface AuthUser {
  id: number;
  uid: string;
  authUserId?: string | null;
  email: string;
  fullName: string;
  authProvider: string;
}

export interface RoadmapMilestoneRecord {
  id: number;
  roadmapId: number;
  weekNumber: number | null;
  milestoneKey: string;
  milestoneType: 'week' | 'task' | 'project_milestone';
  title: string;
  detail: string;
  category: string | null;
  estimatedHours: number | null;
  status: MilestoneStatus;
  isCompleted: boolean;
  completedAt: string | null;
  updatedAt: string;
}

export interface SavedRoadmapSummary {
  id: number;
  assessmentId: number | null;
  parentRoadmapId?: number | null;
  title: string;
  targetRoles: string[];
  source: 'diagnosis' | 'customization' | 'mentor' | 'adaptive';
  changeSummary: string | null;
  adaptationReason?: Record<string, unknown> | null;
  isActive: boolean;
  totalWeeks: number;
  completedWeeks: number;
  totalTasks: number;
  completedTasks: number;
  completionPct: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavedRoadmapDetail extends SavedRoadmapSummary {
  analysis: CareerAnalysis;
  completedIds: string[];
  milestoneStatuses: Record<string, MilestoneStatus>;
  milestones: RoadmapMilestoneRecord[];
}

export interface CareerAssessmentSnapshot {
  id: number;
  responses: Record<string, unknown>;
  resultSummary: Record<string, unknown>;
  targetRoles: string[];
  weeklyHours: number;
  timelineWeeks: number;
  createdAt: string;
}

export interface UpdateBannerState {
  summary: string;
  source: 'mentor' | 'roadmap' | 'adaptive';
  unseen: boolean;
}

// ─── New Enhanced Platform Domain Types ───

export interface CareerRoleSkillReq {
  skill: string;
  requiredProficiency: number;
  importance: 'Core' | 'Important' | 'Bonus';
  whyItMatters: string;
  suggestedResource: string;
}

export interface CareerRoleRecord {
  id: number;
  slug: string;
  title: string;
  category: string;
  description: string;
  essentialSkills: CareerRoleSkillReq[];
  recommendedTech: string[];
  isCustom: boolean;
  createdByUserId: number | null;
}

export interface UserSkillRecord {
  id: number;
  skillName: string;
  skillKey: string;
  selfReportedLevel: number;
  verifiedScore: number | null;
  verificationCount: number;
  source: 'self' | 'resume' | 'assessment';
  lastAssessedAt: string | null;
  updatedAt: string;
}

export interface AssessmentQuestion {
  id: string;
  type: 'mcq' | 'practical';
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  skillTag: string;
  rubricKeywords?: string[];
}

export interface AssessmentAnswerResult {
  questionId: string;
  skillTag: string;
  type: 'mcq' | 'practical';
  userAnswer: string;
  selectedIndex: number | null;
  isCorrect: boolean;
  scoreEarned: number;
  explanation: string;
}

export interface AssessmentAttemptRecord {
  id: number;
  topic: string;
  targetRole: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  questions: AssessmentQuestion[];
  answers: AssessmentAnswerResult[] | null;
  scorePct: number | null;
  correctCount: number | null;
  totalQuestions: number;
  status: 'in_progress' | 'completed';
  createdAt: string;
}

export interface InterviewQuestionItem {
  id: string;
  question: string;
  competency: string;
  difficulty: string;
  hint: string;
}

export interface InterviewAnswerEvaluation {
  questionId: string;
  userAnswer: string;
  correctness: number;
  clarity: number;
  relevance: number;
  depth: number;
  overallScore: number;
  feedback: string;
  keyConcepts: string[];
  suggestedStructure: string;
}

export interface InterviewSessionRecord {
  id: number;
  targetRole: string;
  focus: InterviewFocus;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  questions: InterviewQuestionItem[];
  evaluations: InterviewAnswerEvaluation[] | null;
  overallScore: number | null;
  recommendations: string[];
  status: 'in_progress' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface UserProjectRecord {
  id: number;
  projectKey: string;
  title: string;
  description: string;
  problemSolved: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  estimatedTime: string;
  skills: string[];
  deliverables: string[];
  checklist: { id: string; text: string }[];
  checkedSteps: string[];
  extensions: string[];
  status: ProjectStatus;
  resumeBullet: string;
  source: 'diagnosis' | 'custom' | 'recommended';
  createdAt: string;
  updatedAt: string;
}

export interface ProgressRecordPoint {
  id: number;
  readinessScore: number;
  roadmapCompletionPct: number;
  assessmentAvgPct: number | null;
  projectsCompleted: number;
  skillsVerified: number;
  recordedAt: string;
}

export interface ActivityLogItem {
  id: number;
  actionType: string;
  title: string;
  detail: string;
  createdAt: string;
}

export interface ProgressDashboardSummary {
  overallReadinessScore: number | null;
  roadmapCompletionPct: number;
  completedMilestones: number;
  inProgressMilestones: number;
  totalMilestones: number;
  completedTasks: number;
  totalTasks: number;
  projectsCompleted: number;
  projectsInProgress: number;
  projectsTotal: number;
  assessmentAveragePct: number | null;
  assessmentAttemptsCount: number;
  skillsTotal: number;
  skillsVerifiedCount: number;
  skillDistribution: { label: string; count: number }[];
  interviewSessionsCount: number;
  interviewAveragePct: number | null;
  supportingEvidenceWeightedAvg?: number | null;
  interviewCompetencyCount?: number;
  masteredSkillsCount?: number;
  persistentWeaknessesCount?: number;
  pendingAdaptationsCount?: number;
  history: ProgressRecordPoint[];
  recentActivity: ActivityLogItem[];
}

// ─── Phase 2.4 Adaptive Learning Domain Types ───

export type ProgressionState =
  | 'mastered'
  | 'improving'
  | 'steady'
  | 'declining'
  | 'persistent_weakness'
  | 'needs_verification';

export type EvidenceBasis =
  | 'assessment'
  | 'assessment_and_interview'
  | 'interview_only'
  | 'self_only';

export type AdaptationStatus = 'pending' | 'applied' | 'dismissed' | 'superseded';

export type AdaptationTriggerType =
  | 'add_practice'
  | 'advance_topic'
  | 'add_revision'
  | 'deprioritize'
  | 'repace'
  | 'mixed';

export interface SkillProgressionSummary {
  skillKey: string;
  skillName: string;
  state: ProgressionState;
  evidenceBasis: EvidenceBasis;
  verifiedScore: number | null;
  selfReportedLevel: number | null;
  weightedScore: number | null;
  assessmentAvg: number | null;
  interviewAvg: number | null;
  assessmentCount: number;
  interviewCount: number;
  windowEventCount: number;
  maxDifficulty: 'Beginner' | 'Intermediate' | 'Advanced' | null;
  deltaPoints: number | null;
  daysSinceLastEvidence: number | null;
  lastEventAt: string | null;
  confidenceNote: string;
  lowSingleSignal: boolean;
}

export interface ProgressionCounts {
  mastered: number;
  improving: number;
  steady: number;
  declining: number;
  persistentWeakness: number;
  needsVerification: number;
}

export interface SkillProgressionOverview {
  skills: SkillProgressionSummary[];
  summary: ProgressionCounts;
}

export interface ProposedAddedTask {
  id: string;
  weekNumber: number;
  skillKey?: string;
  skillName?: string;
  title: string;
  detail: string;
  category: string;
  estimatedHours: number;
}

export interface ProposedModifiedTask {
  id: string;
  weekNumber: number;
  skillName?: string;
  previousTitle?: string;
  title: string;
  detail: string;
  category: string;
  estimatedHours: number;
}

export interface ProposedDeprioritizedTask {
  id: string;
  weekNumber: number;
  skillName?: string;
  previousTitle?: string;
  title: string;
  previousHours?: number;
  estimatedHours: number;
}

export interface AdaptationProposalDetails {
  triggerTypes?: AdaptationTriggerType[];
  affectedSkills?: string[];
  evidenceSummary?: string[];
  rationale?: string;
  changeSummary?: string;
  preservedCompletedCount?: number;
  addedTasks?: ProposedAddedTask[];
  modifiedTasks?: ProposedModifiedTask[];
  deprioritizedTasks?: ProposedDeprioritizedTask[];
  reprioritizedWeeks?: number[];
  repaceRequested?: boolean;
  weeklyHoursBudget?: number;
}

export interface RoadmapAdaptationRecord {
  id: number;
  baseRoadmapId: number;
  resultRoadmapId: number | null;
  status: AdaptationStatus;
  triggerType: AdaptationTriggerType;
  triggerSignature: string;
  triggerEventIds: number[];
  proposal: AdaptationProposalDetails;
  usedLlm: boolean;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AdaptiveRecommendationsResponse {
  recommendations: RoadmapAdaptationRecord[];
  activeRoadmapId: number | null;
}

export interface EvaluateAdaptationResponse {
  created: boolean;
  recommendation: RoadmapAdaptationRecord | null;
  reason: string | null;
}

export interface ApplyAdaptationResponse {
  recommendation: RoadmapAdaptationRecord;
  roadmapId: number;
  changeSummary: string;
  adaptationReason: Record<string, unknown>;
  usedLlm: boolean;
  fallbackUsed: boolean;
}

export interface DismissAdaptationResponse {
  recommendation: RoadmapAdaptationRecord;
}

export interface RoadmapLineageNode {
  id: number;
  parentRoadmapId: number | null;
  title: string;
  source: 'diagnosis' | 'customization' | 'mentor' | 'adaptive';
  isActive: boolean;
  changeSummary: string | null;
  adaptationReason: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoadmapLineageResponse {
  roadmapId: number;
  lineage: RoadmapLineageNode[];
}
