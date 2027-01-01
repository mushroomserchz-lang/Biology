import { useWorkbenchStore } from '../store/workbench';
import type { LanguageCode } from '../contracts';
import { zh, type TranslationKey } from './zh';
import { en } from './en';

export type { LanguageCode, TranslationKey };
export { zh, en };

export const dictionaries: Record<LanguageCode, Record<string, string>> = { zh, en };

export function translate(locale: LanguageCode, key: string, params?: Record<string, string | number>): string {
  const dict = dictionaries[locale] ?? zh;
  let text = dict[key] ?? zh[key as TranslationKey] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.split(`{${k}}`).join(String(v));
    }
  }
  return text;
}

export function useT() {
  const locale = useWorkbenchStore((s) => s.locale);
  return {
    locale,
    t: (key: TranslationKey | string, params?: Record<string, string | number>) => translate(locale, key, params),
    pick: (zhText: string, enText: string) => (locale === 'zh' ? zhText : enText)
  };
}

export function pickText(locale: LanguageCode, zhText: string, enText: string): string {
  return locale === 'zh' ? zhText : enText;
}
