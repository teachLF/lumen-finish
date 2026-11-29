import { getEnvConfig } from './supabase.js';

/**
 * محول TokenHarbor المتوافق مع واجهة OpenAI Chat Completions.
 *
 * كيفية التعديل إذا كان مزود TokenHarbor يستخدم تنسيقاً مختلفاً:
 * 1) عدّل دالة buildProviderPayload() لتغيير أسماء الحقول المرسلة.
 * 2) عدّل دالة extractStreamDelta() لتطابق مسار النص في رسائل SSE.
 * 3) عدّل دالة extractJsonContent() لتطابق مسار النص في الاستجابة غير المتدفقة.
 */

export function resolveTokenHarborEndpoint(rawUrl) {
  const base = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!base) return '';
  if (base.endsWith('/chat/completions')) return base;
  if (base.endsWith('/v1')) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

export function buildProviderPayload({
  model,
  messages,
  temperature = 0.7,
  maxTokens = 2048,
  stream = true,
}) {
  return {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
    stream,
  };
}

export function extractStreamDelta(parsed) {
  if (!parsed || typeof parsed !== 'object') return '';
  const choice = parsed.choices?.[0];
  if (typeof choice?.delta?.content === 'string' && choice.delta.content.length > 0) {
    return choice.delta.content;
  }
  if (typeof choice?.delta?.text === 'string' && choice.delta.text.length > 0) {
    return choice.delta.text;
  }
  if (typeof choice?.message?.content === 'string' && choice.message.content.length > 0) {
    return choice.message.content;
  }
  if (typeof parsed.delta === 'string') return parsed.delta;
  if (typeof parsed.content === 'string') return parsed.content;
  if (typeof parsed.text === 'string') return parsed.text;
  return '';
}

export function extractReasoningDelta(parsed) {
  if (!parsed || typeof parsed !== 'object') return '';
  const choice = parsed.choices?.[0];
  if (typeof choice?.delta?.reasoning_content === 'string') return choice.delta.reasoning_content;
  if (typeof choice?.delta?.reasoning === 'string') return choice.delta.reasoning;
  return '';
}

export function extractJsonContent(parsed) {
  if (!parsed || typeof parsed !== 'object') return '';
  const choice = parsed.choices?.[0];
  if (choice?.message?.content) return choice.message.content;
  if (typeof choice?.text === 'string') return choice.text;
  if (typeof parsed.output_text === 'string') return parsed.output_text;
  if (typeof parsed.reply === 'string') return parsed.reply;
  if (typeof parsed.content === 'string') return parsed.content;
  return '';
}

export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(String(text).length / 3);
}

export function buildContextMessages({
  systemPrompt,
  memorySummary = '',
  history = [],
  userMessage,
  searchContext = '',
  maxContextMessages = 14,
  maxContextTokens = 6500,
}) {
  const result = [];

  const fullSystemParts = [
    systemPrompt ||
      'أنت Lumen، مساعد ذكاء اصطناعي عربي متقدم، دقيق، ومفيد. أجب بلغة عربية فصيحة واضحة أو بلغة المستخدم.',
  ];

  if (memorySummary) {
    fullSystemParts.push(`ملخص السياق السابق للمحادثة:\n${memorySummary}`);
  }

  if (searchContext) {
    fullSystemParts.push(searchContext);
  }

  const systemContent = fullSystemParts.join('\n\n---\n\n');
  result.push({ role: 'system', content: systemContent });

  let budget = maxContextTokens - estimateTokens(systemContent) - estimateTokens(userMessage);
  const slicedHistory = history.slice(-Math.max(2, maxContextMessages));
  const selected = [];

  for (let i = slicedHistory.length - 1; i >= 0; i -= 1) {
    const msg = slicedHistory[i];
    if (!msg || !msg.content || !['user', 'assistant'].includes(msg.role)) continue;
    const tokens = estimateTokens(msg.content);
    if (budget - tokens < 0 && selected.length >= 2) break;
    budget -= tokens;
    selected.unshift({ role: msg.role, content: msg.content });
  }

  result.push(...selected);
  result.push({ role: 'user', content: userMessage });
  return result;
}

export async function callTokenHarbor({
  messages,
  modelOverride = '',
  temperature = 0.7,
  maxTokens = 2048,
  stream = true,
  signal = undefined,
}) {
  const { thUrl, thKey, thModel } = getEnvConfig();
  const endpoint = resolveTokenHarborEndpoint(thUrl);
  const model = (modelOverride || thModel || 'gpt-4o-mini').trim();

  if (!endpoint || !thKey) {
    throw new Error('إعدادات TokenHarbor (TH_URL و TH_KEY) غير مضبوطة على الخادم.');
  }

  const payload = buildProviderPayload({
    model,
    messages,
    temperature,
    maxTokens,
    stream,
  });

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${thKey}`,
      'Content-Type': 'application/json',
      Accept: stream ? 'text/event-stream, application/json' : 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  });

  return { response, model };
}

export async function summarizeConversation({ existingSummary = '', messages = [] }) {
  if (!Array.isArray(messages) || messages.length === 0) return existingSummary;

  const transcript = messages
    .slice(-16)
    .map((m) => `${m.role === 'user' ? 'المستخدم' : 'Lumen'}: ${String(m.content).slice(0, 700)}`)
    .join('\n');

  const promptMessages = [
    {
      role: 'system',
      content:
        'لخّص المحادثة التالية في نقاط عربية موجزة تحفظ الحقائق والقرارات والتفضيلات المهمة للاستمرار في الحوار لاحقاً دون إطالة (أقل من 180 كلمة).',
    },
    {
      role: 'user',
      content: `${existingSummary ? `الملخص السابق:\n${existingSummary}\n\n` : ''}الرسائل الجديدة:\n${transcript}`,
    },
  ];

  const { response } = await callTokenHarbor({
    messages: promptMessages,
    temperature: 0.3,
    maxTokens: 400,
    stream: false,
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) return existingSummary;
  const json = await response.json();
  const summary = extractJsonContent(json).trim();
  return summary || existingSummary;
}
