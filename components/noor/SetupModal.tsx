'use client';

import React, { useState } from 'react';
import { CheckCircle2, Copy, Check, Download, RefreshCw, X, AlertCircle } from 'lucide-react';

interface SetupModalProps {
  open: boolean;
  onClose: () => void;
  envChecklist: Record<string, boolean>;
}

const ENV_DESCRIPTIONS: Array<{ key: string; label: string; required: boolean }> = [
  { key: 'SUPABASE_URL', label: 'رابط مشروع Supabase', required: true },
  { key: 'SUPABASE_ANON_KEY', label: 'المفتاح العام لـ Supabase', required: true },
  { key: 'SUPABASE_SERVICE_ROLE_KEY', label: 'مفتاح الخدمة السري للخادم', required: true },
  { key: 'TH_URL', label: 'نقطة اتصال TokenHarbor API', required: true },
  { key: 'TH_KEY', label: 'مفتاح TokenHarbor السري', required: true },
  { key: 'TH_MODEL', label: 'اسم النموذج الافتراضي', required: false },
  { key: 'SERPER_API_KEY', label: 'مفتاح البحث Serper API', required: false },
  { key: 'ADMIN_EMAIL', label: 'البريد المؤهل لصلاحية الأدمن', required: false },
];

export default function SetupModal({ open, onClose, envChecklist }: SetupModalProps) {
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagResults, setDiagResults] = useState<Record<string, { ok: boolean; detail: string }> | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  if (!open) return null;

  const runDiagnose = async () => {
    setDiagnosing(true);
    try {
      const res = await fetch('/api/auth?action=diagnose');
      const data = await res.json();
      setDiagResults(data.checks || null);
    } finally {
      setDiagnosing(false);
    }
  };

  const handleCopySql = async () => {
    const res = await fetch('/api/auth?action=schema');
    if (!res.ok) return;
    const sql = await res.text();
    await navigator.clipboard.writeText(sql);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/15 bg-[#171717] p-6">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              تجهيز التشغيل والنشر على Vercel
            </h3>
            <p className="mt-1 text-xs text-[#9B9B9B]">
              فحص قاعدة البيانات، حالة متغيرات البيئة، ونسخ ملف SQL وتحميل الحزمة
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-[#9B9B9B] transition-colors hover:bg-[#2F2F2F] hover:text-white"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#212121] p-4">
            <div>
              <h4 className="text-sm font-semibold text-white">
                حزمة مشروع Lumen الكاملة (HTML/CSS/JS + Vercel + Supabase)
              </h4>
              <p className="mt-1 text-xs text-[#B4B4B4]">
                تحتوي على مجلد <code>arabic-ai/</code> كاملاً مع ملفات API و<code>schema.sql</code>{' '}
                ودليل النشر.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#171717] px-3.5 py-2.5 text-xs font-semibold text-[#ECECEC] transition-colors hover:bg-[#2F2F2F] whitespace-nowrap shrink-0"
              >
                {copiedSql ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                <span>{copiedSql ? 'تم نسخ SQL' : 'نسخ schema.sql'}</span>
              </button>
              <a
                href="/api/download"
                download="noor-ai-project.zip"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-[#171717] transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                <span>تحميل ZIP</span>
              </a>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#212121] p-4">
            <div className="flex items-center justify-between gap-3">
              <h4 className="text-sm font-semibold text-[#ECECEC]">فحص الاتصال وجاهزية الجداول</h4>
              <button
                type="button"
                onClick={() => void runDiagnose()}
                disabled={diagnosing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-amber-300 hover:bg-white/5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${diagnosing ? 'animate-spin' : ''}`} />
                <span>{diagnosing ? 'جاري الفحص...' : 'فحص الآن'}</span>
              </button>
            </div>
            {diagResults && (
              <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-3 text-xs">
                {Object.entries(diagResults).map(([name, res]) => (
                  <div key={name} className="flex items-start justify-between gap-3">
                    <span className="font-mono text-[#D4D4D4]">{name}</span>
                    <span className={res.ok ? 'text-emerald-400 text-left' : 'text-amber-300 text-left'}>
                      {res.detail}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <h4 className="mb-3 text-sm font-semibold text-[#ECECEC]">حالة متغيرات البيئة الحالية</h4>
            <div className="divide-y divide-white/[0.06] rounded-xl border border-white/10 bg-[#212121]">
              {ENV_DESCRIPTIONS.map((item) => {
                const isSet = Boolean(envChecklist[item.key]);
                return (
                  <div key={item.key} className="flex items-center justify-between px-4 py-2.5 text-xs">
                    <div className="flex items-center gap-2.5">
                      {isSet ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="h-4 w-4 text-amber-400 shrink-0" />
                      )}
                      <span className="font-mono text-[#ECECEC]" dir="ltr">
                        {item.key}
                      </span>
                      <span className="text-[#9B9B9B]">· {item.label}</span>
                    </div>
                    <span className={isSet ? 'text-emerald-400' : 'text-amber-300'}>
                      {isSet ? 'مضبوط' : item.required ? 'مطلوب' : 'اختياري'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#212121] p-4 text-xs leading-relaxed text-[#D4D4D4]">
            <p className="font-semibold text-white">ترقية حساب الأدمن بأمان بعد إنشاء الحساب:</p>
            <p className="mt-1 text-[#9B9B9B]">
              نفّذ الأمر التالي داخل Supabase SQL Editor دون استخدام أي كلمات مرور افتراضية:
            </p>
            <pre
              dir="ltr"
              className="mt-2 overflow-x-auto rounded-lg border border-white/10 bg-[#171717] p-3 font-mono text-[12px] text-amber-300"
            >
              {`SELECT public.promote_user_to_admin('your-email@example.com', 'super_admin');`}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
