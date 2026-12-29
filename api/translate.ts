import { GoogleGenAI } from '@google/genai';
import {
  MAX_TEXT_CHARS,
  VercelRequestLike,
  VercelResponseLike,
  enforceApiSecurity,
  sanitizeOutputText,
} from './_security.js';

interface TranslateBody {
  text?: string;
  direction?: 'auto' | 'en_to_hi' | 'hi_to_en' | 'en_to_es' | 'es_to_en';
  accent?: 'auto' | 'en-US' | 'en-IN' | 'en-GB' | 'en-AU';
  tone?: 'family' | 'warm' | 'casual' | 'formal' | 'direct';
  sourceLang?: string;
  targetLang?: string;
  model?: 'gemini-2.5-flash-lite' | 'gemini-2.5-flash';
  stream?: boolean;
  rollingContext?: Array<{ speaker: string; source: string; translated: string }>;
  glossaryTerms?: Array<{ term: string; notes?: string }>;
}

const MAX_TEXT_LENGTH = MAX_TEXT_CHARS;

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;
const HINDI_CG_ROMANIZED_REGEX =
  /\b(namaste|kaise|kaisa|kaisi|khana|khaana|yaad|pyaar|maya|bane|ka hal|sapne|accha|achha|theek|thik|haan|nahi|kya|tum|aap|ham|tor|mor|aaj|kal|kha lis|hais|johar|sugghar|sangwari|dadi|dada|nani|nana|noni|beta|beti|bua|chacha|chachi|mama|mami)\b/i;

function accentDisplayName(locale: string): string {
  switch (locale) {
    case 'en-IN':
      return 'Indian English';
    case 'en-GB':
      return 'British English';
    case 'en-US':
      return 'US English';
    case 'en-AU':
    default:
      return 'Australian English';
  }
}

function parseBody(raw: unknown): TranslateBody {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as TranslateBody;
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object') return raw as TranslateBody;
  return {};
}

function redactSecrets(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
}

function extractUpstreamStatus(err: unknown): number {
  const e = err as { status?: number; statusCode?: number; code?: number };
  if (typeof e?.status === 'number' && e.status >= 400 && e.status < 600) return e.status;
  if (typeof e?.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 600) {
    return e.statusCode;
  }
  if (typeof e?.code === 'number' && e.code >= 400 && e.code < 600) return e.code;
  return 502;
}

