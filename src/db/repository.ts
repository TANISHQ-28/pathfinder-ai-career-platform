import { asc, eq, gt, and } from 'drizzle-orm';
import crypto from 'crypto';
import { db } from './index.ts';
import {
  careerAnalyses,
  careerProfiles,
  mentorMessages,
  sessions,
  users,
} from './schema.ts';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../lib/password.ts';
import type {
  CareerAnalysis,
  ChatMessage,
  DiagnosticProfile,
  MentorPersona,
} from '../types.ts';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SafeUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  authProvider: string;
  createdAt: Date;
}

export interface UpdateBannerState {
  summary: string;
  source: 'mentor' | 'roadmap';
  unseen: boolean;
}

function toSafeUser(row: typeof users.$inferSelect): SafeUser {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    authProvider: row.authProvider,
    createdAt: row.createdAt,
  };
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function sanitizeDbError(context: string, error: unknown): Error {
  console.error(`[DB] ${context}:`, error);
  return new Error('Database operation failed. Please try again later.', {
    cause: error,
  });
}

export async function getOrCreateGoogleUser(
  uid: string,
  email: string,
  fullName: string
): Promise<SafeUser> {
  const normalizedEmail = email.trim().toLowerCase();
  const displayName = fullName.trim() || normalizedEmail.split('@')[0] || 'Student';

  try {
    const existingByEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existingByEmail.length > 0) {
      const existing = existingByEmail[0];
      const [updated] = await db
        .update(users)
        .set({
          uid: existing.authProvider === 'google' ? uid : existing.uid,
          fullName: existing.fullName || displayName,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning();
      return toSafeUser(updated);
    }

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        fullName: displayName,
        authProvider: 'google',
        passwordHash: null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          fullName: displayName,
          updatedAt: new Date(),
        },
      })
      .returning();

    return toSafeUser(created);
  } catch (error) {
    throw sanitizeDbError('getOrCreateGoogleUser', error);
  }
}

export async function registerEmailUser(
  fullName: string,
  email: string,
  password: string
): Promise<{ user: SafeUser; token: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanedName = fullName.trim();

  try {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing.length > 0) {
      const err = new Error('An account with this email already exists. Please log in instead.') as Error & {
        status?: number;
      };
      err.status = 409;
      throw err;
    }

    const passwordHash = hashPassword(password);
    const uid = `local:${crypto.randomUUID()}`;

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        fullName: cleanedName,
        authProvider: 'email',
        passwordHash,
      })
      .returning();

    const token = await createSessionForUser(created.id);
    return { user: toSafeUser(created), token };
  } catch (error) {
    if (error instanceof Error && 'status' in error) {
      throw error;
    }
    throw sanitizeDbError('registerEmailUser', error);
  }
}

export async function loginEmailUser(
  email: string,
  password: string
): Promise<{ user: SafeUser; token: string }> {
  const normalizedEmail = email.trim().toLowerCase();

  try {
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    const user = rows[0];
    if (!user || !user.passwordHash) {
      const err = new Error('Invalid email or password. If you signed up with Google, use Google Sign-In.') as Error & {
        status?: number;
      };
      err.status = 401;
      throw err;
    }

    if (!verifyPassword(password, user.passwordHash)) {
      const err = new Error('Invalid email or password.') as Error & { status?: number };
      err.status = 401;
      throw err;
    }

    const token = await createSessionForUser(user.id);
    return { user: toSafeUser(user), token };
  } catch (error) {
    if (error instanceof Error && 'status' in error) {
      throw error;
    }
    throw sanitizeDbError('loginEmailUser', error);
  }
}

export async function createSessionForUser(userId: number): Promise<string> {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  try {
    await db.insert(sessions).values({
      userId,
      tokenHash,
      expiresAt,
    });
    return rawToken;
  } catch (error) {
    throw sanitizeDbError('createSessionForUser', error);
  }
}

