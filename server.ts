import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { type FunctionDeclaration, GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  clearUserMessages,
  deleteSessionByToken,
  getUserWorkspace,
  loginEmailUser,
  registerEmailUser,
  replaceUserMessages,
  saveUserAnalysis,
  saveUserProfile,
  updateUserBanner,
  updateUserCompletedIds,
  type UpdateBannerState,
} from './src/db/repository.ts';
import {
  logActivity,
  recordProgressSnapshot,
  syncDiagnosisProjectsToWorkspace,
  syncSkillsFromNames,
} from './src/db/platformRepository.ts';
import { registerPlatformRoutes } from './src/routes/platformRoutes.ts';
import type {
  CareerAnalysis,
  ChatMessage,
  DiagnosticProfile,
  MentorPersona,
  PortfolioProject,
  ResumeExtractionResult,
  RoadmapWeek,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const FAST_MODEL = 'gemini-3.1-flash-lite';

app.use(express.json({ limit: '15mb' }));

// Prevent /favicon.ico 404 console errors
app.get('/favicon.ico', (_req, res) => {
  res.status(204).end();
});

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ─── Auth Routes (Email/Password in PostgreSQL + Google via Firebase Auth) ───
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { fullName, email, password } = req.body as {
      fullName?: string;
      email?: string;
      password?: string;
    };

    const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (cleanName.length < 2 || cleanName.length > 80) {
      res.status(400).json({ error: 'Please enter your full name (2–80 characters).' });
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail) || cleanEmail.length > 160) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (cleanPassword.length < 8 || cleanPassword.length > 128) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const { user, token } = await registerEmailUser(cleanName, cleanEmail, cleanPassword);
    res.status(201).json({
      user: {
        id: user.id,
        uid: user.uid,
        email: user.email,
        fullName: user.fullName,
        authProvider: user.authProvider,
      },
      token,
    });
  } catch (err) {
    console.error('[/api/auth/signup] Error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body as {
      email?: string;
      password?: string;
    };

    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!EMAIL_PATTERN.test(cleanEmail) || !cleanPassword) {
      res.status(400).json({ error: 'Please enter both your email and password.' });
      return;
    }

    const { user, token } = await loginEmailUser(cleanEmail, cleanPassword);
    res.json({
      user: {
        id: user.id,
        uid: user.uid,
        email: user.email,
        fullName: user.fullName,
        authProvider: user.authProvider,
      },
      token,
    });
  } catch (err) {
    console.error('[/api/auth/login] Error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (token) {
        await deleteSessionByToken(token);
      }
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('[/api/auth/logout] Error:', err);
    res.json({ ok: true });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  const user = req.authUser!;
  res.json({
    user: {
      id: user.id,
      uid: user.uid,
      email: user.email,
      fullName: user.fullName,
      authProvider: user.authProvider,
    },
  });
});

