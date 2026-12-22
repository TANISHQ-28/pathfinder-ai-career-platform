import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CareerAnalysis,
  ChatMessage,
  DiagnosticProfile,
  MentorPersona,
  PortfolioProject,
  RoadmapWeek,
} from '../types';
import { apiFetch } from '../lib/api';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface WindowWithSpeech extends Window {
  SpeechRecognition?: new () => SpeechRecognitionInstance;
  webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
}

interface MentorSectionProps {
  profile: DiagnosticProfile | null;
  analysis: CareerAnalysis | null;
  completedIds: string[];
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  pendingPrompt: string | null;
  onClearPendingPrompt: () => void;
  onApplyRoadmapUpdate: (payload: {
    roadmap: RoadmapWeek[];
    projects: PortfolioProject[];
    changeSummary: string;
  }) => void;
  onApplySuggestedChange: (instruction: string) => Promise<string>;
  onGoToRoadmap: () => void;
}

const PERSONA_OPTIONS: {
  id: MentorPersona;
  label: string;
  tagline: string;
}[] = [
  {
    id: 'senior',
    label: 'Friendly Senior Mentor',
    tagline: 'Warm, relatable guidance like a helpful older college senior.',
  },
  {
    id: 'strict',
    label: 'Strict Teacher Mode',
    tagline: 'Direct, no-excuses coaching that drills fundamentals and pushes you to ship.',
  },
  {
    id: 'future',
    label: 'Future You (5 Years Ahead)',
    tagline: 'Encouraging perspective from your future self who already landed the role.',
  },
];

interface PersonaVoiceProfile {
  rate: number;
  pitch: number;
  preferredPatterns: RegExp[];
}

const PERSONA_VOICE_PROFILES: Record<MentorPersona, PersonaVoiceProfile> = {
  senior: {
    rate: 1.02,
    pitch: 1.08,
    preferredPatterns: [
      /google us english/i,
      /natural.*(aria|jenny|ava|emma|samantha)/i,
      /\b(samantha|aria|jenny|ava|karen|victoria|allison)\b/i,
      /natural/i,
    ],
  },
  strict: {
    rate: 0.92,
    pitch: 0.85,
    preferredPatterns: [
      /google uk english male/i,
      /natural.*(guy|christopher|ryan|davis|andrew|eric|brian|daniel)/i,
      /\b(daniel|alex|arthur|oliver|david|mark|aaron|fred|george|guy|christopher)\b/i,
      /\bmale\b/i,
    ],
  },
  future: {
    rate: 0.98,
    pitch: 0.95,
    preferredPatterns: [
      /google uk english female/i,
      /natural.*(sonia|libby|serena|andrew|ryan|clara|stephanie)/i,
      /\b(serena|martha|moira|tessa|fiona|kate|rishi|andrew|brian|sonia|libby)\b/i,
      /english.*(gb|au|ie|ca)/i,
    ],
  },
};

function selectVoiceForPersona(
  voices: SpeechSynthesisVoice[],
  targetPersona: MentorPersona
): SpeechSynthesisVoice | null {
  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  if (englishVoices.length === 0) return voices[0] ?? null;

  const profile = PERSONA_VOICE_PROFILES[targetPersona];
  for (const pattern of profile.preferredPatterns) {
    const match = englishVoices.find((v) => pattern.test(`${v.name} ${v.lang}`));
    if (match) return match;
  }

  // Fallback: pick distinct English voice indices per persona when multiple voices exist
  const offsetMap: Record<MentorPersona, number> = {
    senior: 0,
    strict: 1,
    future: 2,
  };
  return englishVoices[offsetMap[targetPersona] % englishVoices.length] ?? englishVoices[0];
}

function getPersonaLabel(persona?: MentorPersona): string {
  const found = PERSONA_OPTIONS.find((p) => p.id === persona);
  return found ? found.label : 'Friendly Senior Mentor';
}

