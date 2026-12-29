import { GoogleGenAI } from '@google/genai';
import {
  MAX_AUDIO_BASE64_CHARS,
  VercelRequestLike,
  VercelResponseLike,
  enforceApiSecurity,
  sanitizeOutputText,
} from './_security.js';

interface TranslateAudioBody {
  audioBase64?: string;
  mimeType?: string;
  direction?: 'auto' | 'en_to_hi' | 'hi_to_en' | 'en_to_es' | 'es_to_en';
  englishLocale?: 'en-US' | 'en-IN' | 'en-GB' | 'en-AU';
  tone?: 'family' | 'warm' | 'casual' | 'formal' | 'direct';
}

const MAX_BASE64_LENGTH = MAX_AUDIO_BASE64_CHARS;
const MIN_BASE64_LENGTH = 350;

function parseBody(raw: unknown): TranslateAudioBody {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as TranslateAudioBody;
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object') {
    return raw as TranslateAudioBody;
  }
  return {};
}

function accentDisplayName(accent: string): string {
  switch (accent) {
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

function sanitizeMimeType(mime?: string): string | null {
  if (!mime || typeof mime !== 'string') return 'audio/webm';
  const clean = mime.split(';')[0].trim().toLowerCase();
  if (!clean) return 'audio/webm';
  if (clean.startsWith('audio/')) return clean;
  return null;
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
      error: 'Invalid audio translation request (400). Please try recording again.',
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
    error: `Audio translation failed (HTTP ${status}). Please tap Retry.`,
  };
}

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike
): Promise<void> {
  if (!enforceApiSecurity(req, res, { routeName: 'translate-audio', maxRequestsPerMin: 30 })) {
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
  const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';

  if (!audioBase64 || audioBase64.length < MIN_BASE64_LENGTH) {
    res.status(400).json({ error: 'Audio clip was empty or too short.', code: 'bad_request' });
    return;
  }

  if (audioBase64.length > MAX_BASE64_LENGTH) {
    res.status(413).json({
      error: 'Audio clip exceeds maximum allowed size.',
      code: 'payload_too_large',
    });
    return;
  }

  const mimeType = sanitizeMimeType(body.mimeType);
  if (!mimeType) {
    res.status(415).json({
      error: 'Unsupported media type. Please upload an audio file.',
      code: 'unsupported_media_type',
    });
    return;
  }
  const englishLocale =
    body.englishLocale === 'en-IN' ||
    body.englishLocale === 'en-GB' ||
    body.englishLocale === 'en-US' ||
    body.englishLocale === 'en-AU'
      ? body.englishLocale
      : 'en-AU';
  const accentLabel = accentDisplayName(englishLocale);

  const direction =
    body.direction === 'en_to_hi' || body.direction === 'en_to_es'
      ? 'en_to_hi'
      : body.direction === 'hi_to_en' || body.direction === 'es_to_en'
        ? 'hi_to_en'
        : 'auto';

  const directionRule =
    direction === 'en_to_hi'
      ? `DIRECTION LOCKED: The speaker is speaking ${accentLabel} (${englishLocale}). Transcribe in English and translate into warm, affectionate family Hindi (hi-IN, Devanagari script).`
      : direction === 'hi_to_en'
        ? `DIRECTION LOCKED: The speaker is speaking Hindi or Chhattisgarhi-blended Hindi (hi-IN / CG). Transcribe accurately in Devanagari and translate warmly into simple, natural ${accentLabel} (${englishLocale}).`
        : `AUTO-DETECT LANGUAGE: Detect whether the speaker spoke English (${accentLabel}) or Hindi / Chhattisgarhi (hi-IN / CG). If English -> translate into warm, affectionate family Hindi (hi-IN, Devanagari). If Hindi or Chhattisgarhi -> transcribe in Devanagari and translate warmly into simple, natural ${accentLabel} (${englishLocale}).`;

  const started = Date.now();
  const uploadBytes = Math.round((audioBase64.length * 3) / 4);
  const envModel = process.env.GEMINI_MODEL?.trim();
  const candidateModels = Array.from(
    new Set(
      [envModel, 'gemini-2.5-flash-lite', 'gemini-2.5-flash'].filter((m): m is string =>
        Boolean(m)
      )
    )
  );
  let lastModel = candidateModels[0];

  try {
    const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
    let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
    let lastErr: unknown = null;

    for (const activeModel of candidateModels) {
      lastModel = activeModel;
      try {
        response = await ai.models.generateContent({
          model: activeModel,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: 'Transcribe the spoken family audio or WhatsApp voice note accurately, detect source/target locales, and translate warmly in one step.',
                },
                {
                  inlineData: {
                    data: audioBase64,
                    mimeType,
                  },
                },
              ],
            },
          ],
          config: {
            temperature: 0.2,
            systemInstruction: [
              'You are VBridge Family, a calm, warm spoken voice interpreter for an Australian granddaughter (en-AU) and her family in India speaking Hindi blended with Chhattisgarhi (hi-IN / CG).',
              directionRule,
              'Always use a warm, affectionate Family tone — respectful for grandparents and simple, loving for kids.',
              'Understand casual Aussie phrasing/slang (mate, arvo, brekkie, heaps, no worries, kindy, footy, ta) AND Chhattisgarhi words/cadence (नोनी, दादी, मया, बने, सुग्घर, संगवारी, मोर, तोर, का हाल हे, खा लिस का, जोहार) naturally.',
              'Preserve ALL numbers, ages, times, dates, and family names verbatim.',
              'If the audio contains only silence or unintelligible background noise, return empty transcript and empty translatedText (never hallucinate speech).',
              'Optionally provide 1-2 short, warm suggested family replies in Devanagari Hindi (hi-IN) when the audio was Hindi/CG, or in simple English (en-AU) when the audio was English.',
              'Return ONLY valid JSON matching the requested schema.',
            ].join('\n'),
            responseMimeType: 'application/json',
            responseJsonSchema: {
              type: 'object',
              properties: {
                transcript: { type: 'string' },
                translatedText: { type: 'string' },
                detectedSourceLocale: {
                  type: 'string',
                  enum: ['en-AU', 'en-US', 'en-IN', 'en-GB', 'hi-IN'],
                },
                resolvedTargetLocale: {
                  type: 'string',
                  enum: ['en-AU', 'en-US', 'en-IN', 'en-GB', 'hi-IN'],
                },
                suggestedReplies: {
                  type: 'array',
                  items: { type: 'string' },
                },
                detectedVoiceGender: {
                  type: 'string',
                  enum: ['male', 'female', 'unknown'],
                },
              },
              required: [
                'transcript',
                'translatedText',
                'detectedSourceLocale',
                'resolvedTargetLocale',
              ],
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
    const latencyMs = Math.max(1, Date.now() - started);
    if (!rawText) {
      console.error(
        `[translate-audio] failed model=${lastModel} status=502 uploadBytes=${uploadBytes} mime=${mimeType} latencyMs=${latencyMs} error=empty_response`
      );
      res.status(502).json({
        error: 'Translation unavailable, please try again.',
        code: 'empty_response',
        status: 502,
      });
      return;
    }

    const jsonCandidate = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    const parsed = JSON.parse(jsonCandidate) as {
      transcript?: string;
      translatedText?: string;
      translation?: string;
      detectedSourceLocale?: string;
      resolvedTargetLocale?: string;
      suggestedReplies?: string[];
      detectedVoiceGender?: 'male' | 'female' | 'unknown';
    };

    const transcript = sanitizeOutputText(parsed.transcript ?? '');
    const translatedText = sanitizeOutputText(parsed.translatedText ?? parsed.translation ?? '');
    const suggestedReplies = Array.isArray(parsed.suggestedReplies)
      ? parsed.suggestedReplies
          .map((r) => sanitizeOutputText(String(r), 240))
          .filter(Boolean)
          .slice(0, 2)
      : [];

    const fallbackSource = direction === 'en_to_hi' ? englishLocale : 'hi-IN';
    const fallbackTarget = direction === 'en_to_hi' ? 'hi-IN' : englishLocale;
    const detectedSourceLocale = parsed.detectedSourceLocale || fallbackSource;
    const resolvedTargetLocale = parsed.resolvedTargetLocale || fallbackTarget;

    if (transcript && !translatedText) {
      console.error(
        `[translate-audio] failed model=${lastModel} status=502 uploadBytes=${uploadBytes} mime=${mimeType} latencyMs=${latencyMs} error=empty_translated_text`
      );
      res.status(502).json({
        error: 'Translation unavailable, please try again.',
        code: 'empty_response',
        status: 502,
      });
      return;
    }

    const effectiveReplies = transcript ? suggestedReplies : [];

    console.info(
      `[translate-audio] ok model=${lastModel} uploadBytes=${uploadBytes} mime=${mimeType} latencyMs=${latencyMs} dir=${direction}`
    );

    res.status(200).json({
      transcript,
      translatedText,
      detectedSourceLocale,
      resolvedTargetLocale,
      suggestedReplies: effectiveReplies,
      detectedVoiceGender: parsed.detectedVoiceGender ?? 'unknown',
      latencyMs,
      uploadBytes,
    });
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - started);
    const upstreamStatus = extractUpstreamStatus(err);
    const classified = classifyUpstreamError(upstreamStatus);
    const safeErr = redactSecrets(err instanceof Error ? err.message : 'Unknown upstream error');
    console.error(
      `[translate-audio] failed model=${lastModel} status=${upstreamStatus} uploadBytes=${uploadBytes} mime=${mimeType} latencyMs=${latencyMs} error=${safeErr}`
    );

    res.status(classified.httpStatus).json({
      error: classified.error,
      code: classified.code,
      status: classified.upstreamStatus,
      latencyMs,
      uploadBytes,
    });
  }
}
