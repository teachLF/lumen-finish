import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdmin: SupabaseClient | null = null;

function cleanEnvValue(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function getEnvConfig() {
  const rawSerper = cleanEnvValue(process.env.SERPER_API_KEY).replace(
    /^(?:bearer|x-api-key)\s*:?\s+/i,
    ''
  );
  return {
    supabaseUrl: cleanEnvValue(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL),
    supabaseAnonKey: cleanEnvValue(
      process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ),
    supabaseServiceRoleKey: cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY),
    thUrl: cleanEnvValue(process.env.TH_URL),
    thKey: cleanEnvValue(process.env.TH_KEY).replace(/^bearer\s+/i, ''),
    thModel: cleanEnvValue(process.env.TH_MODEL) || 'gpt-4o-mini',
    serperApiKey: rawSerper,
    adminEmail: cleanEnvValue(process.env.ADMIN_EMAIL).toLowerCase(),
  };
}

export function isSupabaseConfigured(): boolean {
  const { supabaseUrl, supabaseAnonKey, supabaseServiceRoleKey } = getEnvConfig();
  return Boolean(supabaseUrl && supabaseAnonKey && supabaseServiceRoleKey);
}

export function getSupabaseAdmin(): SupabaseClient {
  const { supabaseUrl, supabaseServiceRoleKey } = getEnvConfig();
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    throw new Error('إعدادات Supabase غير مكتملة على الخادم.');
  }

  if (!cachedAdmin) {
    cachedAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return cachedAdmin;
}
