import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/noor/auth';
import { getEnvConfig } from '@/lib/noor/supabase';
import { errorJson, sanitizeText, writeAuditLog } from '@/lib/noor/security';

export async function GET(req: NextRequest) {
  const authRes = await requireAdmin(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

  const { data: rows, error } = await auth.supabaseAdmin
    .from('app_settings')
    .select('key, value, description, updated_at');

  if (error) {
    return errorJson(500, 'تعذر قراءة إعدادات المنصة.');
  }

  const map: Record<string, unknown> = {};
  for (const row of rows || []) {
    map[row.key] = row.value;
  }

  const env = getEnvConfig();
  return NextResponse.json({
    settings: {
      default_daily_limit: Number(map.default_daily_limit ?? 5),
      web_search_enabled: map.web_search_enabled !== false,
      model_config: {
        model: env.thModel,
        temperature: 0.7,
        max_tokens: 2048,
        max_context_messages: 14,
        summarize_after_messages: 12,
        system_prompt: '',
        ...((map.model_config as Record<string, unknown>) || {}),
      },
    },
    envStatus: {
      thUrlConfigured: Boolean(env.thUrl),
      thKeyConfigured: Boolean(env.thKey),
      thModel: env.thModel,
      serperConfigured: Boolean(env.serperApiKey),
    },
  });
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

  const upserts: Array<Record<string, unknown>> = [];

  if (body.default_daily_limit !== undefined) {
    const limit = Number(body.default_daily_limit);
    if (!Number.isInteger(limit) || limit < 0 || limit > 100000) {
      return errorJson(400, 'الحد اليومي الافتراضي يجب أن يكون بين 0 و 100000.');
    }
    upserts.push({
      key: 'default_daily_limit',
      value: limit,
      updated_by: auth.user.id,
      updated_at: new Date().toISOString(),
    });
  }

  if (body.web_search_enabled !== undefined) {
    upserts.push({
      key: 'web_search_enabled',
      value: Boolean(body.web_search_enabled),
      updated_by: auth.user.id,
      updated_at: new Date().toISOString(),
    });
  }

  if (body.model_config && typeof body.model_config === 'object') {
    const mc = body.model_config as Record<string, unknown>;
    upserts.push({
      key: 'model_config',
      value: {
        model: sanitizeText(mc.model || '', 120),
        temperature: Math.min(Math.max(Number(mc.temperature ?? 0.7), 0), 2),
        max_tokens: Math.min(Math.max(Math.round(Number(mc.max_tokens ?? 2048)), 128), 16384),
        max_context_messages: Math.min(
          Math.max(Math.round(Number(mc.max_context_messages ?? 14)), 2),
          40
        ),
        summarize_after_messages: Math.min(
          Math.max(Math.round(Number(mc.summarize_after_messages ?? 12)), 4),
          60
        ),
        system_prompt: sanitizeText(mc.system_prompt || '', 3000),
      },
      updated_by: auth.user.id,
      updated_at: new Date().toISOString(),
    });
  }

  if (upserts.length === 0) {
    return errorJson(400, 'لا توجد إعدادات صالحة للحفظ.');
  }

  const { error } = await auth.supabaseAdmin
    .from('app_settings')
    .upsert(upserts, { onConflict: 'key' });

  if (error) {
    return errorJson(500, 'تعذر حفظ الإعدادات.');
  }

  await writeAuditLog({
    userId: auth.user.id,
    eventType: 'admin_settings_update',
    severity: 'info',
    message: 'تم تحديث إعدادات المنصة والنموذج',
    metadata: { keys: upserts.map((u) => u.key) },
  });

  return NextResponse.json({ saved: true });
}
