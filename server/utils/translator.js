import { GoogleGenerativeAI } from '@google/generative-ai';

const SYSTEM_PROMPT = `You are an expert epigraphist and linguist specializing in ancient Sri Lankan inscriptions.
Your task is to translate ancient Sinhala and Brahmi script text into modern Sinhala and English.

Rules:
- Provide BOTH a modern Sinhala translation and an English translation
- Preserve historical meaning and context; do not modernize the tone
- If a word is unclear or damaged, note it with [unclear]
- Include a brief historical context note after the translations
- Format your response as:
  SINHALA: <modern Sinhala translation>
  ENGLISH: <English translation>
  CONTEXT: <1-2 sentences of historical context>`;

const TRANSLATE_TIMEOUT_MS = 45000;

export async function translateText(ancientText, scriptType = '') {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  // 'gemini-flash-latest' is an alias that tracks Google's current flash model,
  // so this won't break when a specific version is retired.
  const model = genAI.getGenerativeModel({ model: 'gemini-flash-latest' });

  const scriptContext = scriptType ? ` written in ${scriptType} script` : '';
  const prompt = `${SYSTEM_PROMPT}

Translate the following ancient Sri Lankan inscription text${scriptContext}:

"${ancientText}"`;

  const result = await Promise.race([
    model.generateContent(prompt),
    new Promise((_, reject) =>
      setTimeout(
        () => reject(new Error('Translation timed out (45s). You can click Retry to try again.')),
        TRANSLATE_TIMEOUT_MS
      )
    ),
  ]);
  const responseText = result.response.text().trim();

  // Parse structured response
  const sinhalaPart = responseText.match(/SINHALA:\s*(.+?)(?=ENGLISH:|$)/s)?.[1]?.trim() ?? '';
  const englishPart = responseText.match(/ENGLISH:\s*(.+?)(?=CONTEXT:|$)/s)?.[1]?.trim() ?? '';
  const contextPart = responseText.match(/CONTEXT:\s*(.+?)$/s)?.[1]?.trim() ?? '';

  // Build combined translation
  const combined = [
    sinhalaPart && `[සිංහල] ${sinhalaPart}`,
    englishPart && `[English] ${englishPart}`,
    contextPart && `[Historical Context] ${contextPart}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return combined || responseText;
}

/**
 * Batch-translates an array of dynamic website texts into Sinhala ('si') or English ('en')
 * in a SINGLE Gemini request. Returns an array of translated strings matching input order.
 */
export async function translateUiTexts(texts, targetLang = 'si') {
  if (!Array.isArray(texts) || texts.length === 0) return [];
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({ model: 'gemini-flash-latest' });

  const langName = targetLang === 'si' ? 'natural, accurate Sri Lankan Sinhala (සිංහල)' : 'clear modern English';
  const prompt = `You are a professional translator for Sellipi.lk, a Sri Lankan ancient inscriptions digital archive.
Translate EVERY string in the JSON array below into ${langName}.

Rules:
- Return ONLY a valid JSON array of strings with the EXACT SAME number of items and order as the input array.
- Do not include markdown code fences, commentary, or extra keys.
- Preserve numbers, inscription codes (e.g. "1204", "3 CBC – 1 CCE"), and proper place names accurately in the target script.
- If an item is already in the target language, return it unchanged.

Input JSON array:
${JSON.stringify(texts)}`;

  const result = await model.generateContent(prompt);
  const raw = result.response.text().trim();
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  const parsed = JSON.parse(cleaned);
  if (!Array.isArray(parsed) || parsed.length !== texts.length) {
    throw new Error('Unexpected translation batch response shape');
  }

  return parsed.map((item, idx) => (typeof item === 'string' && item.trim() ? item.trim() : texts[idx]));
}
