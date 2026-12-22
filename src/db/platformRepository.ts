import { and, asc, desc, eq, isNull, or } from 'drizzle-orm';
import crypto from 'crypto';
import { db } from './index.ts';
import {
  activityLogs,
  assessmentAttempts,
  careerAnalyses,
  careerProfiles,
  careerRoles,
  interviewSessions,
  progressRecords,
  userProjects,
  userSkills,
} from './schema.ts';
import { CAREER_ROLE_CATALOG } from './careerCatalog.ts';
import { sanitizeDbError } from './repository.ts';
import type {
  ActivityLogItem,
  AssessmentAnswerResult,
  AssessmentAttemptRecord,
  AssessmentQuestion,
  CareerAnalysis,
  CareerRoleRecord,
  CareerRoleSkillReq,
  DiagnosticProfile,
  InterviewAnswerEvaluation,
  InterviewFocus,
  InterviewQuestionItem,
  InterviewSessionRecord,
  MilestoneStatus,
  ProgressDashboardSummary,
  ProgressRecordPoint,
  ProjectStatus,
  UserProjectRecord,
  UserSkillRecord,
} from '../types.ts';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeSkillKey(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9+#]+/g, '-').replace(/^-+|-+$/g, '');
}

function clampPct(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

let catalogSeeded = false;

export async function ensureCareerCatalogSeeded(): Promise<void> {
  if (catalogSeeded) return;
  try {
    for (const role of CAREER_ROLE_CATALOG) {
      await db
        .insert(careerRoles)
        .values({
          slug: role.slug,
          title: role.title,
          category: role.category,
          description: role.description,
          essentialSkillsJson: JSON.stringify(role.essentialSkills),
          recommendedTechJson: JSON.stringify(role.recommendedTech),
          isCustom: false,
          createdByUserId: null,
        })
        .onConflictDoNothing({ target: careerRoles.slug });
    }
    catalogSeeded = true;
  } catch (error) {
    throw sanitizeDbError('ensureCareerCatalogSeeded', error);
  }
}

export async function logActivity(
  userId: number,
  actionType: string,
  title: string,
  detail = ''
): Promise<void> {
  try {
    await db.insert(activityLogs).values({
      userId,
      actionType,
      title: title.slice(0, 140),
      detail: detail.slice(0, 320),
    });
  } catch (error) {
    console.error('[ActivityLog] failed to insert:', error);
  }
}

// ─── Career Roles Catalog ───
function mapRoleRow(row: typeof careerRoles.$inferSelect): CareerRoleRecord {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category,
    description: row.description,
    essentialSkills: safeJsonParse<CareerRoleSkillReq[]>(row.essentialSkillsJson, []),
    recommendedTech: safeJsonParse<string[]>(row.recommendedTechJson, []),
    isCustom: row.isCustom,
    createdByUserId: row.createdByUserId ?? null,
  };
}

export async function listCareerRolesForUser(userId: number): Promise<CareerRoleRecord[]> {
  await ensureCareerCatalogSeeded();
  try {
    const rows = await db
      .select()
      .from(careerRoles)
      .where(or(isNull(careerRoles.createdByUserId), eq(careerRoles.createdByUserId, userId)))
      .orderBy(asc(careerRoles.isCustom), asc(careerRoles.title));
    return rows.map(mapRoleRow);
  } catch (error) {
    throw sanitizeDbError('listCareerRolesForUser', error);
  }
}

export async function createCustomCareerRole(
  userId: number,
  input: {
    title: string;
    category: string;
    description: string;
    essentialSkills: CareerRoleSkillReq[];
    recommendedTech: string[];
  }
): Promise<CareerRoleRecord> {
  try {
    const slugBase = normalizeSkillKey(input.title) || 'custom-role';
    const slug = `custom-${userId}-${slugBase}-${crypto.randomUUID().slice(0, 6)}`;
    const [created] = await db
      .insert(careerRoles)
      .values({
        slug,
        title: input.title.trim(),
        category: input.category.trim() || 'Custom Track',
        description: input.description.trim(),
        essentialSkillsJson: JSON.stringify(input.essentialSkills),
        recommendedTechJson: JSON.stringify(input.recommendedTech),
        isCustom: true,
        createdByUserId: userId,
      })
      .returning();

    await logActivity(userId, 'career_role', `Added custom role: ${created.title}`, created.category);
    return mapRoleRow(created);
  } catch (error) {
    throw sanitizeDbError('createCustomCareerRole', error);
  }
}

