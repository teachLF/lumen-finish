import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/noor/auth';
import { checkRateLimit, errorJson, isValidUuid, sanitizeText } from '@/lib/noor/security';

export async function GET(req: NextRequest) {
  const authRes = await requireAuth(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

  const rate = checkRateLimit(`conv:${auth.user.id}`, 90, 60_000);
  if (!rate.allowed) {
    return errorJson(429, 'طلبات كثيرة جداً. يرجى المحاولة بعد لحظات.');
  }

  const id = req.nextUrl.searchParams.get('id')?.trim() || '';
  const q = sanitizeText(req.nextUrl.searchParams.get('q') || '', 120);

  if (id) {
    if (!isValidUuid(id)) {
      return errorJson(400, 'معرف المحادثة غير صالح.');
    }

    const { data: chat, error: chatErr } = await auth.supabaseAdmin
      .from('chats')
      .select('*')
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .maybeSingle();

    if (chatErr || !chat) {
      return errorJson(404, 'المحادثة غير موجودة أو غير مصرح بالوصول إليها.');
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
      return errorJson(500, 'تعذر تحميل رسائل المحادثة.');
    }

    return NextResponse.json({
      chat,
      messages: messages || [],
      memorySummary: memory?.summary || '',
    });
  }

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

    const matchedIds = Array.from(
      new Set((matchedMessages || []).map((m) => m.chat_id).filter(Boolean))
    );

    if (matchedIds.length > 0) {
      chatsQuery = chatsQuery.or(`title.ilike.%${q}%,id.in.(${matchedIds.join(',')})`);
    } else {
      chatsQuery = chatsQuery.ilike('title', `%${q}%`);
    }
  }

  const { data: chats, error } = await chatsQuery;
  if (error) {
    return errorJson(500, 'تعذر تحميل المحادثات.');
  }

  return NextResponse.json({ chats: chats || [] });
}

export async function POST(req: NextRequest) {
  const authRes = await requireAuth(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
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
    return errorJson(500, 'تعذر إنشاء محادثة جديدة.');
  }

  return NextResponse.json({ chat }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const authRes = await requireAuth(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorJson(400, 'بيانات الطلب غير صالحة.');
  }

  if (!isValidUuid(body.id)) {
    return errorJson(400, 'معرف المحادثة غير صالح.');
  }

  const updates: Record<string, unknown> = {};
  if (body.title !== undefined) {
    const title = sanitizeText(body.title, 160);
    if (!title) return errorJson(400, 'عنوان المحادثة لا يمكن أن يكون فارغاً.');
    updates.title = title;
  }
  if (body.web_search_enabled !== undefined) {
    updates.web_search_enabled = Boolean(body.web_search_enabled);
  }

  if (Object.keys(updates).length === 0) {
    return errorJson(400, 'لا توجد تغييرات للحفظ.');
  }

  const { data: chat, error } = await auth.supabaseAdmin
    .from('chats')
    .update(updates)
    .eq('id', body.id)
    .eq('user_id', auth.user.id)
    .select('*')
    .maybeSingle();

  if (error || !chat) {
    return errorJson(404, 'تعذر تحديث المحادثة.');
  }

  return NextResponse.json({ chat });
}

export async function DELETE(req: NextRequest) {
  const authRes = await requireAuth(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

  const id = req.nextUrl.searchParams.get('id')?.trim() || '';
  if (!isValidUuid(id)) {
    return errorJson(400, 'معرف المحادثة غير صالح.');
  }

  const { error, count } = await auth.supabaseAdmin
    .from('chats')
    .delete({ count: 'exact' })
    .eq('id', id)
    .eq('user_id', auth.user.id);

  if (error) return errorJson(500, 'تعذر حذف المحادثة.');
  if (!count) return errorJson(404, 'المحادثة غير موجودة.');

  return NextResponse.json({ deleted: true, id });
}