export async function getUserBySessionToken(rawToken: string): Promise<SafeUser | null> {
  const tokenHash = hashSessionToken(rawToken);

  try {
    const rows = await db
      .select({
        user: users,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
      .limit(1);

    return rows[0] ? toSafeUser(rows[0].user) : null;
  } catch (error) {
    throw sanitizeDbError('getUserBySessionToken', error);
  }
}

export async function deleteSessionByToken(rawToken: string): Promise<void> {
  const tokenHash = hashSessionToken(rawToken);
  try {
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  } catch (error) {
    throw sanitizeDbError('deleteSessionByToken', error);
  }
}

export async function getUserWorkspace(userId: number): Promise<{
  profile: DiagnosticProfile | null;
  analysis: CareerAnalysis | null;
  completedIds: string[];
  milestoneStatuses: Record<string, 'not_started' | 'in_progress' | 'completed'>;
  lastUpdateBanner: UpdateBannerState | null;
  messages: ChatMessage[];
}> {
  try {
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

    const messageRows = await db
      .select()
      .from(mentorMessages)
      .where(eq(mentorMessages.userId, userId))
      .orderBy(asc(mentorMessages.id));

    const profile: DiagnosticProfile | null = profileRow
      ? {
          status: profileRow.status,
          statusDetail: profileRow.statusDetail,
          recentActivities: safeJsonParse<string[]>(profileRow.recentActivitiesJson, []),
          recentWorkSummary: profileRow.recentWorkSummary,
          primaryStruggle: profileRow.primaryStruggle,
          struggleDetail: profileRow.struggleDetail,
          targetRoles: safeJsonParse<string[]>(profileRow.targetRolesJson, []),
          experienceHorizon: profileRow.experienceHorizon,
          weeklyHours: profileRow.weeklyHours,
          timelineWeeks: profileRow.timelineWeeks,
          uploadedResume: safeJsonParse(profileRow.uploadedResumeJson, null),
          education: profileRow.education ?? '',
          academicYearOrExp: profileRow.academicYearOrExp ?? '',
          careerInterests: safeJsonParse<string[]>(profileRow.careerInterestsJson, []),
          achievements: safeJsonParse<string[]>(profileRow.achievementsJson, []),
          primaryCareerRole: profileRow.primaryCareerRole ?? '',
        }
      : null;

    const analysis = analysisRow
      ? safeJsonParse<CareerAnalysis | null>(analysisRow.analysisJson, null)
      : null;

    const completedIds = analysisRow
      ? safeJsonParse<string[]>(analysisRow.completedIdsJson, [])
      : [];

    const milestoneStatuses = analysisRow
      ? safeJsonParse<Record<string, 'not_started' | 'in_progress' | 'completed'>>(
          analysisRow.milestoneStatusesJson,
          {}
        )
      : {};

    const lastUpdateBanner = analysisRow
      ? safeJsonParse<UpdateBannerState | null>(analysisRow.lastUpdateBannerJson, null)
      : null;

    const messages: ChatMessage[] = messageRows.map((m) => ({
      id: m.clientId,
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
      timestamp: m.createdAt.getTime(),
      persona:
        m.persona === 'strict' || m.persona === 'future' || m.persona === 'senior'
          ? (m.persona as MentorPersona)
          : undefined,
      isVoice: m.isVoice,
      roadmapUpdated: safeJsonParse(m.roadmapUpdatedJson, undefined),
      suggestedRoadmapChange: safeJsonParse(m.suggestedRoadmapChangeJson, undefined),
    }));

    return {
      profile,
      analysis,
      completedIds,
      milestoneStatuses,
      lastUpdateBanner,
      messages,
    };
  } catch (error) {
    throw sanitizeDbError('getUserWorkspace', error);
  }
}

export async function saveUserProfile(
  userId: number,
  profile: DiagnosticProfile
): Promise<void> {
  try {
    const targetRoles = Array.isArray(profile.targetRoles)
      ? profile.targetRoles
      : profile.targetRole
        ? [profile.targetRole]
        : [];

    await db
      .insert(careerProfiles)
      .values({
        userId,
        status: profile.status || 'College Student',
        statusDetail: profile.statusDetail || '',
        recentActivitiesJson: JSON.stringify(profile.recentActivities ?? []),
        recentWorkSummary: profile.recentWorkSummary || '',
        primaryStruggle: profile.primaryStruggle || '',
        struggleDetail: profile.struggleDetail || '',
        targetRolesJson: JSON.stringify(targetRoles),
        experienceHorizon: profile.experienceHorizon || 'Internship / Co-op',
        weeklyHours: Number(profile.weeklyHours) || 12,
        timelineWeeks: Number(profile.timelineWeeks) || 6,
        uploadedResumeJson: profile.uploadedResume
          ? JSON.stringify(profile.uploadedResume)
          : null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: careerProfiles.userId,
        set: {
          status: profile.status || 'College Student',
          statusDetail: profile.statusDetail || '',
          recentActivitiesJson: JSON.stringify(profile.recentActivities ?? []),
          recentWorkSummary: profile.recentWorkSummary || '',
          primaryStruggle: profile.primaryStruggle || '',
          struggleDetail: profile.struggleDetail || '',
          targetRolesJson: JSON.stringify(targetRoles),
          experienceHorizon: profile.experienceHorizon || 'Internship / Co-op',
          weeklyHours: Number(profile.weeklyHours) || 12,
          timelineWeeks: Number(profile.timelineWeeks) || 6,
          uploadedResumeJson: profile.uploadedResume
            ? JSON.stringify(profile.uploadedResume)
            : null,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    throw sanitizeDbError('saveUserProfile', error);
  }
}

export async function saveUserAnalysis(
  userId: number,
  analysis: CareerAnalysis,
  completedIds: string[],
  lastUpdateBanner: UpdateBannerState | null = null
): Promise<void> {
  try {
    await db
      .insert(careerAnalyses)
      .values({
        userId,
        analysisJson: JSON.stringify(analysis),
        completedIdsJson: JSON.stringify(completedIds),
        lastUpdateBannerJson: lastUpdateBanner ? JSON.stringify(lastUpdateBanner) : null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: careerAnalyses.userId,
        set: {
          analysisJson: JSON.stringify(analysis),
          completedIdsJson: JSON.stringify(completedIds),
          lastUpdateBannerJson: lastUpdateBanner ? JSON.stringify(lastUpdateBanner) : null,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    throw sanitizeDbError('saveUserAnalysis', error);
  }
}

export async function updateUserCompletedIds(
  userId: number,
  completedIds: string[]
): Promise<void> {
  try {
    await db
      .update(careerAnalyses)
      .set({
        completedIdsJson: JSON.stringify(completedIds),
        updatedAt: new Date(),
      })
      .where(eq(careerAnalyses.userId, userId));
  } catch (error) {
    throw sanitizeDbError('updateUserCompletedIds', error);
  }
}

export async function updateUserBanner(
  userId: number,
  banner: UpdateBannerState | null
): Promise<void> {
  try {
    await db
      .update(careerAnalyses)
      .set({
        lastUpdateBannerJson: banner ? JSON.stringify(banner) : null,
        updatedAt: new Date(),
      })
      .where(eq(careerAnalyses.userId, userId));
  } catch (error) {
    throw sanitizeDbError('updateUserBanner', error);
  }
}

export async function replaceUserMessages(
  userId: number,
  messages: ChatMessage[]
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(mentorMessages).where(eq(mentorMessages.userId, userId));
      const trimmed = messages.slice(-60);
      if (trimmed.length > 0) {
        await tx.insert(mentorMessages).values(
          trimmed.map((m) => ({
            userId,
            clientId: m.id,
            role: m.role,
            content: m.content,
            persona: m.persona ?? null,
            isVoice: Boolean(m.isVoice),
            roadmapUpdatedJson: m.roadmapUpdated ? JSON.stringify(m.roadmapUpdated) : null,
            suggestedRoadmapChangeJson: m.suggestedRoadmapChange
              ? JSON.stringify(m.suggestedRoadmapChange)
              : null,
          }))
        );
      }
    });
  } catch (error) {
    throw sanitizeDbError('replaceUserMessages', error);
  }
}

export async function clearUserMessages(userId: number): Promise<void> {
  try {
    await db.delete(mentorMessages).where(eq(mentorMessages.userId, userId));
  } catch (error) {
    throw sanitizeDbError('clearUserMessages', error);
  }
}
