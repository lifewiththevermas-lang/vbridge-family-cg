import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { en, Translations } from '../locales/en';
import { hi } from '../locales/hi';

export type UiLanguage = 'en' | 'hi';

const UI_LANG_STORAGE_KEY = 'vbridge_family_ui_lang_v1';

function detectInitialUiLanguage(): UiLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(UI_LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'hi') return saved;
  } catch {
    // ignore storage errors
  }
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('hi')) {
    return 'hi';
  }
  return 'en';
}

interface LanguageContextValue {
  lang: UiLanguage;
  setLang: (next: UiLanguage) => void;
  t: Translations;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'en',
  setLang: () => {},
  t: en,
});

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<UiLanguage>(() => detectInitialUiLanguage());

  const setLang = useCallback((next: UiLanguage) => {
    setLangState(next);
    try {
      window.localStorage.setItem(UI_LANG_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      setLang,
      t: lang === 'hi' ? hi : en,
    }),
    [lang, setLang]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
