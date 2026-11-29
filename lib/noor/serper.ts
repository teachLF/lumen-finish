import { getEnvConfig } from './supabase';
import { isSafeHttpUrl, sanitizeText } from './security';

const SERPER_ENDPOINT = 'https://google.serper.dev/search';

export interface SearchSource {
  position: number;
  title: string;
  link: string;
  snippet: string;
}

export async function searchWeb(query: string, num = 5) {
  const { serperApiKey } = getEnvConfig();
  const cleanQuery = sanitizeText(query, 400);

  if (!cleanQuery) {
    return { ok: false, results: [] as SearchSource[], contextText: '', error: 'استعلام البحث فارغ.' };
  }

  if (!serperApiKey) {
    return {
      ok: false,
      results: [] as SearchSource[],
      contextText: '',
      error: 'مفتاح SERPER_API_KEY غير مضبوط على الخادم.',
    };
  }

  const hl = /[\u0600-\u06FF]/.test(cleanQuery) ? 'ar' : 'en';

  try {
    const response = await fetch(SERPER_ENDPOINT, {
      method: 'POST',
      headers: {
        'X-API-KEY': serperApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: cleanQuery, num: Math.min(Math.max(num, 1), 8), hl, gl: 'sa' }),
      signal: AbortSignal.timeout(9000),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      let providerMsg = '';
      try {
        const parsedErr = JSON.parse(errBody) as { message?: string; error?: string };
        providerMsg = parsedErr.message || parsedErr.error || '';
      } catch {
        providerMsg = errBody.slice(0, 140);
      }

      const lower = providerMsg.toLowerCase();
      let friendlyError = `تعذر إتمام البحث (${response.status}).`;
      if (response.status === 401 || response.status === 403) {
        if (lower.includes('credit') || lower.includes('limit') || lower.includes('quota')) {
          friendlyError = 'نفد رصيد البحث في حساب Serper.dev (403).';
        } else {
          friendlyError =
            'مفتاح SERPER_API_KEY مرفوض من serper.dev (403 Unauthorized) — تأكد من نسخ مفتاح API الصحيح من لوحة serper.dev دون مسافات أو اقتباس.';
        }
      } else if (providerMsg) {
        friendlyError = `تعذر إتمام البحث (${response.status}): ${sanitizeText(providerMsg, 120)}`;
      }

      return {
        ok: false,
        results: [] as SearchSource[],
        contextText: '',
        error: friendlyError,
      };
    }

    const data = await response.json();
    const sources: SearchSource[] = [];

    if (data.answerBox && (data.answerBox.answer || data.answerBox.snippet)) {
      if (isSafeHttpUrl(data.answerBox.link)) {
        sources.push({
          position: 1,
          title: sanitizeText(data.answerBox.title || 'ملخص فوري', 180),
          link: String(data.answerBox.link).trim(),
          snippet: sanitizeText(data.answerBox.answer || data.answerBox.snippet || '', 400),
        });
      }
    }

    const organic = Array.isArray(data.organic) ? data.organic : [];
    for (const item of organic) {
      if (sources.length >= num) break;
      if (!isSafeHttpUrl(item?.link)) continue;
      const cleanLink = String(item.link).trim();
      if (sources.some((s) => s.link === cleanLink)) continue;

      sources.push({
        position: sources.length + 1,
        title: sanitizeText(item.title || cleanLink, 180),
        link: cleanLink,
        snippet: sanitizeText(item.snippet || '', 420),
      });
    }

    const contextLines = sources.map(
      (s, idx) => `[${idx + 1}] ${s.title}\nالرابط: ${s.link}\nالملخص: ${s.snippet}`
    );

    const contextText =
      sources.length > 0
        ? `نتائج بحث الويب الحديثة لاستعلام "${cleanQuery}":\n\n${contextLines.join('\n\n')}\n\nاستخدم هذه النتائج في إجابتك عند الحاجة، واذكر المراجع بأرقامها [1]، [2] بدقة دون اختلاق روابط.`
        : '';

    return { ok: true, results: sources, contextText, error: null };
  } catch {
    return {
      ok: false,
      results: [] as SearchSource[],
      contextText: '',
      error: 'انتهت مهلة الاتصال بخدمة البحث.',
    };
  }
}
