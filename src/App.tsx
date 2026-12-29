import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookOpen,
  Check,
  Copy,
  Eye,
  EyeOff,
  Heart,
  HelpCircle,
  History,
  KeyRound,
  Loader2,
  Mic,
  Moon,
  MoreHorizontal,
  Paperclip,
  Phone,
  Plus,
  QrCode,
  RotateCw,
  Send,
  Settings,
  ShieldCheck,
  Square,
  Sun,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  AppMode,
  AppNotice,
  AppSettings,
  AudioTranslationResult,
  EnglishAccent,
  EnglishLocale,
  GeminiModelId,
  LocaleCode,
  PipelineStatus,
  SpeakerSide,
  TranscriptTurn,
  TranslationAdapterId,
  VoiceGender,
  VoiceGenderPreference,
} from './types';
import {
  ENGLISH_ACCENT_OPTIONS,
  resolveEnglishLocale,
} from './data/accents';
import { FAMILY_CATEGORIES, FAMILY_PHRASEBOOK } from './data/phrasebooks';
import { AudioPipelineService } from './services/audioPipelineService';
import { LiveMicRecorder } from './services/liveMicRecorder';
import { ChunkerFlushPayload, ChunkerService } from './services/chunkerService';
import { storageService } from './services/storageService';
import {
  MISSING_KEY_MESSAGE,
  TranslationError,
  translationService,
} from './services/translationService';
import { resolveEffectiveGender, ttsService } from './services/ttsService';
import { CustomDropdown, DropdownOption } from './components/CustomDropdown';
import { FamilyBackdrop } from './components/FamilyBackdrop';
import {
  DEFAULT_ROOM_SEATS,
  RoomSeat,
  RoomSeatId,
  inferSpeakerProfileFromIntro,
} from './components/LivingRoomMode';
import { PhoneCallView, PhoneDirection } from './components/PhoneCallView';
import { AuthScreen } from './components/AuthScreen';
import { ADMIN_DEVICE_FLAG_KEY, AdminConsole } from './components/AdminConsole';
import { AccountSecurityPanel } from './components/AccountSecurityPanel';
import {
  BeforeInstallPromptEventLike,
  InstallShareModal,
} from './components/InstallShareModal';
import {
  OnboardingGuideModal,
  markOnboardingGuideSeen,
  shouldShowOnboardingGuide,
} from './components/OnboardingGuideModal';
import { ReportIssueModal } from './components/ReportIssueModal';
import { APP_VERSION } from './services/issueReportService';
import {
  AccessCodeGate,
  getActiveAccessCode,
  getAdminAccessCode,
  getEnvAccessCode,
  isAccessCodeUnlocked,
  setAdminAccessCode,
} from './components/AccessCodeGate';
import { AuthUser, MASTER_ADMIN_USERNAME, authService } from './services/authService';
import { analyticsService } from './services/analyticsService';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { UiLanguage, useLanguage } from './contexts/LanguageContext';

const LEGACY_SIMPLE_SESSION_ID = 'vozbridge-en-mx-history';
const USER_HISTORY_PREFIX = 'vbridge_family_history_';
const LEGACY_PURGED_FLAG = 'vbridge_family_legacy_purged_v1';
const DEVANAGARI_RE = /[\u0900-\u097F]/;

type FamilySubMode = 'chat' | 'phone';

function resolveFamilySubMode(mode: AppMode): FamilySubMode {
  return mode === 'phone_call' ? 'phone' : 'chat';
}

function purgeLegacyGlobalHistoryOnce(): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.localStorage.getItem(LEGACY_PURGED_FLAG) === '1') return;
    storageService.deleteSession(LEGACY_SIMPLE_SESSION_ID);
    const remaining = storageService.getSessions().filter((s) => s.corridor !== 'mexico');
    storageService.saveSessions(remaining);
    window.localStorage.setItem(LEGACY_PURGED_FLAG, '1');
  } catch {
    // ignore storage errors
  }
}

