import crypto from 'node:crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { processImage } from '../utils/imageProcessor.js';
import { runOcr } from '../utils/ocrEngine.js';
import { translateText, translateUiTexts } from '../utils/translator.js';
import TranslationCache from '../models/TranslationCache.js';

const memoryTranslationCache = new Map();
const SINHALA_CHAR_RE = /[\u0D80-\u0DFF]/;

function translationKey(targetLang, text) {
  return crypto.createHash('sha256').update(`${targetLang}::${text}`).digest('hex');
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');

// Public one-shot pipeline: upload image -> preprocess -> OCR -> translate.
// Unlike the per-inscription endpoints, this touches no database and needs no
// auth. It powers the public "Translate" tool.
export const translateImage = async (req, res, next) => {
  try {
    if (!req.file) {
      const e = new Error('No image uploaded'); e.statusCode = 400; return next(e);
    }

    const scriptType = req.body.scriptType || '';

    const originalUrl = `/uploads/originals/${req.file.filename}`;
    const processedFilename = `processed_${req.file.filename.replace(/\.[^.]+$/, '.png')}`;
    const processedPath = path.join(UPLOADS_DIR, 'processed', processedFilename);
    const processedUrl = `/uploads/processed/${processedFilename}`;

    // Enhance the image for OCR (grayscale -> contrast -> blur -> Otsu binarize)
    await processImage(req.file.path, processedPath);

    // OCR runs on the enhanced image for better accuracy
    const { text, confidence } = await runOcr(processedPath);

    // Translation is best-effort: a failure here (e.g. missing API key) must not
    // discard the OCR result the user is waiting for.
    let translation = '';
    let translationError = '';
    if (text.trim()) {
      try {
        translation = await translateText(text, scriptType);
      } catch (err) {
        translationError = err instanceof Error ? err.message : 'Translation failed';
      }
    } else {
      translationError = 'No readable text was detected in the image.';
    }

    res.json({
      imageUrl: originalUrl,
      imageProcessedUrl: processedUrl,
      text,
      confidence,
      translation,
      translationError,
    });
  } catch (err) { next(err); }
};

/**
 * Translates a batch of dynamic database texts (inscriptions, events, notices, partners)
 * with permanent MongoDB + in-memory caching so each unique text is translated by Gemini
 * at most ONCE ever.
 */
export const translateBatch = async (req, res, next) => {
  try {
    const { texts, targetLang = 'si' } = req.body || {};
    if (!Array.isArray(texts) || !['si', 'en'].includes(targetLang)) {
      return res.status(400).json({ message: 'Provide a texts array and targetLang ("si" or "en").' });
    }

    // Sanitize and deduplicate (cap at 40 unique texts per request, 4000 chars each)
    const unique = [];
    const seen = new Set();
    for (const raw of texts) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed || trimmed.length > 4000 || seen.has(trimmed)) continue;
      seen.add(trimmed);
      unique.push(trimmed);
      if (unique.length >= 40) break;
    }

    const translations = {};
    if (unique.length === 0) {
      return res.json({ translations, cached: 0, translated: 0 });
    }

    // 1. Check in-memory RAM cache (and skip strings already in Sinhala when targetLang === 'si')
    const needDbLookup = [];
    for (const text of unique) {
      if (targetLang === 'si' && SINHALA_CHAR_RE.test(text)) {
        translations[text] = text;
        continue;
      }
      const key = translationKey(targetLang, text);
      if (memoryTranslationCache.has(key)) {
        translations[text] = memoryTranslationCache.get(key);
      } else {
        needDbLookup.push({ text, key });
      }
    }

    // 2. Check permanent MongoDB TranslationCache
    const needLlm = [];
    if (needDbLookup.length > 0) {
      const dbDocs = await TranslationCache.find({
        key: { $in: needDbLookup.map((item) => item.key) },
      }).lean();
      const dbMap = new Map(dbDocs.map((doc) => [doc.key, doc.translatedText]));

      for (const item of needDbLookup) {
        const hit = dbMap.get(item.key);
        if (hit) {
          translations[item.text] = hit;
          memoryTranslationCache.set(item.key, hit);
        } else {
          needLlm.push(item);
        }
      }
    }

    // 3. Call Gemini ONCE for all uncached texts, then permanently store in MongoDB
    let translatedCount = 0;
    if (needLlm.length > 0 && process.env.GEMINI_API_KEY) {
      try {
        const results = await translateUiTexts(
          needLlm.map((item) => item.text),
          targetLang
        );
        const ops = [];
        for (let i = 0; i < needLlm.length; i++) {
          const { text, key } = needLlm[i];
          const translatedText = results[i] || text;
          translations[text] = translatedText;
          memoryTranslationCache.set(key, translatedText);
          ops.push({
            updateOne: {
              filter: { key },
              update: { $setOnInsert: { key, targetLang, sourceText: text, translatedText } },
              upsert: true,
            },
          });
          translatedCount++;
        }
        if (ops.length > 0) {
          await TranslationCache.bulkWrite(ops, { ordered: false }).catch((dbErr) => {
            console.warn(`TranslationCache bulkWrite note: ${dbErr.message}`);
          });
        }
      } catch (llmErr) {
        // Graceful fallback: never break the page if Gemini hits quota or is unreachable
        console.warn(`Batch LLM translation skipped: ${llmErr.message}`);
      }
    }

    res.json({
      translations,
      cached: unique.length - needLlm.length,
      translated: translatedCount,
    });
  } catch (err) { next(err); }
};
