import { requireAdmin } from '../../lib/auth.js';
import { sendError, sendJson } from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendError(res, 405, 'الطريقة غير مدعومة.');
  }

  const auth = await requireAdmin(req, res);
  if (!auth) return;

  const today = new Date().toISOString().slice(0, 10);
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400 * 1000).toISOString().slice(0, 10);

  const [
    usersRes,
    chatsRes,
    messagesRes,
    searchMessagesRes,
    todayUsageRes,
    recentUsageRes,
    logsRes,
  ] = await Promise.all([
    auth.supabaseAdmin.from('profiles').select('id', { count: 'exact', head: true }),
    auth.supabaseAdmin.from('chats').select('id', { count: 'exact', head: true }),
    auth.supabaseAdmin.from('messages').select('id', { count: 'exact', head: true }),
    auth.supabaseAdmin
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('used_search', true),
    auth.supabaseAdmin
      .from('usage')
      .select('user_id, message_count, search_count')
      .eq('usage_date', today),
    auth.supabaseAdmin
      .from('usage')
      .select('usage_date, message_count, search_count')
      .gte('usage_date', sevenDaysAgo)
      .order('usage_date', { ascending: true }),
    auth.supabaseAdmin
      .from('audit_logs')
      .select('id, user_id, event_type, severity, message, created_at')
      .order('created_at', { ascending: false })
      .limit(30),
  ]);

  const todayRows = todayUsageRes.data || [];
  const activeUsersToday = todayRows.filter((r) => r.message_count > 0).length;
  const messagesToday = todayRows.reduce((sum, r) => sum + (r.message_count || 0), 0);
  const searchesToday = todayRows.reduce((sum, r) => sum + (r.search_count || 0), 0);

  // تجميع النشاط لآخر 7 أيام
  const dailyMap = new Map();
  for (const row of recentUsageRes.data || []) {
    const entry = dailyMap.get(row.usage_date) || {
      date: row.usage_date,
      messages: 0,
      searches: 0,
      activeUsers: 0,
    };
    entry.messages += row.message_count || 0;
    entry.searches += row.search_count || 0;
    if ((row.message_count || 0) > 0) entry.activeUsers += 1;
    dailyMap.set(row.usage_date, entry);
  }

  return sendJson(res, 200, {
    totals: {
      users: usersRes.count || 0,
      chats: chatsRes.count || 0,
      messages: messagesRes.count || 0,
      searchMessages: searchMessagesRes.count || 0,
      activeUsersToday,
      messagesToday,
      searchesToday,
    },
    dailyActivity: Array.from(dailyMap.values()),
    recentLogs: logsRes.data || [],
  });
}
