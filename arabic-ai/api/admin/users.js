import { requireAdmin } from '../../lib/auth.js';
import {
  isValidUuid,
  parseJsonBody,
  sanitizeText,
  sendError,
  sendJson,
  writeAuditLog,
} from '../../lib/security.js';

export default async function handler(req, res) {
  const auth = await requireAdmin(req, res);
  if (!auth) return;

  if (req.method === 'GET') {
    const q = sanitizeText(req.query?.q || '', 100);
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
      return sendError(res, 500, 'تعذر تحميل قائمة المستخدمين.');
    }

    const usageMap = new Map((todayUsage || []).map((u) => [u.user_id, u]));
    const roleMap = new Map((roles || []).map((r) => [r.user_id, r.role]));

    const enriched = (users || []).map((u) => {
      const todayStat = usageMap.get(u.id);
      return {
        ...u,
        adminRole: roleMap.get(u.id) || null,
        todayMessages: todayStat?.message_count || 0,
        todaySearches: todayStat?.search_count || 0,
      };
    });

    return sendJson(res, 200, { users: enriched });
  }

  if (req.method === 'PATCH') {
    let body;
    try {
      body = await parseJsonBody(req);
    } catch {
      return sendError(res, 400, 'تنسيق البيانات غير صالح.');
    }

    const targetUserId = String(body.userId || '').trim();
    if (!isValidUuid(targetUserId)) {
      return sendError(res, 400, 'معرف المستخدم غير صالح.');
    }

    const updates = {};

    if (body.is_disabled !== undefined) {
      if (targetUserId === auth.user.id && body.is_disabled === true) {
        return sendError(res, 400, 'لا يمكنك تعطيل حسابك الشخصي.');
      }
      updates.is_disabled = Boolean(body.is_disabled);
    }

    if (body.daily_limit_override !== undefined) {
      if (body.daily_limit_override === null || body.daily_limit_override === '') {
        updates.daily_limit_override = null;
      } else {
        const parsedLimit = Number(body.daily_limit_override);
        if (!Number.isInteger(parsedLimit) || parsedLimit < 0 || parsedLimit > 100000) {
          return sendError(res, 400, 'الحد اليومي يجب أن يكون عدداً صحيحاً بين 0 و 100000.');
        }
        updates.daily_limit_override = parsedLimit;
      }
    }

    if (body.plan_tier !== undefined) {
      if (!['free', 'pro', 'enterprise'].includes(body.plan_tier)) {
        return sendError(res, 400, 'فئة الباقة غير صالحة.');
      }
      updates.plan_tier = body.plan_tier;
    }

    if (Object.keys(updates).length === 0) {
      return sendError(res, 400, 'لا توجد تغييرات للحفظ.');
    }

    const { data: updatedUser, error } = await auth.supabaseAdmin
      .from('profiles')
      .update(updates)
      .eq('id', targetUserId)
      .select('*')
      .maybeSingle();

    if (error || !updatedUser) {
      return sendError(res, 404, 'المستخدم غير موجود أو تعذر التحديث.');
    }

    await writeAuditLog({
      userId: auth.user.id,
      eventType: 'admin_user_update',
      severity: 'info',
      message: `تحديث بيانات المستخدم ${updatedUser.email}`,
      metadata: { targetUserId, updates },
    });

    return sendJson(res, 200, { user: updatedUser });
  }

  return sendError(res, 405, 'الطريقة غير مدعومة.');
}
