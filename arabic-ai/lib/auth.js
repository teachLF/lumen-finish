import { getEnvConfig, getSupabaseAdmin, getSupabaseUserClient } from './supabase.js';
import { sendError } from './security.js';

export function extractBearerToken(req) {
  const header = req.headers.authorization || req.headers.Authorization || '';
  if (typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export async function requireAuth(req, res, options = {}) {
  const token = extractBearerToken(req);
  if (!token) {
    sendError(res, 401, 'يرجى تسجيل الدخول للمتابعة.');
    return null;
  }

  let supabaseAdmin;
  try {
    supabaseAdmin = getSupabaseAdmin();
  } catch {
    sendError(res, 503, 'إعدادات قاعدة البيانات غير مكتملة على الخادم.');
    return null;
  }

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData?.user) {
    sendError(res, 401, 'انتهت صلاحية الجلسة أو الرمز غير صالح. يرجى تسجيل الدخول مجدداً.');
    return null;
  }

  const user = userData.user;

  const [profileQueryRes, adminRoleRes] = await Promise.all([
    supabaseAdmin.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    options.skipAdminCheck
      ? Promise.resolve({ data: null })
      : supabaseAdmin.from('admin_roles').select('role').eq('user_id', user.id).maybeSingle(),
  ]);

  let profile = profileQueryRes.data;
  const profileErr = profileQueryRes.error;

  if (profileErr) {
    const msg = profileErr.message || '';
    if (profileErr.code === 'PGRST205' || msg.includes('schema cache') || msg.includes('does not exist')) {
      sendError(
        res,
        503,
        'لم يتم إنشاء جداول قاعدة البيانات بعد. نفّذ ملف database/schema.sql في Supabase SQL Editor.'
      );
      return null;
    }
    sendError(res, 500, 'تعذر قراءة بيانات الحساب.');
    return null;
  }

  // إنشاء الملف الشخصي احتياطياً إذا لم ينشئه المشغل بعد
  if (!profile) {
    const fallbackName =
      (user.user_metadata && user.user_metadata.username) ||
      (user.email ? user.email.split('@')[0] : 'مستخدم Lumen');
    const { data: insertedProfile, error: insertErr } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          id: user.id,
          email: user.email || '',
          username: String(fallbackName).slice(0, 60),
          avatar_url: user.user_metadata?.avatar_url || null,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (insertErr) {
      sendError(res, 500, 'تعذر تهيئة الملف الشخصي.');
      return null;
    }
    profile = insertedProfile;
  }

  if (profile.is_disabled) {
    sendError(res, 403, 'تم تعطيل هذا الحساب من قبل الإدارة.');
    return null;
  }

  let adminRole = adminRoleRes.data;

  // ترقية آمنة للبريد المحدد في ADMIN_EMAIL فقط إذا كان البريد مؤكداً في Supabase Auth
  if (!options.skipAdminCheck) {
    const { adminEmail } = getEnvConfig();
    if (
      !adminRole &&
      adminEmail &&
      user.email &&
      user.email.toLowerCase() === adminEmail &&
      Boolean(user.email_confirmed_at) &&
      !user.app_metadata?.instant_signup
    ) {
      const { data: promoted } = await supabaseAdmin
        .from('admin_roles')
        .upsert({ user_id: user.id, role: 'super_admin' }, { onConflict: 'user_id' })
        .select('role')
        .maybeSingle();
      if (promoted) {
        adminRole = promoted;
      }
    }
  }

  return {
    token,
    user,
    profile,
    isAdmin: Boolean(adminRole),
    adminRole: adminRole?.role || null,
    supabaseAdmin,
    supabaseUser: getSupabaseUserClient(token),
  };
}

export async function requireAdmin(req, res) {
  const auth = await requireAuth(req, res);
  if (!auth) return null;

  if (!auth.isAdmin) {
    sendError(res, 403, 'غير مصرح لك بالوصول إلى لوحة الإدارة.');
    return null;
  }

  return auth;
}
