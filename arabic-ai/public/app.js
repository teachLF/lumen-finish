/* Lumen — تطبيق الواجهة الكامل (JavaScript + Supabase Auth + SSE Streaming) */
(function () {
  'use strict';

  const state = {
    supabase: null,
    session: null,
    user: null,
    profile: null,
    isAdmin: false,
    usage: { messageCount: 0, dailyLimit: 5, remaining: 5 },
    features: { tokenHarborReady: false, webSearchReady: false, modelName: '' },
    chats: [],
    activeChatId: null,
    messages: [],
    webSearchEnabled: false,
    isStreaming: false,
    abortController: null,
    authMode: 'login',
    theme: localStorage.getItem('noor_theme') || 'obsidian',
    userScrolledUp: false,
    activeAssistantDom: null,
  };

  const els = {};

  function qs(id) {
    return document.getElementById(id);
  }

  function showToast(message, isError = false) {
    const container = qs('toast-container');
    if (!container) return;
    const item = document.createElement('div');
    item.className = `toast${isError ? ' error' : ''}`;
    item.textContent = message;
    container.appendChild(item);
    setTimeout(() => item.remove(), 4200);
  }

  function applyTheme(theme) {
    const next = theme === 'midnight' ? 'midnight' : 'obsidian';
    state.theme = next;
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('noor_theme', next);
  }

  function isSafeHttpUrl(raw) {
    try {
      const parsed = new URL(String(raw || '').trim());
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  async function apiFetch(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (state.session?.access_token) {
      headers.set('Authorization', `Bearer ${state.session.access_token}`);
    }
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(path, { ...options, headers });
    if (res.status === 401 && state.session) {
      const { data } = await state.supabase.auth.refreshSession();
      if (data?.session) {
        state.session = data.session;
        headers.set('Authorization', `Bearer ${data.session.access_token}`);
        return fetch(path, { ...options, headers });
      }
    }
    return res;
  }

  /* محرك Markdown آمن بدون innerHTML لمنع ثغرات XSS */
  function appendFormattedInline(parent, text) {
    const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g;
    let lastIndex = 0;
    let match;

    while ((match = pattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }
      const token = match[0];
      if (token.startsWith('`') && token.endsWith('`')) {
        const code = document.createElement('code');
        code.className = 'inline-code';
        code.textContent = token.slice(1, -1);
        parent.appendChild(code);
      } else if (token.startsWith('**') && token.endsWith('**')) {
        const strong = document.createElement('strong');
        strong.textContent = token.slice(2, -2);
        parent.appendChild(strong);
      } else if (token.startsWith('[')) {
        const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
          const anchor = document.createElement('a');
          anchor.href = linkMatch[2];
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          anchor.textContent = linkMatch[1];
          parent.appendChild(anchor);
        } else {
          parent.appendChild(document.createTextNode(token));
        }
      }
      lastIndex = pattern.lastIndex;
    }

    if (lastIndex < text.length) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  function renderMarkdownSafely(container, markdownText) {
    container.textContent = '';
    const text = String(markdownText || '');
    const codeFenceRegex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
    let lastIdx = 0;
    let match;

    const renderProseSegment = (segment) => {
      const lines = segment.split(/\r?\n/);
      let currentList = null;

      for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        if (!line.trim()) {
          currentList = null;
          continue;
        }

        const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
          currentList = null;
          const level = Math.min(headingMatch[1].length + 1, 4);
          const h = document.createElement(`h${level}`);
          appendFormattedInline(h, headingMatch[2]);
          container.appendChild(h);
          continue;
        }

        const listMatch = line.match(/^[-*]\s+(.+)$/) || line.match(/^\d+\.\s+(.+)$/);
        if (listMatch) {
          if (!currentList) {
            currentList = document.createElement('ul');
            container.appendChild(currentList);
          }
          const li = document.createElement('li');
          appendFormattedInline(li, listMatch[1]);
          currentList.appendChild(li);
          continue;
        }

        currentList = null;
        const p = document.createElement('p');
        appendFormattedInline(p, line);
        container.appendChild(p);
      }
    };

    while ((match = codeFenceRegex.exec(text)) !== null) {
      if (match.index > lastIdx) {
        renderProseSegment(text.slice(lastIdx, match.index));
      }

      const lang = match[1] || 'code';
      const codeBody = match[2];

      const wrap = document.createElement('div');
      wrap.className = 'code-block-wrap';

      const head = document.createElement('div');
      head.className = 'code-block-head';
      const langSpan = document.createElement('span');
      langSpan.textContent = lang;
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'code-copy-btn';
      copyBtn.textContent = 'نسخ الكود';
      copyBtn.addEventListener('click', async () => {
        await navigator.clipboard.writeText(codeBody);
        copyBtn.textContent = 'تم النسخ';
        setTimeout(() => {
          copyBtn.textContent = 'نسخ الكود';
        }, 1600);
      });

      head.appendChild(langSpan);
      head.appendChild(copyBtn);

      const pre = document.createElement('pre');
      const codeEl = document.createElement('code');
      codeEl.textContent = codeBody;
      pre.appendChild(codeEl);

      wrap.appendChild(head);
      wrap.appendChild(pre);
      container.appendChild(wrap);

      lastIdx = codeFenceRegex.lastIndex;
    }

    if (lastIdx < text.length) {
      renderProseSegment(text.slice(lastIdx));
    }
  }

  function updateQuotaUi() {
    const { remaining, dailyLimit } = state.usage;
    els.sidebarQuotaText.textContent = `متبقي ${remaining} / ${dailyLimit} اليوم`;
    els.composerQuota.textContent = `متبقي ${remaining} اليوم`;
  }

  function scrollMessagesToBottom(force = false) {
    const el = els.messagesScroll;
    if (!el) return;
    if (force || !state.userScrolledUp) {
      el.scrollTop = el.scrollHeight;
      els.scrollBottomBtn.classList.add('hidden');
    }
  }

  function createSourcesBox(sources) {
    const sourcesBox = document.createElement('div');
    sourcesBox.className = 'sources-box';
    const title = document.createElement('div');
    title.className = 'sources-title';
    title.textContent = 'المصادر من الويب';
    sourcesBox.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'sources-grid';

    sources.forEach((src) => {
      if (!isSafeHttpUrl(src.link)) return;
      const a = document.createElement('a');
      a.className = 'source-link';
      a.href = src.link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';

      const t = document.createElement('span');
      t.textContent = src.title || src.link;
      const domain = document.createElement('span');
      domain.className = 'source-domain';
      try {
        domain.textContent = new URL(src.link).hostname;
      } catch {
        domain.textContent = src.link;
      }
      a.appendChild(t);
      a.appendChild(domain);
      grid.appendChild(a);
    });

    sourcesBox.appendChild(grid);
    return sourcesBox;
  }

  function renderMessages() {
    const hasMessages = state.messages.length > 0;
    els.chatWorkspace.classList.toggle('is-empty', !hasMessages);
    els.welcomeScreen.classList.toggle('hidden', hasMessages);
    els.messagesList.classList.toggle('hidden', !hasMessages);
    els.messagesList.textContent = '';
    state.activeAssistantDom = null;

    state.messages.forEach((msg, index) => {
      const row = document.createElement('div');
      row.className = `message-row ${msg.role}`;

      const bubble = document.createElement('div');
      bubble.className = 'message-bubble';

      const roleLabel = document.createElement('div');
      roleLabel.className = 'message-role-label';
      roleLabel.textContent = msg.role === 'user' ? 'أنت' : 'Lumen';
      bubble.appendChild(roleLabel);

      const contentEl = document.createElement('div');
      contentEl.className = 'message-content';

      let thinkingEl = null;
      if (msg.pending && !msg.content) {
        thinkingEl = document.createElement('span');
        thinkingEl.className = 'thinking-indicator';
        thinkingEl.textContent = msg.thinkingStatus || 'جاري التفكير وصياغة الإجابة...';
        contentEl.appendChild(thinkingEl);
      } else if (msg.role === 'assistant') {
        renderMarkdownSafely(contentEl, msg.content);
      } else {
        contentEl.textContent = msg.content;
      }

      bubble.appendChild(contentEl);

      let sourcesBox = null;
      if (msg.role === 'assistant' && Array.isArray(msg.sources) && msg.sources.length > 0) {
        sourcesBox = createSourcesBox(msg.sources);
        bubble.appendChild(sourcesBox);
      }

      if (msg.role === 'assistant' && !msg.pending && msg.content) {
        const actions = document.createElement('div');
        actions.className = 'message-actions';

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'msg-action-btn';
        copyBtn.textContent = 'نسخ الإجابة';
        copyBtn.addEventListener('click', async () => {
          await navigator.clipboard.writeText(msg.content);
          showToast('تم نسخ الإجابة');
        });
        actions.appendChild(copyBtn);

        if (index === state.messages.length - 1 && !state.isStreaming) {
          const regenBtn = document.createElement('button');
          regenBtn.type = 'button';
          regenBtn.className = 'msg-action-btn';
          regenBtn.textContent = 'إعادة التوليد';
          regenBtn.addEventListener('click', () => regenerateLastResponse());
          actions.appendChild(regenBtn);
        }

        bubble.appendChild(actions);
      }

      if (msg.role === 'assistant' && state.isStreaming && index === state.messages.length - 1) {
        state.activeAssistantDom = { bubble, contentEl, thinkingEl, sourcesBox };
      }

      row.appendChild(bubble);
      els.messagesList.appendChild(row);
    });

    scrollMessagesToBottom(false);
  }

  function renderChatList() {
    els.chatList.textContent = '';

    if (state.chats.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'composer-meta';
      empty.style.padding = '12px';
      empty.textContent = 'لا توجد محادثات بعد';
      els.chatList.appendChild(empty);
      return;
    }

    state.chats.forEach((chat) => {
      const item = document.createElement('div');
      item.className = `chat-item${chat.id === state.activeChatId ? ' active' : ''}`;

      const title = document.createElement('span');
      title.className = 'chat-item-title';
      title.textContent = chat.title || 'محادثة جديدة';
      title.addEventListener('click', () => selectChat(chat.id));

      const actions = document.createElement('div');
      actions.className = 'chat-item-actions';

      const renameBtn = document.createElement('button');
      renameBtn.type = 'button';
      renameBtn.className = 'chat-mini-btn';
      renameBtn.title = 'إعادة تسمية';
      renameBtn.textContent = '✎';
      renameBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        renameChat(chat);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'chat-mini-btn';
      delBtn.title = 'حذف المحادثة';
      delBtn.textContent = '✕';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteChat(chat.id);
      });

      actions.appendChild(renameBtn);
      actions.appendChild(delBtn);

      item.appendChild(title);
      item.appendChild(actions);
      els.chatList.appendChild(item);
    });
  }

  async function loadChats(query = '') {
    const url = query ? `/api/conversations?q=${encodeURIComponent(query)}` : '/api/conversations';
    const res = await apiFetch(url);
    if (!res.ok) return;
    const data = await res.json();
    state.chats = data.chats || [];
    renderChatList();
  }

  async function selectChat(chatId) {
    const res = await apiFetch(`/api/conversations?id=${encodeURIComponent(chatId)}`);
    if (!res.ok) {
      showToast('تعذر تحميل المحادثة', true);
      return;
    }
    const data = await res.json();
    state.activeChatId = data.chat.id;
    state.messages = data.messages || [];
    state.userScrolledUp = false;
    els.currentChatTitle.textContent = data.chat.title;
    renderChatList();
    renderMessages();
    scrollMessagesToBottom(true);
    closeMobileSidebar();
  }

  function startNewChat() {
    state.activeChatId = null;
    state.messages = [];
    state.userScrolledUp = false;
    els.currentChatTitle.textContent = 'Lumen';
    renderChatList();
    renderMessages();
    closeMobileSidebar();
    els.messageInput.focus();
  }

  async function renameChat(chat) {
    const nextTitle = window.prompt('أدخل العنوان الجديد للمحادثة:', chat.title);
    if (!nextTitle || !nextTitle.trim()) return;

    const res = await apiFetch('/api/conversations', {
      method: 'PATCH',
      body: JSON.stringify({ id: chat.id, title: nextTitle.trim() }),
    });
    if (!res.ok) {
      showToast('تعذر إعادة تسمية المحادثة', true);
      return;
    }
    await loadChats(els.chatSearchInput.value.trim());
    if (state.activeChatId === chat.id) {
      els.currentChatTitle.textContent = nextTitle.trim();
    }
  }

  async function deleteChat(chatId) {
    const res = await apiFetch(`/api/conversations?id=${encodeURIComponent(chatId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      showToast('تعذر حذف المحادثة', true);
      return;
    }
    if (state.activeChatId === chatId) {
      startNewChat();
    }
    await loadChats(els.chatSearchInput.value.trim());
    showToast('تم حذف المحادثة');
  }

  async function sendMessage(text, options = {}) {
    const clean = String(text || '').trim();
    if (!clean || state.isStreaming) return;

    state.isStreaming = true;
    els.sendBtn.disabled = true;
    els.stopStreamBtn.classList.remove('hidden');

    if (!options.regenerate) {
      state.messages.push({ role: 'user', content: clean });
    }
    const assistantMsg = {
      role: 'assistant',
      content: '',
      sources: [],
      pending: true,
      thinkingStatus: 'جاري التفكير وصياغة الإجابة...',
    };
    state.messages.push(assistantMsg);
    state.userScrolledUp = false;
    renderMessages();
    scrollMessagesToBottom(true);

    const controller = new AbortController();
    state.abortController = controller;

    let rafId = 0;
    let firstDeltaRendered = false;

    const flushAssistantDom = () => {
      const dom = state.activeAssistantDom;
      if (!dom?.contentEl) {
        renderMessages();
        return;
      }
      dom.thinkingEl = null;
      renderMarkdownSafely(dom.contentEl, assistantMsg.content);
      scrollMessagesToBottom(false);
    };

    const scheduleStreamRender = () => {
      if (!firstDeltaRendered) {
        firstDeltaRendered = true;
        flushAssistantDom();
        return;
      }
      if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          flushAssistantDom();
        });
      }
    };

    try {
      const res = await apiFetch('/api/chat', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          chatId: state.activeChatId,
          message: clean,
          useWebSearch: state.webSearchEnabled,
          regenerate: Boolean(options.regenerate),
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'تعذر إرسال الرسالة');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let currentEvent = 'message';
      let doneReceived = false;

      const processLines = (lines) => {
        let batchHasDelta = false;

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

          let payload;
          try {
            payload = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }

          if (currentEvent === 'meta') {
            state.activeChatId = payload.chatId;
            els.currentChatTitle.textContent = payload.chatTitle || els.currentChatTitle.textContent;
            assistantMsg.sources = payload.sources || [];
            if (payload.quota) {
              state.usage = payload.quota;
              updateQuotaUi();
            }
            if (payload.searchError) {
              showToast(`تنبيه البحث: ${payload.searchError}`, true);
            }
            if (
              assistantMsg.sources.length > 0 &&
              state.activeAssistantDom?.bubble &&
              !state.activeAssistantDom.sourcesBox
            ) {
              const box = createSourcesBox(assistantMsg.sources);
              state.activeAssistantDom.sourcesBox = box;
              state.activeAssistantDom.bubble.appendChild(box);
            }
          } else if (currentEvent === 'thinking') {
            if (assistantMsg.pending && !assistantMsg.content) {
              assistantMsg.thinkingStatus = 'جاري التحليل العميق وصياغة الإجابة...';
              if (state.activeAssistantDom?.thinkingEl) {
                state.activeAssistantDom.thinkingEl.textContent = assistantMsg.thinkingStatus;
              }
            }
          } else if (currentEvent === 'delta') {
            const deltaText = payload.text || '';
            if (deltaText) {
              assistantMsg.pending = false;
              assistantMsg.content += deltaText;
              batchHasDelta = true;
            }
          } else if (currentEvent === 'error') {
            throw new Error(payload.error || 'حدث خطأ أثناء التوليد');
          } else if (currentEvent === 'done') {
            doneReceived = true;
            if (rafId) {
              window.cancelAnimationFrame(rafId);
              rafId = 0;
            }
            assistantMsg.pending = false;
            if (payload.content) assistantMsg.content = payload.content;
            if (payload.sources) assistantMsg.sources = payload.sources;
            if (payload.quota) {
              state.usage = payload.quota;
              updateQuotaUi();
            }
            state.isStreaming = false;
            renderMessages();
            void loadChats(els.chatSearchInput.value.trim());
          }
        }

        if (batchHasDelta && !doneReceived) {
          scheduleStreamRender();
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

      if (!doneReceived && assistantMsg.pending) {
        assistantMsg.pending = false;
        state.isStreaming = false;
        renderMessages();
      }
    } catch (err) {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      assistantMsg.pending = false;
      state.isStreaming = false;
      if (err.name === 'AbortError') {
        showToast('تم إيقاف التوليد');
      } else {
        assistantMsg.content = assistantMsg.content || `تعذر إتمام الطلب: ${err.message}`;
        showToast(err.message, true);
      }
      renderMessages();
    } finally {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      state.isStreaming = false;
      state.abortController = null;
      state.activeAssistantDom = null;
      els.sendBtn.disabled = false;
      els.stopStreamBtn.classList.add('hidden');
    }
  }

  function regenerateLastResponse() {
    const lastUser = [...state.messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    if (state.messages[state.messages.length - 1]?.role === 'assistant') {
      state.messages.pop();
    }
    sendMessage(lastUser.content, { regenerate: true });
  }

  async function loadUserContext() {
    const res = await apiFetch('/api/auth');
    if (!res.ok) {
      throw new Error('تعذر تحميل بيانات الحساب');
    }
    const data = await res.json();
    state.user = data.user;
    state.profile = data.profile;
    state.isAdmin = Boolean(data.isAdmin);
    state.usage = data.usage;

    if (data.profile?.theme_preference) {
      applyTheme(data.profile.theme_preference);
    }

    els.sidebarUsername.textContent = data.profile.username;
    els.sidebarEmail.textContent = data.user.email;
    els.openAdminBtn.classList.toggle('hidden', !state.isAdmin);

    els.userAvatarWrap.textContent = '';
    if (data.profile.avatar_url && isSafeHttpUrl(data.profile.avatar_url)) {
      const img = document.createElement('img');
      img.src = data.profile.avatar_url;
      img.alt = data.profile.username;
      img.referrerPolicy = 'no-referrer';
      els.userAvatarWrap.appendChild(img);
    } else {
      els.userAvatarWrap.textContent = (data.profile.username || 'L').slice(0, 1);
    }

    updateQuotaUi();
    await loadChats();
  }

  function translateAuthError(rawMessage) {
    const msg = String(rawMessage || '').trim();
    const lower = msg.toLowerCase();

    if (lower.includes('email not confirmed')) {
      return 'هذا الحساب تم إنشاؤه مسبقاً قبل إلغاء التحقق وما زال معلقاً في Supabase. يمكنك التسجيل ببريد جديد للدخول فوراً أو تفعيل/حذف الحساب القديم من لوحة Supabase.';
    }
    if (lower.includes('invalid login credentials')) {
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    }
    if (lower.includes('user already registered') || lower.includes('مسجل مسبقاً')) {
      return 'هذا البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول مباشرة.';
    }
    if (lower.includes('signups not allowed')) {
      return 'التسجيل الجديد معطل حالياً من إعدادات Supabase Authentication.';
    }
    return msg || 'فشل تنفيذ العملية';
  }

  function switchAuthMode(mode) {
    state.authMode = mode;
    document.querySelectorAll('.auth-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.authMode === mode);
    });

    const isRegister = mode === 'register';
    const isForgot = mode === 'forgot';

    els.authUsernameGroup.classList.toggle('hidden', !isRegister);
    els.authPasswordGroup.classList.toggle('hidden', isForgot);
    els.authConfirmGroup.classList.toggle('hidden', !isRegister);
    els.authUsername.required = isRegister;
    els.authPassword.required = !isForgot;
    els.authPasswordConfirm.required = isRegister;
    els.authNotice.classList.add('hidden');
    els.authError.classList.add('hidden');

    els.authSubmitBtn.textContent =
      mode === 'register'
        ? 'إنشاء حساب جديد'
        : mode === 'forgot'
          ? 'إرسال رابط الاستعادة'
          : 'تسجيل الدخول';
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    els.authError.classList.add('hidden');
    els.authNotice.classList.add('hidden');

    const email = els.authEmail.value.trim();
    const password = els.authPassword.value;
    const username = els.authUsername.value.trim();
    const confirm = els.authPasswordConfirm.value;

    els.authSubmitBtn.disabled = true;
    try {
      if (state.authMode === 'forgot') {
        const { error } = await state.supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin,
        });
        if (error) throw error;
        els.authNotice.textContent = 'تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.';
        els.authNotice.classList.remove('hidden');
        return;
      }

      if (state.authMode === 'register') {
        if (username.length < 2) throw new Error('يرجى إدخال اسم مستخدم من حرفين على الأقل.');
        if (password.length < 8) throw new Error('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
        if (password !== confirm) throw new Error('كلمتا المرور غير متطابقتين.');

        const regRes = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'register',
            email,
            password,
            username,
          }),
        });
        const regData = await regRes.json().catch(() => ({}));
        if (!regRes.ok) {
          throw new Error(regData.error || 'تعذر إنشاء الحساب حالياً.');
        }

        const { error } = await state.supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { error } = await state.supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      els.authError.textContent = translateAuthError(err?.message);
      els.authError.classList.remove('hidden');
    } finally {
      els.authSubmitBtn.disabled = false;
    }
  }

  /* لوحة الإدارة */
  async function loadAdminData() {
    if (!state.isAdmin) return;

    const [statsRes, usersRes, settingsRes] = await Promise.all([
      apiFetch('/api/admin/stats'),
      apiFetch(`/api/admin/users?q=${encodeURIComponent(els.adminUserSearch.value.trim())}`),
      apiFetch('/api/admin/settings'),
    ]);

    if (statsRes.ok) {
      const stats = await statsRes.json();
      renderAdminOverview(stats);
      renderAdminLogs(stats.recentLogs || []);
    }
    if (usersRes.ok) {
      const usersData = await usersRes.json();
      renderAdminUsers(usersData.users || []);
    }
    if (settingsRes.ok) {
      const cfg = await settingsRes.json();
      qs('cfg-daily-limit').value = cfg.settings.default_daily_limit;
      qs('cfg-model-name').value = cfg.settings.model_config?.model || '';
      qs('cfg-temperature').value = cfg.settings.model_config?.temperature ?? 0.7;
      qs('cfg-max-tokens').value = cfg.settings.model_config?.max_tokens ?? 2048;
      qs('cfg-context-msgs').value = cfg.settings.model_config?.max_context_messages ?? 14;
      qs('cfg-system-prompt').value = cfg.settings.model_config?.system_prompt || '';
      qs('cfg-web-search').checked = Boolean(cfg.settings.web_search_enabled);
    }
  }

  function renderAdminOverview(stats) {
    const t = stats.totals || {};
    const cards = [
      ['إجمالي المستخدمين', t.users ?? 0],
      ['إجمالي المحادثات', t.chats ?? 0],
      ['إجمالي الرسائل', t.messages ?? 0],
      ['عمليات البحث', t.searchMessages ?? 0],
      ['النشطون اليوم', t.activeUsersToday ?? 0],
      ['رسائل اليوم', t.messagesToday ?? 0],
    ];

    els.adminKpiGrid.textContent = '';
    cards.forEach(([label, value]) => {
      const card = document.createElement('div');
      card.className = 'kpi-card';
      const l = document.createElement('div');
      l.className = 'kpi-label';
      l.textContent = label;
      const v = document.createElement('div');
      v.className = 'kpi-value tabular-nums';
      v.textContent = String(value);
      card.appendChild(l);
      card.appendChild(v);
      els.adminKpiGrid.appendChild(card);
    });
  }

  function renderAdminUsers(users) {
    els.adminUsersTbody.textContent = '';
    users.forEach((u) => {
      const tr = document.createElement('tr');
      const tdName = document.createElement('td');
      tdName.textContent = u.username + (u.adminRole ? ' (أدمن)' : '');
      const tdEmail = document.createElement('td');
      tdEmail.textContent = u.email;
      const tdToday = document.createElement('td');
      tdToday.className = 'tabular-nums';
      tdToday.textContent = String(u.todayMessages || 0);

      const tdLimit = document.createElement('td');
      const limitInput = document.createElement('input');
      limitInput.type = 'number';
      limitInput.min = '0';
      limitInput.style.width = '74px';
      limitInput.placeholder = 'افتراضي';
      limitInput.value = u.daily_limit_override ?? '';
      limitInput.addEventListener('change', async () => {
        const res = await apiFetch('/api/admin/users', {
          method: 'PATCH',
          body: JSON.stringify({
            userId: u.id,
            daily_limit_override: limitInput.value === '' ? null : Number(limitInput.value),
          }),
        });
        showToast(res.ok ? 'تم تحديث الحد اليومي' : 'فشل التحديث', !res.ok);
      });
      tdLimit.appendChild(limitInput);

      const tdStatus = document.createElement('td');
      tdStatus.textContent = u.is_disabled ? 'معطل' : 'نشط';

      const tdAct = document.createElement('td');
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn-outline';
      toggleBtn.textContent = u.is_disabled ? 'تفعيل' : 'تعطيل';
      toggleBtn.addEventListener('click', async () => {
        const res = await apiFetch('/api/admin/users', {
          method: 'PATCH',
          body: JSON.stringify({ userId: u.id, is_disabled: !u.is_disabled }),
        });
        if (res.ok) {
          showToast('تم تحديث حالة المستخدم');
          loadAdminData();
        } else {
          showToast('تعذر تغيير حالة الحساب', true);
        }
      });
      tdAct.appendChild(toggleBtn);

      tr.append(tdName, tdEmail, tdToday, tdLimit, tdStatus, tdAct);
      els.adminUsersTbody.appendChild(tr);
    });
  }

  function renderAdminLogs(logs) {
    els.adminLogsTbody.textContent = '';
    logs.forEach((log) => {
      const tr = document.createElement('tr');
      const tdTime = document.createElement('td');
      tdTime.textContent = new Date(log.created_at).toLocaleString('ar-SA');
      const tdType = document.createElement('td');
      tdType.textContent = log.event_type;
      const tdSev = document.createElement('td');
      tdSev.textContent = log.severity;
      const tdMsg = document.createElement('td');
      tdMsg.textContent = log.message;
      tr.append(tdTime, tdType, tdSev, tdMsg);
      els.adminLogsTbody.appendChild(tr);
    });
  }

  function closeMobileSidebar() {
    if (window.innerWidth <= 860) {
      els.sidebar.classList.add('collapsed');
      els.sidebarOverlay.classList.add('hidden');
    }
  }

  function bindElements() {
    els.setupBanner = qs('setup-banner');
    els.authView = qs('auth-view');
    els.appShell = qs('app-shell');
    els.sidebar = qs('sidebar');
    els.sidebarOverlay = qs('sidebar-overlay');
    els.authForm = qs('auth-form');
    els.authUsernameGroup = qs('auth-username-group');
    els.authPasswordGroup = qs('auth-password-group');
    els.authConfirmGroup = qs('auth-confirm-group');
    els.authUsername = qs('auth-username');
    els.authEmail = qs('auth-email');
    els.authPassword = qs('auth-password');
    els.authPasswordConfirm = qs('auth-password-confirm');
    els.authNotice = qs('auth-notice');
    els.authError = qs('auth-error');
    els.authSubmitBtn = qs('auth-submit-btn');
    els.chatList = qs('chat-list');
    els.chatSearchInput = qs('chat-search-input');
    els.currentChatTitle = qs('current-chat-title');
    els.welcomeScreen = qs('welcome-screen');
    els.messagesList = qs('messages-list');
    els.messagesScroll = qs('messages-scroll');
    els.scrollBottomBtn = qs('scroll-bottom-btn');
    els.messageInput = qs('message-input');
    els.chatForm = qs('chat-form');
    els.sendBtn = qs('send-btn');
    els.stopStreamBtn = qs('stop-stream-btn');
    els.webSearchToggle = qs('web-search-toggle');
    els.composerQuota = qs('composer-quota');
    els.sidebarQuotaText = qs('sidebar-quota-text');
    els.sidebarUsername = qs('sidebar-username');
    els.sidebarEmail = qs('sidebar-email');
    els.userAvatarWrap = qs('user-avatar-wrap');
    els.openAdminBtn = qs('open-admin-btn');
    els.chatWorkspace = qs('chat-workspace');
    els.adminWorkspace = qs('admin-workspace');
    els.backToChatBtn = qs('back-to-chat-btn');
    els.adminKpiGrid = qs('admin-kpi-grid');
    els.adminUsersTbody = qs('admin-users-tbody');
    els.adminLogsTbody = qs('admin-logs-tbody');
    els.adminUserSearch = qs('admin-user-search');
  }

  function attachEvents() {
    document.querySelectorAll('.auth-tab').forEach((tab) => {
      tab.addEventListener('click', () => switchAuthMode(tab.dataset.authMode));
    });

    els.authForm.addEventListener('submit', handleAuthSubmit);

    qs('new-chat-btn').addEventListener('click', startNewChat);
    qs('sidebar-web-search-btn')?.addEventListener('click', () => {
      state.webSearchEnabled = true;
      els.webSearchToggle.setAttribute('aria-pressed', 'true');
      startNewChat();
    });
    qs('sidebar-search-toggle-btn')?.addEventListener('click', () => {
      const box = qs('sidebar-search-box');
      if (!box) return;
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) {
        els.chatSearchInput.focus();
      }
    });
    qs('collapse-sidebar-btn').addEventListener('click', () => {
      els.sidebar.classList.add('collapsed');
      els.sidebarOverlay.classList.add('hidden');
    });
    qs('expand-sidebar-btn').addEventListener('click', () => {
      els.sidebar.classList.toggle('collapsed');
      if (window.innerWidth <= 860 && !els.sidebar.classList.contains('collapsed')) {
        els.sidebarOverlay.classList.remove('hidden');
      }
    });
    els.sidebarOverlay.addEventListener('click', closeMobileSidebar);

    els.chatSearchInput.addEventListener('input', () => {
      loadChats(els.chatSearchInput.value.trim());
    });

    els.messagesScroll.addEventListener('scroll', () => {
      const el = els.messagesScroll;
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      state.userScrolledUp = distFromBottom > 120;
      els.scrollBottomBtn.classList.toggle('hidden', !state.userScrolledUp);
    });

    els.scrollBottomBtn.addEventListener('click', () => {
      state.userScrolledUp = false;
      scrollMessagesToBottom(true);
    });

    els.webSearchToggle.addEventListener('click', () => {
      state.webSearchEnabled = !state.webSearchEnabled;
      els.webSearchToggle.setAttribute('aria-pressed', String(state.webSearchEnabled));
    });

    els.messageInput.addEventListener('input', () => {
      els.messageInput.style.height = 'auto';
      els.messageInput.style.height = `${Math.min(els.messageInput.scrollHeight, 180)}px`;
    });

    els.messageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        els.chatForm.requestSubmit();
      }
    });

    els.chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = els.messageInput.value;
      if (!val.trim()) return;
      els.messageInput.value = '';
      els.messageInput.style.height = 'auto';
      sendMessage(val);
    });

    els.stopStreamBtn.addEventListener('click', () => {
      if (state.abortController) {
        state.abortController.abort();
      }
    });

    document.querySelectorAll('.starter-card').forEach((card) => {
      card.addEventListener('click', () => {
        if (card.dataset.search === 'true') {
          state.webSearchEnabled = true;
          els.webSearchToggle.setAttribute('aria-pressed', 'true');
        }
        sendMessage(card.dataset.prompt || '');
      });
    });

    qs('theme-toggle-btn').addEventListener('click', async () => {
      const next = state.theme === 'obsidian' ? 'midnight' : 'obsidian';
      applyTheme(next);
      if (state.session) {
        await apiFetch('/api/auth', {
          method: 'PATCH',
          body: JSON.stringify({ theme_preference: next }),
        });
      }
    });

    qs('logout-btn').addEventListener('click', async () => {
      await state.supabase.auth.signOut();
    });

    qs('open-profile-btn').addEventListener('click', () => {
      qs('profile-username').value = state.profile?.username || '';
      qs('profile-avatar').value = state.profile?.avatar_url || '';
      qs('profile-email-val').textContent = state.user?.email || '';
      qs('profile-created-val').textContent = state.user?.createdAt
        ? new Date(state.user.createdAt).toLocaleDateString('ar-SA')
        : '-';
      qs('profile-modal').classList.remove('hidden');
    });

    qs('close-profile-btn').addEventListener('click', () => {
      qs('profile-modal').classList.add('hidden');
    });

    qs('profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await apiFetch('/api/auth', {
        method: 'PATCH',
        body: JSON.stringify({
          username: qs('profile-username').value.trim(),
          avatar_url: qs('profile-avatar').value.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'تعذر تحديث الملف الشخصي', true);
        return;
      }
      qs('profile-modal').classList.add('hidden');
      await loadUserContext();
      showToast('تم حفظ الملف الشخصي');
    });

    qs('recovery-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const newPassword = qs('recovery-password').value;
      const { error } = await state.supabase.auth.updateUser({ password: newPassword });
      if (error) {
        showToast(error.message, true);
        return;
      }
      qs('recovery-modal').classList.add('hidden');
      showToast('تم تحديث كلمة المرور بنجاح');
    });

    els.openAdminBtn.addEventListener('click', async () => {
      els.chatWorkspace.classList.add('hidden');
      els.adminWorkspace.classList.remove('hidden');
      els.backToChatBtn.classList.remove('hidden');
      await loadAdminData();
    });

    els.backToChatBtn.addEventListener('click', () => {
      els.adminWorkspace.classList.add('hidden');
      els.chatWorkspace.classList.remove('hidden');
      els.backToChatBtn.classList.add('hidden');
    });

    qs('refresh-admin-btn').addEventListener('click', loadAdminData);
    els.adminUserSearch.addEventListener('input', loadAdminData);

    document.querySelectorAll('.admin-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.admin-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        const target = tab.dataset.adminTab;
        ['overview', 'users', 'settings', 'logs'].forEach((id) => {
          qs(`admin-tab-${id}`).classList.toggle('hidden', id !== target);
        });
      });
    });

    qs('admin-settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          default_daily_limit: Number(qs('cfg-daily-limit').value),
          web_search_enabled: qs('cfg-web-search').checked,
          model_config: {
            model: qs('cfg-model-name').value.trim(),
            temperature: Number(qs('cfg-temperature').value),
            max_tokens: Number(qs('cfg-max-tokens').value),
            max_context_messages: Number(qs('cfg-context-msgs').value),
            system_prompt: qs('cfg-system-prompt').value.trim(),
          },
        }),
      });
      showToast(res.ok ? 'تم حفظ إعدادات المنصة' : 'تعذر حفظ الإعدادات', !res.ok);
    });
  }

  async function init() {
    applyTheme(state.theme);
    bindElements();
    attachEvents();

    const searchParams = new URLSearchParams(window.location.search);
    const hashRaw = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
    const hashParams = new URLSearchParams(hashRaw);
    const urlErr =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');
    if (urlErr && els.authError) {
      els.authError.textContent = translateAuthError(decodeURIComponent(urlErr.replace(/\+/g, ' ')));
      els.authError.classList.remove('hidden');
    }

    const cfgRes = await fetch('/api/auth?action=config');
    const cfg = await cfgRes.json().catch(() => ({}));
    if (!cfg.configured || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      els.setupBanner.classList.remove('hidden');
      return;
    }

    state.features = cfg.features || {};
    state.supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

    state.supabase.auth.onAuthStateChange(async (event, session) => {
      state.session = session;
      if (event === 'PASSWORD_RECOVERY') {
        qs('recovery-modal').classList.remove('hidden');
      }

      if (session) {
        els.authView.classList.add('hidden');
        els.appShell.classList.remove('hidden');
        try {
          await loadUserContext();
        } catch (err) {
          showToast(err.message, true);
        }
      } else {
        els.appShell.classList.add('hidden');
        els.authView.classList.remove('hidden');
      }
    });

    const { data } = await state.supabase.auth.getSession();
    state.session = data?.session || null;
    if (state.session) {
      els.authView.classList.add('hidden');
      els.appShell.classList.remove('hidden');
      await loadUserContext();
    } else {
      els.authView.classList.remove('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
