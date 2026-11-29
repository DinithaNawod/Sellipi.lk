import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import catalog from '../../shared/siteContent.json';
import { fetchSiteContent, type SiteContentData } from '../services/api';
import { siTranslations } from '../i18n/si';
import { readStored, writeStored } from '../utils/browserStorage';

export type SiteLanguage = 'en' | 'si';

const LANG_KEY = 'sellipi-lang';
const originals = new Map(catalog.map(field => [field.value, field.key]));
const defaults = new Map(catalog.map(field => [field.key, field.value]));

interface SiteContentContextValue {
  t: (text: string) => string;
  value: (key: string) => string;
  image: (key: string, fallback: string) => string;
  refresh: () => Promise<void>;
  lang: SiteLanguage;
  setLang: (lang: SiteLanguage) => void;
}

const Context = createContext<SiteContentContextValue>({
  t: (text: string) => text,
  value: (key: string) => defaults.get(key) || '',
  image: (_key: string, fallback: string) => fallback,
  refresh: () => Promise.resolve(),
  lang: 'en',
  setLang: () => {},
});

export function SiteContentProvider({ children }: { children: ReactNode }) {
  const [content, setContent] = useState<SiteContentData>({ values: {}, revision: 0 });
  const [lang, setLangState] = useState<SiteLanguage>(() => {
    const saved = readStored<string>(LANG_KEY, 'en');
    return saved === 'si' ? 'si' : 'en';
  });

  const setLang = useCallback((next: SiteLanguage) => {
    setLangState(next);
    writeStored(LANG_KEY, next);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.classList.toggle('lang-si', lang === 'si');
  }, [lang]);

  const refresh = useCallback(async () => {
    try {
      setContent(await fetchSiteContent());
    } catch {
      /* Bundled content remains available if the API is offline. */
    }
  }, []);

  useEffect(() => {
    void refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);

  const value = (key: string) => content.values[key] ?? defaults.get(key) ?? '';

  const t = (text: string) => {
    if (lang === 'si') {
      const translated = siTranslations[text];
      if (translated) return translated;
    }
    const key = originals.get(text);
    const resolved = key ? value(key) : text;
    if (lang === 'si' && siTranslations[resolved]) return siTranslations[resolved];
    return resolved;
  };

  const image = (key: string, fallback: string) => content.values[key] || fallback;

  return (
    <Context.Provider value={{ t, value, image, refresh, lang, setLang }}>
      {children}
    </Context.Provider>
  );
}

export const useSiteContent = () => useContext(Context);
