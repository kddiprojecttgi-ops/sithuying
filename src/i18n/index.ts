import { en, type TranslationSchema } from './en';
import { my } from './my';

export type Language = 'en' | 'my';

export const LANGUAGES: ReadonlyArray<{ code: Language; label: string; nativeLabel: string }> = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'my', label: 'Burmese', nativeLabel: 'မြန်မာ' },
];

export const translations: Record<Language, TranslationSchema> = {
  en,
  my,
};

export function formatTemplate(template: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce(
    (acc, [key, value]) => acc.replaceAll(`{{${key}}}`, String(value)),
    template
  );
}

export function getLocaleCode(lang: Language): string {
  return lang === 'my' ? 'my-MM' : 'en-US';
}

export function formatDateLocalized(
  dateInput: string | Date,
  lang: Language,
  options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }
): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return String(dateInput);
  try {
    return date.toLocaleDateString(getLocaleCode(lang), options);
  } catch {
    return date.toLocaleDateString(undefined, options);
  }
}

export function formatTimeLocalized(dateInput: string | Date, lang: Language): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return String(dateInput);
  try {
    return date.toLocaleTimeString(getLocaleCode(lang), { hour: '2-digit', minute: '2-digit' });
  } catch {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
}

export function formatDateTimeLocalized(dateInput: string | Date, lang: Language): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return String(dateInput);
  try {
    return date.toLocaleString(getLocaleCode(lang));
  } catch {
    return date.toLocaleString();
  }
}

export function translateWeatherCode(code: number, lang: Language, fallback?: string): string {
  const w = translations[lang].weather;
  if (code === 0) return w.clear;
  if (code <= 3) return w.partlyCloudy;
  if (code <= 48) return w.mist;
  if (code <= 67) return w.rain;
  if (code <= 77) return w.snow;
  if (code <= 82) return w.showers;
  if (code <= 99) return w.thunder;
  return fallback || w.calm;
}

export function getLocalIsoDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