function loadUserHistory(user: AuthUser | null): TranscriptTurn[] {
  purgeLegacyGlobalHistoryOnce();
  // Guest history is strictly in-memory for the active session only (never persisted)
  if (!user || user.role === 'guest') return [];
  try {
    const raw = window.localStorage.getItem(`${USER_HISTORY_PREFIX}${user.id}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as TranscriptTurn[]).slice(0, 50) : [];
  } catch {
    return [];
  }
}

const MODEL_OPTIONS: DropdownOption<GeminiModelId>[] = [
  {
    value: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    badge: 'Fastest',
    description: 'Low-latency real-time translation with accent awareness.',
  },
  {
    value: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    badge: 'Balanced',
    description: 'Higher nuance for family idioms and Chhattisgarhi phrasing.',
  },
];

function checkIsAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  return (
    hash === '#admin' ||
    hash.startsWith('#admin/') ||
    params.get('portal') === 'admin' ||
    params.get('admin') === '1'
  );
}

function getResetTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const token = new URLSearchParams(window.location.search).get('resetToken');
  return token && token.trim().length > 0 ? token.trim() : null;
}

export function App(): React.ReactElement {
  const { lang: uiLang, setLang: setUiLang, t } = useLanguage();
  // Authentication & Hidden Admin Route Guard
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() =>
    authService.getCurrentUser()
  );
  const [welcomeGuideOpen, setWelcomeGuideOpen] = useState<boolean>(() =>
    shouldShowOnboardingGuide(authService.getCurrentUser())
  );
  const handleCloseWelcomeGuide = () => {
    setWelcomeGuideOpen(false);
    markOnboardingGuideSeen(currentUser);
  };
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(checkIsAdminRoute);
  const [resetTokenParam, setResetTokenParam] = useState<string | null>(getResetTokenFromUrl);
  const [supabaseRecoveryActive, setSupabaseRecoveryActive] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.hash.includes('type=recovery');
  });
  const handleResetTokenComplete = () => {
    setResetTokenParam(null);
    setSupabaseRecoveryActive(false);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('resetToken');
      url.searchParams.delete('code');
      const cleanHash = url.hash.includes('type=recovery') ? '' : url.hash;
      window.history.replaceState(null, '', url.pathname + url.search + cleanHash);
    }
  };

  // Sync Supabase Auth session & PASSWORD_RECOVERY link handler
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;
    void authService.restoreSupabaseSession().then((restored) => {
      if (active && restored) {
        setCurrentUser((prev) => prev ?? restored);
      }
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setSupabaseRecoveryActive(true);
      } else if (event === 'SIGNED_IN' && session?.user) {
        const { user } = authService.syncSupabaseUserToLocal(
          session.user,
          session.access_token,
          true
        );
        setCurrentUser(user);
        setWelcomeGuideOpen(shouldShowOnboardingGuide(user));
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Ensure 1:1 history is always strictly scoped to the active user.id (and empty for guests)
  useEffect(() => {
    setTurns(loadUserHistory(currentUser));
  }, [currentUser?.id]);
  const [isMasterAdmin, setIsMasterAdmin] = useState<boolean>(
    () => authService.getAdminSession()?.username === MASTER_ADMIN_USERNAME
  );
  const [adminDeviceEnrolled, setAdminDeviceEnrolled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(ADMIN_DEVICE_FLAG_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const logoTapTimestampsRef = useRef<number[]>([]);
  const [accessUnlocked, setAccessUnlocked] = useState<boolean>(isAccessCodeUnlocked);
  const [adminAccessDraft, setAdminAccessDraft] = useState<string>(getAdminAccessCode);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEventLike | null>(null);
  const [isStandalonePwa, setIsStandalonePwa] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const nav = window.navigator as Navigator & { standalone?: boolean };
    return (
      Boolean(nav.standalone) ||
      window.matchMedia?.('(display-mode: standalone)').matches === true
    );
  });

  // Persistent user preferences & data
  const [settings, setSettings] = useState<AppSettings>(() => storageService.getSettings());
  const [turns, setTurns] = useState<TranscriptTurn[]>(() =>
    loadUserHistory(authService.getCurrentUser())
  );
  // Strictly isolate active output & phone call feed per Family mode (1:1 Chat | Phone)
  const [activeOutputBySubMode, setActiveOutputBySubMode] = useState<
    Record<FamilySubMode, TranscriptTurn | null>
  >({ chat: null, phone: null });
  const [phoneTurns, setPhoneTurns] = useState<TranscriptTurn[]>([]);
  const [glossary] = useState(() => storageService.getGlossary());

  // Mode State (Calm 3-mode Family shell: 1:1 Chat | Room | Phone — defaults to 1:1 Chat)
  const [appMode, setAppMode] = useState<AppMode>('face_to_face');
  const chatAudioInputRef = useRef<HTMLInputElement>(null);

  // Optional Family Speaker Profiles (Non-blocking hints; unrecognized speakers default to "Guest")
  const [customRoomSpeakers, setCustomRoomSpeakers] = useState<RoomSeat[]>([]);
  const [activeRoomSeatId, setActiveRoomSeatId] = useState<RoomSeatId>('grandma');
  // Strictly ephemeral, opt-in local voice hints (in-memory only — NEVER persisted across sessions)
  const [roomVoiceHintsEnabled, setRoomVoiceHintsEnabled] = useState<boolean>(false);
  const [roomVoiceHints, setRoomVoiceHints] = useState<Partial<Record<RoomSeatId, number>>>({});
  // 1-Line Speech Capture for "+ Add by voice" (zero-enrollment, full MediaStreamTrack cleanup)
  const [addingSpeakerStage, setAddingSpeakerStage] = useState<'idle' | 'listening' | 'processing'>(
    'idle'
  );
  const [addSpeakerStatusMsg, setAddSpeakerStatusMsg] = useState<string | null>(null);
  const addSpeakerRecorderRef = useRef<LiveMicRecorder | null>(null);
  const [modeOverflowOpen, setModeOverflowOpen] = useState(false);
  const [settingsAddDraft, setSettingsAddDraft] = useState('');

  const roomSeats: RoomSeat[] = useMemo(
    () => [...DEFAULT_ROOM_SEATS[uiLang], ...customRoomSpeakers],
    [uiLang, customRoomSpeakers]
  );

  // Phone Call Mode & WhatsApp Voice Note State
  const [phoneDirection, setPhoneDirection] = useState<PhoneDirection>('auto');
  const [autoTranslateCaller, setAutoTranslateCaller] = useState(true);
  const [audioResult, setAudioResult] = useState<AudioTranslationResult | null>(null);
  const [audioBusy, setAudioBusy] = useState(false);
  const [audioError, setAudioError] = useState<{
    kind: 'missing_key' | 'offline' | 'api_error';
    message: string;
  } | null>(null);

  // Live Interpreter State
  const [status, setStatus] = useState<PipelineStatus>('idle');
  const [oneToOneDirection, setOneToOneDirection] = useState<'auto' | 'en_to_hi' | 'hi_to_en'>(
    'auto'
  );
  const [pipelineStage, setPipelineStage] = useState<
    'ready' | 'listening' | 'uploading' | 'translating'
  >('ready');
  const [streamingText, setStreamingText] = useState('');
  const [liveMicLevel, setLiveMicLevel] = useState(0);
  const liveMicRecorderRef = useRef<LiveMicRecorder | null>(null);
  const liveAudioBackendAvailableRef = useRef(true);
  const turnRequestSeqRef = useRef(0);
  const finalizingAudioRef = useRef(false);
  const [activeSpeaker, setActiveSpeaker] = useState<SpeakerSide | null>(null);
  const [bufferSpeaker, setBufferSpeaker] = useState<SpeakerSide | null>(null);
  const [committedBuffer, setCommittedBuffer] = useState('');
  const [interimText, setInterimText] = useState('');
  const [detectedGender, setDetectedGender] = useState<VoiceGender>('unknown');
  const [detectedMedianHz, setDetectedMedianHz] = useState<number | null>(null);
  const [notice, setNotice] = useState<AppNotice | null>(null);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Bottom Dock & Slide-Up Sheets
  const [typedInput, setTypedInput] = useState('');
  const [isTranslating, setIsTranslating] = useState(false);
  const [openSheet, setOpenSheet] = useState<'none' | 'phrases' | 'history'>('none');
  const [phraseCategory, setPhraseCategory] = useState<string>('All');

  // Compact Settings Modal & Report Issue Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reportIssueOpen, setReportIssueOpen] = useState(false);
  const [reportToast, setReportToast] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [keyTestMsg, setKeyTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Telemetry & PWA Updates
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => ttsService.getVoices());
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [lastAdapter, setLastAdapter] = useState<TranslationAdapterId | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(() => ttsService.isUnlocked());
  const [swUpdateAvailable, setSwUpdateAvailable] = useState(false);
  const [retryPayload, setRetryPayload] = useState<{
    text: string;
    speakerOverride?: SpeakerSide | null;
    autoDetect?: boolean;
    detectedVoiceGender?: VoiceGender;
    skipAutoSpeak?: boolean;
  } | null>(null);
  const [retryAudioPayload, setRetryAudioPayload] = useState<{
    blob: Blob;
    direction: 'auto' | 'en_to_hi' | 'hi_to_en';
    englishLocale: EnglishLocale;
    roomCapture?: {
      overlapDetected: boolean;
      dominantVoice: boolean;
      medianCentroidHz: number | null;
    };
  } | null>(null);

  const resolvedEnglishLocale: EnglishLocale = useMemo(
    () => resolveEnglishLocale(settings.englishAccent),
    [settings.englishAccent]
  );

  const accentDropdownOptions: DropdownOption<EnglishAccent>[] = useMemo(
    () =>
      ENGLISH_ACCENT_OPTIONS.map((opt) => ({
        value: opt.value,
        label: opt.value === 'auto' ? `Auto (${resolvedEnglishLocale})` : `${opt.label} (${opt.badge})`,
        badge: opt.badge,
        description: opt.description,
      })),
    [resolvedEnglishLocale]
  );

  // Latest ref so async STT/Chunker callbacks never use stale closures
  const stateRef = useRef({
    uiLang,
    activeSpeaker,
    settings,
    glossary,
    resolvedEnglishLocale,
    appMode,
    activeRoomSeatId,
    roomSeats,
    roomVoiceHintsEnabled,
    roomVoiceHints,
    autoTranslateCaller,
    phoneDirection,
    currentUser,
    isMasterAdmin,
  });
  stateRef.current = {
    uiLang,
    activeSpeaker,
    settings,
    glossary,
    resolvedEnglishLocale,
    appMode,
    activeRoomSeatId,
    roomSeats,
    roomVoiceHintsEnabled,
    roomVoiceHints,
    autoTranslateCaller,
    phoneDirection,
    currentUser,
    isMasterAdmin,
  };

  const callerPauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioPipelineRef = useRef<AudioPipelineService | null>(null);
  const chunkerRef = useRef<ChunkerService | null>(null);
  const committedBufferRef = useRef('');
  const interimTextRef = useRef('');
  const bufferSpeakerRef = useRef<SpeakerSide | null>(null);
  const detectedGenderRef = useRef<VoiceGender>('unknown');

  const appendCommittedSegment = useCallback((segment: string) => {
    const cleaned = segment.replace(/\s+/g, ' ').trim();
    if (!cleaned) return;
    const prev = committedBufferRef.current;
    if (prev && (prev === cleaned || prev.endsWith(` ${cleaned}`))) {
      return;
    }
    const next = prev ? `${prev} ${cleaned}` : cleaned;
    committedBufferRef.current = next;
    setCommittedBuffer(next);
  }, []);

  const commitPendingInterim = useCallback(() => {
    const pending = interimTextRef.current.trim();
    if (pending) {
      interimTextRef.current = '';
      setInterimText('');
      appendCommittedSegment(pending);
    }
  }, [appendCommittedSegment]);

  const clearSpeechBuffer = useCallback(() => {
    if (callerPauseTimerRef.current) {
      clearTimeout(callerPauseTimerRef.current);
      callerPauseTimerRef.current = null;
    }
    committedBufferRef.current = '';
    interimTextRef.current = '';
    bufferSpeakerRef.current = null;
    detectedGenderRef.current = 'unknown';
    setCommittedBuffer('');
    setInterimText('');
    setBufferSpeaker(null);
    setDetectedGender('unknown');
    setDetectedMedianHz(null);
    chunkerRef.current?.reset(false);
  }, []);

  // Sync theme & reduced motion on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'light') {
      root.classList.add('light');
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
      root.classList.remove('light');
    }
    if (settings.reducedMotion) {
      root.classList.add('reduce-motion');
    } else {
      root.classList.remove('reduce-motion');
    }
  }, [settings.theme, settings.reducedMotion]);

  // Listen for #admin hash & browser Back/Forward navigation
  useEffect(() => {
    const syncRoute = () => {
      setIsAdminRoute(checkIsAdminRoute());
      setCurrentUser(authService.getCurrentUser());
      setIsMasterAdmin(authService.getAdminSession()?.username === MASTER_ADMIN_USERNAME);
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  // Refresh admin role whenever Settings modal opens
  useEffect(() => {
    if (settingsOpen) {
      setIsMasterAdmin(authService.getAdminSession()?.username === MASTER_ADMIN_USERNAME);
    }
  }, [settingsOpen]);

  // Network listeners + SW update notification + Escape key modal closing
  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onSwUpdate = () => setSwUpdateAvailable(true);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
        setInstallModalOpen(false);
        setReportIssueOpen(false);
        setOpenSheet('none');
      }
    };
    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEventLike);
    };
    const onAppInstalled = () => {
      setDeferredInstallPrompt(null);
      setIsStandalonePwa(true);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('vozbridge-sw-updated', onSwUpdate);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('vozbridge-sw-updated', onSwUpdate);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const persistHistory = useCallback((nextTurns: TranscriptTurn[], userOverride?: AuthUser | null) => {
    const targetUser = userOverride !== undefined ? userOverride : stateRef.current.currentUser;
    // Guest history stays strictly in-memory for the active session (never written to localStorage)
    if (!targetUser || targetUser.role === 'guest') return;
    try {
      window.localStorage.setItem(
        `${USER_HISTORY_PREFIX}${targetUser.id}`,
        JSON.stringify(nextTurns.slice(0, 50))
      );
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const speakText = useCallback(
    (
      text: string,
      locale: LocaleCode,
      interrupt = false,
      detectedOverride?: VoiceGender,
      rateOverride?: number
    ) => {
      const cur = stateRef.current;
      const targetLocale: LocaleCode = locale === 'hi-IN' ? 'hi-IN' : cur.resolvedEnglishLocale;
      const effectiveGender = resolveEffectiveGender(
        cur.settings.voiceGenderPreference,
        detectedOverride ?? detectedGenderRef.current
      );
      const selection = ttsService.enqueue({
        text,
        locale: targetLocale,
        rate: rateOverride ?? cur.settings.ttsRate,
        preferredVoiceName: cur.settings.preferredVoices[targetLocale],
        desiredGender: effectiveGender,
        interrupt,
      });
      setAudioUnlocked(true);
      return selection;
    },
    []
  );

  const executeTranslation = useCallback(
    async (
      rawText: string,
      options: {
        rollingContext?: ChunkerFlushPayload['rollingContext'];
        confidence?: number;
        speakerOverride?: SpeakerSide | null;
        autoDetect?: boolean;
        detectedVoiceGender?: VoiceGender;
        skipAutoSpeak?: boolean;
      } = {}
    ) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      const cur = stateRef.current;
      const reqSeq = ++turnRequestSeqRef.current;
      const chosenSpeaker = options.speakerOverride ?? cur.activeSpeaker;
      const autoDetect = options.autoDetect ?? chosenSpeaker === null;

      const sourceLocale: LocaleCode =
        chosenSpeaker === 'local' ? 'hi-IN' : cur.resolvedEnglishLocale;
      const targetLocale: LocaleCode =
        chosenSpeaker === 'local' ? cur.resolvedEnglishLocale : 'hi-IN';

      setIsTranslating(true);
      setStreamingText('');
      setPipelineStage('translating');
      setStatus('translating');

      try {
        const rollingContext =
          options.rollingContext ?? chunkerRef.current?.getRollingContext() ?? [];

        const result = await translationService.translate(
          {
            text: cleaned,
            corridor: 'family',
            sourceLocale,
            targetLocale,
            rollingContext,
            glossaryTerms: cur.glossary,
            mexicoTone: 'casual',
            familyDialect: 'hindi_chhattisgarhi',
            familyRole: 'grandma',
            autoDetectDirection: autoDetect,
            englishAccent: cur.settings.englishAccent,
            resolvedEnglishLocale: cur.resolvedEnglishLocale,
          },
          {
            apiKey: cur.isMasterAdmin ? cur.settings.geminiApiKey : '',
            model: cur.settings.geminiModel,
            onPartialText:
              cur.appMode === 'face_to_face'
                ? (partial) => {
                    if (reqSeq === turnRequestSeqRef.current) {
                      setStreamingText(partial);
                    }
                  }
                : undefined,
          }
        );

        // Drop stale response if a newer turn has already started
        if (reqSeq !== turnRequestSeqRef.current) {
          return;
        }

        const derivedGenderPref: VoiceGenderPreference = cur.settings.voiceGenderPreference;
        const derivedTtsRate =
          result.resolvedTargetLocale === 'hi-IN' && Math.abs(cur.settings.ttsRate - 1.0) < 0.01
            ? 0.92
            : cur.settings.ttsRate;

        const spokenGenderInput = options.detectedVoiceGender ?? detectedGenderRef.current;
        const effectiveGender = resolveEffectiveGender(derivedGenderPref, spokenGenderInput);
        const voiceSelection = ttsService.selectVoice(
          result.resolvedTargetLocale,
          cur.settings.preferredVoices[result.resolvedTargetLocale],
          effectiveGender
        );

        const defaultGuestLabel = cur.uiLang === 'hi' ? 'मेहमान' : 'Guest';

        const turn: TranscriptTurn = {
          id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          corridor: 'family',
          speaker: result.speaker,
          sourceLocale: result.detectedSourceLocale,
          targetLocale: result.resolvedTargetLocale,
          sourceText: cleaned,
          translatedText: result.translatedText,
          adapter: result.adapter,
          latencyMs: result.latencyMs,
          dialect: 'hindi_chhattisgarhi',
          culturalNote: result.culturalNote,
          confidence: options.confidence,
          detectedVoiceGender: spokenGenderInput,
          spokenVoiceGender: voiceSelection.matchedGender,
          spokenVoiceName: voiceSelection.voice?.name,
          spokenRate: derivedTtsRate,
          groupSpeaker: cur.appMode === 'face_to_face' ? 'guest' : undefined,
          speakerLabel: cur.appMode === 'face_to_face' ? defaultGuestLabel : undefined,
        };

        chunkerRef.current?.recordContextTurn({
          speaker: turn.speaker,
          source: turn.sourceText,
          translated: turn.translatedText,
        });

        setLastLatencyMs(result.latencyMs);
        setLastAdapter(result.adapter);

        const targetSubMode = resolveFamilySubMode(cur.appMode);

        const isDuplicatePhoneCapture = (prev: TranscriptTurn[]) => {
          if (cur.appMode !== 'phone_call' || prev.length === 0) return false;
          const latest = prev[0];
          const normalizeShort = (s: string) =>
            s
              .toLowerCase()
              .replace(/[^\p{L}\p{N}\s]/gu, '')
              .replace(/\s+/g, ' ')
              .trim();
          return (
            latest.speaker === turn.speaker &&
            turn.timestamp - latest.timestamp < 12000 &&
            turn.sourceText.length <= 45 &&
            normalizeShort(latest.sourceText) === normalizeShort(turn.sourceText)
          );
        };

        setTurns((prev) => {
          if (isDuplicatePhoneCapture(prev)) return prev;
          const next = [turn, ...prev].slice(0, 50);
          persistHistory(next);
          return next;
        });

        if (cur.appMode === 'phone_call') {
          setPhoneTurns((prev) => {
            if (isDuplicatePhoneCapture(prev)) return prev;
            return [turn, ...prev].slice(0, 50);
          });
          setActiveOutputBySubMode((prev) => ({ ...prev, phone: turn }));
        } else {
          setActiveOutputBySubMode((prev) => ({ ...prev, chat: turn }));
        }

        if (cur.currentUser) {
          authService.recordTranslationActivity(cur.currentUser.id);
        }
        void analyticsService.logEvent({
          event_type: 'translate_1to1',
          mode: targetSubMode,
          user: cur.currentUser,
        });

        setRetryPayload(null);
        setNotice((prev) =>
          prev &&
          (prev.kind === 'api_error' ||
            prev.kind === 'missing_key' ||
            prev.kind === 'api_fallback' ||
            prev.kind === 'offline')
            ? null
            : prev
        );

        // Smart Phone Call Mode audio: Hindi/CG detected -> silent English captions;
        // English detected -> speak warm Hindi into call with Echo Guard!
        const shouldSpeak =
          cur.appMode === 'phone_call'
            ? result.resolvedTargetLocale === 'hi-IN' && !options.skipAutoSpeak
            : cur.settings.autoSpeak && !options.skipAutoSpeak;

        if (shouldSpeak) {
          if (audioPipelineRef.current?.isRunning()) {
            audioPipelineRef.current.notifyTtsStart();
          }
          speakText(
            result.translatedText,
            result.resolvedTargetLocale,
            false,
            effectiveGender,
            derivedTtsRate
          );
        } else {
          setStatus(audioPipelineRef.current?.isRunning() ? 'listening' : 'idle');
        }
      } catch (err) {
        if (reqSeq !== turnRequestSeqRef.current) return;
        setRetryPayload({
          text: cleaned,
          speakerOverride: options.speakerOverride,
          autoDetect: options.autoDetect,
          detectedVoiceGender: options.detectedVoiceGender,
          skipAutoSpeak: options.skipAutoSpeak,
        });
        void analyticsService.logEvent({
          event_type: 'translate_error',
          mode: resolveFamilySubMode(cur.appMode),
          user: cur.currentUser,
        });
        if (err instanceof TranslationError) {
          if (err.code === 'missing_key') {
            setNotice({
              kind: 'missing_key',
              title: 'Gemini API key needed',
              message: err.message || MISSING_KEY_MESSAGE,
            });
          } else if (err.code === 'offline') {
            setNotice({
              kind: 'offline',
              title: 'You are offline',
              message: err.message,
              hint: 'Reconnect to translate, or tap Family Phrases.',
            });
          } else {
            setNotice({
              kind: 'api_error',
              title: 'Gemini API error',
              message: err.message,
            });
          }
        } else {
          setNotice({
            kind: 'api_error',
            title: 'Translation error',
            message: err instanceof Error ? err.message : 'Translation failed.',
          });
        }
        setStatus(audioPipelineRef.current?.isRunning() ? 'listening' : 'idle');
      } finally {
        if (reqSeq === turnRequestSeqRef.current) {
          setIsTranslating(false);
          setStreamingText('');
          setPipelineStage(audioPipelineRef.current?.isRunning() ? 'listening' : 'ready');
        }
      }
    },
    [persistHistory, speakText]
  );

  // Initialize Chunker, AudioPipeline, & Echo Guard
  useEffect(() => {
    const chunker = new ChunkerService({
      pauseMs: 900,
      maxWords: 14,
      maxContextTurns: 3,
      onInterimChange: (buf) => {
        if (stateRef.current.settings.autoTranslateOnPause) {
          interimTextRef.current = buf;
          setInterimText(buf);
        }
      },
      onFlush: (payload) => {
        if (!stateRef.current.settings.autoTranslateOnPause) return;
        void executeTranslation(payload.text, {
          rollingContext: payload.rollingContext,
          confidence: payload.confidence,
          autoDetect: stateRef.current.activeSpeaker === null,
        });
      },
    });
    chunkerRef.current = chunker;

    const pipeline = new AudioPipelineService({
      onSpeechChunk: (text, isFinal, confidence) => {
        const cur = stateRef.current;

        // Phone Call Mode: continuous incoming/auto buffer + 3.0s pause auto-translate
        if (cur.appMode === 'phone_call') {
          if (isFinal) {
            interimTextRef.current = '';
            setInterimText('');
            appendCommittedSegment(text);
          } else {
            interimTextRef.current = text;
            setInterimText(text);
          }

          if (callerPauseTimerRef.current) {
            clearTimeout(callerPauseTimerRef.current);
            callerPauseTimerRef.current = null;
          }

          if (cur.autoTranslateCaller && bufferSpeakerRef.current === 'local') {
            callerPauseTimerRef.current = setTimeout(() => {
              callerPauseTimerRef.current = null;
              const combined = `${committedBufferRef.current} ${interimTextRef.current}`
                .replace(/\s+/g, ' ')
                .trim();
              if (!combined) return;
              committedBufferRef.current = '';
              interimTextRef.current = '';
              setCommittedBuffer('');
              setInterimText('');
              void executeTranslation(combined, {
                speakerOverride: 'local',
                autoDetect: false,
                detectedVoiceGender: detectedGenderRef.current,
                skipAutoSpeak: true,
              });
            }, 3000);
          }
          return;
        }

        if (cur.settings.autoTranslateOnPause) {
          if (text) chunker.ingest(text, isFinal, confidence);
          return;
        }

        // DEFAULT (1:1 Chat): Listen First -> Translate When Asked
        if (isFinal) {
          interimTextRef.current = '';
          setInterimText('');
          appendCommittedSegment(text);
        } else {
          interimTextRef.current = text;
          setInterimText(text);
        }
      },
      onBeforeRestart: () => {
        if (!stateRef.current.settings.autoTranslateOnPause) {
          commitPendingInterim();
        }
      },
      onVoiceGenderChange: (gender, medianHz) => {
        detectedGenderRef.current = gender;
        setDetectedGender(gender);
        setDetectedMedianHz(medianHz);
      },
      onStatusChange: (nextStatus) => {
        setStatus(nextStatus);
        if (nextStatus === 'paused' || nextStatus === 'error' || nextStatus === 'idle') {
          setActiveSpeaker((prev) => (nextStatus === 'idle' ? null : prev));
        }
      },
      onNotice: (nextNotice) => {
        commitPendingInterim();
        setNotice(nextNotice);
        setActiveSpeaker(null);
      },
    });
    audioPipelineRef.current = pipeline;

    const unsubscribeTts = ttsService.subscribe({
      onVoicesUpdated: (list) => setVoices(list),
      onSpeakStart: () => {
        if (audioPipelineRef.current?.isRunning()) {
          audioPipelineRef.current.notifyTtsStart();
        } else {
          setStatus('speaking');
        }
      },
      onQueueIdle: () => {
        if (audioPipelineRef.current?.isRunning()) {
          audioPipelineRef.current.notifyTtsEnd();
        } else {
          setStatus('idle');
        }
      },
    });

    return () => {
      if (callerPauseTimerRef.current) {
        clearTimeout(callerPauseTimerRef.current);
        callerPauseTimerRef.current = null;
      }
      unsubscribeTts();
      pipeline.destroy();
      liveMicRecorderRef.current?.cancel();
      addSpeakerRecorderRef.current?.cancel();
      chunker.reset(true);
      ttsService.stop();
    };
  }, [executeTranslation, appendCommittedSegment, commitPendingInterim]);

  // Keep pipeline settings in sync
  useEffect(() => {
    audioPipelineRef.current?.configure({
      minConfidence: settings.minConfidence,
      echoGuardEnabled: settings.echoGuardEnabled,
    });
  }, [settings.minConfidence, settings.echoGuardEnabled]);

  // Sync STT locale immediately whenever accent changes during active English listening
  useEffect(() => {
    if (activeSpeaker === 'en') {
      audioPipelineRef.current?.setLocale(resolvedEnglishLocale);
    }
  }, [resolvedEnglishLocale, activeSpeaker]);

  const updateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next: AppSettings = {
        ...prev,
        ...patch,
        preferredVoices: patch.preferredVoices
          ? { ...prev.preferredVoices, ...patch.preferredVoices }
          : prev.preferredVoices,
      };
      storageService.saveSettings(next);
      return next;
    });
  };

  const resetActiveCapture = () => {
    turnRequestSeqRef.current += 1;
    if (callerPauseTimerRef.current) {
      clearTimeout(callerPauseTimerRef.current);
      callerPauseTimerRef.current = null;
    }
    audioPipelineRef.current?.stop();
    liveMicRecorderRef.current?.cancel();
    addSpeakerRecorderRef.current?.cancel();
    ttsService.stop();
    clearSpeechBuffer();
    setLiveMicLevel(0);
    setAddingSpeakerStage('idle');
    setAddSpeakerStatusMsg(null);
    setStreamingText('');
    setPipelineStage('ready');
    setActiveSpeaker(null);
    setRetryPayload(null);
    setRetryAudioPayload(null);
    setNotice(null);
    setStatus('idle');
  };

  const handleSelectFamilyMode = (nextMode: AppMode) => {
    if (appMode === nextMode) return;
    resetActiveCapture();
    chunkerRef.current?.reset(true);
    setIsTranslating(false);
    setCardFlipped(false);
    setAppMode(nextMode);
  };

  const handleToggleCallerMic = () => {
    const isCallerActive =
      activeSpeaker === 'local' && (status === 'listening' || status === 'echo_guard');
    if (isCallerActive) {
      if (callerPauseTimerRef.current) {
        clearTimeout(callerPauseTimerRef.current);
        callerPauseTimerRef.current = null;
      }
      const combined = `${committedBufferRef.current} ${interimTextRef.current}`
        .replace(/\s+/g, ' ')
        .trim();
      const capturedGender = detectedGenderRef.current;
      audioPipelineRef.current?.stop();
      setActiveSpeaker(null);
      clearSpeechBuffer();
      if (combined) {
        void executeTranslation(combined, {
          speakerOverride: 'local',
          autoDetect: false,
          detectedVoiceGender: capturedGender,
          skipAutoSpeak: true,
        });
      }
      return;
    }
    setNotice(null);
    if (!ttsService.isUnlocked()) {
      ttsService.unlockAudio(false);
    }
    setAudioUnlocked(true);
    ttsService.stop();
    audioPipelineRef.current?.stop();
    setPhoneDirection('hi_to_en');
    committedBufferRef.current = '';
    interimTextRef.current = '';
    setCommittedBuffer('');
    setInterimText('');
    bufferSpeakerRef.current = 'local';
    setBufferSpeaker('local');
    setActiveSpeaker('local');
    const started = audioPipelineRef.current?.start('hi-IN');
    if (!started) setActiveSpeaker(null);
  };

  const handleToggleEnglishReplyMic = () => {
    const isEnActive =
      activeSpeaker === 'en' && (status === 'listening' || status === 'echo_guard');
    if (isEnActive) {
      const combined = `${committedBufferRef.current} ${interimTextRef.current}`
        .replace(/\s+/g, ' ')
        .trim();
      const capturedGender = detectedGenderRef.current;
      audioPipelineRef.current?.stop();
      setActiveSpeaker(null);
      clearSpeechBuffer();
      if (combined) {
        void executeTranslation(combined, {
          speakerOverride: 'en',
          autoDetect: false,
          detectedVoiceGender: capturedGender,
          skipAutoSpeak: false,
        });
      }
      return;
    }
    if (callerPauseTimerRef.current) {
      clearTimeout(callerPauseTimerRef.current);
      callerPauseTimerRef.current = null;
    }
    setNotice(null);
    if (!ttsService.isUnlocked()) {
      ttsService.unlockAudio(false);
    }
    setAudioUnlocked(true);
    ttsService.stop();
    audioPipelineRef.current?.stop();
    setPhoneDirection('en_to_hi');
    committedBufferRef.current = '';
    interimTextRef.current = '';
    setCommittedBuffer('');
    setInterimText('');
    bufferSpeakerRef.current = 'en';
    setBufferSpeaker('en');
    setActiveSpeaker('en');
    const started = audioPipelineRef.current?.start(resolvedEnglishLocale);
    if (!started) setActiveSpeaker(null);
  };

  const handleTogglePhoneUnifiedMic = (dir: PhoneDirection) => {
    const isPhoneListening =
      status === 'listening' || status === 'echo_guard' || Boolean(audioPipelineRef.current?.isRunning());

    if (isPhoneListening) {
      if (callerPauseTimerRef.current) {
        clearTimeout(callerPauseTimerRef.current);
        callerPauseTimerRef.current = null;
      }
      const combined = `${committedBufferRef.current} ${interimTextRef.current}`
        .replace(/\s+/g, ' ')
        .trim();
      const capturedGender = detectedGenderRef.current;
      audioPipelineRef.current?.stop();
      setActiveSpeaker(null);
      if (dir === 'en_to_hi' && combined) {
        clearSpeechBuffer();
        void executeTranslation(combined, {
          speakerOverride: 'en',
          autoDetect: false,
          detectedVoiceGender: capturedGender,
          skipAutoSpeak: false,
        });
      } else {
        commitPendingInterim();
      }
      return;
    }

    if (callerPauseTimerRef.current) {
      clearTimeout(callerPauseTimerRef.current);
      callerPauseTimerRef.current = null;
    }
    setNotice(null);
    if (!ttsService.isUnlocked()) {
      ttsService.unlockAudio(false);
    }
    setAudioUnlocked(true);
    ttsService.stop();
    audioPipelineRef.current?.stop();
    clearSpeechBuffer();

    const speakerSide: SpeakerSide = dir === 'en_to_hi' ? 'en' : 'local';
    const sttLocale: LocaleCode = dir === 'en_to_hi' ? resolvedEnglishLocale : 'hi-IN';
    bufferSpeakerRef.current = speakerSide;
    setBufferSpeaker(speakerSide);
    setActiveSpeaker(speakerSide);
    const started = audioPipelineRef.current?.start(sttLocale);
    if (!started) setActiveSpeaker(null);
  };

  const handleTranslateCallerNow = async () => {
    if (callerPauseTimerRef.current) {
      clearTimeout(callerPauseTimerRef.current);
      callerPauseTimerRef.current = null;
    }
    const combined = `${committedBufferRef.current} ${interimTextRef.current}`
      .replace(/\s+/g, ' ')
      .trim();
    const capturedGender = detectedGenderRef.current;
    if (!combined || isTranslating) return;
    const isEnglishReply = bufferSpeakerRef.current === 'en';
    if (isEnglishReply) {
      audioPipelineRef.current?.stop();
      setActiveSpeaker(null);
    }
    committedBufferRef.current = '';
    interimTextRef.current = '';
    setCommittedBuffer('');
    setInterimText('');
    await executeTranslation(combined, {
      speakerOverride: isEnglishReply ? 'en' : 'local',
      autoDetect: false,
      detectedVoiceGender: capturedGender,
      skipAutoSpeak: !isEnglishReply,
    });
  };

  const handleTranslateTypedInCall = async (text: string, direction: PhoneDirection) => {
    const cleaned = text.trim();
    if (!cleaned || isTranslating) return;
    if (!ttsService.isUnlocked()) {
      ttsService.unlockAudio(false);
    }
    setAudioUnlocked(true);
    const isAuto = direction === 'auto';
    await executeTranslation(cleaned, {
      speakerOverride: isAuto ? null : direction === 'en_to_hi' ? 'en' : 'local',
      autoDetect: isAuto,
      skipAutoSpeak: false,
    });
  };

  const handleSpeakHindiPhoneReply = (text: string) => {
    ttsService.unlockAudio(false);
    setAudioUnlocked(true);
    speakText(text, 'hi-IN', true, undefined, settings.ttsRate);
  };

  const handleUploadAudio = async (file: File) => {
    setAudioError(null);
    setAudioResult(null);
    setAudioBusy(true);
    try {
      const result = await translationService.translateAudioClip(file, {
        apiKey: isMasterAdmin ? settings.geminiApiKey : '',
        model: settings.geminiModel,
        englishLocale: resolvedEnglishLocale,
        tone: 'casual',
      });
      setAudioResult(result);
    } catch (err) {
      if (err instanceof TranslationError) {
        setAudioError({ kind: err.code, message: err.message });
      } else {
        setAudioError({
          kind: 'api_error',
          message: err instanceof Error ? err.message : 'Failed to analyze audio file.',
        });
      }
    } finally {
      setAudioBusy(false);
    }
  };

  const handleSpeakButton = (speaker: SpeakerSide) => {
    const isSameActive =
      activeSpeaker === speaker &&
      (status === 'listening' || status === 'translating' || status === 'echo_guard');

    if (isSameActive) {
      if (settings.autoTranslateOnPause) {
        chunkerRef.current?.forceFlush('manual');
        audioPipelineRef.current?.stop();
        setActiveSpeaker(null);
      } else {
        commitPendingInterim();
        audioPipelineRef.current?.stop();
        setActiveSpeaker(null);
      }
      return;
    }

    setNotice(null);
    if (!ttsService.isUnlocked()) {
      ttsService.unlockAudio(false);
    }
    setAudioUnlocked(true);
    ttsService.stop();
    audioPipelineRef.current?.stop();
    chunkerRef.current?.reset(false);

    if (bufferSpeakerRef.current !== speaker) {
      committedBufferRef.current = '';
      interimTextRef.current = '';
      setCommittedBuffer('');
      setInterimText('');
      bufferSpeakerRef.current = speaker;
      setBufferSpeaker(speaker);
    }
    setActiveSpeaker(speaker);

    const locale: LocaleCode = speaker === 'en' ? resolvedEnglishLocale : 'hi-IN';

    const started = audioPipelineRef.current?.start(locale);
    if (!started) {
      setActiveSpeaker(null);
    }
  };

  const handleTranslateBufferNow = async () => {
    const combined = `${committedBufferRef.current} ${interimTextRef.current}`
      .replace(/\s+/g, ' ')
      .trim();
    const targetSpeaker = bufferSpeakerRef.current ?? activeSpeaker;
    const capturedGender = detectedGenderRef.current;

    audioPipelineRef.current?.stop();
    setActiveSpeaker(null);

    if (!combined || isTranslating) return;

    clearSpeechBuffer();
    ttsService.unlockAudio(false);
    setAudioUnlocked(true);

    await executeTranslation(combined, {
      speakerOverride: targetSpeaker,
      autoDetect: targetSpeaker === null,
      detectedVoiceGender: capturedGender,
    });
  };

  const handleCancelBuffer = () => {
    audioPipelineRef.current?.stop();
    liveMicRecorderRef.current?.cancel();
    ttsService.stop();
    setLiveMicLevel(0);
    setPipelineStage('ready');
    setActiveSpeaker(null);
    clearSpeechBuffer();
    setStatus('idle');
  };

  const submitOneToOneAudioBlob = async (
    blob: Blob,
    params: {
      direction: 'auto' | 'en_to_hi' | 'hi_to_en';
      englishLocale: EnglishLocale;
      roomCapture?: {
        overlapDetected: boolean;
        dominantVoice: boolean;
        medianCentroidHz: number | null;
      };
    }
  ) => {
    const cur = stateRef.current;
    const reqSeq = ++turnRequestSeqRef.current;
    setIsTranslating(true);
    setStreamingText('');
    setPipelineStage('uploading');
    setStatus('translating');
    setNotice(null);

    const stageTimer = setTimeout(() => {
      setPipelineStage((prev) => (prev === 'uploading' ? 'translating' : prev));
    }, 300);

    try {
      const data = await translationService.translateLiveAudioBlob(blob, {
        direction: params.direction,
        englishLocale: params.englishLocale,
        tone: 'casual',
        timeoutMs: 25_000,
      });
      clearTimeout(stageTimer);

      // Drop stale response if a newer turn has already started
      if (reqSeq !== turnRequestSeqRef.current) {
        return;
      }

      // Non-blocking preset voice hint lookup -> automatic "Guest" catch-all when unrecognized
      const overlapDetected = Boolean(params.roomCapture?.overlapDetected);
      let matchedSeat: RoomSeat | undefined;

      if (
        !overlapDetected &&
        cur.roomVoiceHintsEnabled &&
        params.roomCapture?.medianCentroidHz != null
      ) {
        const hz = params.roomCapture.medianCentroidHz;
        const hintEntries = Object.entries(cur.roomVoiceHints) as Array<[RoomSeatId, number]>;
        if (hintEntries.length >= 1) {
          const ranked = hintEntries
            .map(([id, refHz]) => ({ id, diff: Math.abs(refHz - hz) }))
            .sort((a, b) => a.diff - b.diff);
          const decisive =
            ranked[0].diff < 240 && (ranked.length === 1 || ranked[1].diff - ranked[0].diff >= 110);
          if (decisive) {
            matchedSeat = cur.roomSeats.find((s) => s.id === ranked[0].id);
            if (matchedSeat) {
              const matchedId = matchedSeat.id;
              setRoomVoiceHints((prev) => {
                const existing = prev[matchedId];
                const nextHz = existing ? Math.round(existing * 0.75 + hz * 0.25) : hz;
                return { ...prev, [matchedId]: nextHz };
              });
            }
          }
        }
      }

      const defaultGuestLabel = cur.uiLang === 'hi' ? 'मेहमान' : 'Guest';
      const derivedGenderPref: VoiceGenderPreference =
        cur.settings.voiceGenderPreference !== 'auto'
          ? cur.settings.voiceGenderPreference
          : (matchedSeat?.voiceGender ?? 'auto');
      const hasCustomRate = Math.abs(cur.settings.ttsRate - 1.0) >= 0.01;
      const derivedTtsRate = hasCustomRate
        ? cur.settings.ttsRate
        : matchedSeat
          ? matchedSeat.ttsRate
          : data.resolvedTargetLocale === 'hi-IN'
            ? 0.92
            : cur.settings.ttsRate;

      const effectiveGender = resolveEffectiveGender(derivedGenderPref, data.detectedVoiceGender);
      const voiceSelection = ttsService.selectVoice(
        data.resolvedTargetLocale,
        cur.settings.preferredVoices[data.resolvedTargetLocale],
        effectiveGender
      );

      const turn: TranscriptTurn = {
        id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        corridor: 'family',
        speaker: data.speaker,
        sourceLocale: data.detectedSourceLocale,
        targetLocale: data.resolvedTargetLocale,
        sourceText: data.transcript,
        translatedText: data.translatedText,
        adapter: 'gemini',
        latencyMs: data.latencyMs,
        dialect: 'hindi_chhattisgarhi',
        detectedVoiceGender: data.detectedVoiceGender,
        spokenVoiceGender: voiceSelection.matchedGender,
        spokenVoiceName: voiceSelection.voice?.name,
        spokenRate: derivedTtsRate,
        groupSpeaker: matchedSeat?.id ?? 'guest',
        speakerLabel: matchedSeat?.name ?? defaultGuestLabel,
        overlap: overlapDetected || undefined,
      };

      chunkerRef.current?.recordContextTurn({
        speaker: turn.speaker,
        source: turn.sourceText,
        translated: turn.translatedText,
      });

      setLastLatencyMs(data.latencyMs);
      setLastAdapter('gemini');
      setRetryAudioPayload(null);
      setNotice(null);
      setTurns((prev) => {
        const next = [turn, ...prev].slice(0, 50);
        persistHistory(next);
        return next;
      });
      setActiveOutputBySubMode((prev) => ({ ...prev, chat: turn }));
      if (cur.currentUser) {
        authService.recordTranslationActivity(cur.currentUser.id);
      }
      void analyticsService.logEvent({
        event_type: 'translate_1to1',
        mode: 'chat',
        user: cur.currentUser,
      });

      setPipelineStage('ready');
      if (cur.settings.autoSpeak) {
        speakText(
          turn.translatedText,
          turn.targetLocale,
          false,
          effectiveGender,
          derivedTtsRate
        );
      } else {
        setStatus('idle');
      }
    } catch (err) {
      clearTimeout(stageTimer);
      if (reqSeq !== turnRequestSeqRef.current) return;
      const msg = err instanceof Error ? err.message : 'Voice translation failed.';
      // Local Vite dev without Vercel /api/translate-audio — fall back cleanly to Web Speech STT
      // (Never latch false on transient upstream 502/503/404 API errors!)
      if (msg.toLowerCase().includes('requires the deployed backend')) {
        liveAudioBackendAvailableRef.current = false;
        setRetryAudioPayload(null);
        setPipelineStage('ready');
        setStatus('idle');
        const fallbackSide: SpeakerSide = params.direction === 'hi_to_en' ? 'local' : 'en';
        handleSpeakButton(fallbackSide);
        return;
      }
      // Cache recorded Blob so tapping Retry immediately re-submits without re-recording
      setRetryAudioPayload({ blob, ...params });
      void analyticsService.logEvent({
        event_type: 'translate_error',
        mode: 'chat',
        user: cur.currentUser,
      });
      setNotice({
        kind: err instanceof TranslationError && err.code === 'offline' ? 'offline' : 'api_error',
        title: 'Voice translation error',
        message: msg,
      });
      setPipelineStage('ready');
      setStatus('idle');
    } finally {
      clearTimeout(stageTimer);
      if (reqSeq === turnRequestSeqRef.current) {
        setIsTranslating(false);
        setPipelineStage((prev) => (prev === 'uploading' || prev === 'translating' ? 'ready' : prev));
      }
    }
  };

  const handleFinalizeOneToOneAudio = async () => {
    if (finalizingAudioRef.current) return;
    const recorder = liveMicRecorderRef.current;
    if (!recorder || !recorder.isRunning()) return;

    finalizingAudioRef.current = true;
    liveMicRecorderRef.current = null;
    const seq = turnRequestSeqRef.current;
    const cur = stateRef.current;
    const dir = oneToOneDirection;

    try {
      const rec = await recorder.stop();
      setLiveMicLevel(0);
      setActiveSpeaker(null);

      // Abort cleanly if mode switch, cancel, or logout occurred while recorder.stop() was pending
      if (seq !== turnRequestSeqRef.current) {
        return;
      }

      if (!rec || rec.blob.size < 350 || rec.durationMs < 250) {
        setRetryAudioPayload(null);
        setPipelineStage('ready');
        setStatus('idle');
        setNotice({
          kind: 'api_error',
          title: 'No speech detected',
          message:
            cur.uiLang === 'hi'
              ? 'आवाज़ साफ़ नहीं सुनाई दी — कृपया बोलें दबाकर माइक के पास बोलें।'
              : 'Could not hear speech — tap Speak and talk clearly near the microphone.',
        });
        return;
      }

      // Decisive energy/onset gate: ignore faint background chatter without a clear speaker
      if (!rec.hadVoice && !rec.dominantVoice) {
        setRetryAudioPayload(null);
        setPipelineStage('ready');
        setStatus('idle');
        setNotice({
          kind: 'api_error',
          title: 'Only background chatter heard',
          message:
            cur.uiLang === 'hi'
              ? 'सिर्फ़ हल्का शोर सुनाई दिया — कृपया थोड़ा स्पष्ट बोलें।'
              : 'Only faint background chatter heard — please speak a bit closer to the phone.',
        });
        return;
      }

      await submitOneToOneAudioBlob(rec.blob, {
        direction: dir,
        englishLocale: cur.resolvedEnglishLocale,
        roomCapture: {
          overlapDetected: rec.overlapDetected,
          dominantVoice: rec.dominantVoice,
          medianCentroidHz: rec.medianCentroidHz,
        },
      });
    } catch {
      if (seq === turnRequestSeqRef.current) {
        setLiveMicLevel(0);
        setPipelineStage('ready');
        setStatus('idle');
      }
    } finally {
      finalizingAudioRef.current = false;
    }
  };

  const handleToggleOneToOneAutoMic = async () => {
    // If live MediaRecorder is active, stop & send for 1-round-trip auto-detect + translate
    if (liveMicRecorderRef.current?.isRunning()) {
      await handleFinalizeOneToOneAudio();
      return;
    }

    // If Web Speech fallback is active, finish & translate buffer
    if (audioPipelineRef.current?.isRunning()) {
      await handleTranslateBufferNow();
      return;
    }

    if (isTranslating || finalizingAudioRef.current) return;

    // Cancel any pending getUserMedia recorder before creating a fresh one (prevents orphaned track on rapid double-tap)
    liveMicRecorderRef.current?.cancel();
    liveMicRecorderRef.current = null;

    // Reset all transient turn buffers so the previous speaker's text can never leak into this turn
    const startSeq = ++turnRequestSeqRef.current;
    setNotice(null);
    setStreamingText('');
    setRetryPayload(null);
    setRetryAudioPayload(null);
    clearSpeechBuffer();
    if (!ttsService.isUnlocked()) {
      ttsService.unlockAudio(false);
    }
    setAudioUnlocked(true);
    ttsService.stop();
    audioPipelineRef.current?.stop();
    chunkerRef.current?.reset(false);

    // Prefer MediaRecorder + RMS meter -> /api/translate-audio for true cross-mobile Auto-Detect
    if (online && liveAudioBackendAvailableRef.current && LiveMicRecorder.isSupported()) {
      const recorder = new LiveMicRecorder({
        onLevel: (lvl) => setLiveMicLevel(lvl),
        onAutoSilence: () => {
          void handleFinalizeOneToOneAudio();
        },
        onError: (msg) => {
          setLiveMicLevel(0);
          setPipelineStage('ready');
          setStatus('idle');
          setNotice({
            kind: 'api_error',
            title: 'Microphone error',
            message: msg,
          });
        },
      });
      liveMicRecorderRef.current = recorder;
      const started = await recorder.start({
        autoSendOnSilenceMs: settings.autoTranslateOnPause ? 2000 : null,
      });
      if (!started || startSeq !== turnRequestSeqRef.current) {
        recorder.cancel();
        if (liveMicRecorderRef.current === recorder) {
          liveMicRecorderRef.current = null;
        }
        return;
      }
      setPipelineStage('listening');
      setStatus('listening');
      return;
    }

    // Graceful Web Speech fallback (offline or local Vite preview without serverless API)
    const fallbackSide: SpeakerSide = oneToOneDirection === 'hi_to_en' ? 'local' : 'en';
    handleSpeakButton(fallbackSide);
  };

  const handleStopAudio = () => {
    ttsService.stop();
    if (audioPipelineRef.current?.isRunning()) {
      audioPipelineRef.current.notifyTtsEnd();
    }
  };

  const handleTypedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = typedInput.trim();
    if (!cleaned || isTranslating) return;
    ttsService.unlockAudio(false);
    setAudioUnlocked(true);
    setNotice((prev) => (prev?.kind === 'api_fallback' ? null : prev));
    await executeTranslation(cleaned, { speakerOverride: null, autoDetect: true });
    setTypedInput('');
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard blocked on non-HTTPS context
    }
  };

  const handleClearHistory = () => {
    setTurns([]);
    setPhoneTurns([]);
    setActiveOutputBySubMode({ chat: null, phone: null });
    try {
      if (currentUser) {
        window.localStorage.removeItem(`${USER_HISTORY_PREFIX}${currentUser.id}`);
      }
    } catch {
      // ignore storage errors
    }
    chunkerRef.current?.reset(true);
  };

  const handleTestKey = async () => {
    setTestingKey(true);
    setKeyTestMsg(null);
    try {
      const res = await translationService.testApiKey(
        settings.geminiApiKey,
        settings.geminiModel
      );
      setKeyTestMsg({ ok: res.ok, text: res.message });
    } finally {
      setTestingKey(false);
    }
  };

  const handleTapPhrase = async (en: string) => {
    ttsService.unlockAudio(false);
    setAudioUnlocked(true);
    await executeTranslation(en, { speakerOverride: 'en', autoDetect: false });
    setOpenSheet('none');
  };

  const handleOpenAdmin = () => {
    window.location.hash = '#admin';
    setIsAdminRoute(true);
  };

  // Hidden 5-quick-tap gesture on VBridge Family logo to open Admin enrollment without exposing any visible link
  const handleLogoTap = () => {
    const now = Date.now();
    const recent = logoTapTimestampsRef.current.filter((ts) => now - ts < 2200);
    recent.push(now);
    logoTapTimestampsRef.current = recent;
    if (recent.length >= 5) {
      logoTapTimestampsRef.current = [];
      handleOpenAdmin();
    }
  };

  // Strict mic & audio hygiene: stop all MediaStream tracks cleanly on pagehide / hidden tab (iOS/Android safety)
  useEffect(() => {
    const handlePageHide = () => {
      audioPipelineRef.current?.stop();
      liveMicRecorderRef.current?.cancel();
      liveMicRecorderRef.current = null;
      addSpeakerRecorderRef.current?.cancel();
      addSpeakerRecorderRef.current = null;
      setAddingSpeakerStage('idle');
      ttsService.stop();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        handlePageHide();
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const handleExitAdmin = () => {
    if (
      window.location.search.includes('portal=admin') ||
      window.location.search.includes('admin=1')
    ) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    setIsAdminRoute(false);
    setCurrentUser(authService.getCurrentUser());
    setIsMasterAdmin(authService.getAdminSession()?.username === MASTER_ADMIN_USERNAME);
    try {
      setAdminDeviceEnrolled(window.localStorage.getItem(ADMIN_DEVICE_FLAG_KEY) === 'true');
    } catch {
      setAdminDeviceEnrolled(false);
    }
  };

  const handleToggleRoomVoiceHints = () => {
    setRoomVoiceHintsEnabled((prev) => {
      if (prev) {
        setRoomVoiceHints({});
      }
      return !prev;
    });
  };

  const handleForgetRoomVoiceData = () => {
    setRoomVoiceHints({});
    setRoomVoiceHintsEnabled(false);
  };

  const handleAddSpeakerFromIntro = (
    rawIntro: string,
    opts?: {
      detectedGender?: VoiceGender;
      detectedLocale?: LocaleCode;
      medianCentroidHz?: number | null;
    }
  ) => {
    const profile = inferSpeakerProfileFromIntro(rawIntro, {
      detectedGender: opts?.detectedGender,
      detectedLocale: opts?.detectedLocale,
      existingCount: stateRef.current.roomSeats.length,
    });
    const normalized = profile.name.toLowerCase();
    const existing = stateRef.current.roomSeats.find((s) => s.name.toLowerCase() === normalized);
    if (existing) {
      setActiveRoomSeatId(existing.id);
      if (stateRef.current.roomVoiceHintsEnabled && opts?.medianCentroidHz != null) {
        setRoomVoiceHints((prev) => ({ ...prev, [existing.id]: opts.medianCentroidHz! }));
      }
      return;
    }
    const newId: RoomSeatId = `spk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const nextSpeaker: RoomSeat = { id: newId, ...profile };
    setCustomRoomSpeakers((prev) => [...prev, nextSpeaker]);
    setActiveRoomSeatId(newId);
    if (stateRef.current.roomVoiceHintsEnabled && opts?.medianCentroidHz != null) {
      setRoomVoiceHints((prev) => ({ ...prev, [newId]: opts.medianCentroidHz! }));
    }
  };

  const handleRemoveCustomSpeaker = (seatId: RoomSeatId) => {
    setCustomRoomSpeakers((prev) => prev.filter((s) => s.id !== seatId));
    setRoomVoiceHints((prev) => {
      const copy = { ...prev };
      delete copy[seatId];
      return copy;
    });
    if (activeRoomSeatId === seatId) {
      setActiveRoomSeatId('grandma');
    }
  };

  const handleCancelAddSpeakerVoice = () => {
    addSpeakerRecorderRef.current?.cancel();
    addSpeakerRecorderRef.current = null;
    setAddingSpeakerStage('idle');
    setAddSpeakerStatusMsg(null);
  };

  const finalizeAddSpeakerVoice = async () => {
    const recorder = addSpeakerRecorderRef.current;
    if (!recorder || !recorder.isRunning()) return;
    addSpeakerRecorderRef.current = null;
    setAddingSpeakerStage('processing');
    setAddSpeakerStatusMsg(null);

    try {
      const rec = await recorder.stop();
      if (!rec || rec.blob.size < 350 || rec.durationMs < 250) {
        setAddSpeakerStatusMsg(
          stateRef.current.uiLang === 'hi'
            ? 'आवाज़ साफ़ नहीं सुनाई दी — कृपया फिर बोलें या नाम लिखें।'
            : 'Could not hear clearly — try again or type the name below.'
        );
        return;
      }

      const data = await translationService.translateLiveAudioBlob(rec.blob, {
        direction: 'auto',
        englishLocale: stateRef.current.resolvedEnglishLocale,
        tone: 'casual',
        timeoutMs: 20_000,
      });
      const introText = (data.transcript || data.translatedText || '').trim();
      if (!introText) {
        setAddSpeakerStatusMsg(
          stateRef.current.uiLang === 'hi'
            ? 'नाम समझ नहीं आया — कृपया फिर बोलें या लिखें।'
            : 'Could not catch the name — try again or type it below.'
        );
      } else {
        handleAddSpeakerFromIntro(introText, {
          detectedGender: data.detectedVoiceGender,
          detectedLocale: data.detectedSourceLocale,
          medianCentroidHz: rec.medianCentroidHz,
        });
        setAddSpeakerStatusMsg(null);
      }
    } catch {
      setAddSpeakerStatusMsg(
        stateRef.current.uiLang === 'hi'
          ? 'वॉइस कैप्चर विफल रहा — आप नीचे नाम लिख सकते हैं।'
          : 'Voice capture unavailable — you can type the name below.'
      );
    } finally {
      setAddingSpeakerStage('idle');
    }
  };

  const handleToggleAddSpeakerVoice = async () => {
    if (addSpeakerRecorderRef.current?.isRunning()) {
      await finalizeAddSpeakerVoice();
      return;
    }
    if (addingSpeakerStage === 'processing') return;

    // Ensure no competing mic tracks stay open
    audioPipelineRef.current?.stop();
    liveMicRecorderRef.current?.cancel();
    ttsService.stop();
    setAddSpeakerStatusMsg(null);

    if (!online || !LiveMicRecorder.isSupported()) {
      setAddSpeakerStatusMsg(
        uiLang === 'hi'
          ? 'ऑफ़लाइन हैं — कृपया नीचे नाम लिखें।'
          : 'Offline — please type the speaker name below.'
      );
      return;
    }

    const recorder = new LiveMicRecorder({
      onLevel: () => {},
      onAutoSilence: () => {
        void finalizeAddSpeakerVoice();
      },
      onError: (msg) => {
        addSpeakerRecorderRef.current = null;
        setAddingSpeakerStage('idle');
        setAddSpeakerStatusMsg(msg);
      },
    });
    addSpeakerRecorderRef.current = recorder;
    const started = await recorder.start({ autoSendOnSilenceMs: 1400 });
    if (started) {
      setAddingSpeakerStage('listening');
    } else {
      addSpeakerRecorderRef.current = null;
      setAddingSpeakerStage('idle');
    }
  };

  const wipeSessionWorkspace = (nextUser: AuthUser | null) => {
    resetActiveCapture();
    chunkerRef.current?.reset(true);
    setTurns(loadUserHistory(nextUser));
    setActiveOutputBySubMode({ chat: null, phone: null });
    setPhoneTurns([]);
    setCustomRoomSpeakers([]);
    setRoomVoiceHints({});
    setRoomVoiceHintsEnabled(false);
    setModeOverflowOpen(false);
    setAudioResult(null);
    setAudioError(null);
    setTypedInput('');
    setLastLatencyMs(null);
    setLastAdapter(null);
    setCardFlipped(false);
    setRetryPayload(null);
    setRetryAudioPayload(null);
    setIsTranslating(false);
    setOpenSheet('none');
    setSettingsOpen(false);
    setAppMode('face_to_face');
  };

  const handleAuthenticated = (user: AuthUser) => {
    wipeSessionWorkspace(user);
    setCurrentUser(user);
    void analyticsService.logEvent({
      event_type: 'session_start',
      mode: 'chat',
      user,
    });
    // Registered users see the guide ONCE (vbridge_guide_seen_${user.id}); Guests see it on every Guest entry
    setWelcomeGuideOpen(shouldShowOnboardingGuide(user));
    if (user.preferredAccent && user.preferredAccent !== settings.englishAccent) {
      updateSettings({ englishAccent: user.preferredAccent });
    }
  };

  const handleUserLogout = () => {
    wipeSessionWorkspace(null);
    setWelcomeGuideOpen(false);
    authService.logoutUser();
    setCurrentUser(null);
  };

  const latestTurn = activeOutputBySubMode.chat;
  const isListeningEn =
    activeSpeaker === 'en' && (status === 'listening' || status === 'echo_guard');
  const isListeningHi =
    activeSpeaker === 'local' && (status === 'listening' || status === 'echo_guard');
  const isListeningAny = isListeningEn || isListeningHi;
  const fullBufferedText = `${committedBuffer} ${interimText}`.replace(/\s+/g, ' ').trim();
  const bufferedWordCount = fullBufferedText ? fullBufferedText.split(/\s+/).length : 0;
  const showBufferOverlay =
    appMode === 'face_to_face' &&
    !settings.autoTranslateOnPause &&
    (isListeningAny || fullBufferedText.length > 0);
  const bufferLangLabel =
    (bufferSpeaker ?? activeSpeaker) === 'local'
      ? 'hi-IN / CG'
      : resolvedEnglishLocale;

  const filteredPhrases = useMemo(
    () =>
      FAMILY_PHRASEBOOK.filter(
        (p) => phraseCategory === 'All' || p.category === phraseCategory
      ),
    [phraseCategory]
  );

  const matchingEnglishVoices = useMemo(
    () => ttsService.getVoicesForLocale(resolvedEnglishLocale),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolvedEnglishLocale, voices]
  );

  const bestEnVoice = useMemo(
    () =>
      ttsService.pickBestVoice(
        resolvedEnglishLocale,
        settings.preferredVoices[resolvedEnglishLocale]
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolvedEnglishLocale, settings.preferredVoices, voices]
  );

  const bestHiVoice = useMemo(
    () => ttsService.pickBestVoice('hi-IN', settings.preferredVoices['hi-IN']),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings.preferredVoices, voices]
  );

  const handleTriggerAndroidInstall = async (): Promise<boolean> => {
    if (!deferredInstallPrompt) return false;
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredInstallPrompt(null);
        setIsStandalonePwa(true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  // Route Guards
  if (isAdminRoute) {
    return (
      <AdminConsole
        onExit={handleExitAdmin}
        onDeviceEnrolled={() => setAdminDeviceEnrolled(true)}
        onDeviceRevoked={() => {
          setAdminDeviceEnrolled(false);
          setIsMasterAdmin(false);
        }}
      />
    );
  }

  if (!accessUnlocked && !isMasterAdmin) {
    return (
      <AccessCodeGate
        onUnlocked={() => setAccessUnlocked(true)}
        onOpenAdmin={handleOpenAdmin}
      />
    );
  }

  if (resetTokenParam || supabaseRecoveryActive || !currentUser) {
    return (
      <AuthScreen
        onAuthenticated={handleAuthenticated}
        onOpenAdmin={handleOpenAdmin}
        defaultAccent={settings.englishAccent}
        initialResetToken={resetTokenParam}
        isSupabaseRecovery={supabaseRecoveryActive}
        onResetComplete={handleResetTokenComplete}
      />
    );
  }

  return (
    <div className="relative h-[100dvh] max-h-[100dvh] overflow-hidden vb-canvas w-full">
      <FamilyBackdrop />
      <div
        className="relative z-10 h-full max-h-full overflow-hidden flex flex-col px-3 py-2 gap-2 max-w-3xl mx-auto w-full"
        style={{
          paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
          paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
        }}
      >
      {/* =================================================================
          ROW 1: ULTRA-COMPACT HEADER (h-10)
         ================================================================= */}
      <header className="h-10 shrink-0 flex items-center justify-between gap-1.5 min-w-0">
        <div
          className="flex items-center gap-1.5 min-w-0 select-none"
          onClick={handleLogoTap}
        >
          <img src="/icon.svg" alt="" className="w-7 h-7 rounded-lg shrink-0" />
          <h1 className="text-sm sm:text-base font-extrabold tracking-tight truncate leading-none">
            VBridge Family
          </h1>
          <span className="text-[10px] font-semibold vb-text-muted truncate hidden sm:inline font-devanagari leading-relaxed">
            {t.app.subtitle}
          </span>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Compact EN | हिंदी UI Language Toggle */}
          <div
            role="group"
            aria-label="Interface language"
            className="inline-flex items-center p-0.5 rounded-xl vb-subtle h-8 shrink-0"
          >
            {(
              [
                { value: 'en', label: 'EN', isDevanagari: false },
                { value: 'hi', label: 'हिंदी', isDevanagari: true },
              ] as Array<{ value: UiLanguage; label: string; isDevanagari: boolean }>
            ).map((opt) => {
              const active = uiLang === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setUiLang(opt.value)}
                  className={`h-7 px-2 sm:px-2.5 rounded-lg text-[11px] font-extrabold transition cursor-pointer inline-flex items-center justify-center ${
                    opt.isDevanagari ? 'font-devanagari leading-relaxed' : ''
                  } ${
                    active
                      ? 'bg-teal-500 text-slate-950 shadow-sm'
                      : 'vb-text-secondary hover:text-teal-300'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setWelcomeGuideOpen(true)}
            aria-label={t.app.helpGuideAria}
            title={t.app.helpGuideTitle}
            className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-xl vb-card hover:border-teal-500/60 cursor-pointer"
          >
            <HelpCircle className="w-4 h-4 vb-text-secondary" />
          </button>

          <button
            type="button"
            onClick={() => setInstallModalOpen(true)}
            aria-label={t.app.installShareAria}
            title={t.app.installShareTitle}
            className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-xl vb-card hover:border-teal-500/60 cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-teal-400" />
          </button>

          <button
            type="button"
            onClick={() =>
              updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
            aria-label={t.app.toggleThemeAria}
            title={settings.theme === 'dark' ? t.app.lightMode : t.app.darkMode}
            className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-xl vb-card hover:border-teal-500/60 cursor-pointer"
          >
            {settings.theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-indigo-600" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={t.app.settingsAria}
            title={t.app.settingsTitle}
            className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-xl vb-card hover:border-teal-500/60 cursor-pointer"
          >
            <Settings className="w-4 h-4 vb-text-secondary" />
          </button>
        </div>
      </header>

      {/* =================================================================
          ROW 2: CALM SINGLE-STREAM FAMILY BAR (h-8 — Zero Tab/Seat Clutter)
         ================================================================= */}
      <div className="h-8 shrink-0 flex items-center justify-between gap-1.5 min-w-0 w-full max-w-full">
        {/* Left: Calm Family Stream Label (or Back from Phone) + Secondary Overflow for Phone */}
        <div className="flex items-center gap-1.5 shrink-0">
          {appMode === 'phone_call' ? (
            <button
              type="button"
              onClick={() => {
                setModeOverflowOpen(false);
                handleSelectFamilyMode('face_to_face');
              }}
              className={`h-8 px-2.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1 shadow-sm cursor-pointer ${
                uiLang === 'hi' ? 'font-devanagari leading-relaxed' : ''
              }`}
            >
              <span>← {uiLang === 'hi' ? 'चैट पर वापस' : 'Back to Chat'}</span>
            </button>
          ) : (
            <span
              title="Automatic language & speaker detection (en-AU ↔ hi-IN / CG)"
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-amber-500/12 border border-amber-400/30 text-amber-300 text-[11px] font-extrabold shrink-0 ${
                uiLang === 'hi' ? 'font-devanagari leading-relaxed' : ''
              }`}
            >
              <Heart className="w-3 h-3 shrink-0 fill-amber-400/30" />
              <span className="truncate">
                {uiLang === 'hi' ? 'परिवार बातचीत • Auto' : 'Family Table • Auto'}
              </span>
            </span>
          )}

          {/* Compact Secondary Overflow (Phone Call Mode & Speaker Profiles) */}
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={modeOverflowOpen}
              aria-label={uiLang === 'hi' ? 'अन्य विकल्प (फ़ोन कॉल)' : 'More options (Phone Call)'}
              title={uiLang === 'hi' ? 'अन्य विकल्प' : 'More options'}
              onClick={() => setModeOverflowOpen((o) => !o)}
              className={`h-8 px-2 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer ${
                uiLang === 'hi' ? 'font-devanagari leading-relaxed' : ''
              } ${
                appMode === 'phone_call'
                  ? 'bg-indigo-500 text-white border-indigo-400 shadow-sm'
                  : 'vb-subtle vb-text-secondary border-transparent hover:border-indigo-400/60 hover:text-indigo-300'
              }`}
            >
              {appMode === 'phone_call' ? (
                <>
                  <Phone className="w-3 h-3 shrink-0" />
                  <span>{t.tabs.phone}</span>
                </>
              ) : (
                <MoreHorizontal className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>

            {modeOverflowOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setModeOverflowOpen(false)}
                  aria-hidden="true"
                />
                <div
                  role="menu"
                  className="absolute left-0 mt-1.5 z-40 w-52 rounded-xl vb-card p-1.5 shadow-xl border border-slate-600/60 space-y-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setModeOverflowOpen(false);
                      handleSelectFamilyMode('phone_call');
                    }}
                    className={`w-full h-9 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-2 cursor-pointer ${
                      uiLang === 'hi' ? 'font-devanagari leading-relaxed' : ''
                    } ${
                      appMode === 'phone_call'
                        ? 'bg-indigo-500/20 text-indigo-300'
                        : 'hover:bg-slate-700/40 vb-text-secondary'
                    }`}
                  >
                    <Phone className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="truncate">
                      {uiLang === 'hi' ? 'फ़ोन कॉल मोड (Echo Guard)' : 'Phone Call Mode'}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setModeOverflowOpen(false);
                      setSettingsOpen(true);
                    }}
                    className={`w-full h-9 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-2 hover:bg-slate-700/40 vb-text-secondary cursor-pointer ${
                      uiLang === 'hi' ? 'font-devanagari leading-relaxed' : ''
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                    <span className="truncate">
                      {uiLang === 'hi' ? 'वक्ता प्रोफ़ाइल और आवाज़' : 'Voice Profiles & Settings'}
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Right: Compact Accent Selector (defaults en-AU) */}
        <div className="flex items-center gap-1 min-w-0 shrink">
          <CustomDropdown<EnglishAccent>
            value={settings.englishAccent}
            options={accentDropdownOptions}
            onChange={(accent) => updateSettings({ englishAccent: accent })}
            mini
            className="w-[88px] sm:w-[148px] shrink-0"
            placeholder="Accent"
          />
        </div>
      </div>

      {/* Compact Dismissible Notice Strip (warm, localized, readable without clipping) */}
      {notice && (
        <div
          role="alert"
          className={`shrink-0 rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
            uiLang === 'hi' ? 'font-devanagari' : ''
          } ${
            notice.kind === 'embedded_preview' ||
            notice.kind === 'offline' ||
            notice.kind === 'missing_key'
              ? 'border-amber-500/45 bg-amber-500/12 text-amber-200'
              : 'border-rose-500/45 bg-rose-500/12 text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="font-semibold leading-relaxed break-words">
              {(() => {
                const raw = notice.message;
                if (notice.kind === 'offline') {
                  return uiLang === 'hi'
                    ? 'इंटरनेट बंद है। जुड़ने के बाद फिर कोशिश करें।'
                    : 'You are offline. Reconnect and tap Retry.';
                }
                if (/\b429\b|rate limit/i.test(raw)) {
                  return uiLang === 'hi'
                    ? 'अभी थोड़ा व्यस्त है — कुछ सेकंड रुकें और फिर कोशिश करें।'
                    : 'A little busy right now — wait a few seconds and tap Retry.';
                }
                if (/\b(502|503|504)\b|service error|unavailable|timed out/i.test(raw)) {
                  return uiLang === 'hi'
                    ? 'अनुवाद सेवा में थोड़ी देरी है — कृपया फिर कोशिश करें।'
                    : 'Translation hiccup — please tap Retry.';
                }
                return raw;
              })()}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {(retryAudioPayload || retryPayload) &&
              (notice.kind === 'offline' || notice.kind === 'api_error') && (
                <button
                  type="button"
                  onClick={() => {
                    if (retryAudioPayload) {
                      const audio = retryAudioPayload;
                      setRetryAudioPayload(null);
                      setNotice(null);
                      void submitOneToOneAudioBlob(audio.blob, {
                        direction: audio.direction,
                        englishLocale: audio.englishLocale,
                        roomCapture: audio.roomCapture,
                      });
                      return;
                    }
                    if (retryPayload) {
                      const payload = retryPayload;
                      setRetryPayload(null);
                      setNotice(null);
                      void executeTranslation(payload.text, payload);
                    }
                  }}
                  className="h-7 px-2.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-[11px] cursor-pointer"
                >
                  {uiLang === 'hi' ? 'फिर कोशिश करें' : 'Retry'}
                </button>
              )}
            {(notice.kind === 'missing_key' ||
              (notice.kind === 'api_error' &&
                /\b(401|403)\b|api key/i.test(notice.message))) && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="h-7 px-2 rounded-lg vb-card font-bold text-[11px] cursor-pointer"
              >
                {uiLang === 'hi' ? 'सेटिंग्स' : 'Settings'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                setRetryPayload(null);
                setRetryAudioPayload(null);
              }}
              aria-label="Dismiss notice"
              className="h-7 w-7 inline-flex items-center justify-center rounded-lg hover:bg-black/20 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* =================================================================
          ROW 3: FLEXIBLE FAMILY STAGE (flex-1 min-h-0 flex flex-col)
         ================================================================= */}
      <main className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
        {appMode === 'phone_call' ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <PhoneCallView
              englishLocale={resolvedEnglishLocale}
              phoneDirection={phoneDirection}
              onChangePhoneDirection={(next) => {
                if (audioPipelineRef.current?.isRunning()) {
                  audioPipelineRef.current.stop();
                  setActiveSpeaker(null);
                }
                clearSpeechBuffer();
                setPhoneDirection(next);
              }}
              voiceGenderPreference={settings.voiceGenderPreference}
              onChangeVoiceGender={(voiceGenderPreference) =>
                updateSettings({ voiceGenderPreference })
              }
              ttsRate={settings.ttsRate}
              onChangeTtsRate={(ttsRate) => updateSettings({ ttsRate })}
              status={status}
              activeSpeaker={activeSpeaker}
              committedBuffer={committedBuffer}
              interimText={interimText}
              detectedGender={detectedGender}
              detectedMedianHz={detectedMedianHz}
              autoTranslateCaller={autoTranslateCaller}
              onToggleAutoTranslateCaller={() => setAutoTranslateCaller((v) => !v)}
              callerTurns={phoneTurns}
              isTranslating={isTranslating}
              hasApiKey={isMasterAdmin && settings.geminiApiKey.trim().length > 0}
              audioResult={audioResult}
              audioBusy={audioBusy}
              audioError={audioError}
              onDismissAudioError={() => setAudioError(null)}
              onToggleUnifiedMic={() => handleTogglePhoneUnifiedMic(phoneDirection)}
              onToggleCallerMic={handleToggleCallerMic}
              onToggleEnglishReplyMic={handleToggleEnglishReplyMic}
              onTranslateCallerNow={() => void handleTranslateCallerNow()}
              onTranslateTypedInCall={handleTranslateTypedInCall}
              onClearCallerBuffer={clearSpeechBuffer}
              onSpeakHindiReply={handleSpeakHindiPhoneReply}
              onSpeakEnglishText={(text) =>
                speakText(text, resolvedEnglishLocale, true, detectedGender, settings.ttsRate)
              }
              onReplayTurn={(t) =>
                speakText(
                  t.translatedText,
                  t.targetLocale,
                  true,
                  t.detectedVoiceGender,
                  settings.ttsRate
                )
              }
              onStopAudio={handleStopAudio}
              onUploadAudio={(file) => void handleUploadAudio(file)}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          </div>
        ) : showBufferOverlay ? (
          /* 1:1 MODE — ACTIVE LISTEN-FIRST BUFFER STAGE */
          <section
            aria-label="Live transcript buffer"
            className={`flex-1 min-h-0 vb-card rounded-xl border-2 p-3 flex flex-col justify-between gap-2 overflow-hidden ${
              (bufferSpeaker ?? activeSpeaker) === 'local'
                ? 'border-amber-400/60 vb-local-surface'
                : 'border-teal-400/60 vb-en-surface'
            }`}
          >
            <div className="flex items-center justify-between gap-2 shrink-0 flex-nowrap overflow-hidden">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/50 px-2 py-0.5 text-[10px] font-bold uppercase shrink-0">
                  {isListeningAny && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  )}
                  {isListeningAny ? t.oneToOne.listening : t.oneToOne.buffered}
                </span>
                <span className="text-[11px] font-semibold vb-text-secondary truncate tabular-nums">
                  {bufferLangLabel}
                  {bufferedWordCount > 0 ? ` • ${bufferedWordCount}w` : ''}
                  {detectedGender !== 'unknown'
                    ? ` • ${detectedGender === 'male' ? t.oneToOne.voiceMale : t.oneToOne.voiceFemale}${detectedMedianHz ? ` ${detectedMedianHz}Hz` : ''}`
                    : ''}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoTranslateOnPause}
                onClick={() =>
                  updateSettings({ autoTranslateOnPause: !settings.autoTranslateOnPause })
                }
                className="text-[10px] font-semibold vb-text-muted hover:text-teal-300 shrink-0 cursor-pointer"
              >
                {t.oneToOne.autoPause}: {settings.autoTranslateOnPause ? t.oneToOne.on : t.oneToOne.off}
              </button>
            </div>

            <div
              className={`flex-1 min-h-0 overflow-y-auto rounded-lg vb-card p-2.5 text-sm sm:text-base font-medium leading-relaxed break-words ${
                DEVANAGARI_RE.test(fullBufferedText) || uiLang === 'hi' ? 'font-devanagari' : ''
              }`}
            >
              {fullBufferedText ? (
                <>
                  <span>{committedBuffer}</span>
                  {interimText && (
                    <span className={committedBuffer ? 'ml-1.5 italic opacity-70' : 'italic opacity-70'}>
                      {interimText}
                    </span>
                  )}
                </>
              ) : (
                <span className="vb-text-muted italic text-xs">
                  {t.oneToOne.bufferHintPrefix}{' '}
                  <strong>{t.oneToOne.bufferHintAction}</strong> {t.oneToOne.bufferHintSuffix}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5 shrink-0 w-full max-w-full min-w-0">
              <button
                type="button"
                disabled={!fullBufferedText || isTranslating}
                onClick={() => void handleTranslateBufferNow()}
                className="col-span-2 min-w-0 h-10 px-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {isTranslating ? t.oneToOne.translatingDots : t.oneToOne.translateAndSpeakNow}
                </span>
              </button>
              <button
                type="button"
                onClick={handleCancelBuffer}
                className="min-w-0 h-10 px-2.5 rounded-xl vb-card hover:bg-rose-500/15 hover:text-rose-300 font-bold text-xs inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.oneToOne.cancel}</span>
              </button>
            </div>
          </section>
        ) : (
          /* 1:1 MODE — FLEXIBLE HERO OUTPUT CARD */
          <section
            aria-label="Translation output card"
            className={`flex-1 min-h-0 vb-card rounded-xl border-2 p-3 flex flex-col justify-between gap-2 overflow-hidden transition-transform ${
              status === 'translating' ? 'vb-shimmer' : ''
            } ${
              latestTurn
                ? latestTurn.speaker === 'en'
                  ? 'vb-local-surface'
                  : 'vb-en-surface'
                : ''
            } ${cardFlipped ? 'rotate-180' : ''}`}
          >
            {/* Single compact header row: live status & corridor badges */}
            <div className="flex items-center justify-between gap-1.5 shrink-0 flex-nowrap overflow-hidden">
              <div className="flex items-center gap-1.5 min-w-0 flex-nowrap overflow-hidden">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0 tabular-nums ${
                    status === 'listening'
                      ? 'bg-teal-500/20 text-teal-300 border-teal-400/50'
                      : status === 'translating'
                        ? 'bg-indigo-500/20 text-indigo-300 border-indigo-400/50'
                        : status === 'speaking' || status === 'echo_guard'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                          : 'vb-subtle vb-text-secondary border-transparent'
                  }`}
                >
                  {status === 'listening' && <Mic className="w-2.5 h-2.5 animate-pulse" />}
                  {status === 'translating' && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
                  {status === 'speaking' && (
                    <span className="vb-eq respect-motion" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                  )}
                  {status === 'echo_guard' && <ShieldCheck className="w-2.5 h-2.5" />}
                  {status === 'idle' && <Activity className="w-2.5 h-2.5" />}
                  <span className="truncate">
                    {pipelineStage === 'uploading'
                      ? t.oneToOne.uploading
                      : pipelineStage === 'translating' || status === 'translating'
                        ? t.oneToOne.translating
                        : pipelineStage === 'listening' || status === 'listening'
                          ? t.oneToOne.listening
                          : status === 'speaking'
                            ? t.oneToOne.speaking
                            : status === 'echo_guard'
                              ? t.oneToOne.echoGuard
                              : latestTurn
                                ? `${latestTurn.sourceLocale} → ${latestTurn.targetLocale}`
                                : `${resolvedEnglishLocale} ↔ hi-IN / CG`}
                  </span>
                </span>

                {latestTurn && pipelineStage === 'ready' && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold shrink-0 ${
                      DEVANAGARI_RE.test(latestTurn.speakerLabel ?? '')
                        ? 'font-devanagari leading-relaxed'
                        : ''
                    } ${
                      latestTurn.overlap
                        ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                        : 'bg-violet-500/15 text-violet-200 border-violet-400/40'
                    }`}
                  >
                    {latestTurn.speakerLabel || (uiLang === 'hi' ? 'मेहमान' : 'Guest')}
                    {latestTurn.overlap ? ` • ${uiLang === 'hi' ? 'एक साथ' : 'Overlap'}` : ''}
                  </span>
                )}

                {latestTurn && pipelineStage === 'ready' && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold min-w-0 truncate tabular-nums ${
                      latestTurn.adapter === 'gemini'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                        : latestTurn.adapter === 'free_api'
                          ? 'bg-indigo-500/20 text-indigo-300 border-indigo-400/50'
                          : 'bg-slate-700/60 text-slate-200 border-slate-600/80'
                    }`}
                  >
                    {latestTurn.adapter === 'gemini'
                      ? t.oneToOne.liveGeminiAi
                      : latestTurn.adapter === 'free_api'
                        ? t.oneToOne.freeApi
                        : t.oneToOne.phrasebook}
                    {lastAdapter === latestTurn.adapter && lastLatencyMs !== null
                      ? ` • ${lastLatencyMs}ms`
                      : ''}
                  </span>
                )}

                {latestTurn && (
                  <span
                    data-testid="live-voice-badge"
                    className="hidden xs:inline-flex items-center gap-1 rounded-full vb-subtle px-2 py-0.5 text-[10px] font-semibold vb-text-secondary truncate tabular-nums"
                  >
                    {(() => {
                      const eff =
                        latestTurn.spokenVoiceGender && latestTurn.spokenVoiceGender !== 'unknown'
                          ? latestTurn.spokenVoiceGender
                          : resolveEffectiveGender(
                              settings.voiceGenderPreference,
                              latestTurn.detectedVoiceGender ?? 'unknown'
                            );
                      const gLabel = eff === 'male' ? 'M' : eff === 'female' ? 'F' : 'Auto';
                      const r = latestTurn.spokenRate ?? settings.ttsRate;
                      return `${gLabel} • ${r === 1 ? '1.0' : r.toFixed(2).replace(/0$/, '')}×`;
                    })()}
                  </span>
                )}
              </div>

              {status === 'speaking' && (
                <button
                  type="button"
                  onClick={handleStopAudio}
                  className="h-6 px-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  Stop
                </button>
              )}
            </div>

            {/* Centered Translated Text + Compact Original (streams live tokens < 1s) */}
            <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center px-1 overflow-y-auto">
              {streamingText ? (
                <p
                  data-testid="streaming-output"
                  className={`text-2xl sm:text-3xl font-bold leading-relaxed break-words ${
                    DEVANAGARI_RE.test(streamingText) ? 'font-devanagari' : ''
                  }`}
                >
                  {streamingText}
                  <span
                    aria-hidden="true"
                    className="inline-block w-1.5 h-5 ml-1 bg-teal-400 animate-pulse align-middle rounded-sm"
                  />
                </p>
              ) : pipelineStage === 'listening' ? (
                <div className="space-y-1.5">
                  <p
                    className={`text-xl sm:text-2xl font-bold leading-relaxed text-teal-300 ${
                      uiLang === 'hi' ? 'font-devanagari' : ''
                    }`}
                  >
                    {uiLang === 'hi' ? 'सुन रहे हैं... आराम से बोलें' : 'Listening... speak naturally'}
                  </p>
                  <p
                    className={`text-xs vb-text-muted leading-relaxed ${
                      uiLang === 'hi' ? 'font-devanagari' : ''
                    }`}
                  >
                    {uiLang === 'hi'
                      ? 'बोलना पूरा होने पर नीचे दबाएँ'
                      : 'Tap Translate below when finished'}
                  </p>
                </div>
              ) : pipelineStage === 'uploading' || pipelineStage === 'translating' ? (
                <div className="space-y-1.5">
                  <Loader2 className="w-6 h-6 text-indigo-400 animate-spin mx-auto" />
                  <p
                    className={`text-lg sm:text-xl font-bold leading-relaxed vb-text-secondary ${
                      uiLang === 'hi' ? 'font-devanagari' : ''
                    }`}
                  >
                    {pipelineStage === 'uploading'
                      ? t.oneToOne.uploadingAudio
                      : t.oneToOne.translatingDots}
                  </p>
                </div>
              ) : settings.autoTranslateOnPause && interimText ? (
                <p
                  className={`text-xl font-bold leading-relaxed break-words opacity-90 ${
                    DEVANAGARI_RE.test(interimText) ? 'font-devanagari' : ''
                  }`}
                >
                  {interimText}
                </p>
              ) : latestTurn ? (
                <>
                  <p
                    className={`text-2xl sm:text-3xl font-bold leading-relaxed break-words ${
                      DEVANAGARI_RE.test(latestTurn.translatedText) ? 'font-devanagari' : ''
                    }`}
                  >
                    {latestTurn.translatedText}
                  </p>
                  <p
                    className={`text-xs vb-text-secondary mt-1.5 line-clamp-2 leading-relaxed break-words ${
                      DEVANAGARI_RE.test(latestTurn.sourceText) ? 'font-devanagari' : ''
                    }`}
                  >
                    {latestTurn.sourceText}
                  </p>
                </>
              ) : (
                <div className="space-y-1.5">
                  <p
                    className={`text-2xl font-bold leading-relaxed ${
                      uiLang === 'hi' ? 'font-devanagari' : ''
                    }`}
                  >
                    {t.oneToOne.readyTitle}
                  </p>
                  <p
                    className={`text-xs vb-text-muted leading-relaxed max-w-xs mx-auto ${
                      uiLang === 'hi' ? 'font-devanagari' : ''
                    }`}
                  >
                    {t.oneToOne.readyHint}
                  </p>
                </div>
              )}
            </div>

            {/* Compact Card Action Buttons (h-8/h-9 text-xs) */}
            <div className="grid grid-cols-3 gap-1.5 shrink-0">
              <button
                type="button"
                disabled={!latestTurn}
                onClick={() =>
                  latestTurn &&
                  speakText(
                    latestTurn.translatedText,
                    latestTurn.targetLocale,
                    true,
                    latestTurn.spokenVoiceGender ?? latestTurn.detectedVoiceGender,
                    Math.abs(settings.ttsRate - 1.0) >= 0.01
                      ? settings.ttsRate
                      : (latestTurn.spokenRate ?? settings.ttsRate)
                  )
                }
                className="h-9 rounded-lg vb-card hover:border-teal-400 disabled:opacity-40 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-teal-400" />
                {t.oneToOne.replay}
              </button>

              <button
                type="button"
                disabled={!latestTurn}
                onClick={() =>
                  latestTurn && void handleCopy(latestTurn.id, latestTurn.translatedText)
                }
                className="h-9 rounded-lg vb-card hover:border-teal-400 disabled:opacity-40 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {latestTurn && copiedId === latestTurn.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    {t.oneToOne.copied}
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 vb-text-secondary" />
                    {t.oneToOne.copy}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setCardFlipped((f) => !f)}
                aria-pressed={cardFlipped}
                className={`h-9 rounded-lg font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer border ${
                  cardFlipped
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'vb-card hover:border-amber-400 border-transparent'
                }`}
              >
                <RotateCw className="w-3.5 h-3.5" />
                {cardFlipped ? t.oneToOne.unflip : t.oneToOne.flip180}
              </button>
            </div>
          </section>
        )}
      </main>

      {/* =================================================================
          ROW 4: PRIMARY TAP-TO-TALK MIC CONTROL (1:1 Family Chat)
          (Voice gender & speed are derived automatically per speaker and editable in Settings)
         ================================================================= */}
      {appMode === 'face_to_face' && (
        <div className="shrink-0 w-full max-w-full min-w-0 flex flex-col gap-1.5">
          {/* Compact Auto | EN | हिंदी override pill + Auto-Send (2s pause) toggle */}
          <div className="h-7 w-full max-w-full min-w-0 flex items-center justify-between gap-1.5">
            <div
              role="group"
              aria-label="Speech direction"
              className="inline-flex items-center p-0.5 rounded-lg vb-subtle shrink-0 h-7"
            >
              {(
                [
                  { id: 'auto', label: 'Auto', devanagari: false },
                  { id: 'en_to_hi', label: 'EN', devanagari: false },
                  { id: 'hi_to_en', label: 'हिंदी', devanagari: true },
                ] as const
              ).map((opt) => {
                const active = oneToOneDirection === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setOneToOneDirection(opt.id)}
                    className={`h-6 px-2.5 rounded-md text-[10.5px] font-extrabold cursor-pointer inline-flex items-center justify-center ${
                      opt.devanagari ? 'font-devanagari leading-relaxed' : ''
                    } ${
                      active
                        ? opt.id === 'hi_to_en'
                          ? 'bg-amber-500 text-slate-950 shadow-sm'
                          : 'bg-teal-500 text-slate-950 shadow-sm'
                        : 'vb-text-secondary hover:text-teal-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.autoTranslateOnPause}
              onClick={() => {
                const next = !settings.autoTranslateOnPause;
                updateSettings({ autoTranslateOnPause: next });
                liveMicRecorderRef.current?.setAutoSendOnSilenceMs(next ? 2000 : null);
              }}
              className={`h-7 px-2.5 rounded-lg text-[10.5px] font-bold border inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                settings.autoTranslateOnPause
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                  : 'vb-subtle vb-text-secondary border-transparent hover:border-slate-500'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-1.5 h-1.5 rounded-full ${
                  settings.autoTranslateOnPause ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
              />
              <span className="whitespace-nowrap">
                {t.oneToOne.autoSend2s}: {settings.autoTranslateOnPause ? t.oneToOne.on : t.oneToOne.off}
              </span>
            </button>
          </div>

          {/* Single Big High-Contrast Tap-to-Talk Mic Button + Live RMS Volume Waveform */}
          <div className="h-14 w-full max-w-full min-w-0 flex items-center gap-1.5">
            <div className="relative flex-1 h-14 min-w-0">
              {(pipelineStage === 'listening' || isListeningAny) && (
                <span
                  aria-hidden="true"
                  className="vb-mic-pulse respect-motion pointer-events-none absolute inset-0 rounded-2xl border-2 border-rose-400"
                />
              )}
              <button
                type="button"
                disabled={pipelineStage === 'uploading' || pipelineStage === 'translating'}
                onClick={() => void handleToggleOneToOneAutoMic()}
                aria-pressed={pipelineStage === 'listening' || isListeningAny}
                className={`relative w-full h-14 rounded-2xl px-3 flex items-center justify-center gap-2 text-sm sm:text-base font-extrabold shadow-md cursor-pointer disabled:opacity-75 ${
                  pipelineStage === 'listening' || isListeningAny
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : pipelineStage === 'uploading' || pipelineStage === 'translating'
                      ? 'bg-indigo-600 text-white'
                      : oneToOneDirection === 'hi_to_en'
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        : 'bg-teal-500 hover:bg-teal-400 text-slate-950'
                }`}
              >
                {pipelineStage === 'uploading' || pipelineStage === 'translating' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span className="truncate font-devanagari leading-relaxed">
                      {pipelineStage === 'uploading'
                        ? t.oneToOne.uploadingAudio
                        : t.oneToOne.translatingDots}
                    </span>
                  </>
                ) : pipelineStage === 'listening' || isListeningAny ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-full bg-white animate-pulse shrink-0"
                    />
                    <span className="truncate font-devanagari leading-relaxed">
                      {t.oneToOne.listeningTapTranslate}
                    </span>
                    {/* Live RMS Volume Bar / Waveform */}
                    <span
                      aria-label="Live microphone level"
                      className="inline-flex items-end gap-0.5 h-4 shrink-0"
                    >
                      {[0.45, 0.85, 1, 0.75, 0.5].map((weight, idx) => {
                        const pct = Math.max(
                          22,
                          Math.min(100, Math.round((liveMicLevel * weight * 100) + 18))
                        );
                        return (
                          <span
                            key={idx}
                            style={{ height: `${pct}%` }}
                            className="w-1 rounded-full bg-white/95 transition-all duration-75"
                          />
                        );
                      })}
                    </span>
                  </>
                ) : (
                  <>
                    <Mic className="w-5 h-5 shrink-0" />
                    <span className="truncate font-devanagari leading-relaxed">
                      {oneToOneDirection === 'en_to_hi'
                        ? t.oneToOne.speakEnglish
                        : oneToOneDirection === 'hi_to_en'
                          ? t.oneToOne.speakHindi
                          : t.oneToOne.speakAuto}
                    </span>
                  </>
                )}
              </button>
            </div>

            {(pipelineStage === 'listening' || isListeningAny) && (
              <button
                type="button"
                onClick={handleCancelBuffer}
                aria-label={t.oneToOne.cancel}
                title={t.oneToOne.cancel}
                className="h-14 w-12 shrink-0 rounded-2xl vb-card hover:bg-rose-500/20 hover:text-rose-300 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* =================================================================
          ROW 6: COMPACT BOTTOM DOCK (h-10: Voice Note + Type + Go + Phrases + History)
         ================================================================= */}
      {appMode === 'face_to_face' && (
        <form
          onSubmit={(e) => void handleTypedSubmit(e)}
          className="h-10 shrink-0 w-full max-w-full min-w-0 flex items-center gap-1.5"
        >
          <button
            type="button"
            disabled={audioBusy}
            onClick={() => chatAudioInputRef.current?.click()}
            aria-label={t.oneToOne.uploadVoiceNote}
            title={t.oneToOne.uploadVoiceNote}
            className="h-10 w-10 rounded-xl vb-card vb-text-secondary hover:border-indigo-400 hover:text-indigo-300 disabled:opacity-45 inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            {audioBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
          </button>
          <input
            ref={chatAudioInputRef}
            type="file"
            accept=".mp3,.wav,.m4a,.ogg,.opus,.webm,audio/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                setAppMode('phone_call');
                void handleUploadAudio(file);
              }
              if (chatAudioInputRef.current) {
                chatAudioInputRef.current.value = '';
              }
            }}
            className="hidden"
          />
          <input
            type="text"
            value={typedInput}
            onChange={(e) => setTypedInput(e.target.value)}
            placeholder={t.oneToOne.typePlaceholder}
            aria-label={t.oneToOne.typeAria}
            className="flex-1 min-w-0 h-10 rounded-xl vb-card px-2.5 sm:px-3 text-base sm:text-sm placeholder:text-slate-400 focus:border-teal-500 outline-none"
          />
          <button
            type="submit"
            disabled={!typedInput.trim() || isTranslating}
            aria-label={t.oneToOne.translateAria}
            className="h-10 w-10 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-45 text-slate-950 inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            {isTranslating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setOpenSheet((s) => (s === 'phrases' ? 'none' : 'phrases'))}
            aria-label={t.oneToOne.phrasesTitle}
            title={t.oneToOne.phrasesTitle}
            className={`h-10 w-10 rounded-xl inline-flex items-center justify-center border shrink-0 cursor-pointer ${
              openSheet === 'phrases'
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'vb-card vb-text-secondary hover:border-amber-400/60'
            }`}
          >
            <BookOpen className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setOpenSheet((s) => (s === 'history' ? 'none' : 'history'))}
            aria-label={`${t.oneToOne.historyTitle} (${turns.length})`}
            title={`${t.oneToOne.historyTitle} (${turns.length})`}
            className={`relative h-10 w-10 rounded-xl inline-flex items-center justify-center border shrink-0 cursor-pointer ${
              openSheet === 'history'
                ? 'bg-teal-500/20 border-teal-400 text-teal-300'
                : 'vb-card vb-text-secondary hover:border-teal-400/60'
            }`}
          >
            <History className="w-4 h-4" />
            {turns.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-teal-500 text-slate-950 text-[9px] font-extrabold inline-flex items-center justify-center tabular-nums">
                {turns.length > 99 ? '99' : turns.length}
              </span>
            )}
          </button>
        </form>
      )}

      {/* =================================================================
          MICRO FOOTER (1 compact line, never pushes viewport)
         ================================================================= */}
      <footer
        className={`shrink-0 w-full max-w-full min-w-0 overflow-hidden flex items-center justify-center gap-1.5 text-[9.5px] sm:text-[10px] vb-text-muted leading-relaxed py-0.5 ${
          uiLang === 'hi' ? 'font-devanagari' : ''
        }`}
      >
        <span className="truncate text-center">{t.app.footerDisclaimer}</span>
        {adminDeviceEnrolled && (
          <button
            type="button"
            onClick={handleOpenAdmin}
            className="shrink-0 hover:text-teal-400 cursor-pointer"
            aria-label="Open admin console"
          >
            Admin
          </button>
        )}
      </footer>

      {/* FLOATING NON-BLOCKING PWA UPDATE PILL (above bottom dock, never blocks top header controls) */}
      {swUpdateAvailable && (
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 h-7 px-2.5 rounded-full bg-teal-500 hover:bg-teal-400 text-slate-950 text-[10px] font-extrabold shadow-xl cursor-pointer inline-flex items-center gap-1"
        >
          <RotateCw className="w-3 h-3" />
          {t.app.updateRefresh}
        </button>
      )}

      {/* =================================================================
          SLIDE-UP BOTTOM SHEET: QUICK PHRASES
         ================================================================= */}
      {openSheet === 'phrases' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick phrases sheet"
          className="fixed inset-0 z-50 bg-slate-950/75 sm:backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenSheet('none');
          }}
        >
          <div className="vb-card w-full sm:max-w-lg max-h-[80dvh] rounded-t-3xl sm:rounded-3xl p-4 flex flex-col gap-3 shadow-2xl border border-slate-600/60">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 font-extrabold text-sm font-devanagari leading-relaxed">
                <BookOpen className="w-4 h-4 text-amber-400 shrink-0" />
                {t.oneToOne.phrasesTitle} (हिंदी / CG)
              </div>
              <button
                type="button"
                onClick={() => setOpenSheet('none')}
                aria-label="Close phrases"
                className="h-9 w-9 rounded-xl vb-subtle inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 shrink-0">
              {FAMILY_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setPhraseCategory(cat)}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    phraseCategory === cat
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'vb-subtle vb-text-secondary border-transparent'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-0.5">
              {filteredPhrases.map((phrase) => (
                <button
                  key={phrase.id}
                  type="button"
                  onClick={() => void handleTapPhrase(phrase.en)}
                  className="vb-subtle hover:border-amber-400/60 rounded-xl p-3 text-left space-y-1 cursor-pointer"
                >
                  <div className="text-sm font-bold font-devanagari leading-relaxed break-words">
                    {phrase.emoji ? `${phrase.emoji} ` : ''}
                    {phrase.local}
                  </div>
                  {phrase.localAlt && (
                    <div className="text-xs font-semibold text-amber-300/90 font-devanagari leading-relaxed break-words">
                      CG: {phrase.localAlt}
                    </div>
                  )}
                  <div className="text-xs vb-text-muted break-words">{phrase.en}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          SLIDE-UP BOTTOM SHEET: HISTORY
         ================================================================= */}
      {openSheet === 'history' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Translation history sheet"
          className="fixed inset-0 z-50 bg-slate-950/75 sm:backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenSheet('none');
          }}
        >
          <div className="vb-card w-full sm:max-w-lg max-h-[80dvh] rounded-t-3xl sm:rounded-3xl p-4 flex flex-col gap-3 shadow-2xl border border-slate-600/60">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 font-extrabold text-sm tabular-nums">
                <History className="w-4 h-4 text-teal-400" />
                History ({turns.length})
              </div>
              <div className="flex items-center gap-1.5">
                {turns.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className="h-9 px-2.5 rounded-xl vb-subtle hover:text-rose-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpenSheet('none')}
                  aria-label="Close history"
                  className="h-9 w-9 rounded-xl vb-subtle inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
              {turns.length === 0 ? (
                <p className="text-sm vb-text-muted py-6 text-center">
                  Your recent translations will appear here automatically.
                </p>
              ) : (
                turns.map((turn) => (
                  <article
                    key={turn.id}
                    className={`vb-subtle rounded-xl p-3 border-l-4 space-y-1 ${
                      turn.speaker === 'en' ? 'border-l-teal-400' : 'border-l-amber-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] vb-text-muted tabular-nums">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full font-extrabold border ${
                            DEVANAGARI_RE.test(turn.speakerLabel ?? '') || uiLang === 'hi'
                              ? 'font-devanagari leading-relaxed'
                              : ''
                          } ${
                            turn.overlap
                              ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                              : 'bg-violet-500/15 text-violet-200 border-violet-400/40'
                          }`}
                        >
                          {turn.speakerLabel || (uiLang === 'hi' ? 'मेहमान' : 'Guest')}
                          {turn.overlap ? ` • ${uiLang === 'hi' ? 'एक साथ' : 'Overlap'}` : ''}
                        </span>
                        <span
                          className={`font-bold ${
                            turn.speaker === 'en' ? 'text-teal-400' : 'text-amber-400'
                          }`}
                        >
                          {turn.sourceLocale} → {turn.targetLocale}
                        </span>
                      </div>
                      <span className="shrink-0">
                        {new Date(turn.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p
                      className={`text-sm font-bold leading-relaxed break-words ${
                        DEVANAGARI_RE.test(turn.translatedText) ? 'font-devanagari' : ''
                      }`}
                    >
                      {turn.translatedText}
                    </p>
                    <p
                      className={`text-xs vb-text-secondary leading-relaxed break-words ${
                        DEVANAGARI_RE.test(turn.sourceText) ? 'font-devanagari' : ''
                      }`}
                    >
                      {turn.sourceText}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          speakText(
                            turn.translatedText,
                            turn.targetLocale,
                            true,
                            turn.spokenVoiceGender ?? turn.detectedVoiceGender,
                            Math.abs(settings.ttsRate - 1.0) >= 0.01
                              ? settings.ttsRate
                              : (turn.spokenRate ?? settings.ttsRate)
                          )
                        }
                        className="h-8 inline-flex items-center gap-1 rounded-lg vb-card px-2.5 text-xs font-semibold cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-teal-400" />
                        Replay
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopy(turn.id, turn.translatedText)}
                        className="h-8 inline-flex items-center gap-1 rounded-lg vb-card px-2.5 text-xs font-semibold cursor-pointer"
                      >
                        {copiedId === turn.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 vb-text-muted" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          COMPACT SETTINGS MODAL (BYOK Gemini Key, Voice, Diagnostics, Security)
         ================================================================= */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="VBridge settings"
          className="fixed inset-0 z-50 bg-slate-950/80 sm:backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsOpen(false);
          }}
        >
          <div className="vb-card w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 space-y-5 shadow-2xl border border-slate-600/80">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Settings className="w-5 h-5 text-teal-400" />
                <h2 className="text-lg font-extrabold">Settings</h2>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl vb-subtle hover:border-teal-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* AI Engine Status (Users/Guests) vs. Admin AI Override (Master Admin only) */}
            {isMasterAdmin ? (
              <div className="space-y-3 rounded-2xl border border-indigo-500/35 bg-indigo-500/5 p-3.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label
                    htmlFor="modal-gemini-key"
                    className="text-xs font-bold uppercase tracking-wider text-indigo-300 inline-flex items-center gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                    Admin AI Override ({MASTER_ADMIN_USERNAME})
                  </label>
                  <span className="text-[11px] font-semibold vb-text-muted">
                    {settings.geminiApiKey.trim()
                      ? 'Local override active'
                      : 'Using server key (/api/translate)'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      id="modal-gemini-key"
                      type={showKey ? 'text' : 'password'}
                      value={settings.geminiApiKey}
                      onChange={(e) => {
                        setKeyTestMsg(null);
                        updateSettings({ geminiApiKey: e.target.value });
                      }}
                      placeholder="AIza... (optional admin override)"
                      autoComplete="off"
                      className="w-full min-h-[46px] rounded-xl vb-subtle pl-3.5 pr-11 text-xs font-mono outline-none focus:border-teal-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      aria-label={showKey ? 'Hide key' : 'Show key'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg vb-text-muted cursor-pointer"
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={!settings.geminiApiKey.trim() || testingKey}
                    onClick={() => void handleTestKey()}
                    className="min-h-[46px] px-4 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:opacity-45 text-slate-950 font-extrabold text-xs cursor-pointer shrink-0"
                  >
                    {testingKey ? 'Testing...' : 'Test'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  {keyTestMsg ? (
                    <p
                      className={`text-xs font-semibold ${
                        keyTestMsg.ok ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {keyTestMsg.text}
                    </p>
                  ) : (
                    <span className="text-[11px] vb-text-muted">
                      Leave empty to route via Vercel server key.
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!settings.geminiApiKey.trim()}
                    onClick={() => {
                      updateSettings({ geminiApiKey: '' });
                      setShowKey(false);
                      setKeyTestMsg({
                        ok: true,
                        text: 'Local override cleared. Using server key (/api/translate).',
                      });
                    }}
                    className="min-h-[34px] px-2.5 rounded-lg vb-subtle hover:border-rose-400/70 disabled:opacity-40 text-[11px] font-bold text-rose-400 inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Local Override
                  </button>
                </div>

                <CustomDropdown
                  label="Gemini Model"
                  value={settings.geminiModel}
                  options={MODEL_OPTIONS}
                  onChange={(model) => updateSettings({ geminiModel: model })}
                />

                {/* Admin-Controlled Optional Invite / Access Code Gate */}
                <div className="pt-2 border-t border-indigo-500/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="admin-access-code"
                      className="text-[11px] font-bold uppercase tracking-wider text-indigo-300"
                    >
                      Invite Access Code (Optional)
                    </label>
                    <span className="text-[10px] font-semibold vb-text-muted">
                      {getEnvAccessCode()
                        ? 'Locked via VITE_ACCESS_CODE'
                        : getAdminAccessCode()
                          ? 'Active on device'
                          : 'Disabled (open)'}
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      id="admin-access-code"
                      type="text"
                      value={adminAccessDraft}
                      disabled={Boolean(getEnvAccessCode())}
                      onChange={(e) => setAdminAccessDraft(e.target.value)}
                      placeholder="Leave empty to disable"
                      className="flex-1 min-w-0 h-9 rounded-lg vb-subtle px-2.5 text-base sm:text-xs outline-none focus:border-teal-500 disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={Boolean(getEnvAccessCode())}
                      onClick={() => {
                        setAdminAccessCode(adminAccessDraft);
                        setAccessUnlocked(isAccessCodeUnlocked());
                      }}
                      className="h-9 px-3 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-45 text-white font-bold text-xs cursor-pointer shrink-0"
                    >
                      Save
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                data-testid="server-ai-status-pill"
                className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-emerald-400"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
                <span>Live AI Translation Active (Managed by Server)</span>
              </div>
            )}

            {/* Family Speaker Profiles (Reusable 1-Line Voice / Typed Setup — Zero-Enrollment) */}
            <div className="vb-subtle rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-violet-400" />
                  {uiLang === 'hi' ? 'परिवार के वक्ता' : 'Family Speaker Profiles'}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={addingSpeakerStage === 'processing'}
                    onClick={() => void handleToggleAddSpeakerVoice()}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                      addingSpeakerStage === 'listening'
                        ? 'bg-rose-600 text-white'
                        : 'bg-teal-500 hover:bg-teal-400 text-slate-950'
                    }`}
                  >
                    {addingSpeakerStage === 'processing' ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Mic className="w-3 h-3" />
                    )}
                    <span>
                      {addingSpeakerStage === 'listening'
                        ? uiLang === 'hi'
                          ? 'रोकें और सहेजें'
                          : 'Tap to save'
                        : uiLang === 'hi'
                          ? '+ बोलकर जोड़ें'
                          : '+ Add by voice'}
                    </span>
                  </button>
                  {addingSpeakerStage === 'listening' && (
                    <button
                      type="button"
                      onClick={handleCancelAddSpeakerVoice}
                      aria-label={t.oneToOne.cancel}
                      className="h-7 w-7 rounded-lg vb-card hover:text-rose-300 inline-flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {roomSeats.map((seat) => {
                  const isCustom = seat.id.startsWith('spk-');
                  return (
                    <span
                      key={seat.id}
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full vb-card text-[11px] font-bold tabular-nums"
                    >
                      <span className={DEVANAGARI_RE.test(seat.name) ? 'font-devanagari leading-relaxed' : ''}>
                        {seat.name}
                      </span>
                      <span className="text-[10px] vb-text-muted">
                        {seat.ttsRate.toFixed(2)}×{seat.isElder ? ' • elder' : ''}
                      </span>
                      {isCustom && (
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomSpeaker(seat.id)}
                          aria-label={`Remove ${seat.name}`}
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const cleaned = settingsAddDraft.trim();
                  if (!cleaned) return;
                  handleAddSpeakerFromIntro(cleaned);
                  setSettingsAddDraft('');
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  maxLength={28}
                  value={settingsAddDraft}
                  onChange={(e) => setSettingsAddDraft(e.target.value)}
                  placeholder={
                    uiLang === 'hi'
                      ? 'या लिखें (जैसे ईशा की मम्मी, दादाजी, नानाजी)...'
                      : 'Or type "I am Isha\'s Mummy", "Dadaji", "Nanaji"...'
                  }
                  className="flex-1 min-w-0 h-8 rounded-lg vb-card px-2.5 text-base sm:text-xs outline-none focus:border-teal-400"
                />
                <button
                  type="submit"
                  disabled={!settingsAddDraft.trim()}
                  className="h-8 px-2.5 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{uiLang === 'hi' ? 'जोड़ें' : 'Add'}</span>
                </button>
              </form>

              {addSpeakerStatusMsg && (
                <p className="text-[11px] font-semibold text-amber-300 leading-relaxed">
                  {addSpeakerStatusMsg}
                </p>
              )}

              <div className="pt-1.5 border-t border-slate-700/40 flex items-center justify-between gap-2 flex-wrap text-[10.5px]">
                <button
                  type="button"
                  role="switch"
                  aria-checked={roomVoiceHintsEnabled}
                  onClick={handleToggleRoomVoiceHints}
                  className={`h-6 px-2 rounded-md border font-bold inline-flex items-center gap-1 cursor-pointer ${
                    roomVoiceHintsEnabled
                      ? 'bg-indigo-500/20 text-indigo-300 border-indigo-400/45'
                      : 'vb-card vb-text-muted border-transparent'
                  }`}
                >
                  <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  <span>
                    {roomVoiceHintsEnabled
                      ? uiLang === 'hi'
                        ? 'आवाज़ संकेत: चालू (सिर्फ़ अभी)'
                        : 'Voice hints: On (this session)'
                      : uiLang === 'hi'
                        ? 'बिना वॉइस सेव • मेहमान डिफ़ॉल्ट'
                        : 'Zero-enrollment • Guest default'}
                  </span>
                </button>
                {(roomVoiceHintsEnabled || Object.keys(roomVoiceHints).length > 0) && (
                  <button
                    type="button"
                    onClick={handleForgetRoomVoiceData}
                    className="h-6 px-2 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-400/40 font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{uiLang === 'hi' ? 'आवाज़ डेटा मिटाएँ' : 'Forget voice data'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Speech Voice Gender, Speed & Toggles (Auto by default, editable here) */}
            <div className="space-y-3">
              <div className="vb-subtle rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-bold">
                  <span>Voice Gender (Auto by default)</span>
                  <div className="inline-flex items-center gap-1" role="group" aria-label="Voice gender preference">
                    {(
                      [
                        { value: 'auto', label: t.oneToOne.voiceAuto },
                        { value: 'male', label: t.oneToOne.voiceMale },
                        { value: 'female', label: t.oneToOne.voiceFemale },
                      ] as Array<{ value: VoiceGenderPreference; label: string }>
                    ).map((opt) => {
                      const active = settings.voiceGenderPreference === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateSettings({ voiceGenderPreference: opt.value })}
                          className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                            active
                              ? 'bg-teal-500 text-slate-950 border-teal-400'
                              : 'vb-card vb-text-secondary border-transparent hover:border-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="vb-subtle rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-bold tabular-nums">
                  <span>Voice Speed (TTS)</span>
                  <div className="inline-flex items-center gap-1" role="group" aria-label="Playback speed presets">
                    {(
                      [
                        { rate: 0.85, label: '0.85×' },
                        { rate: 1.0, label: '1.0×' },
                        { rate: 1.15, label: '1.15×' },
                      ] as const
                    ).map((opt) => {
                      const active = Math.abs(settings.ttsRate - opt.rate) < 0.03;
                      return (
                        <button
                          key={opt.rate}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateSettings({ ttsRate: opt.rate })}
                          className={`h-6 px-2 rounded-md text-[10.5px] font-bold border cursor-pointer ${
                            active
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'vb-card vb-text-secondary border-transparent hover:border-slate-500'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                    <span className="text-teal-400 ml-1">{settings.ttsRate.toFixed(2)}×</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={0.8}
                  max={1.3}
                  step={0.05}
                  value={settings.ttsRate}
                  onChange={(e) => updateSettings({ ttsRate: Number(e.target.value) })}
                  className="w-full accent-teal-500 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoSpeak}
                  onClick={() => updateSettings({ autoSpeak: !settings.autoSpeak })}
                  className="min-h-[48px] vb-subtle rounded-xl px-3 flex items-center justify-between text-xs font-bold cursor-pointer"
                >
                  <span>Auto-Speak</span>
                  <span className={settings.autoSpeak ? 'text-teal-400' : 'vb-text-muted'}>
                    {settings.autoSpeak ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.echoGuardEnabled}
                  onClick={() => updateSettings({ echoGuardEnabled: !settings.echoGuardEnabled })}
                  className="min-h-[48px] vb-subtle rounded-xl px-3 flex items-center justify-between text-xs font-bold cursor-pointer"
                >
                  <span>Echo Guard</span>
                  <span className={settings.echoGuardEnabled ? 'text-teal-400' : 'vb-text-muted'}>
                    {settings.echoGuardEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoTranslateOnPause}
                  onClick={() =>
                    updateSettings({ autoTranslateOnPause: !settings.autoTranslateOnPause })
                  }
                  className="col-span-2 min-h-[48px] vb-subtle rounded-xl px-3 flex items-center justify-between text-xs font-bold cursor-pointer"
                >
                  <span>Auto-Translate on Pause (off = long speech buffer)</span>
                  <span
                    className={settings.autoTranslateOnPause ? 'text-teal-400' : 'vb-text-muted'}
                  >
                    {settings.autoTranslateOnPause ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            </div>

            {/* Accent Diagnostics */}
            <div className="vb-subtle rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between font-bold">
                <span>Accent Diagnostics</span>
                <button
                  type="button"
                  onClick={() => {
                    const ok = ttsService.unlockAudio(true);
                    setAudioUnlocked(ok);
                  }}
                  className="text-amber-400 hover:underline cursor-pointer"
                >
                  Test Audio Unlock
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 vb-text-secondary">
                <div>
                  <span className="vb-text-muted block">English STT/TTS</span>
                  <span className="font-semibold">{resolvedEnglishLocale}</span>
                </div>
                <div>
                  <span className="vb-text-muted block">Status</span>
                  <span className="font-semibold">
                    {online ? 'Online' : 'Offline'} • {audioUnlocked ? 'Audio Ready' : 'Tap to Unlock'}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="vb-text-muted block">
                    Matched English Voice ({matchingEnglishVoices.length} available)
                  </span>
                  <span className="font-semibold break-words">
                    {bestEnVoice
                      ? `${bestEnVoice.name} (${bestEnVoice.lang})`
                      : 'System fallback voice'}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="vb-text-muted block">Matched Hindi Voice (hi-IN)</span>
                  <span className="font-semibold break-words">
                    {bestHiVoice
                      ? `${bestHiVoice.name} (${bestHiVoice.lang})`
                      : 'System fallback voice'}
                  </span>
                </div>
              </div>
            </div>

            <AccountSecurityPanel
              user={currentUser}
              onUserUpdated={(updated) => setCurrentUser(updated)}
              onLogout={handleUserLogout}
            />

            {/* Report an Issue / Feedback Row + Version & Studio Credit */}
            <div className="pt-2 border-t border-slate-700/60 flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setReportIssueOpen(true);
                }}
                className="font-bold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer text-left"
              >
                {uiLang === 'hi' ? 'समस्या / सुझाव भेजें' : 'Report an Issue / Feedback'}
              </button>
              <span className="text-[10.5px] vb-text-muted tabular-nums shrink-0">
                {APP_VERSION} • SUM &amp; SAN LAB
              </span>
            </div>
          </div>
        </div>
      )}
      <OnboardingGuideModal
        open={welcomeGuideOpen}
        onClose={handleCloseWelcomeGuide}
        onOpenReportIssue={() => {
          handleCloseWelcomeGuide();
          setReportIssueOpen(true);
        }}
      />
      <ReportIssueModal
        open={reportIssueOpen}
        onClose={() => setReportIssueOpen(false)}
        activeMode={
          appMode === 'phone_call' ? 'phone' : appMode === 'living_room' ? 'group' : 'chat'
        }
        onSubmitted={(msg) => {
          setReportToast(msg);
          setTimeout(() => setReportToast(null), 3500);
        }}
      />
      {reportToast && (
        <div
          role="status"
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-50 rounded-full bg-emerald-500 text-slate-950 px-4 py-2 text-xs font-extrabold shadow-xl whitespace-nowrap"
        >
          {reportToast}
        </div>
      )}
      <InstallShareModal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        deferredPrompt={deferredInstallPrompt}
        onTriggerAndroidInstall={handleTriggerAndroidInstall}
        isStandalone={isStandalonePwa}
        hasAccessCode={Boolean(getActiveAccessCode())}
      />
      </div>
    </div>
  );
}

export default App;
