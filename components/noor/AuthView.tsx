'use client';

import React, { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Aperture, Download, Loader2, Settings2 } from 'lucide-react';

interface AuthViewProps {
  supabase: SupabaseClient | null;
  configured: boolean;
  onOpenSetup: () => void;
}

type AuthMode = 'login' | 'register' | 'forgot';

export default function AuthView({ supabase, configured, onOpenSetup }: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!supabase || !configured) {
      setError('يرجى ضبط متغيرات Supabase في إعدادات البيئة أولاً لتفعيل تسجيل الدخول.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'forgot') {
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        });
        if (resetErr) throw resetErr;
        setNotice('تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.');
      } else if (mode === 'register') {
        if (username.trim().length < 2) {
          throw new Error('يجب أن يكون اسم المستخدم حرفين على الأقل.');
        }
        if (password.length < 8) {
          throw new Error('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
        }
        if (password !== confirmPassword) {
          throw new Error('كلمتا المرور غير متطابقتين.');
        }

        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { username: username.trim() },
            emailRedirectTo: window.location.origin,
          },
        });
        if (signUpErr) throw signUpErr;

        if (!data.session) {
          setNotice(
            'تم إنشاء حسابك بنجاح! يرجى فتح رسالة التحقق المرسلة إلى بريدك الإلكتروني لتفعيل الحساب.'
          );
        }
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInErr) throw signInErr;
      }
    } catch (err) {
      setError((err as Error)?.message || 'حدث خطأ أثناء تنفيذ الطلب.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#212121] p-6 text-[#ECECEC]">
      <div className="w-full max-w-[420px] rounded-2xl border border-white/[0.08] bg-[#171717] p-7 shadow-2xl">
        <div className="mb-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-[#2F2F2F] text-white">
              <Aperture className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-white">Lumen</h1>
              <p className="text-xs text-[#9B9B9B]">منصة الذكاء الاصطناعي العربية</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSetup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-[#B4B4B4] transition-colors hover:bg-[#2F2F2F] hover:text-white whitespace-nowrap shrink-0"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>الإعداد</span>
          </button>
        </div>

        <div className="mb-5 grid grid-cols-3 gap-1 rounded-xl bg-[#212121] p-1">
          {(
            [
              ['login', 'تسجيل الدخول'],
              ['register', 'حساب جديد'],
              ['forgot', 'استعادة المرور'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setMode(key);
                setError('');
                setNotice('');
              }}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === key
                  ? 'bg-[#2F2F2F] text-white'
                  : 'text-[#9B9B9B] hover:text-[#ECECEC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#B4B4B4]">اسم المستخدم</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="مثال: سارة العتيبي"
                minLength={2}
                maxLength={60}
                required
                className="w-full rounded-xl border border-white/10 bg-[#212121] px-3.5 py-2.5 text-sm text-white outline-none transition-colors focus:border-white/30"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#B4B4B4]">البريد الإلكتروني</label>
            <input
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required
              className="w-full rounded-xl border border-white/10 bg-[#212121] px-3.5 py-2.5 text-sm text-white outline-none transition-colors focus:border-white/30"
            />
          </div>

          {mode !== 'forgot' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#B4B4B4]">كلمة المرور</label>
              <input
                type="password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                minLength={8}
                required
                className="w-full rounded-xl border border-white/10 bg-[#212121] px-3.5 py-2.5 text-sm text-white outline-none transition-colors focus:border-white/30"
              />
            </div>
          )}

          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#B4B4B4]">تأكيد كلمة المرور</label>
              <input
                type="password"
                dir="ltr"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                minLength={8}
                required
                className="w-full rounded-xl border border-white/10 bg-[#212121] px-3.5 py-2.5 text-sm text-white outline-none transition-colors focus:border-white/30"
              />
            </div>
          )}

          {notice && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/30 p-3 text-xs text-emerald-200">
              {notice}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/35 bg-red-950/30 p-3 text-xs text-red-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-white py-2.5 text-sm font-semibold text-[#171717] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>
              {mode === 'register'
                ? 'إنشاء حساب جديد'
                : mode === 'forgot'
                  ? 'إرسال رابط الاستعادة'
                  : 'تسجيل الدخول'}
            </span>
          </button>
        </form>

        <div className="mt-5 flex items-center justify-between border-t border-white/[0.08] pt-4 text-xs text-[#8E8E8E]">
          <span>حزمة Vercel وSupabase</span>
          <a
            href="/api/download"
            download="noor-ai-project.zip"
            className="inline-flex items-center gap-1.5 text-[#ECECEC] hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تحميل المشروع ZIP</span>
          </a>
        </div>
      </div>
    </div>
  );
}
