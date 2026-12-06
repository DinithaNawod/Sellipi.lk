import fs from 'fs';
import Tesseract from 'tesseract.js';
import { classifyBrahmiImage, isBrahmiModelAvailable } from './brahmiClassifier.js';

const TESSERACT_TIMEOUT_MS = 20000;

async function runTesseract(imagePath) {
  const recognizePromise = Tesseract.recognize(imagePath, 'sin+eng', {
    logger: () => {}, // suppress progress logs
  });

  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('Tesseract OCR timed out')), TESSERACT_TIMEOUT_MS)
  );

  const result = await Promise.race([recognizePromise, timeoutPromise]);
  const text = result.data.text.trim();
  const confidence = Math.round(result.data.confidence || 0);

  return {
    text,
    confidence,
    engine: 'tesseract',
    phoneticText: '',
    glyphs: [],
  };
}

function isLocalReadableFile(targetPath) {
  return Boolean(targetPath) && !/^https?:\/\//i.test(targetPath) && fs.existsSync(targetPath);
}

/**
 * Unified OCR engine for Sellipi.lk.
 *
 * - Runs the fast local Brahmi ONNX model (~20-50 ms) FIRST when:
 *     1. `engine === 'brahmi'`, OR
 *     2. `engine === 'auto'` and `scriptType` indicates Brahmi (`Early Brahmi`, `Late Brahmi`), OR
 *     3. `engine === 'auto'` and `scriptType` is empty (`Auto / Unknown`) — avoiding slow Tesseract
 *        downloads/delays whenever Brahmi ONNX produces a confident reading (>=55%).
 * - Uses Tesseract (`sin+eng`) when `engine === 'tesseract'`, when `scriptType` is non-Brahmi
 *   (e.g. `Ancient Sinhala`), or as a fallback when Brahmi ONNX confidence is low.
 */
export async function runOcr(imagePath, options = {}) {
  const { scriptType = '', engine = 'auto', originalImagePath = '' } = options;
  const brahmiTarget = isLocalReadableFile(originalImagePath)
    ? originalImagePath
    : isLocalReadableFile(imagePath)
      ? imagePath
      : '';
  const canUseBrahmi = Boolean(brahmiTarget) && isBrahmiModelAvailable();
  const isBrahmiScript = /brahmi/i.test(scriptType);
  const isExplicitNonBrahmi = Boolean(scriptType.trim()) && !isBrahmiScript;

  if (engine === 'brahmi') {
    if (!canUseBrahmi) {
      throw new Error('Brahmi ONNX model is unavailable on this server.');
    }
    return classifyBrahmiImage(brahmiTarget);
  }

  if (engine === 'tesseract') {
    return runTesseract(imagePath);
  }

  // Auto mode: try ultra-fast Brahmi ONNX first for Brahmi scripts or Auto/Unknown
  let brahmiRes = null;
  if (canUseBrahmi && !isExplicitNonBrahmi) {
    try {
      brahmiRes = await classifyBrahmiImage(brahmiTarget);
      if (brahmiRes.text.trim() && (isBrahmiScript || brahmiRes.confidence >= 55)) {
        return brahmiRes;
      }
    } catch (err) {
      console.warn(`Brahmi ONNX inference failed, falling back to Tesseract: ${err.message}`);
    }
  }

  // Run Tesseract for Ancient Sinhala or low-confidence Auto fallback
  try {
    const tessRes = await runTesseract(imagePath);
    if (brahmiRes?.text?.trim() && (!tessRes.text || brahmiRes.confidence >= tessRes.confidence + 10)) {
      return brahmiRes;
    }
    if (canUseBrahmi && !brahmiRes && (!tessRes.text || tessRes.confidence < 75)) {
      const fallback = await classifyBrahmiImage(brahmiTarget).catch(() => null);
      if (fallback?.text?.trim() && (!tessRes.text || fallback.confidence >= tessRes.confidence + 10)) {
        return fallback;
      }
    }
    return tessRes;
  } catch (tessErr) {
    if (brahmiRes?.text?.trim()) {
      return brahmiRes;
    }
    throw tessErr;
  }
}
