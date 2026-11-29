import { requireAuth } from '../lib/auth.js';
import { searchWeb } from '../lib/serper.js';
import {
  buildContextMessages,
  callTokenHarbor,
  estimateTokens,
  extractJsonContent,
  extractReasoningDelta,
  extractStreamDelta,
  summarizeConversation,
} from '../lib/tokenharbor.js';
import {
  checkRateLimit,
  getClientIp,
  isValidUuid,
  parseJsonBody,
  sanitizeText,
  sendError,
  writeAuditLog,
} from '../lib/security.js';

function writeSseEvent(res, eventName, data) {
  res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
}

function deriveChatTitle(prompt) {
  const cleaned = String(prompt || '')
    .replace(/\s+/g, ' ')
    .replace(/[`*_#>]/g, '')
    .trim();
  if (!cleaned) return 'محادثة جديدة';
  return cleaned.length > 48 ? `${cleaned.slice(0, 48).trim()}...` : cleaned;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendError(res, 405, 'الطريقة غير مدعومة.');
  }

  const [auth, body] = await Promise.all([
    requireAuth(req, res, { skipAdminCheck: true }),
    parseJsonBody(req, 131_072).catch((err) => {
      if (err?.message === 'PAYLOAD_TOO_LARGE') return { __tooLarge: true };
      return null;
    }),
  ]);
  if (!auth) return;

  const ip = getClientIp(req);
  const rate = checkRateLimit(`chat:${auth.user.id}`, 20, 60_000);
  if (!rate.allowed) {
    return sendError(res, 429, `تم إرسال طلبات كثيرة. حاول مجدداً بعد ${rate.retryAfterSec} ثانية.`);
  }

  if (body?.__tooLarge) {
    return sendError(res, 413, 'حجم الرسالة كبير جداً.');
  }
  if (!body || typeof body !== 'object') {
    return sendError(res, 400, 'تنسيق البيانات غير صالح.');
  }

  const userMessage = sanitizeText(body.message, 8000);
  if (!userMessage) {
    return sendError(res, 400, 'يرجى كتابة رسالة قبل الإرسال.');
  }

  const requestedChatId = body.chatId ? String(body.chatId).trim() : '';
  if (requestedChatId && !isValidUuid(requestedChatId)) {
    return sendError(res, 400, 'معرف المحادثة غير صالح.');
  }

  const regenerate = Boolean(body.regenerate);
  let useWebSearch = Boolean(body.useWebSearch);

  // تنفيذ كافة استعلامات ما قبل النموذج والبحث بالتوازي في دفعة واحدة لتقليل زمن الانتظار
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
          .select('*')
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
          .select('*')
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
          .select('*')
          .eq('chat_id', requestedChatId)
          .eq('user_id', auth.user.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    useWebSearch ? searchWeb(userMessage, { num: 5 }) : Promise.resolve(null),
  ]);

  const settingsMap = new Map((settingsRes.data || []).map((r) => [r.key, r.value]));
  const modelConfig = settingsMap.get('model_config') || {};
  if (settingsMap.get('web_search_enabled') === false) {
    useWebSearch = false;
  }

  if (chatRes.error || !chatRes.data) {
    return sendError(
      res,
      requestedChatId ? 404 : 500,
      requestedChatId ? 'المحادثة غير موجودة أو لا تملك صلاحية الوصول إليها.' : 'تعذر إنشاء المحادثة.'
    );
  }
  const chat = chatRes.data;

  const quotaRows = quotaRes.data;
  if (quotaRes.error || !Array.isArray(quotaRows) || quotaRows.length === 0) {
    await writeAuditLog({
      userId: auth.user.id,
      eventType: 'quota_rpc_error',
      severity: 'error',
      message: quotaRes.error?.message || 'فشل استدعاء دالة الحصة اليومية',
      ipAddress: ip,
    });
    return sendError(res, 500, 'تعذر التحقق من رصيد الرسائل اليومي.');
  }

  const quota = quotaRows[0];
  if (!quota.allowed) {
    return sendError(
      res,
      429,
      `لقد استهلكت الحد اليومي المسموح (${quota.daily_limit} رسائل). يتم تجديد الرصيد يومياً تلقائياً.`
    );
  }

  let searchResults = [];
  let searchContext = '';
  let searchError = null;

  if (useWebSearch && searchRes) {
    searchResults = searchRes.results || [];
    searchContext = searchRes.contextText || '';
    if (!searchRes.ok && searchRes.error) {
      searchError = searchRes.error;
      void writeAuditLog({
        userId: auth.user.id,
        eventType: 'serper_search_warn',
        severity: 'warn',
        message: searchRes.error,
        metadata: { chatId: chat.id },
        ipAddress: ip,
      });
    }
  }

  let history = historyRes.data || [];
  const memoryRow = memoryRes.data;

  if (regenerate && history.length > 0) {
    const lastMsg = history[history.length - 1];
    if (lastMsg.role === 'assistant') {
      await auth.supabaseAdmin
        .from('messages')
        .delete()
        .eq('id', lastMsg.id)
        .eq('user_id', auth.user.id);
      history = history.slice(0, -1);
    }
    if (history.length > 0 && history[history.length - 1].role === 'user') {
      history = history.slice(0, -1);
    }
  }

  // حفظ رسالة المستخدم بالتوازي مع بدء البث من TokenHarbor
  const saveUserPromise = !regenerate
    ? auth.supabaseAdmin
        .from('messages')
        .insert({
          chat_id: chat.id,
          user_id: auth.user.id,
          role: 'user',
          content: userMessage,
          used_search: useWebSearch,
          token_estimate: estimateTokens(userMessage),
        })
        .then(async ({ error: saveUserErr }) => {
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

  const maxContextMessages = Number(modelConfig.max_context_messages) || 14;
  const temperature =
    modelConfig.temperature !== undefined ? Number(modelConfig.temperature) : 0.7;
  const maxTokens = Number(modelConfig.max_tokens) || 2048;

  const promptMessages = buildContextMessages({
    systemPrompt: modelConfig.system_prompt,
    memorySummary: memoryRow?.summary || '',
    history,
    userMessage,
    searchContext,
    maxContextMessages,
  });

  // إيقاف أي تجميع في الشبكة (Nagle / Proxy Buffering) وإرسال الرأس والبيانات الأولية فوراً
  req.socket?.setNoDelay?.(true);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Content-Encoding', 'none');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const abortController = new AbortController();
  req.on('close', () => {
    abortController.abort();
  });

  const quotaPayload = {
    messageCount: quota.message_count,
    searchCount: quota.search_count,
    dailyLimit: quota.daily_limit,
    remaining: quota.remaining,
  };

  writeSseEvent(res, 'meta', {
    chatId: chat.id,
    chatTitle: chat.title,
    sources: searchResults,
    searchError,
    quota: quotaPayload,
  });

  let assistantText = '';
  let usedModel = String(modelConfig.model || '').trim();
  let sentThinkingSignal = false;

  const processSseLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':') || !line.startsWith('data:')) return;
    const payloadStr = line.slice(5).trim();
    if (!payloadStr || payloadStr === '[DONE]') return;

    try {
      const parsed = JSON.parse(payloadStr);
      const delta = extractStreamDelta(parsed);
      if (delta) {
        assistantText += delta;
        writeSseEvent(res, 'delta', { text: delta });
        return;
      }

      if (!sentThinkingSignal && extractReasoningDelta(parsed)) {
        sentThinkingSignal = true;
        writeSseEvent(res, 'thinking', { status: 'reasoning' });
      }
    } catch {
      // تجاهل الأجزاء غير المكتملة حتى تكتمل في الحزمة التالية
    }
  };

  try {
    const { response: thResponse, model } = await callTokenHarbor({
      messages: promptMessages,
      modelOverride: usedModel,
      temperature,
      maxTokens,
      stream: true,
      signal: abortController.signal,
    });

    usedModel = model;

    if (!thResponse.ok) {
      const errText = await thResponse.text().catch(() => '');
      void writeAuditLog({
        userId: auth.user.id,
        eventType: 'tokenharbor_http_error',
        severity: 'error',
        message: `TokenHarbor HTTP ${thResponse.status}`,
        metadata: { status: thResponse.status, bodySnippet: errText.slice(0, 240) },
        ipAddress: ip,
      });
      writeSseEvent(res, 'error', {
        error: `تعذر الحصول على رد من مزود الذكاء الاصطناعي (${thResponse.status}).`,
      });
      await saveUserPromise;
      return res.end();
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
            const full = extractJsonContent(JSON.parse(tail));
            if (full) {
              assistantText = full;
              writeSseEvent(res, 'delta', { text: full });
            }
          } catch {
            // تجاهل
          }
        }
      }
    } else {
      const json = await thResponse.json();
      const full = extractJsonContent(json);
      if (full) {
        assistantText = full;
        writeSseEvent(res, 'delta', { text: full });
      }
    }
  } catch (err) {
    if (err?.name !== 'AbortError') {
      void writeAuditLog({
        userId: auth.user.id,
        eventType: 'tokenharbor_stream_error',
        severity: 'error',
        message: err?.message || 'خطأ غير متوقع أثناء الاتصال بمزود الذكاء الاصطناعي',
        ipAddress: ip,
      });
      if (!assistantText) {
        writeSseEvent(res, 'error', {
          error: 'انقطع الاتصال بمزود الذكاء الاصطناعي. يرجى المحاولة مرة أخرى.',
        });
        await saveUserPromise;
        return res.end();
      }
    }
  }

  const finalContent = assistantText.trim();

  // إرسال إشارة الاكتمال للواجهة فوراً قبل انتظار حفظ الرد والملخص في قاعدة البيانات
  writeSseEvent(res, 'done', {
    messageId: null,
    chatId: chat.id,
    chatTitle: chat.title,
    content: finalContent,
    sources: searchResults,
    model: usedModel,
    quota: quotaPayload,
  });

  await saveUserPromise;

  if (finalContent) {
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
        // التلخيص اختياري
      }
    }
  }

  return res.end();
}
