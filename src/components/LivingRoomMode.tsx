import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Loader2,
  Mic,
  Pencil,
  Plus,
  RotateCw,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Undo2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  LocaleCode,
  PipelineStatus,
  TranscriptTurn,
  VoiceGender,
  VoiceGenderPreference,
} from '../types';
import { useLanguage } from '../contexts/LanguageContext';

export type RoomSeatId = string;

export interface RoomSeat {
  id: RoomSeatId;
  name: string;
  accent: 'amber' | 'sky' | 'teal' | 'violet';
  voiceGender: VoiceGenderPreference;
  ttsRate: number;
  preferredLocale: 'en-AU' | 'hi-IN';
  isElder?: boolean;
}

export const ROOM_ACCENT_CYCLE: Array<RoomSeat['accent']> = ['amber', 'sky', 'teal', 'violet'];

export const DEFAULT_ROOM_SEATS: Record<'en' | 'hi', RoomSeat[]> = {
  en: [
    { id: 'grandma', name: 'Grandma', accent: 'amber', voiceGender: 'female', ttsRate: 0.88, preferredLocale: 'hi-IN', isElder: true },
    { id: 'grandpa', name: 'Grandpa', accent: 'sky', voiceGender: 'male', ttsRate: 0.88, preferredLocale: 'hi-IN', isElder: true },
    { id: 'family', name: 'Family', accent: 'teal', voiceGender: 'auto', ttsRate: 0.96, preferredLocale: 'en-AU', isElder: false },
  ],
  hi: [
    { id: 'grandma', name: 'दादी', accent: 'amber', voiceGender: 'female', ttsRate: 0.88, preferredLocale: 'hi-IN', isElder: true },
    { id: 'grandpa', name: 'दादा', accent: 'sky', voiceGender: 'male', ttsRate: 0.88, preferredLocale: 'hi-IN', isElder: true },
    { id: 'family', name: 'परिवार', accent: 'teal', voiceGender: 'auto', ttsRate: 0.96, preferredLocale: 'en-AU', isElder: false },
  ],
};

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const ELDER_NAME_RE =
  /\b(dadi|dadiji|dada|dadaji|nani|naniji|nana|nanaji|grandma|grandpa|granny|granddad|amma|ammi|babuji|mataji|pitaji|baba)\b|दादी|दादा|नानी|नाना|अम्मा|बाबूजी|माताजी|पिताजी/i;
const FEMALE_KIN_RE =
  /\b(mummy|mom|mama|mother|dadi|dadiji|nani|naniji|grandma|granny|aunt|aunty|bua|mausi|chachi|didi|sister|isha|beti)\b|मम्मी|माँ|दादी|नानी|बुआ|मौसी|चाची|दीदी/i;
const MALE_KIN_RE =
  /\b(papa|dad|father|dada|dadaji|nana|nanaji|grandpa|granddad|uncle|chacha|mama|bhaiya|brother|beta|baba)\b|पापा|दादा|नाना|चाचा|मामा|भैया|बाबा/i;

/**
 * Extracts a clean speaker label from a 1-line intro (e.g. "I am Isha's Mummy",
 * "I'm Dadaji", "Nanaji", "मेरा नाम दादी है", "मैं पापा हूँ") and infers
 * elder-friendly pacing, voice gender, and locale hint with zero enrollment.
 */
