import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Heart,
  MessageSquare,
  MoreVertical,
  Phone,
  Share,
  ShieldAlert,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import type { AuthUser } from '../services/authService';

const GUIDE_SEEN_PREFIX = 'vbridge_family_guide_seen_';

export function shouldShowOnboardingGuide(user: AuthUser | null): boolean {
  if (!user) return false;
  if (user.role === 'guest') return true;
  try {
    return window.localStorage.getItem(`${GUIDE_SEEN_PREFIX}${user.id}`) !== 'true';
  } catch {
    return false;
  }
}

export function markOnboardingGuideSeen(user: AuthUser | null): void {
  if (!user || user.role === 'guest') return;
  try {
    window.localStorage.setItem(`${GUIDE_SEEN_PREFIX}${user.id}`, 'true');
  } catch {
    // ignore storage errors
  }
}

type GuideTab = 'quick_start' | 'install';

interface OnboardingGuideModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: GuideTab;
  onOpenReportIssue?: () => void;
}

function getLiveUrl(): string {
  if (typeof window !== 'undefined' && window.location.origin) {
    return window.location.origin;
  }
  return 'https://vbridge-family.vercel.app';
}

export const OnboardingGuideModal: React.FC<OnboardingGuideModalProps> = ({
  open,
  onClose,
  initialTab = 'quick_start',
  onOpenReportIssue,
}) => {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const [activeTab, setActiveTab] = useState<GuideTab>(initialTab);
  const [copiedGuide, setCopiedGuide] = useState(false);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setCopiedGuide(false);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const liveUrl = getLiveUrl();

  const shareableGuide = isHi
    ? [
        'VBridge Family — परिवार आवाज़ अनुवादक (EN-AU ↔ हिंदी / CG)',
        `खोलें: ${liveUrl}`,
        '',
        'त्वरित शुरुआत:',
        '• 1:1 बातचीत: बड़ा बोलें बटन दबाएँ और हिंदी, छत्तीसगढ़ी या अंग्रेज़ी में आराम से बोलें।',
        '• फ़ोन और व्हाट्सएप वॉइस नोट: स्पीकरफ़ोन कॉल के लिए ईको गार्ड तैयार है, और क्लिप बटन से व्हाट्सएप वॉइस नोट का अनुवाद करें।',
        '',
        'फ़ोन पर इंस्टॉल करें:',
        `• iPhone / iPad (Safari): ${liveUrl} खोलें → Share (↑) → Add to Home Screen → Add।`,
        `• Android (Chrome): ${liveUrl} खोलें → मेनू (⋮) → Install app → Install।`,
      ].join('\n')
    : [
        'VBridge Family — Real-Time Family Voice Bridge (EN-AU ↔ Hindi / Chhattisgarhi)',
        `Open: ${liveUrl}`,
        '',
        'QUICK START:',
        '• 1:1 Chat: Tap the big Speak button and talk naturally in Australian English, Hindi, or Chhattisgarhi.',
        '• Phone & WhatsApp Voice Notes: Speakerphone-safe Echo Guard for calls, plus tap the paperclip to translate WhatsApp voice notes.',
        '',
        'INSTALL ON YOUR PHONE:',
        `• iPhone / iPad (Safari): Open ${liveUrl} → tap Share (↑) → Add to Home Screen → Add.`,
        `• Android (Chrome): Open ${liveUrl} → tap Menu (⋮) → Install app → Install.`,
      ].join('\n');

  const handleCopyShareableGuide = async () => {
    try {
      await navigator.clipboard.writeText(shareableGuide);
      setCopiedGuide(true);
      setTimeout(() => setCopiedGuide(false), 2200);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = shareableGuide;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedGuide(true);
        setTimeout(() => setCopiedGuide(false), 2200);
      } catch {
        // ignore clipboard block
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isHi ? 'VBridge Family उपयोग गाइड' : 'VBridge Family User Guide'}
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`vb-card w-full sm:max-w-md max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 gap-3.5 shadow-2xl border border-slate-600/80 overflow-hidden ${
          isHi ? 'font-devanagari' : ''
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-500/20 to-amber-500/25 border border-teal-400/40 flex items-center justify-center text-teal-300 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold leading-relaxed truncate">
                {isHi ? 'VBridge Family गाइड' : 'VBridge Family Guide'}
              </h2>
              <p className="text-[11px] vb-text-muted truncate">
                {isHi ? 'EN-AU ↔ हिंदी / छत्तीसगढ़ी' : 'Quick start & phone install manual'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isHi ? 'गाइड बंद करें' : 'Close guide'}
            className="h-9 w-9 rounded-xl vb-subtle inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2 Clean Tabs: Quick Start | Install App */}
        <div
          role="tablist"
          aria-label={isHi ? 'गाइड अनुभाग' : 'Guide sections'}
          className="grid grid-cols-2 gap-1 p-1 rounded-xl vb-subtle shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'quick_start'}
            onClick={() => setActiveTab('quick_start')}
            className={`h-9 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === 'quick_start'
                ? 'bg-teal-500 text-slate-950 shadow-sm'
                : 'vb-text-secondary hover:text-teal-300'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{isHi ? 'त्वरित शुरुआत' : 'Quick Start'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'install'}
            onClick={() => setActiveTab('install')}
            className={`h-9 rounded-lg text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === 'install'
                ? 'bg-indigo-500 text-white shadow-sm'
                : 'vb-text-secondary hover:text-indigo-300'
            }`}
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{isHi ? 'ऐप इंस्टॉल करें' : 'Install App'}</span>
          </button>
        </div>

        {/* Scrollable Tab Body */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-0.5">
          {activeTab === 'quick_start' ? (
            <>
              <div className="rounded-2xl vb-subtle border border-teal-500/25 p-3 flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-teal-500/15 text-teal-300 inline-flex items-center justify-center shrink-0 mt-0.5">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <h3 className="text-xs sm:text-sm font-extrabold text-teal-300 leading-relaxed">
                    {isHi ? '1:1 बातचीत — बस दबाएँ और बोलें' : '1:1 Chat — Big Tap-to-Talk'}
                  </h3>
                  <p className="text-xs vb-text-secondary leading-relaxed">
                    {isHi
                      ? 'बड़ा बोलें बटन दबाएँ और ऑस्ट्रेलियाई अंग्रेज़ी (EN-AU), हिंदी या छत्तीसगढ़ी में आराम से बोलें। ऐप अपने आप भाषा पहचानता है।'
                      : 'Tap the big Speak button and talk naturally in Australian English (en-AU), Hindi, or Chhattisgarhi. Auto-detect handles both sides effortlessly.'}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl vb-subtle border border-amber-500/25 p-3 flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-300 inline-flex items-center justify-center shrink-0 mt-0.5">
                  <Heart className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <h3 className="text-xs sm:text-sm font-extrabold text-amber-300 leading-relaxed">
                    {isHi ? 'अपनापन और सम्मान हमेशा चालू' : 'Warm Family Tone Always On'}
                  </h3>
                  <p className="text-xs vb-text-secondary leading-relaxed">
                    {isHi
                      ? 'दादा-दादी व नाना-नानी के लिए सम्मानजनक और बच्चों के लिए सरल, प्यारी भाषा। हिंदी और छत्तीसगढ़ी के शब्द (नोनी, मया, बने, सुग्घर) सहजता से समझता है।'
                      : 'Respectful for grandparents and simple, loving for grandkids. Naturally understands Aussie slang and spoken Hindi blended with Chhattisgarhi.'}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl vb-subtle border border-indigo-500/25 p-3 flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-300 inline-flex items-center justify-center shrink-0 mt-0.5">
                  <Phone className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <h3 className="text-xs sm:text-sm font-extrabold text-indigo-300 leading-relaxed">
                    {isHi ? 'फ़ोन कॉल व व्हाट्सएप वॉइस नोट' : 'Phone Calls & WhatsApp Voice Notes'}
                  </h3>
                  <p className="text-xs vb-text-secondary leading-relaxed">
                    {isHi
                      ? 'ईको गार्ड स्पीकरफ़ोन कॉल को साफ़ रखता है। किसी भी व्हाट्सएप वॉइस नोट का अनुवाद करने के लिए पेपरक्लिप (📎) बटन दबाएँ।'
                      : 'Echo Guard keeps speakerphone calls feedback-free. Tap the paperclip (📎) anytime to translate a WhatsApp voice note or audio clip.'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-800/40 border border-slate-700/60 px-3 py-2 flex items-start gap-2 text-[11px] vb-text-muted leading-relaxed">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {isHi
                    ? 'यह AI अनुवाद रोज़ाना परिवार से जुड़ने के लिए है — मेडिकल या कानूनी आपातकाल में इसका उपयोग न करें।'
                    : 'AI assistance for everyday family talk — never rely on it for medical or legal emergencies.'}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-2xl vb-subtle border border-teal-500/25 p-3.5 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-teal-500/15 text-teal-300 inline-flex items-center justify-center shrink-0">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <h3 className="text-xs sm:text-sm font-extrabold text-teal-300">
                    iPhone / iPad (Safari)
                  </h3>
                </div>
                <ol className="text-xs vb-text-secondary space-y-1.5 list-decimal list-inside leading-relaxed">
                  <li>
                    {isHi ? 'Safari में खोलें: ' : 'Open '}
                    <span className="font-mono text-[11px] text-teal-300">{liveUrl}</span>
                  </li>
                  <li>
                    {isHi ? 'नीचे ' : 'Tap '}
                    <span className="inline-flex items-center gap-0.5 font-extrabold text-slate-100">
                      <Share className="w-3 h-3 text-teal-400 inline" /> Share
                    </span>
                    {isHi ? ' दबाएँ।' : ' (square with arrow up).'}
                  </li>
                  <li>
                    {isHi ? 'चुनें ' : 'Tap '}
                    <strong className="text-slate-100">Add to Home Screen</strong> →{' '}
                    <strong className="text-slate-100">Add</strong>.
                  </li>
                </ol>
              </div>

              <div className="rounded-2xl vb-subtle border border-indigo-500/25 p-3.5 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-indigo-500/15 text-indigo-300 inline-flex items-center justify-center shrink-0">
                    <Download className="w-4 h-4" />
                  </div>
                  <h3 className="text-xs sm:text-sm font-extrabold text-indigo-300">
                    Android (Chrome)
                  </h3>
                </div>
                <ol className="text-xs vb-text-secondary space-y-1.5 list-decimal list-inside leading-relaxed">
                  <li>
                    {isHi ? 'Chrome में खोलें: ' : 'Open '}
                    <span className="font-mono text-[11px] text-indigo-300">{liveUrl}</span>
                  </li>
                  <li>
                    {isHi ? 'ऊपर दाएँ ' : 'Tap '}
                    <span className="inline-flex items-center gap-0.5 font-extrabold text-slate-100">
                      <MoreVertical className="w-3 h-3 text-indigo-300 inline" /> Menu (⋮)
                    </span>
                    {isHi ? ' दबाएँ।' : ' in the top-right corner.'}
                  </li>
                  <li>
                    {isHi ? 'चुनें ' : 'Tap '}
                    <strong className="text-slate-100">Install app</strong> →{' '}
                    <strong className="text-slate-100">Install</strong>.
                  </li>
                </ol>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyShareableGuide()}
                className={`w-full h-11 rounded-xl border font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                  copiedGuide
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                    : 'vb-subtle hover:border-teal-400/70 text-teal-300 border-teal-500/40'
                }`}
              >
                {copiedGuide ? (
                  <>
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{isHi ? 'कॉपी हुआ! व्हाट्सएप पर भेजें' : 'Copied! Paste into WhatsApp'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 shrink-0" />
                    <span>{isHi ? 'गाइड कॉपी करें' : 'Copy Shareable Guide'}</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>

        {/* 1-Tap Dismiss / Start CTA */}
        <div className="shrink-0 space-y-2">
          <button
            type="button"
            onClick={onClose}
            className="w-full h-11 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-sm shadow-md active:scale-[0.98] transition cursor-pointer"
          >
            {isHi ? 'समझ गया • बात शुरू करें' : 'Got It • Start Talking'}
          </button>
          {onOpenReportIssue && (
            <button
              type="button"
              onClick={onOpenReportIssue}
              className="w-full text-center text-[11px] vb-text-muted hover:text-teal-300 transition cursor-pointer py-0.5"
            >
              {isHi
                ? 'कुछ ठीक नहीं चल रहा? समस्या बताएँ →'
                : 'Something not working? Report an issue →'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