function classifyUpstreamError(status: number): {
  httpStatus: number;
  upstreamStatus: number;
  code: string;
  error: string;
} {
  if (status === 400) {
    return {
      httpStatus: 400,
      upstreamStatus: 400,
      code: 'bad_request',
      error: 'Invalid translation request (400). Please try again.',
    };
  }
  if (status === 401 || status === 403) {
    return {
      httpStatus: status,
      upstreamStatus: status,
      code: 'invalid_api_key',
      error: `Gemini API key rejected (HTTP ${status}).`,
    };
  }
  if (status === 404) {
    return {
      httpStatus: 502,
      upstreamStatus: 404,
      code: 'model_not_found',
      error: 'Configured Gemini model is unavailable (404). Please check model access.',
    };
  }
  if (status === 429) {
    return {
      httpStatus: 429,
      upstreamStatus: 429,
      code: 'rate_limited',
      error: 'Rate limited (429) — please wait a few seconds and tap Retry.',
    };
  }
  return {
    httpStatus: 502,
    upstreamStatus: status,
    code: 'upstream_error',
    error: `Translation service error (HTTP ${status}) — please tap Retry.`,
  };
}

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike
): Promise<void> {
  if (!enforceApiSecurity(req, res, { routeName: 'translate', maxRequestsPerMin: 60 })) {
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({
      error: 'Translation unavailable, please try again.',
      code: 'server_unconfigured',
    });
    return;
  }

  const body = parseBody(req.body);
  const text = typeof body.text === 'string' ? body.text.trim() : '';

  if (!text) {
    res.status(400).json({ error: 'Missing required "text" field.', code: 'bad_request' });
    return;
  }

  if (text.length > MAX_TEXT_LENGTH) {
    res.status(413).json({
      error: `Input exceeds maximum allowed length of ${MAX_TEXT_LENGTH} characters.`,
      code: 'payload_too_large',
    });
    return;
  }

  const accent =
    body.accent === 'en-IN' ||
    body.accent === 'en-GB' ||
    body.accent === 'en-US' ||
    body.accent === 'en-AU'
      ? body.accent
      : 'en-AU';

  const normalizedDir =
    body.direction === 'en_to_hi' || body.direction === 'en_to_es'
      ? 'en_to_hi'
      : body.direction === 'hi_to_en' || body.direction === 'es_to_en'
        ? 'hi_to_en'
        : 'auto';

  const sourceLang =
    typeof body.sourceLang === 'string' && body.sourceLang !== 'es-MX'
      ? body.sourceLang
      : normalizedDir === 'hi_to_en'
        ? 'hi-IN'
        : accent;
  const targetLang =
    typeof body.targetLang === 'string' && body.targetLang !== 'es-MX'
      ? body.targetLang
      : normalizedDir === 'hi_to_en'
        ? accent
        : 'hi-IN';

  const envModel = process.env.GEMINI_MODEL?.trim();
  const requestedModel =
    body.model === 'gemini-2.5-flash' || body.model === 'gemini-2.5-flash-lite'
      ? body.model
      : envModel || 'gemini-2.5-flash-lite';
  const candidateModels = Array.from(
    new Set(
      [envModel, requestedModel, 'gemini-2.5-flash-lite', 'gemini-2.5-flash'].filter(
        (m): m is string => Boolean(m)
      )
    )
  );

  const accentName = accentDisplayName(accent);

  const directionLine =
    normalizedDir === 'auto'
      ? `DIRECTION: Auto-detect whether the input is English (${accent}) or Hindi / Chhattisgarhi (hi-IN / CG) and translate to the opposite language.`
      : `DIRECTION LOCKED: Translate strictly from ${sourceLang} to ${targetLang}.`;

  const glossaryBlock =
    Array.isArray(body.glossaryTerms) && body.glossaryTerms.length > 0
      ? `FAMILY GLOSSARY (preserve exact names & kinship terms verbatim):\n${body.glossaryTerms
          .slice(0, 25)
          .map((g) => `- "${String(g.term)}"${g.notes ? ` (${String(g.notes)})` : ''}`)
          .join('\n')}`
      : '';

  const systemInstruction = [
    'You are VBridge Family, a calm, warm, real-time spoken voice interpreter connecting an Australian granddaughter (en-AU) with her family and grandparents in India (Hindi hi-IN blended with Chhattisgarhi CG).',
    'TONE: Always use a warm, affectionate, natural Family tone — respectful and gentle for grandparents/elders (use warm Hindi "आप" / affectionate terms naturally), and clear, simple, loving English for grandkids.',
    'AUSTRALIAN ENGLISH (en-AU) AWARENESS: Naturally understand casual Aussie phrasing, kids\' speech, and slang (mate, arvo, brekkie, heaps, no worries, ta, kindy, footy, sunnies, servo, takeaway, Maccas, chook, jumper, lollipop, bin) and translate the warm meaning — never stiff literal translations.',
    'HINDI + CHHATTISGARHI (hi-IN / CG) AWARENESS: Naturally recognize spoken Hindi blended with Chhattisgarhi words, grammar, and affectionate cadence (e.g., नोनी/noni = little girl/sweetheart, मया/maya = love, बने/bane = good/well, सुग्घर/sugghar = lovely/beautiful, संगवारी/sangwari = friend, मोर/mor = my, तोर/tor = your, का हाल हे/ka hal he = how are you, खा लिस का/kha lis ka = did you eat, जोहार/johar = warm greeting, दादी/दादा/नानी/नाना/बुआ/चाचा/मामा). Translate warmly into simple, natural Australian English.',
    'When translating FROM English INTO Hindi/CG, output clear, natural Devanagari Hindi (hi-IN) that sounds warm and familiar to a Chhattisgarh family (ready for hi-IN Text-to-Speech).',
    `When translating FROM Hindi/Chhattisgarhi INTO English, respond in warm, simple, natural ${accentName} (${accent}).`,
    'NUMBERS, TIMES & NAMES RULE: Preserve ALL digits, ages, times (7:30 pm), dates, phone numbers, and family names (Dadi, Dada, Nani, Nana, etc.) verbatim — NEVER alter, round, or drop them.',
    directionLine,
    glossaryBlock,
    'Return ONLY valid JSON matching the requested schema.',
  ]
    .filter(Boolean)
    .join('\n');

  const contextPrefix =
    Array.isArray(body.rollingContext) && body.rollingContext.length > 0
      ? `Recent conversation context:\n${body.rollingContext
          .slice(-3)
          .map((c, idx) => `${idx + 1}. [${c.speaker}] "${c.source}" => "${c.translated}"`)
          .join('\n')}\n\n`
      : '';

  const userPrompt = `${contextPrefix}Translate this family utterance warmly and accurately:\n"${text}"`;

  const started = Date.now();
  let lastModel = candidateModels[0];

  try {
    const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });

    // Low-latency SSE streaming path: first words land in < 1s in 1:1 Output Card
    if (body.stream === true && typeof res.write === 'function') {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      const streamInstruction = [
        systemInstruction,
        'STREAMING OUTPUT RULE: Output ONLY the final natural spoken translation text (Devanagari for Hindi, plain text for English). Do NOT output JSON, markdown, quotes, or commentary. Preserve all numbers, times, and family names verbatim.',
      ].join('\n');

      let lastStreamErr: unknown = null;
      for (const activeModel of candidateModels) {
        lastModel = activeModel;
        try {
          const streamIter = await ai.models.generateContentStream({
            model: activeModel,
            contents: userPrompt,
            config: {
              systemInstruction: streamInstruction,
              temperature: 0.2,
            },
          });

          let fullText = '';
          for await (const chunk of streamIter) {
            const piece = chunk?.text ?? '';
            if (piece) {
              fullText += piece;
              res.write(`event: delta\ndata: ${JSON.stringify({ delta: piece })}\n\n`);
            }
          }

          const cleanedOut = sanitizeOutputText(fullText);
          if (!cleanedOut) {
            console.error(
              `[translate] failed mode=stream model=${activeModel} status=502 latencyMs=${Date.now() - started} error=empty_stream`
            );
            res.write(
              `event: error\ndata: ${JSON.stringify({
                error: 'Gemini returned an empty translation stream. Please tap Retry.',
                code: 'empty_response',
                status: 502,
              })}\n\n`
            );
            res.end();
            return;
          }

          const outputIsDevanagari = DEVANAGARI_REGEX.test(cleanedOut);
          const inputLooksHindiCg =
            DEVANAGARI_REGEX.test(text) || (!outputIsDevanagari && HINDI_CG_ROMANIZED_REGEX.test(text));
          const detectedSourceLocale =
            normalizedDir === 'auto' ? (inputLooksHindiCg ? 'hi-IN' : accent) : sourceLang;
          const resolvedTargetLocale =
            normalizedDir === 'auto' ? (inputLooksHindiCg ? accent : 'hi-IN') : targetLang;

          res.write(
            `event: done\ndata: ${JSON.stringify({
              translatedText: cleanedOut,
              detectedTone: 'family',
              detectedSourceLocale,
              resolvedTargetLocale,
              latencyMs: Math.max(1, Date.now() - started),
            })}\n\n`
          );
          res.end();
          return;
        } catch (streamErr) {
          lastStreamErr = streamErr;
          const st = extractUpstreamStatus(streamErr);
          if (st === 404 || st === 503) {
            continue;
          }
          break;
        }
      }

      const upstreamStatus = extractUpstreamStatus(lastStreamErr);
      const classified = classifyUpstreamError(upstreamStatus);
      const safeErr = redactSecrets(
        lastStreamErr instanceof Error ? lastStreamErr.message : 'Upstream Gemini stream failed'
      );
      console.error(
        `[translate] failed mode=stream model=${lastModel} status=${upstreamStatus} latencyMs=${Date.now() - started} error=${safeErr}`
      );
      res.write(
        `event: error\ndata: ${JSON.stringify({
          error: classified.error,
          code: classified.code,
          status: classified.upstreamStatus,
        })}\n\n`
      );
      res.end();
      return;
    }

    let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
    let lastErr: unknown = null;
    for (const activeModel of candidateModels) {
      lastModel = activeModel;
      try {
        response = await ai.models.generateContent({
          model: activeModel,
          contents: userPrompt,
          config: {
            systemInstruction,
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseJsonSchema: {
              type: 'object',
              properties: {
                translatedText: {
                  type: 'string',
                  description:
                    'Warm, natural spoken translation ready for Text-to-Speech (Devanagari for Hindi).',
                },
                detectedTone: {
                  type: 'string',
                  enum: ['family', 'warm', 'casual', 'formal', 'direct'],
                  description: 'Conversational register applied (default family).',
                },
                altPhrase: {
                  type: 'string',
                  description: 'Optional brief warm alternative or Chhattisgarhi note.',
                },
                detectedSourceLocale: {
                  type: 'string',
                  enum: ['en-AU', 'en-US', 'en-IN', 'en-GB', 'hi-IN'],
                },
                resolvedTargetLocale: {
                  type: 'string',
                  enum: ['en-AU', 'en-US', 'en-IN', 'en-GB', 'hi-IN'],
                },
              },
              required: ['translatedText', 'detectedTone'],
            },
          },
        });
        break;
      } catch (err) {
        lastErr = err;
        const st = extractUpstreamStatus(err);
        if (st === 404 || st === 503) continue;
        throw err;
      }
    }

    if (!response) {
      throw lastErr ?? new Error('No Gemini model succeeded');
    }

    const rawText = response.text?.trim() ?? '';
    if (!rawText) {
      console.error(
        `[translate] failed mode=json model=${lastModel} status=502 latencyMs=${Date.now() - started} error=empty_response`
      );
      res.status(502).json({
        error: 'Gemini returned an empty response.',
        code: 'empty_response',
        status: 502,
      });
      return;
    }

    const jsonCandidate = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let translatedText = '';
    let detectedTone = 'family';
    let altPhrase = '';
    let detectedSourceLocale = sourceLang;
    let resolvedTargetLocale = targetLang;

    try {
      const parsed = JSON.parse(jsonCandidate) as {
        translatedText?: string;
        translation?: string;
        detectedTone?: string;
        altPhrase?: string;
        detectedSourceLocale?: string;
        resolvedTargetLocale?: string;
      };
      translatedText = sanitizeOutputText(parsed.translatedText ?? parsed.translation ?? '');
      if (parsed.detectedTone) detectedTone = parsed.detectedTone;
      if (typeof parsed.altPhrase === 'string') {
        altPhrase = sanitizeOutputText(parsed.altPhrase, 600);
      }
      if (parsed.detectedSourceLocale) detectedSourceLocale = parsed.detectedSourceLocale;
      if (parsed.resolvedTargetLocale) resolvedTargetLocale = parsed.resolvedTargetLocale;
    } catch {
      translatedText = sanitizeOutputText(rawText);
    }

    if (!translatedText) {
      console.error(
        `[translate] failed mode=json model=${lastModel} status=502 latencyMs=${Date.now() - started} error=empty_translated_text`
      );
      res.status(502).json({
        error: 'Translation unavailable, please try again.',
        code: 'empty_response',
        status: 502,
      });
      return;
    }

    res.status(200).json({
      translatedText,
      detectedTone,
      altPhrase: altPhrase || undefined,
      detectedSourceLocale,
      resolvedTargetLocale,
      latencyMs: Math.max(1, Date.now() - started),
    });
  } catch (err) {
    const upstreamStatus = extractUpstreamStatus(err);
    const classified = classifyUpstreamError(upstreamStatus);
    const safeErr = redactSecrets(err instanceof Error ? err.message : 'Unknown upstream error');
    console.error(
      `[translate] failed mode=json model=${lastModel} status=${upstreamStatus} latencyMs=${Date.now() - started} error=${safeErr}`
    );
    res.status(classified.httpStatus).json({
      error: classified.error,
      code: classified.code,
      status: classified.upstreamStatus,
    });
  }
}