export async function setPrimaryCareerRole(userId: number, roleTitle: string): Promise<void> {
  const cleanTitle = roleTitle.trim();
  try {
    const [existing] = await db
      .select()
      .from(careerProfiles)
      .where(eq(careerProfiles.userId, userId))
      .limit(1);

    if (existing) {
      const roles = safeJsonParse<string[]>(existing.targetRolesJson, []);
      const nextRoles = roles.some((r) => r.toLowerCase() === cleanTitle.toLowerCase())
        ? roles
        : [cleanTitle, ...roles];
      await db
        .update(careerProfiles)
        .set({
          primaryCareerRole: cleanTitle,
          targetRolesJson: JSON.stringify(nextRoles),
          updatedAt: new Date(),
        })
        .where(eq(careerProfiles.userId, userId));
    } else {
      await db.insert(careerProfiles).values({
        userId,
        primaryCareerRole: cleanTitle,
        targetRolesJson: JSON.stringify([cleanTitle]),
        updatedAt: new Date(),
      });
    }

    await logActivity(userId, 'target_role', `Set primary target: ${cleanTitle}`);
    await recordProgressSnapshot(userId);
  } catch (error) {
    throw sanitizeDbError('setPrimaryCareerRole', error);
  }
}

// ─── Enhanced Profile ───
export async function updateEnhancedProfile(
  userId: number,
  patch: Partial<DiagnosticProfile>
): Promise<DiagnosticProfile> {
  try {
    const [existing] = await db
      .select()
      .from(careerProfiles)
      .where(eq(careerProfiles.userId, userId))
      .limit(1);

    const targetRoles = Array.isArray(patch.targetRoles)
      ? patch.targetRoles.map((r) => r.trim()).filter(Boolean)
      : existing
        ? safeJsonParse<string[]>(existing.targetRolesJson, [])
        : [];

    const nextInterests = Array.isArray(patch.careerInterests)
      ? patch.careerInterests.map((i) => i.trim()).filter(Boolean)
      : existing
        ? safeJsonParse<string[]>(existing.careerInterestsJson, [])
        : [];

    const nextAchievements = Array.isArray(patch.achievements)
      ? patch.achievements.map((a) => a.trim()).filter(Boolean)
      : existing
        ? safeJsonParse<string[]>(existing.achievementsJson, [])
        : [];

    const nextValues = {
      status: patch.status?.trim() ?? existing?.status ?? 'College Student',
      statusDetail: patch.statusDetail?.trim() ?? existing?.statusDetail ?? '',
      recentActivitiesJson: existing?.recentActivitiesJson ?? '[]',
      recentWorkSummary: patch.recentWorkSummary ?? existing?.recentWorkSummary ?? '',
      primaryStruggle: patch.primaryStruggle ?? existing?.primaryStruggle ?? '',
      struggleDetail: patch.struggleDetail ?? existing?.struggleDetail ?? '',
      targetRolesJson: JSON.stringify(targetRoles),
      experienceHorizon: patch.experienceHorizon ?? existing?.experienceHorizon ?? 'Internship / Co-op',
      weeklyHours: Math.max(2, Math.min(45, Number(patch.weeklyHours ?? existing?.weeklyHours ?? 12))),
      timelineWeeks: Math.max(4, Math.min(16, Number(patch.timelineWeeks ?? existing?.timelineWeeks ?? 6))),
      uploadedResumeJson: existing?.uploadedResumeJson ?? null,
      education: patch.education?.trim() ?? existing?.education ?? '',
      academicYearOrExp: patch.academicYearOrExp?.trim() ?? existing?.academicYearOrExp ?? '',
      careerInterestsJson: JSON.stringify(nextInterests),
      achievementsJson: JSON.stringify(nextAchievements),
      primaryCareerRole:
        patch.primaryCareerRole?.trim() ?? existing?.primaryCareerRole ?? targetRoles[0] ?? '',
      updatedAt: new Date(),
    };

    const [saved] = await db
      .insert(careerProfiles)
      .values({ userId, ...nextValues })
      .onConflictDoUpdate({
        target: careerProfiles.userId,
        set: nextValues,
      })
      .returning();

    await logActivity(userId, 'profile', 'Updated career profile');
    await recordProgressSnapshot(userId);

    return {
      status: saved.status,
      statusDetail: saved.statusDetail,
      recentActivities: safeJsonParse<string[]>(saved.recentActivitiesJson, []),
      recentWorkSummary: saved.recentWorkSummary,
      primaryStruggle: saved.primaryStruggle,
      struggleDetail: saved.struggleDetail,
      targetRoles: safeJsonParse<string[]>(saved.targetRolesJson, []),
      experienceHorizon: saved.experienceHorizon,
      weeklyHours: saved.weeklyHours,
      timelineWeeks: saved.timelineWeeks,
      uploadedResume: safeJsonParse(saved.uploadedResumeJson, null),
      education: saved.education,
      academicYearOrExp: saved.academicYearOrExp,
      careerInterests: safeJsonParse<string[]>(saved.careerInterestsJson, []),
      achievements: safeJsonParse<string[]>(saved.achievementsJson, []),
      primaryCareerRole: saved.primaryCareerRole,
    };
  } catch (error) {
    throw sanitizeDbError('updateEnhancedProfile', error);
  }
}

