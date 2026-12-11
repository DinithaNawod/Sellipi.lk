import crypto from 'node:crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { processImage } from '../utils/imageProcessor.js';
import { runOcr } from '../utils/ocrEngine.js';
import { getBrahmiModelInfo } from '../utils/brahmiClassifier.js';
import { translateText, translateUiTexts, hasAnyLlmConfigured } from '../utils/translator.js';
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
    const requestedEngine = ['auto', 'brahmi', 'tesseract'].includes(req.body.ocrEngine)
      ? req.body.ocrEngine
      : 'auto';
    const skipTranslation =
      req.body.skipTranslation === 'true' || req.body.skipTranslation === true;

    const originalUrl = `/uploads/originals/${req.file.filename}`;
    const processedFilename = `processed_${req.file.filename.replace(/\.[^.]+$/, '.png')}`;
    const processedPath = path.join(UPLOADS_DIR, 'processed', processedFilename);
    const processedUrl = `/uploads/processed/${processedFilename}`;

    const tStart = performance.now();
    // Enhance the image for OCR (grayscale -> contrast -> blur -> Otsu binarize)
    await processImage(req.file.path, processedPath);
    const tEnhance = performance.now();

    // Run OCR (uses custom Brahmi ONNX model for Brahmi scripts / fallback, or Tesseract)
    const { text, confidence, engine, phoneticText, glyphs } = await runOcr(processedPath, {
      scriptType,
      engine: requestedEngine,
      originalImagePath: req.file.path,
    });
    const tOcr = performance.now();

    // Translation is best-effort: a failure or timeout here must never
    // discard or stall the OCR result the user is waiting for.
    let translation = '';
    let translationError = '';
    if (engine === 'brahmi-onnx' && Array.isArray(glyphs) && glyphs.length === 1) {
      // Single isolated Brahmi character: respond instantly without waiting on Gemini
      const g = glyphs[0];
      const alts = (g.top3 || [])
        .slice(1)
        .map((c) => `${c.sinhala} (${c.phonetic} ${c.confidence}%)`)
        .join(', ');
      translation = [
        `[සිංහල] හඳුනාගත් බ්‍රාහ්මී අක්ෂරය: "${g.sinhala}" (${g.phonetic}) — විශ්වාසනීයත්වය ${g.confidence}%`,
        `[English] Identified single Brahmi character: "${g.sinhala}" (phonetic: ${g.phonetic}, confidence: ${g.confidence}%).`,
        alts ? `[Top Alternatives] ${alts}` : '',
        `[Note] Upload a multi-character Brahmi word or inscription line for full sentence translation.`,
      ]
        .filter(Boolean)
        .join('\n\n');
    } else if (!skipTranslation && text.trim()) {
      try {
        translation = await translateText(text, scriptType || (engine === 'brahmi-onnx' ? 'Early Brahmi' : ''));
      } catch (err) {
        translationError = err instanceof Error ? err.message : 'Translation failed';
      }
    } else if (!text.trim()) {
      translationError = 'No readable text was detected in the image.';
    }
    const tEnd = performance.now();

    console.log(
      `[translate-image] enhance=${Math.round(tEnhance - tStart)}ms ocr=${Math.round(tOcr - tEnhance)}ms (${engine}) translate=${Math.round(tEnd - tOcr)}ms total=${Math.round(tEnd - tStart)}ms`
    );

    res.json({
      imageUrl: originalUrl,
      imageProcessedUrl: processedUrl,
      text,
      confidence,
      ocrEngine: engine,
      phoneticText: phoneticText || '',
      glyphs: glyphs || [],
      translation,
      translationError,
    });
  } catch (err) { next(err); }
};

// Standalone async text translation endpoint used after OCR returns immediately.
export const translateRawText = async (req, res, next) => {
  try {
    const { text, scriptType = '' } = req.body || {};
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ message: 'Provide text to translate.' });
    }
    const translation = await translateText(text.trim(), scriptType);
    res.json({ translation });
  } catch (err) {
    res.status(502).json({
      message: err instanceof Error ? err.message : 'Translation failed',
    });
  }
};

export const getBrahmiModelStatus = async (req, res, next) => {
  try {
    res.json(getBrahmiModelInfo());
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

    // 3. Call LLM ONCE for all uncached texts, then permanently store in MongoDB
    let translatedCount = 0;
    if (needLlm.length > 0 && hasAnyLlmConfigured()) {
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
