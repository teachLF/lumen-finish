import { getEnvConfig } from './supabase';

export interface ChatMessageParam {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export function resolveTokenHarborEndpoint(rawUrl: string): string {
  const base = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!base) return '';
  if (base.endsWith('/chat/completions')) return base;
  if (base.endsWith('/v1')) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

export function extractStreamDelta(parsed: Record<string, unknown>): string {
  const choices = parsed.choices as
    | Array<{ delta?: { content?: string; text?: string }; message?: { content?: string } }>
    | undefined;
  const choice = choices?.[0];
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

export function extractReasoningDelta(parsed: Record<string, unknown>): string {
  const choices = parsed.choices as
    | Array<{ delta?: { reasoning_content?: string; reasoning?: string } }>
    | undefined;
  const delta = choices?.[0]?.delta;
  if (typeof delta?.reasoning_content === 'string') return delta.reasoning_content;
  if (typeof delta?.reasoning === 'string') return delta.reasoning;
  return '';
}

export function extractJsonContent(parsed: Record<string, unknown>): string {
  const choices = parsed.choices as Array<{ message?: { content?: string }; text?: string }> | undefined;
  const choice = choices?.[0];
  if (choice?.message?.content) return choice.message.content;
  if (typeof choice?.text === 'string') return choice.text;
  if (typeof parsed.output_text === 'string') return parsed.output_text;
  if (typeof parsed.reply === 'string') return parsed.reply;
  if (typeof parsed.content === 'string') return parsed.content;
  return '';
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3);
}

export function buildContextMessages(params: {
  systemPrompt?: string;
  memorySummary?: string;
  history?: Array<{ role: string; content: string }>;
  userMessage: string;
  searchContext?: string;
  maxContextMessages?: number;
  maxContextTokens?: number;
}): ChatMessageParam[] {
  const result: ChatMessageParam[] = [];
  const fullSystemParts = [
    params.systemPrompt ||
      'أنت Lumen، مساعد ذكاء اصطناعي عربي متقدم، دقيق، ومفيد. أجب بلغة عربية فصيحة واضحة أو بلغة المستخدم.',
  ];

  if (params.memorySummary) {
    fullSystemParts.push(`ملخص السياق السابق للمحادثة:\n${params.memorySummary}`);
  }
  if (params.searchContext) {
    fullSystemParts.push(params.searchContext);
  }

  const systemContent = fullSystemParts.join('\n\n---\n\n');
  result.push({ role: 'system', content: systemContent });

  const maxTokens = params.maxContextTokens ?? 6500;
  let budget = maxTokens - estimateTokens(systemContent) - estimateTokens(params.userMessage);
  const sliced = (params.history || []).slice(-Math.max(2, params.maxContextMessages ?? 14));
  const selected: ChatMessageParam[] = [];

  for (let i = sliced.length - 1; i >= 0; i -= 1) {
    const msg = sliced[i];
    if (!msg?.content || (msg.role !== 'user' && msg.role !== 'assistant')) continue;
    const tokens = estimateTokens(msg.content);
    if (budget - tokens < 0 && selected.length >= 2) break;
    budget -= tokens;
    selected.unshift({ role: msg.role, content: msg.content });
  }

  result.push(...selected);
  result.push({ role: 'user', content: params.userMessage });
  return result;
}

export async function callTokenHarbor(params: {
  messages: ChatMessageParam[];
  modelOverride?: string;
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  signal?: AbortSignal;
}) {
  const { thUrl, thKey, thModel } = getEnvConfig();
  const endpoint = resolveTokenHarborEndpoint(thUrl);
  const model = (params.modelOverride || thModel || 'gpt-4o-mini').trim();

  if (!endpoint || !thKey) {
    throw new Error('إعدادات TokenHarbor (TH_URL و TH_KEY) غير مضبوطة على الخادم.');
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${thKey}`,
      'Content-Type': 'application/json',
      Accept: params.stream !== false ? 'text/event-stream, application/json' : 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: params.messages,
      temperature: params.temperature ?? 0.7,
      max_tokens: params.maxTokens ?? 2048,
      stream: params.stream !== false,
    }),
    signal: params.signal,
  });

  return { response, model };
}

export async function summarizeConversation(params: {
  existingSummary?: string;
  messages: Array<{ role: string; content: string }>;
}): Promise<string> {
  if (!params.messages.length) return params.existingSummary || '';

  const transcript = params.messages
    .slice(-16)
    .map((m) => `${m.role === 'user' ? 'المستخدم' : 'Lumen'}: ${m.content.slice(0, 700)}`)
    .join('\n');

  const { response } = await callTokenHarbor({
    messages: [
      {
        role: 'system',
        content:
          'لخّص المحادثة التالية في نقاط عربية موجزة تحفظ الحقائق والقرارات والتفضيلات المهمة للاستمرار في الحوار لاحقاً دون إطالة (أقل من 180 كلمة).',
      },
      {
        role: 'user',
        content: `${params.existingSummary ? `الملخص السابق:\n${params.existingSummary}\n\n` : ''}الرسائل الجديدة:\n${transcript}`,
      },
    ],
    temperature: 0.3,
    maxTokens: 400,
    stream: false,
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) return params.existingSummary || '';
  const json = (await response.json()) as Record<string, unknown>;
  return extractJsonContent(json).trim() || params.existingSummary || '';
}