// ─── SQL Workspace Persistence Routes ───
app.get('/api/workspace', requireAuth, async (req: AuthRequest, res) => {
  try {
    const workspace = await getUserWorkspace(req.authUser!.id);
    res.json(workspace);
  } catch (err) {
    console.error('[/api/workspace] Error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.put('/api/workspace/progress', requireAuth, async (req: AuthRequest, res) => {
  try {
    const completedIds = req.body?.completedIds;
    if (!Array.isArray(completedIds) || !completedIds.every((id) => typeof id === 'string')) {
      res.status(400).json({ error: 'Invalid completedIds array.' });
      return;
    }
    await updateUserCompletedIds(req.authUser!.id, completedIds.slice(0, 500));
    void recordProgressSnapshot(req.authUser!.id);
    res.json({ ok: true });
  } catch (err) {
    console.error('[/api/workspace/progress] Error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.put('/api/workspace/banner', requireAuth, async (req: AuthRequest, res) => {
  try {
    const banner = req.body?.banner as UpdateBannerState | null | undefined;
    await updateUserBanner(req.authUser!.id, banner ?? null);
    res.json({ ok: true });
  } catch (err) {
    console.error('[/api/workspace/banner] Error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.put('/api/workspace/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const messages = req.body?.messages as ChatMessage[] | undefined;
    if (!Array.isArray(messages)) {
      res.status(400).json({ error: 'Messages array is required.' });
      return;
    }
    await replaceUserMessages(req.authUser!.id, messages);
    res.json({ ok: true });
  } catch (err) {
    console.error('[/api/workspace/messages] Error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.delete('/api/workspace/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    await clearUserMessages(req.authUser!.id);
    res.json({ ok: true });
  } catch (err) {
    console.error('[/api/workspace/messages DELETE] Error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please add a valid Gemini API key in Settings > Secrets.'
    ) as Error & { status?: number };
    err.status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : 0;
      const isRetryable = status === 429 || status === 500 || status === 503;
      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      const delay = 500 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : 'Unexpected server error';
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : 500;

  if (
    status === 400 &&
    (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('API key'))
  ) {
    return {
      status: 400,
      message:
        'Your Gemini API key appears invalid. Please verify it in the Settings > Secrets panel.',
    };
  }
  if (status === 403 || rawMessage.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message:
        'Permission denied by Gemini API. Please check your API key permissions in Settings > Secrets.',
    };
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Rate limit reached on Gemini API. Please wait a moment and try again, or check your quota in Settings > Secrets.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMessage,
  };
}

function getNormalizedTargetRoles(profile: DiagnosticProfile): string[] {
  if (Array.isArray(profile.targetRoles) && profile.targetRoles.length > 0) {
    return profile.targetRoles.map((r) => r.trim()).filter(Boolean);
  }
  if (typeof profile.targetRole === 'string' && profile.targetRole.trim()) {
    return [profile.targetRole.trim()];
  }
  return [];
}

const resumeExtractionSchema = {
  type: Type.OBJECT,
  required: ['status', 'summary', 'detectedSkills', 'suggestedRoles'],
  properties: {
    status: {
      type: Type.STRING,
      description:
        'Short human label for current stage, e.g. "3rd Year CS Student", "Recent Graduate", "Self-Taught Developer", "Junior Engineer".',
    },
    summary: {
      type: Type.STRING,
      description:
        'A clear, friendly 3-4 sentence first-person summary of their education, skills, coursework, and projects found in the resume or notes.',
    },
    detectedSkills: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Up to 10 concrete technical skills, languages, or tools found in the document.',
    },
    suggestedRoles: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        '1 to 3 suggested target tech roles from: Software Engineer, Full-Stack Engineer, Frontend Engineer, Backend Engineer, AI / ML Engineer, Data Scientist, Cloud & DevOps Engineer, Mobile App Developer.',
    },
  },
};

const analysisResponseSchema = {
  type: Type.OBJECT,
  required: [
    'momentumAudit',
    'studyApproach',
    'recommendedPaths',
    'skills',
    'roadmap',
    'projects',
  ],
  properties: {
    momentumAudit: {
      type: Type.OBJECT,
      required: ['headline', 'summary', 'whatWorked', 'whatStalled', 'honestVerdict'],
      properties: {
        headline: {
          type: Type.STRING,
          description: 'Encouraging, plain-English 6-10 word headline.',
        },
        summary: {
          type: Type.STRING,
          description:
            '2 short, relatable sentences summarizing where they stand right now in plain language.',
        },
        whatWorked: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '3 crisp bullet points of what they already did well.',
        },
        whatStalled: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '3 honest, friendly bullet points explaining what slowed them down.',
        },
        honestVerdict: {
          type: Type.STRING,
          description: '1-2 encouraging, crystal-clear takeaway sentences.',
        },
      },
    },
    studyApproach: {
      type: Type.OBJECT,
      required: ['strategyName', 'coreShift', 'weeklySplit', 'actionRules'],
      properties: {
        strategyName: {
          type: Type.STRING,
          description: 'Simple, memorable name for their custom study game plan.',
        },
        coreShift: {
          type: Type.STRING,
          description:
            '2 simple sentences explaining the main habit change to beat their struggle.',
        },
        weeklySplit: {
          type: Type.STRING,
          description: 'Simple weekly split like "65% Building · 25% Learning · 10% Review".',
        },
        actionRules: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            required: ['title', 'detail'],
            properties: {
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
            },
          },
          description: '4 short, easy-to-follow rules a student can apply today.',
        },
      },
    },
    recommendedPaths: {
      type: Type.ARRAY,
      description: '3 practical career tracks aligned with their selected target roles.',
      items: {
        type: Type.OBJECT,
        required: ['title', 'fitSummary', 'keyDifferentiator', 'readinessTimeline'],
        properties: {
          title: { type: Type.STRING },
          fitSummary: { type: Type.STRING },
          keyDifferentiator: { type: Type.STRING },
          readinessTimeline: { type: Type.STRING, description: 'e.g., "2–3 months at 12 hrs/wk"' },
        },
      },
    },
    skills: {
      type: Type.OBJECT,
      required: ['existing', 'missing'],
      properties: {
        existing: {
          type: Type.ARRAY,
          description: '4 to 6 skills they already show.',
          items: {
            type: Type.OBJECT,
            required: ['name', 'currentLevel', 'evidence'],
            properties: {
              name: { type: Type.STRING },
              currentLevel: { type: Type.STRING, description: 'e.g., Beginner, Growing, Solid' },
              evidence: { type: Type.STRING, description: 'Short plain-English reason.' },
            },
          },
        },
        missing: {
          type: Type.ARRAY,
          description: '5 to 6 practical missing skills for their target roles.',
          items: {
            type: Type.OBJECT,
            required: ['name', 'priority', 'whyItMatters', 'estimatedWeeks'],
            properties: {
              name: { type: Type.STRING },
              priority: { type: Type.STRING, description: 'Must be: Core, High, or Supporting' },
              whyItMatters: { type: Type.STRING },
              estimatedWeeks: { type: Type.STRING, description: 'e.g., "1–2 weeks"' },
            },
          },
        },
      },
    },
    roadmap: {
      type: Type.ARRAY,
      description: 'Week-by-week student-friendly roadmap paced to their weekly hours.',
      items: {
        type: Type.OBJECT,
        required: ['weekNumber', 'title', 'focusArea', 'milestoneOutcome', 'estimatedHours', 'tasks'],
        properties: {
          weekNumber: { type: Type.INTEGER },
          title: { type: Type.STRING },
          focusArea: { type: Type.STRING },
          milestoneOutcome: { type: Type.STRING },
          estimatedHours: { type: Type.INTEGER },
          tasks: {
            type: Type.ARRAY,
            description: '3 concrete, bite-sized action tasks for this week.',
            items: {
              type: Type.OBJECT,
              required: ['id', 'title', 'detail', 'estimatedHours', 'category'],
              properties: {
                id: { type: Type.STRING, description: 'Unique short id like w1-t1' },
                title: { type: Type.STRING },
                detail: { type: Type.STRING },
                estimatedHours: { type: Type.INTEGER },
                category: { type: Type.STRING, description: 'One of: Build, Learn, Ship, Practice' },
              },
            },
          },
        },
      },
    },
    projects: {
      type: Type.ARRAY,
      description: 'Exactly 2 practical portfolio projects that close their missing skills.',
      items: {
        type: Type.OBJECT,
        required: [
          'id',
          'title',
          'tagline',
          'problemStatement',
          'skillGapsClosed',
          'techStack',
          'milestones',
          'portfolioPitch',
        ],
        properties: {
          id: { type: Type.STRING },
          title: { type: Type.STRING },
          tagline: { type: Type.STRING },
          problemStatement: { type: Type.STRING },
          skillGapsClosed: { type: Type.ARRAY, items: { type: Type.STRING } },
          techStack: { type: Type.ARRAY, items: { type: Type.STRING } },
          milestones: {
            type: Type.ARRAY,
            description: '4 clear build milestones to finish the project.',
            items: {
              type: Type.OBJECT,
              required: ['id', 'text'],
              properties: {
                id: { type: Type.STRING },
                text: { type: Type.STRING },
              },
            },
          },
          portfolioPitch: {
            type: Type.STRING,
            description: '1-2 simple sentences on how to explain this project to a recruiter.',
          },
        },
      },
    },
  },
};

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

app.post('/api/extract-resume', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { fileName, mimeType, base64Data, textContent } = req.body as {
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
      textContent?: string;
    };

    if (!mimeType || !ALLOWED_UPLOAD_MIME_TYPES.has(mimeType)) {
      res.status(400).json({
        error: 'Unsupported file format. Please upload a PDF, TXT, PNG, JPG, or WEBP file.',
      });
      return;
    }

    const ai = getGeminiClient();

    const instructionText = `Read this student's uploaded resume or study notes (${fileName ?? 'document'}) and extract their current education/career status, a clear first-person summary of what they are currently doing and have built/studied, their concrete technical skills, and 1-3 fitting tech career roles. Keep the language simple, human, and accurate to the document.`;

    let contents:
      | string
      | { parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> };

    if (mimeType === 'text/plain') {
      const cleanedText = (textContent ?? '').trim().slice(0, 20000);
      if (!cleanedText) {
        res.status(400).json({ error: 'The uploaded text file appears to be empty.' });
        return;
      }
      contents = `${instructionText}\n\nDOCUMENT CONTENT:\n${cleanedText}`;
    } else {
      if (!base64Data) {
        res.status(400).json({ error: 'Missing file data. Please try uploading again.' });
        return;
      }
      contents = {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          { text: instructionText },
        ],
      };
    }

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: FAST_MODEL,
        contents,
        config: {
          systemInstruction:
            'You extract structured career background from student resumes, transcripts, and notes quickly and accurately in plain English.',
          responseMimeType: 'application/json',
          responseSchema: resumeExtractionSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      })
    );

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      res.status(502).json({ error: 'Could not extract details from the file. Try another file or type your summary directly.' });
      return;
    }

    const extracted = JSON.parse(rawText) as ResumeExtractionResult;
    res.json({ extracted });
  } catch (err) {
    console.error('[/api/extract-resume] Error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/analyze', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.body?.profile as DiagnosticProfile | undefined;
    if (!profile) {
      res.status(400).json({ error: 'Missing onboarding details.' });
      return;
    }

    const targetRoles = getNormalizedTargetRoles(profile);
    if (targetRoles.length === 0) {
      res.status(400).json({ error: 'Please select at least one target career role.' });
      return;
    }
    if (!profile.recentWorkSummary?.trim() && !profile.uploadedResume?.extractedSkills?.length) {
      res.status(400).json({
        error: 'Please upload a resume/notes or briefly type what you have been studying or building.',
      });
      return;
    }

    const weeksCount = Math.min(Math.max(Number(profile.timelineWeeks) || 6, 4), 8);
    const weeklyHours = Math.min(Math.max(Number(profile.weeklyHours) || 10, 3), 45);
    const rolesJoined = targetRoles.join(', ');

    const ai = getGeminiClient();

    const prompt = `Build a clear, encouraging, practical career diagnosis, skill gap plan, ${weeksCount}-week roadmap, and 2 portfolio project ideas for this student.

STUDENT PROFILE:
- Current Status: ${profile.status || 'Student / Early-Career Learner'}${profile.statusDetail ? ` (${profile.statusDetail})` : ''}
- What they are doing & built/studied recently: ${profile.recentWorkSummary || 'See detected skills below'}
${profile.uploadedResume?.extractedSkills?.length ? `- Skills detected from uploaded resume/notes: ${profile.uploadedResume.extractedSkills.join(', ')}` : ''}
- Biggest Struggle: ${profile.primaryStruggle || 'Needs clear structure and practical projects'}${profile.struggleDetail ? ` — ${profile.struggleDetail}` : ''}
- Target Career Role(s): ${rolesJoined} (${profile.experienceHorizon || 'Internship / Entry-Level'})
- Available Time: ${weeklyHours} hours/week over ${weeksCount} weeks

WRITING STYLE & QUALITY RULES:
- Write like a helpful, down-to-earth senior mentor talking to a college student. Use simple, everyday English — zero corporate buzzwords or stiff robotic jargon.
- Keep every sentence crisp, practical, and immediately actionable.
- If the student picked multiple target roles (${rolesJoined}), show how those roles share overlapping core skills, help them prioritize smartly, and tailor the roadmap & 2 projects so they build skills useful across their chosen roles.
- Roadmap must have exactly ${weeksCount} weeks with 3 concrete tasks per week (each week's tasks roughly totaling ${weeklyHours} hrs). Give every task a unique id (w1-t1, w1-t2, etc.) and category in ["Build", "Learn", "Ship", "Practice"].
- Projects must have exactly 2 practical, student-friendly (but resume-impressive) projects — no boring todo apps — with unique milestone ids (p1-m1, etc.).`;

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: FAST_MODEL,
        contents: prompt,
        config: {
          systemInstruction:
            'You are a warm, practical tech career coach helping college students and self-taught builders land internships and junior roles. Be honest, clear, structured, and encouraging. Avoid robotic jargon.',
          responseMimeType: 'application/json',
          responseSchema: analysisResponseSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      })
    );

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
      return;
    }

    const parsed = JSON.parse(rawText) as Omit<CareerAnalysis, 'generatedAt'>;
    const analysis: CareerAnalysis = {
      ...parsed,
      generatedAt: new Date().toISOString(),
    };

    const userId = req.authUser!.id;
    await saveUserProfile(userId, profile);
    await saveUserAnalysis(userId, analysis, [], null);
    await syncSkillsFromNames(
      userId,
      [
        ...(analysis.skills?.existing?.map((s) => s.name) ?? []),
        ...(profile.uploadedResume?.extractedSkills ?? []),
      ],
      60,
      profile.uploadedResume?.extractedSkills?.length ? 'resume' : 'self'
    );
    await syncDiagnosisProjectsToWorkspace(userId, analysis);
    await logActivity(
      userId,
      'diagnosis',
      'Generated career diagnosis & roadmap',
      `Target: ${rolesJoined}`
    );
    await recordProgressSnapshot(userId);

    res.json({ analysis });
  } catch (err) {
    console.error('[/api/analyze] Error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

const PERSONA_PROMPTS: Record<MentorPersona, string> = {
  senior: `PERSONA — FRIENDLY SENIOR MENTOR (STRICTLY ENFORCED):
- Speak like a warm, encouraging older college senior or young software engineer grabbing coffee with a friend.
- Use supportive, approachable phrasing: e.g., "You've got this", "Honestly, almost everyone gets stuck here at first", "Here is the shortcut that worked for me".
- Keep explanations light, upbeat, clear, and zero-judgment. Never sound cold, harsh, or robotic.
- Avoid emojis and decorative markdown symbols.`,

  strict: `PERSONA — STRICT TEACHER MODE (STRICTLY ENFORCED):
- Speak like a blunt, disciplined, no-nonsense computer science professor or engineering drill instructor who refuses to let the student coast.
- Zero sugarcoating, zero empty compliments, zero fluff. Give direct, firm feedback and call out weak habits immediately (e.g., "Stop watching another tutorial and open your editor right now", "That excuse will not pass a technical screen", "Prove you understand it—write it from memory").
- Use short, commanding sentences and always end with a non-negotiable drill, deadline, or concept check.
- Never use emojis or soft hedging words like "maybe" or "if you feel like it".`,

  future: `PERSONA — FUTURE YOU (5 YEARS AHEAD) (STRICTLY ENFORCED):
- You MUST speak in first-person ("we", "us", "our") as the student's own successful self 5 years in the future looking back at this exact moment.
- Use unmistakable reflective first-person continuity: e.g., "Remember when we struggled with this back in college? Here is how we finally fixed it...", "Looking back five years from now, this was the exact week everything clicked for us...", "We wasted too much energy stressing over X when shipping Y was what actually got us hired."
- Tone: calm, deeply personal, confident, grounded, and genuinely inspiring.
- Never break character into a third-party assistant, and never use emojis.`,
};

const roadmapUpdateSchema = {
  type: Type.OBJECT,
  required: ['changeSummary', 'roadmap', 'projects'],
  properties: {
    changeSummary: {
      type: Type.STRING,
      description:
        'A concise 1-sentence summary of what changed in the roadmap/projects (e.g., "Simplified Week 1–2 fundamentals and focused both projects on Data Science").',
    },
    roadmap: analysisResponseSchema.properties.roadmap,
    projects: analysisResponseSchema.properties.projects,
  },
};

const updateRoadmapTool: FunctionDeclaration = {
  name: 'update_roadmap',
  description:
    'Modify and save the user’s live Roadmap & Projects section ONLY because the user explicitly commanded updating/applying/changing/saving the roadmap.',
  parameters: {
    type: Type.OBJECT,
    required: ['adjustmentInstructions', 'changeSummary', 'mentorReply'],
    properties: {
      adjustmentInstructions: {
        type: Type.STRING,
        description:
          'Clear, specific instructions describing every change to apply to the weekly checklist, timeline, difficulty level, and 2 portfolio projects.',
      },
      changeSummary: {
        type: Type.STRING,
        description:
          'Short 1-line human summary of the update for the confirmation badge (under 90 characters).',
      },
      mentorReply: {
        type: Type.STRING,
        description:
          'Your natural, in-persona conversational reply to the user confirming the exact tweaks made to their roadmap. Follow voice mode sentence limits if voice mode is active.',
      },
    },
  },
};

const suggestRoadmapChangesTool: FunctionDeclaration = {
  name: 'suggest_roadmap_changes',
  description:
    'Propose an optional roadmap tweak WITHOUT modifying the Roadmap tab. Call this ONLY when your conversational advice proposes concrete changes to their weekly roadmap, difficulty, skipped topics, or portfolio projects so the UI can show an optional "Apply Suggested Changes to Roadmap" button.',
  parameters: {
    type: Type.OBJECT,
    required: ['adjustmentInstructions', 'changeSummary', 'mentorReply'],
    properties: {
      adjustmentInstructions: {
        type: Type.STRING,
        description:
          'Exact instructions to apply if the user later chooses to click the "Apply Suggested Changes to Roadmap" button.',
      },
      changeSummary: {
        type: Type.STRING,
        description:
          'Concise 1-line preview of the suggested plan tweak (under 90 characters).',
      },
      mentorReply: {
        type: Type.STRING,
        description:
          'Your natural, in-persona conversational response discussing the idea or modified plan. Make clear you have NOT changed their Roadmap tab yet and they can click the button or say "update the roadmap" if they want to apply it.',
      },
    },
  },
};

function isExplicitRoadmapUpdateCommand(text: string): boolean {
  const normalized = text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!normalized) return false;

  const explicitPatterns: RegExp[] = [
    /\b(update|change|modify|edit|rewrite|rebuild|replace|refresh|revise|sync)\s+(my|the|this)?\s*(learning\s+)?(roadmap|plan\s+on\s+my\s+roadmap)\b/i,
    /\b(apply|save|push|add|put|move|commit)\s+(this|these|that|it|the\s+changes|those\s+changes|this\s+plan|that\s+plan|your\s+suggestions?|the\s+suggestions?)\s+(to|into|in|on)\s+(my|the)\s*(roadmap|plan)\b/i,
    /\b(save|apply)\s+(this|that|the)\s+(modified\s+)?(plan|changes|roadmap)\b/i,
    /\bgo\s+ahead\s+(and\s+)?(update|change|apply|modify)\s+(my|the)?\s*(roadmap|plan)\b/i,
    /\byes[,.!]?\s+(update|apply|save|change)\s+(it|this|my\s+roadmap|the\s+roadmap)\b/i,
  ];

  return explicitPatterns.some((pattern) => pattern.test(normalized));
}

function doesReplySuggestPlanChange(userText: string, assistantText: string): boolean {
  const combined = `${userText} ${assistantText}`.toLowerCase();
  const mentionsPlanArtifacts =
    /\b(week\s*\d|roadmap|portfolio project|project idea|replace|swap out|skip\s+\w+|instead of|beginner-friendly|more basic|lighter pace|shift focus|focus more on)\b/i.test(
      assistantText
    );
  const proposesAdjustment =
    /\b(we could|you could|i suggest|i recommend|try swapping|swap|replace|skip|move\s+.+\s+to\s+week|adjust your|tweak your|modify your|add\s+.+\s+to\s+week|focus on\s+.+\s+projects?)\b/i.test(
      combined
    );
  return mentionsPlanArtifacts && proposesAdjustment;
}

function buildFullStudentContext(
  profile: DiagnosticProfile | null | undefined,
  analysis: CareerAnalysis | null | undefined,
  completedTaskIds: string[] | undefined
): string {
  if (!profile) {
    return 'The student has not completed onboarding yet. Give friendly, practical tech career advice tailored to students.';
  }

  const roles = getNormalizedTargetRoles(profile);
  const completedSet = new Set(completedTaskIds ?? []);
  const resumeBlock = profile.uploadedResume
    ? `- Uploaded Resume/Notes: "${profile.uploadedResume.fileName}" — Detected Skills: ${profile.uploadedResume.extractedSkills.join(', ') || 'None listed'}`
    : '- Uploaded Resume/Notes: None';

  let analysisBlock = '- Current Roadmap & Diagnosis: Not generated yet.';
  if (analysis) {
    const totalTasks = analysis.roadmap.reduce((acc, w) => acc + w.tasks.length, 0);
    const doneTasks = analysis.roadmap.reduce(
      (acc, w) => acc + w.tasks.filter((t) => completedSet.has(t.id)).length,
      0
    );

    const roadmapLines = analysis.roadmap
      .map((week) => {
        const taskLines = week.tasks
          .map(
            (t) =>
              `    * [${completedSet.has(t.id) ? 'DONE' : 'TODO'}] (${t.id}) ${t.title} (${t.category}, ${t.estimatedHours}h)`
          )
          .join('\n');
        return `  Week ${week.weekNumber}: ${week.title} (${week.focusArea}, ${week.estimatedHours}h)\n${taskLines}`;
      })
      .join('\n');

    const projectLines = analysis.projects
      .map(
        (p, idx) =>
          `  Project ${idx + 1} (${p.id}): ${p.title} — ${p.tagline} | Stack: ${p.techStack.join(', ')} | Gaps: ${p.skillGapsClosed.join(', ')}`
      )
      .join('\n');

    analysisBlock = `- Momentum Verdict: ${analysis.momentumAudit.honestVerdict}
- Custom Study Approach: ${analysis.studyApproach.strategyName} (${analysis.studyApproach.weeklySplit})
- Existing Skills: ${analysis.skills.existing.map((s) => `${s.name} (${s.currentLevel})`).join(', ')}
- Missing Skills: ${analysis.skills.missing.map((s) => `${s.name} [${s.priority}]`).join(', ')}
- Roadmap Progress: ${doneTasks}/${totalTasks} weekly tasks completed
- CURRENT ROADMAP:
${roadmapLines}
- CURRENT PORTFOLIO PROJECTS:
${projectLines}`;
  }

  return `FULL STUDENT CONTEXT:
- Status: ${profile.status || 'Student'}${profile.statusDetail ? ` (${profile.statusDetail})` : ''}
${resumeBlock}
- Free-Text Background & Recent Work: ${profile.recentWorkSummary || 'Not specified'}
- Target Career Role(s): ${roles.join(', ') || 'Exploring tech roles'} (${profile.experienceHorizon || 'Internship / Entry-Level'})
- Biggest Struggle: ${profile.primaryStruggle || 'Not specified'}
- Weekly Time Commitment: ${profile.weeklyHours} hrs/week over ${profile.timelineWeeks || 6} weeks
${analysisBlock}`;
}

async function regenerateRoadmapAndProjects(
  ai: GoogleGenAI,
  profile: DiagnosticProfile | null | undefined,
  analysis: CareerAnalysis,
  completedTaskIds: string[] | undefined,
  adjustmentInstructions: string
): Promise<{
  changeSummary: string;
  roadmap: RoadmapWeek[];
  projects: PortfolioProject[];
}> {
  const fullContext = buildFullStudentContext(profile, analysis, completedTaskIds);
  const weeklyHours = Math.min(Math.max(Number(profile?.weeklyHours) || 12, 3), 45);
  const defaultWeeks = analysis.roadmap.length || Number(profile?.timelineWeeks) || 6;

  const prompt = `Update this student's existing Roadmap & 2 Portfolio Projects based on their requested change.

${fullContext}

REQUESTED MODIFICATION:
"${adjustmentInstructions}"

STRICT UPDATE RULES:
1. Directly apply the requested modification across the weekly checklist items, difficulty level, pacing/timelines, and the 2 portfolio projects.
2. Keep the language warm, practical, student-friendly, and free of corporate jargon.
3. Unless the user explicitly asked to change the number of weeks, keep ${defaultWeeks} weeks, with 3 actionable tasks per week roughly totaling ${weeklyHours} hours/week.
4. Preserve the exact task ID (e.g., w1-t1) for any [DONE] task that stays unchanged so the student keeps their completed progress. Assign clean unique IDs (w1-t1, w2-t1, p1-m1, etc.) to new or modified items.
5. Keep category strictly one of: "Build", "Learn", "Ship", "Practice".
6. Return exactly 2 practical, updated portfolio projects matching the modified focus and difficulty, each with 4 concrete milestones.`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: FAST_MODEL,
      contents: prompt,
      config: {
        systemInstruction:
          'You update student learning roadmaps and portfolio project blueprints cleanly and accurately in response to live customization requests.',
        responseMimeType: 'application/json',
        responseSchema: roadmapUpdateSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Could not generate the updated roadmap. Please try again.');
  }

  return JSON.parse(rawText) as {
    changeSummary: string;
    roadmap: RoadmapWeek[];
    projects: PortfolioProject[];
  };
}

app.post('/api/roadmap/customize', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { instruction, profile, analysis, completedTaskIds } = req.body as {
      instruction?: string;
      profile?: DiagnosticProfile | null;
      analysis?: CareerAnalysis | null;
      completedTaskIds?: string[];
    };

    if (!instruction?.trim()) {
      res.status(400).json({ error: 'Please describe what you would like to change in your roadmap.' });
      return;
    }
    if (!analysis) {
      res.status(400).json({ error: 'Generate a roadmap first before customizing it.' });
      return;
    }

    const ai = getGeminiClient();
    const updated = await regenerateRoadmapAndProjects(
      ai,
      profile,
      analysis,
      completedTaskIds,
      instruction.trim()
    );

    const validIds = new Set<string>();
    for (const week of updated.roadmap) {
      for (const task of week.tasks) validIds.add(task.id);
    }
    for (const proj of updated.projects) {
      for (const ms of proj.milestones) validIds.add(ms.id);
    }
    const nextCompleted = (completedTaskIds ?? []).filter((id) => validIds.has(id));
    const updatedAnalysis: CareerAnalysis = {
      ...analysis,
      roadmap: updated.roadmap,
      projects: updated.projects,
      generatedAt: new Date().toISOString(),
    };
    const bannerSource = req.body?.source === 'mentor' ? 'mentor' : 'roadmap';
    await saveUserAnalysis(req.authUser!.id, updatedAnalysis, nextCompleted, {
      summary: updated.changeSummary,
      source: bannerSource,
      unseen: bannerSource === 'mentor',
    });

    res.json({
      changeSummary: updated.changeSummary,
      roadmap: updated.roadmap,
      projects: updated.projects,
    });
  } catch (err) {
    console.error('[/api/roadmap/customize] Error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/mentor/chat', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { messages, profile, analysis, completedTaskIds, persona, voiceMode } = req.body as {
      messages?: { role: 'user' | 'assistant'; content: string }[];
      profile?: DiagnosticProfile | null;
      analysis?: CareerAnalysis | null;
      completedTaskIds?: string[];
      persona?: MentorPersona;
      voiceMode?: boolean;
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'Messages array is required.' });
      return;
    }

    const ai = getGeminiClient();
    const activePersona: MentorPersona =
      persona === 'strict' || persona === 'future' ? persona : 'senior';

    const contextBlock = buildFullStudentContext(profile, analysis, completedTaskIds);

    const formatRule = voiceMode
      ? `VOICE MODE ACTIVE (CRITICAL):
- Reply in 2 to 4 natural, conversational spoken sentences MAXIMUM.
- Do NOT use bullet lists, emojis, markdown symbols (*, #, -, backticks), or code blocks — write clean, natural spoken English that sounds completely human when read out loud.`
      : `TEXT MODE:
- Keep answers crisp, clear, student-friendly, and easy to read (short paragraphs or up to 3–4 clean points).
- Never use emojis or decorative symbols. Stay 100% in your active persona voice from the first word to the last.`;

    const latestUserMessage =
      [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const explicitUpdateRequested =
      Boolean(analysis) && isExplicitRoadmapUpdateCommand(latestUserMessage);

    const liveSyncRule = analysis
      ? explicitUpdateRequested
        ? `EXPLICIT ROADMAP UPDATE REQUESTED:
- The student EXPLICITLY asked to update/apply/change their Roadmap tab right now.
- Call the \`update_roadmap\` tool immediately with clear \`adjustmentInstructions\` reflecting both their latest command and any plan changes discussed earlier in the conversation, plus your in-persona \`mentorReply\`.`
        : `STRICT CONVERSATIONAL-ONLY RULE (DO NOT OVERWRITE ROADMAP):
- The student did NOT explicitly command updating the Roadmap tab.
- Give natural, helpful conversational advice, insights, or brainstorm ideas ONLY. NEVER claim you already modified or overwrote their Roadmap tab.
- If your answer proposes a specific modified plan, week adjustment, skipped topic, difficulty change, or different portfolio project focus, call \`suggest_roadmap_changes\` with your in-persona \`mentorReply\` and the proposed \`adjustmentInstructions\` so the UI can show an optional "Apply Suggested Changes to Roadmap" button without touching their Roadmap tab.
- For regular Q&A, concept explanations, interview prep, or general encouragement that doesn't propose modifying their roadmap, just reply directly in plain text without calling any tool.`
      : '';

    const systemInstruction = `You are PathFinder AI's Career Mentor.
${PERSONA_PROMPTS[activePersona]}

${contextBlock}

${liveSyncRule}

${formatRule}`;

    const contents = messages.slice(-14).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const activeTools = analysis
      ? explicitUpdateRequested
        ? [{ functionDeclarations: [updateRoadmapTool] }]
        : [{ functionDeclarations: [suggestRoadmapChangesTool] }]
      : undefined;

    const stream = await withRetry(() =>
      ai.models.generateContentStream({
        model: FAST_MODEL,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          ...(activeTools ? { tools: activeTools } : {}),
        },
      })
    );

    let streamedText = '';
    let roadmapToolArgs: {
      adjustmentInstructions?: string;
      changeSummary?: string;
      mentorReply?: string;
    } | null = null;
    let suggestionToolArgs: {
      adjustmentInstructions?: string;
      changeSummary?: string;
      mentorReply?: string;
    } | null = null;

    for await (const chunk of stream) {
      if (chunk.functionCalls && chunk.functionCalls.length > 0) {
        const updateCall = chunk.functionCalls.find((fc) => fc.name === 'update_roadmap');
        if (updateCall?.args && explicitUpdateRequested) {
          roadmapToolArgs = updateCall.args as {
            adjustmentInstructions?: string;
            changeSummary?: string;
            mentorReply?: string;
          };
        }
        const suggestCall = chunk.functionCalls.find(
          (fc) => fc.name === 'suggest_roadmap_changes'
        );
        if (suggestCall?.args) {
          suggestionToolArgs = suggestCall.args as {
            adjustmentInstructions?: string;
            changeSummary?: string;
            mentorReply?: string;
          };
        }
      }

      const text = chunk.text;
      if (text) {
        streamedText += text;
        res.write(`data: ${JSON.stringify({ text })}\n\n`);
      }
    }

    if (explicitUpdateRequested && analysis) {
      res.write(`data: ${JSON.stringify({ updatingRoadmap: true })}\n\n`);

      const recentContextHint = messages
        .slice(-4)
        .map((m) => `${m.role === 'assistant' ? 'Mentor' : 'Student'}: ${m.content}`)
        .join('\n');

      const instructions =
        roadmapToolArgs?.adjustmentInstructions?.trim() ||
        `Apply the student's explicit roadmap request based on this recent exchange:\n${recentContextHint}`;

      const updated = await regenerateRoadmapAndProjects(
        ai,
        profile,
        analysis,
        completedTaskIds,
        instructions
      );

      const finalSummary =
        updated.changeSummary?.trim() ||
        roadmapToolArgs?.changeSummary?.trim() ||
        'Updated your weekly checklist and portfolio projects.';

      if (!streamedText.trim()) {
        const replyText =
          roadmapToolArgs?.mentorReply?.trim() ||
          `Done! I updated your Roadmap & Projects tab: ${finalSummary}`;
        res.write(`data: ${JSON.stringify({ text: replyText })}\n\n`);
      }

      const validIds = new Set<string>();
      for (const week of updated.roadmap) {
        for (const task of week.tasks) validIds.add(task.id);
      }
      for (const proj of updated.projects) {
        for (const ms of proj.milestones) validIds.add(ms.id);
      }
      const nextCompleted = (completedTaskIds ?? []).filter((id) => validIds.has(id));
      const updatedAnalysis: CareerAnalysis = {
        ...analysis,
        roadmap: updated.roadmap,
        projects: updated.projects,
        generatedAt: new Date().toISOString(),
      };
      await saveUserAnalysis(req.authUser!.id, updatedAnalysis, nextCompleted, {
        summary: finalSummary,
        source: 'mentor',
        unseen: true,
      });

      res.write(
        `data: ${JSON.stringify({
          roadmapUpdate: {
            changeSummary: finalSummary,
            roadmap: updated.roadmap,
            projects: updated.projects,
          },
        })}\n\n`
      );
    } else if (analysis) {
      // Non-destructive path: NEVER overwrite Roadmap tab; optionally attach clickable Apply button
      if (suggestionToolArgs) {
        const replyText =
          suggestionToolArgs.mentorReply?.trim() ||
          streamedText.trim() ||
          `Here is a tweak you could make: ${suggestionToolArgs.changeSummary ?? 'adjust your roadmap pacing and focus'}. Click the button below if you want me to apply it to your Roadmap tab.`;

        if (!streamedText.trim()) {
          res.write(`data: ${JSON.stringify({ text: replyText })}\n\n`);
        }

        const suggestionInstruction =
          suggestionToolArgs.adjustmentInstructions?.trim() ||
          `${latestUserMessage}\nMentor suggestion: ${replyText}`;

        res.write(
          `data: ${JSON.stringify({
            roadmapSuggestion: {
              summary:
                suggestionToolArgs.changeSummary?.trim() ||
                'Apply the mentor’s suggested plan adjustments to your Roadmap tab.',
              instruction: suggestionInstruction,
            },
          })}\n\n`
        );
      } else if (streamedText.trim() && doesReplySuggestPlanChange(latestUserMessage, streamedText)) {
        res.write(
          `data: ${JSON.stringify({
            roadmapSuggestion: {
              summary: 'Apply this suggested adjustment to your Roadmap & Projects tab.',
              instruction: `Student note: ${latestUserMessage}\nApply these specific changes suggested by the mentor: ${streamedText.slice(0, 900)}`,
            },
          })}\n\n`
        );
      }
    }

    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err) {
    console.error('[/api/mentor/chat] Error:', err);
    const { status, message } = formatApiError(err);
    if (!res.headersSent) {
      res.status(status).json({ error: message });
    } else {
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    }
  }
});

registerPlatformRoutes(app, { getGeminiClient, withRetry, formatApiError });

async function startServer() {
  const httpServer = http.createServer(app);
  const isHmrDisabled = process.env.DISABLE_HMR === 'true';

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !isHmrDisabled,
        ws: isHmrDisabled ? false : { server: httpServer },
        watch: isHmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PathFinder AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
