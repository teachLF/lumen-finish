import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getEnvConfig, getSupabaseAdmin } from './supabase';
import { errorJson } from './security';

export interface ProfileRecord {
  id: string;
  email: string;
  username: string;
  avatar_url: string | null;
  is_disabled: boolean;
  daily_limit_override: number | null;
  plan_tier: 'free' | 'pro' | 'enterprise';
  subscription_status: string;
  theme_preference: 'obsidian' | 'midnight';
  created_at: string;
  updated_at: string;
}

export interface AuthContext {
  token: string;
  user: User;
  profile: ProfileRecord;
  isAdmin: boolean;
  adminRole: string | null;
  supabaseAdmin: SupabaseClient;
}

export async function requireAuth(
  req: NextRequest,
  options: { skipAdminCheck?: boolean } = {}
): Promise<{ auth: AuthContext; errorResponse?: never } | { auth?: never; errorResponse: NextResponse }> {
  const header = req.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : '';

  if (!token) {
    return { errorResponse: errorJson(401, 'يرجى تسجيل الدخول للمتابعة.') };
  }

  let supabaseAdmin: SupabaseClient;
  try {
    supabaseAdmin = getSupabaseAdmin();
  } catch {
    return { errorResponse: errorJson(503, 'إعدادات قاعدة البيانات غير مكتملة على الخادم.') };
  }

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return {
      errorResponse: errorJson(401, 'انتهت صلاحية الجلسة أو الرمز غير صالح. يرجى تسجيل الدخول مجدداً.'),
    };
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
      return {
        errorResponse: errorJson(
          503,
          'لم يتم إنشاء جداول قاعدة البيانات بعد. انسخ schema.sql من نافذة «الإعداد» وشغّله في Supabase SQL Editor.'
        ),
      };
    }
    return { errorResponse: errorJson(500, `تعذر قراءة بيانات الحساب: ${msg}`) };
  }

  if (!profile) {
    const fallbackName =
      (user.user_metadata && typeof user.user_metadata.username === 'string'
        ? user.user_metadata.username
        : '') || (user.email ? user.email.split('@')[0] : 'مستخدم Lumen');

    const { data: insertedProfile, error: insertErr } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          id: user.id,
          email: user.email || '',
          username: fallbackName.slice(0, 60),
          avatar_url:
            typeof user.user_metadata?.avatar_url === 'string'
              ? user.user_metadata.avatar_url
              : null,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (insertErr || !insertedProfile) {
      return { errorResponse: errorJson(500, 'تعذر تهيئة الملف الشخصي.') };
    }
    profile = insertedProfile;
  }

  if (profile.is_disabled) {
    return { errorResponse: errorJson(403, 'تم تعطيل هذا الحساب من قبل الإدارة.') };
  }

  let adminRole = adminRoleRes.data;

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
      if (promoted) adminRole = promoted;
    }
  }

  return {
    auth: {
      token,
      user,
      profile: profile as ProfileRecord,
      isAdmin: Boolean(adminRole),
      adminRole: adminRole?.role || null,
      supabaseAdmin,
    },
  };
}

export async function requireAdmin(req: NextRequest) {
  const result = await requireAuth(req);
  if (result.errorResponse) return result;
  if (!result.auth.isAdmin) {
    return { errorResponse: errorJson(403, 'غير مصرح لك بالوصول إلى لوحة الإدارة.') };
  }
  return result;
}
