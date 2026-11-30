import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/noor/auth';
import { getEnvConfig, getSupabaseAdmin, isSupabaseConfigured } from '@/lib/noor/supabase';
import {
  checkRateLimit,
  errorJson,
  getClientIp,
  isSafeHttpUrl,
  sanitizeText,
} from '@/lib/noor/security';

export async function GET(req: NextRequest) {
  const ip = getClientIp(req);
  const rate = checkRateLimit(`auth:${ip}`, 60, 60_000);
  if (!rate.allowed) {
    return errorJson(429, 'طلبات كثيرة جداً. يرجى الانتظار قليلاً.');
  }

  const action = req.nextUrl.searchParams.get('action') || '';
  if (action === 'schema') {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const schemaPath = path.resolve(process.cwd(), 'arabic-ai', 'database', 'schema.sql');
    try {
      const sql = await fs.readFile(schemaPath, 'utf8');
      return new NextResponse(sql, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    } catch {
      return errorJson(404, 'تعذر قراءة ملف schema.sql.');
    }
  }

  if (action === 'diagnose') {
    const env = getEnvConfig();
    const checks: Record<string, { ok: boolean; detail: string }> = {};

    if (!isSupabaseConfigured()) {
      checks.supabase = { ok: false, detail: 'متغيرات Supabase غير مكتملة.' };
    } else {
      const t0 = Date.now();
      try {
        const admin = getSupabaseAdmin();
        const requiredTables = [
          'profiles',
          'chats',
          'messages',
          'usage',
          'memory_summaries',
          'admin_roles',
          'audit_logs',
          'app_settings',
        ];
        const results = await Promise.all(
          requiredTables.map(async (table) => {
            const { error } = await admin.from(table).select('*', { count: 'exact', head: true });
            return { table, error };
          })
        );
        const missing = results.filter((r) => r.error).map((r) => r.table);

        const { error: colErr } = await admin
          .from('profiles')
          .select('id, email, username, is_disabled, daily_limit_override, plan_tier, theme_preference')
          .limit(1);

        const elapsed = Date.now() - t0;
        if (missing.length > 0) {
          checks.supabase = {
            ok: false,
            detail: `جداول ناقصة (${elapsed}ms): ${missing.join(', ')}`,
          };
        } else if (colErr) {
          checks.supabase = {
            ok: false,
            detail: `أعمدة ناقصة في profiles (${elapsed}ms): ${colErr.message}`,
          };
        } else {
          checks.supabase = { ok: true, detail: `جميع الجداول الثمانية جاهزة (${elapsed}ms)` };
        }
      } catch (e) {
        checks.supabase = { ok: false, detail: (e as Error).message };
      }
    }

    checks.tokenharbor = {
      ok: Boolean(env.thUrl && env.thKey),
      detail:
        env.thUrl && env.thKey
          ? `مضبوط (${env.thModel})`
          : 'TH_URL أو TH_KEY غير مضبوط.',
    };
    if (!env.serperApiKey) {
      checks.serper = { ok: false, detail: 'SERPER_API_KEY غير مضبوط (اختياري)' };
    } else {
      try {
        const serperRes = await fetch('https://google.serper.dev/account', {
          headers: { 'X-API-KEY': env.serperApiKey },
          signal: AbortSignal.timeout(5000),
        });
        if (serperRes.ok) {
          const acc = (await serperRes.json().catch(() => ({}))) as { balance?: number };
          checks.serper = {
            ok: true,
            detail:
              typeof acc.balance === 'number'
                ? `مفتاح البحث صالح (الرصيد: ${acc.balance})`
                : 'مفتاح البحث صالح ومفعّل',
          };
        } else {
          checks.serper = {
            ok: false,
            detail:
              serperRes.status === 401 || serperRes.status === 403
                ? `مرفوض من serper.dev (${serperRes.status}) — تحقق من صحة SERPER_API_KEY أو الرصيد`
                : `استجابة serper.dev (${serperRes.status})`,
          };
        }
      } catch {
        checks.serper = { ok: false, detail: 'تعذر الوصول إلى serper.dev للفحص' };
      }
    }

    return NextResponse.json({ checks });
  }

  if (action === 'config') {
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
        // Keep default
      }
    }

    return NextResponse.json({
      configured: isSupabaseConfigured(),
      supabaseUrl: env.supabaseUrl,
      supabaseAnonKey: env.supabaseAnonKey,
      envChecklist: {
        SUPABASE_URL: Boolean(env.supabaseUrl),
        SUPABASE_ANON_KEY: Boolean(env.supabaseAnonKey),
        SUPABASE_SERVICE_ROLE_KEY: Boolean(env.supabaseServiceRoleKey),
        TH_URL: Boolean(env.thUrl),
        TH_KEY: Boolean(env.thKey),
        TH_MODEL: Boolean(process.env.TH_MODEL?.trim()),
        SERPER_API_KEY: Boolean(env.serperApiKey),
        ADMIN_EMAIL: Boolean(env.adminEmail),
      },
      features: {
        tokenHarborReady: Boolean(env.thUrl && env.thKey),
        webSearchReady: Boolean(env.serperApiKey) && webSearchEnabled,
        modelName: env.thModel,
      },
    });
  }

  const authRes = await requireAuth(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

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
  return NextResponse.json({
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
      remaining: Math.max(effectiveLimit - used, 0),
    },
  });
}

