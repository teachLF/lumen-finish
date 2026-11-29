'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { AnimatePresence, motion } from 'motion/react';
import {
  Aperture,
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  ListChecks,
  Loader2,
  LogOut,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  PenLine,
  Pencil,
  RotateCcw,
  Search,
  Settings2,
  Shield,
  Square,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import AuthView from './AuthView';
import AdminDashboard from './AdminDashboard';
import MarkdownRenderer from './MarkdownRenderer';
import SetupModal from './SetupModal';
import type {
  AppConfigResponse,
  ChatMessage,
  ChatSummary,
  UsageInfo,
  UserProfile,
} from './types';

function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const STARTER_ACTIONS = [
  {
    title: 'بحث في الويب',
    prompt: 'ما أحدث التطورات في نماذج الذكاء الاصطناعي مفتوحة المصدر هذا العام؟',
    search: true,
    icon: Globe,
  },
  {
    title: 'الكتابة أو التحرير',
    prompt: 'ساعدني في صياغة بريد إلكتروني احترافي باللغة العربية لطلب شراكة تقنية.',
    search: false,
    icon: PenLine,
  },
  {
    title: 'توليد أكواد برمجية',
    prompt: 'اكتب دالة JavaScript نظيفة للتحقق من صحة البريد الإلكتروني مع شرح الحالات الحدية.',
    search: false,
    icon: Code2,
  },
  {
    title: 'تنظيم خطة عمل',
    prompt: 'اكتب خطة عملية لتعلم تطوير تطبيقات الويب الحديثة خلال 8 أسابيع باللغة العربية.',
    search: false,
    icon: ListChecks,
  },
];

interface ChatMessageItemProps {
  msg: ChatMessage;
  isLast: boolean;
  isStreaming: boolean;
  onRegenerate: () => void;
}

const ChatMessageItem = React.memo(function ChatMessageItem({
  msg,
  isLast,
  isStreaming,
  onRegenerate,
}: ChatMessageItemProps) {
  const [copied, setCopied] = useState(false);

  if (msg.role === 'user') {
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16 }}
        className="flex justify-start"
      >
        <div className="max-w-[85%] rounded-3xl bg-[#2F2F2F] px-5 py-3 text-[15px] leading-relaxed text-[#ECECEC]">
          <p className="whitespace-pre-wrap">{msg.content}</p>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="flex items-start gap-3.5"
    >
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[#2A2A2A] text-[#ECECEC]">
        <Aperture className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-2 text-xs text-[#9B9B9B]">
          <span className="font-semibold text-[#ECECEC]">Lumen</span>
          {msg.model ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px]">{msg.model}</span>
            </>
          ) : null}
        </div>

        {msg.pending && !msg.content ? (
          <div className="inline-flex items-center gap-2 py-1 text-xs text-[#B4B4B4]">
            <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
            <span>{msg.thinkingStatus || 'جاري التفكير وصياغة الإجابة...'}</span>
          </div>
        ) : (
          <MarkdownRenderer content={msg.content} />
        )}

        {Array.isArray(msg.sources) && msg.sources.length > 0 && (
          <div className="mt-4 border-t border-white/[0.08] pt-3">
            <div className="mb-2 text-xs text-[#9B9B9B]">المصادر من الويب</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {msg.sources.map((src, sIdx) =>
                isSafeHttpUrl(src.link) ? (
                  <a
                    key={sIdx}
                    href={src.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-start justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#171717] p-2.5 text-xs transition-colors hover:border-white/25 hover:bg-[#2A2A2A]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[#ECECEC]">{src.title}</div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-[#9B9B9B]">
                        {new URL(src.link).hostname}
                      </div>
                    </div>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#8E8E8E]" />
                  </a>
                ) : null
              )}
            </div>
          </div>
        )}

        {!msg.pending && msg.content && (
          <div className="flex items-center gap-2 pt-1.5">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(msg.content);
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-[#9B9B9B] transition-colors hover:bg-[#2F2F2F] hover:text-[#ECECEC]"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
            </button>

            {isLast && !isStreaming && (
              <button
                type="button"
                onClick={onRegenerate}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-[#9B9B9B] transition-colors hover:bg-[#2F2F2F] hover:text-[#ECECEC]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>إعادة التوليد</span>
              </button>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
});

export default function NoorWorkspace() {
  const [booting, setBooting] = useState(true);
  const [config, setConfig] = useState<AppConfigResponse | null>(null);
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [usage, setUsage] = useState<UsageInfo>({ messageCount: 0, dailyLimit: 5, remaining: 5 });

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarSearchOpen, setSidebarSearchOpen] = useState(false);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [chatSearch, setChatSearch] = useState('');
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeChatTitle, setActiveChatTitle] = useState('Lumen');
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingChatTitle, setEditingChatTitle] = useState('');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [composerText, setComposerText] = useState('');
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);

  const [viewMode, setViewMode] = useState<'chat' | 'admin'>('chat');
  const [theme, setTheme] = useState<'obsidian' | 'midnight'>('obsidian');
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [recoveryModalOpen, setRecoveryModalOpen] = useState(false);

  const [profileUsername, setProfileUsername] = useState('');
  const [profileAvatar, setProfileAvatar] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');

  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const sendMessageRef = useRef<((text: string, options?: { regenerate?: boolean }) => Promise<void>) | null>(
    null
  );

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const notify = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  const applyTheme = useCallback((next: 'obsidian' | 'midnight') => {
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('noor_theme', next);
  }, []);

  const apiFetch = useCallback(
    async (path: string, options: RequestInit = {}) => {
      const headers = new Headers(options.headers || {});
      if (session?.access_token) {
        headers.set('Authorization', `Bearer ${session.access_token}`);
      }
      if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(path, { ...options, headers });
      if (res.status === 401 && supabase && session) {
        const { data } = await supabase.auth.refreshSession();
        if (data?.session) {
          setSession(data.session);
          headers.set('Authorization', `Bearer ${data.session.access_token}`);
          return fetch(path, { ...options, headers });
        }
      }
      return res;
    },
    [session, supabase]
  );

  const loadChats = useCallback(
    async (q = '') => {
      if (!session) return;
      const url = q ? `/api/conversations?q=${encodeURIComponent(q)}` : '/api/conversations';
      const res = await apiFetch(url);
      if (res.ok) {
        const data = (await res.json()) as { chats: ChatSummary[] };
        setChats(data.chats || []);
      }
    },
    [apiFetch, session]
  );

  const loadUserContext = useCallback(async () => {
    if (!session) return;
    const res = await apiFetch('/api/auth');
    if (!res.ok) return;
    const data = await res.json();
    setProfile(data.profile);
    setIsAdmin(Boolean(data.isAdmin));
    if (data.usage) setUsage(data.usage);
    if (data.profile?.theme_preference) {
      applyTheme(data.profile.theme_preference);
    }
    await loadChats();
  }, [apiFetch, applyTheme, loadChats, session]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const savedTheme = localStorage.getItem('noor_theme');
        if (savedTheme === 'midnight' || savedTheme === 'obsidian') {
          applyTheme(savedTheme);
        }
        if (window.innerWidth < 900) {
          setSidebarOpen(false);
        }

        const res = await fetch('/api/auth?action=config');
        const cfg = (await res.json()) as AppConfigResponse;
        if (!mounted) return;
        setConfig(cfg);

        if (cfg.configured && cfg.supabaseUrl && cfg.supabaseAnonKey) {
          const client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
          setSupabase(client);

          const { data } = await client.auth.getSession();
          if (!mounted) return;
          setSession(data.session);

          client.auth.onAuthStateChange((event, nextSession) => {
            setSession(nextSession);
            if (event === 'PASSWORD_RECOVERY') {
              setRecoveryModalOpen(true);
            }
          });
        }
      } finally {
        if (mounted) setBooting(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [applyTheme]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (session) {
        void loadUserContext();
      } else {
        setProfile(null);
        setIsAdmin(false);
        setChats([]);
        setMessages([]);
        setActiveChatId(null);
        setViewMode('chat');
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [session, loadUserContext]);

  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(() => {
      void loadChats(chatSearch.trim());
    }, 180);
    return () => clearTimeout(timer);
  }, [chatSearch, session, loadChats]);

  const scrollToBottom = useCallback((force = false) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (force || !userScrolledUpRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowScrollBottom(false);
    }
  }, []);

  const handleMessagesScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const scrolledUp = distance > 120;
    userScrolledUpRef.current = scrolledUp;
    setShowScrollBottom(scrolledUp);
  };

  const selectChat = async (chatId: string) => {
    const res = await apiFetch(`/api/conversations?id=${encodeURIComponent(chatId)}`);
    if (!res.ok) {
      notify('تعذر تحميل المحادثة', true);
      return;
    }
    const data = await res.json();
    setActiveChatId(data.chat.id);
    setActiveChatTitle(data.chat.title);
    setMessages(data.messages || []);
    setViewMode('chat');
    userScrolledUpRef.current = false;
    setTimeout(() => scrollToBottom(true), 40);
    if (window.innerWidth < 900) setSidebarOpen(false);
  };

  const startNewChat = (enableSearch = false) => {
    setActiveChatId(null);
    setActiveChatTitle('Lumen');
    setMessages([]);
    setViewMode('chat');
    if (enableSearch) setWebSearchEnabled(true);
    userScrolledUpRef.current = false;
    if (window.innerWidth < 900) setSidebarOpen(false);
    textareaRef.current?.focus();
  };

  const saveRenameChat = async (chatId: string) => {
    const title = editingChatTitle.trim();
    setEditingChatId(null);
    if (!title) return;
    const res = await apiFetch('/api/conversations', {
      method: 'PATCH',
      body: JSON.stringify({ id: chatId, title }),
    });
    if (res.ok) {
      if (activeChatId === chatId) setActiveChatTitle(title);
      void loadChats(chatSearch.trim());
    } else {
      notify('تعذر إعادة تسمية المحادثة', true);
    }
  };

  const deleteChat = async (chatId: string) => {
    const res = await apiFetch(`/api/conversations?id=${encodeURIComponent(chatId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      if (activeChatId === chatId) startNewChat();
      void loadChats(chatSearch.trim());
      notify('تم حذف المحادثة');
    } else {
      notify('تعذر حذف المحادثة', true);
    }
  };

  const sendMessage = async (
    rawText: string,
    options: { regenerate?: boolean; searchOverride?: boolean } = {}
  ) => {
    const clean = rawText.trim();
    if (!clean || isStreaming) return;

    if (!session) {
      notify('يرجى تسجيل الدخول لإرسال الرسائل', true);
      return;
    }

    const effectiveWebSearch =
      options.searchOverride !== undefined ? options.searchOverride : webSearchEnabled;

    setIsStreaming(true);
    userScrolledUpRef.current = false;

    setMessages((prev) => {
      const base = options.regenerate ? prev : [...prev, { role: 'user' as const, content: clean }];
      return [...base, { role: 'assistant' as const, content: '', sources: [], pending: true }];
    });
    setTimeout(() => scrollToBottom(true), 20);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await apiFetch('/api/chat', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          chatId: activeChatId,
          message: clean,
          useWebSearch: effectiveWebSearch,
          regenerate: Boolean(options.regenerate),
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'تعذر إرسال الرسالة');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let currentEvent = 'message';
      let doneReceived = false;

      const processLines = (lines: string[]) => {
        let chunkDelta = '';
        let thinkingUpdated = false;
        let donePayload: {
          quota?: UsageInfo;
          content?: string;
          sources?: ChatMessage['sources'];
        } | null = null;

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (line === '') {
            currentEvent = 'message';
            continue;
          }
          if (line.startsWith(':')) continue;
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
            continue;
          }
          if (!line.startsWith('data:')) continue;

          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(line.slice(5).trim()) as Record<string, unknown>;
          } catch {
            continue;
          }

          if (currentEvent === 'meta') {
            setActiveChatId(String(payload.chatId || ''));
            if (typeof payload.chatTitle === 'string' && payload.chatTitle) {
              setActiveChatTitle(payload.chatTitle);
            }
            if (payload.quota) setUsage(payload.quota as UsageInfo);
            if (typeof payload.searchError === 'string' && payload.searchError) {
              notify(`تنبيه البحث: ${payload.searchError}`, true);
            }
            setMessages((prev) => {
              const next = [...prev];
              const last = next[next.length - 1];
              if (last?.role === 'assistant') {
                next[next.length - 1] = {
                  ...last,
                  sources: (payload.sources as ChatMessage['sources']) || [],
                };
              }
              return next;
            });
          } else if (currentEvent === 'thinking') {
            thinkingUpdated = true;
          } else if (currentEvent === 'delta') {
            if (typeof payload.text === 'string' && payload.text) {
              chunkDelta += payload.text;
            }
          } else if (currentEvent === 'error') {
            throw new Error(
              typeof payload.error === 'string' ? payload.error : 'حدث خطأ أثناء التوليد'
            );
          } else if (currentEvent === 'done') {
            doneReceived = true;
            donePayload = payload as {
              quota?: UsageInfo;
              content?: string;
              sources?: ChatMessage['sources'];
            };
          }
        }

        if (thinkingUpdated && !chunkDelta && !donePayload) {
          setMessages((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last?.role === 'assistant' && last.pending && !last.content) {
              next[next.length - 1] = {
                ...last,
                thinkingStatus: 'جاري التحليل العميق وصياغة الإجابة...',
              };
            }
            return next;
          });
        }

        if (chunkDelta) {
          const added = chunkDelta;
          setMessages((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last?.role === 'assistant') {
              next[next.length - 1] = {
                ...last,
                pending: false,
                content: `${last.content}${added}`,
              };
            }
            return next;
          });
          scrollToBottom(false);
        }

        if (donePayload) {
          if (donePayload.quota) setUsage(donePayload.quota);
          const finalDone = donePayload;
          setMessages((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last?.role === 'assistant') {
              next[next.length - 1] = {
                ...last,
                pending: false,
                content: finalDone.content || last.content,
                sources: finalDone.sources || last.sources,
              };
            }
            return next;
          });
          void loadChats(chatSearch.trim());
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        processLines(lines);
      }

      const tail = buffer + decoder.decode();
      if (tail.trim()) {
        processLines(tail.split(/\r?\n/));
      }

      if (!doneReceived) {
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === 'assistant' && last.pending) {
            next[next.length - 1] = { ...last, pending: false };
          }
          return next;
        });
      }
    } catch (err) {
      const error = err as Error;
      if (error.name === 'AbortError') {
        notify('تم إيقاف التوليد');
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === 'assistant') next[next.length - 1] = { ...last, pending: false };
          return next;
        });
      } else {
        notify(error.message || 'حدث خطأ غير متوقع', true);
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === 'assistant') {
            next[next.length - 1] = {
              ...last,
              pending: false,
              content: last.content || `تعذر إتمام الطلب: ${error.message}`,
            };
          }
          return next;
        });
      }
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  });

  const handleRegenerate = useCallback(() => {
    const current = messagesRef.current;
    const lastUser = [...current].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    setMessages((prev) => (prev[prev.length - 1]?.role === 'assistant' ? prev.slice(0, -1) : prev));
    void sendMessageRef.current?.(lastUser.content, { regenerate: true });
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/auth', {
      method: 'PATCH',
      body: JSON.stringify({
        username: profileUsername.trim(),
        avatar_url: profileAvatar.trim(),
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      notify(err.error || 'تعذر تحديث الملف الشخصي', true);
      return;
    }
    setProfileModalOpen(false);
    await loadUserContext();
    notify('تم تحديث الملف الشخصي');
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    const { error } = await supabase.auth.updateUser({ password: recoveryPassword });
    if (error) {
      notify(error.message, true);
      return;
    }
    setRecoveryModalOpen(false);
    setRecoveryPassword('');
    notify('تم تحديث كلمة المرور بنجاح');
  };

  const renderComposerForm = (centered = false) => (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const text = composerText;
        if (!text.trim()) return;
        setComposerText('');
        void sendMessage(text);
      }}
      className={`pointer-events-auto relative w-full rounded-[26px] border border-white/[0.08] bg-[#2F2F2F] px-4 py-3 shadow-2xl ${
        centered ? 'max-w-[740px]' : 'mx-auto max-w-3xl'
      }`}
    >
      <textarea
        ref={textareaRef}
        rows={1}
        maxLength={8000}
        value={composerText}
        onChange={(e) => setComposerText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            const text = composerText;
            if (!text.trim() || isStreaming) return;
            setComposerText('');
            void sendMessage(text);
          }
        }}
        placeholder="اسأل Lumen..."
        className="max-h-44 w-full resize-none bg-transparent px-1 py-1 text-[15px] text-[#ECECEC] outline-none placeholder:text-[#9B9B9B]"
      />
      <div className="mt-2 flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setWebSearchEnabled((v) => !v)}
            aria-pressed={webSearchEnabled}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              webSearchEnabled
                ? 'border-amber-400/50 bg-amber-400/15 text-amber-300'
                : 'border-white/10 bg-[#212121]/70 text-[#B4B4B4] hover:bg-[#3A3A3A] hover:text-white'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>بحث في الويب</span>
          </button>
          <span className="text-xs text-[#8E8E8E] tabular-nums">
            متبقي {usage.remaining} اليوم
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isStreaming ? (
            <button
              type="button"
              onClick={() => abortControllerRef.current?.abort()}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#171717] transition-opacity hover:opacity-90"
              aria-label="إيقاف التوليد"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!composerText.trim()}
              aria-label="إرسال"
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                composerText.trim()
                  ? 'bg-[#E5A93B] text-[#171717] hover:bg-[#F0B84D]'
                  : 'bg-[#424242] text-[#212121] opacity-60'
              }`}
            >
              <ArrowUp className="h-4 w-4 stroke-[2.5]" />
            </button>
          )}
        </div>
      </div>
    </form>
  );

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#212121]">
        <Loader2 className="h-7 w-7 animate-spin text-[#ECECEC]" />
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <AuthView
          supabase={supabase}
          configured={Boolean(config?.configured)}
          onOpenSetup={() => setSetupModalOpen(true)}
        />
        <SetupModal
          open={setupModalOpen}
          onClose={() => setSetupModalOpen(false)}
          envChecklist={config?.envChecklist || {}}
        />
      </>
    );
  }

  const canvasBg = theme === 'midnight' ? 'bg-[#121212]' : 'bg-[#212121]';
  const sidebarBg = theme === 'midnight' ? 'bg-[#0C0C0C]' : 'bg-[#171717]';

  return (
    <div className={`flex h-screen overflow-hidden text-[#ECECEC] ${canvasBg}`}>
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.16 }}
            className={`fixed top-4 left-4 z-50 rounded-xl border px-4 py-2.5 text-xs shadow-2xl ${
              toast.isError
                ? 'border-red-500/50 bg-[#2A1518] text-red-200'
                : 'border-white/15 bg-[#2F2F2F] text-[#ECECEC]'
            }`}
          >
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* خلفية القائمة الجانبية للجوال */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
        />
      )}

      {/* القائمة الجانبية الداكنة بنمط ChatGPT RTL */}
      <aside
        className={`fixed inset-y-0 right-0 z-40 flex w-[264px] flex-col border-l border-white/[0.06] transition-transform duration-200 md:static ${sidebarBg} ${
          sidebarOpen ? 'translate-x-0' : 'translate-x-full md:hidden'
        }`}
      >
        {/* رأس القائمة الجانبية */}
        <div className="flex items-center justify-between px-3.5 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-[#2F2F2F] text-white">
              <Aperture className="h-4 w-4" />
            </div>
            <span className="font-display text-base font-bold tracking-tight text-white">Lumen</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSidebarSearchOpen((v) => !v)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9B9B9B] transition-colors hover:bg-[#2A2A2A] hover:text-white"
              aria-label="بحث في المحادثات"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9B9B9B] transition-colors hover:bg-[#2A2A2A] hover:text-white"
              aria-label="طي القائمة"
            >
              <PanelRightClose className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* أزرار التنقل الرئيسية */}
        <div className="space-y-1 px-2.5 pt-1">
          <button
            type="button"
            onClick={() => startNewChat(false)}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-[#ECECEC] transition-colors hover:bg-[#2A2A2A]"
          >
            <SquarePen className="h-4 w-4 text-[#B4B4B4]" />
            <span>دردشة جديدة</span>
          </button>

          <button
            type="button"
            onClick={() => startNewChat(true)}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] text-[#B4B4B4] transition-colors hover:bg-[#2A2A2A] hover:text-[#ECECEC]"
          >
            <Globe className="h-4 w-4 text-[#9B9B9B]" />
            <span>بحث في الويب</span>
          </button>

          {(sidebarSearchOpen || chatSearch.length > 0) && (
            <div className="relative px-0.5 pt-1.5 pb-1">
              <Search className="pointer-events-none absolute top-4 right-3 h-3.5 w-3.5 text-[#8E8E8E]" />
              <input
                type="search"
                autoFocus
                value={chatSearch}
                onChange={(e) => setChatSearch(e.target.value)}
                placeholder="ابحث في المحادثات..."
                className="w-full rounded-xl border border-white/10 bg-[#212121] py-2 pr-8 pl-3 text-xs text-white outline-none focus:border-white/25"
              />
            </div>
          )}
        </div>

        <div className="px-4 pt-4 pb-1.5 text-[11px] font-medium text-[#8E8E8E]">
          المحادثات الأخيرة
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-3" aria-label="سجل المحادثات">
          {chats.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-[#737373]">لا توجد محادثات بعد</p>
          ) : (
            chats.map((c) => (
              <div
                key={c.id}
                className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] transition-colors ${
                  c.id === activeChatId
                    ? 'bg-[#2A2A2A] text-white'
                    : 'text-[#D4D4D4] hover:bg-[#242424]'
                }`}
              >
                {editingChatId === c.id ? (
                  <input
                    autoFocus
                    value={editingChatTitle}
                    onChange={(e) => setEditingChatTitle(e.target.value)}
                    onBlur={() => void saveRenameChat(c.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void saveRenameChat(c.id);
                      if (e.key === 'Escape') setEditingChatId(null);
                    }}
                    className="w-full rounded bg-[#171717] px-2 py-1 text-xs text-white outline-none"
                  />
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void selectChat(c.id)}
                      className="flex-1 truncate text-right"
                    >
                      {c.title}
                    </button>
                    <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingChatId(c.id);
                          setEditingChatTitle(c.title);
                        }}
                        className="rounded p-1 text-[#9B9B9B] hover:bg-white/10 hover:text-white"
                        aria-label="إعادة تسمية"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteChat(c.id)}
                        className="rounded p-1 text-[#9B9B9B] hover:bg-red-500/20 hover:text-red-300"
                        aria-label="حذف المحادثة"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </nav>

        {/* تذييل القائمة الجانبية */}
        <div className="space-y-2.5 border-t border-white/[0.06] p-3">
          <button
            type="button"
            onClick={() => {
              setProfileUsername(profile?.username || '');
              setProfileAvatar(profile?.avatar_url || '');
              setProfileModalOpen(true);
            }}
            className="flex w-full items-center gap-2.5 rounded-xl p-2 text-right transition-colors hover:bg-[#2A2A2A]"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#3A3A3A] text-xs font-bold text-white">
              {profile?.avatar_url && isSafeHttpUrl(profile.avatar_url) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profile.avatar_url}
                  alt={profile.username}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                (profile?.username || 'L').slice(0, 1).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-[#ECECEC]">
                {profile?.username || 'مستخدم'}
              </div>
              <div className="truncate text-[11px] text-[#8E8E8E] tabular-nums">
                متبقي {usage.remaining} / {usage.dailyLimit} اليوم
              </div>
            </div>
          </button>

          <div className="flex items-center justify-between gap-2 px-1.5 text-xs">
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'admin' ? 'chat' : 'admin')}
                className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200"
              >
                <Shield className="h-3.5 w-3.5" />
                <span>{viewMode === 'admin' ? 'العودة للدردشة' : 'لوحة الإدارة'}</span>
              </button>
            ) : (
              <a
                href="/api/download"
                download="noor-ai-project.zip"
                className="inline-flex items-center gap-1.5 text-[#9B9B9B] hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>حزمة Vercel</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => void supabase?.auth.signOut()}
              className="inline-flex items-center gap-1 text-[#9B9B9B] hover:text-red-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>خروج</span>
            </button>
          </div>
        </div>
      </aside>

      {/* منطقة العمل الرئيسية */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 items-center justify-between gap-4 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#B4B4B4] transition-colors hover:bg-[#2F2F2F] hover:text-white"
                aria-label="فتح القائمة"
              >
                <PanelRightOpen className="h-4 w-4" />
              </button>
            )}
            <h1 className="truncate text-sm font-semibold text-[#ECECEC]">
              {viewMode === 'admin'
                ? 'لوحة تحكم الإدارة'
                : messages.length === 0
                  ? 'Lumen'
                  : activeChatTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSetupModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-[#B4B4B4] transition-colors hover:bg-[#2F2F2F] hover:text-white whitespace-nowrap"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>النشر وZIP</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                const next = theme === 'obsidian' ? 'midnight' : 'obsidian';
                applyTheme(next);
                await apiFetch('/api/auth', {
                  method: 'PATCH',
                  body: JSON.stringify({ theme_preference: next }),
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-[#B4B4B4] transition-colors hover:bg-[#2F2F2F] hover:text-white whitespace-nowrap"
            >
              <Palette className="h-3.5 w-3.5" />
              <span>المظهر</span>
            </button>
          </div>
        </header>

        {viewMode === 'admin' && isAdmin ? (
          <AdminDashboard apiFetch={apiFetch} onToast={notify} />
        ) : messages.length === 0 ? (
          /* شاشة الترحيب المركزية المطابقة للستايل المطلوب */
          <div className="flex flex-1 flex-col items-center justify-center px-4 pb-16">
            <h2 className="font-display mb-7 text-center text-2xl font-semibold tracking-tight text-[#ECECEC] sm:text-[28px]">
              ما هو جدول الأعمال اليوم؟
            </h2>

            {renderComposerForm(true)}

            <div className="mt-5 w-full max-w-[440px] space-y-1">
              {STARTER_ACTIONS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => {
                      if (item.search) setWebSearchEnabled(true);
                      void sendMessage(item.prompt, { searchOverride: item.search });
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-right text-sm text-[#B4B4B4] transition-colors hover:bg-[#2F2F2F]/70 hover:text-[#ECECEC]"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-[#8E8E8E]" />
                    <span>{item.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          /* مساحة الرسائل النشطة */
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              ref={scrollContainerRef}
              onScroll={handleMessagesScroll}
              className="flex-1 overflow-y-auto px-4 pt-4 pb-40"
            >
              <div className="mx-auto max-w-3xl space-y-6">
                {messages.map((msg, idx) => (
                  <ChatMessageItem
                    key={msg.id || `msg-${idx}`}
                    msg={msg}
                    isLast={idx === messages.length - 1}
                    isStreaming={isStreaming}
                    onRegenerate={handleRegenerate}
                  />
                ))}
              </div>
            </div>

            {showScrollBottom && (
              <button
                type="button"
                onClick={() => {
                  userScrolledUpRef.current = false;
                  scrollToBottom(true);
                }}
                className="absolute bottom-36 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-[#2F2F2F] px-3.5 py-1.5 text-xs text-[#ECECEC] shadow-xl hover:bg-[#3A3A3A]"
              >
                <ArrowDown className="h-3.5 w-3.5" />
                <span>الانتقال للأسفل</span>
              </button>
            )}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pt-6 pb-4">
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 bg-gradient-to-t backdrop-blur-sm ${
                  theme === 'midnight'
                    ? 'from-[#121212] via-[#121212]/90 to-transparent'
                    : 'from-[#212121] via-[#212121]/90 to-transparent'
                }`}
              />
              {renderComposerForm(false)}
            </div>
          </div>
        )}
      </div>

      {/* نافذة الملف الشخصي */}
      {profileModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#171717] p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">الملف الشخصي</h3>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="text-[#9B9B9B] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs text-[#B4B4B4]">اسم المستخدم</label>
                <input
                  type="text"
                  minLength={2}
                  maxLength={60}
                  required
                  value={profileUsername}
                  onChange={(e) => setProfileUsername(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#212121] px-3 py-2 text-sm text-white outline-none focus:border-white/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs text-[#B4B4B4]">رابط الصورة الشخصية</label>
                <input
                  type="url"
                  dir="ltr"
                  value={profileAvatar}
                  onChange={(e) => setProfileAvatar(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-white/10 bg-[#212121] px-3 py-2 text-sm text-white outline-none focus:border-white/30"
                />
              </div>
              <div className="flex justify-between border-b border-white/[0.06] py-2 text-xs text-[#9B9B9B]">
                <span>تاريخ إنشاء الحساب</span>
                <span className="tabular-nums">
                  {profile?.created_at
                    ? new Date(profile.created_at).toLocaleDateString('ar-SA')
                    : '-'}
                </span>
              </div>
              <button
                type="submit"
                className="w-full rounded-full bg-white py-2.5 text-xs font-semibold text-[#171717] hover:opacity-90"
              >
                حفظ التعديلات
              </button>
            </form>
          </div>
        </div>
      )}

      {/* نافذة استعادة كلمة المرور */}
      {recoveryModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#171717] p-6">
            <h3 className="font-display mb-4 text-base font-bold text-white">
              تعيين كلمة مرور جديدة
            </h3>
            <form onSubmit={handleUpdatePassword} className="space-y-4">
              <input
                type="password"
                dir="ltr"
                minLength={8}
                required
                value={recoveryPassword}
                onChange={(e) => setRecoveryPassword(e.target.value)}
                placeholder="كلمة المرور الجديدة"
                className="w-full rounded-xl border border-white/10 bg-[#212121] px-3 py-2 text-sm text-white outline-none focus:border-white/30"
              />
              <button
                type="submit"
                className="w-full rounded-full bg-white py-2.5 text-xs font-semibold text-[#171717] hover:opacity-90"
              >
                تحديث كلمة المرور
              </button>
            </form>
          </div>
        </div>
      )}

      <SetupModal
        open={setupModalOpen}
        onClose={() => setSetupModalOpen(false)}
        envChecklist={config?.envChecklist || {}}
      />
    </div>
  );
}