export function inferSpeakerProfileFromIntro(
  rawText: string,
  options?: {
    detectedGender?: VoiceGender;
    detectedLocale?: LocaleCode;
    existingCount?: number;
  }
): Omit<RoomSeat, 'id'> {
  let cleaned = rawText
    .replace(/[.!?।,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip common English intro wrappers
  cleaned = cleaned
    .replace(/^(hi|hello|hey|namaste|नमस्ते)[,!\s]+/i, '')
    .replace(/^(my name is|i am|i'm|im|this is|call me|it's|its)\s+/i, '')
    .replace(/^(मेरा नाम|मैं|मेरा)\s+/u, '')
    .replace(/\s+(हूँ|हूं|है|बोल रही हूँ|बोल रहा हूँ|बोल रही हूं|बोल रहा हूं)$/u, '')
    .trim();

  // Keep concise (max 24 chars) and capitalize English words nicely
  if (!cleaned) {
    cleaned = 'Family Guest';
  } else if (!DEVANAGARI_RE.test(cleaned)) {
    cleaned = cleaned
      .split(' ')
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ');
  }
  cleaned = cleaned.slice(0, 24).trim();

  const isElder = ELDER_NAME_RE.test(cleaned) || ELDER_NAME_RE.test(rawText);
  let voiceGender: VoiceGenderPreference = 'auto';
  if (FEMALE_KIN_RE.test(cleaned) || FEMALE_KIN_RE.test(rawText)) {
    voiceGender = 'female';
  } else if (MALE_KIN_RE.test(cleaned) || MALE_KIN_RE.test(rawText)) {
    voiceGender = 'male';
  } else if (options?.detectedGender === 'female' || options?.detectedGender === 'male') {
    voiceGender = options.detectedGender;
  }

  const preferredLocale: 'en-AU' | 'hi-IN' =
    DEVANAGARI_RE.test(rawText) || options?.detectedLocale === 'hi-IN' || isElder
      ? 'hi-IN'
      : 'en-AU';

  const accent = ROOM_ACCENT_CYCLE[(options?.existingCount ?? 0) % ROOM_ACCENT_CYCLE.length];

  return {
    name: cleaned,
    accent,
    voiceGender,
    ttsRate: isElder ? 0.88 : 0.96,
    preferredLocale,
    isElder,
  };
}

function seatPillClasses(accent: RoomSeat['accent'], active: boolean): string {
  if (!active) {
    return 'vb-subtle vb-text-secondary border-transparent hover:border-slate-500';
  }
  switch (accent) {
    case 'amber':
      return 'bg-amber-500 text-slate-950 border-amber-400 shadow-sm';
    case 'sky':
      return 'bg-sky-500 text-slate-950 border-sky-400 shadow-sm';
    case 'teal':
      return 'bg-teal-500 text-slate-950 border-teal-400 shadow-sm';
    case 'violet':
      return 'bg-violet-500 text-white border-violet-400 shadow-sm';
  }
}

function seatBadgeClasses(accent: RoomSeat['accent']): string {
  switch (accent) {
    case 'amber':
      return 'bg-amber-500/20 text-amber-300 border-amber-400/45';
    case 'sky':
      return 'bg-sky-500/20 text-sky-300 border-sky-400/45';
    case 'teal':
      return 'bg-teal-500/20 text-teal-300 border-teal-400/45';
    case 'violet':
      return 'bg-violet-500/20 text-violet-300 border-violet-400/45';
  }
}

function seatBorderClasses(accent: RoomSeat['accent']): string {
  switch (accent) {
    case 'amber':
      return 'border-l-amber-400';
    case 'sky':
      return 'border-l-sky-400';
    case 'teal':
      return 'border-l-teal-400';
    case 'violet':
      return 'border-l-violet-400';
  }
}

interface LivingRoomModeProps {
  seats: RoomSeat[];
  activeSeatId: RoomSeatId;
  onSelectSeat: (seatId: RoomSeatId) => void;
  onRenameSeat: (seatId: RoomSeatId, nextName: string) => void;
  turns: TranscriptTurn[];
  direction: 'auto' | 'en_to_hi' | 'hi_to_en';
  onChangeDirection: (dir: 'auto' | 'en_to_hi' | 'hi_to_en') => void;
  status: PipelineStatus;
  pipelineStage: 'ready' | 'listening' | 'uploading' | 'translating';
  isListeningAny: boolean;
  isTranslating: boolean;
  liveMicLevel: number;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  onToggleMic: () => void;
  onCancelMic: () => void;
  onSubmitTyped: (text: string) => Promise<void>;
  onReplayTurn: (turn: TranscriptTurn) => void;
  onStopAudio: () => void;
  onClearRoom: () => void;
  onReassignTurn: (turnId: string, seatId: RoomSeatId) => void;
  onRestoreTurnSpeaker: (
    turnId: string,
    snapshot: { groupSpeaker?: string; speakerLabel?: string; overlap?: boolean }
  ) => void;
  voiceHintsEnabled: boolean;
  voiceHintCount: number;
  onToggleVoiceHints: () => void;
  onForgetVoiceData: () => void;
  addingSpeakerStage: 'idle' | 'listening' | 'processing';
  addSpeakerMicLevel: number;
  addSpeakerStatusMsg: string | null;
  onToggleAddSpeakerVoice: () => void;
  onCancelAddSpeakerVoice: () => void;
  onAddSpeakerTyped: (rawIntro: string) => void;
}

export const LivingRoomMode: React.FC<LivingRoomModeProps> = ({
  seats,
  activeSeatId,
  onSelectSeat,
  onRenameSeat,
  turns,
  direction,
  onChangeDirection,
  status,
  pipelineStage,
  isListeningAny,
  isTranslating,
  liveMicLevel,
  autoSpeak,
  onToggleAutoSpeak,
  onToggleMic,
  onCancelMic,
  onSubmitTyped,
  onReplayTurn,
  onStopAudio,
  onClearRoom,
  onReassignTurn,
  onRestoreTurnSpeaker,
  voiceHintsEnabled,
  voiceHintCount,
  onToggleVoiceHints,
  onForgetVoiceData,
  addingSpeakerStage,
  addSpeakerMicLevel,
  addSpeakerStatusMsg,
  onToggleAddSpeakerVoice,
  onCancelAddSpeakerVoice,
  onAddSpeakerTyped,
}) => {
  const { lang: uiLang, t } = useLanguage();
  const isHi = uiLang === 'hi';
  const feedEndRef = useRef<HTMLDivElement>(null);

  const [editingSeatId, setEditingSeatId] = useState<RoomSeatId | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [addPanelOpen, setAddPanelOpen] = useState(false);
  const [addTypedDraft, setAddTypedDraft] = useState('');
  const [flippedTurnIds, setFlippedTurnIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [roomInput, setRoomInput] = useState('');
  const [reassigningTurnId, setReassigningTurnId] = useState<string | null>(null);
  const [lastUndo, setLastUndo] = useState<{
    turnId: string;
    prevSeatId?: string;
    prevLabel?: string;
    prevOverlap?: boolean;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [voiceClearedFlash, setVoiceClearedFlash] = useState(false);
  const voiceFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeSeat = seats.find((s) => s.id === activeSeatId) ?? seats[0];
  const isListening = pipelineStage === 'listening' || isListeningAny;
  const isBusy = pipelineStage === 'uploading' || pipelineStage === 'translating';

  const prevSeatsLenRef = useRef(seats.length);
  useEffect(() => {
    if (seats.length > prevSeatsLenRef.current) {
      setAddPanelOpen(false);
      setAddTypedDraft('');
    }
    prevSeatsLenRef.current = seats.length;
  }, [seats.length]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      if (voiceFlashTimerRef.current) clearTimeout(voiceFlashTimerRef.current);
    };
  }, []);

  const startRename = (seat: RoomSeat) => {
    setEditingSeatId(seat.id);
    setRenameDraft(seat.name);
  };

  const commitRename = () => {
    if (editingSeatId) {
      const cleaned = renameDraft.trim().slice(0, 24);
      if (cleaned) {
        onRenameSeat(editingSeatId, cleaned);
      }
    }
    setEditingSeatId(null);
    setRenameDraft('');
  };

  const handleQuickReassign = (turn: TranscriptTurn, targetSeatId: RoomSeatId) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setLastUndo({
      turnId: turn.id,
      prevSeatId: turn.groupSpeaker,
      prevLabel: turn.speakerLabel,
      prevOverlap: turn.overlap,
    });
    undoTimerRef.current = setTimeout(() => {
      setLastUndo((prev) => (prev?.turnId === turn.id ? null : prev));
    }, 6500);
    onReassignTurn(turn.id, targetSeatId);
    setReassigningTurnId(null);
  };

  const handleUndoReassign = (turnId: string) => {
    if (!lastUndo || lastUndo.turnId !== turnId) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    onRestoreTurnSpeaker(turnId, {
      groupSpeaker: lastUndo.prevSeatId,
      speakerLabel: lastUndo.prevLabel,
      overlap: lastUndo.prevOverlap,
    });
    setLastUndo(null);
  };

  const handleForgetClick = () => {
    onForgetVoiceData();
    setVoiceClearedFlash(true);
    if (voiceFlashTimerRef.current) clearTimeout(voiceFlashTimerRef.current);
    voiceFlashTimerRef.current = setTimeout(() => {
      setVoiceClearedFlash(false);
    }, 2600);
  };

  const toggleFlip = (turnId: string) => {
    setFlippedTurnIds((prev) => ({ ...prev, [turnId]: !prev[turnId] }));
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

  const handleTypedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomInput.trim();
    if (!cleaned || isTranslating) return;
    setRoomInput('');
    await onSubmitTyped(cleaned);
  };

  const resolveSeatAccent = (turn: TranscriptTurn): RoomSeat['accent'] => {
    const matched = seats.find((s) => s.id === turn.groupSpeaker);
    if (matched) return matched.accent;
    return turn.speaker === 'en' ? 'teal' : 'amber';
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 w-full max-w-full min-w-0 overflow-hidden">
      {/* =================================================================
          LIVING-ROOM SEAT SELECTOR + AUDIO QUEUE CONTROLS
         ================================================================= */}
      <div className="shrink-0 vb-card rounded-2xl p-2 space-y-1.5 border border-slate-700/60">
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Users className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span
              className={`text-[11px] font-extrabold vb-text-secondary truncate ${
                isHi ? 'font-devanagari leading-relaxed' : ''
              }`}
            >
              {isHi ? 'कमरा • कौन बोल रहा है?' : 'Living Room • Who is speaking?'}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {status === 'speaking' && (
              <button
                type="button"
                onClick={onStopAudio}
                className="h-6 px-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Square className="w-2.5 h-2.5 fill-current" />
                {t.oneToOne.stop}
              </button>
            )}
            <button
              type="button"
              role="switch"
              aria-checked={autoSpeak}
              onClick={onToggleAutoSpeak}
              title={isHi ? 'एक-एक करके आवाज़ सुनाएँ' : 'Speak turns one-at-a-time'}
              className={`h-6 px-2 rounded-lg text-[10px] font-bold border inline-flex items-center gap-1 cursor-pointer ${
                autoSpeak
                  ? 'bg-teal-500/15 text-teal-300 border-teal-400/40'
                  : 'vb-subtle vb-text-muted border-transparent'
              }`}
            >
              {autoSpeak ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
              <span>{autoSpeak ? t.oneToOne.on : t.oneToOne.off}</span>
            </button>
            {turns.length > 0 && (
              <button
                type="button"
                onClick={onClearRoom}
                aria-label={isHi ? 'कमरे की बातचीत साफ़ करें' : 'Clear living room chat'}
                title={isHi ? 'साफ़ करें' : 'Clear'}
                className="h-6 w-6 rounded-lg vb-subtle hover:text-rose-300 inline-flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Dynamic Family Speaker Chips + "+ Add speaker" (1-line speech capture) */}
        {editingSeatId ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              commitRename();
            }}
            className="flex items-center gap-1.5 w-full min-w-0"
          >
            <input
              type="text"
              autoFocus
              maxLength={24}
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setEditingSeatId(null);
                  setRenameDraft('');
                }
              }}
              placeholder={
                isHi
                  ? 'नाम लिखें (जैसे ईशा की मम्मी, दादाजी, नानाजी, पापा)...'
                  : "Name (e.g. Isha's Mummy, Dadaji, Nanaji, Papa)..."
              }
              aria-label={isHi ? 'वक्ता का नाम बदलें' : 'Rename speaker'}
              className="flex-1 min-w-0 h-8 rounded-lg vb-subtle px-2.5 text-base sm:text-xs font-semibold outline-none focus:border-teal-400"
            />
            <button
              type="submit"
              aria-label={isHi ? 'सहेजें' : 'Save name'}
              className="h-8 px-2.5 rounded-lg bg-teal-500 text-slate-950 font-extrabold text-xs inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingSeatId(null);
                setRenameDraft('');
              }}
              aria-label={t.oneToOne.cancel}
              className="h-8 w-8 rounded-lg vb-subtle inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : addPanelOpen || addingSpeakerStage !== 'idle' ? (
          <div className="space-y-1.5 w-full min-w-0">
            <div className="flex items-center gap-1.5 w-full min-w-0">
              <button
                type="button"
                disabled={addingSpeakerStage === 'processing'}
                onClick={onToggleAddSpeakerVoice}
                className={`flex-1 min-w-0 h-9 px-2.5 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-70 ${
                  isHi ? 'font-devanagari leading-relaxed' : ''
                } ${
                  addingSpeakerStage === 'listening'
                    ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-sm'
                    : 'bg-teal-500 hover:bg-teal-400 text-slate-950 shadow-sm'
                }`}
              >
                {addingSpeakerStage === 'processing' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span className="truncate">
                      {isHi ? 'वक्ता पहचाना जा रहा है...' : 'Saving speaker...'}
                    </span>
                  </>
                ) : addingSpeakerStage === 'listening' ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full bg-white animate-pulse shrink-0"
                    />
                    <span className="truncate">
                      {isHi ? 'बोलें... फिर रोकने को दबाएँ' : 'Listening... tap to save'}
                    </span>
                    <span className="inline-flex items-end gap-0.5 h-3 shrink-0" aria-hidden="true">
                      {[0.5, 1, 0.7].map((w, idx) => (
                        <span
                          key={idx}
                          style={{
                            height: `${Math.max(25, Math.min(100, Math.round(addSpeakerMicLevel * w * 100 + 20)))}%`,
                          }}
                          className="w-0.5 rounded-full bg-white/95"
                        />
                      ))}
                    </span>
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {isHi
                        ? '1 लाइन बोलें: "मैं दादाजी हूँ"'
                        : 'Say 1 line: "I\'m Dadaji" / "I am Isha\'s Mummy"'}
                    </span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  onCancelAddSpeakerVoice();
                  setAddPanelOpen(false);
                  setAddTypedDraft('');
                }}
                aria-label={t.oneToOne.cancel}
                className="h-9 w-9 rounded-xl vb-subtle hover:text-rose-300 inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const cleaned = addTypedDraft.trim();
                if (!cleaned) return;
                onAddSpeakerTyped(cleaned);
                setAddTypedDraft('');
                setAddPanelOpen(false);
              }}
              className="flex items-center gap-1.5 w-full min-w-0"
            >
              <input
                type="text"
                maxLength={28}
                value={addTypedDraft}
                onChange={(e) => setAddTypedDraft(e.target.value)}
                placeholder={
                  isHi
                    ? 'या लिखें (जैसे ईशा की मम्मी, नानाजी)...'
                    : "Or type name (e.g. Isha's Mummy, Nanaji)..."
                }
                aria-label={isHi ? 'नया वक्ता लिखें' : 'Type new speaker name'}
                className="flex-1 min-w-0 h-8 rounded-lg vb-subtle px-2.5 text-base sm:text-xs font-semibold outline-none focus:border-teal-400"
              />
              <button
                type="submit"
                disabled={!addTypedDraft.trim()}
                className="h-8 px-2.5 rounded-lg vb-card hover:border-teal-400 disabled:opacity-40 text-xs font-bold shrink-0 cursor-pointer"
              >
                {isHi ? 'जोड़ें' : 'Add'}
              </button>
            </form>

            {addSpeakerStatusMsg && (
              <p
                className={`text-[10.5px] font-semibold text-amber-300 leading-relaxed ${
                  isHi ? 'font-devanagari' : ''
                }`}
              >
                {addSpeakerStatusMsg}
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1 w-full min-w-0">
            <div
              role="group"
              aria-label={isHi ? 'वक्ता चुनें' : 'Select speaker'}
              className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto pb-0.5"
            >
              {seats.map((seat) => {
                const active = seat.id === activeSeatId;
                return (
                  <button
                    key={seat.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectSeat(seat.id)}
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-extrabold border shrink-0 max-w-[132px] truncate leading-relaxed cursor-pointer ${
                      DEVANAGARI_RE.test(seat.name) ? 'font-devanagari' : ''
                    } ${seatPillClasses(seat.accent, active)}`}
                  >
                    {seat.name}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setAddPanelOpen(true)}
                className={`h-8 px-2.5 rounded-lg text-[11px] font-extrabold border border-dashed border-teal-400/55 bg-teal-500/10 hover:bg-teal-500/20 text-teal-300 inline-flex items-center gap-1 shrink-0 cursor-pointer ${
                  isHi ? 'font-devanagari leading-relaxed' : ''
                }`}
              >
                <Plus className="w-3 h-3 shrink-0" />
                <span>{isHi ? 'वक्ता जोड़ें' : 'Add speaker'}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => startRename(activeSeat)}
              aria-label={isHi ? `${activeSeat.name} का नाम बदलें` : `Rename ${activeSeat.name}`}
              title={isHi ? `${activeSeat.name} का नाम बदलें` : `Rename ${activeSeat.name}`}
              className="h-8 w-8 rounded-lg vb-subtle vb-text-secondary hover:border-teal-400 hover:text-teal-300 inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Zero-Enrollment Elder Privacy Row (Opt-in ephemeral local voice hints only) */}
        <div className="flex items-center justify-between gap-1.5 pt-0.5 text-[10px] min-w-0 flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0">
            <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
            <button
              type="button"
              role="switch"
              aria-checked={voiceHintsEnabled}
              onClick={onToggleVoiceHints}
              className={`h-5 px-2 rounded-md border font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                isHi ? 'font-devanagari leading-relaxed' : ''
              } ${
                voiceHintsEnabled
                  ? 'bg-indigo-500/20 text-indigo-300 border-indigo-400/45'
                  : 'vb-subtle vb-text-muted border-transparent hover:border-slate-500'
              }`}
              title={
                isHi
                  ? 'वैकल्पिक: केवल इस सत्र के लिए अस्थायी आवाज़ संकेत (कोई डेटा सेव नहीं)'
                  : 'Optional: temporary voice hints for this session only (never saved)'
              }
            >
              <span>
                {voiceHintsEnabled
                  ? isHi
                    ? 'आवाज़ संकेत: चालू (सिर्फ़ अभी)'
                    : 'Voice hints: On (this session)'
                  : isHi
                    ? 'बिना वॉइस सेव • संकेत बंद'
                    : 'Zero-enrollment • Voice hints off'}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {voiceClearedFlash && (
              <span
                className={`text-emerald-400 font-bold ${
                  isHi ? 'font-devanagari leading-relaxed' : ''
                }`}
              >
                {isHi ? 'आवाज़ डेटा मिटाया गया' : 'Voice data cleared'}
              </span>
            )}
            {(voiceHintsEnabled || voiceHintCount > 0) && (
              <button
                type="button"
                onClick={handleForgetClick}
                className={`h-5 px-2 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-400/40 font-bold inline-flex items-center gap-1 cursor-pointer ${
                  isHi ? 'font-devanagari leading-relaxed' : ''
                }`}
              >
                <Trash2 className="w-2.5 h-2.5" />
                <span>{isHi ? 'आवाज़ डेटा मिटाएँ' : 'Forget voice data'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* =================================================================
          SCROLLABLE LIVING-ROOM CONVERSATION FEED
         ================================================================= */}
      <section
        aria-label={isHi ? 'कमरे की बातचीत' : 'Living room conversation feed'}
        className="flex-1 min-h-0 overflow-y-auto vb-card rounded-2xl border border-slate-700/70 p-2.5 space-y-2 shadow-lg w-full max-w-full min-w-0"
      >
        {turns.length === 0 ? (
          <div className="h-full min-h-[120px] flex flex-col items-center justify-center text-center px-3 py-4 space-y-1.5">
            <Users className="w-7 h-7 text-indigo-400/80" />
            <p
              className={`text-base sm:text-lg font-extrabold leading-relaxed ${
                isHi ? 'font-devanagari' : ''
              }`}
            >
              {isHi ? 'सबके साथ आराम से बात करें' : 'Living-Room Family Talk'}
            </p>
            <p
              className={`text-xs vb-text-muted leading-relaxed max-w-xs ${
                isHi ? 'font-devanagari' : ''
              }`}
            >
              {isHi
                ? 'ऊपर दादी, दादा, परिवार या मेहमान चुनें और नीचे बोलें दबाएँ। हर आवाज़ एक-एक करके साफ़ सुनाई देगी।'
                : 'Tap Grandma, Grandpa, Family, or Guest above, then tap Speak. Voices play one-at-a-time without overlap.'}
            </p>
          </div>
        ) : (
          turns.map((turn) => {
            const accent = resolveSeatAccent(turn);
            const flipped = Boolean(flippedTurnIds[turn.id]);
            const seatLabel =
              turn.speakerLabel ||
              seats.find((s) => s.id === turn.groupSpeaker)?.name ||
              (turn.speaker === 'en' ? 'EN-AU' : 'हिंदी/CG');
            const showReassignChips = Boolean(turn.overlap) || reassigningTurnId === turn.id;
            const canUndoThisTurn = lastUndo?.turnId === turn.id;
            return (
              <article
                key={turn.id}
                className={`vb-subtle rounded-xl p-2.5 border-l-4 space-y-1.5 ${
                  turn.overlap ? 'border-l-amber-400 ring-1 ring-amber-400/35' : seatBorderClasses(accent)
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] tabular-nums">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full font-extrabold border truncate ${
                        DEVANAGARI_RE.test(seatLabel) ? 'font-devanagari leading-relaxed' : ''
                      } ${seatBadgeClasses(accent)}`}
                    >
                      {seatLabel}
                    </span>
                    {turn.overlap && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-extrabold border bg-amber-500/20 text-amber-300 border-amber-400/50 shrink-0 ${
                          isHi ? 'font-devanagari leading-relaxed' : ''
                        }`}
                        title={
                          isHi
                            ? 'एक साथ कई आवाज़ें सुनी गईं — सही वक्ता चुनें'
                            : 'Multiple voices overlapped — tap who spoke below'
                        }
                      >
                        <AlertTriangle className="w-2.5 h-2.5" />
                        <span>{isHi ? 'एक साथ आवाज़' : 'Overlap'}</span>
                      </span>
                    )}
                    <span className="vb-text-muted font-semibold truncate">
                      {turn.sourceLocale} → {turn.targetLocale}
                    </span>
                  </div>
                  <span className="vb-text-muted shrink-0">
                    {new Date(turn.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                {/* Flip only the text block 180° so action buttons remain upright & easy to tap */}
                <div className={`space-y-0.5 transition-transform ${flipped ? 'rotate-180' : ''}`}>
                  <p
                    className={`text-base sm:text-lg font-extrabold leading-relaxed break-words ${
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
                </div>

                <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onReplayTurn(turn)}
                    className="h-7 px-2 rounded-lg vb-card hover:border-teal-400 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Volume2 className="w-3 h-3 text-teal-400" />
                    <span>{t.oneToOne.replay}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(turn.id, turn.translatedText)}
                    className="h-7 px-2 rounded-lg vb-card hover:border-teal-400 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedId === turn.id ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>{t.oneToOne.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 vb-text-muted" />
                        <span>{t.oneToOne.copy}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFlip(turn.id)}
                    aria-pressed={flipped}
                    className={`h-7 px-2 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border cursor-pointer ${
                      flipped
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'vb-card hover:border-amber-400 border-transparent'
                    }`}
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>{flipped ? t.oneToOne.unflip : t.oneToOne.flip180}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setReassigningTurnId((prev) => (prev === turn.id ? null : turn.id))
                    }
                    aria-expanded={showReassignChips}
                    className={`h-7 px-2 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border cursor-pointer ${
                      DEVANAGARI_RE.test(seatLabel) || isHi ? 'font-devanagari leading-relaxed' : ''
                    } ${
                      showReassignChips
                        ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                        : 'vb-card vb-text-secondary hover:border-indigo-400 border-transparent'
                    }`}
                  >
                    <span>{isHi ? `${seatLabel} नहीं?` : `Not ${seatLabel}?`}</span>
                  </button>
                  {canUndoThisTurn && (
                    <button
                      type="button"
                      onClick={() => handleUndoReassign(turn.id)}
                      className={`h-7 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/50 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                        isHi ? 'font-devanagari leading-relaxed' : ''
                      }`}
                    >
                      <Undo2 className="w-3 h-3" />
                      <span>{isHi ? 'वापस करें' : 'Undo'}</span>
                    </button>
                  )}
                </div>

                {/* 1-Tap Inline Speaker Re-assignment Chips */}
                {showReassignChips && (
                  <div
                    role="group"
                    aria-label={isHi ? 'वक्ता बदलें' : 'Reassign speaker'}
                    className="flex items-center gap-1 pt-1 flex-wrap border-t border-slate-700/40"
                  >
                    <span
                      className={`text-[10px] font-semibold vb-text-muted mr-0.5 ${
                        isHi ? 'font-devanagari leading-relaxed' : ''
                      }`}
                    >
                      {isHi ? 'किसने बोला?' : 'Who spoke?'}
                    </span>
                    {seats.map((seat) => {
                      const isCurrent = turn.groupSpeaker === seat.id && !turn.overlap;
                      return (
                        <button
                          key={seat.id}
                          type="button"
                          onClick={() => handleQuickReassign(turn, seat.id)}
                          className={`h-6 px-2 rounded-full text-[10.5px] font-extrabold border cursor-pointer transition-colors ${
                            DEVANAGARI_RE.test(seat.name) ? 'font-devanagari leading-relaxed' : ''
                          } ${seatPillClasses(seat.accent, isCurrent)}`}
                        >
                          {seat.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })
        )}
        <div ref={feedEndRef} />
      </section>

      {/* =================================================================
          PINNED LIVING-ROOM MIC & TYPED CONTROLS
         ================================================================= */}
      <div className="shrink-0 space-y-1.5 w-full max-w-full min-w-0">
        <div className="h-7 flex items-center justify-between gap-1.5 min-w-0">
          <div
            role="group"
            aria-label="Room speech direction"
            className="inline-flex items-center p-0.5 rounded-lg vb-subtle shrink-0 h-7"
          >
            {(
              [
                { id: 'auto', label: 'Auto', devanagari: false },
                { id: 'en_to_hi', label: 'EN', devanagari: false },
                { id: 'hi_to_en', label: 'हिंदी', devanagari: true },
              ] as const
            ).map((opt) => {
              const active = direction === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeDirection(opt.id)}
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

          <span className="text-[10.5px] font-semibold vb-text-muted truncate">
            {isHi ? 'एक-एक आवाज़ कतार' : '1-at-a-time voice queue'}
          </span>
        </div>

        {/* Big Tap-to-Speak Button tagged with active seat */}
        <div className="h-12 w-full max-w-full min-w-0 flex items-center gap-1.5">
          <div className="relative flex-1 h-12 min-w-0">
            {isListening && (
              <span
                aria-hidden="true"
                className="vb-mic-pulse respect-motion pointer-events-none absolute inset-0 rounded-2xl border-2 border-rose-400"
              />
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={onToggleMic}
              aria-pressed={isListening}
              className={`relative w-full h-12 rounded-2xl px-3 flex items-center justify-center gap-2 text-xs sm:text-sm font-extrabold shadow-md cursor-pointer disabled:opacity-75 ${
                isListening
                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                  : isBusy
                    ? 'bg-indigo-600 text-white'
                    : 'bg-indigo-500 hover:bg-indigo-400 text-white'
              }`}
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span className="truncate font-devanagari leading-relaxed">
                    {pipelineStage === 'uploading'
                      ? t.oneToOne.uploadingAudio
                      : t.oneToOne.translatingDots}
                  </span>
                </>
              ) : isListening ? (
                <>
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full bg-white animate-pulse shrink-0"
                  />
                  <span className="truncate font-devanagari leading-relaxed">
                    {activeSeat.name} • {t.oneToOne.listeningTapTranslate}
                  </span>
                  <span
                    aria-label="Live microphone level"
                    className="inline-flex items-end gap-0.5 h-4 shrink-0"
                  >
                    {[0.45, 0.85, 1, 0.75, 0.5].map((weight, idx) => {
                      const pct = Math.max(
                        22,
                        Math.min(100, Math.round(liveMicLevel * weight * 100 + 18))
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
                  <Mic className="w-4 h-4 shrink-0" />
                  <span className="truncate font-devanagari leading-relaxed">
                    {isHi ? `${activeSeat.name} • बोलें` : `Speak as ${activeSeat.name}`}
                  </span>
                </>
              )}
            </button>
          </div>

          {isListening && (
            <button
              type="button"
              onClick={onCancelMic}
              aria-label={t.oneToOne.cancel}
              title={t.oneToOne.cancel}
              className="h-12 w-12 shrink-0 rounded-2xl vb-card hover:bg-rose-500/20 hover:text-rose-300 inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Typed input bar for living room (16px font on mobile prevents iOS zoom) */}
        <form
          onSubmit={(e) => void handleTypedSubmit(e)}
          className="h-10 w-full max-w-full min-w-0 flex items-center gap-1.5"
        >
          <input
            type="text"
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value)}
            placeholder={
              isHi ? `${activeSeat.name} के लिए संदेश लिखें...` : `Type as ${activeSeat.name}...`
            }
            aria-label={t.oneToOne.typeAria}
            className="flex-1 min-w-0 h-10 rounded-xl vb-card px-3 text-base sm:text-sm placeholder:text-slate-400 focus:border-indigo-400 outline-none"
          />
          <button
            type="submit"
            disabled={!roomInput.trim() || isTranslating}
            aria-label={t.oneToOne.translateAria}
            className="h-10 w-10 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-45 text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            {isTranslating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