// ─── User Skills (Self-Reported vs Verified Assessment Scores) ───
function mapSkillRow(row: typeof userSkills.$inferSelect): UserSkillRecord {
  return {
    id: row.id,
    skillName: row.skillName,
    skillKey: row.skillKey,
    selfReportedLevel: row.selfReportedLevel,
    verifiedScore: row.verifiedScore ?? null,
    verificationCount: row.verificationCount,
    source:
      row.source === 'assessment' || row.source === 'resume' ? row.source : 'self',
    lastAssessedAt: row.lastAssessedAt ? row.lastAssessedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listUserSkills(userId: number): Promise<UserSkillRecord[]> {
  try {
    const rows = await db
      .select()
      .from(userSkills)
      .where(eq(userSkills.userId, userId))
      .orderBy(desc(userSkills.verifiedScore), desc(userSkills.selfReportedLevel), asc(userSkills.skillName));
    return rows.map(mapSkillRow);
  } catch (error) {
    throw sanitizeDbError('listUserSkills', error);
  }
}

export async function upsertUserSkill(
  userId: number,
  skillName: string,
  selfReportedLevel: number,
  source: 'self' | 'resume' = 'self'
): Promise<UserSkillRecord> {
  const cleanName = skillName.trim();
  const skillKey = normalizeSkillKey(cleanName);
  const level = clampPct(selfReportedLevel);
  try {
    const [existing] = await db
      .select()
      .from(userSkills)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.skillKey, skillKey)))
      .limit(1);

    if (existing) {
      const [updated] = await db
        .update(userSkills)
        .set({
          skillName: cleanName,
          selfReportedLevel: level,
          updatedAt: new Date(),
        })
        .where(eq(userSkills.id, existing.id))
        .returning();
      return mapSkillRow(updated);
    }

    const [created] = await db
      .insert(userSkills)
      .values({
        userId,
        skillName: cleanName,
        skillKey,
        selfReportedLevel: level,
        verifiedScore: null,
        verificationCount: 0,
        source,
      })
      .returning();
    await logActivity(userId, 'skill', `Added skill: ${cleanName}`, `Self-reported ${level}%`);
    return mapSkillRow(created);
  } catch (error) {
    throw sanitizeDbError('upsertUserSkill', error);
  }
}

export async function deleteUserSkill(userId: number, skillId: number): Promise<void> {
  try {
    await db
      .delete(userSkills)
      .where(and(eq(userSkills.id, skillId), eq(userSkills.userId, userId)));
  } catch (error) {
    throw sanitizeDbError('deleteUserSkill', error);
  }
}

export async function syncSkillsFromNames(
  userId: number,
  names: string[],
  defaultLevel: number,
  source: 'self' | 'resume'
): Promise<void> {
  for (const raw of names.slice(0, 20)) {
    const clean = raw.trim();
    if (!clean) continue;
    const skillKey = normalizeSkillKey(clean);
    if (!skillKey) continue;
    await db
      .insert(userSkills)
      .values({
        userId,
        skillName: clean,
        skillKey,
        selfReportedLevel: clampPct(defaultLevel),
        verifiedScore: null,
        verificationCount: 0,
        source,
      })
      .onConflictDoNothing({ target: [userSkills.userId, userSkills.skillKey] });
  }
}

/**
 * Deterministic rule: verified proficiency updates ONLY from real completed assessments.
 * Blends prior verified score (if any) using recency weighting (65% latest, 35% previous)
 * so self-reported proficiency is NEVER overwritten or confused with verified scores.
 */
export async function applyVerifiedAssessmentScore(
  userId: number,
  skillName: string,
  scorePct: number
): Promise<UserSkillRecord> {
  const cleanName = skillName.trim();
  const skillKey = normalizeSkillKey(cleanName);
  const clamped = clampPct(scorePct);
  const now = new Date();

  const [existing] = await db
    .select()
    .from(userSkills)
    .where(and(eq(userSkills.userId, userId), eq(userSkills.skillKey, skillKey)))
    .limit(1);

  if (existing) {
    const nextVerified =
      existing.verifiedScore === null
        ? clamped
        : clampPct(existing.verifiedScore * 0.35 + clamped * 0.65);
    const [updated] = await db
      .update(userSkills)
      .set({
        verifiedScore: nextVerified,
        verificationCount: existing.verificationCount + 1,
        source: existing.source === 'self' ? 'self' : existing.source,
        lastAssessedAt: now,
        updatedAt: now,
      })
      .where(eq(userSkills.id, existing.id))
      .returning();
    return mapSkillRow(updated);
  }

  const [created] = await db
    .insert(userSkills)
    .values({
      userId,
      skillName: cleanName,
      skillKey,
      selfReportedLevel: 0,
      verifiedScore: clamped,
      verificationCount: 1,
      source: 'assessment',
      lastAssessedAt: now,
      updatedAt: now,
    })
    .returning();
  return mapSkillRow(created);
}

