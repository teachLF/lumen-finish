import { requireAdmin } from '../../lib/auth.js';
import { getEnvConfig } from '../../lib/supabase.js';
import {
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
    const { data: rows, error } = await auth.supabaseAdmin
      .from('app_settings')
      .select('key, value, description, updated_at');

    if (error) {
      return sendError(res, 500, 'تعذر قراءة إعدادات المنصة.');
    }

    const map = {};
    for (const row of rows || []) {
      map[row.key] = row.value;
    }

    const env = getEnvConfig();
    return sendJson(res, 200, {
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
          ...(map.model_config || {}),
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

  if (req.method === 'PATCH') {
    let body;
    try {
      body = await parseJsonBody(req);
    } catch {
      return sendError(res, 400, 'تنسيق البيانات غير صالح.');
    }

    const upserts = [];

    if (body.default_daily_limit !== undefined) {
      const limit = Number(body.default_daily_limit);
      if (!Number.isInteger(limit) || limit < 0 || limit > 100000) {
        return sendError(res, 400, 'الحد اليومي الافتراضي يجب أن يكون بين 0 و 100000.');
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
      const mc = body.model_config;
      const temperature = Math.min(Math.max(Number(mc.temperature ?? 0.7), 0), 2);
      const maxTokens = Math.min(Math.max(Math.round(Number(mc.max_tokens ?? 2048)), 128), 16384);
      const maxContextMessages = Math.min(
        Math.max(Math.round(Number(mc.max_context_messages ?? 14)), 2),
        40
      );
      const summarizeAfterMessages = Math.min(
        Math.max(Math.round(Number(mc.summarize_after_messages ?? 12)), 4),
        60
      );
      const model = sanitizeText(mc.model || '', 120);
      const systemPrompt = sanitizeText(mc.system_prompt || '', 3000);

      upserts.push({
        key: 'model_config',
        value: {
          model,
          temperature,
          max_tokens: maxTokens,
          max_context_messages: maxContextMessages,
          summarize_after_messages: summarizeAfterMessages,
          system_prompt: systemPrompt,
        },
        updated_by: auth.user.id,
        updated_at: new Date().toISOString(),
      });
    }

    if (upserts.length === 0) {
      return sendError(res, 400, 'لا توجد إعدادات صالحة للحفظ.');
    }

    const { error } = await auth.supabaseAdmin
      .from('app_settings')
      .upsert(upserts, { onConflict: 'key' });

    if (error) {
      return sendError(res, 500, 'تعذر حفظ الإعدادات.');
    }

    await writeAuditLog({
      userId: auth.user.id,
      eventType: 'admin_settings_update',
      severity: 'info',
      message: 'تم تحديث إعدادات المنصة والنموذج',
      metadata: { keys: upserts.map((u) => u.key) },
    });

    return sendJson(res, 200, { saved: true });
  }

  return sendError(res, 405, 'الطريقة غير مدعومة.');
}
