import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/noor/auth';

export async function GET(req: NextRequest) {
  const authRes = await requireAdmin(req);
  if (authRes.errorResponse) return authRes.errorResponse;
  const auth = authRes.auth;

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

  const dailyMap = new Map<
    string,
    { date: string; messages: number; searches: number; activeUsers: number }
  >();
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

  return NextResponse.json({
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