export async function PATCH(req: NextRequest) {
  const authRes = await requireAuth(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorJson(400, 'تنسيق البيانات غير صالح.');
  }

  const updates: Record<string, unknown> = {};
  if (body.username !== undefined) {
    const username = sanitizeText(body.username, 60);
    if (username.length < 2) {
      return errorJson(400, 'يجب أن يكون اسم المستخدم حرفين على الأقل.');
    }
    updates.username = username;
  }

  if (body.avatar_url !== undefined) {
    const avatarUrl = typeof body.avatar_url === 'string' ? body.avatar_url.trim() : '';
    if (avatarUrl && !isSafeHttpUrl(avatarUrl)) {
      return errorJson(400, 'رابط الصورة الشخصية غير صالح.');
    }
    updates.avatar_url = avatarUrl || null;
  }

  if (body.theme_preference !== undefined) {
    if (body.theme_preference !== 'obsidian' && body.theme_preference !== 'midnight') {
      return errorJson(400, 'قيمة المظهر غير صالحة.');
    }
    updates.theme_preference = body.theme_preference;
  }

  if (Object.keys(updates).length === 0) {
    return errorJson(400, 'لا توجد بيانات صالحة للتحديث.');
  }

  const { data: updated, error } = await auth.supabaseAdmin
    .from('profiles')
    .update(updates)
    .eq('id', auth.user.id)
    .select('*')
    .single();

  if (error) {
    return errorJson(500, 'تعذر تحديث الملف الشخصي.');
  }

  return NextResponse.json({ profile: updated });
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rate = checkRateLimit(`register:${ip}`, 20, 60_000);
  if (!rate.allowed) {
    return errorJson(429, 'طلبات كثيرة جداً. يرجى الانتظار قليلاً.');
  }

  if (!isSupabaseConfigured()) {
    return errorJson(503, 'إعدادات Supabase غير مكتملة على الخادم.');
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorJson(400, 'تنسيق البيانات غير صالح.');
  }

  const action = typeof body.action === 'string' ? body.action.trim() : 'register';
  if (action !== 'register') {
    return errorJson(400, 'الإجراء غير مدعوم.');
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const username = sanitizeText(body.username, 60);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return errorJson(400, 'يرجى إدخال بريد إلكتروني صحيح.');
  }
  if (username.length < 2) {
    return errorJson(400, 'يجب أن يكون اسم المستخدم حرفين على الأقل.');
  }
  if (password.length < 8 || password.length > 128) {
    return errorJson(400, 'كلمة المرور يجب أن تكون بين 8 و128 حرفاً.');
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
      return errorJson(409, 'هذا البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول مباشرة.');
    }
    return errorJson(400, createErr?.message || 'تعذر إنشاء الحساب حالياً.');
  }

  return NextResponse.json(
    {
      ok: true,
      user: {
        id: created.user.id,
        email: created.user.email,
      },
    },
    { status: 201 }
  );
}
