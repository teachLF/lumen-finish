-- ============================================================================
-- نُور AI — مخطط قاعدة بيانات PostgreSQL الكامل لمنصة Supabase
-- قابل للتنفيذ مباشرة داخل Supabase SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. جدول الملفات الشخصية للمستخدمين (profiles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  username text NOT NULL CHECK (char_length(trim(username)) >= 2 AND char_length(username) <= 60),
  avatar_url text,
  is_disabled boolean NOT NULL DEFAULT false,
  daily_limit_override integer CHECK (daily_limit_override IS NULL OR daily_limit_override >= 0),
  plan_tier text NOT NULL DEFAULT 'free' CHECK (plan_tier IN ('free', 'pro', 'enterprise')),
  subscription_status text NOT NULL DEFAULT 'inactive' CHECK (subscription_status IN ('inactive', 'active', 'past_due', 'canceled')),
  theme_preference text NOT NULL DEFAULT 'obsidian' CHECK (theme_preference IN ('obsidian', 'midnight')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_disabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS daily_limit_override integer;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS plan_tier text NOT NULL DEFAULT 'free';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS subscription_status text NOT NULL DEFAULT 'inactive';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS theme_preference text NOT NULL DEFAULT 'obsidian';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles (lower(email));
CREATE INDEX IF NOT EXISTS idx_profiles_created_at ON public.profiles (created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. جدول المحادثات (chats)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'محادثة جديدة' CHECK (char_length(trim(title)) >= 1 AND char_length(title) <= 160),
  web_search_enabled boolean NOT NULL DEFAULT false,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chats_user_updated ON public.chats (user_id, last_message_at DESC);

-- ----------------------------------------------------------------------------
-- 3. جدول الرسائل (messages)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content text NOT NULL CHECK (char_length(content) <= 40000),
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  used_search boolean NOT NULL DEFAULT false,
  model text,
  token_estimate integer NOT NULL DEFAULT 0 CHECK (token_estimate >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON public.messages (chat_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_user_created ON public.messages (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. جدول تتبع الاستخدام اليومي (usage)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date date NOT NULL DEFAULT CURRENT_DATE,
  message_count integer NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  search_count integer NOT NULL DEFAULT 0 CHECK (search_count >= 0),
  daily_limit integer NOT NULL DEFAULT 5 CHECK (daily_limit >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_usage_user_date UNIQUE (user_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_usage_date ON public.usage (usage_date DESC);

-- ----------------------------------------------------------------------------
-- 5. جدول ملخصات الذاكرة الذكية (memory_summaries)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.memory_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL UNIQUE REFERENCES public.chats(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  summary text NOT NULL DEFAULT '',
  message_count_summarized integer NOT NULL DEFAULT 0 CHECK (message_count_summarized >= 0),
  last_summarized_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_memory_user_chat ON public.memory_summaries (user_id, chat_id);

-- ----------------------------------------------------------------------------
-- 6. جدول صلاحيات الأدمن (admin_roles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_roles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'super_admin')),
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 7. جدول سجلات التدقيق والأخطاء (audit_logs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warn', 'error')),
  message text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_severity ON public.audit_logs (severity, created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. جدول إعدادات النظام العامة (app_settings)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  description text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (key, value, description)
VALUES
  ('default_daily_limit', '5'::jsonb, 'الحد الافتراضي للرسائل المجانية يومياً لكل مستخدم'),
  ('model_config', '{"temperature": 0.7, "max_tokens": 2048, "max_context_messages": 14, "summarize_after_messages": 12, "system_prompt": "أنت نُور AI، مساعد ذكاء اصطناعي عربي متقدم، دقيق، ومفيد. أجب بلغة عربية فصيحة واضحة أو باللغة التي يكتب بها المستخدم. التزم بالدقة والتنظيم واستخدم Markdown عند الحاجة."}'::jsonb, 'إعدادات نموذج الذكاء الاصطناعي وسياق الذاكرة'),
  ('web_search_enabled', 'true'::jsonb, 'تفعيل ميزة البحث عبر Serper API في المنصة')
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 9. دوال مساعدة ومشغلات (Functions & Triggers)
-- ----------------------------------------------------------------------------

-- دالة تحديث حقل updated_at تلقائياً
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_chats_updated_at ON public.chats;
CREATE TRIGGER trg_chats_updated_at
  BEFORE UPDATE ON public.chats
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_usage_updated_at ON public.usage;
CREATE TRIGGER trg_usage_updated_at
  BEFORE UPDATE ON public.usage
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_memory_updated_at ON public.memory_summaries;
CREATE TRIGGER trg_memory_updated_at
  BEFORE UPDATE ON public.memory_summaries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- دالة التحقق من صلاحية الأدمن بشكل آمن مع RLS
CREATE OR REPLACE FUNCTION public.is_admin(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_roles WHERE user_id = p_uid
  );
$$;

-- مشغل إنشاء ملف المستخدم تلقائياً عند التسجيل في auth.users
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_username text;
BEGIN
  v_username := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'username'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'مستخدم نُور'
  );

  INSERT INTO public.profiles (id, email, username, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    left(v_username, 60),
    NULLIF(NEW.raw_user_meta_data ->> 'avatar_url', '')
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- دالة ذرية للتحقق من الحد اليومي وزيادة العداد من جهة الخادم
CREATE OR REPLACE FUNCTION public.consume_daily_quota(
  p_user_id uuid,
  p_used_search boolean DEFAULT false
)
RETURNS TABLE (
  allowed boolean,
  message_count integer,
  search_count integer,
  daily_limit integer,
  remaining integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_default_limit integer := 5;
  v_override integer;
  v_disabled boolean := false;
  v_plan text := 'free';
  v_sub_status text := 'inactive';
  v_effective_limit integer;
  v_row public.usage%ROWTYPE;
BEGIN
  SELECT COALESCE((value)::integer, 5)
    INTO v_default_limit
  FROM public.app_settings
  WHERE key = 'default_daily_limit';

  SELECT p.daily_limit_override, p.is_disabled, p.plan_tier, p.subscription_status
    INTO v_override, v_disabled, v_plan, v_sub_status
  FROM public.profiles p
  WHERE p.id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found for user %', p_user_id;
  END IF;

  IF v_disabled THEN
    RETURN QUERY SELECT false, 0, 0, 0, 0;
    RETURN;
  END IF;

  IF v_override IS NOT NULL THEN
    v_effective_limit := v_override;
  ELSIF v_plan = 'pro' AND v_sub_status = 'active' THEN
    v_effective_limit := 200;
  ELSIF v_plan = 'enterprise' AND v_sub_status = 'active' THEN
    v_effective_limit := 10000;
  ELSE
    v_effective_limit := COALESCE(v_default_limit, 5);
  END IF;

  INSERT INTO public.usage (user_id, usage_date, message_count, search_count, daily_limit)
  VALUES (p_user_id, CURRENT_DATE, 0, 0, v_effective_limit)
  ON CONFLICT (user_id, usage_date) DO UPDATE
    SET daily_limit = v_effective_limit;

  SELECT * INTO v_row
  FROM public.usage
  WHERE user_id = p_user_id AND usage_date = CURRENT_DATE
  FOR UPDATE;

  IF v_row.message_count >= v_effective_limit THEN
    RETURN QUERY SELECT
      false,
      v_row.message_count,
      v_row.search_count,
      v_effective_limit,
      0;
    RETURN;
  END IF;

  UPDATE public.usage
  SET
    message_count = public.usage.message_count + 1,
    search_count = public.usage.search_count + CASE WHEN p_used_search THEN 1 ELSE 0 END,
    daily_limit = v_effective_limit,
    updated_at = now()
  WHERE id = v_row.id
  RETURNING * INTO v_row;

  RETURN QUERY SELECT
    true,
    v_row.message_count,
    v_row.search_count,
    v_effective_limit,
    GREATEST(v_effective_limit - v_row.message_count, 0);
END;
$$;

-- دالة آمنة لترقية مستخدم إلى أدمن بالبريد الإلكتروني من Supabase SQL Editor
-- الاستخدام: SELECT public.promote_user_to_admin('your-email@example.com', 'super_admin');
CREATE OR REPLACE FUNCTION public.promote_user_to_admin(
  target_email text,
  target_role text DEFAULT 'super_admin'
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  IF target_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Invalid role: %', target_role;
  END IF;

  SELECT id INTO v_user_id
  FROM auth.users
  WHERE lower(email) = lower(trim(target_email))
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RETURN 'لم يتم العثور على مستخدم بهذا البريد الإلكتروني. تأكد من إنشاء الحساب أولاً.';
  END IF;

  INSERT INTO public.admin_roles (user_id, role)
  VALUES (v_user_id, target_role)
  ON CONFLICT (user_id) DO UPDATE
    SET role = EXCLUDED.role,
        granted_at = now();

  RETURN 'تمت ترقية الحساب بنجاح إلى ' || target_role;
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. سياسات أمان الصفوف (Row Level Security - RLS)
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memory_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

-- profiles policies
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND is_disabled = (SELECT p.is_disabled FROM public.profiles p WHERE p.id = auth.uid())
    AND daily_limit_override IS NOT DISTINCT FROM (SELECT p.daily_limit_override FROM public.profiles p WHERE p.id = auth.uid())
    AND plan_tier = (SELECT p.plan_tier FROM public.profiles p WHERE p.id = auth.uid())
    AND subscription_status = (SELECT p.subscription_status FROM public.profiles p WHERE p.id = auth.uid())
  );

-- chats policies
DROP POLICY IF EXISTS "chats_select_own" ON public.chats;
CREATE POLICY "chats_select_own" ON public.chats
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "chats_insert_own" ON public.chats;
CREATE POLICY "chats_insert_own" ON public.chats
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "chats_update_own" ON public.chats;
CREATE POLICY "chats_update_own" ON public.chats
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "chats_delete_own" ON public.chats;
CREATE POLICY "chats_delete_own" ON public.chats
  FOR DELETE USING (auth.uid() = user_id);

-- messages policies
DROP POLICY IF EXISTS "messages_select_own" ON public.messages;
CREATE POLICY "messages_select_own" ON public.messages
  FOR SELECT USING (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.chats c WHERE c.id = chat_id AND c.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "messages_insert_own" ON public.messages;
CREATE POLICY "messages_insert_own" ON public.messages
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.chats c WHERE c.id = chat_id AND c.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "messages_delete_own" ON public.messages;
CREATE POLICY "messages_delete_own" ON public.messages
  FOR DELETE USING (auth.uid() = user_id);

-- usage policies
DROP POLICY IF EXISTS "usage_select_own_or_admin" ON public.usage;
CREATE POLICY "usage_select_own_or_admin" ON public.usage
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

-- memory_summaries policies
DROP POLICY IF EXISTS "memory_select_own" ON public.memory_summaries;
CREATE POLICY "memory_select_own" ON public.memory_summaries
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "memory_delete_own" ON public.memory_summaries;
CREATE POLICY "memory_delete_own" ON public.memory_summaries
  FOR DELETE USING (auth.uid() = user_id);

-- admin_roles policies
DROP POLICY IF EXISTS "admin_roles_select_self_or_admin" ON public.admin_roles;
CREATE POLICY "admin_roles_select_self_or_admin" ON public.admin_roles
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

-- audit_logs policies
DROP POLICY IF EXISTS "audit_logs_admin_only" ON public.audit_logs;
CREATE POLICY "audit_logs_admin_only" ON public.audit_logs
  FOR SELECT USING (public.is_admin());

-- app_settings policies
DROP POLICY IF EXISTS "app_settings_admin_read" ON public.app_settings;
CREATE POLICY "app_settings_admin_read" ON public.app_settings
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS "app_settings_admin_write" ON public.app_settings;
CREATE POLICY "app_settings_admin_write" ON public.app_settings
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

NOTIFY pgrst, 'reload schema';
