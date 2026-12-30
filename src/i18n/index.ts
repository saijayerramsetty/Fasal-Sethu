import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { LangCode } from '../shared/types.ts';
import en from './locales/en.json';
import hi from './locales/hi.json';
import te from './locales/te.json';

const STORAGE_KEY = 'fasal_setu_lang';

export function getSavedLanguage(): LangCode {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'hi' || val === 'te' || val === 'en') return val;
  } catch {
    // ignore storage errors
  }
  return 'en';
}

export function persistLanguage(lang: LangCode): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ignore storage errors
  }
  document.documentElement.lang = lang;
}

const initialLang = getSavedLanguage();
if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLang;
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    hi: { translation: hi },
    te: { translation: te },
  },
  lng: initialLang,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

export default i18n;
