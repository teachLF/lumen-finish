import { requireAuth } from '../lib/auth.js';
import { searchWeb } from '../lib/serper.js';
import {
  checkRateLimit,
  parseJsonBody,
  sanitizeText,
  sendError,
  sendJson,
} from '../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendError(res, 405, 'الطريقة غير مدعومة.');
  }

  const auth = await requireAuth(req, res);
  if (!auth) return;

  const rate = checkRateLimit(`search:${auth.user.id}`, 20, 60_000);
  if (!rate.allowed) {
    return sendError(res, 429, 'تجاوزت الحد المسموح للبحث السريع. انتظر قليلاً.');
  }

  let body;
  try {
    body = await parseJsonBody(req);
  } catch {
    return sendError(res, 400, 'تنسيق البيانات غير صالح.');
  }

  const query = sanitizeText(body.query, 400);
  if (!query) {
    return sendError(res, 400, 'يرجى إدخال عبارة البحث.');
  }

  const { data: setting } = await auth.supabaseAdmin
    .from('app_settings')
    .select('value')
    .eq('key', 'web_search_enabled')
    .maybeSingle();

  if (setting && setting.value === false) {
    return sendError(res, 403, 'تم تعطيل ميزة البحث في الويب حالياً من لوحة الإدارة.');
  }

  const result = await searchWeb(query, { num: 6 });
  return sendJson(res, 200, {
    ok: result.ok,
    query,
    results: result.results,
    error: result.error,
  });
}
