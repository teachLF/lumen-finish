export interface SearchSource {
  position?: number;
  title: string;
  link: string;
  snippet?: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  web_search_enabled: boolean;
  last_message_at: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  sources?: SearchSource[];
  used_search?: boolean;
  model?: string;
  created_at?: string;
  pending?: boolean;
  thinkingStatus?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  avatar_url: string | null;
  is_disabled: boolean;
  daily_limit_override: number | null;
  plan_tier: 'free' | 'pro' | 'enterprise';
  subscription_status: string;
  theme_preference: 'obsidian' | 'midnight';
  created_at: string;
}

export interface UsageInfo {
  date?: string;
  messageCount: number;
  searchCount?: number;
  dailyLimit: number;
  remaining: number;
}

export interface AppConfigResponse {
  configured: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
  envChecklist: Record<string, boolean>;
  features: {
    tokenHarborReady: boolean;
    webSearchReady: boolean;
    modelName: string;
  };
}
