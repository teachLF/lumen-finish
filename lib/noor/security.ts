import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin, isSupabaseConfigured } from './supabase';

const rateBuckets = new Map<string, number[]>();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return 'unknown';
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function sanitizeText(value: unknown, maxLength = 4000): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\u0000/g, '')
    .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function isSafeHttpUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function checkRateLimit(identifier: string, limit = 30, windowMs = 60_000) {
  const now = Date.now();
  const existing = rateBuckets.get(identifier) || [];
  const active = existing.filter((ts) => now - ts < windowMs);

  if (active.length >= limit) {
    const oldest = active[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateBuckets.set(identifier, active);
    return { allowed: false, retryAfterSec };
  }

  active.push(now);
  rateBuckets.set(identifier, active);
  return { allowed: true, retryAfterSec: 0 };
}

export function errorJson(status: number, message: string) {
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    }
  );
}

export async function writeAuditLog(params: {
  userId?: string | null;
  eventType: string;
  severity?: 'info' | 'warn' | 'error';
  message: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}) {
  try {
    if (!isSupabaseConfigured()) return;
    const admin = getSupabaseAdmin();
    await admin.from('audit_logs').insert({
      user_id: params.userId ?? null,
      event_type: sanitizeText(params.eventType, 80) || 'system_event',
      severity: params.severity ?? 'info',
      message: sanitizeText(params.message, 1000),
      metadata: params.metadata ?? {},
      ip_address: params.ipAddress ? sanitizeText(params.ipAddress, 64) : null,
    });
  } catch {
    // Ignore audit log failure
  }
}
