import type { Express } from 'express';
import { type GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { getUserWorkspace } from '../db/repository.ts';
import {
  completeAssessmentAttempt,
  createAssessmentAttempt,
  createCustomCareerRole,
  createInterviewSession,
  deleteUserProject,
  deleteUserSkill,
  getAssessmentById,
  getInterviewSessionById,
  getProgressDashboard,
  listAssessments,
  listCareerRolesForUser,
  listInterviewSessions,
  listUserProjects,
  listUserSkills,
  logActivity,
  normalizeSkillKey,
  saveInterviewEvaluation,
  saveRecommendedProjects,
  setPrimaryCareerRole,
  syncDiagnosisProjectsToWorkspace,
  updateEnhancedProfile,
  updateMilestoneStatus,
  updateProjectState,
  upsertUserSkill,
} from '../db/platformRepository.ts';
import type {
  AssessmentAnswerResult,
  AssessmentQuestion,
  CareerRoleSkillReq,
  DiagnosticProfile,
  InterviewAnswerEvaluation,
  InterviewFocus,
  InterviewQuestionItem,
  MilestoneStatus,
  ProjectStatus,
} from '../types.ts';

const FAST_MODEL = 'gemini-3.1-flash-lite';

interface PlatformRouteDeps {
  getGeminiClient: () => GoogleGenAI;
  withRetry: <T>(fn: () => Promise<T>, maxRetries?: number) => Promise<T>;
  formatApiError: (err: unknown) => { status: number; message: string };
}

function parsePositiveId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function registerPlatformRoutes(app: Express, deps: PlatformRouteDeps): void {
  const { getGeminiClient, withRetry, formatApiError } = deps;

  // ─── 1. Career Discovery Explorer ───
  app.get('/api/careers', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const [roles, skills, workspace] = await Promise.all([
        listCareerRolesForUser(userId),
        listUserSkills(userId),
        getUserWorkspace(userId),
      ]);
      res.json({
        roles,
        skills,
        primaryCareerRole: workspace.profile?.primaryCareerRole || workspace.profile?.targetRoles?.[0] || '',
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/careers/custom', requireAuth, async (req: AuthRequest, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const category =
        typeof req.body?.category === 'string' ? req.body.category.trim() : 'Custom Track';

      if (title.length < 3 || title.length > 80) {
        res.status(400).json({ error: 'Please enter a career title (3–80 characters).' });
        return;
      }

      // Generate structured skill benchmarks via Gemini for the custom role
      const ai = getGeminiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: FAST_MODEL,
          contents: `Define a realistic, structured technology career profile for the custom role: "${title}".${description ? ` User description: ${description}` : ''} Include 5–6 essential skills with realistic requiredProficiency (60–88), importance ("Core" | "Important" | "Bonus"), concise whyItMatters, and a practical suggestedResource, plus 5–6 recommendedTech items. Do not invent salary or hiring probability claims.`,
          config: {
            systemInstruction:
              'You define accurate, grounded technical role requirement matrices for students exploring tech careers.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              required: ['description', 'recommendedTech', 'essentialSkills'],
              properties: {
                description: { type: Type.STRING },
                recommendedTech: { type: Type.ARRAY, items: { type: Type.STRING } },
                essentialSkills: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: [
                      'skill',
                      'requiredProficiency',
                      'importance',
                      'whyItMatters',
                      'suggestedResource',
                    ],
                    properties: {
                      skill: { type: Type.STRING },
                      requiredProficiency: { type: Type.INTEGER },
                      importance: { type: Type.STRING },
                      whyItMatters: { type: Type.STRING },
                      suggestedResource: { type: Type.STRING },
                    },
                  },
                },
              },
            },
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        description?: string;
        recommendedTech?: string[];
        essentialSkills?: CareerRoleSkillReq[];
      };

      const sanitizedSkills: CareerRoleSkillReq[] = (parsed.essentialSkills ?? [])
        .slice(0, 8)
        .map((s): CareerRoleSkillReq => ({
          skill: String(s.skill || '').trim(),
          requiredProficiency: Math.max(40, Math.min(95, Number(s.requiredProficiency) || 75)),
          importance:
            s.importance === 'Core' || s.importance === 'Bonus' ? s.importance : 'Important',
          whyItMatters: String(s.whyItMatters || '').trim(),
          suggestedResource: String(s.suggestedResource || '').trim(),
        }))
        .filter((s) => s.skill.length > 0);

      const role = await createCustomCareerRole(req.authUser!.id, {
        title,
        category,
        description: description || parsed.description || `Custom career path for ${title}.`,
        essentialSkills: sanitizedSkills,
        recommendedTech: (parsed.recommendedTech ?? []).map(String).slice(0, 8),
      });

      res.status(201).json({ role });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/careers/primary', requireAuth, async (req: AuthRequest, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      if (!title || title.length > 80) {
        res.status(400).json({ error: 'A valid role title is required.' });
        return;
      }
      await setPrimaryCareerRole(req.authUser!.id, title);
      res.json({ ok: true, primaryCareerRole: title });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // ─── 2. User Skills & Enhanced Career Profile ───
  app.get('/api/skills', requireAuth, async (req: AuthRequest, res) => {
    try {
      const skills = await listUserSkills(req.authUser!.id);
      res.json({ skills });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.put('/api/skills', requireAuth, async (req: AuthRequest, res) => {
    try {
      const skillName =
        typeof req.body?.skillName === 'string' ? req.body.skillName.trim() : '';
      const selfReportedLevel = Number(req.body?.selfReportedLevel);
      if (skillName.length < 1 || skillName.length > 60) {
        res.status(400).json({ error: 'Enter a valid skill name (1–60 characters).' });
        return;
      }
      if (!Number.isFinite(selfReportedLevel) || selfReportedLevel < 0 || selfReportedLevel > 100) {
        res.status(400).json({ error: 'Proficiency must be between 0 and 100.' });
        return;
      }
      const skill = await upsertUserSkill(
        req.authUser!.id,
        skillName,
        selfReportedLevel,
        'self'
      );
      res.json({ skill });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.delete('/api/skills/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const skillId = parsePositiveId(String(req.params.id ?? ''));
      if (!skillId) {
        res.status(400).json({ error: 'Invalid skill ID.' });
        return;
      }
      await deleteUserSkill(req.authUser!.id, skillId);
      res.json({ ok: true });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.put('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const patch = req.body as Partial<DiagnosticProfile>;
      const updated = await updateEnhancedProfile(req.authUser!.id, patch);
      res.json({ profile: updated });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // ─── 3. Dedicated Skill Assessment Module ───
  app.get('/api/assessments', requireAuth, async (req: AuthRequest, res) => {
    try {
      const attempts = await listAssessments(req.authUser!.id);
      res.json({ attempts });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/assessments/generate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
      const targetRole =
        typeof req.body?.targetRole === 'string' ? req.body.targetRole.trim() : 'Software Engineer';
      const difficulty: 'Beginner' | 'Intermediate' | 'Advanced' =
        req.body?.difficulty === 'Beginner' || req.body?.difficulty === 'Advanced'
          ? req.body.difficulty
          : 'Intermediate';

      if (!topic || topic.length > 80) {
        res.status(400).json({ error: 'Please specify a valid skill topic to assess.' });
        return;
      }

      const ai = getGeminiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: FAST_MODEL,
          contents: `Create a crisp 5-question ${difficulty} skill assessment on "${topic}" tailored for a candidate targeting "${targetRole}".
Include:
- 4 multiple-choice questions (type: "mcq") with 4 distinct options and exact correctIndex (0–3).
- 1 practical scenario question (type: "practical") requiring a brief 2–3 sentence technical answer, with options: [], correctIndex: -1, and rubricKeywords (3–5 core technical terms expected in a correct answer).
Give every question a unique id (q1..q5), accurate skillTag ("${topic}"), and a clear 1–2 sentence explanation.`,
          config: {
            systemInstruction:
              'You design rigorous, fair technical skill assessments for college students and junior engineers.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              required: ['questions'],
              properties: {
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: [
                      'id',
                      'type',
                      'prompt',
                      'options',
                      'correctIndex',
                      'explanation',
                      'skillTag',
                    ],
                    properties: {
                      id: { type: Type.STRING },
                      type: { type: Type.STRING },
                      prompt: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                      correctIndex: { type: Type.INTEGER },
                      explanation: { type: Type.STRING },
                      skillTag: { type: Type.STRING },
                      rubricKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                  },
                },
              },
            },
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        questions?: AssessmentQuestion[];
      };
      const questions: AssessmentQuestion[] = (parsed.questions ?? [])
        .slice(0, 6)
        .map((q, idx): AssessmentQuestion => ({
          id: String(q.id || `q${idx + 1}`),
          type: q.type === 'practical' ? 'practical' : 'mcq',
          prompt: String(q.prompt || ''),
          options: q.type === 'practical' ? [] : (q.options ?? []).map(String).slice(0, 4),
          correctIndex:
            q.type === 'practical'
              ? -1
              : Math.max(0, Math.min(3, Number(q.correctIndex) || 0)),
          explanation: String(q.explanation || ''),
          skillTag: String(q.skillTag || topic),
          rubricKeywords: (q.rubricKeywords ?? []).map(String),
        }))
        .filter((q) => q.prompt.length > 5);

      if (questions.length < 3) {
        res.status(502).json({ error: 'Could not generate assessment questions. Please retry.' });
        return;
      }

      const attempt = await createAssessmentAttempt(req.authUser!.id, {
        topic,
        targetRole,
        difficulty,
        questions,
      });
      res.status(201).json({ attempt });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/assessments/:id/submit', requireAuth, async (req: AuthRequest, res) => {
    try {
      const attemptId = parsePositiveId(String(req.params.id ?? ''));
      if (!attemptId) {
        res.status(400).json({ error: 'Invalid assessment ID.' });
        return;
      }

      const attempt = await getAssessmentById(req.authUser!.id, attemptId);
      if (!attempt) {
        res.status(404).json({ error: 'Assessment attempt not found.' });
        return;
      }

      const submissions = req.body?.answers as
        | Array<{ questionId: string; selectedIndex?: number | null; textAnswer?: string }>
        | undefined;
      if (!Array.isArray(submissions)) {
        res.status(400).json({ error: 'Answers array is required.' });
        return;
      }

      const submissionMap = new Map(submissions.map((s) => [s.questionId, s]));
      const results: AssessmentAnswerResult[] = [];
      let totalScore = 0;
      let correctCount = 0;

      // Grade MCQs deterministically; grade practical responses via Gemini rubric or keyword check
      const practicalItems = attempt.questions.filter((q) => q.type === 'practical');
      const practicalGrades = new Map<string, { score: number; feedback: string }>();

      if (practicalItems.length > 0) {
        try {
          const ai = getGeminiClient();
          const evalPayload = practicalItems.map((q) => ({
            id: q.id,
            question: q.prompt,
            expectedExplanation: q.explanation,
            rubricKeywords: q.rubricKeywords ?? [],
            userAnswer: String(submissionMap.get(q.id)?.textAnswer ?? '').trim(),
          }));

          const resp = await withRetry(() =>
            ai.models.generateContent({
              model: FAST_MODEL,
              contents: `Grade each practical technical answer from 0 to 100 and give a brief 1–2 sentence explanation comparing it to the core concept. Empty or nonsensical answers must receive 0.\n\n${JSON.stringify(evalPayload)}`,
              config: {
                systemInstruction: 'You grade short practical tech assessment answers accurately and fairly.',
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  required: ['grades'],
                  properties: {
                    grades: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        required: ['id', 'score', 'feedback'],
                        properties: {
                          id: { type: Type.STRING },
                          score: { type: Type.INTEGER },
                          feedback: { type: Type.STRING },
                        },
                      },
                    },
                  },
                },
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              },
            })
          );
          const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
            grades?: Array<{ id: string; score: number; feedback: string }>;
          };
          for (const g of parsed.grades ?? []) {
            practicalGrades.set(g.id, {
              score: Math.max(0, Math.min(100, Math.round(Number(g.score) || 0))),
              feedback: String(g.feedback || ''),
            });
          }
        } catch {
          // Deterministic keyword rubric fallback if AI grading temporarily unavailable
          for (const q of practicalItems) {
            const answerText = String(submissionMap.get(q.id)?.textAnswer ?? '').toLowerCase();
            const keywords = (q.rubricKeywords ?? []).filter(Boolean);
            if (!answerText.trim()) {
              practicalGrades.set(q.id, { score: 0, feedback: q.explanation });
            } else if (keywords.length === 0) {
              practicalGrades.set(q.id, {
                score: answerText.length >= 25 ? 65 : 30,
                feedback: q.explanation,
              });
            } else {
              const hits = keywords.filter((kw) => answerText.includes(kw.toLowerCase())).length;
              practicalGrades.set(q.id, {
                score: Math.round((hits / keywords.length) * 100),
                feedback: q.explanation,
              });
            }
          }
        }
      }

      for (const q of attempt.questions) {
        const sub = submissionMap.get(q.id);
        if (q.type === 'mcq') {
          const selected =
            typeof sub?.selectedIndex === 'number' ? sub.selectedIndex : null;
          const isCorrect = selected === q.correctIndex;
          const scoreEarned = isCorrect ? 100 : 0;
          if (isCorrect) correctCount += 1;
          totalScore += scoreEarned;
          results.push({
            questionId: q.id,
            skillTag: q.skillTag,
            type: 'mcq',
            userAnswer: selected !== null && q.options[selected] ? q.options[selected] : 'No answer',
            selectedIndex: selected,
            isCorrect,
            scoreEarned,
            explanation: q.explanation,
          });
        } else {
          const grade = practicalGrades.get(q.id) ?? { score: 0, feedback: q.explanation };
          const isCorrect = grade.score >= 60;
          if (isCorrect) correctCount += 1;
          totalScore += grade.score;
          results.push({
            questionId: q.id,
            skillTag: q.skillTag,
            type: 'practical',
            userAnswer: String(sub?.textAnswer ?? '').trim() || 'No answer',
            selectedIndex: null,
            isCorrect,
            scoreEarned: grade.score,
            explanation: grade.feedback || q.explanation,
          });
        }
      }

      const finalPct = Math.round(totalScore / Math.max(1, attempt.questions.length));
      const updated = await completeAssessmentAttempt(
        req.authUser!.id,
        attemptId,
        results,
        correctCount,
        finalPct
      );
      const skills = await listUserSkills(req.authUser!.id);
      res.json({ attempt: updated, skills });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // ─── 4. AI-Powered Interview Prep ───
  app.get('/api/interviews', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessions = await listInterviewSessions(req.authUser!.id);
      res.json({ sessions });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/interviews/generate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const targetRole =
        typeof req.body?.targetRole === 'string' && req.body.targetRole.trim()
          ? req.body.targetRole.trim()
          : 'Software Engineer';
      const focus: InterviewFocus =
        req.body?.focus === 'Behavioral' || req.body?.focus === 'Project Deep-Dive'
          ? req.body.focus
          : 'Technical';
      const difficulty: 'Beginner' | 'Intermediate' | 'Advanced' =
        req.body?.difficulty === 'Beginner' || req.body?.difficulty === 'Advanced'
          ? req.body.difficulty
          : 'Intermediate';

      const [workspace, skills, projects] = await Promise.all([
        getUserWorkspace(userId),
        listUserSkills(userId),
        listUserProjects(userId),
      ]);

      const contextSummary = `Role: ${targetRole}
Focus: ${focus} | Difficulty: ${difficulty}
Known skills: ${skills.map((s) => `${s.skillName} (self ${s.selfReportedLevel}%, verified ${s.verifiedScore ?? 'unverified'})`).join(', ') || 'None entered yet'}
Missing skills from diagnosis: ${workspace.analysis?.skills?.missing?.map((m) => m.name).join(', ') || 'None yet'}
Projects: ${projects.map((p) => `${p.title} [${p.status}]`).join(', ') || workspace.profile?.recentWorkSummary || 'None listed yet'}`;

      const ai = getGeminiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: FAST_MODEL,
          contents: `Generate EXACTLY 5 personalized ${focus} interview questions at ${difficulty} level for this candidate.\n\n${contextSummary}`,
          config: {
            systemInstruction:
              'You are a thoughtful engineering hiring manager crafting realistic, personalized mock interview questions.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              required: ['questions'],
              properties: {
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: ['id', 'question', 'competency', 'difficulty', 'hint'],
                    properties: {
                      id: { type: Type.STRING },
                      question: { type: Type.STRING },
                      competency: { type: Type.STRING },
                      difficulty: { type: Type.STRING },
                      hint: { type: Type.STRING },
                    },
                  },
                },
              },
            },
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        questions?: InterviewQuestionItem[];
      };
      const questions = (parsed.questions ?? []).slice(0, 5).map((q, i) => ({
        id: String(q.id || `iq${i + 1}`),
        question: String(q.question || ''),
        competency: String(q.competency || focus),
        difficulty: String(q.difficulty || difficulty),
        hint: String(q.hint || ''),
      }));

      if (questions.length === 0) {
        res.status(502).json({ error: 'Could not generate interview questions.' });
        return;
      }

      const session = await createInterviewSession(userId, {
        targetRole,
        focus,
        difficulty,
        questions,
      });
      res.status(201).json({ session });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/interviews/:id/evaluate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId = parsePositiveId(String(req.params.id ?? ''));
      if (!sessionId) {
        res.status(400).json({ error: 'Invalid interview session ID.' });
        return;
      }
      const session = await getInterviewSessionById(req.authUser!.id, sessionId);
      if (!session) {
        res.status(404).json({ error: 'Interview session not found.' });
        return;
      }

      const answers = req.body?.answers as Record<string, string> | undefined;
      if (!answers || typeof answers !== 'object') {
        res.status(400).json({ error: 'Answers object is required.' });
        return;
      }

      const items = session.questions.map((q) => ({
        questionId: q.id,
        question: q.question,
        competency: q.competency,
        userAnswer: String(answers[q.id] ?? '').trim(),
      }));

      const ai = getGeminiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: FAST_MODEL,
          contents: `Evaluate each candidate interview answer for a ${session.targetRole} (${session.focus}, ${session.difficulty}) interview.
Score correctness, clarity, relevance, and depth from 0–100 honestly (blank or weak answers get low scores). Provide constructive feedback, 3–4 keyConcepts that belong in a strong answer, and a concise suggestedStructure outline (NEVER rewrite the user's answer claiming it is theirs). Also return 3 overall preparation recommendations.\n\n${JSON.stringify(items)}`,
          config: {
            systemInstruction:
              'You evaluate interview answers honestly and constructively using rubric scoring (correctness, clarity, relevance, depth).',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              required: ['evaluations', 'overallScore', 'recommendations'],
              properties: {
                evaluations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: [
                      'questionId',
                      'correctness',
                      'clarity',
                      'relevance',
                      'depth',
                      'overallScore',
                      'feedback',
                      'keyConcepts',
                      'suggestedStructure',
                    ],
                    properties: {
                      questionId: { type: Type.STRING },
                      correctness: { type: Type.INTEGER },
                      clarity: { type: Type.INTEGER },
                      relevance: { type: Type.INTEGER },
                      depth: { type: Type.INTEGER },
                      overallScore: { type: Type.INTEGER },
                      feedback: { type: Type.STRING },
                      keyConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                      suggestedStructure: { type: Type.STRING },
                    },
                  },
                },
                overallScore: { type: Type.INTEGER },
                recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        evaluations?: Array<Omit<InterviewAnswerEvaluation, 'userAnswer'>>;
        overallScore?: number;
        recommendations?: string[];
      };

      const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
      const evaluations: InterviewAnswerEvaluation[] = (parsed.evaluations ?? []).map((e) => ({
        questionId: String(e.questionId),
        userAnswer: String(answers[e.questionId] ?? '').trim(),
        correctness: clamp(e.correctness),
        clarity: clamp(e.clarity),
        relevance: clamp(e.relevance),
        depth: clamp(e.depth),
        overallScore: clamp(e.overallScore),
        feedback: String(e.feedback || ''),
        keyConcepts: (e.keyConcepts ?? []).map(String),
        suggestedStructure: String(e.suggestedStructure || ''),
      }));

      const computedOverall =
        evaluations.length > 0
          ? Math.round(evaluations.reduce((s, e) => s + e.overallScore, 0) / evaluations.length)
          : clamp(parsed.overallScore ?? 0);

      const updated = await saveInterviewEvaluation(
        req.authUser!.id,
        sessionId,
        evaluations,
        computedOverall,
        (parsed.recommendations ?? []).map(String).slice(0, 5)
      );

      res.json({ session: updated });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // ─── 5. Personalized Project Workspace ───
  app.get('/api/projects', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const workspace = await getUserWorkspace(userId);
      if (workspace.analysis) {
        await syncDiagnosisProjectsToWorkspace(userId, workspace.analysis);
      }
      const projects = await listUserProjects(userId);
      res.json({ projects });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/projects/recommend', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const [workspace, skills, existingProjects] = await Promise.all([
        getUserWorkspace(userId),
        listUserSkills(userId),
        listUserProjects(userId),
      ]);

      const role =
        (typeof req.body?.targetRole === 'string' && req.body.targetRole.trim()) ||
        workspace.profile?.primaryCareerRole ||
        workspace.profile?.targetRoles?.[0] ||
        'Software Engineer';

      const missingSkills =
        workspace.analysis?.skills?.missing?.map((m) => m.name).join(', ') ||
        skills.filter((s) => (s.verifiedScore ?? s.selfReportedLevel) < 60).map((s) => s.skillName).join(', ') ||
        'API design, SQL modeling, testing, deployment';

      const existingTitles = existingProjects.map((p) => p.title).join(', ');

      const ai = getGeminiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: FAST_MODEL,
          contents: `Recommend 2 NEW, practical, portfolio-worthy projects for a candidate targeting "${role}".
Target skill gaps to close: ${missingSkills}.
Avoid repeating these existing projects: ${existingTitles || 'None'}.
Each project must include title, description, problemSolved, difficulty ("Beginner"|"Intermediate"|"Advanced"), estimatedTime, skills (4–6), deliverables (3), checklist (5 step-by-step objects with id and text), and extensions (2–3 advanced improvements).`,
          config: {
            systemInstruction:
              'You design realistic, resume-worthy portfolio projects tailored to closing concrete technical skill gaps.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              required: ['projects'],
              properties: {
                projects: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    required: [
                      'title',
                      'description',
                      'problemSolved',
                      'difficulty',
                      'estimatedTime',
                      'skills',
                      'deliverables',
                      'checklist',
                      'extensions',
                    ],
                    properties: {
                      title: { type: Type.STRING },
                      description: { type: Type.STRING },
                      problemSolved: { type: Type.STRING },
                      difficulty: { type: Type.STRING },
                      estimatedTime: { type: Type.STRING },
                      skills: { type: Type.ARRAY, items: { type: Type.STRING } },
                      deliverables: { type: Type.ARRAY, items: { type: Type.STRING } },
                      checklist: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          required: ['id', 'text'],
                          properties: {
                            id: { type: Type.STRING },
                            text: { type: Type.STRING },
                          },
                        },
                      },
                      extensions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                  },
                },
              },
            },
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        projects?: Array<{
          title: string;
          description: string;
          problemSolved: string;
          difficulty: string;
          estimatedTime: string;
          skills: string[];
          deliverables: string[];
          checklist: { id: string; text: string }[];
          extensions: string[];
        }>;
      };

      const sanitized = (parsed.projects ?? []).slice(0, 2).map((p) => ({
        title: String(p.title || 'Untitled Project'),
        description: String(p.description || ''),
        problemSolved: String(p.problemSolved || ''),
        difficulty: (
          p.difficulty === 'Beginner' || p.difficulty === 'Advanced'
            ? p.difficulty
            : 'Intermediate'
        ) as 'Beginner' | 'Intermediate' | 'Advanced',
        estimatedTime: String(p.estimatedTime || '2–3 weeks'),
        skills: (p.skills ?? []).map(String),
        deliverables: (p.deliverables ?? []).map(String),
        checklist: (p.checklist ?? []).map((c, idx) => ({
          id: String(c.id || `s${idx + 1}`),
          text: String(c.text || ''),
        })),
        extensions: (p.extensions ?? []).map(String),
      }));

      const added = await saveRecommendedProjects(userId, sanitized);
      res.status(201).json({ projects: added });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.patch('/api/projects/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = parsePositiveId(String(req.params.id ?? ''));
      if (!projectId) {
        res.status(400).json({ error: 'Invalid project ID.' });
        return;
      }
      const status = req.body?.status as ProjectStatus | undefined;
      if (status && !['not_started', 'in_progress', 'completed'].includes(status)) {
        res.status(400).json({ error: 'Invalid project status.' });
        return;
      }
      const checkedSteps = Array.isArray(req.body?.checkedSteps)
        ? req.body.checkedSteps.filter((x: unknown): x is string => typeof x === 'string')
        : undefined;

      const updated = await updateProjectState(req.authUser!.id, projectId, {
        status,
        checkedSteps,
      });
      res.json({ project: updated });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/projects/:id/resume-bullet', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = parsePositiveId(String(req.params.id ?? ''));
      if (!projectId) {
        res.status(400).json({ error: 'Invalid project ID.' });
        return;
      }
      const all = await listUserProjects(req.authUser!.id);
      const target = all.find((p) => p.id === projectId);
      if (!target) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const ai = getGeminiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: FAST_MODEL,
          contents: `Write ONE concise, honest, recruiter-ready resume bullet point (max 30 words, no fabricated metrics/percentages unless implied as a placeholder like [X]) for this completed student project:
Title: ${target.title}
Problem: ${target.problemSolved}
Stack/Skills: ${target.skills.join(', ')}
Deliverables: ${target.deliverables.join('; ')}`,
          config: {
            systemInstruction:
              'You write crisp, action-verb-led engineering resume bullet points without inventing fake user metrics.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        })
      );

      const bullet = (response.text ?? '').trim().replace(/^[-•*]\s*/, '');
      const updated = await updateProjectState(req.authUser!.id, projectId, {
        resumeBullet: bullet,
      });
      await logActivity(req.authUser!.id, 'project', `Generated resume bullet for ${target.title}`);
      res.json({ project: updated, bullet });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.delete('/api/projects/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = parsePositiveId(String(req.params.id ?? ''));
      if (!projectId) {
        res.status(400).json({ error: 'Invalid project ID.' });
        return;
      }
      await deleteUserProject(req.authUser!.id, projectId);
      res.json({ ok: true });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // ─── 6. Roadmap Milestone Statuses ───
  app.put('/api/roadmap/milestone-status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const weekNumber = Number(req.body?.weekNumber);
      const status = req.body?.status as MilestoneStatus;
      if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 20) {
        res.status(400).json({ error: 'Invalid weekNumber.' });
        return;
      }
      if (!['not_started', 'in_progress', 'completed'].includes(status)) {
        res.status(400).json({ error: 'Invalid milestone status.' });
        return;
      }
      const milestoneStatuses = await updateMilestoneStatus(
        req.authUser!.id,
        weekNumber,
        status
      );
      res.json({ milestoneStatuses });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // ─── 7. Career Progress Analytics Dashboard ───
  app.get('/api/progress', requireAuth, async (req: AuthRequest, res) => {
    try {
      const summary = await getProgressDashboard(req.authUser!.id);
      res.json({ progress: summary });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Keep utility exported so eslint doesn't complain about unused helper if refactored
  void normalizeSkillKey;
}
