import { after, NextRequest } from 'next/server';
import { requireAuth } from '@/lib/noor/auth';
import { searchWeb } from '@/lib/noor/serper';
import {
  buildContextMessages,
  callTokenHarbor,
  estimateTokens,
  extractJsonContent,
  extractReasoningDelta,
  extractStreamDelta,
  summarizeConversation,
} from '@/lib/noor/tokenharbor';
import {
  checkRateLimit,
  errorJson,
  getClientIp,
  isValidUuid,
  sanitizeText,
  writeAuditLog,
} from '@/lib/noor/security';

function deriveChatTitle(prompt: string): string {
  const cleaned = prompt
    .replace(/\s+/g, ' ')
    .replace(/[`*_#>]/g, '')
    .trim();
  if (!cleaned) return 'محادثة جديدة';
  return cleaned.length > 48 ? `${cleaned.slice(0, 48).trim()}...` : cleaned;
}

export async function POST(req: NextRequest) {
  const [authRes, rawBody] = await Promise.all([
    requireAuth(req, { skipAdminCheck: true }),
    req.json().catch(() => null),
  ]);

  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

  const ip = getClientIp(req);
  const rate = checkRateLimit(`chat:${auth.user.id}`, 20, 60_000);
  if (!rate.allowed) {
    return errorJson(429, `تم إرسال طلبات كثيرة. حاول مجدداً بعد ${rate.retryAfterSec} ثانية.`);
  }

  if (!rawBody || typeof rawBody !== 'object') {
    return errorJson(400, 'تنسيق البيانات غير صالح.');
  }
  const body = rawBody as Record<string, unknown>;

  const userMessage = sanitizeText(body.message, 8000);
  if (!userMessage) {
    return errorJson(400, 'يرجى كتابة رسالة قبل الإرسال.');
  }

  const requestedChatId = typeof body.chatId === 'string' ? body.chatId.trim() : '';
  if (requestedChatId && !isValidUuid(requestedChatId)) {
    return errorJson(400, 'معرف المحادثة غير صالح.');
  }

  const regenerate = Boolean(body.regenerate);
  let useWebSearch = Boolean(body.useWebSearch);

  // تنفيذ كافة استعلامات ما قبل النموذج بالتوازي في دفعة واحدة لتقليل زمن الاستجابة
  const [settingsRes, quotaRes, chatRes, historyRes, memoryRes, searchRes] = await Promise.all([
    auth.supabaseAdmin
      .from('app_settings')
      .select('key, value')
      .in('key', ['model_config', 'web_search_enabled']),
    auth.supabaseAdmin.rpc('consume_daily_quota', {
      p_user_id: auth.user.id,
      p_used_search: useWebSearch,
    }),
    requestedChatId
      ? auth.supabaseAdmin
          .from('chats')
          .select('id, title, user_id')
          .eq('id', requestedChatId)
          .eq('user_id', auth.user.id)
          .maybeSingle()
      : auth.supabaseAdmin
          .from('chats')
          .insert({
            user_id: auth.user.id,
            title: deriveChatTitle(userMessage),
            web_search_enabled: useWebSearch,
          })
          .select('id, title, user_id')
          .single(),
    requestedChatId
      ? auth.supabaseAdmin
          .from('messages')
          .select('id, role, content, created_at')
          .eq('chat_id', requestedChatId)
          .eq('user_id', auth.user.id)
          .order('created_at', { ascending: true })
          .limit(40)
      : Promise.resolve({ data: [] }),
    requestedChatId
      ? auth.supabaseAdmin
          .from('memory_summaries')
          .select('summary, message_count_summarized')
          .eq('chat_id', requestedChatId)
          .eq('user_id', auth.user.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    useWebSearch ? searchWeb(userMessage, 5) : Promise.resolve(null),
  ]);

  const settingsMap = new Map((settingsRes.data || []).map((r) => [r.key, r.value]));
  const modelConfig = (settingsMap.get('model_config') || {}) as Record<string, unknown>;
  if (settingsMap.get('web_search_enabled') === false) {
    useWebSearch = false;
  }

  if (chatRes.error || !chatRes.data) {
    return errorJson(
      requestedChatId ? 404 : 500,
      requestedChatId ? 'المحادثة غير موجودة أو لا تملك صلاحية الوصول إليها.' : 'تعذر إنشاء المحادثة.'
    );
  }
  const chat = chatRes.data as { id: string; title: string; user_id: string };

  const quotaRows = quotaRes.data;
  if (quotaRes.error || !Array.isArray(quotaRows) || quotaRows.length === 0) {
    await writeAuditLog({
      userId: auth.user.id,
      eventType: 'quota_rpc_error',
      severity: 'error',
      message: quotaRes.error?.message || 'فشل التحقق من الرصيد اليومي',
      ipAddress: ip,
    });
    return errorJson(500, 'تعذر التحقق من رصيد الرسائل اليومي.');
  }

  const quota = quotaRows[0] as {
    allowed: boolean;
    message_count: number;
    search_count: number;
    daily_limit: number;
    remaining: number;
  };

  if (!quota.allowed) {
    return errorJson(
      429,
      `لقد استهلكت الحد اليومي المسموح (${quota.daily_limit} رسائل). يتم تجديد الرصيد يومياً تلقائياً.`
    );
  }

  let searchResults: Array<{ position: number; title: string; link: string; snippet: string }> = [];
  let searchContext = '';
  let searchError: string | null = null;

  if (useWebSearch && searchRes) {
    searchResults = searchRes.results;
    searchContext = searchRes.contextText;
    if (!searchRes.ok && searchRes.error) {
      searchError = searchRes.error;
      after(() =>
        writeAuditLog({
          userId: auth.user.id,
          eventType: 'serper_search_warn',
          severity: 'warn',
          message: searchRes.error || 'Search warning',
          metadata: { chatId: chat.id },
          ipAddress: ip,
        })
      );
    }
  }

  let history = (historyRes.data || []) as Array<{ id: string; role: string; content: string }>;
  const memoryRow = memoryRes.data as { summary?: string; message_count_summarized?: number } | null;

  if (regenerate && history.length > 0) {
    const last = history[history.length - 1];
    if (last.role === 'assistant') {
      await auth.supabaseAdmin
        .from('messages')
        .delete()
        .eq('id', last.id)
        .eq('user_id', auth.user.id);
      history = history.slice(0, -1);
    }
    if (history.length > 0 && history[history.length - 1].role === 'user') {
      history = history.slice(0, -1);
    }
  }

  // حفظ رسالة المستخدم بالتوازي مع بدء استدعاء النموذج دون تأخير البث
  const saveUserPromise = !regenerate
    ? Promise.resolve(
        auth.supabaseAdmin.from('messages').insert({
          chat_id: chat.id,
          user_id: auth.user.id,
          role: 'user',
          content: userMessage,
          used_search: useWebSearch,
          token_estimate: estimateTokens(userMessage),
        })
      ).then(async ({ error: saveUserErr }) => {
        if (!saveUserErr && history.length === 0 && chat.title === 'محادثة جديدة') {
          const nextTitle = deriveChatTitle(userMessage);
          await auth.supabaseAdmin
            .from('chats')
            .update({ title: nextTitle, last_message_at: new Date().toISOString() })
            .eq('id', chat.id)
            .eq('user_id', auth.user.id);
          chat.title = nextTitle;
        }
        return saveUserErr;
      })
    : Promise.resolve(null);

  const promptMessages = buildContextMessages({
    systemPrompt: typeof modelConfig.system_prompt === 'string' ? modelConfig.system_prompt : undefined,
    memorySummary: memoryRow?.summary || '',
    history,
    userMessage,
    searchContext,
    maxContextMessages: Number(modelConfig.max_context_messages) || 14,
  });

  const quotaPayload = {
    messageCount: quota.message_count,
    searchCount: quota.search_count,
    dailyLimit: quota.daily_limit,
    remaining: quota.remaining,
  };

  const encoder = new TextEncoder();
  const formatSse = (event: string, data: unknown) =>
    encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(
        formatSse('meta', {
          chatId: chat.id,
          chatTitle: chat.title,
          sources: searchResults,
          searchError,
          quota: quotaPayload,
        })
      );

      let assistantText = '';
      let usedModel = typeof modelConfig.model === 'string' ? modelConfig.model : '';
      let sentThinkingSignal = false;

      const processSseLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line || line.startsWith(':') || !line.startsWith('data:')) return;
        const payloadStr = line.slice(5).trim();
        if (!payloadStr || payloadStr === '[DONE]') return;

        try {
          const parsed = JSON.parse(payloadStr) as Record<string, unknown>;
          const delta = extractStreamDelta(parsed);
          if (delta) {
            assistantText += delta;
            controller.enqueue(formatSse('delta', { text: delta }));
            return;
          }
          if (!sentThinkingSignal && extractReasoningDelta(parsed)) {
            sentThinkingSignal = true;
            controller.enqueue(formatSse('thinking', { status: 'reasoning' }));
          }
        } catch {
          // Skip partial chunk
        }
      };

      try {
        const { response: thResponse, model } = await callTokenHarbor({
          messages: promptMessages,
          modelOverride: usedModel,
          temperature:
            modelConfig.temperature !== undefined ? Number(modelConfig.temperature) : 0.7,
          maxTokens: Number(modelConfig.max_tokens) || 2048,
          stream: true,
          signal: req.signal,
        });
        usedModel = model;

        if (!thResponse.ok) {
          const errText = await thResponse.text().catch(() => '');
          after(() =>
            writeAuditLog({
              userId: auth.user.id,
              eventType: 'tokenharbor_http_error',
              severity: 'error',
              message: `TokenHarbor HTTP ${thResponse.status}`,
              metadata: { status: thResponse.status, bodySnippet: errText.slice(0, 240) },
              ipAddress: ip,
            })
          );
          controller.enqueue(
            formatSse('error', {
              error: `تعذر الحصول على رد من مزود الذكاء الاصطناعي (${thResponse.status}).`,
            })
          );
          await saveUserPromise;
          controller.close();
          return;
        }

        const contentType = (thResponse.headers.get('content-type') || '').toLowerCase();
        const isJsonOnly = contentType.includes('application/json');

        if (!isJsonOnly && thResponse.body) {
          const reader = thResponse.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let buffer = '';

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || '';

            for (const rawLine of lines) {
              processSseLine(rawLine);
            }
          }

          const tail = (buffer + decoder.decode()).trim();
          if (tail) {
            if (tail.startsWith('data:')) {
              processSseLine(tail);
            } else if (!assistantText && tail.startsWith('{')) {
              try {
                const full = extractJsonContent(JSON.parse(tail) as Record<string, unknown>);
                if (full) {
                  assistantText = full;
                  controller.enqueue(formatSse('delta', { text: full }));
                }
              } catch {
                // Ignore
              }
            }
          }
        } else {
          const json = (await thResponse.json()) as Record<string, unknown>;
          const full = extractJsonContent(json);
          if (full) {
            assistantText = full;
            controller.enqueue(formatSse('delta', { text: full }));
          }
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          after(() =>
            writeAuditLog({
              userId: auth.user.id,
              eventType: 'tokenharbor_stream_error',
              severity: 'error',
              message: (err as Error)?.message || 'خطأ في الاتصال بمزود الذكاء الاصطناعي',
              ipAddress: ip,
            })
          );
          if (!assistantText) {
            controller.enqueue(
              formatSse('error', {
                error: 'انقطع الاتصال بمزود الذكاء الاصطناعي. يرجى المحاولة مرة أخرى.',
              })
            );
            await saveUserPromise;
            controller.close();
            return;
          }
        }
      }

      const finalContent = assistantText.trim();

      controller.enqueue(
        formatSse('done', {
          messageId: null,
          chatId: chat.id,
          chatTitle: chat.title,
          content: finalContent,
          sources: searchResults,
          model: usedModel,
          quota: quotaPayload,
        })
      );
      controller.close();

      // حفظ رسالة المستخدم ورد المساعد وتحديث الذاكرة في الخلفية بعد إغلاق البث دون تأخير المستخدم
      after(async () => {
        await saveUserPromise;
        if (!finalContent) return;
          await Promise.all([
            auth.supabaseAdmin.from('messages').insert({
              chat_id: chat.id,
              user_id: auth.user.id,
              role: 'assistant',
              content: finalContent,
              sources: searchResults,
              used_search: useWebSearch && searchResults.length > 0,
              model: usedModel,
              token_estimate: estimateTokens(finalContent),
            }),
            auth.supabaseAdmin
              .from('chats')
              .update({
                last_message_at: new Date().toISOString(),
                web_search_enabled: useWebSearch,
              })
              .eq('id', chat.id)
              .eq('user_id', auth.user.id),
          ]);

          const summarizeAfter = Number(modelConfig.summarize_after_messages) || 12;
          const totalCount = history.length + 2;
          const lastSummarized = memoryRow?.message_count_summarized || 0;

          if (totalCount >= summarizeAfter && totalCount - lastSummarized >= 6) {
            try {
              const updatedSummary = await summarizeConversation({
                existingSummary: memoryRow?.summary || '',
                messages: [
                  ...history,
                  { role: 'user', content: userMessage },
                  { role: 'assistant', content: finalContent },
                ],
              });
              if (updatedSummary) {
                await auth.supabaseAdmin.from('memory_summaries').upsert(
                  {
                    chat_id: chat.id,
                    user_id: auth.user.id,
                    summary: updatedSummary,
                    message_count_summarized: totalCount,
                    last_summarized_at: new Date().toISOString(),
                  },
                  { onConflict: 'chat_id' }
                );
              }
            } catch {
              // Optional summary
            }
          }
      });
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Content-Encoding': 'none',
      'X-Accel-Buffering': 'no',
    },
  });
}
