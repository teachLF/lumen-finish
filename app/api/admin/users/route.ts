import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/noor/auth';
import { errorJson, isValidUuid, sanitizeText, writeAuditLog } from '@/lib/noor/security';

export async function GET(req: NextRequest) {
  const authRes = await requireAdmin(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

  const q = sanitizeText(req.nextUrl.searchParams.get('q') || '', 100);
  const today = new Date().toISOString().slice(0, 10);

  let query = auth.supabaseAdmin
    .from('profiles')
    .select(
      'id, email, username, avatar_url, is_disabled, daily_limit_override, plan_tier, subscription_status, created_at'
    )
    .order('created_at', { ascending: false })
    .limit(100);

  if (q) {
    query = query.or(`email.ilike.%${q}%,username.ilike.%${q}%`);
  }

  const [{ data: users, error }, { data: todayUsage }, { data: roles }] = await Promise.all([
    query,
    auth.supabaseAdmin
      .from('usage')
      .select('user_id, message_count, search_count, daily_limit')
      .eq('usage_date', today),
    auth.supabaseAdmin.from('admin_roles').select('user_id, role'),
  ]);

  if (error) {
    return errorJson(500, 'تعذر تحميل قائمة المستخدمين.');
  }

  const usageMap = new Map((todayUsage || []).map((u) => [u.user_id, u]));
  const roleMap = new Map((roles || []).map((r) => [r.user_id, r.role]));

  const enriched = (users || []).map((u) => {
    const stat = usageMap.get(u.id);
    return {
      ...u,
      adminRole: roleMap.get(u.id) || null,
      todayMessages: stat?.message_count || 0,
      todaySearches: stat?.search_count || 0,
    };
  });

  return NextResponse.json({ users: enriched });
}

export async function PATCH(req: NextRequest) {
  const authRes = await requireAdmin(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorJson(400, 'تنسيق البيانات غير صالح.');
  }

  const targetUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
  if (!isValidUuid(targetUserId)) {
    return errorJson(400, 'معرف المستخدم غير صالح.');
  }

  const updates: Record<string, unknown> = {};
  if (body.is_disabled !== undefined) {
    if (targetUserId === auth.user.id && body.is_disabled === true) {
      return errorJson(400, 'لا يمكنك تعطيل حسابك الشخصي.');
    }
    updates.is_disabled = Boolean(body.is_disabled);
  }

  if (body.daily_limit_override !== undefined) {
    if (body.daily_limit_override === null || body.daily_limit_override === '') {
      updates.daily_limit_override = null;
    } else {
      const parsed = Number(body.daily_limit_override);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100000) {
        return errorJson(400, 'الحد اليومي يجب أن يكون عدداً صحيحاً بين 0 و 100000.');
      }
      updates.daily_limit_override = parsed;
    }
  }

  if (body.plan_tier !== undefined) {
    if (body.plan_tier !== 'free' && body.plan_tier !== 'pro' && body.plan_tier !== 'enterprise') {
      return errorJson(400, 'فئة الباقة غير صالحة.');
    }
    updates.plan_tier = body.plan_tier;
  }

  if (Object.keys(updates).length === 0) {
    return errorJson(400, 'لا توجد تغييرات للحفظ.');
  }

  const { data: updatedUser, error } = await auth.supabaseAdmin
    .from('profiles')
    .update(updates)
    .eq('id', targetUserId)
    .select('*')
    .maybeSingle();

  if (error || !updatedUser) {
    return errorJson(404, 'المستخدم غير موجود أو تعذر التحديث.');
  }

  await writeAuditLog({
    userId: auth.user.id,
    eventType: 'admin_user_update',
    severity: 'info',
    message: `تحديث بيانات المستخدم ${updatedUser.email}`,
    metadata: { targetUserId, updates },
  });

  return NextResponse.json({ user: updatedUser });
}