function getProfileRolesLabel(profile: DiagnosticProfile | null): string {
  if (!profile) return '';
  if (Array.isArray(profile.targetRoles) && profile.targetRoles.length > 0) {
    return profile.targetRoles.join(', ');
  }
  return profile.targetRole ?? '';
}

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-*•>+]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/[*#~|_]/g, '')
    .replace(/\s*—\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderInlineBold(text: string, isUser = false) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className={isUser ? 'font-semibold text-white' : 'font-semibold text-slate-900'}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className={
            isUser
              ? 'px-1.5 py-0.5 rounded bg-blue-500/40 font-mono text-xs text-white'
              : 'px-1.5 py-0.5 rounded bg-slate-200/80 font-mono text-xs text-blue-700'
          }
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function renderFormattedMessage(text: string, isUser = false) {
  const paragraphs = text.split(/\n{2,}/);
  return (
    <div className="space-y-3">
      {paragraphs.map((block, idx) => {
        const lines = block.split('\n').filter((l) => l.trim().length > 0);
        const isList =
          lines.length > 1 && lines.every((l) => /^(\s*[-*•]|\s*\d+\.)\s+/.test(l));

        if (isList) {
          return (
            <ul
              key={idx}
              className={`space-y-1.5 pl-4 list-disc ${
                isUser ? 'marker:text-blue-200' : 'marker:text-slate-400'
              }`}
            >
              {lines.map((line, lineIdx) => {
                const cleaned = line.replace(/^(\s*[-*•]|\s*\d+\.)\s+/, '');
                return (
                  <li key={lineIdx} className="text-sm leading-relaxed">
                    {renderInlineBold(cleaned, isUser)}
                  </li>
                );
              })}
            </ul>
          );
        }

        return (
          <p key={idx} className="text-sm leading-relaxed whitespace-pre-wrap">
            {renderInlineBold(block, isUser)}
          </p>
        );
      })}
    </div>
  );
}

export function MentorSection({
  profile,
  analysis,
  completedIds,
  messages,
  setMessages,
  pendingPrompt,
  onClearPendingPrompt,
  onApplyRoadmapUpdate,
  onApplySuggestedChange,
  onGoToRoadmap,
}: MentorSectionProps) {
  const [persona, setPersona] = useState<MentorPersona>('senior');
  const [input, setInput] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSyncingRoadmap, setIsSyncingRoadmap] = useState(false);
  const [applyingSuggestionId, setApplyingSuggestionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Voice Input (Web Speech API SpeechRecognition)
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const capturedVoiceTranscriptRef = useRef<string>('');
  const latestPreviewTranscriptRef = useRef<string>('');
  const manualAbortRef = useRef<boolean>(false);

  // Voice Output (Web Speech API SpeechSynthesis)
  const [speakResponseEnabled, setSpeakResponseEnabled] = useState(true);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const speechSessionIdRef = useRef<number>(0);

  const speakResponseRef = useRef(speakResponseEnabled);
  speakResponseRef.current = speakResponseEnabled;
  const personaRef = useRef(persona);
  personaRef.current = persona;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const isSendingRef = useRef(isSending);
  isSendingRef.current = isSending;

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const speechRecognitionSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const w = window as WindowWithSpeech;
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }, []);

  const speechSynthesisSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'speechSynthesis' in window;
  }, []);

  // Preload browser SpeechSynthesis voices cleanly
  useEffect(() => {
    if (!speechSynthesisSupported) return;
    const loadVoices = () => {
      voicesRef.current = window.speechSynthesis.getVoices();
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [speechSynthesisSupported]);

  const stopSpeaking = useCallback(() => {
    speechSessionIdRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser speech cancel edge cases
      }
    }
    setSpeakingMessageId(null);
  }, []);

  const speakText = useCallback(
    (text: string, messageId: string, activePersona: MentorPersona) => {
      if (!speechSynthesisSupported) return;

      // Always cancel any active speech before queuing a new utterance
      const sessionId = ++speechSessionIdRef.current;
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }

      const cleaned = stripMarkdownForSpeech(text);
      if (!cleaned) {
        setSpeakingMessageId(null);
        return;
      }

      const voiceProfile = PERSONA_VOICE_PROFILES[activePersona] ?? PERSONA_VOICE_PROFILES.senior;
      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.lang = 'en-US';
      utterance.rate = voiceProfile.rate;
      utterance.pitch = voiceProfile.pitch;

      const availableVoices =
        voicesRef.current.length > 0
          ? voicesRef.current
          : window.speechSynthesis.getVoices();
      const chosenVoice = selectVoiceForPersona(availableVoices, activePersona);
      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang || 'en-US';
      }

      utterance.onstart = () => {
        if (speechSessionIdRef.current === sessionId) {
          setSpeakingMessageId(messageId);
        }
      };
      utterance.onend = () => {
        if (speechSessionIdRef.current === sessionId) {
          setSpeakingMessageId(null);
        }
      };
      utterance.onerror = () => {
        if (speechSessionIdRef.current === sessionId) {
          setSpeakingMessageId(null);
        }
      };

      setSpeakingMessageId(messageId);
      window.speechSynthesis.speak(utterance);
    },
    [speechSynthesisSupported]
  );

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore InvalidStateError if already stopped
    }
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  const sendMessage = useCallback(
    async (rawText: string, options?: { voiceMode?: boolean }) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSendingRef.current) return;

      const isVoiceTurn = Boolean(options?.voiceMode);
      const currentPersona = personaRef.current;

      stopSpeaking();
      setError(null);
      setVoiceError(null);

      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: trimmed,
        timestamp: Date.now(),
        isVoice: isVoiceTurn,
      };

      const assistantMessageId = `assistant-${Date.now() + 1}`;
      const placeholderAssistant: ChatMessage = {
        id: assistantMessageId,
        role: 'assistant',
        content: '',
        timestamp: Date.now() + 1,
        persona: currentPersona,
        isVoice: isVoiceTurn,
      };

      const nextHistory = [...messagesRef.current, userMessage];
      setMessages([...nextHistory, placeholderAssistant]);
      setInput('');
      setInterimTranscript('');
      setIsSending(true);

      let accumulatedText = '';

      try {
        const response = await apiFetch('/api/mentor/chat', {
          method: 'POST',
          body: JSON.stringify({
            messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
            profile,
            analysis,
            completedTaskIds: completedIds,
            persona: currentPersona,
            voiceMode: isVoiceTurn,
          }),
        });

        if (!response.ok) {
          const errPayload = await response.json().catch(() => ({}));
          throw new Error(errPayload.error || `Request failed (${response.status})`);
        }

        const reader = response.body?.getReader();
        if (!reader) {
          throw new Error('Unable to read streaming response from mentor.');
        }

        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const trimmedLine = line.trim();
            if (!trimmedLine.startsWith('data:')) continue;
            const dataStr = trimmedLine.slice(5).trim();
            if (!dataStr || dataStr === '[DONE]') continue;

            let parsed: {
              text?: string;
              error?: string;
              updatingRoadmap?: boolean;
              roadmapUpdate?: {
                changeSummary: string;
                roadmap: RoadmapWeek[];
                projects: PortfolioProject[];
              };
              roadmapSuggestion?: {
                summary: string;
                instruction: string;
              };
            };
            try {
              parsed = JSON.parse(dataStr) as typeof parsed;
            } catch {
              continue;
            }

            if (parsed.error) {
              throw new Error(parsed.error);
            }
            if (parsed.updatingRoadmap) {
              setIsSyncingRoadmap(true);
            }
            if (parsed.text) {
              accumulatedText += parsed.text;
              const snapshot = accumulatedText;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId ? { ...m, content: snapshot } : m
                )
              );
            }
            if (parsed.roadmapUpdate) {
              setIsSyncingRoadmap(false);
              onApplyRoadmapUpdate(parsed.roadmapUpdate);
              const summary = parsed.roadmapUpdate.changeSummary;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId
                    ? {
                        ...m,
                        suggestedRoadmapChange: undefined,
                        roadmapUpdated: {
                          summary,
                          updatedAt: Date.now(),
                        },
                      }
                    : m
                )
              );
            }
            if (parsed.roadmapSuggestion) {
              const suggestion = parsed.roadmapSuggestion;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId && !m.roadmapUpdated
                    ? {
                        ...m,
                        suggestedRoadmapChange: suggestion,
                      }
                    : m
                )
              );
            }
          }
        }

        if (!accumulatedText.trim()) {
          throw new Error('The AI Mentor returned an empty reply. Please try again.');
        }

        if (speakResponseRef.current || isVoiceTurn) {
          speakText(accumulatedText, assistantMessageId, currentPersona);
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to reach AI Career Mentor.';
        setError(message);
        setMessages((prev) => prev.filter((m) => m.id !== assistantMessageId));
      } finally {
        setIsSending(false);
        setIsSyncingRoadmap(false);
      }
    },
    [
      analysis,
      completedIds,
      onApplyRoadmapUpdate,
      profile,
      setMessages,
      speakText,
      stopSpeaking,
    ]
  );

  // Trigger incoming contextual prompt when navigated from Diagnosis or Roadmap
  useEffect(() => {
    if (pendingPrompt && !isSending) {
      const promptToSend = pendingPrompt;
      onClearPendingPrompt();
      void sendMessage(promptToSend, { voiceMode: false });
    }
  }, [pendingPrompt, isSending, onClearPendingPrompt, sendMessage]);

  const handleToggleMicrophone = () => {
    setVoiceError(null);

    if (!speechRecognitionSupported) {
      setVoiceError(
        'Voice input via Web Speech API is not supported in this browser. Try Chrome, Edge, or Safari.'
      );
      return;
    }

    if (isListening) {
      manualAbortRef.current = false;
      stopListening();
      return;
    }

    stopSpeaking();
    capturedVoiceTranscriptRef.current = '';
    latestPreviewTranscriptRef.current = '';
    manualAbortRef.current = false;

    try {
      const w = window as WindowWithSpeech;
      const RecognitionCtor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
      if (!RecognitionCtor) return;

      const recognition = new RecognitionCtor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        setIsListening(true);
        setInterimTranscript('');
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? '';
          if (result.isFinal) {
            finalChunk += text;
          } else {
            interimChunk += text;
          }
        }
        if (finalChunk.trim()) {
          capturedVoiceTranscriptRef.current = `${capturedVoiceTranscriptRef.current} ${finalChunk}`.trim();
        }
        const livePreview = `${capturedVoiceTranscriptRef.current} ${interimChunk}`.trim();
        latestPreviewTranscriptRef.current = livePreview;
        setInterimTranscript(livePreview);
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceError(
            'Microphone access was blocked. Allow microphone permission in your browser to talk.'
          );
          manualAbortRef.current = true;
        } else if (event.error === 'no-speech') {
          setVoiceError('Did not hear anything. Tap the microphone and speak your question.');
          manualAbortRef.current = true;
        } else if (event.error !== 'aborted') {
          setVoiceError(`Voice capture error: ${event.error}`);
          manualAbortRef.current = true;
        }
        setIsListening(false);
        setInterimTranscript('');
      };

      recognition.onend = () => {
        setIsListening(false);
        const spokenText = (
          capturedVoiceTranscriptRef.current || latestPreviewTranscriptRef.current
        ).trim();
        setInterimTranscript('');
        capturedVoiceTranscriptRef.current = '';
        latestPreviewTranscriptRef.current = '';

        if (!manualAbortRef.current && spokenText) {
          // Automatically send voice turn for fast 2-4 sentence spoken reply
          void sendMessage(spokenText, { voiceMode: true });
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setVoiceError('Could not start microphone capture. Please check browser permissions.');
      setIsListening(false);
    }
  };

  const handleToggleSpeakResponse = () => {
    const next = !speakResponseEnabled;
    setSpeakResponseEnabled(next);
    if (!next) {
      stopSpeaking();
    }
  };

  const handleClearChat = () => {
    stopSpeaking();
    setMessages([]);
    setError(null);
  };

  const handleApplyMessageSuggestion = async (
    messageId: string,
    instruction: string
  ) => {
    if (applyingSuggestionId) return;
    setError(null);
    setApplyingSuggestionId(messageId);
    try {
      const summary = await onApplySuggestedChange(instruction);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                suggestedRoadmapChange: undefined,
                roadmapUpdated: {
                  summary,
                  updatedAt: Date.now(),
                },
              }
            : m
        )
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not apply suggested changes to roadmap.'
      );
    } finally {
      setApplyingSuggestionId(null);
    }
  };

  const rolesLabel = getProfileRolesLabel(profile);
  const activePersonaMeta =
    PERSONA_OPTIONS.find((p) => p.id === persona) ?? PERSONA_OPTIONS[0];

  const quickPrompts = useMemo(() => {
    if (profile && analysis) {
      return [
        'I already know the basics in Week 1 — what should I focus on instead?',
        'Update my roadmap to make Week 1–2 more beginner-friendly.',
        `Quiz me on ${analysis.skills.missing[0]?.name ?? 'my biggest missing skill'}.`,
        `Give me a quick 2-hour game plan for my first session this week.`,
      ];
    }
    return [
      'How do I finally break out of tutorial hell this week?',
      'What projects actually impress recruiters for a college internship?',
      'How should I split my time between building projects and LeetCode?',
      'Help me pick between Software Engineering and AI / ML.',
    ];
  }, [profile, analysis]);

  const composerDisplayValue = isListening
    ? interimTranscript || input
    : input;

  return (
    <div className="flex flex-col h-[calc(100vh-120px)] min-h-[600px] max-h-[880px] space-y-4">
      {/* Header + Voice Controls */}
      <div className="flex flex-col gap-3.5 border-b border-slate-200 pb-4 shrink-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
              <span className="text-blue-600">04. Voice-Enabled AI Career Mentor</span>
              {rolesLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-md">{rolesLabel}</span>
                </>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
              Ask Questions by Voice or Text
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {speakingMessageId && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="px-3.5 py-2 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700 hover:bg-red-100 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop Speaking
              </button>
            )}

            <button
              type="button"
              role="switch"
              aria-checked={speakResponseEnabled}
              disabled={!speechSynthesisSupported}
              onClick={handleToggleSpeakResponse}
              className={`px-3.5 py-2 rounded-lg border text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                speakResponseEnabled
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {speakResponseEnabled ? (
                <Volume2 className="w-4 h-4 text-blue-600" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400" />
              )}
              <span>Speak Response: {speakResponseEnabled ? 'On' : 'Off'}</span>
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                className="px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                title="Clear conversation"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Persona Mode Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
          <div
            role="tablist"
            aria-label="Career Mentor Persona Mode"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg self-start"
          >
            {PERSONA_OPTIONS.map((option) => {
              const active = persona === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    stopSpeaking();
                    setPersona(option.id);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <p className="text-xs text-slate-500">{activePersonaMeta.tagline}</p>
        </div>
      </div>

      {/* Chat Thread Surface */}
      <div className="flex-1 min-h-0 border border-slate-200 bg-white rounded-xl flex flex-col overflow-hidden shadow-xs">
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col justify-center max-w-2xl mx-auto py-6 space-y-6">
              <div className="space-y-2">
                <h2 className="text-lg font-semibold text-slate-900">
                  {activePersonaMeta.label} is ready
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Tap the <span className="text-slate-900 font-medium">microphone button</span> to
                  speak your question — I will transcribe it, reply in 2–4 crisp spoken sentences,
                  and read it out loud automatically. Or type below anytime.
                </p>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-mono text-slate-500">Quick Starters</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt, { voiceMode: false })}
                      className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 hover:border-blue-400 hover:bg-blue-50/50 text-left text-xs sm:text-sm text-slate-700 hover:text-slate-900 transition-colors leading-relaxed"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isThisSpeaking = speakingMessageId === msg.id;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] sm:max-w-[78%] rounded-xl px-4 py-3.5 ${
                      isUser
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-50 border border-slate-200 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 mb-1.5 text-[11px] font-mono">
                      <span className={isUser ? 'text-blue-100' : 'text-slate-500'}>
                        {isUser
                          ? msg.isVoice
                            ? 'You · Voice'
                            : 'You'
                          : getPersonaLabel(msg.persona)}
                      </span>
                      {!isUser && msg.content && speechSynthesisSupported && (
                        <button
                          type="button"
                          onClick={() =>
                            isThisSpeaking
                              ? stopSpeaking()
                              : speakText(msg.content, msg.id, msg.persona ?? persona)
                          }
                          className="inline-flex items-center gap-1 text-slate-500 hover:text-blue-600 transition-colors"
                          aria-label={
                            isThisSpeaking ? 'Stop speaking message' : 'Read message aloud'
                          }
                        >
                          {isThisSpeaking ? (
                            <>
                              <Square className="w-3 h-3 fill-current text-red-600" />
                              <span className="text-red-600">Stop Speaking</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>Listen</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {msg.content ? (
                      renderFormattedMessage(msg.content, isUser)
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                        {isSyncingRoadmap
                          ? 'Updating your Roadmap & Projects tab...'
                          : 'Replying...'}
                      </div>
                    )}
                  </div>

                  {/* Optional Apply Suggested Changes to Roadmap button */}
                  {!isUser &&
                    analysis &&
                    msg.suggestedRoadmapChange &&
                    !msg.roadmapUpdated && (
                      <div className="mt-2 max-w-[88%] sm:max-w-[78%] px-3.5 py-2.5 rounded-lg border border-blue-200 bg-blue-50 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-xs font-semibold text-blue-800 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            Suggested Plan Tweak (Roadmap unchanged)
                          </div>
                          <p className="text-xs text-slate-700 leading-snug">
                            {msg.suggestedRoadmapChange.summary}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(applyingSuggestionId)}
                          onClick={() =>
                            void handleApplyMessageSuggestion(
                              msg.id,
                              msg.suggestedRoadmapChange!.instruction
                            )
                          }
                          className="px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                        >
                          {applyingSuggestionId === msg.id ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Applying...
                            </>
                          ) : (
                            'Apply Suggested Changes to Roadmap'
                          )}
                        </button>
                      </div>
                    )}

                  {/* Visual Confirmation Badge when Roadmap was explicitly updated */}
                  {!isUser && msg.roadmapUpdated && (
                    <div className="mt-2 max-w-[88%] sm:max-w-[78%] px-3.5 py-2.5 rounded-lg border border-emerald-200 bg-emerald-50 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-semibold text-emerald-800">
                          Roadmap Section Updated
                        </div>
                        <p className="text-xs text-emerald-700 leading-snug">
                          {msg.roadmapUpdated.summary}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onGoToRoadmap}
                        className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-xs font-medium text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                      >
                        View Updated Roadmap
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Inline Error or Active Voice Capture Banner */}
        {(error || voiceError || isListening) && (
          <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50 text-xs flex items-center justify-between gap-3">
            {isListening ? (
              <div className="flex items-center gap-2.5 text-blue-700 font-medium">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" />
                <span>
                  Listening — speak your question now; it will send automatically when you pause.
                </span>
              </div>
            ) : (
              <div className="text-red-600">{error ?? voiceError}</div>
            )}
          </div>
        )}

        {/* Composer Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input, { voiceMode: false });
          }}
          className="p-3.5 sm:p-4 border-t border-slate-200 bg-slate-50 flex items-end gap-2.5"
        >
          <button
            type="button"
            onClick={handleToggleMicrophone}
            aria-label={isListening ? 'Stop voice input' : 'Speak to Career Mentor'}
            title={
              speechRecognitionSupported
                ? isListening
                  ? 'Stop listening and send'
                  : 'Click to speak your question'
                : 'Speech recognition unavailable in this browser'
            }
            className={`h-11 px-3.5 rounded-lg border flex items-center justify-center gap-2 shrink-0 transition-colors text-xs font-medium ${
              isListening
                ? 'bg-red-50 border-red-300 text-red-700 hover:bg-red-100'
                : 'bg-white border-slate-300 text-slate-700 hover:text-slate-900 hover:border-blue-500'
            }`}
          >
            {isListening ? (
              <>
                <MicOff className="w-4 h-4" />
                <span className="hidden sm:inline">Stop</span>
              </>
            ) : (
              <>
                <Mic className="w-4 h-4 text-blue-600" />
                <span className="hidden sm:inline">Talk</span>
              </>
            )}
          </button>

          <textarea
            rows={1}
            value={composerDisplayValue}
            onChange={(e) => {
              if (!isListening) {
                setInput(e.target.value);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input, { voiceMode: false });
              }
            }}
            placeholder={
              isListening
                ? 'Listening... speak naturally'
                : `Ask ${activePersonaMeta.label}...`
            }
            className="flex-1 min-h-[44px] max-h-32 px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-600 resize-none leading-relaxed"
          />

          <button
            type="submit"
            disabled={isSending || isListening || !input.trim()}
            aria-label="Send message"
            className="h-11 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:pointer-events-none text-sm font-medium text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}