// ─── Skill Assessments ───
function mapAssessmentRow(row: typeof assessmentAttempts.$inferSelect): AssessmentAttemptRecord {
  return {
    id: row.id,
    topic: row.topic,
    targetRole: row.targetRole,
    difficulty:
      row.difficulty === 'Beginner' || row.difficulty === 'Advanced'
        ? row.difficulty
        : 'Intermediate',
    questions: safeJsonParse<AssessmentQuestion[]>(row.questionsJson, []),
    answers: safeJsonParse<AssessmentAnswerResult[] | null>(row.answersJson, null),
    scorePct: row.scorePct ?? null,
    correctCount: row.correctCount ?? null,
    totalQuestions: row.totalQuestions,
    status: row.status === 'completed' ? 'completed' : 'in_progress',
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listAssessments(userId: number): Promise<AssessmentAttemptRecord[]> {
  try {
    const rows = await db
      .select()
      .from(assessmentAttempts)
      .where(eq(assessmentAttempts.userId, userId))
      .orderBy(desc(assessmentAttempts.createdAt));
    return rows.map(mapAssessmentRow);
  } catch (error) {
    throw sanitizeDbError('listAssessments', error);
  }
}

export async function getAssessmentById(
  userId: number,
  attemptId: number
): Promise<AssessmentAttemptRecord | null> {
  try {
    const [row] = await db
      .select()
      .from(assessmentAttempts)
      .where(and(eq(assessmentAttempts.id, attemptId), eq(assessmentAttempts.userId, userId)))
      .limit(1);
    return row ? mapAssessmentRow(row) : null;
  } catch (error) {
    throw sanitizeDbError('getAssessmentById', error);
  }
}

export async function createAssessmentAttempt(
  userId: number,
  input: {
    topic: string;
    targetRole: string;
    difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
    questions: AssessmentQuestion[];
  }
): Promise<AssessmentAttemptRecord> {
  try {
    const [created] = await db
      .insert(assessmentAttempts)
      .values({
        userId,
        topic: input.topic,
        targetRole: input.targetRole,
        difficulty: input.difficulty,
        questionsJson: JSON.stringify(input.questions),
        totalQuestions: input.questions.length,
        status: 'in_progress',
      })
      .returning();
    return mapAssessmentRow(created);
  } catch (error) {
    throw sanitizeDbError('createAssessmentAttempt', error);
  }
}

export async function completeAssessmentAttempt(
  userId: number,
  attemptId: number,
  results: AssessmentAnswerResult[],
  correctCount: number,
  scorePct: number
): Promise<AssessmentAttemptRecord> {
  try {
    const [updated] = await db
      .update(assessmentAttempts)
      .set({
        answersJson: JSON.stringify(results),
        correctCount,
        scorePct: clampPct(scorePct),
        status: 'completed',
      })
      .where(and(eq(assessmentAttempts.id, attemptId), eq(assessmentAttempts.userId, userId)))
      .returning();

    if (!updated) {
      throw new Error('Assessment attempt not found.');
    }

    // Rule-based update of verified score per skill tag represented in the attempt
    const bySkill = new Map<string, number[]>();
    for (const r of results) {
      const tag = r.skillTag || updated.topic;
      const arr = bySkill.get(tag) ?? [];
      arr.push(r.scoreEarned);
      bySkill.set(tag, arr);
    }
    for (const [skillTag, scores] of bySkill.entries()) {
      const avg = scores.reduce((sum, s) => sum + s, 0) / scores.length;
      await applyVerifiedAssessmentScore(userId, skillTag, avg);
    }

    await logActivity(
      userId,
      'assessment',
      `Completed ${updated.topic} assessment`,
      `Scored ${clampPct(scorePct)}% (${correctCount}/${updated.totalQuestions} correct)`
    );
    await recordProgressSnapshot(userId);
    return mapAssessmentRow(updated);
  } catch (error) {
    throw sanitizeDbError('completeAssessmentAttempt', error);
  }
}

// ─── Interview Prep Sessions ───
function mapInterviewRow(row: typeof interviewSessions.$inferSelect): InterviewSessionRecord {
  return {
    id: row.id,
    targetRole: row.targetRole,
    focus:
      row.focus === 'Behavioral' || row.focus === 'Project Deep-Dive'
        ? row.focus
        : 'Technical',
    difficulty:
      row.difficulty === 'Beginner' || row.difficulty === 'Advanced'
        ? row.difficulty
        : 'Intermediate',
    questions: safeJsonParse<InterviewQuestionItem[]>(row.questionsJson, []),
    evaluations: safeJsonParse<InterviewAnswerEvaluation[] | null>(row.evaluationsJson, null),
    overallScore: row.overallScore ?? null,
    recommendations: safeJsonParse<string[]>(row.recommendationsJson, []),
    status: row.status === 'completed' ? 'completed' : 'in_progress',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listInterviewSessions(userId: number): Promise<InterviewSessionRecord[]> {
  try {
    const rows = await db
      .select()
      .from(interviewSessions)
      .where(eq(interviewSessions.userId, userId))
      .orderBy(desc(interviewSessions.createdAt));
    return rows.map(mapInterviewRow);
  } catch (error) {
    throw sanitizeDbError('listInterviewSessions', error);
  }
}

export async function getInterviewSessionById(
  userId: number,
  sessionId: number
): Promise<InterviewSessionRecord | null> {
  try {
    const [row] = await db
      .select()
      .from(interviewSessions)
      .where(and(eq(interviewSessions.id, sessionId), eq(interviewSessions.userId, userId)))
      .limit(1);
    return row ? mapInterviewRow(row) : null;
  } catch (error) {
    throw sanitizeDbError('getInterviewSessionById', error);
  }
}

export async function createInterviewSession(
  userId: number,
  input: {
    targetRole: string;
    focus: InterviewFocus;
    difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
    questions: InterviewQuestionItem[];
  }
): Promise<InterviewSessionRecord> {
  try {
    const [created] = await db
      .insert(interviewSessions)
      .values({
        userId,
        targetRole: input.targetRole,
        focus: input.focus,
        difficulty: input.difficulty,
        questionsJson: JSON.stringify(input.questions),
        status: 'in_progress',
      })
      .returning();

    await logActivity(
      userId,
      'interview',
      `Started ${input.focus} mock interview`,
      `${input.targetRole} · ${input.difficulty}`
    );
    return mapInterviewRow(created);
  } catch (error) {
    throw sanitizeDbError('createInterviewSession', error);
  }
}

export async function saveInterviewEvaluation(
  userId: number,
  sessionId: number,
  evaluations: InterviewAnswerEvaluation[],
  overallScore: number,
  recommendations: string[]
): Promise<InterviewSessionRecord> {
  try {
    const [updated] = await db
      .update(interviewSessions)
      .set({
        evaluationsJson: JSON.stringify(evaluations),
        overallScore: clampPct(overallScore),
        recommendationsJson: JSON.stringify(recommendations),
        status: 'completed',
        updatedAt: new Date(),
      })
      .where(and(eq(interviewSessions.id, sessionId), eq(interviewSessions.userId, userId)))
      .returning();

    if (!updated) throw new Error('Interview session not found.');

    await logActivity(
      userId,
      'interview',
      `Completed ${updated.focus} interview evaluation`,
      `${updated.targetRole} · Overall ${clampPct(overallScore)}/100`
    );
    await recordProgressSnapshot(userId);
    return mapInterviewRow(updated);
  } catch (error) {
    throw sanitizeDbError('saveInterviewEvaluation', error);
  }
}

// ─── Personalized Project Workspace ───
function mapProjectRow(row: typeof userProjects.$inferSelect): UserProjectRecord {
  return {
    id: row.id,
    projectKey: row.projectKey,
    title: row.title,
    description: row.description,
    problemSolved: row.problemSolved,
    difficulty:
      row.difficulty === 'Beginner' || row.difficulty === 'Advanced'
        ? row.difficulty
        : 'Intermediate',
    estimatedTime: row.estimatedTime,
    skills: safeJsonParse<string[]>(row.skillsJson, []),
    deliverables: safeJsonParse<string[]>(row.deliverablesJson, []),
    checklist: safeJsonParse<{ id: string; text: string }[]>(row.checklistJson, []),
    checkedSteps: safeJsonParse<string[]>(row.checkedStepsJson, []),
    extensions: safeJsonParse<string[]>(row.extensionsJson, []),
    status:
      row.status === 'in_progress' || row.status === 'completed'
        ? row.status
        : 'not_started',
    resumeBullet: row.resumeBullet,
    source:
      row.source === 'diagnosis' || row.source === 'custom' ? row.source : 'recommended',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listUserProjects(userId: number): Promise<UserProjectRecord[]> {
  try {
    const rows = await db
      .select()
      .from(userProjects)
      .where(eq(userProjects.userId, userId))
      .orderBy(desc(userProjects.updatedAt));
    return rows.map(mapProjectRow);
  } catch (error) {
    throw sanitizeDbError('listUserProjects', error);
  }
}

export async function syncDiagnosisProjectsToWorkspace(
  userId: number,
  analysis: CareerAnalysis
): Promise<void> {
  for (const p of analysis.projects ?? []) {
    const projectKey = `diag-${normalizeSkillKey(p.id || p.title)}`;
    await db
      .insert(userProjects)
      .values({
        userId,
        projectKey,
        title: p.title,
        description: p.tagline,
        problemSolved: p.problemStatement,
        difficulty: 'Intermediate',
        estimatedTime: '2–3 weeks',
        skillsJson: JSON.stringify([...new Set([...(p.techStack ?? []), ...(p.skillGapsClosed ?? [])])]),
        deliverablesJson: JSON.stringify([
          'Working repository with clear README',
          'Live demo or walkthrough screenshots',
          p.portfolioPitch,
        ]),
        checklistJson: JSON.stringify(p.milestones ?? []),
        checkedStepsJson: '[]',
        extensionsJson: JSON.stringify([
          'Add automated unit or integration tests',
          'Instrument structured logging and error monitoring',
        ]),
        status: 'not_started',
        resumeBullet: '',
        source: 'diagnosis',
      })
      .onConflictDoNothing({ target: [userProjects.userId, userProjects.projectKey] });
  }
}

export async function saveRecommendedProjects(
  userId: number,
  projects: Array<{
    title: string;
    description: string;
    problemSolved: string;
    difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
    estimatedTime: string;
    skills: string[];
    deliverables: string[];
    checklist: { id: string; text: string }[];
    extensions: string[];
  }>
): Promise<UserProjectRecord[]> {
  const inserted: UserProjectRecord[] = [];
  for (const p of projects) {
    const projectKey = `rec-${normalizeSkillKey(p.title)}-${crypto.randomUUID().slice(0, 6)}`;
    const [created] = await db
      .insert(userProjects)
      .values({
        userId,
        projectKey,
        title: p.title,
        description: p.description,
        problemSolved: p.problemSolved,
        difficulty: p.difficulty,
        estimatedTime: p.estimatedTime,
        skillsJson: JSON.stringify(p.skills),
        deliverablesJson: JSON.stringify(p.deliverables),
        checklistJson: JSON.stringify(p.checklist),
        checkedStepsJson: '[]',
        extensionsJson: JSON.stringify(p.extensions),
        status: 'not_started',
        resumeBullet: '',
        source: 'recommended',
      })
      .returning();
    inserted.push(mapProjectRow(created));
  }
  await logActivity(
    userId,
    'project',
    `Generated ${inserted.length} new gap-targeted project${inserted.length === 1 ? '' : 's'}`
  );
  return inserted;
}

export async function updateProjectState(
  userId: number,
  projectId: number,
  patch: { status?: ProjectStatus; checkedSteps?: string[]; resumeBullet?: string }
): Promise<UserProjectRecord> {
  try {
    const [existing] = await db
      .select()
      .from(userProjects)
      .where(and(eq(userProjects.id, projectId), eq(userProjects.userId, userId)))
      .limit(1);

    if (!existing) throw new Error('Project not found.');

    const nextStatus = patch.status ?? (existing.status as ProjectStatus);
    const [updated] = await db
      .update(userProjects)
      .set({
        status: nextStatus,
        checkedStepsJson:
          patch.checkedSteps !== undefined
            ? JSON.stringify(patch.checkedSteps)
            : existing.checkedStepsJson,
        resumeBullet:
          patch.resumeBullet !== undefined ? patch.resumeBullet : existing.resumeBullet,
        updatedAt: new Date(),
      })
      .where(eq(userProjects.id, existing.id))
      .returning();

    if (patch.status && patch.status !== existing.status) {
      const label =
        patch.status === 'completed'
          ? 'Completed project'
          : patch.status === 'in_progress'
            ? 'Started project'
            : 'Updated project status';
      await logActivity(userId, 'project', `${label}: ${updated.title}`);
      await recordProgressSnapshot(userId);
    }

    return mapProjectRow(updated);
  } catch (error) {
    throw sanitizeDbError('updateProjectState', error);
  }
}

export async function deleteUserProject(userId: number, projectId: number): Promise<void> {
  try {
    await db
      .delete(userProjects)
      .where(and(eq(userProjects.id, projectId), eq(userProjects.userId, userId)));
  } catch (error) {
    throw sanitizeDbError('deleteUserProject', error);
  }
}

// ─── Roadmap Milestone Statuses ───
export async function getMilestoneStatuses(
  userId: number
): Promise<Record<string, MilestoneStatus>> {
  try {
    const [row] = await db
      .select({ milestoneStatusesJson: careerAnalyses.milestoneStatusesJson })
      .from(careerAnalyses)
      .where(eq(careerAnalyses.userId, userId))
      .limit(1);
    return safeJsonParse<Record<string, MilestoneStatus>>(row?.milestoneStatusesJson, {});
  } catch (error) {
    throw sanitizeDbError('getMilestoneStatuses', error);
  }
}

export async function updateMilestoneStatus(
  userId: number,
  weekNumber: number,
  status: MilestoneStatus
): Promise<Record<string, MilestoneStatus>> {
  try {
    const [row] = await db
      .select()
      .from(careerAnalyses)
      .where(eq(careerAnalyses.userId, userId))
      .limit(1);

    if (!row) throw new Error('No active roadmap found.');
    const current = safeJsonParse<Record<string, MilestoneStatus>>(row.milestoneStatusesJson, {});
    const next = { ...current, [String(weekNumber)]: status };

    await db
      .update(careerAnalyses)
      .set({
        milestoneStatusesJson: JSON.stringify(next),
        updatedAt: new Date(),
      })
      .where(eq(careerAnalyses.userId, userId));

    const label =
      status === 'completed'
        ? 'Completed'
        : status === 'in_progress'
          ? 'In Progress'
          : 'Not Started';
    await logActivity(userId, 'roadmap', `Week ${weekNumber} marked ${label}`);
    await recordProgressSnapshot(userId);
    return next;
  } catch (error) {
    throw sanitizeDbError('updateMilestoneStatus', error);
  }
}

// ─── Progress Aggregation & Historical Snapshots (100% real SQL data) ───
async function computeRealProgressMetrics(userId: number) {
  const [profileRow] = await db
    .select()
    .from(careerProfiles)
    .where(eq(careerProfiles.userId, userId))
    .limit(1);

  const [analysisRow] = await db
    .select()
    .from(careerAnalyses)
    .where(eq(careerAnalyses.userId, userId))
    .limit(1);

  const skillRows = await db
    .select()
    .from(userSkills)
    .where(eq(userSkills.userId, userId));

  const projectRows = await db
    .select()
    .from(userProjects)
    .where(eq(userProjects.userId, userId));

  const attemptRows = await db
    .select()
    .from(assessmentAttempts)
    .where(and(eq(assessmentAttempts.userId, userId), eq(assessmentAttempts.status, 'completed')));

  const interviewRows = await db
    .select()
    .from(interviewSessions)
    .where(and(eq(interviewSessions.userId, userId), eq(interviewSessions.status, 'completed')));

  const analysis = analysisRow
    ? safeJsonParse<CareerAnalysis | null>(analysisRow.analysisJson, null)
    : null;
  const completedIds = new Set(
    analysisRow ? safeJsonParse<string[]>(analysisRow.completedIdsJson, []) : []
  );
  const milestoneStatuses = analysisRow
    ? safeJsonParse<Record<string, MilestoneStatus>>(analysisRow.milestoneStatusesJson, {})
    : {};

  let totalTasks = 0;
  let completedTasks = 0;
  let totalMilestones = 0;
  let completedMilestones = 0;
  let inProgressMilestones = 0;

  if (analysis?.roadmap) {
    totalMilestones = analysis.roadmap.length;
    for (const week of analysis.roadmap) {
      let weekDone = 0;
      for (const task of week.tasks) {
        totalTasks += 1;
        if (completedIds.has(task.id)) {
          completedTasks += 1;
          weekDone += 1;
        }
      }
      const explicitStatus = milestoneStatuses[String(week.weekNumber)];
      if (explicitStatus === 'completed' || (week.tasks.length > 0 && weekDone === week.tasks.length)) {
        completedMilestones += 1;
      } else if (explicitStatus === 'in_progress' || weekDone > 0) {
        inProgressMilestones += 1;
      }
    }
  }

  const roadmapCompletionPct =
    totalTasks > 0 ? clampPct((completedTasks / totalTasks) * 100) : 0;

  const projectsTotal = projectRows.length;
  const projectsCompleted = projectRows.filter((p) => p.status === 'completed').length;
  const projectsInProgress = projectRows.filter((p) => p.status === 'in_progress').length;

  const assessmentAveragePct =
    attemptRows.length > 0
      ? clampPct(
          attemptRows.reduce((sum, a) => sum + (a.scorePct ?? 0), 0) / attemptRows.length
        )
      : null;

  const interviewAveragePct =
    interviewRows.length > 0
      ? clampPct(
          interviewRows.reduce((sum, i) => sum + (i.overallScore ?? 0), 0) /
            interviewRows.length
        )
      : null;

  const skillsTotal = skillRows.length;
  const skillsVerifiedCount = skillRows.filter((s) => s.verifiedScore !== null).length;

  // Skill proficiency distribution using verified score when present, otherwise self-reported
  const buckets = {
    'Foundational (0–39%)': 0,
    'Developing (40–69%)': 0,
    'Proficient (70–84%)': 0,
    'Strong (85–100%)': 0,
  };
  let avgSkillScore = 0;
  for (const s of skillRows) {
    const score = s.verifiedScore ?? s.selfReportedLevel;
    avgSkillScore += score;
    if (score < 40) buckets['Foundational (0–39%)'] += 1;
    else if (score < 70) buckets['Developing (40–69%)'] += 1;
    else if (score < 85) buckets['Proficient (70–84%)'] += 1;
    else buckets['Strong (85–100%)'] += 1;
  }
  if (skillsTotal > 0) {
    avgSkillScore = avgSkillScore / skillsTotal;
  }

  // Real overall readiness score calculated strictly from stored user records
  const hasAnySignal =
    Boolean(profileRow) || Boolean(analysis) || skillsTotal > 0 || attemptRows.length > 0;
  let overallReadinessScore: number | null = null;
  if (hasAnySignal) {
    const skillFactor =
      skillsTotal > 0
        ? avgSkillScore
        : analysis
          ? clampPct(
              (analysis.skills.existing.length /
                Math.max(1, analysis.skills.existing.length + analysis.skills.missing.length)) *
                100
            )
          : 0;
    const projectFactor =
      projectsTotal > 0
        ? clampPct(((projectsCompleted + projectsInProgress * 0.45) / projectsTotal) * 100)
        : 0;
    const weeklyHours = profileRow?.weeklyHours ?? 10;
    const commitmentFactor = clampPct((weeklyHours / 20) * 100);
    const verifyBonus = assessmentAveragePct !== null ? assessmentAveragePct : skillFactor;

    overallReadinessScore = clampPct(
      skillFactor * 0.35 +
        verifyBonus * 0.25 +
        roadmapCompletionPct * 0.2 +
        projectFactor * 0.1 +
        commitmentFactor * 0.1
    );
  }

  return {
    overallReadinessScore,
    roadmapCompletionPct,
    completedMilestones,
    inProgressMilestones,
    totalMilestones,
    completedTasks,
    totalTasks,
    projectsCompleted,
    projectsInProgress,
    projectsTotal,
    assessmentAveragePct,
    assessmentAttemptsCount: attemptRows.length,
    skillsTotal,
    skillsVerifiedCount,
    skillDistribution: Object.entries(buckets).map(([label, count]) => ({ label, count })),
    interviewSessionsCount: interviewRows.length,
    interviewAveragePct,
  };
}

export async function recordProgressSnapshot(userId: number): Promise<void> {
  try {
    const metrics = await computeRealProgressMetrics(userId);
    if (metrics.overallReadinessScore === null) return;
    await db.insert(progressRecords).values({
      userId,
      readinessScore: metrics.overallReadinessScore,
      roadmapCompletionPct: metrics.roadmapCompletionPct,
      assessmentAvgPct: metrics.assessmentAveragePct,
      projectsCompleted: metrics.projectsCompleted,
      skillsVerified: metrics.skillsVerifiedCount,
    });
  } catch (error) {
    console.error('[ProgressSnapshot] failed:', error);
  }
}

export async function getProgressDashboard(userId: number): Promise<ProgressDashboardSummary> {
  try {
    const metrics = await computeRealProgressMetrics(userId);

    const historyRows = await db
      .select()
      .from(progressRecords)
      .where(eq(progressRecords.userId, userId))
      .orderBy(asc(progressRecords.recordedAt))
      .limit(24);

    const activityRows = await db
      .select()
      .from(activityLogs)
      .where(eq(activityLogs.userId, userId))
      .orderBy(desc(activityLogs.createdAt))
      .limit(20);

    const history: ProgressRecordPoint[] = historyRows.map((h) => ({
      id: h.id,
      readinessScore: h.readinessScore,
      roadmapCompletionPct: h.roadmapCompletionPct,
      assessmentAvgPct: h.assessmentAvgPct ?? null,
      projectsCompleted: h.projectsCompleted,
      skillsVerified: h.skillsVerified,
      recordedAt: h.recordedAt.toISOString(),
    }));

    const recentActivity: ActivityLogItem[] = activityRows.map((a) => ({
      id: a.id,
      actionType: a.actionType,
      title: a.title,
      detail: a.detail,
      createdAt: a.createdAt.toISOString(),
    }));

    return {
      ...metrics,
      history,
      recentActivity,
    };
  } catch (error) {
    throw sanitizeDbError('getProgressDashboard', error);
  }
}
