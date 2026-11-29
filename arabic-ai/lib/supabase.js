import { createClient } from '@supabase/supabase-js';

let cachedAdminClient = null;

function cleanEnvValue(raw) {
  const trimmed = String(raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function getEnvConfig() {
  const supabaseUrl = cleanEnvValue(process.env.SUPABASE_URL);
  const supabaseAnonKey = cleanEnvValue(process.env.SUPABASE_ANON_KEY);
  const supabaseServiceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const thUrl = cleanEnvValue(process.env.TH_URL);
  const thKey = cleanEnvValue(process.env.TH_KEY).replace(/^bearer\s+/i, '');
  const thModel = cleanEnvValue(process.env.TH_MODEL) || 'gpt-4o-mini';
  const serperApiKey = cleanEnvValue(process.env.SERPER_API_KEY).replace(
    /^(?:bearer|x-api-key)\s*:?\s+/i,
    ''
  );
  const adminEmail = cleanEnvValue(process.env.ADMIN_EMAIL).toLowerCase();

  return {
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    thUrl,
    thKey,
    thModel,
    serperApiKey,
    adminEmail,
  };
}

export function isSupabaseConfigured() {
  const { supabaseUrl, supabaseAnonKey, supabaseServiceRoleKey } = getEnvConfig();
  return Boolean(supabaseUrl && supabaseAnonKey && supabaseServiceRoleKey);
}

export function getSupabaseAdmin() {
  const { supabaseUrl, supabaseServiceRoleKey } = getEnvConfig();
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    throw new Error('إعدادات Supabase غير مكتملة على الخادم.');
  }

  if (!cachedAdminClient) {
    cachedAdminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return cachedAdminClient;
}

export function getSupabaseUserClient(accessToken) {
  const { supabaseUrl, supabaseAnonKey } = getEnvConfig();
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('إعدادات Supabase العامة غير مكتملة.');
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    },
  });
}
