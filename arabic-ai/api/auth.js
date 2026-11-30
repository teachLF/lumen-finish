import { requireAuth } from '../lib/auth.js';
import { getEnvConfig, getSupabaseAdmin, isSupabaseConfigured } from '../lib/supabase.js';
import {
  checkRateLimit,
  getClientIp,
  isSafeHttpUrl,
  parseJsonBody,
  sanitizeText,
  sendError,
  sendJson,
} from '../lib/security.js';

export default async function handler(req, res) {
  const ip = getClientIp(req);
  const rate = checkRateLimit(`auth:${ip}`, 60, 60_000);
  if (!rate.allowed) {
    return sendError(res, 429, 'طلبات كثيرة جداً. يرجى الانتظار قليلاً.');
  }

  const action = String(req.query?.action || '').trim();

  // إرجاع الإعدادات العامة فقط (URL + Anon Key) دون أي أسرار
  if (req.method === 'GET' && action === 'config') {
    const env = getEnvConfig();
    let webSearchEnabled = true;

    if (isSupabaseConfigured()) {
      try {
        const admin = getSupabaseAdmin();
        const { data } = await admin
          .from('app_settings')
          .select('value')
          .eq('key', 'web_search_enabled')
          .maybeSingle();
        if (typeof data?.value === 'boolean') {
          webSearchEnabled = data.value;
        }
      } catch {
        // الإبقاء على القيمة الافتراضية
      }
    }

    return sendJson(res, 200, {
      configured: isSupabaseConfigured(),
      supabaseUrl: env.supabaseUrl,
      supabaseAnonKey: env.supabaseAnonKey,
      features: {
        tokenHarborReady: Boolean(env.thUrl && env.thKey),
        webSearchReady: Boolean(env.serperApiKey) && webSearchEnabled,
        modelName: env.thModel,
      },
    });
  }

  if (req.method === 'POST') {
    const regRate = checkRateLimit(`register:${ip}`, 20, 60_000);
    if (!regRate.allowed) {
      return sendError(res, 429, 'طلبات كثيرة جداً. يرجى الانتظار قليلاً.');
    }

    if (!isSupabaseConfigured()) {
      return sendError(res, 503, 'إعدادات Supabase غير مكتملة على الخادم.');
    }

    let body;
    try {
      body = await parseJsonBody(req);
    } catch {
      return sendError(res, 400, 'تنسيق البيانات غير صالح.');
    }

    const postAction = typeof body.action === 'string' ? body.action.trim() : 'register';
    if (postAction !== 'register') {
      return sendError(res, 400, 'الإجراء غير مدعوم.');
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const username = sanitizeText(body.username, 60);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return sendError(res, 400, 'يرجى إدخال بريد إلكتروني صحيح.');
    }
    if (username.length < 2) {
      return sendError(res, 400, 'يجب أن يكون اسم المستخدم حرفين على الأقل.');
    }
    if (password.length < 8 || password.length > 128) {
      return sendError(res, 400, 'كلمة المرور يجب أن تكون بين 8 و128 حرفاً.');
    }

    const admin = getSupabaseAdmin();
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { username },
      app_metadata: { instant_signup: true },
    });

    if (createErr || !created?.user) {
      const msg = (createErr?.message || '').toLowerCase();
      if (msg.includes('already') || msg.includes('exists') || createErr?.status === 422) {
        return sendError(res, 409, 'هذا البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول مباشرة.');
      }
      return sendError(res, 400, createErr?.message || 'تعذر إنشاء الحساب حالياً.');
    }

    return sendJson(res, 201, {
      ok: true,
      user: {
        id: created.user.id,
        email: created.user.email,
      },
    });
  }

  const auth = await requireAuth(req, res);
  if (!auth) return;

  if (req.method === 'GET') {
    const today = new Date().toISOString().slice(0, 10);

    const [{ data: usageRow }, { data: defaultLimitRow }] = await Promise.all([
      auth.supabaseAdmin
        .from('usage')
        .select('message_count, search_count, daily_limit')
        .eq('user_id', auth.user.id)
        .eq('usage_date', today)
        .maybeSingle(),
      auth.supabaseAdmin
        .from('app_settings')
        .select('value')
        .eq('key', 'default_daily_limit')
        .maybeSingle(),
    ]);

    const defaultLimit = Number(defaultLimitRow?.value ?? 5);
    const effectiveLimit =
      auth.profile.daily_limit_override !== null && auth.profile.daily_limit_override !== undefined
        ? auth.profile.daily_limit_override
        : auth.profile.plan_tier === 'pro' && auth.profile.subscription_status === 'active'
          ? 200
          : auth.profile.plan_tier === 'enterprise' && auth.profile.subscription_status === 'active'
            ? 10000
            : defaultLimit;

    const used = usageRow?.message_count || 0;
    const remaining = Math.max(effectiveLimit - used, 0);

    return sendJson(res, 200, {
      user: {
        id: auth.user.id,
        email: auth.user.email,
        emailConfirmed: Boolean(auth.user.email_confirmed_at),
        createdAt: auth.profile.created_at,
      },
      profile: auth.profile,
      isAdmin: auth.isAdmin,
      adminRole: auth.adminRole,
      usage: {
        date: today,
        messageCount: used,
        searchCount: usageRow?.search_count || 0,
        dailyLimit: effectiveLimit,
        remaining,
      },
    });
  }

  if (req.method === 'PATCH') {
    let body;
    try {
      body = await parseJsonBody(req);
    } catch {
      return sendError(res, 400, 'تنسيق البيانات غير صالح.');
    }

    const updates = {};

    if (body.username !== undefined) {
      const username = sanitizeText(body.username, 60);
      if (username.length < 2) {
        return sendError(res, 400, 'يجب أن يكون اسم المستخدم حرفين على الأقل.');
      }
      updates.username = username;
    }

    if (body.avatar_url !== undefined) {
      const avatarUrl = String(body.avatar_url || '').trim();
      if (avatarUrl && !isSafeHttpUrl(avatarUrl)) {
        return sendError(res, 400, 'رابط الصورة الشخصية غير صالح. يجب أن يبدأ بـ https:// أو http://.');
      }
      updates.avatar_url = avatarUrl || null;
    }

    if (body.theme_preference !== undefined) {
      if (!['obsidian', 'midnight'].includes(body.theme_preference)) {
        return sendError(res, 400, 'قيمة المظهر غير صالحة.');
      }
      updates.theme_preference = body.theme_preference;
    }

    if (Object.keys(updates).length === 0) {
      return sendError(res, 400, 'لا توجد بيانات صالحة للتحديث.');
    }

    const { data: updated, error } = await auth.supabaseAdmin
      .from('profiles')
      .update(updates)
      .eq('id', auth.user.id)
      .select('*')
      .single();

    if (error) {
      return sendError(res, 500, 'تعذر تحديث الملف الشخصي.');
    }

    return sendJson(res, 200, { profile: updated });
  }

  return sendError(res, 405, 'الطريقة غير مدعومة.');
}
