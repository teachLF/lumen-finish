import { requireAuth } from '../lib/auth.js';
import {
  checkRateLimit,
  isValidUuid,
  parseJsonBody,
  sanitizeText,
  sendError,
  sendJson,
} from '../lib/security.js';

export default async function handler(req, res) {
  const auth = await requireAuth(req, res);
  if (!auth) return;

  const rate = checkRateLimit(`conv:${auth.user.id}`, 90, 60_000);
  if (!rate.allowed) {
    return sendError(res, 429, 'طلبات كثيرة جداً. يرجى المحاولة بعد لحظات.');
  }

  if (req.method === 'GET') {
    const id = String(req.query?.id || '').trim();
    const q = sanitizeText(req.query?.q || '', 120);

    if (id) {
      if (!isValidUuid(id)) {
        return sendError(res, 400, 'معرف المحادثة غير صالح.');
      }

      const { data: chat, error: chatErr } = await auth.supabaseAdmin
        .from('chats')
        .select('*')
        .eq('id', id)
        .eq('user_id', auth.user.id)
        .maybeSingle();

      if (chatErr || !chat) {
        return sendError(res, 404, 'المحادثة غير موجودة أو غير مصرح بالوصول إليها.');
      }

      const [{ data: messages, error: msgErr }, { data: memory }] = await Promise.all([
        auth.supabaseAdmin
          .from('messages')
          .select('id, role, content, sources, used_search, model, created_at')
          .eq('chat_id', id)
          .eq('user_id', auth.user.id)
          .order('created_at', { ascending: true }),
        auth.supabaseAdmin
          .from('memory_summaries')
          .select('summary, message_count_summarized, updated_at')
          .eq('chat_id', id)
          .eq('user_id', auth.user.id)
          .maybeSingle(),
      ]);

      if (msgErr) {
        return sendError(res, 500, 'تعذر تحميل رسائل المحادثة.');
      }

      return sendJson(res, 200, {
        chat,
        messages: messages || [],
        memorySummary: memory?.summary || '',
      });
    }

    // جلب قائمة المحادثات مع دعم البحث في العنوان ومحتوى الرسائل
    let chatsQuery = auth.supabaseAdmin
      .from('chats')
      .select('id, title, web_search_enabled, last_message_at, created_at, updated_at')
      .eq('user_id', auth.user.id)
      .order('last_message_at', { ascending: false })
      .limit(100);

    if (q) {
      const { data: matchedMessages } = await auth.supabaseAdmin
        .from('messages')
        .select('chat_id')
        .eq('user_id', auth.user.id)
        .ilike('content', `%${q}%`)
        .limit(50);

      const matchedChatIds = Array.from(
        new Set((matchedMessages || []).map((m) => m.chat_id).filter(Boolean))
      );

      if (matchedChatIds.length > 0) {
        chatsQuery = chatsQuery.or(`title.ilike.%${q}%,id.in.(${matchedChatIds.join(',')})`);
      } else {
        chatsQuery = chatsQuery.ilike('title', `%${q}%`);
      }
    }

    const { data: chats, error } = await chatsQuery;
    if (error) {
      return sendError(res, 500, 'تعذر تحميل المحادثات.');
    }

    return sendJson(res, 200, { chats: chats || [] });
  }

  if (req.method === 'POST') {
    let body = {};
    try {
      body = await parseJsonBody(req);
    } catch {
      return sendError(res, 400, 'بيانات الطلب غير صالحة.');
    }

    const title = sanitizeText(body.title || 'محادثة جديدة', 160) || 'محادثة جديدة';
    const webSearchEnabled = Boolean(body.web_search_enabled);

    const { data: chat, error } = await auth.supabaseAdmin
      .from('chats')
      .insert({
        user_id: auth.user.id,
        title,
        web_search_enabled: webSearchEnabled,
      })
      .select('*')
      .single();

    if (error) {
      return sendError(res, 500, 'تعذر إنشاء محادثة جديدة.');
    }

    return sendJson(res, 201, { chat });
  }

  if (req.method === 'PATCH') {
    let body;
    try {
      body = await parseJsonBody(req);
    } catch {
      return sendError(res, 400, 'بيانات الطلب غير صالحة.');
    }

    if (!isValidUuid(body.id)) {
      return sendError(res, 400, 'معرف المحادثة غير صالح.');
    }

    const updates = {};
    if (body.title !== undefined) {
      const title = sanitizeText(body.title, 160);
      if (!title) {
        return sendError(res, 400, 'عنوان المحادثة لا يمكن أن يكون فارغاً.');
      }
      updates.title = title;
    }

    if (body.web_search_enabled !== undefined) {
      updates.web_search_enabled = Boolean(body.web_search_enabled);
    }

    if (Object.keys(updates).length === 0) {
      return sendError(res, 400, 'لا توجد تغييرات للحفظ.');
    }

    const { data: chat, error } = await auth.supabaseAdmin
      .from('chats')
      .update(updates)
      .eq('id', body.id)
      .eq('user_id', auth.user.id)
      .select('*')
      .maybeSingle();

    if (error || !chat) {
      return sendError(res, 404, 'تعذر تحديث المحادثة.');
    }

    return sendJson(res, 200, { chat });
  }

  if (req.method === 'DELETE') {
    const id = String(req.query?.id || '').trim();
    if (!isValidUuid(id)) {
      return sendError(res, 400, 'معرف المحادثة غير صالح.');
    }

    const { error, count } = await auth.supabaseAdmin
      .from('chats')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', auth.user.id);

    if (error) {
      return sendError(res, 500, 'تعذر حذف المحادثة.');
    }
    if (!count) {
      return sendError(res, 404, 'المحادثة غير موجودة.');
    }

    return sendJson(res, 200, { deleted: true, id });
  }

  return sendError(res, 405, 'الطريقة غير مدعومة.');
}
