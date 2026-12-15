import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import am from '../locales/am.json';
import en from '../locales/en.json';

export type Language = 'am' | 'en';
const STORAGE_KEY = 'obh.language';

export function savedLanguage(): Language {
  return localStorage.getItem(STORAGE_KEY) === 'am' ? 'am' : 'en';
}

export function setLanguage(language: Language) {
  localStorage.setItem(STORAGE_KEY, language);
  void i18n.changeLanguage(language);
  document.documentElement.lang = language;
}

void i18n.use(initReactI18next).init({
  resources: { am: { translation: am }, en: { translation: en } },
  lng: savedLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});
document.documentElement.lang = savedLanguage();

export default i18n;
