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

const ATTEMPT_TIMEOUT_MS = 18000;

const GEMINI_FALLBACK_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
];

export function hasAnyLlmConfigured() {
  return Boolean(
    process.env.GEMINI_API_KEY ||
      process.env.GROQ_API_KEY ||
      process.env.OPENROUTER_API_KEY ||
      process.env.OPENAI_API_KEY
  );
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms)
    ),
  ]);
}

async function callGeminiModel(modelName, prompt) {
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({ model: modelName });
  const result = await withTimeout(
    model.generateContent(prompt),
    ATTEMPT_TIMEOUT_MS,
    `Gemini (${modelName})`
  );
  const text = result.response.text().trim();
  if (!text) throw new Error(`Gemini (${modelName}) returned empty response`);
  return text;
}

async function callOpenAiCompatible({ provider, url, apiKey, model, prompt, extraHeaders = {} }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...extraHeaders,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`${provider} (${model}) HTTP ${res.status}: ${body.slice(0, 160)}`);
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error(`${provider} (${model}) returned empty response`);
    return content;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs a prompt across a multi-LLM automatic fallback chain:
 *   1. Multiple Gemini models (`gemini-2.5-flash` -> `gemini-2.5-flash-lite` -> `gemini-2.0-flash` -> `gemini-2.0-flash-lite`)
 *   2. Groq (`GROQ_API_KEY`, default `llama-3.3-70b-versatile`)
 *   3. OpenRouter (`OPENROUTER_API_KEY`, default `meta-llama/llama-3.3-70b-instruct:free`)
 *   4. OpenAI (`OPENAI_API_KEY`, default `gpt-4o-mini`)
 */
async function generateWithFallback(prompt) {
  const errors = [];

  // Tier 1: Gemini model cascade (automatically bypasses 503 high-demand spikes on a single model)
  if (process.env.GEMINI_API_KEY) {
    const customModels = (process.env.GEMINI_MODELS || '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    const models = customModels.length > 0 ? customModels : GEMINI_FALLBACK_MODELS;

    for (const modelName of models) {
      try {
        const text = await callGeminiModel(modelName, prompt);
        return { text, provider: `gemini:${modelName}` };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`gemini:${modelName} -> ${msg}`);
        console.warn(`[LLM fallback] gemini:${modelName} failed, trying next... (${msg.slice(0, 120)})`);
      }
    }
  }

  // Tier 2: Groq backup LLM (fast free tier)
  if (process.env.GROQ_API_KEY) {
    const model = (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim();
    try {
      const text = await callOpenAiCompatible({
        provider: 'Groq',
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: process.env.GROQ_API_KEY.trim(),
        model,
        prompt,
      });
      return { text, provider: `groq:${model}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`groq:${model} -> ${msg}`);
      console.warn(`[LLM fallback] groq:${model} failed: ${msg.slice(0, 120)}`);
    }
  }

  // Tier 3: OpenRouter backup LLM
  if (process.env.OPENROUTER_API_KEY) {
    const model = (process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free').trim();
    try {
      const text = await callOpenAiCompatible({
        provider: 'OpenRouter',
        url: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: process.env.OPENROUTER_API_KEY.trim(),
        model,
        prompt,
        extraHeaders: {
          'HTTP-Referer': process.env.ALLOWED_ORIGIN || 'http://localhost:5173',
          'X-Title': 'Sellipi.lk',
        },
      });
      return { text, provider: `openrouter:${model}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`openrouter:${model} -> ${msg}`);
      console.warn(`[LLM fallback] openrouter:${model} failed: ${msg.slice(0, 120)}`);
    }
  }

  // Tier 4: OpenAI backup LLM
  if (process.env.OPENAI_API_KEY) {
    const model = (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim();
    try {
      const text = await callOpenAiCompatible({
        provider: 'OpenAI',
        url: 'https://api.openai.com/v1/chat/completions',
        apiKey: process.env.OPENAI_API_KEY.trim(),
        model,
        prompt,
      });
      return { text, provider: `openai:${model}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`openai:${model} -> ${msg}`);
      console.warn(`[LLM fallback] openai:${model} failed: ${msg.slice(0, 120)}`);
    }
  }

  if (errors.length === 0) {
    throw new Error('No LLM API key is configured (set GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, or OPENAI_API_KEY).');
  }
  throw new Error('All configured AI translation providers are currently busy or unavailable. Please click Retry in a moment.');
}

export async function translateText(ancientText, scriptType = '') {
  const scriptContext = scriptType ? ` written in ${scriptType} script` : '';
  const prompt = `${SYSTEM_PROMPT}

Translate the following ancient Sri Lankan inscription text${scriptContext}:

"${ancientText}"`;

  const { text: responseText, provider } = await generateWithFallback(prompt);
  console.log(`[translateText] succeeded via ${provider}`);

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
 * in a SINGLE LLM request (using the same automatic multi-LLM fallback chain).
 */
export async function translateUiTexts(texts, targetLang = 'si') {
  if (!Array.isArray(texts) || texts.length === 0) return [];
  if (!hasAnyLlmConfigured()) {
    throw new Error('No LLM API key is configured');
  }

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

  const { text: raw, provider } = await generateWithFallback(prompt);
  console.log(`[translateUiTexts] succeeded via ${provider}`);
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  const parsed = JSON.parse(cleaned);
  if (!Array.isArray(parsed) || parsed.length !== texts.length) {
    throw new Error('Unexpected translation batch response shape');
  }

  return parsed.map((item, idx) => (typeof item === 'string' && item.trim() ? item.trim() : texts[idx]));
}
