import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  authProvider: text('auth_provider').notNull().default('email'),
  passwordHash: text('password_hash'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_sessions_user_id').on(t.userId)]
);

export const careerProfiles = pgTable('career_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  status: text('status').notNull().default('College Student'),
  statusDetail: text('status_detail').notNull().default(''),
  recentActivitiesJson: text('recent_activities_json').notNull().default('[]'),
  recentWorkSummary: text('recent_work_summary').notNull().default(''),
  primaryStruggle: text('primary_struggle').notNull().default(''),
  struggleDetail: text('struggle_detail').notNull().default(''),
  targetRolesJson: text('target_roles_json').notNull().default('[]'),
  experienceHorizon: text('experience_horizon').notNull().default('Internship / Co-op'),
  weeklyHours: integer('weekly_hours').notNull().default(12),
  timelineWeeks: integer('timeline_weeks').notNull().default(6),
  uploadedResumeJson: text('uploaded_resume_json'),
  education: text('education').notNull().default(''),
  academicYearOrExp: text('academic_year_or_exp').notNull().default(''),
  careerInterestsJson: text('career_interests_json').notNull().default('[]'),
  achievementsJson: text('achievements_json').notNull().default('[]'),
  primaryCareerRole: text('primary_career_role').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const careerAnalyses = pgTable('career_analyses', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  analysisJson: text('analysis_json').notNull(),
  completedIdsJson: text('completed_ids_json').notNull().default('[]'),
  milestoneStatusesJson: text('milestone_statuses_json').notNull().default('{}'),
  lastUpdateBannerJson: text('last_update_banner_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const mentorMessages = pgTable(
  'mentor_messages',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    clientId: text('client_id').notNull(),
    role: text('role').notNull(),
    content: text('content').notNull(),
    persona: text('persona'),
    isVoice: boolean('is_voice').notNull().default(false),
    roadmapUpdatedJson: text('roadmap_updated_json'),
    suggestedRoadmapChangeJson: text('suggested_roadmap_change_json'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_mentor_messages_user_id').on(t.userId)]
);

export const careerRoles = pgTable(
  'career_roles',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    category: text('category').notNull(),
    description: text('description').notNull(),
    essentialSkillsJson: text('essential_skills_json').notNull().default('[]'),
    recommendedTechJson: text('recommended_tech_json').notNull().default('[]'),
    isCustom: boolean('is_custom').notNull().default(false),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_career_roles_created_by').on(t.createdByUserId)]
);

export const userSkills = pgTable(
  'user_skills',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    skillName: text('skill_name').notNull(),
    skillKey: text('skill_key').notNull(),
    selfReportedLevel: integer('self_reported_level').notNull().default(40),
    verifiedScore: integer('verified_score'),
    verificationCount: integer('verification_count').notNull().default(0),
    source: text('source').notNull().default('self'),
    lastAssessedAt: timestamp('last_assessed_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('idx_user_skills_user_key').on(t.userId, t.skillKey),
    index('idx_user_skills_user_id').on(t.userId),
  ]
);

export const assessmentAttempts = pgTable(
  'assessment_attempts',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    topic: text('topic').notNull(),
    targetRole: text('target_role').notNull(),
    difficulty: text('difficulty').notNull(),
    questionsJson: text('questions_json').notNull(),
    answersJson: text('answers_json'),
    scorePct: integer('score_pct'),
    correctCount: integer('correct_count'),
    totalQuestions: integer('total_questions').notNull(),
    status: text('status').notNull().default('in_progress'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_assessment_attempts_user_id').on(t.userId)]
);

export const interviewSessions = pgTable(
  'interview_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    targetRole: text('target_role').notNull(),
    focus: text('focus').notNull(),
    difficulty: text('difficulty').notNull(),
    questionsJson: text('questions_json').notNull(),
    evaluationsJson: text('evaluations_json'),
    overallScore: integer('overall_score'),
    recommendationsJson: text('recommendations_json').notNull().default('[]'),
    status: text('status').notNull().default('in_progress'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('idx_interview_sessions_user_id').on(t.userId)]
);

export const userProjects = pgTable(
  'user_projects',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    projectKey: text('project_key').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    problemSolved: text('problem_solved').notNull(),
    difficulty: text('difficulty').notNull().default('Intermediate'),
    estimatedTime: text('estimated_time').notNull().default('2 weeks'),
    skillsJson: text('skills_json').notNull().default('[]'),
    deliverablesJson: text('deliverables_json').notNull().default('[]'),
    checklistJson: text('checklist_json').notNull().default('[]'),
    checkedStepsJson: text('checked_steps_json').notNull().default('[]'),
    extensionsJson: text('extensions_json').notNull().default('[]'),
    status: text('status').notNull().default('not_started'),
    resumeBullet: text('resume_bullet').notNull().default(''),
    source: text('source').notNull().default('recommended'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('idx_user_projects_user_key').on(t.userId, t.projectKey),
    index('idx_user_projects_user_id').on(t.userId),
  ]
);

export const progressRecords = pgTable(
  'progress_records',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    readinessScore: integer('readiness_score').notNull(),
    roadmapCompletionPct: integer('roadmap_completion_pct').notNull(),
    assessmentAvgPct: integer('assessment_avg_pct'),
    projectsCompleted: integer('projects_completed').notNull().default(0),
    skillsVerified: integer('skills_verified').notNull().default(0),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (t) => [index('idx_progress_records_user_id').on(t.userId)]
);

export const activityLogs = pgTable(
  'activity_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    actionType: text('action_type').notNull(),
    title: text('title').notNull(),
    detail: text('detail').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('idx_activity_logs_user_id').on(t.userId)]
);

// ─── Relations ───
export const usersRelations = relations(users, ({ many, one }) => ({
  sessions: many(sessions),
  careerProfile: one(careerProfiles),
  careerAnalysis: one(careerAnalyses),
  mentorMessages: many(mentorMessages),
  customRoles: many(careerRoles),
  skills: many(userSkills),
  assessmentAttempts: many(assessmentAttempts),
  interviewSessions: many(interviewSessions),
  projects: many(userProjects),
  progressRecords: many(progressRecords),
  activityLogs: many(activityLogs),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const careerProfilesRelations = relations(careerProfiles, ({ one }) => ({
  user: one(users, { fields: [careerProfiles.userId], references: [users.id] }),
}));

export const careerAnalysesRelations = relations(careerAnalyses, ({ one }) => ({
  user: one(users, { fields: [careerAnalyses.userId], references: [users.id] }),
}));

export const mentorMessagesRelations = relations(mentorMessages, ({ one }) => ({
  user: one(users, { fields: [mentorMessages.userId], references: [users.id] }),
}));

export const careerRolesRelations = relations(careerRoles, ({ one }) => ({
  creator: one(users, { fields: [careerRoles.createdByUserId], references: [users.id] }),
}));

export const userSkillsRelations = relations(userSkills, ({ one }) => ({
  user: one(users, { fields: [userSkills.userId], references: [users.id] }),
}));

export const assessmentAttemptsRelations = relations(assessmentAttempts, ({ one }) => ({
  user: one(users, { fields: [assessmentAttempts.userId], references: [users.id] }),
}));

export const interviewSessionsRelations = relations(interviewSessions, ({ one }) => ({
  user: one(users, { fields: [interviewSessions.userId], references: [users.id] }),
}));

export const userProjectsRelations = relations(userProjects, ({ one }) => ({
  user: one(users, { fields: [userProjects.userId], references: [users.id] }),
}));

export const progressRecordsRelations = relations(progressRecords, ({ one }) => ({
  user: one(users, { fields: [progressRecords.userId], references: [users.id] }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  user: one(users, { fields: [activityLogs.userId], references: [users.id] }),
}));
