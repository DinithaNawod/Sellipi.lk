import { useEffect, useState } from 'react';
import { useSiteContent } from '../context/SiteContentContext';
import { translateBatchTexts } from '../services/api';
import { siTranslations } from '../i18n/si';

const browserCache = new Map<string, string>();
const inFlightKeys = new Set<string>();
const SINHALA_CHAR_RE = /[\u0D80-\u0DFF]/;

/**
 * Translates dynamic database texts (inscriptions, events, notices, partners)
 * when the site language is set to Sinhala ('si').
 *
 * Uses a 3-layer cache:
 *   1. Local static dictionary (`si.ts`) -> 0ms, 0 requests
 *   2. Browser in-memory cache (`browserCache`) -> 0ms, 0 requests
 *   3. Server RAM + permanent MongoDB TranslationCache -> Gemini is called at most ONCE per unique string
 */
export function useDynamicTranslations(texts: Array<string | null | undefined>) {
  const { lang } = useSiteContent();
  const [, setVersion] = useState(0);

  const missing: string[] = [];
  if (lang === 'si') {
    const seen = new Set<string>();
    for (const raw of texts) {
      if (!raw) continue;
      const trimmed = raw.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      if (SINHALA_CHAR_RE.test(trimmed)) continue;
      if (siTranslations[trimmed]) continue;
      const cacheKey = `si::${trimmed}`;
      if (browserCache.has(cacheKey) || inFlightKeys.has(cacheKey)) continue;
      seen.add(trimmed);
      missing.push(trimmed);
    }
  }

  const missingSignature = missing.join('\u0001');

  useEffect(() => {
    if (lang !== 'si' || !missingSignature) return;
    const batch = missingSignature.split('\u0001').filter(Boolean);
    if (batch.length === 0) return;

    let active = true;
    const keys = batch.map((text) => `si::${text}`);
    for (const key of keys) inFlightKeys.add(key);

    const run = async () => {
      try {
        // Send in chunks of 40 to respect backend cap
        for (let i = 0; i < batch.length; i += 40) {
          const chunk = batch.slice(i, i + 40);
          const result = await translateBatchTexts(chunk, 'si');
          for (const [src, translated] of Object.entries(result)) {
            if (translated) {
              browserCache.set(`si::${src}`, translated);
            }
          }
        }
        if (active) setVersion((v) => v + 1);
      } catch {
        // Silently keep original text on temporary error or quota limit
      } finally {
        for (const key of keys) inFlightKeys.delete(key);
      }
    };

    void run();
    return () => { active = false; };
  }, [lang, missingSignature]);

  return (text?: string | null): string => {
    if (!text) return '';
    if (lang !== 'si') return text;
    const trimmed = text.trim();
    if (!trimmed) return text;
    if (siTranslations[trimmed]) return siTranslations[trimmed];
    return browserCache.get(`si::${trimmed}`) ?? text;
  };
}
