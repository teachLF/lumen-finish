import { getSupabaseAdmin, isSupabaseConfigured } from './supabase.js';

const rateBuckets = new Map();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function applyApiHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
}

export function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function sanitizeText(value, maxLength = 4000) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\u0000/g, '')
    .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function isSafeHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function checkRateLimit(identifier, limit = 30, windowMs = 60_000) {
  const now = Date.now();
  const bucketKey = String(identifier || 'anon');
  const existing = rateBuckets.get(bucketKey) || [];
  const active = existing.filter((ts) => now - ts < windowMs);

  if (active.length >= limit) {
    const oldest = active[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateBuckets.set(bucketKey, active);
    return { allowed: false, retryAfterSec };
  }

  active.push(now);
  rateBuckets.set(bucketKey, active);

  // تنظيف دوري لمنع تضخم الذاكرة في الخادم
  if (rateBuckets.size > 5000) {
    for (const [key, timestamps] of rateBuckets.entries()) {
      const fresh = timestamps.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) rateBuckets.delete(key);
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

export async function parseJsonBody(req, maxBytes = 65_536) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }

  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    return req.body ? JSON.parse(req.body) : {};
  }

  const chunks = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export function sendJson(res, statusCode, payload) {
  applyApiHeaders(res);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function sendError(res, statusCode, publicMessage, details = undefined) {
  const payload = { error: publicMessage };
  if (details !== undefined) {
    payload.details = details;
  }
  sendJson(res, statusCode, payload);
}

export async function writeAuditLog({
  userId = null,
  eventType,
  severity = 'info',
  message,
  metadata = {},
  ipAddress = null,
}) {
  try {
    if (!isSupabaseConfigured()) return;
    const admin = getSupabaseAdmin();
    await admin.from('audit_logs').insert({
      user_id: userId,
      event_type: sanitizeText(eventType, 80) || 'system_event',
      severity: ['info', 'warn', 'error'].includes(severity) ? severity : 'info',
      message: sanitizeText(message, 1000),
      metadata: metadata && typeof metadata === 'object' ? metadata : {},
      ip_address: ipAddress ? sanitizeText(ipAddress, 64) : null,
    });
  } catch {
    // تجاهل أخطاء كتابة السجل حتى لا تعطل الطلب الأساسي
  }
}
