import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/noor/auth';
import { searchWeb } from '@/lib/noor/serper';
import { checkRateLimit, errorJson, sanitizeText } from '@/lib/noor/security';

export async function POST(req: NextRequest) {
  const authRes = await requireAuth(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

  const rate = checkRateLimit(`search:${auth.user.id}`, 20, 60_000);
  if (!rate.allowed) {
    return errorJson(429, 'تجاوزت الحد المسموح للبحث السريع. انتظر قليلاً.');
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorJson(400, 'تنسيق البيانات غير صالح.');
  }

  const query = sanitizeText(body.query, 400);
  if (!query) {
    return errorJson(400, 'يرجى إدخال عبارة البحث.');
  }

  const { data: setting } = await auth.supabaseAdmin
    .from('app_settings')
    .select('value')
    .eq('key', 'web_search_enabled')
    .maybeSingle();

  if (setting && setting.value === false) {
    return errorJson(403, 'تم تعطيل ميزة البحث في الويب حالياً من لوحة الإدارة.');
  }

  const result = await searchWeb(query, 6);
  return NextResponse.json({
    ok: result.ok,
    query,
    results: result.results,
    error: result.error,
  });
}
