'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search, ShieldCheck, Save } from 'lucide-react';

interface AdminDashboardProps {
  apiFetch: (path: string, options?: RequestInit) => Promise<Response>;
  onToast: (msg: string, isError?: boolean) => void;
}

interface AdminStats {
  totals: {
    users: number;
    chats: number;
    messages: number;
    searchMessages: number;
    activeUsersToday: number;
    messagesToday: number;
    searchesToday: number;
  };
  recentLogs: Array<{
    id: string;
    event_type: string;
    severity: string;
    message: string;
    created_at: string;
  }>;
}

interface AdminUserRow {
  id: string;
  email: string;
  username: string;
  is_disabled: boolean;
  daily_limit_override: number | null;
  adminRole: string | null;
  todayMessages: number;
  todaySearches: number;
}

export default function AdminDashboard({ apiFetch, onToast }: AdminDashboardProps) {
  const [tab, setTab] = useState<'overview' | 'users' | 'settings' | 'logs'>('overview');
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userSearch, setUserSearch] = useState('');

  const [dailyLimit, setDailyLimit] = useState(5);
  const [modelName, setModelName] = useState('');
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(2048);
  const [contextMsgs, setContextMsgs] = useState(14);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [webSearchEnabled, setWebSearchEnabled] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  const fetchDashboardData = useCallback(async () => {
    const [statsRes, usersRes, settingsRes] = await Promise.all([
      apiFetch('/api/admin/stats'),
      apiFetch(`/api/admin/users?q=${encodeURIComponent(userSearch.trim())}`),
      apiFetch('/api/admin/settings'),
    ]);

    if (statsRes.ok) {
      setStats((await statsRes.json()) as AdminStats);
    }
    if (usersRes.ok) {
      const uData = (await usersRes.json()) as { users: AdminUserRow[] };
      setUsers(uData.users || []);
    }
    if (settingsRes.ok) {
      const sData = await settingsRes.json();
      setDailyLimit(Number(sData.settings?.default_daily_limit ?? 5));
      setWebSearchEnabled(Boolean(sData.settings?.web_search_enabled));
      setModelName(sData.settings?.model_config?.model || '');
      setTemperature(Number(sData.settings?.model_config?.temperature ?? 0.7));
      setMaxTokens(Number(sData.settings?.model_config?.max_tokens ?? 2048));
      setContextMsgs(Number(sData.settings?.model_config?.max_context_messages ?? 14));
      setSystemPrompt(sData.settings?.model_config?.system_prompt || '');
    }
    setLoading(false);
  }, [apiFetch, userSearch]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      await fetchDashboardData();
    } catch {
      setLoading(false);
    }
  }, [fetchDashboardData]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void fetchDashboardData();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [fetchDashboardData]);

  const toggleUserDisabled = async (u: AdminUserRow) => {
    const res = await apiFetch('/api/admin/users', {
      method: 'PATCH',
      body: JSON.stringify({ userId: u.id, is_disabled: !u.is_disabled }),
    });
    if (res.ok) {
      onToast('تم تحديث حالة الحساب');
      void loadAll();
    } else {
      const err = await res.json().catch(() => ({}));
      onToast(err.error || 'تعذر تحديث الحساب', true);
    }
  };

  const updateUserLimit = async (userId: string, rawVal: string) => {
    const value = rawVal.trim() === '' ? null : Number(rawVal);
    const res = await apiFetch('/api/admin/users', {
      method: 'PATCH',
      body: JSON.stringify({ userId, daily_limit_override: value }),
    });
    onToast(res.ok ? 'تم حفظ الحد اليومي' : 'تعذر حفظ الحد اليومي', !res.ok);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          default_daily_limit: Number(dailyLimit),
          web_search_enabled: webSearchEnabled,
          model_config: {
            model: modelName.trim(),
            temperature: Number(temperature),
            max_tokens: Number(maxTokens),
            max_context_messages: Number(contextMsgs),
            system_prompt: systemPrompt.trim(),
          },
        }),
      });
      onToast(res.ok ? 'تم حفظ إعدادات المنصة' : 'فشل حفظ الإعدادات', !res.ok);
    } finally {
      setSavingSettings(false);
    }
  };

  const kpis = [
    { label: 'إجمالي الحسابات', value: stats?.totals.users ?? 0 },
    { label: 'إجمالي المحادثات', value: stats?.totals.chats ?? 0 },
    { label: 'إجمالي الرسائل', value: stats?.totals.messages ?? 0 },
    { label: 'استعلامات البحث', value: stats?.totals.searchMessages ?? 0 },
    { label: 'النشطون اليوم', value: stats?.totals.activeUsersToday ?? 0 },
    { label: 'رسائل اليوم', value: stats?.totals.messagesToday ?? 0 },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 overflow-y-auto p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-xl font-bold text-white">لوحة تحكم الإدارة</h2>
          </div>
          <p className="mt-1 text-xs text-[#9B9B9B]">
            إدارة الحسابات، حدود الاستخدام اليومي، إعدادات النموذج، وسجلات الأخطاء
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3.5 py-2 text-xs text-[#ECECEC] transition-colors hover:bg-[#2F2F2F] whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </button>
      </div>

      <div className="mb-6 flex flex-wrap gap-2">
        {(
          [
            ['overview', 'نظرة عامة'],
            ['users', 'المستخدمون'],
            ['settings', 'إعدادات النموذج'],
            ['logs', 'سجلات النظام'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-xl border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              tab === key
                ? 'border-white/25 bg-[#2F2F2F] text-white'
                : 'border-white/[0.08] bg-[#171717] text-[#9B9B9B] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {kpis.map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-white/[0.08] bg-[#171717] p-5"
            >
              <div className="text-xs text-[#9B9B9B]">{item.label}</div>
              <div className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
                {item.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-3 right-3 h-4 w-4 text-[#8E8E8E]" />
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="ابحث بالاسم أو البريد..."
              className="w-full rounded-xl border border-white/10 bg-[#171717] py-2.5 pr-9 pl-3 text-sm text-white outline-none focus:border-white/30"
            />
          </div>

          <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#171717]">
            <table className="w-full border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-[#9B9B9B]">
                  <th className="px-4 py-3 font-semibold">المستخدم</th>
                  <th className="px-4 py-3 font-semibold">البريد الإلكتروني</th>
                  <th className="px-4 py-3 font-semibold">رسائل اليوم</th>
                  <th className="px-4 py-3 font-semibold">الحد اليومي</th>
                  <th className="px-4 py-3 font-semibold">الحالة</th>
                  <th className="px-4 py-3 font-semibold">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-[#9B9B9B]">
                      لا توجد نتائج مطابقة
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3 font-medium text-white">
                        {u.username}
                        {u.adminRole ? (
                          <span className="mr-2 text-[11px] text-amber-300">· أدمن</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#D4D4D4]" dir="ltr">
                        {u.email}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#ECECEC]">
                        {u.todayMessages}
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={0}
                          defaultValue={u.daily_limit_override ?? ''}
                          placeholder="افتراضي"
                          onBlur={(e) => void updateUserLimit(u.id, e.target.value)}
                          className="w-20 rounded-lg border border-white/10 bg-[#212121] px-2 py-1 font-mono text-xs text-white outline-none focus:border-white/30"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <span className={u.is_disabled ? 'text-red-400' : 'text-emerald-400'}>
                          {u.is_disabled ? 'معطل' : 'نشط'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void toggleUserDisabled(u)}
                          className="rounded-lg border border-white/10 px-3 py-1 text-xs text-[#ECECEC] transition-colors hover:bg-white/10 whitespace-nowrap"
                        >
                          {u.is_disabled ? 'إعادة تفعيل' : 'تعطيل'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-3xl space-y-4 rounded-2xl border border-white/[0.08] bg-[#171717] p-6"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs text-[#B4B4B4]">الحد المجاني اليومي الافتراضي</label>
              <input
                type="number"
                min={0}
                max={100000}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="w-full rounded-xl border border-white/10 bg-[#212121] px-3 py-2 text-sm text-white outline-none focus:border-white/30"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs text-[#B4B4B4]">
                اسم النموذج (اتركه فارغاً لاستخدام TH_MODEL)
              </label>
              <input
                type="text"
                dir="ltr"
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="gpt-4o-mini"
                className="w-full rounded-xl border border-white/10 bg-[#212121] px-3 py-2 text-sm text-white outline-none focus:border-white/30"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label className="block text-xs text-[#B4B4B4]">Temperature</label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={2}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-full rounded-xl border border-white/10 bg-[#212121] px-3 py-2 text-sm text-white outline-none focus:border-white/30"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs text-[#B4B4B4]">Max Tokens</label>
              <input
                type="number"
                min={128}
                max={16384}
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
                className="w-full rounded-xl border border-white/10 bg-[#212121] px-3 py-2 text-sm text-white outline-none focus:border-white/30"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs text-[#B4B4B4]">عدد رسائل السياق</label>
              <input
                type="number"
                min={2}
                max={40}
                value={contextMsgs}
                onChange={(e) => setContextMsgs(Number(e.target.value))}
                className="w-full rounded-xl border border-white/10 bg-[#212121] px-3 py-2 text-sm text-white outline-none focus:border-white/30"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-[#B4B4B4]">التعليمات النظامية (System Prompt)</label>
            <textarea
              rows={4}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#212121] px-3 py-2 text-sm text-white outline-none focus:border-white/30"
            />
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[#ECECEC]">
            <input
              type="checkbox"
              checked={webSearchEnabled}
              onChange={(e) => setWebSearchEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-[#212121]"
            />
            <span>تفعيل البحث في الإنترنت عبر Serper على مستوى المنصة</span>
          </label>

          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#171717] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{savingSettings ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
          </button>
        </form>
      )}

      {tab === 'logs' && (
        <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#171717]">
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] text-[#9B9B9B]">
                <th className="px-4 py-3 font-semibold">الوقت</th>
                <th className="px-4 py-3 font-semibold">الحدث</th>
                <th className="px-4 py-3 font-semibold">المستوى</th>
                <th className="px-4 py-3 font-semibold">التفاصيل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {(stats?.recentLogs || []).length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                    لا توجد سجلات مسجلة بعد
                  </td>
                </tr>
              ) : (
                (stats?.recentLogs || []).map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-3 font-mono text-slate-400 tabular-nums">
                      {new Date(log.created_at).toLocaleString('ar-SA')}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-200">{log.event_type}</td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          log.severity === 'error'
                            ? 'text-red-400'
                            : log.severity === 'warn'
                              ? 'text-amber-400'
                              : 'text-slate-300'
                        }
                      >
                        {log.severity}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{log.message}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
